// Decides what every key would play next: relational mode maps interval size to a similarity band and direction to
// pitch/brightness; absolute mode gives each key a fixed pitch. Falls back to similarity alone until the model answers.
import type { Lexicon } from "./lexicon";

export const NEXT_QUESTION = "Which word should the next key play?";
export const COHERENCE_QUESTION = "Is this word chain still coherent?";

export type Mapping = "relational" | "absolute";
export interface Settings { tone: number; mode: number; mapping: Mapping } // sliders 0-100
export interface Candidate {
  word: string; sim: number; p: number | null; pitch: number; brightness: number; band?: Band;
  group?: number; match?: number;   // echo group, and cosine match to the remembered move
  dir?: number[];                   // position along the named directions
}
export interface StepShape { semitones: number; band: Band }
/** Replays the move from `from[0]` to `from[1]` (chain step `at`); `towards` names it, biggest change first. */
export interface EchoPlan { group: number; at: number; length: number; from: [string, string]; towards: string[] }
export interface Decision {
  key: number; note: string; word: string; targetPitch: number; score: number;
  source: "model" | "fallback" | "start"; step?: StepShape;
  echo?: EchoPlan & { match: number };
  alternatives?: Alternative[];   // most likely first; always includes the one played
}
export interface Alternative { word: string; chance: number; match?: number }
export const ALTERNATIVES = 5;

/** The likeliest few words, plus the drawn one if it isn't among them. */
function alternatives(words: { word: string; match?: number }[], weights: number[], drawn: number): Alternative[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const order = weights.map((_, i) => i).sort((a, b) => weights[b] - weights[a]);
  const top = order.slice(0, ALTERNATIVES);
  if (!top.includes(drawn)) top.push(drawn);
  return top.map((i) => ({ word: words[i].word, chance: weights[i] / sum,
                           ...(words[i].match !== undefined ? { match: words[i].match } : {}) }));
}

