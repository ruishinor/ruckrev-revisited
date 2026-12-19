// Race music: a driving electronic track in A minor (Am F C G) that builds in layers
// with the match: a pad on the start line, then kick, bass and hats at GO, claps and
// an arpeggio mid-race, open hats, crashes and tom fills in the final push.

import type { AudioEngine } from './engine';
import type { Layer, Params } from './library';
import { clamp, env, noise, tone } from './synth';

const CHORDS = [
  { root: 45, tones: [57, 60, 64] }, // Am
  { root: 41, tones: [57, 60, 65] }, // F
  { root: 48, tones: [55, 60, 64] }, // C
  { root: 43, tones: [55, 59, 62] }, // G
];
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function startMusic(E: AudioEngine, p0: Params): Layer {
  const ctx = E.ctx;
  const out = ctx.createGain();
  out.gain.value = 0;
  out.gain.setTargetAtTime(1, E.now, 0.4);
  out.connect(E.music);
  // the pad ducks under the kick
  const padBus = ctx.createGain();
  padBus.connect(out);
  let intensity = clamp(p0.intensity ?? 0.3, 0, 1);
  let step = 0;
  let nextAt = E.now + 0.15;
  let stopped = false;

  const pad = (t: number, tones: number[], len: number) => {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500 + 1300 * intensity;
    lp.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.045, t + len * 0.2);
    g.gain.setValueAtTime(0.045, t + len * 0.85);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 0.35);
    lp.connect(g).connect(padBus);
    for (const m of tones) {
      for (const cents of [-7, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(m - 12);
        o.detune.value = cents;
        o.connect(lp);
        o.start(t);
        o.stop(t + len + 0.4);
      }
    }
  };
  const kick = (t: number) => {
    tone(E, out, t, { f: 140, f1: 46, glide: 0.09, a: 0.002, d: 0.32, v: 0.55 });
    noise(E, out, t, { type: 'highpass', f: 3000, d: 0.004, v: 0.12 });
    padBus.gain.setValueAtTime(0.5, t);
    padBus.gain.linearRampToValueAtTime(1, t + 0.24);
  };
  const bass = (t: number, m: number, len: number, v: number) => {
    const f = mtof(m);
    tone(E, out, t, { f, a: 0.004, d: len, v: 0.22 * v });
    tone(E, out, t, { f, type: 'sawtooth', a: 0.004, d: len, v: 0.1 * v, filter: { type: 'lowpass', f: 420, f1: 140, q: 2 } });
  };
  const hat = (t: number, v: number, open: boolean) => noise(E, out, t, { type: 'highpass', f: 7600, d: open ? 0.17 : 0.032, v: (open ? 0.035 : 0.045) * v, pan: open ? 0.25 : -0.15 });
  const clap = (t: number) => {
    for (let i = 0; i < 3; i++) noise(E, out, t + i * 0.011, { f: 1300, q: 1, d: 0.012, v: 0.13 });
    noise(E, out, t + 0.033, { f: 1200, q: 0.9, d: 0.14, v: 0.1, verb: 0.3 });
  };
  const pluck = (t: number, f: number, len: number, pan: number) => {
    const g = env(E, t, 0.045, 0.003, len * 1.6);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 3;
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(420, t + 0.16);
    const pn = ctx.createStereoPanner();
    pn.pan.value = pan;
    lp.connect(g).connect(pn).connect(out);
    const send = ctx.createGain();
    send.gain.value = 0.18;
    pn.connect(send).connect(E.verb);
    for (const cents of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = cents;
      o.connect(lp);
      o.start(t);
      o.stop(t + len * 1.6 + 0.05);
    }
  };
  const crash = (t: number) => noise(E, out, t, { type: 'highpass', f: 5200, d: 1.5, v: 0.07, verb: 0.3 });
  const tom = (t: number, f: number) => {
    tone(E, out, t, { f: f * 1.6, f1: f, glide: 0.06, a: 0.002, d: 0.26, v: 0.28 });
    noise(E, out, t, { type: 'lowpass', f: 700, d: 0.05, v: 0.12 });
  };

  const schedule = (t: number, s: number, six: number) => {
    const bar = Math.floor(s / 16);
    const b = s % 16;
    const chord = CHORDS[bar % 4];
    const i = intensity;
    if (b === 0) pad(t, chord.tones, six * 16);
    if (i >= 0.2 && b % 4 === 0) kick(t);
    if (i >= 0.2 && b % 4 === 2) bass(t, chord.root, six * 1.7, 1);
    if (i >= 0.62 && b % 4 === 3) bass(t, chord.root + 12, six * 0.9, 0.7);
    if (i >= 0.3 && (b % 2 === 0 || i >= 0.55)) hat(t, b % 2 === 0 ? 1 : 0.55, false);
    if (i >= 0.75 && b % 4 === 2) hat(t, 1, true);
    if (i >= 0.45 && (b === 4 || b === 12)) clap(t);
    if (i >= 0.5) {
      const m = chord.tones[[0, 1, 2, 1][b % 4]] + (b % 8 >= 4 ? 12 : 0) + (i >= 0.8 ? 12 : 0);
      pluck(t, mtof(m), six * 0.9, b % 2 ? 0.25 : -0.25);
    }
    if (i >= 0.85 && b === 0 && bar % 4 === 0) crash(t);
    if (i >= 0.9 && bar % 4 === 3 && b >= 12) tom(t, [110, 95, 82, 70][b - 12]);
  };

  return {
    set(p) {
      if (p.intensity !== undefined) intensity = clamp(p.intensity, 0, 1);
    },
    update() {
      if (stopped) return;
      const now = E.now;
      if (nextAt < now) nextAt = now + 0.05;
      while (nextAt < now + 0.25) {
        const six = 60 / (108 + 26 * intensity) / 4;
        schedule(nextAt, step, six);
        step++;
        nextAt += six;
      }
    },
    stop() {
      stopped = true;
      out.gain.cancelScheduledValues(E.now);
      out.gain.setTargetAtTime(0, E.now, 0.15);
    },
  };
}
