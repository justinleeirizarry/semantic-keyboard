// Echoes: a repeated (or transposed) motif replays the same moves along the named directions.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Lexicon } from "../src/engine/lexicon";
import { bandCandidates, decideRelational, midi } from "../src/engine/brain";
import { describeMove, ECHO_K, echoPlans, findMotif, hasShape, MIN_MATCH, moveMatch } from "../src/engine/echo";

const M = (f: string) => new URL(`../public/model/${f}`, import.meta.url);
const bin = (f: string) => { const b = readFileSync(M(f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (f: string) => JSON.parse(readFileSync(M(f), "utf8"));
const lex = new Lexicon(json("word_ratings.json"), json("word_vectors.json"), bin("word_vectors.bin"),
                        { meta: json("word_directions.json"), data: bin("word_directions.bin") });
let seed = 7;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const intervalsOf = (notes: string[]) => notes.slice(1).map((n, i) => midi(n) - midi(notes[i]));

describe("motif matching", () => {
  it("finds an exact repeat and points at the step it continues", () => {
    // C E G | C E -> next G repeats C E G: intervals [4, 3] at 0..1, so the key echoes step 1 (E -> G)
    const iv = intervalsOf(["C4", "E4", "G4", "C4", "E4"]);
    expect(findMotif(iv, 3)).toEqual({ at: 1, length: 2 });
  });

  it("finds a transposed repeat (any key)", () => {
    const iv = intervalsOf(["C4", "E4", "G4", "D4", "F#4"]);   // D F# A is C E G two keys up
    expect(findMotif(iv, 3)).toEqual({ at: 1, length: 2 });
  });

  it("needs two intervals with a shape, and doesn't match a different shape", () => {
    expect(findMotif(intervalsOf(["C4", "E4", "C5"]), 4)).toBeNull();          // only one interval repeats
    expect(findMotif(intervalsOf(["C4", "C4", "C4", "C4"]), 0)).toBeNull();    // repeated notes are not a motif
    expect(findMotif(intervalsOf(["C4", "D4", "E4", "F4", "G4"]), 2)).toBeNull();   // nor is a plain scale
    expect(findMotif(intervalsOf(["C4", "E4", "G4", "C4", "E4"]), 2)).toBeNull();
    expect([[0, 0], [2, 2], [-1, -2], [0, 2]].map(hasShape)).toEqual([false, false, false, false]);
    expect([[2, -2], [4, 3], [12, -12], [2, 2, -4]].map(hasShape)).toEqual([true, true, true, true]);
  });

  it("prefers the longest repeat, then the first time it was played", () => {
    // A: +2 +2 -4 played three times; on the third time the 3-interval repeat of the first statement wins
    const notes = ["C4", "D4", "E4", "C4", "D4", "E4", "C4", "D4", "E4"];
    expect(findMotif(intervalsOf(notes), -4)).toEqual({ at: 2, length: 3 });
    expect(findMotif(intervalsOf(["C4", "E4", "D4", "G4", "C4", "E4"]), -2)).toEqual({ at: 1, length: 2 });
  });

  it("never matches a stretch with itself", () => {
    expect(findMotif([5], 5)).toBeNull();        // [5, 5] would need an earlier [5, 5]
    expect(findMotif([5, 5], 5)).toBeNull();     // earlier stretch must end before the current one starts
    expect(findMotif([5, 5, 5], 5)).toEqual({ at: 1, length: 2 });
  });
});

describe("move matching", () => {
  it("measures moves along the named directions", () => {
    expect(lex.directions?.dims).toEqual(["brightness", "warmth", "arousal", "weight", "valence"]);
    expect(moveMatch([1, 0, 0, 0, 0], [2, 0, 0, 0, 0])).toBeCloseTo(1);
    expect(moveMatch([1, 0, 0, 0, 0], [-1, 0, 0, 0, 0])).toBeCloseTo(-1);
    const i = (w: string) => lex.index.get(w)!;
    expect(describeMove(lex, lex.move(i("funeral"), i("sunshine")))).toContain("brighter");
  });

  it("keys that repeat a motif replay its moves; the others don't echo", () => {
    const words = lex.words.filter((w) => lex.rating(w, "evocative") >= 7);
    const motif = ["C4", "E4", "G4"], again = ["D4", "F#4"], next = "A4";   // C E G, then D F# -> A
    const notes = { 0: next, 1: "B4", 2: "D4" } as Record<number, string>;
    const matches: number[] = [], random: number[] = [];
    let echoed = 0, tried = 0;
    for (let t = 0; t < 40; t++) {
      // a word path for the first statement (random but connected), then two more words
      const chain = [words[Math.floor(rng() * words.length)]];
      while (chain.length < motif.length + again.length) {
        const nb = lex.neighbours(chain.at(-1)!, 20, (w) => chain.includes(w));
        chain.push(nb[Math.floor(rng() * nb.length)].word);
      }
      const played = [...motif, ...again];
      const { plans, candidates } = echoPlans(lex, chain, played, notes);
      tried++;
      expect(plans[1]).toBeUndefined();                     // F# -> B is +5, not the motif's +3
      expect(plans[2]).toBeUndefined();
      if (!plans[0]) continue;                              // no word matched the move well enough: a normal step
      echoed++;
      expect(plans[0]).toMatchObject({ at: 1, length: 2, from: [chain[1], chain[2]] });
      const group = candidates.filter((c) => c.group === plans[0].group);
      expect(group.length).toBeLessThanOrEqual(ECHO_K);
      for (const c of group) expect(c.band).toBe("medium");   // +3 keys: a medium move, like the original
      for (const c of group) expect(c.match).toBeGreaterThanOrEqual(MIN_MATCH);   // no weak echoes
      const last = { pitch: lex.rating(chain.at(-1)!, "pitch"), brightness: lex.rating(chain.at(-1)!, "brightness") };
      const d = decideRelational([...bandCandidates(lex, chain), ...candidates], notes, "F#4", last, { tone: 50, mode: 0, mapping: "relational" }, "fallback", rng, plans);
      expect(d[0].echo).toBeDefined();
      expect(d[1].echo).toBeUndefined();
      matches.push(d[0].echo!.match);
      // a random word from the same group, for comparison
      random.push(moveMatch(lex.move(lex.index.get(chain.at(-1)!)!, lex.index.get(group[Math.floor(rng() * group.length)].word)!),
                            lex.move(lex.index.get(chain[1])!, lex.index.get(chain[2])!)));
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    console.log(`echoed ${echoed}/${tried}; move match of the echo ${mean(matches).toFixed(2)} (random member of its group ${mean(random).toFixed(2)})`);
    expect(echoed / tried).toBeGreaterThan(0.7);
    expect(mean(matches)).toBeGreaterThan(0.6);
  });
});
