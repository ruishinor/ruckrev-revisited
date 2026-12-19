// The shared WebAudio engine behind the game and the soundboard: buses, a small
// open-air reverb, noise sources and generated sample textures. Everything is
// synthesized in the browser; nothing is downloaded.

export type TexName =
  | 'gravel'
  | 'sand'
  | 'grass'
  | 'mud'
  | 'splash'
  | 'rock'
  | 'fizz'
  | 'tape'
  | 'cloth'
  | 'brook'
  | 'lake'
  | 'applause'
  | 'cheer'
  | 'murmur'
  | 'groan';

/** Textures with several takes, so repeated sounds do not machine-gun. */
export const TEX_VARIANTS: Partial<Record<TexName, number>> = { gravel: 4, sand: 3, grass: 3, mud: 3, splash: 3, rock: 3, cheer: 2 };

export class AudioEngine {
  readonly ctx: BaseAudioContext;
  /** Everything ends here: master volume, then glue compression and a limiter. */
  readonly master: GainNode;
  /** One-shot effects. */
  readonly sfx: GainNode;
  /** Ambience beds (wind, birds, water, crowd murmur). */
  readonly amb: GainNode;
  readonly music: GainNode;
  /** Send into the open-air reverb. */
  readonly verb: GainNode;
  readonly white: AudioBuffer;
  readonly pink: AudioBuffer;
  readonly brown: AudioBuffer;
  private cache = new Map<string, AudioBuffer>();
  private pending = new Map<string, Generator<void, F32[], void>>();
  private warming = false;

  constructor(ctx: BaseAudioContext, dest: AudioNode = ctx.destination) {
    this.ctx = ctx;
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -20;
    glue.knee.value = 12;
    glue.ratio.value = 3;
    glue.attack.value = 0.006;
    glue.release.value = 0.22;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -3;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.001;
    limit.release.value = 0.09;
    this.master = ctx.createGain();
    this.master.connect(glue).connect(limit).connect(dest);
    this.sfx = this.bus(1);
    this.amb = this.bus(1);
    this.music = this.bus(0.22);
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(1.3);
    this.verb = ctx.createGain();
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.verb.connect(conv).connect(wet).connect(this.master);
    this.white = this.noiseBuffer(2, 'white');
    this.pink = this.noiseBuffer(4, 'pink');
    this.brown = this.noiseBuffer(4, 'brown');
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  private bus(v: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(this.master);
    return g;
  }

  /** A generated texture (deterministic for a given name and take). Built on the spot if warm() has not got to it yet. */
  tex(name: TexName, take = 0): AudioBuffer {
    const n = TEX_VARIANTS[name] ?? 1;
    const v = ((take % n) + n) % n;
    const key = `${name}:${v}`;
    const b = this.cache.get(key);
    if (b) return b;
    const gen = this.pending.get(key) ?? this.maker(name, key);
    let r = gen.next();
    while (!r.done) r = gen.next();
    return this.store(key, name, r.value);
  }

  /** Whether a texture is ready without any work. */
  has(name: TexName, take = 0): boolean {
    return this.cache.has(`${name}:${take % (TEX_VARIANTS[name] ?? 1)}`);
  }

  private maker(name: TexName, key: string): Generator<void, F32[], void> {
    const gen = TEX_MAKERS[name](TEX_RATE[name] ?? this.ctx.sampleRate, rng(hashStr(key)));
    this.pending.set(key, gen);
    return gen;
  }

  private store(key: string, name: TexName, ch: F32[]): AudioBuffer {
    this.pending.delete(key);
    const b = this.ctx.createBuffer(ch.length, ch[0].length, TEX_RATE[name] ?? this.ctx.sampleRate);
    ch.forEach((d, i) => b.copyToChannel(d, i));
    this.cache.set(key, b);
    return b;
  }

  /**
   * Builds every texture a few milliseconds at a time, footsteps first, so nothing
   * ever stalls a frame. onProgress gets 0..1.
   */
  warm(onProgress?: (k: number) => void, onDone?: () => void) {
    if (this.warming) return;
    this.warming = true;
    const jobs: [TexName, number][] = [];
    for (const name of TEX_ORDER) for (let v = 0; v < (TEX_VARIANTS[name] ?? 1); v++) jobs.push([name, v]);
    const total = jobs.length;
    const slice = () => {
      const t0 = performance.now();
      while (jobs.length && performance.now() - t0 < 5) {
        const [name, v] = jobs[0];
        const key = `${name}:${v}`;
        if (this.cache.has(key)) {
          jobs.shift();
          continue;
        }
        const gen = this.pending.get(key) ?? this.maker(name, key);
        const r = gen.next();
        if (r.done) {
          this.store(key, name, r.value);
          jobs.shift();
          onProgress?.(1 - jobs.length / total);
        }
      }
      if (jobs.length) setTimeout(slice, 4);
      else onDone?.();
    };
    setTimeout(slice, 20);
  }

  private noiseBuffer(sec: number, kind: 'white' | 'pink' | 'brown'): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const n = Math.floor(sr * sec);
    const r = rng(kind === 'white' ? 11 : kind === 'pink' ? 23 : 37);
    const d = new Float32Array(n);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const w = r() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'pink') {
        // Paul Kellet's refined pink filter
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }
    const l = loopable(d, Math.floor(sr * 0.05));
    const b = this.ctx.createBuffer(1, l.length, sr);
    b.copyToChannel(l, 0);
    return b;
  }

  /** Open-air reverb: a few early reflections off trees and ground, then a short dark tail. */
  private impulse(sec: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const n = Math.floor(sr * sec);
    const b = this.ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const r = rng(101 + c);
      const d = new Float32Array(n);
      const pre = Math.floor(sr * 0.012);
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / sr;
        d[i] = (r() * 2 - 1) * Math.exp(-t / 0.2) * 0.5;
      }
      for (let k = 0; k < 7; k++) {
        const at = Math.floor(sr * (0.011 + r() * 0.07));
        d[at] += (r() < 0.5 ? -1 : 1) * (0.25 + r() * 0.4);
      }
      biquad(d, sr, 'lp', 4200, 0.6);
      biquad(d, sr, 'hp', 160, 0.7);
      b.copyToChannel(d, c);
    }
    return b;
  }
}

