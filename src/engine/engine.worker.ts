// Worker: after every note, posts what each key would play next (similarity at once, then the model's answer),
// and while idle pre-scores the likeliest next steps.
import * as ort from "onnxruntime-web/wasm";   // CPU-only build
// ort's loader as a separate file: its helper threads start from it; started from this bundled worker they never come up
import ortLoader from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { WordPieceTokenizer } from "./tokenizer";
import { Scorer, softmax } from "./scorer";
import { Lexicon } from "./lexicon";
import { echoPlans } from "./echo";
import {
  bandCandidates, candidates, chainState, COHERENCE_QUESTION, decide, decideRelational, midi, NEXT_QUESTION, spread,
  startCandidates, type Candidate, type Decision, type Settings,
} from "./brain";

export type ToWorker =
  | { type: "init"; base: string }
  | { type: "step"; seq: number; chain: string[]; settings: Settings; notes: Record<number, string>; prevNote: string | null;
      played: string[];     // note of each chain word
      nextKey?: number };   // known during a replay
type StepMsg = Extract<ToWorker, { type: "step" }>;
export type FromWorker =
  | { type: "ready"; part: "lexicon" | "model"; ms: number; dims?: string[]; threads?: number }
  | { type: "error"; message: string }
  | { type: "step"; seq: number; chain: string[]; source: "start" | "fallback" | "model";
      decisions: Record<number, Decision>; candidates: Candidate[]; ms: number;
      last?: { pitch: number; brightness: number }; coherence?: { pYes: number; spread: number } };

const CHUNK = 12;            // words per model run: a new press waits at most one chunk
const AHEAD_WORDS = 6;
const CACHE_CONTEXTS = 400;  // LRU

let lex: Lexicon | null = null;
let scorer: Scorer | null = null;
const cache = new Map<string, Map<string, number>>();   // chain context -> logit per word
const post = (m: FromWorker) => postMessage(m);
let pending: StepMsg | null = null;   // newest step only; overtaken steps are dropped
let running = false;
const overtaken = () => pending !== null;
// a model run settles without yielding to the event loop, so yield a macrotask between chunks to see new presses
const letMessagesIn = () => new Promise((r) => setTimeout(r, 0));

async function init(base: string) {
  const t0 = performance.now();
  const root = base.endsWith("/") ? base : `${base}/`;
  const get = async (f: string) => {
    const res = await fetch(root + f);
    if (!res.ok) throw new Error(`Failed to load ${f} (${res.status} ${res.statusText})`);
    const ct = res.headers.get("content-type") ?? "";
    if (ct.includes("text/html")) throw new Error(`Missing model file ${f} (got HTML fallback instead of model data)`);
    return res;
  };
  // directions are optional (older bundles): without them echoes are off
  const optional = <T,>(p: Promise<T>) => p.catch(() => null);
  const [ratings, vectors, vecData, dirMeta, dirData] = await Promise.all([
    get("word_ratings.json").then((r) => r.json()),
    get("word_vectors.json").then((r) => r.json()),
    get("word_vectors.bin").then((r) => r.arrayBuffer()),
    optional(get("word_directions.json").then((r) => r.json())),
    optional(get("word_directions.bin").then((r) => r.arrayBuffer())),
  ]);
  lex = new Lexicon(ratings, vectors, vecData, dirMeta && dirData ? { meta: dirMeta, data: dirData } : null);
  post({ type: "ready", part: "lexicon", ms: performance.now() - t0, dims: lex.directions?.dims });

  // threads need a cross-origin isolated page (COOP/COEP headers)
  const threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.wasm.numThreads = threads;
  ort.env.wasm.wasmPaths = { mjs: ortLoader, wasm: ortWasm };
  const [tok, temps, modelBytes] = await Promise.all([
    get("tokenizer.json").then((r) => r.json()),
    get("temps.json").then((r) => r.json()),
    get("model.int8.onnx").then((r) => r.arrayBuffer()),
  ]);
  const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ["wasm"] });
  scorer = new Scorer(session, new WordPieceTokenizer(tok), temps.temps, ort.Tensor as never);
  post({ type: "ready", part: "model", ms: performance.now() - t0, threads });
}

function known(ctx: string): Map<string, number> {
  const m = cache.get(ctx) ?? new Map<string, number>();
  cache.delete(ctx);   // re-insert to keep Map order least recently used first
  cache.set(ctx, m);
  while (cache.size > CACHE_CONTEXTS) cache.delete(cache.keys().next().value!);
  return m;
}

