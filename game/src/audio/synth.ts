// Building blocks for the sound library: envelopes, routed oscillators and noise,
// texture playback, and the "instruments" the catalogue is made of (impacts, mallets,
// metal, cowbell, whistle, air horn, drum, whoosh, timer beep, breath, heartbeat).

import type { AudioEngine } from './engine';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Musical semitones to a frequency ratio. */
export const st = (n: number) => Math.pow(2, n / 12);
/** A random value in [a, b). */
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** A gain with a linear attack, an optional hold and an exponential release, from t. */
export function env(E: AudioEngine, t: number, peak: number, a: number, d: number, h = 0): GainNode {
  const g = E.ctx.createGain();
  const p = Math.max(peak, 0.0002);
  const at = Math.max(a, 0.001);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(p, t + at);
  if (h > 0) g.gain.setValueAtTime(p, t + at + h);
  g.gain.exponentialRampToValueAtTime(0.0001, t + at + h + Math.max(d, 0.005));
  return g;
}

/** Sends a node to out, through a stereo panner when pan is set, plus a reverb send. */
export function route(E: AudioEngine, node: AudioNode, out: AudioNode, pan = 0, verb = 0) {
  let n = node;
  if (pan) {
    const p = E.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    n.connect(p);
    n = p;
  }
  n.connect(out);
  if (verb > 0) {
    const s = E.ctx.createGain();
    s.gain.value = verb;
    n.connect(s).connect(E.verb);
  }
}

export interface FilterSpec {
  type: BiquadFilterType;
  f: number;
  q?: number;
  /** sweep to this frequency over the sound */
  f1?: number;
  gain?: number;
}

function filter(E: AudioEngine, t: number, len: number, s: FilterSpec): BiquadFilterNode {
  const f = E.ctx.createBiquadFilter();
  f.type = s.type;
  f.frequency.setValueAtTime(s.f, t);
  if (s.f1) f.frequency.exponentialRampToValueAtTime(s.f1, t + len);
  f.Q.value = s.q ?? 0.8;
  if (s.gain) f.gain.value = s.gain;
  return f;
}

export interface ToneOpts {
  f: number;
  /** glide to this frequency */
  f1?: number;
  /** glide time (default: the whole sound) */
  glide?: number;
  type?: OscillatorType;
  a?: number;
  h?: number;
  d: number;
  v: number;
  detune?: number;
  pan?: number;
  verb?: number;
  filter?: FilterSpec;
}

export function tone(E: AudioEngine, out: AudioNode, t: number, o: ToneOpts): OscillatorNode {
  const ctx = E.ctx;
  const a = o.a ?? 0.004;
  const len = a + (o.h ?? 0) + o.d;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + (o.glide ?? len));
  if (o.detune) osc.detune.value = o.detune;
  const g = env(E, t, o.v, a, o.d, o.h ?? 0);
  if (o.filter) osc.connect(filter(E, t, len, o.filter)).connect(g);
  else osc.connect(g);
  route(E, g, out, o.pan, o.verb);
  osc.start(t);
  osc.stop(t + len + 0.05);
  return osc;
}

export interface NoiseOpts {
  buf?: AudioBuffer;
  f: number;
  f1?: number;
  q?: number;
  type?: BiquadFilterType;
  a?: number;
  h?: number;
  d: number;
  v: number;
  rate?: number;
  pan?: number;
  verb?: number;
}

export function noise(E: AudioEngine, out: AudioNode, t: number, o: NoiseOpts) {
  const ctx = E.ctx;
  const a = o.a ?? 0.002;
  const len = a + (o.h ?? 0) + o.d;
  const buf = o.buf ?? E.white;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.playbackRate.value = o.rate ?? 1;
  const g = env(E, t, o.v, a, o.d, o.h ?? 0);
  src.connect(filter(E, t, len, { type: o.type ?? 'bandpass', f: o.f, f1: o.f1, q: o.q })).connect(g);
  route(E, g, out, o.pan, o.verb);
  src.start(t, Math.random() * Math.max(0, buf.duration - len - 0.1));
  src.stop(t + len + 0.05);
}

export interface SampleOpts {
  v: number;
  rate?: number;
  filter?: FilterSpec;
  pan?: number;
  verb?: number;
  offset?: number;
  dur?: number;
  loop?: boolean;
  /** fade in over this many seconds */
  fadeIn?: number;
}

