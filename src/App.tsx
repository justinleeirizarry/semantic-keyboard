import { useCallback, useEffect, useRef, useState } from "react";
import Keyboard, { type Sliders } from "./components/Keyboard";
import PlayHistory from "./components/PlayHistory";
import WordDisplay from "./components/WordDisplay";
import ContourChart from "./components/ContourChart";
import WordMap, { type MapPoint } from "./components/WordMap";
import HowItWorks, { type Explanation } from "./components/HowItWorks";
import { NOTE_MAPPING } from "./lib/notes";
import { playNote } from "./engine/audio";
import { midi, type Band, type Candidate, type Decision, type Mapping, type Settings } from "./engine/brain";
import type { FromWorker, ToWorker } from "./engine/engine.worker";

const MODEL_BASE = import.meta.env.VITE_MODEL_BASE ?? "/model/";

export interface PlayedNote { key: number; note: string; word: string; timestamp: number; tag?: string;
                             bySimilarity?: boolean;    // true when the model hadn't finished thinking
                             choice?: number }          // after Select: which of the key's likeliest words this is (0 = most likely)

// The demo phrase: the idea in nine notes. Small steps stay close, a leap jumps away, a falling run darkens,
// a leap down lands somewhere new. White-key indices.
// A press whose step only has the similarity answer so far waits this long for the model's, silently: the note
// sounds at once, only its word may appear a moment later.
const WORD_WAIT_MS = 250;
const DEMO = [4, 4, 5, 4, 12, 11, 10, 9, 1];
const TUNE_MAX = 32;                       // notes Memory can hold
const TEMPO = { min: 60, max: 180, step: 10, start: 100 };   // beats per minute, for the demo
const NOTICE_MS = 2500;                    // how long a passing message (tempo, "nothing recorded") stays up

const BAND_LABEL: Record<Band, string> = { close: "small move", medium: "medium move", far: "big jump" };
const KEY_PLACE = (register: number) =>
  register < 2.5 ? "far left" : register < 4.5 ? "left side" : register < 5.5 ? "middle" : register < 7.5 ? "right side" : "far right";
const MODE_TEXT: Record<Mapping, string> = {
  relational: "How far you move between keys picks the word: stay close and the words stay similar, jump across the keyboard and they leap somewhere new. Moving right makes words brighter, moving left darker.",
  absolute: "Each key has its own tone: keys on the left pick deep, dark words, keys on the right light, bright ones.",
};
interface Press { key: number; from: "player" | "demo" | "tune" }
interface StepInfo { seq: number; source: string; candidates: Candidate[]; ms: number }

declare global {
  interface Window {
    __pt1?: { chain: string[]; seq: number; decisions: Record<number, Decision>; lastDecision?: Decision; step?: StepInfo;
              status: { lexicon: boolean; model: boolean } };
  }
}

const debug = () => (window.__pt1 ??= { chain: [], seq: 0, decisions: {}, status: { lexicon: false, model: false } });

