// Forest groves around the course, on top of the simulation's scattered trees. Trees never
// block movement (only deep water and the world edge do), so these are purely visual and
// live here rather than in the shared world, which stays identical for every client.
import { mulberry32, Noise2D, smoothstep } from '../shared/math';
import { Ter, type Decor as Tree, type World } from '../shared/world';

const cache = new WeakMap<World, Map<string, Tree[]>>();

/** Every tree to draw: the world's own plus deterministic groves (fewer on low quality). */
export function allTrees(W: World, quality: 'high' | 'low'): Tree[] {
  let byQ = cache.get(W);
  if (!byQ) cache.set(W, (byQ = new Map()));
  let trees = byQ.get(quality);
  if (!trees) byQ.set(quality, (trees = [...W.trees, ...groves(W, quality === 'high' ? 1 : 0.5)]));
  return trees;
}

function groves(W: World, keep: number): Tree[] {
  // same density field the world scatters its trees with, so groves grow where trees already are
  const forest = new Noise2D(777);
  const patch = new Noise2D(4049);
  const rnd = mulberry32(911);
  const start = W.checkpoints[0];
  const out: Tree[] = [];
  const step = 6.2;
  const lim = W.half - 5;
  for (let gz = -lim; gz <= lim; gz += step) {
    for (let gx = -lim; gx <= lim; gx += step) {
      const x = gx + (rnd() - 0.5) * step * 0.95;
      const z = gz + (rnd() - 0.5) * step * 0.95;
      const r = rnd();
      const sc = 0.7 + rnd() * 0.85;
      const rot = rnd() * Math.PI * 2;
      const pick = rnd();
      const thin = rnd();
      const f = forest.fbm(x / 80, z / 80, 3) + (Math.abs(x) > 215 || Math.abs(z) > 215 ? 0.3 : 0);
      // dense groves where the field is high, a broken row of trees lining the trail in between
      let p = smoothstep(0.0, 0.32, f) * 0.9;
      if (thin > keep) continue;
      // the world's trail-distance field stops at 14 m; past that measure against the path
      let d = W.trailInfo(x, z).dist;
      if (d < 8.5) continue;
      if (d > 14 && r <= 0.55 && r > p) d = W.trail.nearest(x, z).d;
      if (d < 26) p = Math.max(p, smoothstep(-0.3, 0.2, f) * 0.55 * (0.7 + 0.5 * patch.get(x / 30, z / 30)));
      if (r > p) continue;
      const t = W.typeAt(x, z);
      if (t !== Ter.GRASS && t !== Ter.ROCK) continue;
      if (Math.hypot(x - start.x, z - start.z) < 34) continue;
      // pines in the deep groves, birches mixed in at the edges
      const kind = pick < (f > 0.28 ? 0.9 : 0.62) ? 0 : 1;
      out.push({ x, z, scale: sc, rot, kind });
    }
  }
  return out;
}
