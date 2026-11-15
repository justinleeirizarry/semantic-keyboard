import React from "react";
import "./keyboard.css";
import { keyLabel } from "../lib/notes";

export interface Sliders { mode: number; volume: number; tone: number }

interface KeyboardProps {
  onKeyPress: (index: number) => void;
  onButton?: (id: string) => void;
  sliders: Sliders;
  onSliderChange: (sliders: Sliders) => void;
  lastKey?: number | null;   // the key the next step is measured from; gets a small marker
  latched?: string[];        // buttons held down by a mode (Memory while recording): shown pressed
}

// Play from the computer keyboard: the home row is the white keys from C4, the row above the black keys.
const COMPUTER_KEYS: Record<string, number> = {
  a: 0, s: 1, d: 2, f: 3, g: 4, h: 5, j: 6, k: 7, l: 8, ";": 9, "'": 10,
  w: 100, e: 101, t: 103, y: 104, u: 105, o: 106, p: 107,
};
const SHORTCUT: Record<number, string> = Object.fromEntries(
  Object.entries(COMPUTER_KEYS).map(([k, i]) => [i, k === ";" ? "Semicolon" : k === "'" ? "Quote" : k.toUpperCase()]));
// what each working control does (the PT-1's other buttons are decoration)
const BUTTON_HINT: Record<string, string> = {
  clear: "Clear: start the words over (keeps your recorded tune)", reset: "Reset: start over completely, recorded tune too",
  del: "Delete: undo the last word", demo: "Demo: play a short phrase",
  down: "Tempo down: slower demo", up: "Tempo up: faster demo",
  select: "Select: swap the last word for the next likeliest one",
  memory: "Memory: record a tune (press again to stop)",
  onekey1: "One Key: play the next note of your recorded tune, with new words",
  onekey2: "One Key: play the next note of your recorded tune, with new words",
};
const SLIDER_HINT: Record<keyof Sliders, string> = {
  mode: "Mode: how adventurous the words are (left safe, right surprising)",
  volume: "Volume",
  tone: "Tone: tilt the words darker (left) or brighter (right)",
};

const BUTTON_PRINT: [string, string][] = [
  ["clear", "clear"], ["del", "del"], ["down", "▼"], ["up", "▲"], ["select", "select"], ["reset", "reset"],
  ["demo", "demo."], ["memory", "memory"],
];

const BUTTONS: [string, string, string][] = [
  ["clear", "clear btn", "Clear"], ["del", "del btn", "Delete"], ["down", "down btn", "Down"], ["up", "up btn", "Up"],
  ["select", "select btn", "Select"], ["reset", "reset btn", "Reset"], ["demo", "demo btn", "Demo"],
  ["memory", "memory btn", "Memory"], ["onekey1", "onekey-1 bigbtn", "One Key 1"], ["onekey2", "onekey-2 bigbtn", "One Key 2"],
];

