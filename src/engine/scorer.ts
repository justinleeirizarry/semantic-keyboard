// Asks the System One model a question: every option is scored in one batch, then a temperature-scaled softmax
// over the options gives calibrated probabilities (temperatures from temps.json, one per question type).
import type { InferenceSession, Tensor as OrtTensor } from "onnxruntime-web";
import type { WordPieceTokenizer } from "./tokenizer";

export type QuestionType = "choice" | "score" | "noul";

type TensorCtor = new (type: "int64", data: BigInt64Array, dims: number[]) => OrtTensor;

export class Scorer {
  private session: InferenceSession;
  private tokenizer: WordPieceTokenizer;
  private temps: Record<QuestionType, number>;
  private Tensor: TensorCtor;

  constructor(session: InferenceSession, tokenizer: WordPieceTokenizer, temps: Record<QuestionType, number>, Tensor: TensorCtor) {
    this.session = session;
    this.tokenizer = tokenizer;
    this.temps = temps;
    this.Tensor = Tensor;
  }

  async ask(state: string, question: string, options: string[], type: QuestionType = "choice"): Promise<number[]> {
    return softmax(await this.logits(state, question, options, type));
  }

  /** Temperature-scaled logits, one per option. Each option is scored on its own, so these can be cached per option
   *  and a softmax over any subset gives the same answer as asking about that subset. */
  async logits(state: string, question: string, options: string[], type: QuestionType = "choice"): Promise<number[]> {
    const text = `${state} ${question}`.trim();
    const encs = options.map((o) => this.tokenizer.encodePair(text, o));
    const len = Math.max(...encs.map((e) => e.ids.length));
    const n = encs.length;
    const ids = new BigInt64Array(n * len), mask = new BigInt64Array(n * len), types = new BigInt64Array(n * len);
    encs.forEach((e, i) => {
      e.ids.forEach((id, j) => {
        ids[i * len + j] = BigInt(id);
        mask[i * len + j] = 1n;
        types[i * len + j] = BigInt(e.typeIds[j]);
      });
    });
    const out = await this.session.run({
      input_ids: new this.Tensor("int64", ids, [n, len]),
      attention_mask: new this.Tensor("int64", mask, [n, len]),
      token_type_ids: new this.Tensor("int64", types, [n, len]),
    });
    return Array.from(out.logits.data as Float32Array, (x) => x / this.temps[type]);
  }
}

export function softmax(logits: number[]): number[] {
  const max = Math.max(...logits);
  const exp = logits.map((x) => Math.exp(x - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map((x) => x / sum);
}
