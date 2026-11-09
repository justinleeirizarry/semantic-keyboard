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
                             bySimilarity?: boolean }   // true when the model hadn't finished thinking

// The demo phrase: the idea in nine notes. Small steps stay close, a leap jumps away, a falling run darkens,
// a leap down lands somewhere new. White-key indices.
// A press whose step only has the similarity answer so far waits this long for the model's, silently: the note
// sounds at once, only its word may appear a moment later.
const WORD_WAIT_MS = 250;
const DEMO = [4, 4, 5, 4, 12, 11, 10, 9, 1];

const BAND_LABEL: Record<Band, string> = { close: "small move", medium: "medium move", far: "big jump" };
const KEY_PLACE = (register: number) =>
  register < 2.5 ? "far left" : register < 4.5 ? "left side" : register < 5.5 ? "middle" : register < 7.5 ? "right side" : "far right";
const MODE_TEXT: Record<Mapping, string> = {
  relational: "How far you move between keys picks the word: stay close and the words stay similar, jump across the keyboard and they leap somewhere new. Moving right makes words brighter, moving left darker.",
  absolute: "Each key has its own tone: keys on the left pick deep, dark words, keys on the right light, bright ones.",
};
interface StepInfo { seq: number; source: string; candidates: Candidate[]; ms: number }

declare global {
  interface Window {
    __pt1?: { chain: string[]; seq: number; decisions: Record<number, Decision>; lastDecision?: Decision; step?: StepInfo;
              status: { lexicon: boolean; model: boolean } };
  }
}