/** False if a newer step arrived first; what was scored so far stays cached. */
async function score(ctx: string, words: string[]): Promise<boolean> {
  const k = known(ctx);
  const fresh = [...new Set(words)].filter((w) => !k.has(w));
  for (let i = 0; i < fresh.length; i += CHUNK) {
    await letMessagesIn();
    if (overtaken()) return false;
    const part = fresh.slice(i, i + CHUNK);
    const lg = await scorer!.logits(ctx, NEXT_QUESTION, part, "choice");
    part.forEach((w, j) => k.set(w, lg[j]));
  }
  return true;
}

const candidatesFor = (l: Lexicon, chain: string[], relational: boolean) =>
  relational ? bandCandidates(l, chain) : candidates(l, chain);

async function step({ seq, chain, settings, notes, prevNote, played, nextKey }: StepMsg) {
  if (!lex) return;
  const l = lex;
  const t0 = performance.now();
  if (chain.length === 0) {
    const cands = startCandidates(l);
    for (const c of cands) c.dir = l.position(c.word);
    const decisions = decide(cands, notes, settings, "start");
    post({ type: "step", seq, chain, source: "start", decisions, candidates: cands, ms: performance.now() - t0 });
    if (scorer) await thinkAhead(chain, decisions, notes, played, settings.mapping === "relational", nextKey);
    return;
  }
  const relational = settings.mapping === "relational" && prevNote !== null;
  const lastWord = chain[chain.length - 1];
  const last = { pitch: l.rating(lastWord, "pitch"), brightness: l.rating(lastWord, "brightness") };
  const echo = relational ? echoPlans(l, chain, played, notes) : { plans: {}, candidates: [] };
  const cands = [...candidatesFor(l, chain, relational), ...echo.candidates];
  const choose = (source: Decision["source"]) => relational
    ? decideRelational(cands, notes, prevNote!, last, settings, source, Math.random, echo.plans)
    : decide(cands, notes, settings, source);
  for (const c of cands) c.dir = l.position(c.word);
  post({ type: "step", seq, chain, source: "fallback", decisions: choose("fallback"), candidates: cands,
         ms: performance.now() - t0, last });
  if (!scorer || cands.length === 0) return;

  const ctx = chainState(chain);
  if (!(await score(ctx, cands.map((c) => c.word)))) return;
  const k = known(ctx);
  const probs = softmax(cands.map((c) => k.get(c.word)!));
  cands.forEach((c, i) => (c.p = probs[i]));
  let coherence: { pYes: number; spread: number } | undefined;
  // absolute mode only: relational leaps scatter the chain on purpose
  if (!relational && chain.length >= 4 && chain.length % 4 === 0) {
    const recent = chain.slice(-4);
    const [, pYes] = await scorer.ask(`Chain: ${recent.join(" -> ")}`, COHERENCE_QUESTION, ["no", "yes"], "noul");
    coherence = { pYes, spread: spread(l, recent) };
  }
  const decisions = choose("model");
  post({ type: "step", seq, chain, source: "model", decisions, candidates: cands, ms: performance.now() - t0, last,
         coherence });
  // the next step has a previous note, so it is relational whenever the mode is
  await thinkAhead(chain, decisions, notes, played, settings.mapping === "relational", nextKey);
}

/** Pre-score what would follow the nearest keys' words (known next key first); stops when a key is pressed. */
async function thinkAhead(chain: string[], decisions: Record<number, Decision>, notes: Record<number, string>,
                          played: string[], relational: boolean, nextKey?: number) {
  const here = played.length ? midi(played[played.length - 1]) : 60;
  const far = (k: number) => (k === nextKey ? -1 : Math.abs(midi(notes[k]) - here));
  const words = Object.entries(decisions)
    .sort(([a], [b]) => far(+a) - far(+b))
    .map(([, d]) => d.word)
    .filter((w, i, all) => all.indexOf(w) === i)
    .slice(0, AHEAD_WORDS);
  for (const w of words) {
    const next = [...chain, w];
    if (!(await score(chainState(next), candidatesFor(lex!, next, relational).map((c) => c.word)))) return;
  }
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (pending) {
      const m = pending;
      pending = null;
      await step(m);
    }
  } catch (err) {
    post({ type: "error", message: String(err) });
  } finally {
    running = false;
  }
}

onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    if (m.type === "init") { await init(m.base); void pump(); }
    else if (m.type === "step") { pending = { ...m, played: m.played ?? [] }; void pump(); }
  } catch (err) {
    post({ type: "error", message: String(err) });
  }
};