/** A choice between a few options, set as words: the chosen one in ink with a green underline, the rest muted. */
function TextToggle<T extends string>({ label, value, options, onChange, size }: {
  label: string; value: T; size: string;
  options: readonly (readonly [T, string] | readonly [T, string, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div className={`inline-flex items-center ${size}`} role="group" aria-label={label}>
      {options.map(([v, text, title], i) => (
        <span key={v} className="inline-flex items-center">
          {i > 0 && <span aria-hidden className="px-0.5 text-faint">·</span>}
          <button type="button" aria-pressed={value === v} title={title} onClick={() => onChange(v)}
            className={`px-1.5 py-1 underline-offset-[6px] decoration-2 transition-colors duration-150
                        ${value === v ? "text-foreground font-medium underline decoration-accent" : "text-muted-foreground hover:text-foreground"}`}>
            {text}
          </button>
        </span>
      ))}
    </div>
  );
}

export default function App() {
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);
  const chain = useRef<string[]>([]);
  const played = useRef<string[]>([]);   // the note each chain word was played on (the melody, for echoes)
  const decisions = useRef<Record<number, Decision>>({});
  const [sliders, setSliders] = useState<Sliders>({ mode: 30, volume: 50, tone: 50 });
  const slidersRef = useRef(sliders);
  const [status, setStatus] = useState({ lexicon: false, model: false, error: "" });
  const [history, setHistory] = useState<PlayedNote[]>([]);
  const [contour, setContour] = useState<MapPoint[]>([]);
  const [dims, setDims] = useState<string[] | null>(null);   // the named directions, when the bundle has them
  const [view, setView] = useState<"line" | "map" | "list">("line");   // which chart shows: notes and words, or the word map
  const [isScrolled, setIsScrolled] = useState(false);
  const [showHow, setShowHow] = useState(false);
  const keyboardBox = useRef<HTMLDivElement>(null);
  const chartBox = useRef<HTMLDivElement>(null);
  const mainBox = useRef<HTMLElement>(null);
  const [chartH, setChartH] = useState<number | undefined>(undefined);
  // With the panel open the keyboard moves left beside it; if it no longer fits there, shrink it a little.
  const [kbScale, setKbScale] = useState(1);
  useEffect(() => {
    const fit = () => {
      const w = window.innerWidth;
      if (!showHow || w < 1024) return setKbScale(1);
      const drawn = w >= 1280 ? 960 : 864;   // the PT-1's width at its own xl / lg scale
      setKbScale(Math.min(1, (w - 448 - 24) / drawn));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [showHow]);
  useEffect(() => {   // publish the fixed keyboard's height as --kb-h so the page can leave room for it
    const el = keyboardBox.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--kb-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [mapping, setMapping] = useState<Mapping>("relational");
  const [modeJustChanged, setModeJustChanged] = useState(false);   // show the new mode's rule until the next note
  const mappingRef = useRef<Mapping>("relational");
  const prevNote = useRef<string | null>(null);   // the step to the next key is measured from here
  const [lastKey, setLastKey] = useState<number | null>(null);
  const demoRun = useRef(0);   // bumping this cancels a playing demo
  // The worker answers each step (what every key would play next) a moment after the press before it. A press that
  // arrives before that answer must not reuse the old one (it would repeat the last word and measure the step from
  // the wrong key), so it sounds at once and its word waits here until the answer comes.
  const decidedFor = useRef(-1);          // the step the current decisions answer
  const waiting = useRef<Press[]>([]);    // keys pressed before their step was answered
  const decidedBy = useRef<"start" | "fallback" | "model">("start");   // who answered the current step
  const waitStart = useRef(0);            // when the first waiting key started waiting
  const modelReady = useRef(false);
  const [explain, setExplain] = useState<Explanation | null>(null);
  const explained = useRef<(Explanation | null)[]>([]);   // one per history entry, so undo restores the panel
  const settingsAt = useRef<Record<number, Settings>>({});   // slider settings each step was computed with
  const ready = useRef<{ candidates: Candidate[]; ms: number; settings: Settings;
                          last?: { pitch: number; brightness: number } } | null>(null);

  // Memory and One Key: a recorded tune (key indices) that One Key replays a note per tap, with new words
  const tune = useRef<number[]>([]);
  const [recording, setRecording] = useState(false);
  const recordingRef = useRef(false);
  const [tuneLen, setTuneLen] = useState(0);
  const replayAt = useRef(0);              // the next note One Key will play
  const nextKeyHint = useRef<number | undefined>(undefined);   // during a replay the next key is known: think about it first
  const tempoRef = useRef(TEMPO.start);
  const [notice, setNotice] = useState<string | null>(null);   // a message beside the status: recording, replay, tempo
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (text: string | null, passing = false) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(text);
    if (passing) noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  };
  const [showChoices, setShowChoices] = useState(false);   // Select was pressed for the current note: list its words

  /** Ask the worker what every key would play next. */
  const think = useCallback(() => {
    debug().seq = ++seq.current;   // the step the keys are waiting on
    const settings = { tone: slidersRef.current.tone, mode: slidersRef.current.mode, mapping: mappingRef.current };
    settingsAt.current[seq.current] = settings;
    const msg: ToWorker = { type: "step", seq: seq.current, chain: [...chain.current], settings, notes: NOTE_MAPPING,
                            prevNote: chain.current.length ? prevNote.current : null, played: [...played.current],
                            nextKey: nextKeyHint.current };
    worker.current?.postMessage(msg);
  }, []);

  useEffect(() => {
    const w = new Worker(new URL("./engine/engine.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === "ready") {
        setStatus((s) => ({ ...s, [m.part]: true }));
        if (m.part === "model") modelReady.current = true;
        if (m.dims) setDims(m.dims);
        debug().status[m.part] = true;
        think();
      } else if (m.type === "error") {
        setStatus((s) => ({ ...s, error: m.message }));
      } else if (m.type === "step" && m.seq === seq.current) {
        decisions.current = m.decisions;
        decidedFor.current = m.seq;
        decidedBy.current = m.source;
        ready.current = { candidates: m.candidates, ms: m.ms, settings: settingsAt.current[m.seq], last: m.last };
        Object.assign(debug(), { decisions: m.decisions,
          step: { seq: m.seq, source: m.source, candidates: m.candidates, ms: m.ms } });
        // the chain has scattered (model says incoherent and the words are far apart): start a new phrase.
        // Absolute mode only: in relational mode leaps scatter the chain on purpose.
        if (mappingRef.current === "absolute" && m.coherence && m.coherence.pYes < 0.35 && m.coherence.spread < 0.2) {
          chain.current = chain.current.slice(-1);
          played.current = played.current.slice(-1);
          debug().chain = chain.current;
          think();
        } else {
          flushRef.current();   // give the next waiting press its word, if it may have it now
        }
      }
    };
    w.postMessage({ type: "init", base: MODEL_BASE } satisfies ToWorker);
    // shrinking the stage changes the page height, so use two thresholds to avoid flickering at the edge
    const onScroll = () => setIsScrolled((was) => (was ? window.scrollY > 8 : window.scrollY > 80));
    window.addEventListener("scroll", onScroll);
    return () => { w.terminate(); window.removeEventListener("scroll", onScroll); };
  }, [think]);

  const onKeyPress = (index: number, from: Press["from"] = "player") => {
    if (from !== "demo") demoRun.current++;
    if (from === "player") {
      nextKeyHint.current = undefined;
      if (recordingRef.current) {
        tune.current.push(index);
        setTuneLen(tune.current.length);
        if (tune.current.length >= TUNE_MAX) stopRecording();
      } else say(null);
    }
    playNote(NOTE_MAPPING[index], slidersRef.current.volume);
    if (!waiting.current.length) waitStart.current = performance.now();
    waiting.current.push({ key: index, from });
    flush();
  };

  /** Commit the first waiting press once its step is answered: by the model, or by similarity if the model isn't
   *  loaded or hasn't answered within WORD_WAIT_MS. */
  const flush = () => {
    if (!waiting.current.length || decidedFor.current !== seq.current) return;
    const waited = performance.now() - waitStart.current;
    if (decidedBy.current === "fallback" && modelReady.current && waited < WORD_WAIT_MS) {
      setTimeout(() => flushRef.current(), WORD_WAIT_MS - waited + 1);
      return;
    }
    commit(waiting.current.shift()!);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  /** Give a pressed key its word, from the decisions for the current step. */
  const commit = ({ key: index, from }: Press) => {
    const d = decisions.current[index];
    const note = NOTE_MAPPING[index];
    if (!d) return;   // still loading the word list
    setModeJustChanged(false);
    const r = ready.current;
    const x = r ? { note, prevNote: prevNote.current, chain: [...chain.current], decision: d, candidates: r.candidates,
                    settings: r.settings, thinkMs: r.ms, last: r.last, fromTune: from === "tune" } : null;
    setShowChoices(false);
    explained.current.push(x);
    setExplain(x);
    const chainLen = chain.current.length;   // the chart counts every note; the chain may have been restarted
    chain.current = [...chain.current, d.word];
    played.current = [...played.current, note];
    prevNote.current = note;
    setLastKey(index);
    Object.assign(debug(), { chain: chain.current, lastDecision: d });
    const s = d.step, n = s ? Math.abs(s.semitones) : 0;
    const tag = s ? (n === 0 ? "same key" : `${n} key${n > 1 ? "s" : ""} ${s.semitones > 0 ? "right" : "left"} · ${BAND_LABEL[s.band]}`)
      : d.source === "start" ? "first note" : KEY_PLACE(d.targetPitch);
    const echoTag = (d.echo ? ` · repeats ${d.echo.from[0]} → ${d.echo.from[1]}` : "") + (from === "tune" ? " · from your tune" : "");
    setHistory((h) => [...h, { key: index, note, word: d.word, timestamp: Date.now(), tag: tag + echoTag, bySimilarity: d.source === "fallback" }]);
    const c = r?.candidates.find((x) => x.word === d.word);
    setContour((pts) => {
      const offset = pts.length - chainLen, e = d.echo;
      return [...pts, { note, midi: midi(note), word: d.word, tone: c ? (c.pitch + c.brightness) / 2 : 5, dir: c?.dir,
                        ...(e ? { echoOf: e.at + offset } : {}) }];
    });
    think();
    waitStart.current = performance.now();   // the next waiting press, if any, starts its wait now
  };

  const onSliderChange = (s: Sliders) => {
    setSliders(s);
    slidersRef.current = s;
    think();
  };

  const stopRecording = () => {
    recordingRef.current = false;
    setRecording(false);
    replayAt.current = 0;
    const n = tune.current.length;
    say(n ? `tune saved · ${n} notes · tap One Key to play it` : "nothing recorded", !n);
  };

  /** Memory: start recording a tune, or stop and keep it. */
  const toggleMemory = () => {
    if (recordingRef.current) return stopRecording();
    tune.current = [];
    setTuneLen(0);
    recordingRef.current = true;
    setRecording(true);
    say(null);
  };

  /** One Key: play the recorded tune's next note. The words are picked afresh, so the tune comes back with new words
   *  (and, from its third note, echoes of the moves the words made the first time). */
  const playTuneNote = () => {
    if (recordingRef.current) stopRecording();
    const t = tune.current;
    if (!t.length) return say("no tune yet: press Memory, play a few notes, press Memory again", true);
    const i = replayAt.current % t.length;
    replayAt.current = i + 1;
    nextKeyHint.current = t[(i + 1) % t.length];
    say(`playing your tune · note ${i + 1} of ${t.length}${mappingRef.current === "absolute" ? " · echoes happen in Melody" : ""}`);
    onKeyPress(t[i], "tune");
  };

  /** Select: swap the last word for the key's next likeliest word (and round again after the last). */
  const nextChoice = () => {
    const x = explained.current.at(-1), last = history.at(-1);
    const alts = x?.decision.alternatives;
    if (!x || !last || !alts || alts.length < 2) return say("play a note first, then Select tries its other words", true);
    const now = last.choice ?? alts.findIndex((a) => a.word === last.word);
    const i = (now + 1) % alts.length, alt = alts[i];
    const echo = x.decision.echo ? { ...x.decision.echo, match: alt.match ?? 0 } : undefined;
    const nx: Explanation = { ...x, decision: { ...x.decision, word: alt.word, echo } };
    explained.current[explained.current.length - 1] = nx;
    setExplain(nx);
    chain.current = [...chain.current.slice(0, -1), alt.word];
    Object.assign(debug(), { chain: chain.current, lastDecision: nx.decision });
    const c = x.candidates.find((c) => c.word === alt.word);
    setHistory((h) => [...h.slice(0, -1), { ...last, word: alt.word, choice: i }]);
    setContour((pts) => [...pts.slice(0, -1), { ...pts[pts.length - 1], word: alt.word,
                                                tone: c ? (c.pitch + c.brightness) / 2 : 5, dir: c?.dir }]);
    setShowChoices(true);
    playNote(x.note, slidersRef.current.volume);
    waiting.current = [];
    think();
  };

  const changeTempo = (by: number) => {
    const t = Math.min(TEMPO.max, Math.max(TEMPO.min, tempoRef.current + by));
    tempoRef.current = t;
    say(`tempo ${t}`, true);
  };

  const clearAll = () => {
    waiting.current = [];
    chain.current = [];
    played.current = [];
    prevNote.current = null;
    debug().chain = chain.current;
    setHistory([]);
    setContour([]);
    setLastKey(null);
    explained.current = [];
    setExplain(null);
    think();
  };

  /** Undo the last word: the chain, the history and the chart step back one, and the next step is measured
   *  from the key before. */
  const undo = () => {
    if (!history.length) return;
    waiting.current = [];
    const rest = history.slice(0, -1), prev = rest.at(-1);
    chain.current = chain.current.slice(0, -1);
    played.current = played.current.slice(0, -1);
    prevNote.current = prev?.note ?? null;
    debug().chain = chain.current;
    setHistory(rest);
    setContour((pts) => pts.slice(0, -1));
    setLastKey(prev?.key ?? null);
    explained.current.pop();
    setExplain(explained.current.at(-1) ?? null);
    think();
  };

  /** Play the demo phrase, a note per beat at the current tempo. */
  const playDemo = async () => {
    const run = ++demoRun.current;
    clearAll();
    for (const [i, k] of DEMO.entries()) {
      if (i > 0) {
        const t0 = performance.now();
        while (performance.now() - t0 < 60000 / tempoRef.current) {
          await new Promise((r) => setTimeout(r, 20));
          if (demoRun.current !== run) return;
        }
      }
      if (demoRun.current !== run) return;
      onKeyPress(k, "demo");
    }
  };

  const onButton = (id: string) => {
    if (id === "clear") { demoRun.current++; clearAll(); }
    else if (id === "reset") {
      demoRun.current++;
      tune.current = [];
      setTuneLen(0);
      recordingRef.current = false;
      setRecording(false);
      replayAt.current = 0;
      nextKeyHint.current = undefined;
      clearAll();
      say("cleared everything, recorded tune too", true);
    }
    else if (id === "del") {
      demoRun.current++;
      if (recordingRef.current && tune.current.length) { tune.current.pop(); setTuneLen(tune.current.length); }
      undo();
    }
    else if (id === "demo") void playDemo();
    else if (id === "memory") toggleMemory();
    else if (id === "onekey1" || id === "onekey2") playTuneNote();
    else if (id === "select") nextChoice();
    else if (id === "down") changeTempo(-TEMPO.step);
    else if (id === "up") changeTempo(TEMPO.step);
  };

  // Fit the chart to the space left between its top edge and the keyboard, so nothing runs under the keyboard at any
  // window size. Measured with the page at rest (not while the sticky word bar is compacted by scrolling).
  // Escape closes the "What?" panel (on phones it covers the keyboard)
  useEffect(() => {
    if (!showHow) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowHow(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showHow]);

  const showChart = contour.length >= 2;
  // the chart views, named by what each shows (the hover text says it in full)
  const viewOptions: (readonly ["line" | "map" | "list", string, string])[] =
    [["line", "Melody and tone", "Your melody (dashed) beside each word's tone, dark to bright"]];
  if (dims) viewOptions.push(["map", "Meaning map", "Each word placed by meaning: calm to energetic, dark to bright"]);
  viewOptions.push(["list", "History", "Every note and the word it played, newest first"]);
  useEffect(() => {
    if (!showChart) return;
    const fit = () => {
      const el = chartBox.current, kb = keyboardBox.current;
      if (window.innerWidth < 640) return setChartH(undefined);   // phones scroll anyway: keep the chart's own shape
      if (!el || !kb || window.scrollY > 8) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const avail = Math.floor(window.innerHeight - kb.offsetHeight - 12 - top);
      setChartH(Math.max(170, Math.min(300, avail)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (mainBox.current) ro.observe(mainBox.current);
    if (keyboardBox.current) ro.observe(keyboardBox.current);
    window.addEventListener("resize", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, [showChart, showHow, view]);

  const current = history.at(-1) ?? null;
  const statusText = status.error ? "The model couldn't load."
    : !status.lexicon ? "loading words…" : !status.model ? "loading model… (playing by similarity)" : "model ready";
  const press = "transition-[transform,background-color,color,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97]";

  return (
    // the keyboard is fixed to the bottom of the window; --kb-h (its measured height) keeps content out from under it
    <div className="min-h-screen bg-background font-satoshi" style={{ paddingBottom: "calc(var(--kb-h, 300px) + 1rem)" }}>
      <main ref={mainBox} className={`transition-[padding] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${showHow ? "lg:pr-[28rem]" : ""}`}>
      {/* top bar: the name, set small like the PT-1's own printed logo, and the controls */}
      <header className="relative z-40 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 sm:px-6 pt-4 sm:pt-5">
        <div className="flex items-center gap-2.5">
          {/* model status: the light's colour says it; hover or focus it for the words (screen readers always get them) */}
          <span tabIndex={0} className="group relative -m-1.5 p-1.5 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <span aria-hidden className={`block size-2.5 rounded-full ${status.error ? "bg-red-600" : status.model ? "bg-ready" : "bg-loading animate-pulse"}`} />
            <span data-testid="status" role="status" className="sr-only">{statusText}</span>
            <span aria-hidden className="pointer-events-none absolute left-0 top-full mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs text-background opacity-0 translate-y-[-2px] transition-[opacity,transform] duration-150 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 z-10">
              {statusText}
            </span>
          </span>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">Semantic Keyboard</h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {(recording || notice || status.error) && (
            <span className="inline-flex items-center gap-1.5">
              {status.error && <span className="text-foreground">{statusText}</span>}
              {(recording || notice) && (
                <span data-testid="notice" className="text-foreground">{recording ? `recording · ${tuneLen} note${tuneLen === 1 ? "" : "s"}` : notice}</span>
              )}
              {status.error && (
                <button type="button" className={`ml-1 underline underline-offset-2 text-foreground ${press}`}
                  onClick={() => window.location.reload()}>Reload to try again</button>
              )}
            </span>
          )}
          <TextToggle label="Key mapping" size="text-sm" value={mapping}
            options={[["relational", "Melody", MODE_TEXT.relational], ["absolute", "Pitch", MODE_TEXT.absolute]]}
            onChange={(m) => { if (m !== mapping) setModeJustChanged(true); setMapping(m); mappingRef.current = m; think(); }} />
          <button type="button" aria-expanded={showHow} aria-label="What? How it works" onClick={() => setShowHow((v) => !v)}
            className={`text-sm px-1.5 py-1 underline-offset-[6px] decoration-2 transition-colors duration-150
                        ${showHow ? "text-foreground font-medium underline decoration-accent" : "text-muted-foreground hover:text-foreground"}`}>
            What?
          </button>
        </div>
      </header>

      {/* the stage: the word you just played is the one big thing on the page */}
      <div className={`sticky top-0 z-30 bg-background px-4 transition-[padding,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] border-b
                       ${isScrolled ? "py-2 border-rule" : "pt-5 pb-2 sm:pt-9 border-transparent"}`}>
        <WordDisplay current={current} compact={isScrolled} modeName={mapping === "relational" ? "Melody" : "Pitch"}
                     modeText={MODE_TEXT[mapping]} showMode={modeJustChanged}
                     choices={showChoices ? explain?.decision.alternatives : undefined}
                     beside={showChart && viewOptions.length > 1 && !showHow ? (   // wide screens, panel closed: the switch, just right of the word
                       <TextToggle label="Chart" size="text-xs" value={view} onChange={setView} options={viewOptions} />
                     ) : undefined} />
      </div>
      {showChart && viewOptions.length > 1 && (
        // two views of the same notes: the melody beside the words' tone, or the words on the map of directions
        // narrow screens, or with the "What?" panel open (the page is narrower then, and a long word would push the
        // switch past the panel's edge): the switch on its own line above the chart
        <div className={`w-full flex justify-center px-4 ${showHow ? "" : "lg:hidden"}`}>
          <div className="w-full max-w-[820px] flex justify-center">
            <TextToggle label="Chart" size="text-xs" value={view} onChange={setView} options={viewOptions} />
          </div>
        </div>
      )}
      {showChart && (
        <div ref={chartBox} className="w-full flex justify-center px-4 mt-2 sm:mt-3">
          <div className="w-full max-w-[820px]">
            <div className="min-w-0">
              {view === "list" ? (
                // the history as a third view, in the chart's own space
                // px-5: room for the newest row's dot; the bottom fades so a longer list reads as scrolling, and pb-10 lets
                // the last row scroll clear of the fade
                <div className="mx-auto max-w-[38.5rem] overflow-auto px-5 pb-10 [mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]"
                     style={{ height: chartH }}><PlayHistory history={history} /></div>
              ) : view === "map" && dims ? <WordMap points={contour} dims={dims} height={chartH} />
                : <ContourChart points={contour} height={chartH} />}
            </div>
          </div>
        </div>
      )}
      {showHow && (
        // phones/tablets: a sheet that slides up over the keyboard (the page flow put it below the chart, under the
        // keyboard, where nobody saw it), with a dimmed strip above it that closes it; desktop: a full-height side
        // panel, with the page and the keyboard pushed left (lg:pr on <main> and on the keyboard bar) so nothing is
        // covered
        <>
        <button type="button" aria-label="Close panel" tabIndex={-1} onClick={() => setShowHow(false)}
                className="fixed inset-0 z-[45] bg-foreground/25 animate-in fade-in-0 duration-200 lg:hidden" />
        <aside className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col overflow-auto overscroll-contain rounded-t-2xl
                          border-t border-rule bg-background px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-left
                          shadow-[0_-8px_24px_-8px_rgb(31_30_36/0.18)] animate-in slide-in-from-bottom-8 fade-in-0 duration-200
                          lg:inset-x-auto lg:right-4 lg:top-4 lg:bottom-4 lg:max-h-none lg:w-[26rem] lg:rounded-xl lg:border
                          lg:p-6 lg:shadow-[0_8px_24px_-8px_rgb(31_30_36/0.18)] lg:slide-in-from-bottom-0 lg:slide-in-from-right-2"
               aria-label="How it works">
          {/* the sheet's grab handle: a cue that it sits over the page (phones only) */}
          <div aria-hidden className="mx-auto mb-3 h-1 w-10 shrink-0 rounded-full bg-rule lg:hidden" />
          <div className="mb-5 flex shrink-0 items-center justify-between">
            <h2 className="section-label">how it works</h2>
            <button type="button" className={`-mr-2 grid size-8 place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-rule/60 ${press}`}
              onClick={() => setShowHow(false)} aria-label="Close panel">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            </button>
          </div>
          <div className="flex-1"><HowItWorks x={explain} /></div>
        </aside>
        </>
      )}
      </main>
      <div ref={keyboardBox} className={`keyboard-container fixed bottom-0 left-0 right-0 bg-background z-40 py-1 md:py-2 lg:py-3
                                         transition-[padding] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${showHow ? "lg:pr-[28rem]" : ""}`}>
        <div className="flex items-center justify-center origin-bottom transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
             style={kbScale < 1 ? { transform: `scale(${kbScale})` } : undefined}>
          <Keyboard onKeyPress={(k) => onKeyPress(k)} onButton={onButton} sliders={sliders} onSliderChange={onSliderChange}
                    lastKey={lastKey} latched={recording ? ["memory"] : []} />
        </div>
      </div>
    </div>
  );
}
