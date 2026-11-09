// Echoes: play a motif again (in any key) and the word path repeats the same shape of moves from wherever it is now.
//
// Every step between two words is a "move" along a few named directions (brightness, warmth, energy, weight, mood:
// each word's position on them is learned from the ratings, see Lexicon.directions). When the last few intervals
// you played -- ending with the key about to be pressed -- repeat an earlier stretch of the melody, that key replays
// the move the earlier stretch made at the same point: its candidates are the words at the step's usual distance
// whose move best matches the remembered one, and the model picks the most sensible of them.
// Tuning (pt1-system-one/tools/experiment_offsets3.py): the 16 best-matching of the 60 nearest words in the band,
// score = model log-probability within those 16 + 5 x move match. Move match 0.71 on single steps, 0.68-0.69 over
// whole 3-4 note motifs, with about as many association-linked words as a normal step.
import { BANDS, bandFor, excluder, midi, type Candidate, type EchoPlan } from "./brain";
import type { Lexicon } from "./lexicon";

export const ECHO_POOL = 60;       // nearest words in the step's band to consider
export const ECHO_K = 16;          // best-matching moves handed to the model (8 = shape over sense; tune by ear)
export const MIN_MOTIF = 2;        // intervals that must repeat (one interval alone repeats all the time)
const MAX_MOTIF = 8;               // longer repeats count as this long (keeps the search cheap)
const MIN_MOVE = 0.2;              // a remembered move smaller than this (in rating standard deviations) has no shape
export const MIN_MATCH = 0.5;      // only words that match the move at least this well can echo; none -> a normal step

const COMPARATIVE: Record<string, string> = {
  dark: "darker", bright: "brighter", cold: "colder", warm: "warmer", calm: "calmer", energetic: "more energetic",
  light: "less heavy", heavy: "heavier", sad: "sadder", happy: "happier",
};

/** A move in plain words: its one or two biggest changes, e.g. ["brighter", "calmer"]. */
export function describeMove(lex: Lexicon, move: number[]): string[] {
  const d = lex.directions;
  if (!d) return [];
  return move.map((v, k) => ({ v, k })).filter(({ v }) => Math.abs(v) >= 0.3)
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 2)
    .map(({ v, k }) => { const w = d.labels[d.dims[k]][v > 0 ? 1 : 0]; return COMPARATIVE[w] ?? w; });
}

/** Does a stretch of intervals have a shape worth echoing? A turn (up and down) or a jump of more than 2 keys.
 *  Plain runs -- the same key again, or a scale going one way -- don't: Melody mode's usual rule already handles
 *  them (moving right brightens, left darkens), and echoing would replace it whenever a scale repeats its steps. */
export function hasShape(intervals: number[]): boolean {
  const moves = intervals.filter((x) => x !== 0);
  return moves.some((x) => Math.abs(x) > 2) || (moves.some((x) => x > 0) && moves.some((x) => x < 0));
}

/** The earlier step a key would echo: the last intervals (ending with `next`) repeat an earlier stretch of the
 *  melody, transposition allowed, and have a shape (see hasShape). Longest repeat wins, then the earliest (the
 *  motif's first statement). `at` is the index of the remembered interval, i.e. the step from note `at` to `at + 1`. */
export function findMotif(intervals: number[], next: number): { at: number; length: number } | null {
  const cur = [...intervals, next], m = cur.length;
  for (let L = Math.min(MAX_MOTIF, Math.floor(m / 2)); L >= MIN_MOTIF; L--) {
    const tail = cur.slice(m - L);
    if (!hasShape(tail)) continue;
    for (let s = 0; s + L <= m - L; s++)        // the earlier stretch ends before the current one starts
      if (tail.every((x, k) => cur[s + k] === x)) return { at: s + L - 1, length: L };
  }
  return null;
}

/** Cosine of two moves. */
export function moveMatch(a: number[], b: number[]): number {
  let ab = 0, aa = 0, bb = 0;
  for (let k = 0; k < a.length; k++) { ab += a[k] * b[k]; aa += a[k] * a[k]; bb += b[k] * b[k]; }
  return ab / (Math.sqrt(aa * bb) + 1e-9);
}

/** For every key that would continue a repeated motif: what it echoes, and its candidates (one group per remembered
 *  step, shared by the keys that echo it). `played` holds the note of each word in `chain`. */
export function echoPlans(lex: Lexicon, chain: string[], played: string[], notes: Record<number, string>):
    { plans: Record<number, EchoPlan>; candidates: Candidate[] } {
  const plans: Record<number, EchoPlan> = {}, candidates: Candidate[] = [];
  const li = lex.index.get(chain[chain.length - 1]);
  if (!lex.directions || li === undefined || played.length !== chain.length || chain.length < MIN_MOTIF + 1)
    return { plans, candidates };
  const pitches = played.map(midi);
  const intervals = pitches.slice(1).map((p, i) => p - pitches[i]);
  const ex = excluder(chain);
  let sims: Float32Array | null = null, order: number[] = [];
  const groups = new Map<number, number | null>();   // remembered step -> group id (null: nothing echoes well)
  const towards = new Map<number, string[]>();

  const groupFor = (at: number, semitones: number): number | null => {
    if (groups.has(at)) return groups.get(at)!;
    let id: number | null = null;
    const a = lex.index.get(chain[at]), b = lex.index.get(chain[at + 1]);
    const move = a !== undefined && b !== undefined ? lex.move(a, b) : [];
    if (move.length && Math.hypot(...move) >= MIN_MOVE) {
      if (!sims) { sims = lex.similarities(li); order = Array.from(sims.keys()).sort((x, y) => sims![y] - sims![x]); }
      const s = sims, band = bandFor(semitones), [lo, hi] = BANDS[band];
      const pool: { j: number; match: number }[] = [];
      for (const j of order) {
        if (j === li || s[j] < lo || s[j] >= hi || ex(lex.words[j])) continue;
        pool.push({ j, match: moveMatch(lex.move(li, j), move) });
        if (pool.length === ECHO_POOL) break;
      }
      pool.sort((x, y) => y.match - x.match);
      const top = pool.filter((p) => p.match >= MIN_MATCH).slice(0, ECHO_K);   // a weak match isn't an echo
      if (top.length) {
        id = groups.size;
        towards.set(at, describeMove(lex, move));
        for (const { j, match } of top)
          candidates.push({ word: lex.words[j], sim: s[j], p: null, band, group: id, match,
                            pitch: lex.rating(j, "pitch"), brightness: lex.rating(j, "brightness") });
      }
    }
    groups.set(at, id);
    return id;
  };

  for (const [k, note] of Object.entries(notes)) {
    const semitones = midi(note) - pitches[pitches.length - 1];
    const motif = findMotif(intervals, semitones);
    if (!motif) continue;
    const group = groupFor(motif.at, semitones);
    if (group !== null) plans[Number(k)] = { group, at: motif.at, length: motif.length,
                                             from: [chain[motif.at], chain[motif.at + 1]], towards: towards.get(motif.at)! };
  }
  return { plans, candidates };
}
