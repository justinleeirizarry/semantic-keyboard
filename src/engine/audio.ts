// A small Casio-like voice: a filtered square wave with a short envelope, one per key press.
import { midi } from "./brain";

let ctx: AudioContext | null = null;

export function playNote(note: string, volume: number) {
  ctx ??= new AudioContext();
  const t = ctx.currentTime;
  const osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = 440 * 2 ** ((midi(note) - 69) / 12);
  filter.type = "lowpass";
  filter.frequency.value = 2400;
  const peak = 0.25 * (volume / 100);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(peak, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak * 0.4, 1e-4), t + 0.15);
  gain.gain.exponentialRampToValueAtTime(1e-4, t + 0.6);
  osc.connect(filter).connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.65);
}
