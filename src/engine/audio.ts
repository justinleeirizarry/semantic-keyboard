// The keyboard's voice, one note per key press: a PT-1-style reed. A pulse wave (a little narrower than a square,
// so thinner and more nasal), through a filter that opens bright on the attack and settles, with a slight vibrato
// that comes in after the attack. A short room and a limiter round it off, so fast playing never clips.
import { midi } from "./brain";

const DUTY = 0.35;       // pulse width: 0.5 would be a square (buzzier), smaller is thinner and more nasal
const BRIGHT = 9;        // filter start, as a multiple of the note's pitch: a bright, buzzy attack
const SETTLE = 4;        // filter end, as a multiple of the pitch
const Q = 2;             // a touch of resonance on the attack
const VIBRATO = 0.006;   // vibrato depth, as a fraction of the pitch
const SUSTAIN = 0.6;     // level held after the attack, as a fraction of the peak
const RELEASE = 0.45;    // seconds after the attack the note starts to fade
const FADE = 0.12;       // how quickly it fades (time constant, seconds)
const ROOM = 0.08;       // how much of the room echo: just enough that notes aren't dry

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;   // dry + room, through the limiter
let pulse: PeriodicWave | null = null;

function chain(c: AudioContext): AudioNode {
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -10; limiter.knee.value = 6; limiter.ratio.value = 8;
  limiter.attack.value = 0.003; limiter.release.value = 0.2;
  limiter.connect(c.destination);

  // a short, soft room: decaying noise as the impulse response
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
  out ??= chain(c);
  if (!pulse) {   // the pulse wave, built from its harmonics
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
  lfoDepth.gain.linearRampToValueAtTime(f * VIBRATO, t + 0.25);   // vibrato fades in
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
