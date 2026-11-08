// Runs off the main thread: loads the lexicon and model, and after every note works out what each key would play
// next ("think ahead"). Posts a similarity-only answer at once, then the model's answer when it's ready.
import * as ort from "onnxruntime-web/wasm";   // CPU-only build: no WebGPU code or wasm
import { WordPieceTokenizer } from "./tokenizer";
import { Scorer } from "./scorer";
import { Lexicon } from "./lexicon";
import {
  bandCandidates, candidates, chainState, COHERENCE_QUESTION, decide, decideRelational, NEXT_QUESTION, spread,
  startCandidates, type Candidate, type Decision, type Settings,
} from "./brain";

export type ToWorker =
  | { type: "init"; base: string }
  | { type: "step"; seq: number; chain: string[]; settings: Settings; notes: Record<number, string>; prevNote: string | null };
export type FromWorker =
  | { type: "ready"; part: "lexicon" | "model"; ms: number }
  | { type: "error"; message: string }
  | { type: "step"; seq: number; chain: string[]; source: "start" | "fallback" | "model";
      decisions: ReturnType<typeof decide>; candidates: Candidate[]; ms: number;
      last?: { pitch: number; brightness: number }; coherence?: { pYes: number; spread: number } };

let lex: Lexicon | null = null;
let scorer: Scorer | null = null;
const cache = new Map<string, number[]>();   // chain context -> model probabilities over its candidates
const post = (m: FromWorker) => postMessage(m);

async function init(base: string) {
  const t0 = performance.now();
  const get = (f: string) => fetch(base + f);
  const [ratings, vectors, vecData] = await Promise.all([
    get("word_ratings.json").then((r) => r.json()),
    get("word_vectors.json").then((r) => r.json()),
    get("word_vectors.bin").then((r) => r.arrayBuffer()),
  ]);
  lex = new Lexicon(ratings, vectors, vecData);
  post({ type: "ready", part: "lexicon", ms: performance.now() - t0 });

  ort.env.wasm.numThreads = 1;   // no cross-origin isolation needed; thinking ahead hides the latency
  const [tok, temps, modelBytes] = await Promise.all([
    get("tokenizer.json").then((r) => r.json()),
    get("temps.json").then((r) => r.json()),
    get("model.int8.onnx").then((r) => r.arrayBuffer()),
  ]);
  const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ["wasm"] });
  scorer = new Scorer(session, new WordPieceTokenizer(tok), temps.temps, ort.Tensor as never);
  post({ type: "ready", part: "model", ms: performance.now() - t0 });
}

async function step(seq: number, chain: string[], settings: Settings, notes: Record<number, string>, prevNote: string | null) {
  if (!lex) return;
  const l = lex;
  const t0 = performance.now();
  if (chain.length === 0) {
    const cands = startCandidates(lex);
    post({ type: "step", seq, chain, source: "start", decisions: decide(cands, notes, settings, "start"),
           candidates: cands, ms: performance.now() - t0 });
    return;
  }
  // relational: the step from the previous note decides each key's band and direction; absolute: fixed pitch per key
  const relational = settings.mapping === "relational" && prevNote !== null;
  const lastWord = chain[chain.length - 1];
  const last = { pitch: l.rating(lastWord, "pitch"), brightness: l.rating(lastWord, "brightness") };
  const cands = relational ? bandCandidates(l, chain) : candidates(l, chain);
  const choose = (source: Decision["source"]) => relational
    ? decideRelational(cands, notes, prevNote!, last, settings, source)
    : decide(cands, notes, settings, source);
  post({ type: "step", seq, chain, source: "fallback", decisions: choose("fallback"), candidates: cands,
         ms: performance.now() - t0, last });
  if (!scorer || cands.length === 0) return;

  const key = `${relational ? "rel" : "abs"}|${chain.slice(-3).join("|")}`;
  let probs = cache.get(key);
  if (!probs) {
    probs = await scorer.ask(chainState(chain), NEXT_QUESTION, cands.map((c) => c.word), "choice");
    cache.set(key, probs);
  }
  cands.forEach((c, i) => (c.p = probs![i]));
  let coherence;
  if (chain.length >= 4 && chain.length % 4 === 0) {
    const last = chain.slice(-4);
    const [, pYes] = await scorer.ask(`Chain: ${last.join(" -> ")}`, COHERENCE_QUESTION, ["no", "yes"], "noul");
    coherence = { pYes, spread: spread(lex, last) };
  }
  post({ type: "step", seq, chain, source: "model", decisions: choose("model"), candidates: cands,
         ms: performance.now() - t0, last, coherence });
}

onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    if (m.type === "init") await init(m.base);
    else if (m.type === "step") await step(m.seq, m.chain, m.settings, m.notes, m.prevNote);
  } catch (err) {
    post({ type: "error", message: String(err) });
  }
};
