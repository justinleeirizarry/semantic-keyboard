// Decides what every key would play next. One set of candidates per step, scored once by the model ("which word
// should the next key play?"), then chosen per key:
//   relational mode -- the interval from the previous key sets the step: its size picks a band of similarity to the
//     last word (repeat or step = close association, leap = distant one), its direction pulls pitch and brightness
//     up or down. The shape of what's played becomes the shape of the word path.
//   absolute mode -- each key wants a fixed pitch (C4 low ... E6 high).
// The tone slider tilts towards dark or bright words in both. Before the model is ready (or while it is thinking)
// the same ranking runs on similarity alone, so a key always has an answer.
import type { Lexicon } from "./lexicon";

export const NEXT_QUESTION = "Which word should the next key play?";
export const COHERENCE_QUESTION = "Is this word chain still coherent?";

export type Mapping = "relational" | "absolute";
export interface Settings { tone: number; mode: number; mapping: Mapping } // sliders 0-100, key mapping
export interface Candidate {
  word: string; sim: number; p: number | null; pitch: number; brightness: number; band?: Band;
  group?: number; match?: number;   // echo candidates: which remembered move they replay, and how well (cosine)
  dir?: number[];                   // position along the named directions (for the word map)
}
export interface StepShape { semitones: number; band: Band }
/** A key that continues a repeated motif replays the move from word `from[0]` to `from[1]` (chain step `at`). */
export interface EchoPlan { group: number; at: number; length: number; from: [string, string]; towards: string[] }   // towards: plain words for the move, biggest first ("brighter", "calmer")
export interface Decision {
  key: number; note: string; word: string; targetPitch: number; score: number;
  source: "model" | "fallback" | "start"; step?: StepShape;
  echo?: EchoPlan & { match: number };
  alternatives?: Alternative[];   // the key's likeliest words, most likely first (always includes the one played)
}
/** A word a key could have played, and its chance of being the one played. */
export interface Alternative { word: string; chance: number; match?: number }
export const ALTERNATIVES = 5;

/** The likeliest few of a key's words, by their chance of being drawn, plus the drawn one if it isn't among them. */
function alternatives(words: { word: string; match?: number }[], weights: number[], drawn: number): Alternative[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const order = weights.map((_, i) => i).sort((a, b) => weights[b] - weights[a]);
  const top = order.slice(0, ALTERNATIVES);
  if (!top.includes(drawn)) top.push(drawn);
  return top.map((i) => ({ word: words[i].word, chance: weights[i] / sum,
                           ...(words[i].match !== undefined ? { match: words[i].match } : {}) }));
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
    out[Number(k)] = { key: Number(k), note, word: cands[i].word, targetPitch: t, score: scores[i], source,
                       alternatives: alternatives(cands, w, i) };
  }
  return out;
}

// ---------------------------------------------------------------- relational mode
// Band edges from the data (pt1-system-one/tools/calibrate_bands.py, Numberbatch vectors): direct associations have
// median similarity 0.22 and 90th percentile 0.55; two-step associations median 0.12; random pairs median 0.02.
export const BANDS = { close: [0.30, 0.55], medium: [0.18, 0.30], far: [0.08, 0.18] } as const;
export type Band = keyof typeof BANDS;
export const PER_BAND = 12;        // candidates per band (36 in all: about as fast as absolute mode's 32)
const DIRECTION_WEIGHT = 6;        // nats for the largest possible move the right way in pitch + brightness
                                   // (1.5 was drowned by the model's preferences: falling scales didn't fall)

export const bandFor = (semitones: number): Band => (Math.abs(semitones) <= 2 ? "close" : Math.abs(semitones) <= 6 ? "medium" : "far");

/** Candidates for every band: the most similar non-repeating words inside each band, spread over low, middle and
 *  high pitch so a rising or a falling step always has somewhere to go. Nothing above the close band (synonyms). */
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
    // within each pitch third, take words spread across the band (not just its most similar edge), so a leap
    // really can land anywhere from just-related to far
    const spreadAcross = (xs: number[], n: number) =>
      xs.length <= n ? xs : Array.from({ length: n }, (_, k) => xs[Math.round((k * (xs.length - 1)) / (n - 1))]);
    const picked: number[] = [];
    for (const s of [0, 1, 2]) picked.push(...spreadAcross(pool.filter((j) => third(j) === s), PER_BAND / 3));
    for (const j of pool) if (picked.length < PER_BAND && !picked.includes(j)) picked.push(j);
    out.push(...picked.map((j) => ({ word: lex.words[j], sim: sims[j], p: null, band,
      pitch: lex.rating(j, "pitch"), brightness: lex.rating(j, "brightness") })));
  }
  return out;
}

/** How much a candidate suits a relational step, in nats: fits the chain (model log-probability renormalised within
 *  the band, so leaps aren't penalised for being far) + moves pitch and brightness the way the melody moved + tone. */
export function stepScore(c: Candidate, bandLogP: number | null, semitones: number,
                          last: { pitch: number; brightness: number }, settings: Settings) {
  const tone = (settings.tone - 50) / 50;
  const chain = bandLogP ?? 2 * c.sim;
  const move = ((c.pitch - last.pitch) + (c.brightness - last.brightness)) / 16;   // -1 .. 1
  const dirFit = semitones === 0 ? 0 : DIRECTION_WEIGHT * Math.sign(semitones) * move;
  const toneFit = TONE_WEIGHT * tone * (c.brightness - 5) / 4;
  return { chain, dirFit, toneFit, total: chain + dirFit + toneFit };
}

export const ECHO_WEIGHT = 5;      // nats per unit of move match (cosine) for echoing keys (experiment_offsets3.py)

/** How much a candidate suits an echoing key, in nats: fits the chain (model log-probability renormalised within the
 *  echo group) + how well its move matches the remembered one + tone. */
export function echoScore(c: Candidate, groupLogP: number | null, settings: Settings) {
  const tone = (settings.tone - 50) / 50;
  const chain = groupLogP ?? 2 * c.sim;
  const shapeFit = ECHO_WEIGHT * (c.match ?? 0);
  const toneFit = TONE_WEIGHT * tone * (c.brightness - 5) / 4;
  return { chain, shapeFit, toneFit, total: chain + shapeFit + toneFit };
}

/** The candidates a relational key chooses among: its echo group if it continues a motif, else its band. */
export function poolFor(cands: Candidate[], band: Band, echo?: EchoPlan): Candidate[] {
  const pool = echo ? cands.filter((c) => c.group === echo.group) : cands.filter((c) => c.band === band && c.group === undefined);
  return pool.length ? pool : cands.filter((c) => c.group === undefined);
}

export function decideRelational(cands: Candidate[], notes: Record<number, string>, prevNote: string,
                                 last: { pitch: number; brightness: number }, settings: Settings,
                                 source: Decision["source"], rng: () => number = Math.random,
                                 echoes: Record<number, EchoPlan> = {}): Record<number, Decision> {
  const temp = 0.05 + (settings.mode / 100) * 0.95;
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
    const max = Math.max(...scores);
    const w = scores.map((s) => Math.exp((s - max) / temp));
    let r = rng() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < w.length - 1 && (r -= w[i]) > 0) i++;
    out[Number(k)] = { key: Number(k), note, word: use[i].word, targetPitch: NaN, score: scores[i], source,
                       step: { semitones, band }, ...(echo ? { echo: { ...echo, match: use[i].match ?? 0 } } : {}),
                       alternatives: alternatives(use, w, i) };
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