/** Plays a texture buffer once (or looped until stopped); returns the source. */
export function sample(E: AudioEngine, out: AudioNode, t: number, buf: AudioBuffer, o: SampleOpts): { src: AudioBufferSourceNode; gain: GainNode } {
  const ctx = E.ctx;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = !!o.loop;
  src.playbackRate.value = o.rate ?? 1;
  const g = ctx.createGain();
  if (o.fadeIn) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.v, t + o.fadeIn);
  } else g.gain.value = o.v;
  if (o.filter) src.connect(filter(E, t, o.dur ?? buf.duration, o.filter)).connect(g);
  else src.connect(g);
  route(E, g, out, o.pan, o.verb);
  if (o.loop) src.start(t, o.offset ?? 0);
  else src.start(t, o.offset ?? 0, o.dur);
  return { src, gain: g };
}

// ---------------------------------------------------------------------------
// Instruments

/** A body impact: a soft low thump (a heel, a knee, a pack hitting the ground). */
export function thud(E: AudioEngine, out: AudioNode, t: number, v: number, f = 72, d = 0.12, pan = 0) {
  tone(E, out, t, { f: f * 1.9, f1: f, glide: 0.05, a: 0.002, d, v, pan });
  noise(E, out, t, { type: 'lowpass', f: 260, q: 0.7, d: d * 0.45, v: v * 0.55, pan });
}

/** A marimba-like wooden mallet: the friendly "reward" tone of the game. */
export function mallet(E: AudioEngine, out: AudioNode, t: number, f: number, v: number, d = 0.55, pan = 0, verb = 0.12) {
  tone(E, out, t, { f, a: 0.002, d, v, pan, verb });
  tone(E, out, t, { f: f * 3.93, a: 0.001, d: d * 0.16, v: v * 0.32, pan, verb });
  tone(E, out, t, { f: f * 9.2, a: 0.001, d: 0.025, v: v * 0.1, pan });
}

/** A small bright bell. */
export function bell(E: AudioEngine, out: AudioNode, t: number, f: number, v: number, d = 1.2, pan = 0, verb = 0.25) {
  const parts: [number, number, number][] = [
    [1, 1, 1],
    [2.01, 0.45, 0.7],
    [2.76, 0.32, 0.5],
    [4.07, 0.18, 0.32],
    [5.43, 0.1, 0.22],
  ];
  for (const [r, a, k] of parts) tone(E, out, t, { f: f * r, a: 0.001, d: d * k, v: v * a, pan, verb });
}

/** A struck steel weight plate: inharmonic modes, slow beating, a long ring. */
export function plate(E: AudioEngine, out: AudioNode, t: number, f: number, v: number, d = 1.8, pan = 0) {
  const modes: [number, number, number][] = [
    [1, 1, 1],
    [1.594, 0.6, 0.8],
    [2.136, 0.5, 0.6],
    [2.653, 0.42, 0.5],
    [3.156, 0.3, 0.38],
    [3.652, 0.22, 0.3],
    [4.95, 0.12, 0.2],
  ];
  for (const [r, a, k] of modes) {
    tone(E, out, t, { f: f * r, a: 0.001, d: d * k, v: v * a * 0.6, pan, verb: 0.3 });
    tone(E, out, t, { f: f * r * 1.0035, a: 0.001, d: d * k * 0.9, v: v * a * 0.4, pan });
  }
  noise(E, out, t, { type: 'highpass', f: 2500, d: 0.02, v: v * 0.8, pan });
}

/** A hand cowbell, the sound of every race finish. */
export function cowbell(E: AudioEngine, out: AudioNode, t: number, v: number, f = 560, pan = 0) {
  for (const [r, a] of [
    [1, 1],
    [1.48, 0.8],
  ] as const) {
    tone(E, out, t, { f: f * r, type: 'square', a: 0.001, d: 0.045, v: v * a, pan, filter: { type: 'bandpass', f: f * 3.1, q: 0.9 } });
    tone(E, out, t, { f: f * r, type: 'square', a: 0.002, d: 0.32, v: v * a * 0.3, pan, verb: 0.2, filter: { type: 'bandpass', f: f * 2.4, q: 1.4 } });
  }
}

/** A cowbell shaken fast: a rattle of hits. */
export function cowbellShake(E: AudioEngine, out: AudioNode, t: number, v: number, n: number, f = 560, pan = 0) {
  for (let i = 0; i < n; i++) cowbell(E, out, t + i * rnd(0.1, 0.13), v * (i % 2 ? 0.75 : 1) * rnd(0.85, 1), f, pan);
}

