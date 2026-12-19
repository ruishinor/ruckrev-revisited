// What the listener hears around them on the course: how close the streams, the lake
// shore, the crowds (start/finish arch and aid stations) and the trees are. Feeds the
// ambience layers in sfx.ts.

import { allTrees } from '../render/groves';
import type { World } from '../shared/world';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 1 at or inside `near`, 0 at or beyond `far`, smooth in between. */
const falloff = (d: number, near: number, far: number) => {
  const t = clamp01((far - d) / (far - near));
  return t * t * (3 - 2 * t);
};

export interface Surroundings {
  stream: number;
  lake: number;
  /** closeness to the nearest crowd, 0..1 */
  crowd: number;
  /** metres to the nearest crowd */
  crowdDist: number;
  /** how wooded it is around here, 0..1 */
  trees: number;
}

const cache = new WeakMap<World, Map<string, AudioScene>>();

/** The scene for a world (built once per world and quality). */
export function audioScene(W: World, quality: 'high' | 'low'): AudioScene {
  let m = cache.get(W);
  if (!m) cache.set(W, (m = new Map()));
  let s = m.get(quality);
  if (!s) m.set(quality, (s = new AudioScene(W, quality)));
  return s;
}

export class AudioScene {
  private crowds: { x: number; z: number; r: number }[] = [];
  private treeCells = new Map<number, number>();
  private readonly cell = 16;

  constructor(
    private W: World,
    quality: 'high' | 'low',
  ) {
    const start = W.checkpoints[0];
    if (start) this.crowds.push({ x: start.x, z: start.z, r: 1.4 });
    // the aid stations stand at every third water spot (see render/decor.ts)
    W.pickupSpots
      .filter((p) => p.k === 'w')
      .filter((_, i) => i % 3 === 1)
      .forEach((p) => this.crowds.push({ x: p.x, z: p.z, r: 1 }));
    // trees counted on a coarse grid (the low-quality list is plenty for "is it wooded here")
    for (const t of allTrees(W, quality)) {
      const k = this.key(Math.floor(t.x / this.cell), Math.floor(t.z / this.cell));
      this.treeCells.set(k, (this.treeCells.get(k) ?? 0) + 1);
    }
  }

  private key(i: number, j: number) {
    return (i + 512) * 1024 + (j + 512);
  }

  at(x: number, z: number): Surroundings {
    const W = this.W;
    const stream = falloff(W.streamDist(x, z), 6, 48);
    const shore = Math.hypot(x - W.lake.x, z - W.lake.z) - W.lake.r;
    const lake = falloff(Math.abs(shore), 4, 55);
    let crowdDist = 999;
    let crowd = 0;
    for (const c of this.crowds) {
      const d = Math.hypot(x - c.x, z - c.z);
      crowdDist = Math.min(crowdDist, d);
      crowd = Math.max(crowd, falloff(d, 10 * c.r, 70 * c.r));
    }
    const ci = Math.floor(x / this.cell);
    const cj = Math.floor(z / this.cell);
    let n = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += this.treeCells.get(this.key(ci + i, cj + j)) ?? 0;
    return { stream, lake, crowd, crowdDist, trees: clamp01(n / 24) };
  }
}
