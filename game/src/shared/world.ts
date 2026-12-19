// Deterministic course: heightmap, terrain types, trail loop, checkpoints and
// pickup spots. Built identically by the host and every client.

import { Noise2D, clamp, lerp, mulberry32, segDist, smoothstep } from './math';

export const enum Ter {
  TRAIL = 0,
  GRASS = 1,
  SAND = 2,
  MUD = 3,
  WATER = 4,
  ROCK = 5,
  DEEP = 6,
}

export interface TerrainInfo {
  name: string;
  speed: number;
  drain: number;
  wet: boolean;
  color: [number, number, number];
}

export const TERRAIN: TerrainInfo[] = [
  { name: 'Trail', speed: 1.0, drain: 1.0, wet: false, color: [0.62, 0.47, 0.31] },
  { name: 'Grass', speed: 0.9, drain: 1.1, wet: false, color: [0.36, 0.55, 0.24] },
  { name: 'Sand', speed: 0.68, drain: 1.45, wet: false, color: [0.86, 0.76, 0.52] },
  { name: 'Mud', speed: 0.58, drain: 1.55, wet: true, color: [0.33, 0.24, 0.16] },
  { name: 'Water', speed: 0.5, drain: 1.35, wet: true, color: [0.42, 0.52, 0.45] },
  { name: 'Rock', speed: 0.85, drain: 1.2, wet: false, color: [0.52, 0.52, 0.5] },
  { name: 'Deep water', speed: 0, drain: 1, wet: true, color: [0.2, 0.3, 0.35] },
];

export const WATER_LEVEL = 0;
const DEEP_LEVEL = -1.7;

type V2 = [number, number];

/** Design scale: the whole course layout is authored at 1.0 and shrunk to fit a ~970 u loop. */
const K = 0.88;
const sc = (pts: V2[]): V2[] => pts.map(([x, z]) => [x * K, z * K]);

/** Trail loop control points (x east, z south). */
const TRAIL_POINTS: V2[] = sc([
  [0, 130],
  [-70, 126],
  [-150, 120],
  [-205, 78],
  [-208, -8],
  [-168, -92],
  [-92, -146],
  [-8, -160],
  [64, -146],
  [110, -100],
  [152, -36],
  [176, 38],
  [142, 104],
  [72, 133],
]);

const LAKE = { x: -150 * K, z: 192 * K, r: 58 * K };
const HILL = { x: 110 * K, z: -100 * K, h: 24, s: 36 };
const MUD_FLATS = { x: 172 * K, z: 36 * K, r: 29 };
const STREAMS: V2[][] = [
  [[-60, -300], ...sc([
    [-110, -195],
    [-170, -115],
    [-196, -52],
    [-238, 2],
  ]), [-262, 40]],
  [[262, -90], ...sc([
    [208, -10],
    [174, 34],
    [204, 108],
  ]), [262, 140]],
];

export interface Checkpoint {
  i: number;
  x: number;
  z: number;
  s: number;
  heading: number;
  name: string;
}

export type PickupKind = 'w' | 'e' | 's';
export interface PickupSpot {
  id: number;
  k: PickupKind;
  x: number;
  z: number;
  name?: string;
}

export interface Decor {
  x: number;
  z: number;
  scale: number;
  rot: number;
  kind: number;
}

export class TrailPath {
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly length: number;
  readonly count: number;
  /** Sample spacing in world units (arc-length parameterised). */
  readonly step = 1;

