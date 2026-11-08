// Decides what every key would play next (absolute mode): one set of candidates for the next step, scored once by
// the model ("which word should the next key play?"), then re-ranked per key by how well each word's pitch fits the
// key (C4 low ... E6 high) and how well its brightness fits the tone slider. Before the model is ready (or while it
// is thinking) the same ranking runs on similarity alone, so a key always has an answer.
import type { Lexicon } from "./lexicon";

export const NEXT_QUESTION = "Which word should the next key play?";
export const COHERENCE_QUESTION = "Is this word chain still coherent?";

export interface Settings { tone: number; mode: number } // sliders, 0-100
export interface Candidate { word: string; sim: number; p: number | null; pitch: number; brightness: number }
export interface Decision {
  key: number; note: string; word: string; targetPitch: number; score: number;
  source: "model" | "fallback" | "start";
}
export interface Step { chain: string[]; candidates: Candidate[]; decisions: Record<number, Decision>; source: Decision["source"] }

const NOTE_ORDER: Record<string, number> = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
export const midi = (note: string) => {
  const m = /^([A-G]#?)(\d)$/.exec(note)!;
  return 12 * (Number(m[2]) + 1) + NOTE_ORDER[m[1]];
};

export const K = 32;               // candidates per step (48 -> 32: ~same pitch fit, 1.01 -> 1.04 rating points off target)
const PITCH_WEIGHT = 0.6;          // nats per (pitch-rating difference / 2)^2
const TONE_WEIGHT = 1.0;           // nats at full slider, per brightness-rating unit / 4
const RECENT = 12;                 // words that may not repeat

export function targetPitches(notes: Record<number, string>): Record<number, number> {
  const m = Object.fromEntries(Object.entries(notes).map(([k, n]) => [k, midi(n)]));
  const lo = Math.min(...Object.values(m)), hi = Math.max(...Object.values(m));
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, 1 + (8 * (v - lo)) / (hi - lo)]));
}

/** Words that would sound like a repeat: recent words and anything sharing a stem with them. */
export function excluder(chain: string[]) {
  const recent = chain.slice(-RECENT);
  return (w: string) => recent.some((r) => r === w || (r.length >= 5 && w.length >= 5 && r.slice(0, 5) === w.slice(0, 5))
    || (r.length >= 4 && w.includes(r)) || (w.length >= 4 && r.includes(w)));
}

export function candidates(lex: Lexicon, chain: string[]): Candidate[] {
  const ex = excluder(chain);
  return lex.neighbours(chain[chain.length - 1], K, ex).map(({ word, sim }) => ({
    word, sim, p: null, pitch: lex.rating(word, "pitch"), brightness: lex.rating(word, "brightness"),
  }));
}

/** A first word for each key: evocative words whose pitch fits the key. */
export function startCandidates(lex: Lexicon, rng: () => number = Math.random): Candidate[] {
  const pool = lex.words.filter((w) => lex.rating(w, "evocative") >= 8);
  const picks = new Set<string>();
  while (picks.size < Math.min(200, pool.length)) picks.add(pool[Math.floor(rng() * pool.length)]);
  return [...picks].map((word) => ({ word, sim: 0, p: null, pitch: lex.rating(word, "pitch"), brightness: lex.rating(word, "brightness") }));
}

/** How much a candidate suits a key, in nats: fits the chain (model log-probability, or similarity before the
 *  model is ready) + matches the tone slider + matches the key's pitch. Shared by the engine and the explainer. */
export function keyScore(c: Candidate, targetPitch: number, settings: Settings) {
  const tone = (settings.tone - 50) / 50;
  const chain = c.p !== null ? Math.log(c.p + 1e-6) : 4 * c.sim;
  const toneFit = TONE_WEIGHT * tone * (c.brightness - 5) / 4;
  const pitchFit = -PITCH_WEIGHT * ((c.pitch - targetPitch) / 2) ** 2;
  return { chain, toneFit, pitchFit, total: chain + toneFit + pitchFit };
}

/** Per-key choice among shared candidates. mode slider = adventurousness (sampling temperature). */
export function decide(cands: Candidate[], notes: Record<number, string>, settings: Settings, source: Decision["source"],
                       rng: () => number = Math.random): Record<number, Decision> {
  const targets = targetPitches(notes);
  const temp = 0.05 + (settings.mode / 100) * 0.95;
  const out: Record<number, Decision> = {};
  for (const [k, note] of Object.entries(notes)) {
    const t = targets[Number(k)];
    const scores = cands.map((c) => keyScore(c, t, settings).total);
    const max = Math.max(...scores);
    const w = scores.map((s) => Math.exp((s - max) / temp));
    let r = rng() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < w.length - 1 && (r -= w[i]) > 0) i++;
    out[Number(k)] = { key: Number(k), note, word: cands[i].word, targetPitch: t, score: scores[i], source };
  }
  return out;
}

/** Mean pairwise cosine similarity of the last few words: low = the chain has scattered. */
export function spread(lex: Lexicon, words: string[]): number {
  const ids = words.map((w) => lex.index.get(w)).filter((i): i is number => i !== undefined);
  let s = 0, n = 0;
  for (let a = 0; a < ids.length; a++) {
    const sims = lex.similarities(ids[a]);
    for (let b = a + 1; b < ids.length; b++) { s += sims[ids[b]]; n++; }
  }
  return n ? s / n : 1;
}

export const chainState = (chain: string[]) => `Chain: ${chain.slice(-3).join(" -> ")}`;
