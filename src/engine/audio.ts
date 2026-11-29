// The keyboard's voice: a reedy pulse wave through a decaying filter, with vibrato, a short room and a limiter.
import { midi } from "./brain";

const DUTY = 0.35;       // pulse width (0.5 = square)
const BRIGHT = 9;        // filter start, x note frequency
const SETTLE = 4;        // filter end, x note frequency
const Q = 2;
const VIBRATO = 0.006;   // fraction of the pitch
const SUSTAIN = 0.6;     // fraction of the peak
const RELEASE = 0.45;    // seconds until the fade starts
const FADE = 0.12;       // time constant, seconds
const ROOM = 0.08;       // reverb wet level

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
let pulse: PeriodicWave | null = null;

function chain(c: AudioContext): AudioNode {
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -10; limiter.knee.value = 6; limiter.ratio.value = 8;
  limiter.attack.value = 0.003; limiter.release.value = 0.2;
  limiter.connect(c.destination);

  // impulse response: decaying noise
  const len = Math.floor(c.sampleRate * 1.2), ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  }
  const room = c.createConvolver(); room.buffer = ir;
  const wet = c.createGain(); wet.gain.value = ROOM;
  const input = c.createGain();
  input.connect(limiter);
  input.connect(room).connect(wet).connect(limiter);
  return input;
}

export function playNote(note: string, volume: number) {
  ctx ??= new AudioContext();
  const c = ctx;
  if (c.state === "suspended") void c.resume();
  out ??= chain(c);
  if (!pulse) {
    const n = 32, re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * DUTY);
    pulse = c.createPeriodicWave(re, im);
  }
  const t = c.currentTime, f = 440 * 2 ** ((midi(note) - 69) / 12), end = t + RELEASE + FADE * 6;

  const osc = c.createOscillator();
  osc.setPeriodicWave(pulse); osc.frequency.value = f;
  const lfo = c.createOscillator(), lfoDepth = c.createGain();
  lfo.frequency.value = 5.2;
  lfoDepth.gain.setValueAtTime(0, t);
  lfoDepth.gain.linearRampToValueAtTime(f * VIBRATO, t + 0.25);
  lfo.connect(lfoDepth).connect(osc.frequency);

  const filter = c.createBiquadFilter();
  filter.type = "lowpass"; filter.Q.value = Q;
  filter.frequency.setValueAtTime(Math.min(8000, f * BRIGHT), t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(400, f * SETTLE), t + 0.4);

  const gain = c.createGain(), peak = 0.2 * (volume / 100);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(peak, t + 0.015);
  gain.gain.setTargetAtTime(peak * SUSTAIN, t + 0.05, 0.1);
  gain.gain.setTargetAtTime(1e-4, t + RELEASE, FADE);

  osc.connect(filter).connect(gain).connect(out);
  osc.start(t); lfo.start(t); osc.stop(end); lfo.stop(end);
}