  constructor(points: V2[]) {
    // Dense uniform Catmull-Rom sampling, then arc-length resample.
    const dense: V2[] = [];
    const n = points.length;
    const sub = 60;
    for (let i = 0; i < n; i++) {
      const p0 = points[(i - 1 + n) % n];
      const p1 = points[i];
      const p2 = points[(i + 1) % n];
      const p3 = points[(i + 2) % n];
      for (let j = 0; j < sub; j++) {
        const t = j / sub;
        const t2 = t * t;
        const t3 = t2 * t;
        const f = (a: number, b: number, c: number, d: number) =>
          0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
    dense.push(dense[0]);
    const cum = [0];
    for (let i = 1; i < dense.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    }
    const total = cum[cum.length - 1];
    const count = Math.floor(total / this.step);
    this.xs = new Float32Array(count);
    this.zs = new Float32Array(count);
    let k = 0;
    for (let i = 0; i < count; i++) {
      const target = (i * total) / count;
      while (k < cum.length - 2 && cum[k + 1] < target) k++;
      const seg = cum[k + 1] - cum[k] || 1;
      const t = (target - cum[k]) / seg;
      this.xs[i] = lerp(dense[k][0], dense[k + 1][0], t);
      this.zs[i] = lerp(dense[k][1], dense[k + 1][1], t);
    }
    this.count = count;
    this.length = (count * total) / count;
  }

  wrap(s: number): number {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  point(s: number): V2 {
    const u = this.wrap(s) / (this.length / this.count);
    const i = Math.floor(u);
    const t = u - i;
    const a = i % this.count;
    const b = (i + 1) % this.count;
    return [lerp(this.xs[a], this.xs[b], t), lerp(this.zs[a], this.zs[b], t)];
  }

  /** Unit tangent (direction of travel). */
  tangent(s: number): V2 {
    const a = this.point(s - 1.5);
    const b = this.point(s + 1.5);
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }

  heading(s: number): number {
    const t = this.tangent(s);
    return Math.atan2(t[0], t[1]);
  }

  /** Nearest arc-length parameter. With a hint only a window around it is searched. */
  nearest(x: number, z: number, hint?: number, window = 60): { s: number; d: number } {
    const ds = this.length / this.count;
    let best = -1;
    let bestD = Infinity;
    if (hint !== undefined) {
      const c = Math.round(this.wrap(hint) / ds);
      const w = Math.ceil(window / ds);
      for (let o = -w; o <= w; o++) {
        const i = (((c + o) % this.count) + this.count) % this.count;
        const dx = this.xs[i] - x;
        const dz = this.zs[i] - z;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    } else {
      for (let i = 0; i < this.count; i++) {
        const dx = this.xs[i] - x;
        const dz = this.zs[i] - z;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return { s: best * ds, d: Math.sqrt(bestD) };
  }
}

export class World {
  readonly half = 260;
  readonly playHalf = 238;
  readonly cell = 2;
  readonly n: number;
  readonly heights: Float32Array;
  readonly types: Uint8Array;
  readonly trailDist: Float32Array;
  readonly trailS: Float32Array;
  readonly trail: TrailPath;
  readonly checkpoints: Checkpoint[] = [];
  readonly pickupSpots: PickupSpot[] = [];
  readonly trees: Decor[] = [];
  readonly rocks: Decor[] = [];
  readonly bushes: Decor[] = [];
  readonly trailHalfWidth = 3.4;
  readonly lake = LAKE;
  readonly hill = HILL;
  readonly mudFlats = MUD_FLATS;
  readonly streams = STREAMS;
  private noise = new Noise2D(1337);
  private noise2 = new Noise2D(4242);

  constructor() {
    this.n = Math.round((this.half * 2) / this.cell) + 1;
    const N = this.n * this.n;
    this.heights = new Float32Array(N);
    this.types = new Uint8Array(N);
    this.trailDist = new Float32Array(N).fill(99);
    this.trailS = new Float32Array(N).fill(-1);
    this.trail = new TrailPath(TRAIL_POINTS);
    this.build();
  }

  private idx(i: number, j: number) {
    return j * this.n + i;
  }

  private nodeX(i: number) {
    return -this.half + i * this.cell;
  }

  /** Distance to the nearest stream centre line. */
  streamDist(x: number, z: number): number {
    let best = 999;
    for (const st of STREAMS) {
      for (let i = 0; i < st.length - 1; i++) {
        const d = segDist(x, z, st[i][0], st[i][1], st[i + 1][0], st[i + 1][1]);
        if (d < best) best = d;
      }
    }
    return best;
  }

  private rawHeight(x: number, z: number): number {
    const nz = this.noise;
    let h = 3.6 + nz.fbm(x / 95, z / 95, 4) * 5.2 + nz.get(x / 23, z / 23) * 0.7;
    // Heartbreak Hill
    const hd2 = (x - HILL.x) ** 2 + (z - HILL.z) ** 2;
    h += HILL.h * Math.exp(-hd2 / (2 * HILL.s * HILL.s));
    // West knoll and north ridge for scenery
    h += 12 * Math.exp(-((x + 225) ** 2 + (z + 175) ** 2) / (2 * 40 * 40));
    h += 15 * Math.exp(-((z + 250) ** 2) / (2 * 22 * 22)) * (0.75 + 0.25 * nz.get(x / 40, 3.3));
    h += 10 * Math.exp(-((x - 250) ** 2) / (2 * 20 * 20)) * (0.6 + 0.4 * nz.get(7.1, z / 35));
    return Math.max(h, 1.3);
  }

  private build() {
    const { n, cell } = this;
    const trail = this.trail;
    // 1. raw heights
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        this.heights[this.idx(i, j)] = this.rawHeight(this.nodeX(i), this.nodeX(j));
      }
    }
    // 2. trail distance field (rasterise samples)
    const R = 14;
    const rc = Math.ceil(R / cell);
    for (let k = 0; k < trail.count; k++) {
      const px = trail.xs[k];
      const pz = trail.zs[k];
      const ci = Math.round((px + this.half) / cell);
      const cj = Math.round((pz + this.half) / cell);
      for (let dj = -rc; dj <= rc; dj++) {
        for (let di = -rc; di <= rc; di++) {
          const i = ci + di;
          const j = cj + dj;
          if (i < 0 || j < 0 || i >= n || j >= n) continue;
          const d = Math.hypot(this.nodeX(i) - px, this.nodeX(j) - pz);
          const id = this.idx(i, j);
          if (d < this.trailDist[id]) {
            this.trailDist[id] = d;
            this.trailS[id] = (k * trail.length) / trail.count;
          }
        }
      }
    }
    // 3. smoothed height along trail, then flatten the corridor
    const hs = new Float32Array(trail.count);
    for (let k = 0; k < trail.count; k++) hs[k] = this.rawHeight(trail.xs[k], trail.zs[k]);
    const sm = new Float32Array(trail.count);
    const W = 12;
    for (let k = 0; k < trail.count; k++) {
      let sum = 0;
      for (let o = -W; o <= W; o++) sum += hs[(k + o + trail.count) % trail.count];
      sm[k] = sum / (2 * W + 1);
    }
    for (let id = 0; id < n * n; id++) {
      const d = this.trailDist[id];
      if (d < 11) {
        const k = Math.round((this.trailS[id] / trail.length) * trail.count) % trail.count;
        const w = smoothstep(11, 4.5, d);
        this.heights[id] = lerp(this.heights[id], sm[k], w);
      }
    }
    // 4. carve lake and streams
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = this.nodeX(i);
        const z = this.nodeX(j);
        const id = this.idx(i, j);
        let h = this.heights[id];
        const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
        const lf = smoothstep(LAKE.r + 14, LAKE.r - 16, ld);
        h = lerp(h, -4.6, lf);
        if (ld < LAKE.r + 30) h = Math.min(h, lerp(0.35, h, smoothstep(LAKE.r, LAKE.r + 30, ld)));
        const sd = this.streamDist(x, z);
        if (sd < 9) h = lerp(h, -0.95, smoothstep(6.6, 2.0, sd));
        this.heights[id] = h;
      }
    }
    // 5. terrain types
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = this.nodeX(i);
        const z = this.nodeX(j);
        const id = this.idx(i, j);
        this.types[id] = this.classify(x, z, id);
      }
    }
    this.buildCheckpoints();
    this.buildPickups();
    this.buildDecor();
  }