// ---------------------------------------------------------------------------
// Small DSP kit for generating textures

type F32 = Float32Array<ArrayBuffer>;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

type BqType = 'lp' | 'hp' | 'bp' | 'peak';

/** An RBJ biquad that can be retuned while it runs. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(
    private sr: number,
    type: BqType = 'lp',
    f = 1000,
    q = 0.707,
    gainDb = 0,
  ) {
    this.set(type, f, q, gainDb);
  }
  set(type: BqType, f: number, q: number, gainDb = 0) {
    const w = (2 * Math.PI * Math.min(Math.max(f, 10), this.sr * 0.45)) / this.sr;
    const cw = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
    if (type === 'lp') {
      b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al;
    } else if (type === 'hp') {
      b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al;
    } else if (type === 'bp') {
      b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al;
    } else {
      const A = Math.pow(10, gainDb / 40);
      b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export function biquad(d: Float32Array, sr: number, type: BqType, f: number, q: number, gainDb = 0, from = 0, to = d.length) {
  const b = new Biquad(sr, type, f, q, gainDb);
  for (let i = from; i < to; i++) d[i] = b.run(d[i]);
}

function normalize(d: F32, peak = 0.9): F32 {
  let m = 0;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m;
  return d;
}

/** Folds the last n samples into the first n and drops them, so the buffer loops without a click. */
function loopable(d: F32, n: number): F32 {
  const L = d.length - n;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    d[i] = d[i] * k + d[L + i] * (1 - k);
  }
  return d.slice(0, L);
}

/** Adds a short decaying noise burst (a grain of grit, a crackle, a clap). */
function grain(d: Float32Array, sr: number, r: () => number, t: number, amp: number, tau: number, wrap = false) {
  const i0 = Math.floor(t * sr);
  const k = tau * sr;
  const len = Math.ceil(k * 6);
  for (let j = 0; j < len; j++) {
    let i = i0 + j;
    if (i >= d.length) {
      if (!wrap) break;
      i -= d.length;
    }
    d[i] += amp * (r() * 2 - 1) * Math.exp(-j / k);
  }
}

