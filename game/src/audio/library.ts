// The Ruck Rush sound library: every sound in the game, with a name, when it plays
// and its variants. The game (src/audio/sfx.ts) and the soundboard page play these
// same recipes, so what you review on the board is exactly what plays in a match.

import type { AudioEngine, TexName } from './engine';
import { startMusic } from './music';
import { beep, bell, breath, clamp, cowbell, cowbellShake, drum, env, gulp, heart, horn, lerp, mallet, noise, plate, rnd, route, sample, st, tap, thud, tone, whistle, whoosh } from './synth';

export type Group = 'Footsteps' | 'Body' | 'Pickups' | 'Race' | 'Flag & team' | 'Interface' | 'Ambience' | 'Music';
export const GROUPS: Group[] = ['Footsteps', 'Body', 'Pickups', 'Race', 'Flag & team', 'Interface', 'Ambience', 'Music'];

export interface Choice {
  label: string;
  value: number;
}

export interface ParamDef {
  key: string;
  label: string;
  /** a fixed set of variants (buttons on the board) */
  choices?: Choice[];
  /** or a continuous range (a slider) */
  min?: number;
  max?: number;
  def: number;
}

export type Params = Record<string, number>;

interface Meta {
  id: string;
  name: string;
  group: Group;
  /** When the game plays it, in plain words. */
  when: string;
  /** Bumped every time the sound is revised, so feedback can tell old notes from new. */
  rev: number;
  params?: ParamDef[];
}

export interface SoundDef extends Meta {
  /** Plays at time t on the given bus; returns its length in seconds. */
  play(E: AudioEngine, t: number, p: Params, out?: AudioNode): number;
}

export interface Layer {
  set(p: Params): void;
  /** Call often (every frame or ~20 times a second): schedules what comes next. */
  update(): void;
  stop(): void;
}

export interface LayerDef extends Meta {
  params: ParamDef[];
  /** textures it plays (start it once they are ready, to avoid building them on the spot) */
  needs?: TexName[];
  start(E: AudioEngine, p: Params): Layer;
}

const PACKS: Choice[] = [
  { label: '10 lb', value: 10 },
  { label: '20 lb', value: 20 },
  { label: '30 lb', value: 30 },
  { label: '45 lb', value: 45 },
];
const PACE: Choice[] = [
  { label: 'March', value: 0.67 },
  { label: 'Ruck shuffle', value: 0.85 },
];
const STREAK: Choice[] = [0, 2, 4, 6].map((v) => ({ label: v ? `Streak ×${v}` : 'No streak', value: v }));

let takeN = 0;
/** A different take of a texture each time, never the same twice running. */
function take(E: AudioEngine, name: TexName): AudioBuffer {
  takeN += 1 + Math.floor(Math.random() * 2);
  return E.tex(name, takeN);
}

// ---------------------------------------------------------------------------
// Footsteps and the ruck

export const enum Surface {
  TRAIL = 0,
  GRASS = 1,
  SAND = 2,
  MUD = 3,
  WATER = 4,
  ROCK = 5,
}

const SURFACES: Record<number, { tex: TexName; v: number; thump: number; f: number; name: string; when: string }> = {
  [Surface.TRAIL]: { tex: 'gravel', v: 0.42, thump: 0.5, f: 76, name: 'Trail (packed gravel)', when: 'Each foot strike on the dirt and gravel trail.' },
  [Surface.GRASS]: { tex: 'grass', v: 0.24, thump: 0.55, f: 70, name: 'Grass', when: 'Each foot strike off the trail, on grass.' },
  [Surface.SAND]: { tex: 'sand', v: 0.36, thump: 0.28, f: 64, name: 'Sand', when: 'Each foot strike on the sand stretches (slow, heavy going).' },
  [Surface.MUD]: { tex: 'mud', v: 0.26, thump: 0.18, f: 58, name: 'Mud', when: 'Each foot strike in the mud flats.' },
  [Surface.WATER]: { tex: 'splash', v: 0.32, thump: 0.14, f: 70, name: 'Shallow water', when: 'Each foot strike wading through streams and the lake edge.' },
  [Surface.ROCK]: { tex: 'rock', v: 0.4, thump: 0.6, f: 86, name: 'Rock', when: 'Each foot strike on bare rock on the hill.' },
};

export interface StepOpts {
  surface: number;
  /** 0..1, speed relative to the fastest ruck shuffle (MAX_SPEED) */
  speed: number;
  sprint: boolean;
  /** pack weight in pounds (plus any buddy being carried) */
  pack: number;
  foot: 0 | 1;
  /** 0..1 */
  volume?: number;
}

/** One foot strike: heel thump, the ground under it, and the ruck bouncing on the back. */
export function footstep(E: AudioEngine, t: number, o: StepOpts, out: AudioNode = E.sfx) {
  const s = SURFACES[o.surface] ?? SURFACES[Surface.TRAIL];
  const k = clamp(o.speed, 0, 1);
  const load = clamp(o.pack / 45, 0, 1.6);
  const vol = (0.35 + 0.65 * k) * (o.sprint ? 1.15 : 1) * (o.volume ?? 1);
  const pan = o.foot ? 0.1 : -0.1;
  // heavier packs land harder and lower
  thud(E, out, t, s.thump * vol * (0.55 + 0.45 * load) * 0.42, s.f * (1 - 0.12 * Math.min(1, load)), 0.08 + 0.05 * Math.min(1, load), pan);
  sample(E, out, t, take(E, s.tex), { v: s.v * vol, rate: rnd(0.9, 1.1) * (o.sprint ? 1.05 : 1), pan });
  rattle(E, t + rnd(0.03, 0.05), o.pack, vol, pan, out);
}