  private classify(x: number, z: number, id: number): Ter {
    const h = this.heights[id];
    if (h < DEEP_LEVEL) return Ter.DEEP;
    if (h < WATER_LEVEL - 0.04) return Ter.WATER;
    const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
    const edge = this.noise2.get(x / 14, z / 14) * 5;
    if (ld < LAKE.r + 26 + edge) return Ter.SAND;
    const md = Math.hypot(x - MUD_FLATS.x, z - MUD_FLATS.z);
    if (md < MUD_FLATS.r + edge * 1.4) return Ter.MUD;
    const sd = this.streamDist(x, z);
    if (sd < 10 && this.noise2.get(x / 9, z / 9) > -0.05) return Ter.MUD;
    if (this.trailDist[id] < this.trailHalfWidth) return Ter.TRAIL;
    if (h > 19.5) return Ter.ROCK;
    // steep slopes
    const i = id % this.n;
    const j = Math.floor(id / this.n);
    if (i > 0 && j > 0 && i < this.n - 1 && j < this.n - 1) {
      const gx = (this.heights[id + 1] - this.heights[id - 1]) / (2 * this.cell);
      const gz = (this.heights[id + this.n] - this.heights[id - this.n]) / (2 * this.cell);
      if (Math.hypot(gx, gz) > 0.62) return Ter.ROCK;
    }
    return Ter.GRASS;
  }

