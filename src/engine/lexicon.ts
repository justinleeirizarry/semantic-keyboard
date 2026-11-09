// The playable words: per-word ratings (1-9 on each dimension) and unit-length word vectors (ConceptNet Numberbatch),
// for finding candidates (nearest neighbours) and steering them (pitch, brightness, ...).

export interface RatingsJson { dims: string[]; words: Record<string, (number | null)[]> }
export interface VectorsJson { dim: number; dtype: "float16"; words: string[] }
/** Each word's position along a few named directions (brightness, warmth, energy, weight, mood), learned from the
 *  ratings; float32, words x dims, same word order as the vectors. A step's "move" is the difference of positions. */
export interface DirectionsJson { dims: string[]; labels: Record<string, [string, string]>; dtype: "float32"; count: number }

/** IEEE 754 half -> float. */
function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

export class Lexicon {
  readonly words: string[];
  readonly index: Map<string, number>;
  private dimIdx: Map<string, number>;
  private ratings: (number | null)[][];
  private vecs: Float32Array;
  readonly dim: number;
  /** Named directions, or null when the bundle has none (echoes are then off). */
  readonly directions: { dims: string[]; labels: Record<string, [string, string]>; pos: Float32Array } | null;

  constructor(ratings: RatingsJson, vectors: VectorsJson, vectorData: ArrayBuffer,
              directions?: { meta: DirectionsJson; data: ArrayBuffer } | null) {
    this.words = vectors.words;
    this.index = new Map(this.words.map((w, i) => [w, i]));
    this.dimIdx = new Map(ratings.dims.map((d, i) => [d, i]));
    this.ratings = this.words.map((w) => ratings.words[w] ?? []);
    this.dim = vectors.dim;
    const half = new Uint16Array(vectorData);
    this.vecs = new Float32Array(half.length);
    for (let i = 0; i < half.length; i++) this.vecs[i] = halfToFloat(half[i]);
    const pos = directions ? new Float32Array(directions.data) : null;
    this.directions = directions && pos && directions.meta.count === this.words.length
      && pos.length === this.words.length * directions.meta.dims.length
      ? { dims: directions.meta.dims, labels: directions.meta.labels, pos } : null;
  }

  /** A word's position along the named directions (empty when there are none). */
  position(word: string | number): number[] {
    const d = this.directions, i = typeof word === "number" ? word : this.index.get(word);
    if (!d || i === undefined) return [];
    const n = d.dims.length;
    return Array.from(d.pos.subarray(i * n, i * n + n));
  }

  /** The move from word a to word b along the named directions (empty when there are none). */
  move(a: number, b: number): number[] {
    const d = this.directions;
    if (!d) return [];
    const n = d.dims.length;
    return Array.from({ length: n }, (_, k) => d.pos[b * n + k] - d.pos[a * n + k]);
  }

  /** Rating 1-9 (5 when missing). */
  rating(word: string | number, dim: string): number {
    const i = typeof word === "number" ? word : this.index.get(word);
    const r = i === undefined ? undefined : this.ratings[i][this.dimIdx.get(dim)!];
    return r ?? 5;
  }

  /** Cosine similarity of word i to every word (vectors are unit length). */
  similarities(i: number): Float32Array {
    const d = this.dim, sims = new Float32Array(this.words.length), v = this.vecs;
    const off = i * d;
    for (let j = 0; j < this.words.length; j++) {
      let s = 0;
      const o = j * d;
      for (let k = 0; k < d; k++) s += v[off + k] * v[o + k];
      sims[j] = s;
    }
    return sims;
  }

  /** The k most similar words to `word`, skipping `exclude`. */
  neighbours(word: string, k: number, exclude: (w: string) => boolean = () => false): { word: string; sim: number }[] {
    const i = this.index.get(word);
    if (i === undefined) return [];
    const sims = this.similarities(i);
    const order = Array.from(sims.keys()).sort((a, b) => sims[b] - sims[a]);
    const out: { word: string; sim: number }[] = [];
    for (const j of order) {
      if (j === i || exclude(this.words[j])) continue;
      out.push({ word: this.words[j], sim: sims[j] });
      if (out.length === k) break;
    }
    return out;
  }
}
