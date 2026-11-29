// Downloads the Toney Soprano model bundle from Hugging Face into public/model/.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "https://huggingface.co/actuallywolverine/toney-soprano/resolve/main/";
const FILES = [
  "model.int8.onnx",
  "temps.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "word_ratings.json",
  "word_vectors.bin",
  "word_vectors.json",
  "word_directions.bin",
  "word_directions.json",
];

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "model");
await mkdir(outDir, { recursive: true });

for (const file of FILES) {
  const url = BASE + file;
  process.stdout.write(`Downloading ${file}... `);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  const data = new Uint8Array(await res.arrayBuffer());
  await writeFile(join(outDir, file), data);
  console.log(`${(data.byteLength / 1e6).toFixed(2)} MB`);
}

console.log(`Saved ${FILES.length} files to public/model/`);