/** Adds a little sine chirp: a droplet, a bubble, a pop. */
function chirp(d: Float32Array, sr: number, t: number, f0: number, f1: number, dur: number, amp: number, wrap = false) {
  const i0 = Math.floor(t * sr);
  const len = Math.floor(dur * sr);
  let ph = 0;
  for (let j = 0; j < len; j++) {
    let i = i0 + j;
    if (i >= d.length) {
      if (!wrap) break;
      i -= d.length;
    }
    const k = j / len;
    const f = f0 * Math.pow(f1 / f0, k);
    ph += (2 * Math.PI * f) / sr;
    const env = Math.min(1, j / (sr * 0.0015)) * Math.exp(-k * 4.5);
    d[i] += amp * Math.sin(ph) * env;
  }
}

function noiseArr(n: number, r: () => number): F32 {
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
  return d;
}

// ---------------------------------------------------------------------------
// Texture recipes. Each is a generator that yields now and then (so warm() can spread
// the work over many frames) and returns one array per channel.

const TEX_RATE: Partial<Record<TexName, number>> = { cheer: 24000, murmur: 16000, groan: 24000, lake: 24000 };

/** The order warm() builds them in: what a match needs first, ambience last. */
export const TEX_ORDER: TexName[] = ['gravel', 'grass', 'sand', 'rock', 'mud', 'splash', 'fizz', 'tape', 'cloth', 'cheer', 'applause', 'groan', 'brook', 'lake', 'murmur'];

/** Glottal voice through two formants: the cell every crowd sound is built from. */
const VOWELS: Record<string, [number, number]> = {
  a: [730, 1090],
  e: [530, 1840],
  o: [570, 840],
  u: [300, 870],
  i: [290, 2250],
  ae: [660, 1720],
  er: [490, 1350],
};

interface VoiceSpec {
  t: number;
  dur: number;
  f0: number;
  /** pitch multiplier over the voice's life, 0..1 */
  pitch: (k: number) => number;
  /** vowel at each point of the voice's life */
  vowels: string[];
  amp: number;
  /** speech-like syllable gating (0 = sustained shout) */
  syl?: number;
  female?: boolean;
}

function* addVoice(d: F32, sr: number, r: () => number, v: VoiceSpec, wrap: boolean): Generator<void, void, void> {
  const len = Math.floor(v.dur * sr);
  const i0 = Math.floor(v.t * sr);
  const f1 = new Biquad(sr, 'bp', 500, 5);
  const f2 = new Biquad(sr, 'bp', 1500, 8);
  const lp = new Biquad(sr, 'lp', 3200, 0.7);
  const fs = v.female ? 1.16 : 1;
  let ph = 0;
  let jit = 0;
  let sylPh = r();
  const sylRate = v.syl ? v.syl * (0.8 + r() * 0.4) : 0;
  for (let j = 0; j < len; j++) {
    const k = j / len;
    if ((j & 63) === 0) {
      if ((j & 8191) === 0 && j) yield;
      const vf = k * (v.vowels.length - 1);
      const a = VOWELS[v.vowels[Math.floor(vf)]];
      const b = VOWELS[v.vowels[Math.min(v.vowels.length - 1, Math.floor(vf) + 1)]];
      const m = vf - Math.floor(vf);
      f1.set('bp', (a[0] + (b[0] - a[0]) * m) * fs, 4);
      f2.set('bp', (a[1] + (b[1] - a[1]) * m) * fs, 7);
      jit = jit * 0.9 + (r() - 0.5) * 0.02;
    }
    const f = v.f0 * v.pitch(k) * (1 + jit + 0.012 * Math.sin(j * 0.0009 * 6.3));
    ph += f / sr;
    if (ph >= 1) ph -= 1;
    // a glottal pulse: a sawtooth softened at the edge, with breath noise mixed in
    const src = lp.run((1 - 2 * ph) * 0.8 + (r() * 2 - 1) * 0.25);
    let env = Math.min(1, k / 0.08) * Math.min(1, (1 - k) / 0.25);
    if (sylRate) {
      sylPh += sylRate / sr;
      const s = Math.sin(Math.PI * (sylPh % 1));
      env *= s * s * (Math.sin(sylPh * 0.37) > -0.6 ? 1 : 0.15);
    }
    const y = (f1.run(src) * 1.0 + f2.run(src) * 0.55) * env * v.amp;
    let i = i0 + j;
    if (i >= d.length) {
      if (!wrap) break;
      i -= d.length;
    }
    d[i] += y;
  }
}

