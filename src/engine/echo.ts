// Echoes: replay a motif (in any key) and the word path repeats the same moves along the named directions
// (see Lexicon.directions) from wherever it is now.
import { BANDS, bandFor, candidate, excluder, midi, type Candidate, type EchoPlan } from "./brain";
import type { Lexicon } from "./lexicon";

const ECHO_POOL = 60;              // nearest words in the step's band to consider
export const ECHO_K = 16;          // best-matching moves handed to the model
const MIN_MOTIF = 2;               // one interval alone repeats all the time
const MAX_MOTIF = 8;               // caps the search
const MIN_MOVE = 0.2;              // in rating standard deviations; smaller moves have no shape
export const MIN_MATCH = 0.5;      // cosine; below this a key takes a normal step

const COMPARATIVE: Record<string, string> = {
  dark: "darker", bright: "brighter", cold: "colder", warm: "warmer", calm: "calmer", energetic: "more energetic",
  light: "less heavy", heavy: "heavier", sad: "sadder", happy: "happier",
};

/** The move's one or two biggest changes, e.g. ["brighter", "calmer"]. */
export function describeMove(lex: Lexicon, move: number[]): string[] {
  const d = lex.directions;
  if (!d) return [];
  return move.map((v, k) => ({ v, k })).filter(({ v }) => Math.abs(v) >= 0.3)
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 2)
    .map(({ v, k }) => { const w = d.labels[d.dims[k]][v > 0 ? 1 : 0]; return COMPARATIVE[w] ?? w; });
}

/** A turn or a jump of more than 2 keys. Plain scales are left to Melody mode's usual direction rule. */
export function hasShape(intervals: number[]): boolean {
  const moves = intervals.filter((x) => x !== 0);
  return moves.some((x) => Math.abs(x) > 2) || (moves.some((x) => x > 0) && moves.some((x) => x < 0));
}

/** Longest transposed repeat of the latest intervals wins, then the earliest. `at` is the step from note `at` to `at + 1`. */
export function findMotif(intervals: number[], next: number): { at: number; length: number } | null {
  const cur = [...intervals, next], m = cur.length;
  for (let L = Math.min(MAX_MOTIF, Math.floor(m / 2)); L >= MIN_MOTIF; L--) {
    const tail = cur.slice(m - L);
    if (!hasShape(tail)) continue;
    for (let s = 0; s + L <= m - L; s++)
      if (tail.every((x, k) => cur[s + k] === x)) return { at: s + L - 1, length: L };
  }
  return null;
}

export function moveMatch(a: number[], b: number[]): number {
  let ab = 0, aa = 0, bb = 0;
  for (let k = 0; k < a.length; k++) { ab += a[k] * b[k]; aa += a[k] * a[k]; bb += b[k] * b[k]; }
  return ab / (Math.sqrt(aa * bb) + 1e-9);
}

/** One candidate group per remembered step, shared by the keys that echo it. `played[i]` is the note of `chain[i]`. */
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
  const groups = new Map<number, number | null>();   // remembered step -> group id, null if nothing matches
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
      const top = pool.filter((p) => p.match >= MIN_MATCH).slice(0, ECHO_K);
      if (top.length) {
        id = groups.size;
        towards.set(at, describeMove(lex, move));
        for (const { j, match } of top)
          candidates.push(candidate(lex, j, s[j], { band, group: id, match }));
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