/** The ruck on the back: plates shifting in their sleeve, buckles and D-rings, fabric. */
export function rattle(E: AudioEngine, t: number, pack: number, vol: number, pan: number, out: AudioNode = E.sfx) {
  const load = clamp(pack / 45, 0.15, 1.6);
  if (Math.random() < 0.35 + 0.5 * Math.min(1, load)) {
    const f = rnd(190, 250) * (1 - 0.1 * Math.min(1, load));
    tone(E, out, t, { f, f1: f * 0.85, type: 'triangle', a: 0.002, d: 0.05 + 0.03 * load, v: 0.1 * load * vol, pan });
    noise(E, out, t, { f: 340, q: 2, d: 0.05, v: 0.09 * load * vol, pan });
  }
  if (Math.random() < 0.55) {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const f = rnd(2900, 6400);
      tone(E, out, t + i * rnd(0.008, 0.02), { f, f1: f * 0.98, a: 0.001, d: rnd(0.025, 0.06), v: 0.022 * vol * (0.5 + 0.5 * Math.min(1, load)), pan: pan * 2 });
    }
  }
  noise(E, out, t, { f: 2300, q: 0.8, d: 0.06, v: 0.035 * vol, pan });
}

/** One tick of the score counter; k (0..1) is how far the count has got. */
export function tickOnce(E: AudioEngine, t: number, k: number, out: AudioNode = E.sfx) {
  noise(E, out, t, { f: 4200, q: 3, d: 0.008, v: 0.14 });
  tone(E, out, t, { f: 3100 + k * 480, a: 0.001, d: 0.012, v: 0.03 });
}

// ---------------------------------------------------------------------------
// How the game drives the layers (shared with the soundboard's match simulator)

export interface BodyState {
  started: boolean;
  moving: boolean;
  /** 0..1 of the fastest ruck shuffle (MAX_SPEED) */
  speed01: number;
  sprint: boolean;
  /** rise over run along the way you are going */
  grade: number;
  /** pack plus any buddy carried, pounds */
  loadLb: number;
  carried: boolean;
  /** doing burpees */
  frozen: boolean;
}

/** How hard the body is working, 0..1: pace, hills and load. */
export function effortFrom(b: BodyState): number {
  if (!b.started) return 0;
  if (b.frozen) return 0.75;
  if (b.carried) return 0;
  if (!b.moving) return 0.04;
  return clamp(0.22 + 0.4 * b.speed01 + (b.sprint ? 0.25 : 0) + Math.max(0, b.grade) * 1.5 + 0.12 * Math.min(1.5, b.loadLb / 45), 0, 1);
}

/** Breathing lags the body: it climbs fast and recovers slowly. */
export function smoothEffort(prev: number, target: number, dt: number): number {
  return prev + (target - prev) * Math.min(1, dt * (target > prev ? 1.6 : 0.3));
}

/** 0..1 how spent the tank is, from stamina 0..100. */
export const fatigueFrom = (stamina: number) => clamp((70 - stamina) / 70, 0, 1);

/** Heartbeat strength from stamina: only below 20. */
export const heartFrom = (stamina: number) => (stamina < 20 ? (20 - stamina) / 20 : 0);

/** The crowd cheers you on as you pass close. */
export const cheerFrom = (crowdDist: number, moving: boolean) => (moving ? clamp((30 - crowdDist) / 22, 0, 1) : 0);

/** Wind, birds and leaves from how wooded it is. */
export const outdoorsFrom = (trees: number, wind = 0.5): Params => ({ wind: wind * (0.8 + 0.4 * (1 - trees)), birds: 0.25 + 0.6 * trees, trees });

// ---------------------------------------------------------------------------
// Composite helpers

/** A reward phrase on the mallet: the game's "that was good" voice. */
function reward(E: AudioEngine, out: AudioNode, t: number, base: number, notes: number[], gap: number, v: number, d = 0.5) {
  notes.forEach((n, i) => mallet(E, out, t + i * gap, base * st(n), v * (i === notes.length - 1 ? 1 : 0.8), d));
}

function cheerShot(E: AudioEngine, out: AudioNode, t: number, v: number, dur = 2.6, offset = 0) {
  const { gain } = sample(E, out, t, take(E, 'cheer'), { v, offset, dur: dur + 0.05, verb: 0.2 });
  gain.gain.setValueAtTime(v, t + Math.max(0.1, dur - 0.6));
  gain.gain.linearRampToValueAtTime(0.0001, t + dur);
}

function applauseShot(E: AudioEngine, out: AudioNode, t: number, v: number, dur: number) {
  const { gain } = sample(E, out, t, E.tex('applause'), { v: 0.0001, offset: Math.random() * 2, dur: dur + 0.05 });
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(v, t + 0.15);
  gain.gain.setValueAtTime(v, t + dur * 0.5);
  gain.gain.linearRampToValueAtTime(0.0001, t + dur);
}