/** A referee's pea whistle: the rattling pea makes the trill. */
export function whistle(E: AudioEngine, out: AudioNode, t: number, dur: number, v: number, f = 2950, pan = 0) {
  const ctx = E.ctx;
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(f * 0.96, t);
  osc.frequency.linearRampToValueAtTime(f, t + 0.035);
  const lfo = ctx.createOscillator();
  lfo.type = 'triangle';
  lfo.frequency.value = rnd(29, 35);
  const depth = ctx.createGain();
  depth.gain.value = f * 0.045;
  lfo.connect(depth).connect(osc.frequency);
  const lfo2 = ctx.createOscillator();
  lfo2.frequency.value = rnd(19, 24);
  const depth2 = ctx.createGain();
  depth2.gain.value = f * 0.015;
  lfo2.connect(depth2).connect(osc.frequency);
  const am = ctx.createGain();
  am.gain.value = 0.72;
  const amDepth = ctx.createGain();
  amDepth.gain.value = 0.28;
  lfo.connect(amDepth).connect(am.gain);
  const g = env(E, t, v, 0.012, 0.06, Math.max(0, dur - 0.07));
  osc.connect(am).connect(g);
  route(E, g, out, pan, 0.3);
  const end = t + dur + 0.1;
  for (const o of [osc, lfo, lfo2]) {
    o.start(t);
    o.stop(end);
  }
  noise(E, out, t, { f, q: 5, a: 0.01, h: Math.max(0, dur - 0.06), d: 0.05, v: v * 0.35, pan });
}

let shaperCurve: Float32Array<ArrayBuffer> | null = null;
function drive(E: AudioEngine): WaveShaperNode {
  if (!shaperCurve) {
    shaperCurve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) shaperCurve[i] = Math.tanh(((i / 1023) * 2 - 1) * 2.6);
  }
  const ws = E.ctx.createWaveShaper();
  ws.curve = shaperCurve;
  return ws;
}

/** A compressed-air horn: the start and finish line blast. */
export function horn(E: AudioEngine, out: AudioNode, t: number, dur: number, v: number, f = 415, pan = 0) {
  const ctx = E.ctx;
  const mix = ctx.createGain();
  mix.gain.value = 0.3;
  const sh = drive(E);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = f * 2.7;
  bp.Q.value = 0.6;
  const pk = ctx.createBiquadFilter();
  pk.type = 'peaking';
  pk.frequency.value = 1250;
  pk.gain.value = 5;
  pk.Q.value = 1.2;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 4800;
  const g = env(E, t, v, 0.035, 0.14, Math.max(0, dur - 0.1));
  mix.connect(sh).connect(bp).connect(pk).connect(lp).connect(g);
  route(E, g, out, pan, 0.45);
  const oscs: OscillatorNode[] = [];
  for (const cents of [-9, 0, 7]) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.detune.value = cents;
    o.frequency.setValueAtTime(f * 0.93, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
    o.connect(mix);
    oscs.push(o);
  }
  const sub = ctx.createOscillator();
  sub.type = 'square';
  sub.frequency.value = f / 2;
  const sg = ctx.createGain();
  sg.gain.value = 0.12;
  sub.connect(sg).connect(mix);
  oscs.push(sub);
  for (const o of oscs) {
    o.start(t);
    o.stop(t + dur + 0.3);
  }
  noise(E, out, t, { f: 1600, q: 0.8, d: 0.09, v: v * 0.3, pan });
}

/** A big drum (taiko-like): a pitch-dropping skin with a slap. */
export function drum(E: AudioEngine, out: AudioNode, t: number, v: number, f = 55, d = 0.7, pan = 0) {
  tone(E, out, t, { f: f * 2.4, f1: f, glide: 0.07, a: 0.001, d, v, pan, verb: 0.35 });
  tone(E, out, t, { f: f * 1.5, f1: f * 0.75, glide: 0.1, type: 'triangle', a: 0.001, d: d * 0.5, v: v * 0.3, pan });
  noise(E, out, t, { type: 'lowpass', f: 900, f1: 200, q: 0.8, d: 0.09, v: v * 0.6, pan, verb: 0.3 });
}

