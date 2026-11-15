// "Ask about words": the model on its own. Loads the model bundle (from the Hub, or the local copy in dev), then
// scores the options for whatever is asked, with the keyboard's own tokenizer and scorer. One thread: the Space runs
// inside the Hub's page, which isn't cross-origin isolated, and a single question is quick enough on one.
import * as ort from "onnxruntime-web/wasm";
import ortLoader from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { WordPieceTokenizer } from "../src/engine/tokenizer";
import { Scorer, type QuestionType } from "../src/engine/scorer";

const MODEL_BASE: string = import.meta.env.VITE_MODEL_BASE
  ?? (import.meta.env.DEV ? "/model/" : "https://huggingface.co/actuallywolverine/toney-soprano/resolve/main/");

interface Example { title: string; state: string; question: string; type: QuestionType; options: string[] }

// Each kind of question the model was trained on, in its training format, plus one with no right answer.
const EXAMPLES: Example[] = [
  { title: "Next word", state: "Chain: ocean -> wave", question: "Which word should the next key play?", type: "choice",
    options: ["carpet", "tax", "surf", "invoice"] },
  { title: "Close call", state: "Chain: apple -> pie", question: "Which word should the next key play?", type: "choice",
    options: ["crust", "orchard", "tree", "seed"] },
  { title: "Low key", state: "", question: "Which word suits the lowest key?", type: "choice",
    options: ["twinkle", "sparkle", "chirp", "rumble"] },
  { title: "Rate a word", state: "Word: stapler", question: "How dreamlike is this word?", type: "score",
    options: ["very ordinary", "ordinary", "in between", "dreamlike", "very dreamlike"] },
  { title: "Broken chain?", state: "Chain: wedding -> bride -> asphalt -> calculus", question: "Does this chain make sense?", type: "noul",
    options: ["no", "yes"] },
  { title: "No right answer", state: "Word: ocean", question: "What is the capital of France?", type: "choice",
    options: ["water", "salt", "wave", "blue"] },
];

const TYPES: { value: QuestionType; label: string; hint: string }[] = [
  { value: "choice", label: "Pick one", hint: "which option fits best" },
  { value: "score", label: "Rate", hint: "options are levels of a scale, lowest first" },
  { value: "noul", label: "Yes or no", hint: "options are no and yes" },
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("ask"), go = $<HTMLButtonElement>("go"), status = $("status");
const stateIn = $<HTMLInputElement>("state"), questionIn = $<HTMLInputElement>("question"), optionsIn = $<HTMLTextAreaElement>("options");
let type: QuestionType = "choice";
let scorer: Scorer | null = null;

// ---- the kind-of-answer switch
const typeButtons = TYPES.map((t) => {
  const b = document.createElement("button");
  b.type = "button"; b.role = "radio"; b.textContent = t.label; b.title = t.hint;
  b.addEventListener("click", () => setType(t.value));
  $("types").append(b);
  return { t, b };
});
function setType(v: QuestionType) {
  type = v;
  for (const { t, b } of typeButtons) b.setAttribute("aria-checked", String(t.value === v));
}
setType("choice");

// ---- examples: fill the form and ask at once
for (const ex of EXAMPLES) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "chip"; b.textContent = ex.title;
  b.addEventListener("click", () => {
    stateIn.value = ex.state; questionIn.value = ex.question; optionsIn.value = ex.options.join("\n");
    setType(ex.type);
    if (scorer) void ask();
    else status.textContent = "Loading the model… it will answer when ready.";
    pendingExample = !scorer;
  });
  $("examples").append(b);
}
let pendingExample = false;

const parseOptions = (s: string) => s.split(/\n|,/).map((o) => o.trim()).filter(Boolean);

form.addEventListener("submit", (e) => { e.preventDefault(); void ask(); });

