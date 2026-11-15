// Runs off the main thread: loads the lexicon and model, and after every note works out what each key would play
// next ("think ahead"). Posts a similarity-only answer at once, then the model's answer when it's ready. While idle
// it thinks one more note ahead: it scores the words that would follow the likeliest next keys, so when one of those
// keys is pressed the model's answer is mostly cached already.
import * as ort from "onnxruntime-web/wasm";   // CPU-only build: no WebGPU code or wasm
// onnxruntime's own loader as a separate file: its helper threads start from it (the copy bundled into this worker
// would start them from this script instead, and they never come up)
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
      played: string[];     // the note each chain word was played on (for echoes)
      nextKey?: number };   // the key that will be pressed next, when known (replaying a recorded tune)
type StepMsg = Extract<ToWorker, { type: "step" }>;
export type FromWorker =
  | { type: "ready"; part: "lexicon" | "model"; ms: number; dims?: string[]; threads?: number }   // dims: the named directions, if any
  | { type: "error"; message: string }
  | { type: "step"; seq: number; chain: string[]; source: "start" | "fallback" | "model";
      decisions: Record<number, Decision>; candidates: Candidate[]; ms: number;
      last?: { pitch: number; brightness: number }; coherence?: { pYes: number; spread: number } };

const CHUNK = 12;            // words per model run: a new press waits at most one chunk for the model to be free
const AHEAD_WORDS = 6;       // next words to think ahead about while idle, nearest keys first
const CACHE_CONTEXTS = 400;  // chain contexts kept, least recently used dropped first

let lex: Lexicon | null = null;
let scorer: Scorer | null = null;
const cache = new Map<string, Map<string, number>>();   // chain context -> model logit per word
const post = (m: FromWorker) => postMessage(m);
let pending: StepMsg | null = null;   // the newest step not started yet; steps it overtook are dropped unseen
let running = false;
const overtaken = () => pending !== null;
// a model run never gives way to incoming messages by itself (its promise settles without a trip through the event
// loop), so between chunks wait one macrotask: a key press that arrived meanwhile is then seen
const letMessagesIn = () => new Promise((r) => setTimeout(r, 0));

async function init(base: string) {
  const t0 = performance.now();
  const get = (f: string) => fetch(base + f);
  // the named directions are optional: without them (an older bundle) echoes are simply off
  const optional = <T,>(p: Promise<T>) => p.catch(() => null);
  const [ratings, vectors, vecData, dirMeta, dirData] = await Promise.all([
    get("word_ratings.json").then((r) => r.json()),
    get("word_vectors.json").then((r) => r.json()),
    get("word_vectors.bin").then((r) => r.arrayBuffer()),
    optional(get("word_directions.json").then((r) => (r.ok ? r.json() : null))),
    optional(get("word_directions.bin").then((r) => (r.ok ? r.arrayBuffer() : null))),
  ]);
  lex = new Lexicon(ratings, vectors, vecData, dirMeta && dirData ? { meta: dirMeta, data: dirData } : null);
  post({ type: "ready", part: "lexicon", ms: performance.now() - t0, dims: lex.directions?.dims });

  // several threads need a cross-origin isolated page (the COOP/COEP headers); without them, one thread
  const threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.wasm.numThreads = threads;
  if (threads > 1) ort.env.wasm.wasmPaths = { mjs: ortLoader, wasm: ortWasm };
  const [tok, temps, modelBytes] = await Promise.all([
    get("tokenizer.json").then((r) => r.json()),
    get("temps.json").then((r) => r.json()),
    get("model.int8.onnx").then((r) => r.arrayBuffer()),
  ]);
  const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ["wasm"] });
  scorer = new Scorer(session, new WordPieceTokenizer(tok), temps.temps, ort.Tensor as never);
  post({ type: "ready", part: "model", ms: performance.now() - t0, threads });
}

/** The cached logits for a chain context. */
function known(ctx: string): Map<string, number> {
  const m = cache.get(ctx) ?? new Map<string, number>();
  cache.delete(ctx);   // re-inserting keeps the Map's order least recently used first
  cache.set(ctx, m);
  while (cache.size > CACHE_CONTEXTS) cache.delete(cache.keys().next().value!);
  return m;
}

/** Score the words the model hasn't seen in this context, a chunk at a time. False if a newer step arrived first
 *  (what was scored so far stays cached). */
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
  const l = lex;   // narrowed once: the awaits below don't change it
  const t0 = performance.now();
  if (chain.length === 0) {
    const cands = startCandidates(l);
    for (const c of cands) c.dir = l.position(c.word);
    const decisions = decide(cands, notes, settings, "start");
    post({ type: "step", seq, chain, source: "start", decisions, candidates: cands, ms: performance.now() - t0 });
    if (scorer) await thinkAhead(chain, decisions, notes, played, settings.mapping === "relational", nextKey);
    return;
  }
  // relational: the step from the previous note decides each key's band and direction; absolute: fixed pitch per key
  const relational = settings.mapping === "relational" && prevNote !== null;
  const lastWord = chain[chain.length - 1];
  const last = { pitch: l.rating(lastWord, "pitch"), brightness: l.rating(lastWord, "brightness") };
  // keys that continue a repeated motif echo an earlier move; their candidates ride along in the same list
  const echo = relational ? echoPlans(l, chain, played, notes) : { plans: {}, candidates: [] };
  const cands = [...candidatesFor(l, chain, relational), ...echo.candidates];
  const choose = (source: Decision["source"]) => relational
    ? decideRelational(cands, notes, prevNote!, last, settings, source, Math.random, echo.plans)
    : decide(cands, notes, settings, source);
  for (const c of cands) c.dir = l.position(c.word);
  post({ type: "step", seq, chain, source: "fallback", decisions: choose("fallback"), candidates: cands,
         ms: performance.now() - t0, last });
  if (!scorer || cands.length === 0) return;

  // only words the model hasn't scored in this context yet go to it (often few: thinkAhead got there first)
  const ctx = chainState(chain);
  if (!(await score(ctx, cands.map((c) => c.word)))) return;
  const k = known(ctx);
  const probs = softmax(cands.map((c) => k.get(c.word)!));
  cands.forEach((c, i) => (c.p = probs[i]));
  let coherence: { pYes: number; spread: number } | undefined;
  // only absolute mode uses the coherence check (in relational mode leaps scatter the chain on purpose)
  if (!relational && chain.length >= 4 && chain.length % 4 === 0) {
    const recent = chain.slice(-4);
    const [, pYes] = await scorer.ask(`Chain: ${recent.join(" -> ")}`, COHERENCE_QUESTION, ["no", "yes"], "noul");
    coherence = { pYes, spread: spread(l, recent) };
  }
  const decisions = choose("model");
  post({ type: "step", seq, chain, source: "model", decisions, candidates: cands, ms: performance.now() - t0, last,
         coherence });
  // after the next press there is a previous note, so the next step is relational whenever the mode is
  await thinkAhead(chain, decisions, notes, played, settings.mapping === "relational", nextKey);
}

/** While no key is pressed, score the candidates that would follow the words the nearest keys play now (the known
 *  next key first, during a replay), so the model's next answer is mostly cached. Stops as soon as a key is pressed. */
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

/** Work through steps one at a time, newest only. */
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