const NOTE_ORDER: Record<string, number> = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
export const midi = (note: string) => {
  const m = /^([A-G]#?)(\d)$/.exec(note)!;
  return 12 * (Number(m[2]) + 1) + NOTE_ORDER[m[1]];
};

const K = 32;                      // candidates per step
const PITCH_WEIGHT = 0.6;          // nats per (pitch-rating difference / 2)^2
const TONE_WEIGHT = 1.0;           // nats at full slider, per brightness-rating unit / 4
const RECENT = 12;                 // words that may not repeat

function targetPitches(notes: Record<number, string>): Record<number, number> {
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

/** `w` is the word or its index in the lexicon. */
export function candidate(lex: Lexicon, w: string | number, sim: number, extra: Partial<Candidate> = {}): Candidate {
  const word = typeof w === "number" ? lex.words[w] : w;
  return { word, sim, p: null, pitch: lex.rating(w, "pitch"), brightness: lex.rating(w, "brightness"), ...extra };
}

export function candidates(lex: Lexicon, chain: string[]): Candidate[] {
  const ex = excluder(chain);
  return lex.neighbours(chain[chain.length - 1], K, ex).map(({ word, sim }) => candidate(lex, word, sim));
}

/** A first word for each key: evocative words whose pitch fits the key. */
export function startCandidates(lex: Lexicon, rng: () => number = Math.random): Candidate[] {
  const pool = lex.words.filter((w) => lex.rating(w, "evocative") >= 8);
  const picks = new Set<string>();
  while (picks.size < Math.min(200, pool.length)) picks.add(pool[Math.floor(rng() * pool.length)]);
  return [...picks].map((word) => candidate(lex, word, 0));
}

/** In nats: slider right favours bright words, left dark ones. */
const toneFit = (c: Candidate, settings: Settings) => TONE_WEIGHT * ((settings.tone - 50) / 50) * (c.brightness - 5) / 4;

/** Softmax sample; the mode slider sets the temperature. */
function draw(scores: number[], settings: Settings, rng: () => number) {
  const temp = 0.05 + (settings.mode / 100) * 0.95;
  const max = Math.max(...scores);
  const weights = scores.map((s) => Math.exp((s - max) / temp));
  let r = rng() * weights.reduce((a, b) => a + b, 0), i = 0;
  while (i < weights.length - 1 && (r -= weights[i]) > 0) i++;
  return { i, weights };
}

/** In nats: chain fit (model log-prob, or similarity before the model is ready) + tone + pitch fit. */
export function keyScore(c: Candidate, targetPitch: number, settings: Settings) {
  const chain = c.p !== null ? Math.log(c.p + 1e-6) : 4 * c.sim;
  const tone = toneFit(c, settings);
  const pitchFit = -PITCH_WEIGHT * ((c.pitch - targetPitch) / 2) ** 2;
  return { chain, toneFit: tone, pitchFit, total: chain + tone + pitchFit };
}

export function decide(cands: Candidate[], notes: Record<number, string>, settings: Settings, source: Decision["source"],
                       rng: () => number = Math.random): Record<number, Decision> {
  const targets = targetPitches(notes);
  const out: Record<number, Decision> = {};
  for (const [k, note] of Object.entries(notes)) {
    const t = targets[Number(k)];
    const scores = cands.map((c) => keyScore(c, t, settings).total);
    const { i, weights } = draw(scores, settings, rng);
    out[Number(k)] = { key: Number(k), note, word: cands[i].word, targetPitch: t, score: scores[i], source,
                       alternatives: alternatives(cands, weights, i) };
  }
  return out;
}

// ---------------------------------------------------------------- relational mode
export const BANDS = { close: [0.30, 0.55], medium: [0.18, 0.30], far: [0.08, 0.18] } as const;   // cosine similarity
export type Band = keyof typeof BANDS;
export const PER_BAND = 12;
const DIRECTION_WEIGHT = 6;        // nats for the largest possible move the right way in pitch + brightness

export const bandFor = (semitones: number): Band => (Math.abs(semitones) <= 2 ? "close" : Math.abs(semitones) <= 6 ? "medium" : "far");

/** Per band, words spread over low/middle/high pitch so rising and falling steps both have somewhere to go. */
export function bandCandidates(lex: Lexicon, chain: string[]): Candidate[] {
  const i = lex.index.get(chain[chain.length - 1]);
  if (i === undefined) return [];
  const ex = excluder(chain);
  const sims = lex.similarities(i);
  const order = Array.from(sims.keys()).sort((a, b) => sims[b] - sims[a]);
  const out: Candidate[] = [];
  for (const [band, [lo, hi]] of Object.entries(BANDS) as [Band, readonly [number, number]][]) {
    const pool = order.filter((j) => j !== i && sims[j] >= lo && sims[j] < hi && !ex(lex.words[j]));
    const third = (j: number) => { const p = lex.rating(j, "pitch"); return p <= 4 ? 0 : p >= 6 ? 2 : 1; };
    // spread across the band, not just its most similar edge, so a leap can land anywhere in it
    const spreadAcross = (xs: number[], n: number) =>
      xs.length <= n ? xs : Array.from({ length: n }, (_, k) => xs[Math.round((k * (xs.length - 1)) / (n - 1))]);
    const picked: number[] = [];
    for (const s of [0, 1, 2]) picked.push(...spreadAcross(pool.filter((j) => third(j) === s), PER_BAND / 3));
    for (const j of pool) if (picked.length < PER_BAND && !picked.includes(j)) picked.push(j);
    out.push(...picked.map((j) => candidate(lex, j, sims[j], { band })));
  }
  return out;
}

/** In nats. Log-prob is renormalised within the band so leaps aren't penalised for being far. */
export function stepScore(c: Candidate, bandLogP: number | null, semitones: number,
                          last: { pitch: number; brightness: number }, settings: Settings) {
  const chain = bandLogP ?? 2 * c.sim;
  const move = ((c.pitch - last.pitch) + (c.brightness - last.brightness)) / 16;   // -1 .. 1
  const dirFit = semitones === 0 ? 0 : DIRECTION_WEIGHT * Math.sign(semitones) * move;
  const tone = toneFit(c, settings);
  return { chain, dirFit, toneFit: tone, total: chain + dirFit + tone };
}

const ECHO_WEIGHT = 5;      // nats per unit of move match (cosine)

/** In nats. Log-prob is renormalised within the echo group. */
export function echoScore(c: Candidate, groupLogP: number | null, settings: Settings) {
  const chain = groupLogP ?? 2 * c.sim;
  const shapeFit = ECHO_WEIGHT * (c.match ?? 0);
  const tone = toneFit(c, settings);
  return { chain, shapeFit, toneFit: tone, total: chain + shapeFit + tone };
}

/** The echo group if the key continues a motif, else its band. */
export function poolFor(cands: Candidate[], band: Band, echo?: EchoPlan): Candidate[] {
  const pool = echo ? cands.filter((c) => c.group === echo.group) : cands.filter((c) => c.band === band && c.group === undefined);
  return pool.length ? pool : cands.filter((c) => c.group === undefined);
}

export function decideRelational(cands: Candidate[], notes: Record<number, string>, prevNote: string,
                                 last: { pitch: number; brightness: number }, settings: Settings,
                                 source: Decision["source"], rng: () => number = Math.random,
                                 echoes: Record<number, EchoPlan> = {}): Record<number, Decision> {
  const out: Record<number, Decision> = {};
  for (const [k, note] of Object.entries(notes)) {
    const semitones = midi(note) - midi(prevNote);
    const band = bandFor(semitones);
    const echo = echoes[Number(k)];
    const use = poolFor(cands, band, echo);
    if (!use.length) continue;
    const z = use.every((c) => c.p !== null) ? use.reduce((a, c) => a + c.p!, 0) : null;
    const scores = use.map((c) => {
      const lp = z ? Math.log(c.p! / z + 1e-6) : null;
      return (echo ? echoScore(c, lp, settings) : stepScore(c, lp, semitones, last, settings)).total;
    });
    const { i, weights } = draw(scores, settings, rng);
    out[Number(k)] = { key: Number(k), note, word: use[i].word, targetPitch: NaN, score: scores[i], source,
                       step: { semitones, band }, ...(echo ? { echo: { ...echo, match: use[i].match ?? 0 } } : {}),
                       alternatives: alternatives(use, weights, i) };
  }
  return out;
}

/** Mean pairwise cosine similarity: low = the chain has scattered. */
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