/** Nylon strap pulled through a buckle, then the clip snapping shut. */
function cinch(E: AudioEngine, out: AudioNode, t: number, v: number) {
  noise(E, out, t, { f: 1400, f1: 3600, q: 1.4, a: 0.03, d: 0.16, v: v * 0.5 });
  noise(E, out, t + 0.02, { type: 'highpass', f: 5000, a: 0.02, d: 0.12, v: v * 0.12 });
  // the buckle: two sharp plastic clicks
  for (const [dt, f] of [
    [0.26, 3300],
    [0.285, 2400],
  ] as const) {
    noise(E, out, t + dt, { type: 'highpass', f: 2000, d: 0.008, v: v * 0.9 });
    tone(E, out, t + dt, { f, f1: f * 0.9, a: 0.001, d: 0.02, v: v * 0.35 });
  }
}

// ---------------------------------------------------------------------------
// The catalogue of one-shots

const stepSound = (surface: Surface): SoundDef => ({
  id: `step-${['trail', 'grass', 'sand', 'mud', 'water', 'rock'][surface]}`,
  name: SURFACES[surface].name,
  group: 'Footsteps',
  when: `${SURFACES[surface].when} Each step also rattles the ruck, louder with a heavier pack.`,
  // rev 2: previews at real rucking cadence (march ~130 steps/min, ruck shuffle ~175)
  rev: 2,
  params: [
    { key: 'pace', label: 'Pace', choices: PACE, def: 0.67 },
    { key: 'pack', label: 'Pack', choices: PACKS, def: 30 },
  ],
  play(E, t, p, out = E.sfx) {
    // two strides, so the board shows the variation between steps
    const gap = p.pace > 0.8 ? 0.34 : 0.46; // ~175 steps/min shuffling, ~130 marching
    for (let i = 0; i < 4; i++) footstep(E, t + i * gap, { surface, speed: p.pace, sprint: p.pace > 0.8, pack: p.pack, foot: (i % 2) as 0 | 1 }, out);
    return gap * 4 + 0.3;
  },
});

