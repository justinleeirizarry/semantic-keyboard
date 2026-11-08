// The TypeScript tokenizer and scorer must reproduce the Python reference (fixtures made with HF `tokenizers` and
// onnxruntime from the same model files).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as ort from "onnxruntime-web";
import { WordPieceTokenizer } from "../src/engine/tokenizer";
import { Scorer, type QuestionType } from "../src/engine/scorer";

const model = (f: string) => new URL(`../public/model/${f}`, import.meta.url);
const tokenizer = new WordPieceTokenizer(JSON.parse(readFileSync(model("tokenizer.json"), "utf8")));

describe("tokenizer", () => {
  const fixtures = JSON.parse(readFileSync(new URL("./tokenizer_fixtures.json", import.meta.url), "utf8"));
  for (const f of fixtures) {
    it(`matches HF tokenizers: ${JSON.stringify(f.a).slice(0, 40)}`, () => {
      const e = tokenizer.encodePair(f.a, f.b);
      // the reference fixtures are untruncated; compare against the same truncation rule
      const ref = f.ids.length <= tokenizer.maxLen ? f : null;
      if (ref) {
        expect(e.ids).toEqual(ref.ids);
        expect(e.typeIds).toEqual(ref.typeIds);
      } else {
        expect(e.ids.length).toBe(tokenizer.maxLen);
        expect(e.ids[0]).toBe(tokenizer.cls);
        expect(e.ids.at(-1)).toBe(tokenizer.sep);
      }
    });
  }
});

describe("model", () => {
  it("matches onnxruntime (Python) probabilities", async () => {
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(readFileSync(model("model.int8.onnx")));
    const temps = JSON.parse(readFileSync(model("temps.json"), "utf8")).temps;
    const scorer = new Scorer(session, tokenizer, temps, ort.Tensor as never);
    const fixtures = JSON.parse(readFileSync(new URL("./model_fixtures.json", import.meta.url), "utf8"));
    for (const f of fixtures) {
      const p = await scorer.ask(f.state, f.question, f.options, f.type as QuestionType);
      p.forEach((x, i) => expect(x).toBeCloseTo(f.probs[i], 3));
    }
  }, 60_000);
});