export default function Keyboard({ onKeyPress, onButton, sliders, onSliderChange, lastKey, latched = [] }: KeyboardProps) {
  const [pressedKeys, setPressedKeys] = React.useState<Record<number, boolean>>({});
  const [pressedButtons, setPressedButtons] = React.useState<Record<string, boolean>>({});

  const handleSliderChange = (slider: keyof Sliders) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onSliderChange({ ...sliders, [slider]: parseInt(e.target.value, 10) });

  const handleButtonPress = (buttonId: string) => {
    setPressedButtons((prev) => ({ ...prev, [buttonId]: true }));
    onButton?.(buttonId);
    setTimeout(() => setPressedButtons((prev) => ({ ...prev, [buttonId]: false })), 1000);
  };

  const handleKeyPress = (index: number) => {
    setPressedKeys((prev) => ({ ...prev, [index]: true }));
    onKeyPress(index);
    setTimeout(() => setPressedKeys((prev) => ({ ...prev, [index]: false })), 150);
  };

  // An instrument sounds on press, not on release: play on pointerdown, and let the click that follows
  // (or a keyboard Enter/Space click, which has no pointerdown) through only when pointerdown didn't fire.
  const pointerFired = React.useRef(false);
  const keyHandlers = (index: number) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.button !== 0) return; pointerFired.current = true; handleKeyPress(index); },
    onClick: () => { if (pointerFired.current) { pointerFired.current = false; return; } handleKeyPress(index); },
  });

  const pressFromComputer = React.useEffectEvent((index: number) => handleKeyPress(index));
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "range") || t.tagName === "TEXTAREA")) return;
      const index = COMPUTER_KEYS[e.key.toLowerCase()];
      if (index === undefined) return;
      e.preventDefault();
      pressFromComputer(index);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="h-[104px] sm:h-[120px] md:h-[182px] lg:h-[234px] xl:h-[260px] flex items-end justify-center">
      <div className="scale-[0.40] sm:scale-[0.46] md:scale-[0.7] lg:scale-90 xl:scale-100 origin-bottom">
        <div className="wrapper">
          <div className="casio" role="group" aria-label="Semantic Keyboard">
            <div className="speaker"></div>
            <div className="logo" aria-hidden>
              <p>
                <span>Semantic</span> <span>Keyboard</span>
              </p>
            </div>
            <div className="controls">
              <div className="controls-labels">
                <p>mode</p>
                <p>volume</p>
                <p>tone</p>
                <p>tempo</p>
                <p>one key play</p>
              </div>
              <div className="controls-bar">
                {(["mode", "volume", "tone"] as const).map((s) => (
                  <div className={`${s}-container`} key={s}>
                    <div className={`${s}-bar`}>
                      <input type="range" min="0" max="100" value={sliders[s]} onChange={handleSliderChange(s)}
                        className={`slider ${s}-slider`} aria-label={SLIDER_HINT[s]} title={SLIDER_HINT[s]} />
                    </div>
                  </div>
                ))}
                {BUTTONS.map(([id, cls, label]) => (
                  <button type="button" key={id} className={`${cls} ${pressedButtons[id] || latched.includes(id) ? "pressed" : ""}`}
                    onClick={() => handleButtonPress(id)} aria-label={BUTTON_HINT[id] ? label : `${label} (not used)`}
                    title={BUTTON_HINT[id]} aria-disabled={BUTTON_HINT[id] ? undefined : true} />
                ))}
              </div>
              <div className="button-labels" aria-hidden>
                {BUTTON_PRINT.map(([id, text]) => (
                  <span key={id} className={`button-label ${id}-label ${id === "down" || id === "up" ? "arrow" : ""}`}>
                    {id === "down" || id === "up" ? (
                      // a white triangle in a dark square, drawn rather than typed so it sits dead centre
                      <svg viewBox="0 0 10 10" width="9" height="9">
                        <rect width="10" height="10" fill="#3a3436" />
                        <polygon fill="#f4f2ea" points={id === "up" ? "5,2.2 8,7.4 2,7.4" : "2,2.6 8,2.6 5,7.8"} />
                      </svg>
                    ) : <span>{text}</span>}
                  </span>
                ))}
              </div>
            </div>
            <div className="keys-container">
              <div className="white">
                {Array.from({ length: 17 }, (_, index) => (
                  <button type="button" key={`white-${index}`} className={`key ${pressedKeys[index] ? "pressed" : ""} ${lastKey === index ? "last-key" : ""}`}
                    {...keyHandlers(index)} aria-label={keyLabel(index)} aria-keyshortcuts={SHORTCUT[index]} />
                ))}
              </div>
              <div className="black">
                {Array.from({ length: 16 }, (_, index) => {
                  if (index === 2 || index === 5 || index === 9 || index === 12) return <div key={`black-${index}`} />;
                  const blackKeyIndices = [100, 101, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113];
                  let currentBlackKey = 0;
                  for (let i = 0; i < index; i++) if (i !== 2 && i !== 5 && i !== 9 && i !== 12) currentBlackKey++;
                  const noteIndex = blackKeyIndices[currentBlackKey];
                  return (
                    <button type="button" key={`black-${index}`} className={`key ${pressedKeys[noteIndex] ? "pressed" : ""} ${lastKey === noteIndex ? "last-key" : ""}`}
                      {...keyHandlers(noteIndex)} aria-label={keyLabel(noteIndex)} aria-keyshortcuts={SHORTCUT[noteIndex]} />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
