// The short line under each word in the history: what the move did ("5 keys right · medium move"), where the key
// sits (Pitch mode), and whether the word repeated an earlier move or came from the recorded tune.
import type { Band, Decision } from "../engine/brain";
import type { PressSource } from "./session";

const BAND_LABEL: Record<Band, string> = { close: "small move", medium: "medium move", far: "big jump" };

export const keyPlace = (register: number) =>
  register < 2.5 ? "far left" : register < 4.5 ? "left side" : register < 5.5 ? "middle" : register < 7.5 ? "right side" : "far right";

export function stepTag(d: Decision, from: PressSource): string {
  const s = d.step, n = s ? Math.abs(s.semitones) : 0;
  const move = s ? (n === 0 ? "same key" : `${n} key${n > 1 ? "s" : ""} ${s.semitones > 0 ? "right" : "left"} · ${BAND_LABEL[s.band]}`)
    : d.source === "start" ? "first note" : keyPlace(d.targetPitch);
  const echo = d.echo ? ` · repeats ${d.echo.from[0]} → ${d.echo.from[1]}` : "";
  return move + echo + (from === "tune" ? " · from your tune" : "");
}