const debug = () => (window.__pt1 ??= { chain: [], seq: 0, decisions: {}, status: { lexicon: false, model: false } });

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
  const [view, setView] = useState<"line" | "map">("line");   // which chart shows: notes and words, or the word map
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
  const waiting = useRef<number[]>([]);   // keys pressed before their step was answered
  const decidedBy = useRef<"start" | "fallback" | "model">("start");   // who answered the current step
  const waitStart = useRef(0);            // when the first waiting key started waiting
  const modelReady = useRef(false);
  const [explain, setExplain] = useState<Explanation | null>(null);
  const explained = useRef<(Explanation | null)[]>([]);   // one per history entry, so undo restores the panel
  const settingsAt = useRef<Record<number, Settings>>({});   // slider settings each step was computed with
  const ready = useRef<{ candidates: Candidate[]; ms: number; settings: Settings;
                          last?: { pitch: number; brightness: number } } | null>(null);

  /** Ask the worker what every key would play next. */
  const think = useCallback(() => {
    debug().seq = ++seq.current;   // the step the keys are waiting on
    const settings = { tone: slidersRef.current.tone, mode: slidersRef.current.mode, mapping: mappingRef.current };
    settingsAt.current[seq.current] = settings;
    const msg: ToWorker = { type: "step", seq: seq.current, chain: [...chain.current], settings, notes: NOTE_MAPPING,
                            prevNote: chain.current.length ? prevNote.current : null, played: [...played.current] };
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

  const onKeyPress = (index: number, fromDemo = false) => {
    if (!fromDemo) demoRun.current++;
    playNote(NOTE_MAPPING[index], slidersRef.current.volume);
    if (!waiting.current.length) waitStart.current = performance.now();
    waiting.current.push(index);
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
  const commit = (index: number) => {
    const d = decisions.current[index];
    const note = NOTE_MAPPING[index];
    if (!d) return;   // still loading the word list
    setModeJustChanged(false);
    const r = ready.current;
    const x = r ? { note, prevNote: prevNote.current, chain: [...chain.current], decision: d, candidates: r.candidates,
                    settings: r.settings, thinkMs: r.ms, last: r.last } : null;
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
    const echoTag = d.echo ? ` · repeats ${d.echo.from[0]} → ${d.echo.from[1]}` : "";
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

  /** Play the demo phrase, waiting for the model to think ahead before each note (or ~1.2 s at most). */
  const playDemo = async () => {
    const run = ++demoRun.current;
    clearAll();
    for (const k of DEMO) {
      const t0 = performance.now();
      while (performance.now() - t0 < 1200) {
        await new Promise((r) => setTimeout(r, 60));
        if (demoRun.current !== run) return;
        const d = debug();
        if (d.step && d.step.seq === d.seq && d.step.source === "model" && performance.now() - t0 > 450) break;
      }
      if (demoRun.current !== run) return;
      onKeyPress(k, true);
    }
  };

  const onButton = (id: string) => {
    if (id === "clear" || id === "reset") { demoRun.current++; clearAll(); }
    else if (id === "del") { demoRun.current++; undo(); }
    else if (id === "demo") void playDemo();
  };

  // Fit the chart to the space left between its top edge and the keyboard, so nothing runs under the keyboard at any
  // window size. Measured with the page at rest (not while the sticky word bar is compacted by scrolling).
  const showChart = contour.length >= 2;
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
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 sm:px-6 pt-4 sm:pt-5">
        <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">Semantic Keyboard</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`size-2 rounded-full ${status.error ? "bg-red-600" : status.model ? "bg-ready" : "bg-loading animate-pulse"}`} />
            <span data-testid="status">{statusText}</span>
            {status.error && (
              <button type="button" className={`ml-1 underline underline-offset-2 text-foreground ${press}`}
                onClick={() => window.location.reload()}>Reload to try again</button>
            )}
          </span>
          <div className="inline-flex rounded-full border border-rule bg-background p-0.5 text-sm" role="group" aria-label="Key mapping">
            {(["relational", "absolute"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mapping === m} title={MODE_TEXT[m]}
                className={`rounded-full px-4 py-1 ${press} ${mapping === m ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => { if (m !== mapping) setModeJustChanged(true); setMapping(m); mappingRef.current = m; think(); }}>
                {m === "relational" ? "Melody" : "Pitch"}
              </button>
            ))}
          </div>
          <button type="button" className={`pt-label cursor-pointer ${press} hover:bg-foreground hover:text-background hover:border-foreground ${showHow ? "!bg-foreground !text-background !border-foreground" : ""}`}
            onClick={() => setShowHow((v) => !v)} aria-expanded={showHow}>how it works</button>
        </div>
      </header>

      {/* the stage: the word you just played is the one big thing on the page */}
      <div className={`sticky top-0 z-30 bg-background px-4 transition-[padding,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] border-b
                       ${isScrolled ? "py-2 border-rule" : "pt-6 pb-2 sm:pt-10 border-transparent"}`}>
        <WordDisplay current={current} compact={isScrolled} modeName={mapping === "relational" ? "Melody" : "Pitch"}
                     modeText={MODE_TEXT[mapping]} showMode={modeJustChanged} />
      </div>
      {showChart && dims && (
        // two views of the same notes: the melody beside the words' tone, or the words on the map of directions
        <div className="w-full flex justify-center px-4">
          <div className="w-full max-w-[820px] flex justify-end">
            <div className="inline-flex rounded-full border border-rule bg-background p-0.5 text-xs" role="group" aria-label="Chart">
              {([["line", "Notes and words"], ["map", "Word map"]] as const).map(([v, label]) => (
                <button key={v} type="button" aria-pressed={view === v}
                  className={`rounded-full px-3 py-0.5 ${press} ${view === v ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
                  onClick={() => setView(v)}>{label}</button>
              ))}
            </div>
          </div>
        </div>
      )}
      {showChart && (
        <div ref={chartBox} className="w-full flex justify-center px-4">
          <div className="w-full max-w-[820px]">
            {view === "map" && dims ? <WordMap points={contour} dims={dims} height={chartH} />
              : <ContourChart points={contour} height={chartH} />}
          </div>
        </div>
      )}
      {showHow && (
        // phones/tablets: in the page flow; desktop: a full-height side panel, with the page and the keyboard pushed
        // left (lg:pr on <main> and on the keyboard bar) so nothing is covered
        <aside className="mx-auto mt-4 max-w-xl px-4 text-left lg:fixed lg:right-4 lg:top-4 lg:z-50 lg:mt-0 lg:w-[26rem]
                          lg:bottom-4 lg:overflow-auto lg:rounded-xl lg:border lg:border-rule
                          lg:flex lg:flex-col lg:bg-background lg:p-6 lg:shadow-[0_8px_24px_-8px_rgb(31_30_36/0.18)]
                          animate-in fade-in-0 lg:slide-in-from-right-2 duration-200" aria-label="How it works">
          <div className="mb-5 flex shrink-0 items-center justify-between">
            <h2 className="pt-label">how it works</h2>
            <button type="button" className={`-mr-2 grid size-8 place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-rule/60 ${press}`}
              onClick={() => setShowHow(false)} aria-label="Close panel">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            </button>
          </div>
          <div className="flex-1"><HowItWorks x={explain} /></div>
        </aside>
      )}
      {history.length > 0 && (
        <section className="w-full flex justify-center px-4 mt-8 md:mt-10" aria-label="History">
          <div className="w-full max-w-xl flex flex-col items-start gap-3">
            <h2 className="pt-label">played so far</h2>
            <PlayHistory history={history} />
          </div>
        </section>
      )}
      </main>
      <div ref={keyboardBox} className={`keyboard-container fixed bottom-0 left-0 right-0 bg-background z-40 py-1 md:py-2 lg:py-3
                                         transition-[padding] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${showHow ? "lg:pr-[28rem]" : ""}`}>
        <div className="flex items-center justify-center origin-bottom transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
             style={kbScale < 1 ? { transform: `scale(${kbScale})` } : undefined}>
          <Keyboard onKeyPress={onKeyPress} onButton={onButton} sliders={sliders} onSliderChange={onSliderChange} lastKey={lastKey} />
        </div>
      </div>
    </div>
  );
}
