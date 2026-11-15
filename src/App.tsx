import { useCallback, useRef, useState } from "react";
import Keyboard from "./components/Keyboard";
import WordDisplay from "./components/WordDisplay";
import ChartView, { type View } from "./components/ChartView";
import HowPanel from "./components/HowPanel";
import StatusLight from "./components/StatusLight";
import TextToggle from "./components/TextToggle";
import type { Mapping } from "./engine/brain";
import { useSession } from "./session/useSession";
import { useTune } from "./session/useTune";
import { TEMPO, useDemo } from "./session/useDemo";
import type { PressSource } from "./session/session";
import { useNotice } from "./hooks/useNotice";
import { useChartHeight, useEscape, useHeightVar, useKeyboardScale, useScrolled } from "./hooks/layout";
import { EASE, PRESS } from "./lib/ui";

const MODE_TEXT: Record<Mapping, string> = {
  relational: "Small steps between keys keep words similar; big jumps leap somewhere new. Right is brighter, left is darker.",
  absolute: "Each key has its own tone: keys on the left pick deep, dark words, keys on the right light, bright ones.",
};

export default function App() {
  const s = useSession();
  const { session } = s;
  const [notice, say] = useNotice();
  const tune = useTune(say);
  const demo = useDemo();

  const [view, setView] = useState<View>("line");
  const [showHow, setShowHow] = useState(false);
  const closeHow = useCallback(() => setShowHow(false), []);
  const keyboardBox = useRef<HTMLElement>(null);
  const stickyBox = useRef<HTMLDivElement>(null);
  const chartBox = useRef<HTMLDivElement>(null);
  const mainBox = useRef<HTMLElement>(null);
  const showChart = s.contour.length >= 2;
  const isScrolled = useScrolled();
  const kbScale = useKeyboardScale(showHow);
  const chartH = useChartHeight(chartBox, keyboardBox, mainBox, showChart, `${showHow} ${view}`);
  useHeightVar(keyboardBox, "--kb-h");
  useHeightVar(stickyBox, "--top-h");
  useEscape(showHow, closeHow);   // on phones the panel covers the keyboard

  /** Any press stops the demo; a player's press is recorded while Memory is on. */
  const press = (key: number, from: PressSource) => {
    if (from !== "demo") demo.cancel();
    if (from === "player") {
      session.expectKey(undefined);
      if (!tune.record(key)) say(null);
    }
    session.press(key, from);
  };

  /** One Key: play the recorded tune's next note, with freshly picked words. */
  const playTuneNote = () => {
    const n = tune.next();
    if (!n) return say("no tune yet: press Memory, play a few notes, press Memory again", true);
    session.expectKey(n.following);
    say(`playing your tune · note ${n.index + 1} of ${n.length}${session.mapping === "absolute" ? " · echoes happen in Melody" : ""}`);
    press(n.key, "tune");
  };

  const onButton = (id: string) => {
    if (id === "clear") { demo.cancel(); session.clear(); }
    else if (id === "reset") {
      demo.cancel();
      tune.reset();
      session.expectKey(undefined);
      session.clear();
      say("cleared everything, recorded tune too", true);
    }
    else if (id === "del") { demo.cancel(); tune.dropLast(); session.undo(); }
    else if (id === "demo") void demo.play(() => session.clear(), (k) => press(k, "demo"));
    else if (id === "memory") tune.toggle();
    else if (id === "onekey1" || id === "onekey2") playTuneNote();
    else if (id === "select") { if (!session.select()) say("play a note first, then Select tries its other words", true); }
    else if (id === "down" || id === "up") say(`tempo ${demo.changeTempo(id === "up" ? TEMPO.step : -TEMPO.step)}`, true);
  };

  const viewOptions: (readonly [View, string, string])[] = [
    ["line", "Melody and tone", "Your melody (dashed) beside each word's tone, dark to bright"],
    ...(s.dims ? [["map", "Meaning map", "Each word placed by meaning: calm to energetic, dark to bright"] as const] : []),
    ["list", "History", "Every note and the word it played, newest first"],
  ];
  const chartSwitch = <TextToggle label="Chart" size="text-xs" value={view} onChange={setView} options={viewOptions} />;
  const { status } = s;
  const statusText = status.error ? "The model couldn't load."
    : !status.lexicon ? "loading words…" : !status.model ? "loading model… (playing by similarity)" : "model ready";

  return (
    // the keyboard is fixed to the bottom; --kb-h (its measured height) keeps content clear of it
    <div className="min-h-screen bg-background font-satoshi" style={{ paddingBottom: "calc(var(--kb-h, 300px) + 1rem)" }}>
      <a href="#keyboard" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md
                                     focus:bg-foreground focus:px-3 focus:py-2 focus:text-sm focus:text-background">
        Skip to keyboard
      </a>
      <main ref={mainBox} className={`transition-[padding] duration-200 ${EASE} ${showHow ? "lg:pr-[28rem]" : ""}`}>
      <p className="sr-only" aria-live="polite" aria-atomic>{s.history.at(-1)?.word ?? ""}</p>
      <p className="sr-only" aria-live="polite" aria-atomic>{tune.recording ? "recording" : notice ?? ""}</p>
      <header className="relative z-40 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 sm:px-6 pt-4 sm:pt-5">
        <div className="flex items-center gap-2.5">
          <StatusLight text={statusText} error={!!status.error} ready={status.model} />
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">Semantic Keyboard</h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {(tune.recording || notice || status.error) && (
            <span className="inline-flex items-center gap-1.5">
              {status.error && <span className="text-foreground">{statusText}</span>}
              {(tune.recording || notice) && (
                <span data-testid="notice" className="text-foreground">
                  {tune.recording ? `recording · ${tune.length} note${tune.length === 1 ? "" : "s"}` : notice}
                </span>
              )}
              {status.error && (
                <button type="button" className={`ml-1 underline underline-offset-2 text-foreground ${PRESS}`}
                  onClick={() => window.location.reload()}>Reload to try again</button>
              )}
            </span>
          )}
          <TextToggle label="Key mapping" size="text-sm" value={s.mapping} onChange={s.setMapping}
            options={[["relational", "Melody", MODE_TEXT.relational], ["absolute", "Pitch", MODE_TEXT.absolute]]} />
          <button type="button" aria-expanded={showHow} aria-label="What? How it works" onClick={() => setShowHow((v) => !v)}
            className={`text-sm px-1.5 py-1 underline-offset-[6px] decoration-2 transition-colors duration-150
                        ${showHow ? "text-foreground font-medium underline decoration-accent" : "text-muted-foreground hover:text-foreground"}`}>
            What?
          </button>
        </div>
      </header>

      <div ref={stickyBox} className={`sticky top-0 z-30 bg-background px-4 transition-[padding,border-color] duration-200 ${EASE} border-b
                       ${isScrolled ? "py-2 border-rule" : "pt-5 pb-2 sm:pt-9 border-transparent"}`}>
        {/* wide screens, panel closed: the chart switch sits beside the word */}
        <WordDisplay current={s.history.at(-1) ?? null} compact={isScrolled} modeName={s.mapping === "relational" ? "Melody" : "Pitch"}
                     modeText={MODE_TEXT[s.mapping]} showMode={s.modeJustChanged}
                     choices={s.showChoices ? s.explain?.decision.alternatives : undefined}
                     beside={showChart && !showHow ? chartSwitch : undefined} />
      </div>
      {showChart && (
        // narrow screens or panel open: the switch gets its own line, so a long word can't push it under the panel
        <div className={`w-full flex justify-center px-4 ${showHow ? "" : "lg:hidden"}`}>
          <div className="w-full max-w-[820px] flex justify-center">{chartSwitch}</div>
        </div>
      )}
      {showChart && (
        <div ref={chartBox} className="w-full flex justify-center px-4 mt-2 sm:mt-3">
          <div className="w-full max-w-[820px]">
            <div className="min-w-0">
              <ChartView view={view} points={s.contour} dims={s.dims} history={s.history} height={chartH} />
            </div>
          </div>
        </div>
      )}
      {showHow && <HowPanel explain={s.explain} onClose={closeHow} />}
      </main>
      <section ref={keyboardBox} id="keyboard" tabIndex={-1} aria-label="Keyboard" className={`keyboard-container fixed outline-none bottom-0 left-0 right-0 bg-background z-40 py-1 md:py-2 lg:py-3
                                         transition-[padding] duration-200 ${EASE} ${showHow ? "lg:pr-[28rem]" : ""}`}>
        <div className={`flex items-center justify-center origin-bottom transition-transform duration-200 ${EASE}`}
             style={kbScale < 1 ? { transform: `scale(${kbScale})` } : undefined}>
          <Keyboard onKeyPress={(k) => press(k, "player")} onButton={onButton} sliders={s.sliders} onSliderChange={s.setSliders}
                    lastKey={s.lastKey} latched={tune.recording ? ["memory"] : []} />
        </div>
      </section>
    </div>
  );
}
