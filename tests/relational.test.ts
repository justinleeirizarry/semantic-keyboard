// Relational mode: candidates come from calibrated similarity bands (never the synonym zone), and the direction of
// the step tilts the choice -- rising steps pick words that move up in pitch and brightness, falling steps down.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Lexicon } from "../src/engine/lexicon";
import { ALTERNATIVES, BANDS, bandCandidates, bandFor, decideRelational, PER_BAND } from "../src/engine/brain";

const M = (f: string) => new URL(`../public/model/${f}`, import.meta.url);
const buf = readFileSync(M("word_vectors.bin"));
const lex = new Lexicon(JSON.parse(readFileSync(M("word_ratings.json"), "utf8")), JSON.parse(readFileSync(M("word_vectors.json"), "utf8")),
  buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
let seed = 11;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const words = Array.from({ length: 60 }, () => lex.words[Math.floor(rng() * lex.words.length)]);

describe("relational mode", () => {
  it("maps interval size to bands", () => {
    expect([0, 1, 2, -2].map(bandFor)).toEqual(["close", "close", "close", "close"]);
    expect([3, 5, -6].map(bandFor)).toEqual(["medium", "medium", "medium"]);
    expect([7, 12, -12].map(bandFor)).toEqual(["far", "far", "far"]);
  });

  it("draws candidates inside their band, never from the synonym zone", () => {
    for (const w of words) {
      const cands = bandCandidates(lex, [w]);
      for (const c of cands) {
        const [lo, hi] = BANDS[c.band!];
        expect(c.sim).toBeGreaterThanOrEqual(lo);
        expect(c.sim).toBeLessThan(hi);
        expect(c.word).not.toBe(w);
      }
      for (const b of ["close", "medium", "far"] as const) expect(cands.filter((c) => c.band === b).length).toBeLessThanOrEqual(PER_BAND);
    }
  });

  it("rising steps move words up, falling steps down", () => {
    const notes = { 0: "C4", 7: "C5", 100: "C#4" } as Record<number, string>;
    let up = 0, down = 0;
    for (const w of words) {
      const cands = bandCandidates(lex, [w]);
      const last = { pitch: lex.rating(w, "pitch"), brightness: lex.rating(w, "brightness") };
      // from G4: C5 is +5 (medium band, up), C4 is -7 (far band, down)
      const d = decideRelational(cands, notes, "G4", last, { tone: 50, mode: 0, mapping: "relational" }, "fallback", rng);
      const move = (word: string) => (lex.rating(word, "pitch") - last.pitch) + (lex.rating(word, "brightness") - last.brightness);
      up += move(d[7].word) / words.length;
      down += move(d[0].word) / words.length;
      expect(d[7].step).toEqual({ semitones: 5, band: "medium" });
      expect(d[0].step).toEqual({ semitones: -7, band: "far" });
    }
    console.log(`mean move: rising step ${up.toFixed(2)}, falling step ${down.toFixed(2)} (pitch + brightness rating points)`);
    expect(up).toBeGreaterThan(0);
    expect(down).toBeLessThan(0);
  });

  it("keeps each key's likeliest words for Select, most likely first, with the played word among them", () => {
    const notes = { 0: "C4", 4: "E4", 7: "G4" } as Record<number, string>;
    for (const w of words.slice(0, 20)) {
      const cands = bandCandidates(lex, [w]);
      if (!cands.length) continue;
      for (const d of Object.values(decideRelational(cands, notes, "C4", { pitch: 5, brightness: 5 },
                                                     { tone: 50, mode: 60, mapping: "relational" }, "fallback", rng))) {
        const alts = d.alternatives!;
        expect(alts.length).toBeGreaterThanOrEqual(Math.min(2, cands.length));
        expect(alts.length).toBeLessThanOrEqual(ALTERNATIVES + 1);
        expect(alts.map((a) => a.word)).toContain(d.word);
        const top = alts.slice(0, ALTERNATIVES).map((a) => a.chance);
        expect(top).toEqual([...top].sort((a, b) => b - a));
        expect(alts.reduce((a, b) => a + b.chance, 0)).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });
});