export const SOUNDS: SoundDef[] = [
  stepSound(Surface.TRAIL),
  stepSound(Surface.GRASS),
  stepSound(Surface.SAND),
  stepSound(Surface.MUD),
  stepSound(Surface.WATER),
  stepSound(Surface.ROCK),

  // --- body
  {
    id: 'hotspot',
    name: 'Hotspot warning',
    group: 'Body',
    when: 'A hotspot starts on your foot: stop and tape it before it becomes a blister.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      // the sock rubbing, then a sports-watch double alert
      for (let i = 0; i < 3; i++) noise(E, out, t + i * 0.11, { f: 2700, f1: 3300, q: 2.5, a: 0.02, d: 0.06, v: 0.22 });
      for (let i = 0; i < 2; i++) beep(E, out, t + 0.38 + i * 0.13, 2350, 0.06, 0.16);
      return 0.75;
    },
  },
  {
    id: 'blister',
    name: 'Blister',
    group: 'Body',
    when: 'An untaped hotspot turns into a blister (−25% speed until taped).',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      thud(E, out, t, 0.35, 64, 0.16);
      // a sour, sinking sting
      for (const f of [233, 247]) tone(E, out, t + 0.01, { f, f1: f * 0.78, type: 'sawtooth', a: 0.004, d: 0.42, v: 0.07, filter: { type: 'lowpass', f: 1500, f1: 500 } });
      noise(E, out, t, { type: 'highpass', f: 4500, d: 0.18, v: 0.07 });
      return 0.6;
    },
  },
  {
    id: 'tape',
    name: 'Tape up',
    group: 'Body',
    when: 'You finish taping a hotspot or a blister.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      sample(E, out, t, E.tex('tape'), { v: 0.5, rate: rnd(0.95, 1.05) });
      thud(E, out, t + 0.5, 0.12, 120, 0.05);
      reward(E, out, t + 0.52, 784, [0, 5], 0.08, 0.2);
      return 0.9;
    },
  },
  {
    id: 'bonk',
    name: 'Bonk',
    group: 'Body',
    when: 'Stamina hits zero: you drop to your knees and your streak is lost.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      // knees, then the ruck, hit the ground
      thud(E, out, t, 0.45, 68, 0.15);
      thud(E, out, t + 0.16, 0.38, 58, 0.2);
      rattle(E, t + 0.17, 45, 1.2, 0, out);
      breath(E, out, t + 0.3, 0.9, 0.18, false, 0.9);
      // the world goes woozy and your ears ring
      tone(E, out, t + 0.05, { f: 190, f1: 92, type: 'triangle', a: 0.05, d: 1.1, v: 0.1, filter: { type: 'lowpass', f: 700 } });
      tone(E, out, t + 0.1, { f: 5800, a: 0.2, h: 0.4, d: 1.2, v: 0.018 });
      return 1.8;
    },
  },
  {
    id: 'burpee',
    name: 'Burpee',
    group: 'Body',
    when: 'Each burpee while your team pays for a dropped flag.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      thud(E, out, t, 0.32, 70, 0.14);
      rattle(E, t + 0.02, 30, 0.9, 0, out);
      breath(E, out, t + 0.12, 0.45, 0.16, false, 0.4);
      thud(E, out, t + 0.62, 0.18, 90, 0.08);
      return 0.9;
    },
  },
  {
    id: 'lift',
    name: 'Buddy carry',
    group: 'Body',
    when: 'You heave a bonked teammate onto your shoulders (or get picked up).',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      breath(E, out, t, 0.5, 0.22, false, 1);
      noise(E, out, t + 0.05, { f: 1800, q: 0.7, a: 0.08, d: 0.3, v: 0.12 });
      thud(E, out, t + 0.42, 0.4, 82, 0.14);
      rattle(E, t + 0.44, 45, 1.1, 0, out);
      return 0.8;
    },
  },

  // --- pickups
  {
    id: 'water',
    name: 'Water',
    group: 'Pickups',
    when: 'You grab a water bottle (restores stamina). The reward notes climb with your streak.',
    rev: 1,
    params: [{ key: 'streak', label: 'Streak', choices: STREAK, def: 0 }],
    play(E, t, p, out = E.sfx) {
      noise(E, out, t, { f: 2600, f1: 1700, q: 1.6, a: 0.02, d: 0.16, v: 0.16 });
      gulp(E, out, t + 0.18, 0.3);
      gulp(E, out, t + 0.42, 0.26);
      reward(E, out, t, 523 * st(Math.min(p.streak, 6)), [0, 7], 0.07, 0.3);
      return 0.7;
    },
  },
  {
    id: 'electro',
    name: 'Electrolytes',
    group: 'Pickups',
    when: 'You grab an electrolyte tab (half stamina drain for 14 s).',
    rev: 1,
    params: [{ key: 'streak', label: 'Streak', choices: STREAK, def: 0 }],
    play(E, t, p, out = E.sfx) {
      sample(E, out, t + 0.02, E.tex('fizz'), { v: 0.3 });
      tone(E, out, t, { f: 520, f1: 1500, glide: 0.16, a: 0.01, d: 0.18, v: 0.07, filter: { type: 'bandpass', f: 1200, q: 0.8 } });
      reward(E, out, t, 440 * st(Math.min(p.streak, 6)), [0, 4, 7], 0.06, 0.28);
      return 1.6;
    },
  },
  {
    id: 'plate',
    name: 'Golden plate',
    group: 'Pickups',
    when: 'You grab a golden weight plate: GOLD SURGE, double points for 10 s.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      plate(E, out, t, 196, 0.32);
      whoosh(E, out, t + 0.05, 0.6, 0.12, 0, 0, 700, 5200);
      [1046, 1318, 1568, 2093].forEach((f, i) => bell(E, out, t + 0.12 + i * 0.06, f, 0.09, 0.9));
      return 2;
    },
  },

  // --- race
  {
    id: 'countdown',
    name: 'Countdown beep',
    group: 'Race',
    when: 'The start clock counting 3, 2, 1. The straps cinch on 3.',
    rev: 1,
    params: [
      {
        key: 'n',
        label: 'Count',
        choices: [3, 2, 1].map((v) => ({ label: String(v), value: v })),
        def: 3,
      },
    ],
    play(E, t, p, out = E.sfx) {
      beep(E, out, t, 1046, 0.14, 0.2);
      if (p.n === 3) cinch(E, out, t + 0.25, 0.3);
      return p.n === 3 ? 0.7 : 0.25;
    },
  },
  {
    id: 'go',
    name: 'Start: GO',
    group: 'Race',
    when: 'The race starts: the clock hits zero, the air horn blasts and the crowd goes.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      beep(E, out, t, 1568, 0.45, 0.2);
      horn(E, out, t + 0.02, 1.0, 0.3);
      cheerShot(E, out, t + 0.25, 0.22, 2.2);
      cowbellShake(E, out, t + 0.35, 0.06, 7, 600, 0.5);
      return 2.6;
    },
  },
  {
    id: 'checkpoint',
    name: 'Checkpoint',
    group: 'Race',
    when: 'You run through a checkpoint arch: the timing mat chirps and the volunteers cheer. Also when you complete a cadre order.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      beep(E, out, t, 2200, 0.05, 0.12);
      beep(E, out, t + 0.08, 2200, 0.05, 0.12);
      reward(E, out, t + 0.02, 587, [0, 4, 7, 12], 0.06, 0.26, 0.6);
      cheerShot(E, out, t + 0.1, 0.22, 1.8);
      cowbellShake(E, out, t + 0.15, 0.06, 5, 640, -0.4);
      return 2;
    },
  },
  {
    id: 'lap',
    name: 'Lap / finish line',
    group: 'Race',
    when: 'You cross the start/finish arch to complete a lap.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      horn(E, out, t, 0.55, 0.22);
      reward(E, out, t + 0.05, 392, [0, 4, 7, 12, 16], 0.07, 0.26, 0.7);
      bell(E, out, t + 0.4, 1568, 0.08, 1.4);
      cheerShot(E, out, t + 0.1, 0.32, 2.6);
      applauseShot(E, out, t + 0.4, 0.14, 2.4);
      cowbellShake(E, out, t + 0.2, 0.07, 9, 560, 0.45);
      cowbellShake(E, out, t + 0.33, 0.05, 7, 700, -0.5);
      return 3;
    },
  },
  {
    id: 'cadre',
    name: 'Cadre order',
    group: 'Race',
    when: 'The cadre calls an order (gold rush, team huddle, or a challenge).',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      whistle(E, out, t, 0.13, 0.2);
      whistle(E, out, t + 0.22, 0.13, 0.2);
      whistle(E, out, t + 0.44, 0.55, 0.22);
      drum(E, out, t + 0.44, 0.35, 60, 0.6);
      return 1.2;
    },
  },
  {
    id: 'final',
    name: 'Final push',
    group: 'Race',
    when: 'The last stretch of the round: everything scores double.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      [0, 0.34, 0.6, 0.78, 0.9, 1.0].forEach((dt, i) => drum(E, out, t + dt, 0.26 + i * 0.04, i === 5 ? 48 : 58, 0.6));
      whistle(E, out, t + 1.0, 0.7, 0.2);
      cheerShot(E, out, t + 0.9, 0.24, 2);
      whoosh(E, out, t + 0.2, 0.85, 0.1, 0, 0, 300, 3800);
      return 2.6;
    },
  },
  {
    id: 'time',
    name: 'Round over: TIME!',
    group: 'Race',
    when: 'The round clock runs out: a long horn and applause, then the results.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      horn(E, out, t, 1.5, 0.3, 392);
      cheerShot(E, out, t + 0.2, 0.26, 2.4);
      applauseShot(E, out, t + 0.4, 0.16, 3);
      return 3.4;
    },
  },
  {
    id: 'overtake',
    name: 'Overtake',
    group: 'Race',
    when: 'You move up a place on the leaderboard.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      whoosh(E, out, t, 0.42, 0.14, 0.7, -0.7);
      reward(E, out, t + 0.22, 784, [0, 5], 0.07, 0.2, 0.4);
      return 0.7;
    },
  },
  {
    id: 'streak',
    name: 'Streak up',
    group: 'Race',
    when: 'Your unbroken-pace streak climbs a level (×1.15 up to ×1.9).',
    rev: 1,
    params: [{ key: 'level', label: 'Level', choices: [1, 2, 3, 4, 5, 6].map((v) => ({ label: `×${v}`, value: v })), def: 3 }],
    play(E, t, p, out = E.sfx) {
      const lvl = clamp(p.level, 1, 6);
      whoosh(E, out, t, 0.35, 0.06 + lvl * 0.012, 0, 0, 500 + lvl * 120, 3000 + lvl * 400);
      const notes = [0, 4, 7, 12, 16, 19].slice(0, 2 + Math.ceil(lvl / 2));
      reward(E, out, t + 0.12, 392 * st(lvl), notes, 0.05, 0.22, 0.45);
      if (lvl >= 3) bell(E, out, t + 0.12 + notes.length * 0.05, 392 * st(lvl) * 4, 0.05, 0.8);
      return 0.9;
    },
  },

  // --- flag and team
  {
    id: 'flag-fall',
    name: 'Flag falling',
    group: 'Flag & team',
    when: "Your team's flag is falling: 1.6 s to catch it before it touches the ground.",
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      for (let i = 0; i < 4; i++) whistle(E, out, t + i * 0.16, 0.09, 0.26, 3100);
      const { gain } = sample(E, out, t, E.tex('cloth'), { v: 0.4, rate: 1.35, dur: 1.1 });
      gain.gain.setValueAtTime(0.4, t + 0.6);
      gain.gain.linearRampToValueAtTime(0.0001, t + 1.05);
      whoosh(E, out, t + 0.1, 0.9, 0.08, 0.2, -0.2, 2400, 900);
      return 1.2;
    },
  },
  {
    id: 'flag-save',
    name: 'Flag saved',
    group: 'Flag & team',
    when: 'Someone on your team catches the falling flag.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      whoosh(E, out, t, 0.3, 0.12, -0.4, 0.3);
      thud(E, out, t + 0.28, 0.35, 90, 0.1);
      reward(E, out, t + 0.3, 523, [0, 4, 7, 12], 0.06, 0.28, 0.7);
      cheerShot(E, out, t + 0.32, 0.26, 2);
      return 2.3;
    },
  },
  {
    id: 'flag-down',
    name: 'Flag down',
    group: 'Flag & team',
    when: 'Your flag touched the ground: penalty, and everybody does burpees.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      // the pole hits the ground
      thud(E, out, t, 0.45, 95, 0.12);
      tone(E, out, t, { f: 310, f1: 290, type: 'triangle', a: 0.001, d: 0.09, v: 0.16 });
      noise(E, out, t, { f: 1200, q: 0.9, d: 0.05, v: 0.2 });
      sample(E, out, t + 0.12, E.tex('groan'), { v: 0.3 });
      whistle(E, out, t + 0.75, 0.9, 0.22, 2850);
      return 2;
    },
  },
  {
    id: 'flag-pass',
    name: 'Flag handoff',
    group: 'Flag & team',
    when: 'The flag is passed to you (also: a teammate takes it from you).',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      sample(E, out, t, E.tex('cloth'), { v: 0.25, offset: Math.random(), dur: 0.35 });
      noise(E, out, t + 0.12, { f: 1500, q: 1.1, d: 0.03, v: 0.35 });
      thud(E, out, t + 0.12, 0.2, 140, 0.05);
      reward(E, out, t + 0.16, 659, [0, 7], 0.07, 0.2);
      return 0.6;
    },
  },

  // --- interface
  {
    id: 'click',
    name: 'Button',
    group: 'Interface',
    when: 'Any button in the menus and screens.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      tap(E, out, t, 0.2);
      return 0.1;
    },
  },
  {
    id: 'tick',
    name: 'Score count-up',
    group: 'Interface',
    when: 'The ticker while your final score counts up on the results screen.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      for (let i = 0; i < 12; i++) tickOnce(E, t + i * 0.09, i / 12, out);
      return 1.2;
    },
  },
  {
    id: 'win',
    name: 'Results: podium',
    group: 'Interface',
    when: 'The results land and you (or your team) won.',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      horn(E, out, t, 0.45, 0.16);
      reward(E, out, t + 0.1, 523, [0, 4, 7, 12, 16, 19, 24], 0.08, 0.26, 0.9);
      bell(E, out, t + 0.66, 2093, 0.07, 1.6);
      cheerShot(E, out, t + 0.2, 0.3, 2.6);
      applauseShot(E, out, t + 0.5, 0.16, 3);
      cowbellShake(E, out, t + 0.3, 0.06, 10, 600, 0.4);
      return 3.6;
    },
  },
  {
    id: 'lose',
    name: 'Results: finished',
    group: 'Interface',
    when: 'The results land and you did not win: a warm "good effort".',
    rev: 1,
    play(E, t, _p, out = E.sfx) {
      reward(E, out, t + 0.05, 392, [0, 4, 7], 0.12, 0.22, 1);
      mallet(E, out, t + 0.45, 392 * st(12), 0.16, 1.2);
      applauseShot(E, out, t, 0.12, 2.4);
      return 2.6;
    },
  },
];

