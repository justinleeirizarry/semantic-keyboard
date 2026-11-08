// BERT WordPiece tokenizer (uncased), matching the Hugging Face `tokenizers` config shipped with the model:
// BertNormalizer (clean text, CJK spacing, lowercase + strip accents), BertPreTokenizer (whitespace + punctuation),
// WordPiece ("##" continuation, [UNK] for words over 100 chars or with no match), pair template
// [CLS] A [SEP] B [SEP] with token types 0/1, longest-first truncation. tests/tokenizer.test.ts checks parity.

export interface Encoding {
  ids: number[];
  typeIds: number[];
}

interface TokenizerJson {
  model: { vocab: Record<string, number>; unk_token: string; max_input_chars_per_word: number };
  truncation?: { max_length: number } | null;
}

const isControl = (ch: string) => {
  if (ch === "\t" || ch === "\n" || ch === "\r") return false;
  return /\p{Cc}|\p{Cf}/u.test(ch);
};
const isWhitespace = (ch: string) => /\s/u.test(ch);
const isPunctuation = (ch: string) => {
  const c = ch.codePointAt(0)!;
  if ((c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126)) return true;
  return /\p{P}/u.test(ch);
};
const isCjk = (c: number) =>
  (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x20000 && c <= 0x2a6df) ||
  (c >= 0x2a700 && c <= 0x2b73f) || (c >= 0x2b740 && c <= 0x2b81f) || (c >= 0x2b820 && c <= 0x2ceaf) ||
  (c >= 0xf900 && c <= 0xfaff) || (c >= 0x2f800 && c <= 0x2fa1f);

export class WordPieceTokenizer {
  private vocab: Map<string, number>;
  private unk: number;
  private maxChars: number;
  readonly maxLen: number;
  readonly cls: number;
  readonly sep: number;

  constructor(json: TokenizerJson) {
    this.vocab = new Map(Object.entries(json.model.vocab));
    this.unk = this.vocab.get(json.model.unk_token)!;
    this.maxChars = json.model.max_input_chars_per_word;
    this.maxLen = json.truncation?.max_length ?? 64;
    this.cls = this.vocab.get("[CLS]")!;
    this.sep = this.vocab.get("[SEP]")!;
  }

  private normalize(text: string): string {
    let out = "";
    for (const ch of text) {
      const c = ch.codePointAt(0)!;
      if (c === 0 || c === 0xfffd || isControl(ch)) continue;
      if (isWhitespace(ch)) out += " ";
      else if (isCjk(c)) out += ` ${ch} `;
      else out += ch;
    }
    // lowercase, then strip accents (NFD, drop combining marks)
    return out.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");
  }

  private preTokenize(text: string): string[] {
    const words: string[] = [];
    let cur = "";
    for (const ch of text) {
      if (isWhitespace(ch)) {
        if (cur) words.push(cur);
        cur = "";
      } else if (isPunctuation(ch)) {
        if (cur) words.push(cur);
        words.push(ch);
        cur = "";
      } else cur += ch;
    }
    if (cur) words.push(cur);
    return words;
  }

  private wordPiece(word: string): number[] {
    const chars = Array.from(word);
    if (chars.length > this.maxChars) return [this.unk];
    const ids: number[] = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      let found = -1;
      while (start < end) {
        const piece = (start > 0 ? "##" : "") + chars.slice(start, end).join("");
        const id = this.vocab.get(piece);
        if (id !== undefined) { found = id; break; }
        end--;
      }
      if (found < 0) return [this.unk];
      ids.push(found);
      start = end;
    }
    return ids;
  }

  tokenize(text: string): number[] {
    return this.preTokenize(this.normalize(text)).flatMap((w) => this.wordPiece(w));
  }

  /** [CLS] a [SEP] b [SEP], truncated longest-first to maxLen. */
  encodePair(a: string, b: string): Encoding {
    let ta = this.tokenize(a);
    let tb = this.tokenize(b);
    const budget = this.maxLen - 3;
    while (ta.length + tb.length > budget) {
      if (ta.length > tb.length) ta = ta.slice(0, -1);
      else tb = tb.slice(0, -1);
    }
    const ids = [this.cls, ...ta, this.sep, ...tb, this.sep];
    const typeIds = [...Array(ta.length + 2).fill(0), ...Array(tb.length + 1).fill(1)];
    return { ids, typeIds };
  }
}