  private buildCheckpoints() {
    const names = ['Start / Finish', 'Lakeside Beach', 'Ford Crossing', 'North Meadow', 'Heartbreak Hill', 'Mud Flats'];
    const L = this.trail.length;
    const fr = [0, 0.15, 0.31, 0.47, 0.633, 0.79];
    fr.forEach((f, i) => {
      const s = f * L;
      const [x, z] = this.trail.point(s);
      this.checkpoints.push({ i, x, z, s, heading: this.trail.heading(s), name: names[i] });
    });
  }

  private buildPickups() {
    const L = this.trail.length;
    let id = 0;
    const waterCount = 18;
    for (let k = 0; k < waterCount; k++) {
      const s = ((k + 0.55) / waterCount) * L;
      const [x, z] = this.trail.point(s);
      const [tx, tz] = this.trail.tangent(s);
      const side = k % 2 === 0 ? 1 : -1;
      const off = 1.9 * side;
      const px = x - tz * off;
      const pz = z + tx * off;
      if (this.isBlocked(px, pz)) continue;
      this.pickupSpots.push({ id: id++, k: 'w', x: px, z: pz });
    }
    const electro = [0.09, 0.27, 0.43, 0.58, 0.72, 0.9];
    electro.forEach((f, i) => {
      const s = f * L;
      const [x, z] = this.trail.point(s);
      const [tx, tz] = this.trail.tangent(s);
      const side = i % 2 === 0 ? 1 : -1;
      let px = x - tz * 9 * side;
      let pz = z + tx * 9 * side;
      if (this.isBlocked(px, pz) || this.typeAt(px, pz) === Ter.WATER) {
        px = x + tz * 9 * side;
        pz = z - tx * 9 * side;
      }
      this.pickupSpots.push({ id: id++, k: 'e', x: px, z: pz });
    });
    const surge: [number, number, string][] = [
      [HILL.x + 6, HILL.z + 4, 'Heartbreak Hill'],
      [MUD_FLATS.x + 5, MUD_FLATS.z - 3, 'the Mud Flats'],
      [-132, 116, 'the Beach'],
      [-173, -46, 'the Ford'],
      [-26, -98, 'North Meadow'],
    ];
    for (const [x, z, name] of surge) this.pickupSpots.push({ id: id++, k: 's', x, z, name });
  }