export const SOUND: Record<string, SoundDef> = Object.fromEntries(SOUNDS.map((s) => [s.id, s]));

// ---------------------------------------------------------------------------
// Continuous layers

const lastTarget = new WeakMap<AudioParam, number>();

/** Ramps an AudioParam smoothly toward v (only when the target really changes, so per-frame calls stay cheap). */
function glide(E: AudioEngine, p: AudioParam, v: number, tc = 0.3) {
  const was = lastTarget.get(p);
  if (was !== undefined && Math.abs(was - v) < 0.002) return;
  lastTarget.set(p, v);
  p.cancelScheduledValues(E.now);
  p.setTargetAtTime(v, E.now, tc);
}

function loopSource(E: AudioEngine, buf: AudioBuffer, out: AudioNode, pan = 0): { src: AudioBufferSourceNode; gain: GainNode } {
  const r = sample(E, out, E.now, buf, { v: 0, loop: true, offset: Math.random() * buf.duration, pan });
  return r;
}

function stopAll(E: AudioEngine, gains: GainNode[], srcs: AudioScheduledSourceNode[]) {
  for (const g of gains) glide(E, g.gain, 0, 0.12);
  for (const s of srcs) {
    try {
      s.stop(E.now + 0.6);
    } catch {
      /* already stopped */
    }
  }
}

