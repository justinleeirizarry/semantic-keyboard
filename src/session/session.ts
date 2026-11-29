// One performance: the word chain, the worker, and presses waiting for their words.
// Plain code rather than React so press/worker timing stays out of renders; the page sees it via `SessionView`.
import { midi, type Candidate, type Decision, type Mapping, type Settings } from "../engine/brain";
import type { FromWorker, ToWorker } from "../engine/engine.worker";
import { playNote } from "../engine/audio";
import { NOTE_MAPPING } from "../lib/notes";
import type { Explanation } from "../components/HowItWorks";
import type { MapPoint } from "../components/WordMap";
import type { Sliders } from "../components/Keyboard";
import { debug } from "./debug";
import { stepTag } from "./stepTag";

export interface PlayedNote { id: number; key: number; note: string; word: string; timestamp: number; tag?: string;
                             bySimilarity?: boolean;    // the model hadn't answered yet
                             choice?: number }          // after Select: index into the key's alternatives

export type PressSource = "player" | "demo" | "tune";
interface Press { key: number; from: PressSource }

export interface SessionView {
  ready(part: "lexicon" | "model", dims?: string[]): void;
  error(message: string): void;
  history(h: PlayedNote[]): void;
  contour(update: (points: MapPoint[]) => MapPoint[]): void;
  lastKey(key: number | null): void;
  explain(x: Explanation | null): void;
  showChoices(on: boolean): void;
  modeChanged(on: boolean): void;
}

// How long a press with only the similarity answer waits for the model's; the note sounds immediately.
const WORD_WAIT_MS = 250;

const toneOf = (c: Candidate | undefined) => (c ? (c.pitch + c.brightness) / 2 : 5);

export class Session {
  sliders: Sliders = { mode: 30, volume: 50, tone: 50 };
  mapping: Mapping = "relational";

  private view: SessionView;
  private worker: Worker | null = null;
  private seq = 0;
  private noteId = 0;
  private chain: string[] = [];
  private played: string[] = [];        // note per chain word, for echoes
  private prevNote: string | null = null;
  private history: PlayedNote[] = [];
  private explained: (Explanation | null)[] = [];   // one per history entry, so undo restores the panel
  private settingsAt: Record<number, Settings> = {};
  private modelReady = false;
  private nextKeyHint: number | undefined;

  // A press can arrive before the worker answers the previous step. Reusing the old answer would repeat the last
  // word and measure from the wrong key, so the press sounds now and its word waits in `waiting`.
  private decisions: Record<number, Decision> = {};
  private decidedFor = -1;
  private decidedBy: Decision["source"] = "start";
  private ready: { candidates: Candidate[]; ms: number; settings: Settings;
                   last?: { pitch: number; brightness: number } } | null = null;
  private waiting: Press[] = [];
  private waitStart = 0;

  constructor(view: SessionView) {
    this.view = view;
  }

  /** Returns a function that stops the worker. */
  attach(worker: Worker, modelBase: string): () => void {
    this.worker = worker;
    worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
    worker.postMessage({ type: "init", base: modelBase } satisfies ToWorker);
    return () => worker.terminate();
  }

  /** The next key, when known (One Key replay), so the worker scores it first. */
  expectKey(key: number | undefined) {
    this.nextKeyHint = key;
  }

  setSliders(s: Sliders) {
    this.sliders = s;
    this.think();
  }

  setMapping(m: Mapping) {
    if (m !== this.mapping) this.view.modeChanged(true);
    this.mapping = m;
    this.think();
  }

  press(key: number, from: PressSource) {
    playNote(NOTE_MAPPING[key], this.sliders.volume);
    if (!this.waiting.length) this.waitStart = performance.now();
    this.waiting.push({ key, from });
    this.flush();
  }

  /** Swap the last word for the key's next likeliest one, cycling. False when there is nothing to swap. */
  select(): boolean {
    const x = this.explained.at(-1), last = this.history.at(-1);
    const alts = x?.decision.alternatives;
    if (!x || !last || !alts || alts.length < 2) return false;
    const now = last.choice ?? alts.findIndex((a) => a.word === last.word);
    const i = (now + 1) % alts.length, alt = alts[i];
    const echo = x.decision.echo ? { ...x.decision.echo, match: alt.match ?? 0 } : undefined;
    const nx: Explanation = { ...x, decision: { ...x.decision, word: alt.word, echo } };
    this.explained[this.explained.length - 1] = nx;
    this.view.explain(nx);
    this.chain = [...this.chain.slice(0, -1), alt.word];
    Object.assign(debug(), { chain: this.chain, lastDecision: nx.decision });
    const c = x.candidates.find((c) => c.word === alt.word);
    this.setHistory([...this.history.slice(0, -1), { ...last, word: alt.word, choice: i }]);
    this.view.contour((pts) => [...pts.slice(0, -1), { ...pts[pts.length - 1], word: alt.word, tone: toneOf(c), dir: c?.dir }]);
    this.view.showChoices(true);
    playNote(x.note, this.sliders.volume);
    this.waiting = [];
    this.think();
    return true;
  }