/** Air rushing past: a band of noise sweeping up and down while it pans across. */
export function whoosh(E: AudioEngine, out: AudioNode, t: number, dur: number, v: number, p0 = -0.8, p1 = 0.8, f0 = 450, fPeak = 2600) {
  const ctx = E.ctx;
  const src = ctx.createBufferSource();
  src.buffer = E.pink;
  src.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(fPeak, t + dur * 0.6);
  bp.frequency.exponentialRampToValueAtTime(f0 * 1.4, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(v, t + dur * 0.58);
  g.gain.linearRampToValueAtTime(0.0001, t + dur);
  const p = ctx.createStereoPanner();
  p.pan.setValueAtTime(p0, t);
  p.pan.linearRampToValueAtTime(p1, t + dur);
  src.connect(bp).connect(g).connect(p).connect(out);
  src.start(t, Math.random() * 2);
  src.stop(t + dur + 0.05);
}

/** An electronic race-clock beep. */
export function beep(E: AudioEngine, out: AudioNode, t: number, f: number, dur: number, v: number) {
  tone(E, out, t, { f, a: 0.003, h: dur, d: 0.025, v });
  tone(E, out, t, { f, type: 'square', a: 0.003, h: dur, d: 0.02, v: v * 0.07, filter: { type: 'lowpass', f: 6000 } });
}

/** A soft tactile tap for buttons. */
export function tap(E: AudioEngine, out: AudioNode, t: number, v: number) {
  noise(E, out, t, { type: 'highpass', f: 2600, d: 0.012, v: v * 0.7 });
  tone(E, out, t, { f: 1700, f1: 1500, a: 0.001, d: 0.028, v: v * 0.5 });
  tone(E, out, t, { f: 210, a: 0.001, d: 0.03, v: v * 0.4 });
}

/** One breath: in through the mouth (a brighter, narrower hiss) or out (a broader "hhah"). */
export function breath(E: AudioEngine, out: AudioNode, t: number, dur: number, v: number, inhale: boolean, strain = 0) {
  const ctx = E.ctx;
  const src = ctx.createBufferSource();
  src.buffer = E.pink;
  src.loop = true;
  const g = ctx.createGain();
  g.gain.value = 0;
  // breath-shaped gain curve: inhale swells, exhale bursts then trails off
  const n = 24;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    const s = inhale ? Math.pow(Math.sin(Math.PI * Math.pow(k, 0.8)), 1.4) : Math.min(1, k / 0.12) * Math.pow(1 - k, 1.6);
    curve[i] = s * v;
  }
  g.gain.setValueCurveAtTime(curve, t, dur);
  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.value = (inhale ? 1500 : 850) * rnd(0.92, 1.08);
  f1.Q.value = inhale ? 1.3 : 0.9;
  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.value = (inhale ? 3100 : 1750) * rnd(0.92, 1.08);
  f2.Q.value = inhale ? 2.2 : 1.4;
  const f2g = ctx.createGain();
  f2g.gain.value = inhale ? 0.7 : 0.55;
  src.connect(f1).connect(g);
  src.connect(f2).connect(f2g).connect(g);
  g.connect(out);
  src.start(t, Math.random() * 3);
  src.stop(t + dur + 0.05);
  // a strained exhale gets a faint voiced edge
  if (!inhale && strain > 0.05) {
    tone(E, out, t + dur * 0.04, { f: rnd(118, 132), f1: rnd(98, 108), type: 'sawtooth', a: dur * 0.08, d: dur * 0.55, v: v * 0.22 * strain, filter: { type: 'bandpass', f: 640, q: 2.2 } });
  }
}

/** A heartbeat as you hear it in your ears: lub-dub. */
export function heart(E: AudioEngine, out: AudioNode, t: number, v: number) {
  tone(E, out, t, { f: 64, f1: 46, glide: 0.09, a: 0.008, d: 0.15, v });
  // a little upper knock so it still reads on phone speakers
  tone(E, out, t, { f: 150, f1: 110, glide: 0.04, type: 'triangle', a: 0.003, d: 0.05, v: v * 0.3 });
  noise(E, out, t, { type: 'lowpass', f: 130, q: 0.7, d: 0.07, v: v * 0.6 });
  tone(E, out, t + 0.17, { f: 76, f1: 55, glide: 0.07, a: 0.006, d: 0.11, v: v * 0.72 });
  noise(E, out, t + 0.17, { type: 'lowpass', f: 160, q: 0.7, d: 0.05, v: v * 0.45 });
}

/** A swallow of water. */
export function gulp(E: AudioEngine, out: AudioNode, t: number, v: number) {
  tone(E, out, t, { f: 190, f1: 540, glide: 0.05, a: 0.004, d: 0.07, v, filter: { type: 'lowpass', f: 1400 } });
  tone(E, out, t + 0.035, { f: 330, f1: 170, glide: 0.05, a: 0.003, d: 0.06, v: v * 0.45 });
  noise(E, out, t, { f: 420, q: 3, d: 0.05, v: v * 0.3 });
}