/** Wind in the open with gusts, leaves stirring in the gusts, and birds calling. */
function outdoors(E: AudioEngine, p0: Params): Layer {
  const ctx = E.ctx;
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(E.amb);
  glide(E, out.gain, 1, 0.5);
  const srcs: AudioScheduledSourceNode[] = [];
  const lps: BiquadFilterNode[] = [];
  const windG = ctx.createGain();
  windG.gain.value = 0;
  windG.connect(out);
  for (const side of [-0.7, 0.7]) {
    const src = ctx.createBufferSource();
    src.buffer = E.pink;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 0.6;
    const pn = ctx.createStereoPanner();
    pn.pan.value = side;
    src.connect(lp).connect(pn).connect(windG);
    src.start(E.now, Math.random() * 3.5);
    srcs.push(src);
    lps.push(lp);
  }
  // a hollow whistle that comes up in the strongest gusts
  const hollow = ctx.createBufferSource();
  hollow.buffer = E.pink;
  hollow.loop = true;
  const hbp = ctx.createBiquadFilter();
  hbp.type = 'bandpass';
  hbp.frequency.value = 900;
  hbp.Q.value = 5;
  const hg = ctx.createGain();
  hg.gain.value = 0;
  hollow.connect(hbp).connect(hg).connect(out);
  hollow.start(E.now, Math.random() * 3);
  srcs.push(hollow);
  // leaves
  const leaves = ctx.createBufferSource();
  leaves.buffer = E.white;
  leaves.loop = true;
  const lhp = ctx.createBiquadFilter();
  lhp.type = 'bandpass';
  lhp.frequency.value = 5200;
  lhp.Q.value = 0.5;
  const lg = ctx.createGain();
  lg.gain.value = 0;
  leaves.connect(lhp).connect(lg).connect(out);
  leaves.start(E.now, Math.random());
  srcs.push(leaves);

  let p = { wind: 0.5, birds: 0.5, trees: 0.6, ...p0 };
  let gustAt = 0;
  let birdAt = E.now + rnd(0.5, 2);
  return {
    set(np) {
      p = { ...p, ...np };
    },
    update() {
      const now = E.now;
      if (now >= gustAt) {
        const dur = rnd(2.2, 6);
        const g = clamp(rnd(0.25, 1) * p.wind, 0, 1);
        gustAt = now + dur;
        const tc = dur * 0.35;
        for (const lp of lps) {
          lp.frequency.cancelScheduledValues(now);
          lp.frequency.setTargetAtTime(260 + 900 * g, now, tc);
        }
        windG.gain.cancelScheduledValues(now);
        windG.gain.setTargetAtTime((0.05 + 0.2 * g) * p.wind, now, tc);
        hg.gain.cancelScheduledValues(now);
        hg.gain.setTargetAtTime(g > 0.75 ? 0.03 * p.wind : 0, now, tc);
        hbp.frequency.setTargetAtTime(rnd(700, 1200), now, tc);
        lg.gain.cancelScheduledValues(now);
        lg.gain.setTargetAtTime(0.012 * g * p.trees * (0.3 + p.wind), now, tc * 0.7);
      }
      if (now >= birdAt) {
        if (p.birds > 0.02) bird(E, out, now + 0.05, p.birds);
        birdAt = now + rnd(1.4, 6.5) / Math.max(0.15, p.birds);
      }
    },
    stop() {
      stopAll(E, [out], srcs);
    },
  };
}