  private buildDecor() {
    const rnd = mulberry32(99);
    const forest = new Noise2D(777);
    const startX = this.checkpoints[0].x;
    const startZ = this.checkpoints[0].z;
    let tries = 0;
    while (this.trees.length < 420 && tries++ < 9000) {
      const x = (rnd() * 2 - 1) * (this.half - 4);
      const z = (rnd() * 2 - 1) * (this.half - 4);
      const t = this.typeAt(x, z);
      if (t !== Ter.GRASS && t !== Ter.ROCK) continue;
      if (this.trailInfo(x, z).dist < 7.5) continue;
      if (Math.hypot(x - startX, z - startZ) < 32) continue;
      const dens = forest.fbm(x / 80, z / 80, 3);
      const edgeBoost = Math.abs(x) > 215 || Math.abs(z) > 215 ? 0.35 : 0;
      if (dens + edgeBoost < 0.02 && rnd() > 0.12) continue;
      this.trees.push({ x, z, scale: 0.75 + rnd() * 0.75, rot: rnd() * Math.PI * 2, kind: rnd() < 0.78 ? 0 : 1 });
    }
    tries = 0;
    while (this.rocks.length < 110 && tries++ < 5000) {
      const x = (rnd() * 2 - 1) * (this.half - 4);
      const z = (rnd() * 2 - 1) * (this.half - 4);
      const t = this.typeAt(x, z);
      if (t === Ter.DEEP || t === Ter.WATER) continue;
      if (this.trailInfo(x, z).dist < 5) continue;
      const h = this.heightAt(x, z);
      if (h < 9 && t !== Ter.ROCK && rnd() > 0.35) continue;
      this.rocks.push({ x, z, scale: 0.6 + rnd() * 1.8, rot: rnd() * Math.PI * 2, kind: 0 });
    }
    tries = 0;
    while (this.bushes.length < 260 && tries++ < 6000) {
      const x = (rnd() * 2 - 1) * (this.half - 4);
      const z = (rnd() * 2 - 1) * (this.half - 4);
      const t = this.typeAt(x, z);
      if (t !== Ter.GRASS) continue;
      const d = this.trailInfo(x, z).dist;
      if (d < 4.5 || d > 40) continue;
      this.bushes.push({ x, z, scale: 0.5 + rnd() * 0.7, rot: rnd() * Math.PI * 2, kind: rnd() < 0.5 ? 0 : 1 });
    }
  }

  // ---------------------------------------------------------------------------
  // Queries

  heightAt(x: number, z: number): number {
    const fx = clamp((x + this.half) / this.cell, 0, this.n - 1.001);
    const fz = clamp((z + this.half) / this.cell, 0, this.n - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const a = this.heights[this.idx(i, j)];
    const b = this.heights[this.idx(i + 1, j)];
    const c = this.heights[this.idx(i, j + 1)];
    const d = this.heights[this.idx(i + 1, j + 1)];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }

  /** Height of whatever a rucker stands on (water surface is waded, so use bed). */
  groundAt(x: number, z: number): number {
    return this.heightAt(x, z);
  }

  typeAt(x: number, z: number): Ter {
    const i = clamp(Math.round((x + this.half) / this.cell), 0, this.n - 1);
    const j = clamp(Math.round((z + this.half) / this.cell), 0, this.n - 1);
    return this.types[this.idx(i, j)] as Ter;
  }

  trailInfo(x: number, z: number): { dist: number; s: number } {
    const i = clamp(Math.round((x + this.half) / this.cell), 0, this.n - 1);
    const j = clamp(Math.round((z + this.half) / this.cell), 0, this.n - 1);
    const id = this.idx(i, j);
    return { dist: this.trailDist[id], s: this.trailS[id] };
  }

  isBlocked(x: number, z: number): boolean {
    if (Math.abs(x) > this.playHalf || Math.abs(z) > this.playHalf) return true;
    return this.typeAt(x, z) === Ter.DEEP;
  }

  /** Start grid slot: rows of four behind the start line. */
  startSlot(slot: number): { x: number; z: number; h: number } {
    const row = Math.floor(slot / 4);
    const col = slot % 4;
    const s = this.trail.wrap(-5 - row * 3.6);
    const [x, z] = this.trail.point(s);
    const [tx, tz] = this.trail.tangent(s);
    const lat = (col - 1.5) * 2.3;
    return { x: x - tz * lat, z: z + tx * lat, h: Math.atan2(tx, tz) };
  }
}

let shared: World | null = null;
/** World is pure and deterministic, so one instance is shared per process. */
export function getWorld(): World {
  if (!shared) shared = new World();
  return shared;
}