  undo() {
    if (!this.history.length) return;
    this.waiting = [];
    const rest = this.history.slice(0, -1), prev = rest.at(-1);
    this.chain = this.chain.slice(0, -1);
    this.played = this.played.slice(0, -1);
    this.prevNote = prev?.note ?? null;
    debug().chain = this.chain;
    this.setHistory(rest);
    this.view.contour((pts) => pts.slice(0, -1));
    this.view.lastKey(prev?.key ?? null);
    this.explained.pop();
    this.view.explain(this.explained.at(-1) ?? null);
    this.think();
  }

  clear() {
    this.waiting = [];
    this.chain = [];
    this.played = [];
    this.prevNote = null;
    debug().chain = this.chain;
    this.setHistory([]);
    this.view.contour(() => []);
    this.view.lastKey(null);
    this.explained = [];
    this.view.explain(null);
    this.think();
  }

  private think() {
    debug().seq = ++this.seq;
    const settings = { tone: this.sliders.tone, mode: this.sliders.mode, mapping: this.mapping };
    this.settingsAt[this.seq] = settings;
    this.worker?.postMessage({ type: "step", seq: this.seq, chain: [...this.chain], settings, notes: NOTE_MAPPING,
                               prevNote: this.chain.length ? this.prevNote : null, played: [...this.played],
                               nextKey: this.nextKeyHint } satisfies ToWorker);
  }

  private receive(m: FromWorker) {
    if (m.type === "ready") {
      if (m.part === "model") this.modelReady = true;
      this.view.ready(m.part, m.dims);
      debug().status[m.part] = true;
      this.think();
    } else if (m.type === "error") {
      this.view.error(m.message);
    } else if (m.type === "step" && m.seq === this.seq) {
      this.decisions = m.decisions;
      this.decidedFor = m.seq;
      this.decidedBy = m.source;
      this.ready = { candidates: m.candidates, ms: m.ms, settings: this.settingsAt[m.seq], last: m.last };
      Object.assign(debug(), { decisions: m.decisions, step: { seq: m.seq, source: m.source, candidates: m.candidates, ms: m.ms } });
      // Scattered chain: start a new phrase. Absolute mode only; relational leaps scatter on purpose.
      if (this.mapping === "absolute" && m.coherence && m.coherence.pYes < 0.35 && m.coherence.spread < 0.2) {
        this.chain = this.chain.slice(-1);
        this.played = this.played.slice(-1);
        debug().chain = this.chain;
        this.think();
      } else {
        this.flush();
      }
    }
  }

  /** Commit the first waiting press: the model's answer, or similarity's after WORD_WAIT_MS. */
  private flush() {
    if (!this.waiting.length || this.decidedFor !== this.seq) return;
    const waited = performance.now() - this.waitStart;
    if (this.decidedBy === "fallback" && this.modelReady && waited < WORD_WAIT_MS) {
      setTimeout(() => this.flush(), WORD_WAIT_MS - waited + 1);
      return;
    }
    this.commit(this.waiting.shift()!);
  }

  private commit({ key, from }: Press) {
    const d = this.decisions[key];
    const note = NOTE_MAPPING[key];
    if (!d) return;   // still loading the word list
    this.view.modeChanged(false);
    const r = this.ready;
    const x = r ? { note, prevNote: this.prevNote, chain: [...this.chain], decision: d, candidates: r.candidates,
                    settings: r.settings, thinkMs: r.ms, last: r.last, fromTune: from === "tune" } : null;
    this.view.showChoices(false);
    this.explained.push(x);
    this.view.explain(x);
    const chainLen = this.chain.length;   // the chart counts every note; the chain may have restarted
    this.chain = [...this.chain, d.word];
    this.played = [...this.played, note];
    this.prevNote = note;
    this.view.lastKey(key);
    Object.assign(debug(), { chain: this.chain, lastDecision: d });
    this.setHistory([...this.history, { id: ++this.noteId, key, note, word: d.word, timestamp: Date.now(), tag: stepTag(d, from),
                                        bySimilarity: d.source === "fallback" }]);
    const c = r?.candidates.find((x) => x.word === d.word);
    this.view.contour((pts) => {
      const offset = pts.length - chainLen, e = d.echo;
      return [...pts, { note, midi: midi(note), word: d.word, tone: toneOf(c), dir: c?.dir,
                        ...(e ? { echoOf: e.at + offset } : {}) }];
    });
    this.think();
    this.waitStart = performance.now();
  }

  private setHistory(h: PlayedNote[]) {
    this.history = h;
    this.view.history(h);
  }
}