/** One bird call, from one of four made-up species, somewhere in the trees. */
function bird(E: AudioEngine, out: AudioNode, t: number, density: number) {
  const pan = rnd(-0.9, 0.9);
  const v = rnd(0.012, 0.035) * (0.6 + 0.4 * density);
  const kind = Math.floor(Math.random() * 4);
  const lpF = rnd(5000, 9000);
  const note = (at: number, f0: number, f1: number, d: number, vv = v) =>
    tone(E, out, at, { f: f0, f1, glide: d, a: 0.006, d, v: vv, pan, verb: 0.35, filter: { type: 'lowpass', f: lpF } });
  if (kind === 0) {
    // tseet tseet tseet
    const n = 2 + Math.floor(Math.random() * 3);
    const f = rnd(5600, 7000);
    for (let i = 0; i < n; i++) note(t + i * rnd(0.13, 0.17), f, f * 0.66, 0.07);
  } else if (kind === 1) {
    // a quick trill
    const n = 8 + Math.floor(Math.random() * 7);
    const f = rnd(3600, 4400);
    for (let i = 0; i < n; i++) note(t + i * 0.06, f, f * 1.18, 0.03, v * (0.6 + 0.4 * Math.sin((Math.PI * i) / n)));
  } else if (kind === 2) {
    // a warble
    const ctx = E.ctx;
    const o = ctx.createOscillator();
    const f = rnd(2600, 3300);
    o.frequency.value = f;
    const l = ctx.createOscillator();
    l.frequency.value = rnd(18, 26);
    const lg = ctx.createGain();
    lg.gain.value = f * 0.09;
    l.connect(lg).connect(o.frequency);
    const g = env(E, t, v, 0.08, 0.25, 0.3);
    o.connect(g);
    route(E, g, out, pan, 0.35);
    for (const x of [o, l]) {
      x.start(t);
      x.stop(t + 0.75);
    }
  } else {
    // a two-note whistle
    const f = rnd(1900, 2300);
    note(t, f, f * 1.02, 0.3, v * 1.2);
    note(t + 0.36, f * 0.84, f * 0.8, 0.34, v);
  }
}

/** A stream over stones and small waves on the lake shore, by how close they are. */
function waterLayer(E: AudioEngine, p0: Params): Layer {
  const brook = loopSource(E, E.tex('brook'), E.amb);
  const lake = loopSource(E, E.tex('lake'), E.amb);
  let p = { stream: 0, lake: 0, ...p0 };
  const apply = () => {
    glide(E, brook.gain.gain, 0.16 * p.stream * p.stream, 0.4);
    glide(E, lake.gain.gain, 0.2 * p.lake * p.lake, 0.4);
  };
  apply();
  return {
    set(np) {
      p = { ...p, ...np };
      apply();
    },
    update() {},
    stop() {
      stopAll(E, [brook.gain, lake.gain], [brook.src, lake.src]);
    },
  };
}

/** Volunteers and spectators: chatter, clapping, cowbells, the odd shout of encouragement. */
function crowdLayer(E: AudioEngine, p0: Params): Layer {
  const murmur = loopSource(E, E.tex('murmur'), E.amb);
  const clap = loopSource(E, E.tex('applause'), E.amb);
  let p = { near: 0, excite: 0, ...p0 };
  let nextAt = E.now + 1;
  const apply = () => {
    glide(E, murmur.gain.gain, 0.12 * p.near * (1 - 0.5 * p.excite), 0.5);
    glide(E, clap.gain.gain, 0.16 * p.near * p.excite, 0.3);
  };
  apply();
  return {
    set(np) {
      p = { ...p, ...np };
      apply();
    },
    update() {
      const now = E.now;
      if (now < nextAt) return;
      nextAt = now + rnd(1.6, 4.5);
      if (p.near < 0.15 || p.excite < 0.25) return;
      const v = p.near * p.excite;
      if (Math.random() < 0.5) cowbellShake(E, E.amb, now, 0.035 * v, 3 + Math.floor(Math.random() * 5), rnd(520, 720), rnd(-0.6, 0.6));
      else cheerShot(E, E.amb, now, 0.1 * v, 1.2, rnd(0.2, 0.8));
    },
    stop() {
      stopAll(E, [murmur.gain, clap.gain], [murmur.src, clap.src]);
    },
  };
}

