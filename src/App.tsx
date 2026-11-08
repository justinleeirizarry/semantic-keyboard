import { useCallback, useEffect, useRef, useState } from "react";
import Keyboard, { type Sliders } from "./components/Keyboard";
import NoteDisplay from "./components/NoteDisplay";
import PlayHistory from "./components/PlayHistory";
import WordDisplay from "./components/WordDisplay";
import ContourChart, { type ContourPoint } from "./components/ContourChart";
import HowItWorks, { type Explanation } from "./components/HowItWorks";
import { NOTE_MAPPING } from "./lib/notes";
import { playNote } from "./engine/audio";
import { midi, type Band, type Candidate, type Decision, type Mapping, type Settings } from "./engine/brain";
import type { FromWorker, ToWorker } from "./engine/engine.worker";

const MODEL_BASE = import.meta.env.VITE_MODEL_BASE ?? "/model/";

interface PlayedNote { note: string; word: string; timestamp: number; tag?: string }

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
  const decisions = useRef<Record<number, Decision>>({});
  const [sliders, setSliders] = useState<Sliders>({ mode: 30, volume: 50, tone: 50 });
  const slidersRef = useRef(sliders);
  const [status, setStatus] = useState({ lexicon: false, model: false, error: "" });
  const [currentNote, setCurrentNote] = useState<string | null>(null);
  const [currentWord, setCurrentWord] = useState<string | null>(null);
  const [history, setHistory] = useState<PlayedNote[]>([]);
  const [contour, setContour] = useState<ContourPoint[]>([]);
  const [isScrolled, setIsScrolled] = useState(false);
  const [showHow, setShowHow] = useState(false);
  const [mapping, setMapping] = useState<Mapping>("relational");
  const mappingRef = useRef<Mapping>("relational");
  const prevNote = useRef<string | null>(null);   // the step to the next key is measured from here
  const [explain, setExplain] = useState<Explanation | null>(null);
  const settingsAt = useRef<Record<number, Settings>>({});   // slider settings each step was computed with
  const ready = useRef<{ candidates: Candidate[]; ms: number; settings: Settings;
                          last?: { pitch: number; brightness: number } } | null>(null);

  /** Ask the worker what every key would play next. */
  const think = useCallback(() => {
    debug().seq = ++seq.current;   // the step the keys are waiting on
    const settings = { tone: slidersRef.current.tone, mode: slidersRef.current.mode, mapping: mappingRef.current };
    settingsAt.current[seq.current] = settings;
    const msg: ToWorker = { type: "step", seq: seq.current, chain: [...chain.current], settings, notes: NOTE_MAPPING,
                            prevNote: chain.current.length ? prevNote.current : null };
    worker.current?.postMessage(msg);
  }, []);

  useEffect(() => {
    const w = new Worker(new URL("./engine/engine.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === "ready") {
        setStatus((s) => ({ ...s, [m.part]: true }));
        debug().status[m.part] = true;
        think();
      } else if (m.type === "error") {
        setStatus((s) => ({ ...s, error: m.message }));
      } else if (m.type === "step" && m.seq === seq.current) {
        decisions.current = m.decisions;
        ready.current = { candidates: m.candidates, ms: m.ms, settings: settingsAt.current[m.seq], last: m.last };
        Object.assign(debug(), { decisions: m.decisions,
          step: { seq: m.seq, source: m.source, candidates: m.candidates, ms: m.ms } });
        // the chain has scattered (model says incoherent and the words are far apart): start a new phrase.
        // Absolute mode only: in relational mode leaps scatter the chain on purpose.
        if (mappingRef.current === "absolute" && m.coherence && m.coherence.pYes < 0.35 && m.coherence.spread < 0.2) {
          chain.current = chain.current.slice(-1);
          debug().chain = chain.current;
          think();
        }
      }
    };
    w.postMessage({ type: "init", base: MODEL_BASE } satisfies ToWorker);
    const onScroll = () => setIsScrolled(window.scrollY > 50);
    window.addEventListener("scroll", onScroll);
    return () => { w.terminate(); window.removeEventListener("scroll", onScroll); };
  }, [think]);

  const onKeyPress = (index: number) => {
    const d = decisions.current[index];
    const note = NOTE_MAPPING[index];
    playNote(note, slidersRef.current.volume);
    if (!d) return;   // still loading the word list
    const r = ready.current;
    if (r) setExplain({ note, prevNote: prevNote.current, chain: [...chain.current], decision: d, candidates: r.candidates,
                        settings: r.settings, thinkMs: r.ms, last: r.last });
    chain.current = [...chain.current, d.word];
    prevNote.current = note;
    Object.assign(debug(), { chain: chain.current, lastDecision: d });
    setCurrentNote(note);
    setCurrentWord(d.word);
    const s = d.step, n = s ? Math.abs(s.semitones) : 0;
    const tag = s ? (n === 0 ? "same key" : `${n} key${n > 1 ? "s" : ""} ${s.semitones > 0 ? "right" : "left"} · ${BAND_LABEL[s.band]}`)
      : d.source === "start" ? "first note" : KEY_PLACE(d.targetPitch);
    setHistory((h) => [...h, { note, word: d.word, timestamp: Date.now(), tag }]);
    const c = r?.candidates.find((x) => x.word === d.word);
    setContour((pts) => [...pts, { note, midi: midi(note), word: d.word, tone: c ? (c.pitch + c.brightness) / 2 : 5 }]);
    think();
  };

  const onSliderChange = (s: Sliders) => {
    setSliders(s);
    slidersRef.current = s;
    think();
  };

  const onButton = (id: string) => {
    if (id === "clear" || id === "reset") {
      chain.current = [];
      prevNote.current = null;
      debug().chain = chain.current;
      setHistory([]);
      setContour([]);
      setCurrentNote(null);
      setCurrentWord(null);
      think();
    }
  };

  const statusText = status.error ? `error: ${status.error}`
    : !status.lexicon ? "loading words..." : !status.model ? "loading model... (playing by similarity)" : "model ready";

  return (
    <div className="min-h-screen flex flex-col bg-background font-satoshi">
      <div className="text-center pt-1 md:pt-8">
        <h3 className="text-[0.5rem] md:text-xs font-semibold text-neutral-400 uppercase tracking-widest animate-in fade-in-0 duration-700">
          Scroll for History
        </h3>
      </div>
      <div className="text-center pt-8 pb-1 md:pt-8 md:pb-12">
        <h1 className="text-[5rem] md:text-[6rem] lg:text-[8rem] font-bold text-foreground tracking-tighter leading-none px-2 animate-in fade-in-0 duration-700 delay-100 fill-mode-backwards">
          Semantic Keyboard
        </h1>
        <p className="text-xs text-neutral-400 mt-2">
          <span data-testid="status">{statusText}</span> ·{" "}

          <button type="button" className="underline underline-offset-2" onClick={() => setShowHow((v) => !v)}
            aria-expanded={showHow}>how it works</button>
        </p>
        <div className="mt-4 flex flex-col items-center gap-2 px-4">
          <div className="inline-flex rounded-full border border-neutral-300 p-0.5 text-sm" role="group" aria-label="Key mapping">
            {(["relational", "absolute"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mapping === m}
                className={`rounded-full px-4 py-1 ${mapping === m ? "bg-foreground text-background" : "text-muted-foreground"}`}
                onClick={() => { setMapping(m); mappingRef.current = m; think(); }}>
                {m === "relational" ? "Melody" : "Pitch"}
              </button>
            ))}
          </div>
          <p className="max-w-xl text-xs text-muted-foreground" data-testid="mapping">{MODE_TEXT[mapping]}</p>
        </div>
        {showHow && (
          <div className="mx-auto mt-4 max-w-xl px-4 text-left lg:fixed lg:right-6 lg:top-6 lg:z-50 lg:mt-0 lg:w-[26rem]
                          lg:max-h-[70vh] lg:overflow-auto lg:rounded-xl lg:border lg:border-neutral-200 lg:bg-background/95
                          lg:p-5 lg:shadow-lg lg:backdrop-blur">
            <HowItWorks x={explain} />
          </div>
        )}
      </div>
      <div className="w-full flex justify-center px-4 mt-2">
        <div className="w-full max-w-[680px]">
          <ContourChart points={contour} />
        </div>
      </div>
      <div className={`display-container sticky top-0 z-30 w-full flex justify-center transition-all duration-300 bg-background ${isScrolled ? "py-0.5 md:py-2" : "py-1 md:py-8"}`}>
        <div className="flex items-center gap-3 sm:gap-4 md:gap-8 justify-center px-4">
          <NoteDisplay note={currentNote} />
          <WordDisplay word={currentWord} />
        </div>
      </div>
      <div className="flex-1 w-full flex justify-center px-2 sm:px-4 md:px-8 pb-[200px] sm:pb-[220px] md:pb-[400px] lg:pb-[500px] xl:pb-[600px]">
        <div className="w-full max-w-[320px] sm:max-w-[400px] md:max-w-[500px] mt-1 md:mt-8 px-2 flex flex-col max-h-full">
          <div className="overflow-y-auto flex-1">
            <PlayHistory history={history} currentNote={currentNote} />
          </div>
        </div>
      </div>
      <div className="keyboard-container fixed bottom-0 left-0 right-0 bg-background z-40 py-0 sm:py-1 md:py-2 lg:py-4 xl:py-6">
        <div className="flex items-center justify-center">
          <Keyboard onKeyPress={onKeyPress} onButton={onButton} sliders={sliders} onSliderChange={onSliderChange} />
        </div>
      </div>
    </div>
  );
}
