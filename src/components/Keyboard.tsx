import React from "react";
import "./keyboard.css";

export interface Sliders { mode: number; volume: number; tone: number }

interface KeyboardProps {
  onKeyPress: (index: number) => void;
  onButton?: (id: string) => void;
  sliders: Sliders;
  onSliderChange: (sliders: Sliders) => void;
}

const BUTTONS: [string, string, string][] = [
  ["clear", "clear btn", "Clear"], ["del", "del btn", "Delete"], ["down", "down btn", "Down"], ["up", "up btn", "Up"],
  ["select", "select btn", "Select"], ["reset", "reset btn", "Reset"], ["demo", "demo btn", "Demo"],
  ["memory", "memory btn", "Memory"], ["onekey1", "onekey-1 bigbtn", "One Key 1"], ["onekey2", "onekey-2 bigbtn", "One Key 2"],
];

export default function Keyboard({ onKeyPress, onButton, sliders, onSliderChange }: KeyboardProps) {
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

  return (
    <div className="h-[104px] sm:h-[120px] md:h-[182px] lg:h-[234px] xl:h-[260px] flex items-end justify-center">
      <div className="scale-[0.40] sm:scale-[0.46] md:scale-[0.7] lg:scale-90 xl:scale-100 origin-bottom">
        <div className="wrapper">
          <div className="casio" role="group" aria-label="PT-1 keyboard">
            <div className="speaker"></div>
            <div className="logo">
              <h1>
                <span>Casio</span> <span>PT-1</span>
              </h1>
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
                        className={`slider ${s}-slider`} aria-label={`${s[0].toUpperCase()}${s.slice(1)} control`} />
                    </div>
                  </div>
                ))}
                {BUTTONS.map(([id, cls, label]) => (
                  <button type="button" key={id} className={`${cls} ${pressedButtons[id] ? "pressed" : ""}`}
                    onClick={() => handleButtonPress(id)} aria-label={label} />
                ))}
              </div>
            </div>
            <div className="keys-container">
              <div className="white">
                {Array.from({ length: 17 }, (_, index) => (
                  <button type="button" key={`white-${index}`} className={`key ${pressedKeys[index] ? "pressed" : ""}`}
                    onClick={() => handleKeyPress(index)} aria-label={`White key ${index + 1}`} />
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
                    <button type="button" key={`black-${index}`} className={`key ${pressedKeys[noteIndex] ? "pressed" : ""}`}
                      onClick={() => handleKeyPress(noteIndex)} aria-label={`Black key ${currentBlackKey + 1}`} />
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