/** The team flag snapping on its pole while you carry it. */
function flagLayer(E: AudioEngine, p0: Params): Layer {
  const cloth = loopSource(E, E.tex('cloth'), E.sfx, 0.2);
  let p = { speed: 0, ...p0 };
  const apply = () => {
    glide(E, cloth.gain.gain, 0.05 + 0.2 * p.speed, 0.25);
    glide(E, cloth.src.playbackRate, 0.75 + 0.55 * p.speed, 0.4);
  };
  apply();
  return {
    set(np) {
      p = { ...p, ...np };
      apply();
    },
    update() {},
    stop() {
      stopAll(E, [cloth.gain], [cloth.src]);
    },
  };
}

/** Breathing that follows the effort: calm at rest, hard in a shuffle burst, ragged when spent. */
function breathingLayer(E: AudioEngine, p0: Params): Layer {
  let p = { effort: 0.4, fatigue: 0, ...p0 };
  let nextAt = E.now + 0.1;
  let inhale = true;
  const out = E.ctx.createGain();
  out.gain.value = 1;
  out.connect(E.sfx);
  return {
    set(np) {
      p = { ...p, ...np };
    },
    update() {
      const now = E.now;
      if (nextAt < now) nextAt = now + 0.05;
      while (nextAt < now + 0.3) {
        const e = clamp(p.effort, 0, 1);
        const f = clamp(p.fatigue, 0, 1);
        const period = lerp(3.4, 1.0, e) * lerp(1, 0.72, f);
        const vol = (0.03 + 0.28 * Math.pow(e, 1.3)) * (1 + 0.9 * f);
        const strain = clamp(f * 1.2 - 0.35 + e * 0.25, 0, 1);
        const dur = period * (inhale ? 0.4 : 0.52) * rnd(0.92, 1.08);
        breath(E, out, nextAt, dur, vol * (inhale ? 0.7 : 1), inhale, strain);
        nextAt += dur + period * 0.04;
        inhale = !inhale;
      }
    },
    stop() {
      glide(E, out.gain, 0, 0.1);
    },
  };
}

/** Your pulse in your ears when the tank runs low. */
function heartbeatLayer(E: AudioEngine, p0: Params): Layer {
  let p = { strength: 0.6, ...p0 };
  let nextAt = E.now + 0.1;
  const out = E.ctx.createGain();
  out.connect(E.sfx);
  return {
    set(np) {
      p = { ...p, ...np };
    },
    update() {
      const now = E.now;
      if (p.strength <= 0.01) {
        nextAt = now + 0.15;
        return;
      }
      if (nextAt < now) nextAt = now + 0.02;
      while (nextAt < now + 0.2) {
        heart(E, out, nextAt, 0.08 + 0.15 * p.strength);
        nextAt += 0.95 - 0.4 * p.strength;
      }
    },
    stop() {
      glide(E, out.gain, 0, 0.1);
    },
  };
}

const slider = (key: string, label: string, def: number): ParamDef => ({ key, label, min: 0, max: 1, def });

export const LAYERS: LayerDef[] = [
  {
    id: 'breathing',
    name: 'Breathing',
    group: 'Body',
    when: 'All match long: follows your effort (pace, hills, pack, carrying) and gets ragged as stamina drops.',
    rev: 1,
    params: [slider('effort', 'Effort', 0.5), slider('fatigue', 'Fatigue', 0)],
    start: breathingLayer,
  },
  {
    id: 'heartbeat',
    name: 'Heartbeat',
    group: 'Body',
    when: 'Below 20% stamina, louder and faster as you get closer to bonking.',
    rev: 1,
    params: [slider('strength', 'Strength', 0.6)],
    start: heartbeatLayer,
  },
  {
    id: 'flag-cloth',
    name: 'Flag in the wind',
    group: 'Flag & team',
    when: 'While you carry the team flag; snaps harder the faster you go.',
    rev: 1,
    params: [slider('speed', 'Speed', 0.6)],
    needs: ['cloth'],
    start: flagLayer,
  },
  {
    id: 'outdoors',
    name: 'Wind, leaves and birds',
    group: 'Ambience',
    when: 'Always, on the title screen and in matches.',
    rev: 1,
    params: [slider('wind', 'Wind', 0.5), slider('birds', 'Birds', 0.5), slider('trees', 'Trees nearby', 0.6)],
    start: outdoors,
  },
  {
    id: 'waterside',
    name: 'Stream and lake',
    group: 'Ambience',
    when: 'Fades in near the two streams and the lake shore.',
    rev: 1,
    params: [slider('stream', 'Stream', 0.8), slider('lake', 'Lake', 0)],
    needs: ['brook', 'lake'],
    start: waterLayer,
  },
  {
    id: 'crowd',
    name: 'Aid station crowd',
    group: 'Ambience',
    when: 'Near the start/finish arch and the aid stations; they cheer as you run past.',
    rev: 1,
    params: [slider('near', 'Closeness', 0.8), slider('excite', 'Cheering', 0.5)],
    needs: ['murmur', 'applause', 'cheer'],
    start: crowdLayer,
  },
  {
    id: 'music',
    name: 'Race music',
    group: 'Music',
    when: 'During a match; builds from the start line to the final push.',
    rev: 1,
    params: [slider('intensity', 'Intensity', 0.4)],
    start: startMusic,
  },
];

export const LAYER: Record<string, LayerDef> = Object.fromEntries(LAYERS.map((l) => [l.id, l]));