/** Stereo from mono: the right channel is the left read half a loop later. */
function stereoLoop(d: F32): F32[] {
  const n = d.length;
  const r = new Float32Array(n);
  const h = n >> 1;
  for (let i = 0; i < n; i++) r[i] = d[(i + h) % n];
  return [d, r];
}

type Maker = (sr: number, r: () => number) => Generator<void, F32[], void>;

const TEX_MAKERS: Record<TexName, Maker> = {
  /** Packed trail with loose gravel: a crunchy heel cluster, then the toe rolling off. */
  *gravel(sr, r) {
    const d = new Float32Array(Math.floor(sr * 0.24));
    for (let i = 0; i < 60; i++) grain(d, sr, r, 0.003 + 0.085 * Math.pow(r(), 1.8), 0.2 + 0.8 * r() * r(), 0.0002 + 0.0009 * r());
    for (let i = 0; i < 22; i++) grain(d, sr, r, 0.1 + 0.08 * Math.pow(r(), 1.3), 0.12 + 0.35 * r() * r(), 0.0002 + 0.0007 * r());
    biquad(d, sr, 'hp', 650, 0.7);
    biquad(d, sr, 'peak', 2800, 0.9, 4);
    biquad(d, sr, 'lp', 9000, 0.7);
    return [normalize(d)];
  },
  /** Dry sand: a soft, dense, low hiss of fine grains that slides as the foot sinks. */
  *sand(sr, r) {
    const n = Math.floor(sr * 0.34);
    const d = new Float32Array(n);
    for (let i = 0; i < 520; i++) {
      const t = 0.01 + 0.28 * Math.pow(r(), 1.5);
      grain(d, sr, r, t, (0.08 + 0.3 * r()) * Math.exp(-t / 0.13), 0.00008 + 0.0003 * r());
    }
    const bed = noiseArr(n, r);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] += bed[i] * 0.22 * Math.min(1, t / 0.03) * Math.exp(-t / 0.09);
    }
    biquad(d, sr, 'bp', 1700, 0.6);
    biquad(d, sr, 'lp', 5200, 0.7);
    return [normalize(d)];
  },
  /** Grass: a swish of blades against the shoe and a few dry stems snapping. */
  *grass(sr, r) {
    const n = Math.floor(sr * 0.32);
    const d = noiseArr(n, r);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] *= Math.min(1, t / 0.03) * Math.exp(-Math.max(0, t - 0.03) / 0.085) * 0.45;
    }
    for (let i = 0; i < 16; i++) grain(d, sr, r, 0.01 + 0.12 * r(), 0.2 + 0.5 * r(), 0.0001 + 0.0003 * r());
    biquad(d, sr, 'hp', 1500, 0.7);
    biquad(d, sr, 'peak', 4300, 1, 3);
    biquad(d, sr, 'lp', 8500, 0.7);
    return [normalize(d)];
  },
  /** Mud: a wet slap, a squelch as the shoe sinks, and the suck when it pulls free. */
  *mud(sr, r) {
    const n = Math.floor(sr * 0.42);
    const d = new Float32Array(n);
    const slap = noiseArr(n, r);
    for (let i = 0; i < n; i++) slap[i] *= Math.exp(-(i / sr) / 0.035);
    biquad(slap, sr, 'lp', 900, 0.9);
    const wet = noiseArr(n, r);
    for (let i = 0; i < n; i++) wet[i] *= Math.exp(-(i / sr) / 0.05) * 0.35;
    biquad(wet, sr, 'bp', 1800, 1.2);
    const suck0 = 0.13 + r() * 0.06;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = slap[i] + wet[i];
      const k = (t - suck0) / 0.08;
      if (k > 0 && k < 1) {
        const f = 170 * Math.pow(3.1, k);
        d[i] += Math.sin(2 * Math.PI * f * (t - suck0) * 0.6) * Math.sin(Math.PI * k) * (0.16 + 0.12 * (r() - 0.5));
      }
    }
    for (let i = 0; i < 4; i++) {
      const f0 = 240 + r() * 420;
      chirp(d, sr, 0.05 + r() * 0.3, f0, f0 * 1.6, 0.012 + r() * 0.014, 0.12 + r() * 0.14);
    }
    biquad(d, sr, 'lp', 3200, 0.7);
    biquad(d, sr, 'hp', 70, 0.7);
    return [normalize(d)];
  },
  /** Ankle-deep water: the slap, a spray and droplets falling back. */
  *splash(sr, r) {
    const n = Math.floor(sr * 0.5);
    const d = new Float32Array(n);
    const hit = noiseArr(n, r);
    const spray = noiseArr(n, r);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      hit[i] *= Math.exp(-t / 0.03);
      spray[i] *= Math.min(1, t / 0.012) * Math.exp(-t / 0.11) * 0.55;
    }
    biquad(hit, sr, 'bp', 1150, 0.7);
    biquad(spray, sr, 'hp', 2600, 0.7);
    for (let i = 0; i < n; i++) d[i] = hit[i] * 1.6 + spray[i];
    const drops = 8 + Math.floor(r() * 7);
    for (let i = 0; i < drops; i++) {
      const f0 = 600 + r() * 2200;
      chirp(d, sr, 0.03 + Math.pow(r(), 0.8) * 0.38, f0, f0 * (1.2 + r() * 0.8), 0.006 + r() * 0.02, 0.12 + r() * 0.3);
    }
    biquad(d, sr, 'hp', 140, 0.7);
    return [normalize(d)];
  },
  /** Rock: a hard heel click and a gritty scuff. */
  *rock(sr, r) {
    const n = Math.floor(sr * 0.16);
    const d = new Float32Array(n);
    grain(d, sr, r, 0.002, 1, 0.00025);
    const sc = noiseArr(n, r);
    for (let i = 0; i < n; i++) {
      const t = i / sr - 0.006;
      sc[i] *= t > 0 ? Math.exp(-t / 0.026) * 0.55 : 0;
    }
    biquad(sc, sr, 'bp', 2100, 0.8);
    for (let i = 0; i < n; i++) d[i] += sc[i];
    for (let i = 0; i < 10; i++) grain(d, sr, r, 0.01 + 0.06 * r(), 0.15 + 0.3 * r(), 0.0002);
    biquad(d, sr, 'hp', 280, 0.7);
    return [normalize(d)];
  },
  /** Electrolyte tab dropping into water: fizz crackle that settles. */
  *fizz(sr, r) {
    const n = Math.floor(sr * 1.6);
    const d = new Float32Array(n);
    for (let i = 0; i < 950; i++) {
      const t = Math.min(1.55, -0.42 * Math.log(1 - r() * 0.97));
      grain(d, sr, r, t, (0.1 + 0.7 * r() * r()) * Math.exp(-t / 0.65), 0.00003 + 0.00012 * r());
    }
    yield;
    const hiss = noiseArr(n, r);
    for (let i = 0; i < n; i++) d[i] += hiss[i] * 0.06 * Math.exp(-(i / sr) / 0.5);
    biquad(d, sr, 'hp', 2600, 0.7);
    return [normalize(d)];
  },
  /** Duct tape: stick-slip crackle speeding up as the roll pulls, then the tear. */
  *tape(sr, r) {
    const n = Math.floor(sr * 0.62);
    const d = new Float32Array(n);
    let t = 0.01;
    const end = 0.36 + r() * 0.05;
    while (t < end) {
      const k = t / end;
      grain(d, sr, r, t, (0.35 + 0.65 * r()) * (0.5 + 0.5 * k), 0.00006 + 0.0001 * r());
      t += (1 / (160 + 650 * k * k)) * (0.6 + r() * 0.8);
    }
    yield;
    const bed = noiseArr(n, r);
    for (let i = 0; i < n; i++) {
      const tt = i / sr;
      bed[i] *= tt < end ? 0.12 * (tt / end) : tt < end + 0.012 ? 0.5 : 0;
    }
    biquad(bed, sr, 'bp', 1900, 0.6);
    for (let i = 0; i < n; i++) d[i] += bed[i];
    // the tape smoothed down with a palm
    const rub = noiseArr(n, r);
    for (let i = 0; i < n; i++) {
      const tt = i / sr - (end + 0.09);
      rub[i] *= tt > 0 && tt < 0.13 ? Math.sin((Math.PI * tt) / 0.13) * 0.16 : 0;
    }
    biquad(rub, sr, 'bp', 900, 0.8);
    for (let i = 0; i < n; i++) d[i] += rub[i];
    biquad(d, sr, 'hp', 400, 0.7);
    return [normalize(d)];
  },
  /** Flag cloth snapping in the wind (loops). */
  *cloth(sr, r) {
    const n = Math.floor(sr * 2);
    const d = new Float32Array(n);
    let t = 0;
    while (t < 2) {
      const strong = r() < 0.18;
      const flap = noiseArr(Math.floor(sr * 0.06), r);
      const tau = (strong ? 0.006 : 0.012 + r() * 0.012) * sr;
      const amp = strong ? 1 : 0.25 + r() * 0.45;
      const i0 = Math.floor(t * sr);
      for (let j = 0; j < flap.length; j++) d[(i0 + j) % n] += flap[j] * amp * Math.exp(-j / tau);
      t += 1 / (9 + r() * 5);
    }
    yield;
    const bed = noiseArr(n, r);
    for (let i = 0; i < n; i++) d[i] += bed[i] * 0.08;
    biquad(d, sr, 'bp', 820, 0.55);
    return [normalize(loopable(d, Math.floor(sr * 0.03)), 0.8)];
  },
  /** A stream over stones: lots of small bubbles over a soft rush (loops). */
  *brook(sr, r) {
    const n = Math.floor(sr * 6);
    const d = new Float32Array(n);
    for (let i = 0; i < 6 * 75; i++) {
      const f0 = 330 * Math.pow(2, r() * 2.2);
      chirp(d, sr, r() * 6, f0, f0 * (1.1 + r() * 0.5), 0.006 + r() * 0.024, 0.04 + 0.35 * Math.pow(r(), 2.5), true);
      if (i % 60 === 59) yield;
    }
    const rush = noiseArr(n, r);
    biquad(rush, sr, 'bp', 1300, 0.5);
    yield;
    for (let i = 0; i < n; i++) d[i] += rush[i] * 0.1;
    biquad(d, sr, 'hp', 180, 0.7);
    return stereoLoop(normalize(loopable(d, Math.floor(sr * 0.08)), 0.7));
  },
  /** Lake shore: slow small waves lapping on pebbles (loops). */
  *lake(sr, r) {
    const n = Math.floor(sr * 8);
    const d = new Float32Array(n);
    const wash = noiseArr(n, r);
    biquad(wash, sr, 'lp', 900, 0.6);
    yield;
    let t = 0.2;
    const env = new Float32Array(n);
    while (t < 8) {
      const len = 0.9 + r() * 0.7;
      const a = 0.5 + r() * 0.5;
      for (let j = 0; j < len * sr; j++) {
        const k = j / (len * sr);
        const i = (Math.floor(t * sr) + j) % n;
        env[i] += a * (k < 0.3 ? k / 0.3 : Math.pow(1 - (k - 0.3) / 0.7, 2));
      }
      for (let g = 0; g < 14; g++) grain(d, sr, r, (t + 0.25 + r() * 0.5) % 8, 0.08 * a, 0.0004, true);
      t += 1.6 + r() * 1.1;
    }
    for (let i = 0; i < n; i++) d[i] += wash[i] * env[i] * 0.7;
    return [normalize(loopable(d, Math.floor(sr * 0.1)), 0.7)];
  },
  /** Spectators clapping (loops). */
  *applause(sr, r) {
    const n = Math.floor(sr * 4);
    const d = new Float32Array(n);
    for (let p = 0; p < 30; p++) {
      const rate = 3.3 + r() * 2;
      const amp = 0.3 + r() * 0.7;
      const fc = 800 + r() * 1700;
      let t = r() / rate;
      while (t < 4) {
        const len = Math.floor(sr * 0.03);
        const clap = noiseArr(len, r);
        const tau = (0.003 + r() * 0.004) * sr;
        for (let j = 0; j < len; j++) clap[j] *= Math.exp(-j / tau);
        biquad(clap, sr, 'bp', fc * (0.9 + r() * 0.2), 1.3);
        const i0 = Math.floor(t * sr);
        for (let j = 0; j < len; j++) d[(i0 + j) % n] += clap[j] * amp;
        t += (1 / rate) * (0.9 + r() * 0.2);
      }
      if (p % 4 === 3) yield;
    }
    return stereoLoop(normalize(loopable(d, Math.floor(sr * 0.05)), 0.7));
  },
  /** A crowd cheering: shouts of "yeah", "go", "woo" over a roar (one shot, stereo). */
  *cheer(sr, r) {
    const n = Math.floor(sr * 2.8);
    const out: F32[] = [];
    for (let c = 0; c < 2; c++) {
      const d = new Float32Array(n);
      for (let v = 0; v < 17; v++) {
        const female = r() < 0.45;
        const kind = r();
        const t = Math.pow(r(), 1.6) * 0.5;
        const dur = 0.45 + r() * 1.1;
        let spec: VoiceSpec;
        if (kind < 0.4) spec = { t, dur, f0: female ? 260 + r() * 90 : 150 + r() * 60, pitch: (k) => 1 + 0.35 * Math.sin(Math.PI * Math.min(1, k * 1.4)) - 0.2 * k, vowels: ['i', 'ae', 'a', 'a'], amp: 0.5 + r() * 0.5, female };
        else if (kind < 0.65) spec = { t, dur: dur + 0.3, f0: female ? 380 + r() * 120 : 230 + r() * 90, pitch: (k) => 0.85 + 0.45 * Math.min(1, k * 2.2) - 0.25 * Math.max(0, k - 0.6), vowels: ['u', 'u', 'u'], amp: 0.45 + r() * 0.4, female };
        else if (kind < 0.85) spec = { t, dur: dur * 0.7, f0: female ? 250 + r() * 80 : 140 + r() * 50, pitch: (k) => 1.25 - 0.4 * k, vowels: ['o', 'o', 'u'], amp: 0.5 + r() * 0.5, female };
        else spec = { t, dur: dur * 0.6, f0: female ? 270 + r() * 80 : 160 + r() * 60, pitch: (k) => 1.2 - 0.3 * k, vowels: ['e', 'i', 'i'], amp: 0.4 + r() * 0.4, female };
        yield* addVoice(d, sr, r, spec, false);
      }
      // the roar of everyone at once
      const roar = noiseArr(n, r);
      const fa = new Biquad(sr, 'bp', 700, 1.2);
      const fb = new Biquad(sr, 'bp', 1600, 1.5);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const env = Math.min(1, t / 0.25) * (t < 1.4 ? 1 : Math.exp(-(t - 1.4) / 0.5));
        d[i] += (fa.run(roar[i]) + fb.run(roar[i]) * 0.6) * env * 1.6;
      }
      out.push(normalize(d, 0.8));
    }
    return out;
  },
  /** People chatting at an aid station (loops). */
  *murmur(sr, r) {
    const n = Math.floor(sr * 7);
    const d = new Float32Array(n);
    for (let v = 0; v < 9; v++) {
      const female = r() < 0.5;
      const vowels = Array.from({ length: 30 }, () => ['a', 'e', 'o', 'i', 'er', 'u'][Math.floor(r() * 6)]);
      yield* addVoice(d, sr, r, { t: r() * 7, dur: 7, f0: female ? 195 + r() * 40 : 105 + r() * 30, pitch: (k) => 1 + 0.08 * Math.sin(k * 40 + v) - 0.05 * ((k * 9) % 1), vowels, amp: 0.4 + r() * 0.5, syl: 4.5, female }, true);
    }
    biquad(d, sr, 'lp', 2600, 0.7);
    return stereoLoop(normalize(loopable(d, Math.floor(sr * 0.1)), 0.7));
  },
  /** A crowd going "ohhh" as the flag hits the ground (one shot). */
  *groan(sr, r) {
    const n = Math.floor(sr * 2);
    const d = new Float32Array(n);
    for (let v = 0; v < 26; v++) {
      const female = r() < 0.45;
      yield* addVoice(d, sr, r, { t: r() * 0.18, dur: 1.1 + r() * 0.6, f0: female ? 240 + r() * 60 : 140 + r() * 40, pitch: (k) => 1.1 - 0.35 * k, vowels: ['o', 'o', 'u'], amp: 0.5 + r() * 0.5, female }, false);
    }
    return [normalize(d, 0.8)];
  },
};