async function ask() {
  if (!scorer) return;
  const options = parseOptions(optionsIn.value);
  if (!questionIn.value.trim() || options.length < 2) {
    status.textContent = "Add a question and at least two options.";
    return;
  }
  go.disabled = true; status.textContent = "Thinking…";
  const t0 = performance.now();
  const probs = await scorer.ask(stateIn.value.trim(), questionIn.value.trim(), options, type);
  status.textContent = `Answered in ${Math.round(performance.now() - t0)} ms, on your device.`;
  go.disabled = false;
  show(options, probs);
}

// ---- the answer: bars, best first, and a plain-words read of how sure it is
function show(options: string[], probs: number[]) {
  const rows = options.map((o, i) => ({ o, p: probs[i] })).sort((a, b) => b.p - a.p);
  const n = rows.length, [top, second] = rows;
  const pct = (p: number) => (p < 0.005 ? "<1%" : `${Math.round(p * 100)}%`);
  // "no right answer" only when the bars are close to even (two good answers is a different thing)
  const even = n === 2 ? top.p < 0.6 : top.p < 1.6 / n;
  const verdict = $("verdict");
  verdict.className = "verdict";
  verdict.innerHTML = "";
  if (even) {
    verdict.textContent = "Unsure: it spreads its answer across the options. It doesn't see a right answer here.";
    verdict.classList.add("unsure");
  } else if (top.p >= 0.75) {
    verdict.append("Confident: ", strong(top.o), ` (${pct(top.p)}).`);
  } else if (second.p >= 0.6 * top.p) {
    verdict.append("Leaning towards ", strong(top.o), ` (${pct(top.p)}), with `, strong(second.o), ` close behind (${pct(second.p)}).`);
  } else {
    verdict.append("Leaning towards ", strong(top.o), ` (${pct(top.p)}), but not sure.`);
  }
  const bars = $("bars");
  bars.innerHTML = "";
  for (const [k, r] of rows.entries()) {
    const li = document.createElement("li");
    li.className = k === 0 && !even ? "bar top" : "bar";
    const name = document.createElement("span"); name.className = "name"; name.textContent = r.o;
    const track = document.createElement("span"); track.className = "track";
    const fill = document.createElement("span"); fill.className = "fill"; fill.style.width = `${Math.max(1.5, r.p * 100)}%`;
    track.append(fill);
    const val = document.createElement("span"); val.className = "pct"; val.textContent = pct(r.p);
    li.append(name, track, val);
    bars.append(li);
  }
  $("result").hidden = false;
}
const strong = (t: string) => { const b = document.createElement("b"); b.textContent = t; return b; };

// ---- loading, with progress for the 23 MB model
async function fetchWithProgress(url: string, onProgress: (done: number, total: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader(), chunks: Uint8Array[] = [];
  let done = 0;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    chunks.push(value); done += value.length; onProgress(done, total);
  }
  const out = new Uint8Array(done);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out.buffer;
}

async function load() {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { mjs: ortLoader, wasm: ortWasm };
  const mb = (b: number) => (b / 1e6).toFixed(1);
  const [tok, temps, model] = await Promise.all([
    fetch(MODEL_BASE + "tokenizer.json").then((r) => r.json()),
    fetch(MODEL_BASE + "temps.json").then((r) => r.json()),
    fetchWithProgress(MODEL_BASE + "model.int8.onnx", (d, t) => {
      status.textContent = t ? `Loading the model… ${mb(d)} of ${mb(t)} MB` : `Loading the model… ${mb(d)} MB`;
    }),
  ]);
  const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  scorer = new Scorer(session, new WordPieceTokenizer(tok), temps.temps, ort.Tensor as never);
  go.disabled = false;
  status.textContent = "Ready. Runs on your device.";
  (window as unknown as { __space?: object }).__space = { ready: true };
  if (pendingExample) void ask();
}

// start with the first example filled in, so the page shows what it does before anything is clicked
const first = EXAMPLES[0];
stateIn.value = first.state; questionIn.value = first.question; optionsIn.value = first.options.join("\n");
pendingExample = true;

load().catch((e) => {
  status.textContent = "The model couldn't load. Reload the page to try again.";
  console.error(e);
});
