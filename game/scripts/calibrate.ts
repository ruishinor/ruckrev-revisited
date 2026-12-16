// Simulate bot-only matches to calibrate rank tiers and check balance.
// Usage: npm run calibrate
import { PROTOCOL_VERSION } from '../src/shared/constants';
import { Host } from '../src/shared/host';
import { makeBrain } from '../src/shared/bots';
import { mulberry32 } from '../src/shared/math';

const byWeight = new Map<number, number[]>();
const stats: Record<string, number[]> = { laps: [], bonks: [], hotspots: [], blisters: [], water: [], dist: [] };
for (let seed = 1; seed <= 24; seed++) {
  const host = new Host({ room: 'CAL', seed, solo: true });
  host.attach({ id: 'x', send: () => undefined, close: () => undefined });
  host.handle('x', { t: 'hello', v: PROTOCOL_VERSION, name: 'Cal', w: seed % 4, unit: 'lb', sid: '' });
  host.handle('x', { t: 'cfg', mode: seed % 2 ? 'team' : 'rivals' });
  host.handle('x', { t: 'go' });
  // turn the "human" into a bot so every rucker plays
  const me = host.players[0];
  me.bot = true;
  me.connId = null;
  me.brain = makeBrain(mulberry32(seed * 31));
  for (let t = 0; t < 250; t += 0.05) host.tick(0.05);
  for (const p of host.players) {
    const arr = byWeight.get(p.lb) ?? [];
    arr.push(p.score);
    byWeight.set(p.lb, arr);
    stats.laps.push(p.laps);
    stats.bonks.push(p.stats.bonks);
    stats.hotspots.push(p.stats.hotspots);
    stats.blisters.push(p.stats.blisters);
    stats.water.push(p.stats.water);
    stats.dist.push(p.distU);
  }
}
const q = (a: number[], f: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(f * s.length))];
};
for (const [lb, arr] of [...byWeight.entries()].sort((a, b) => a[0] - b[0])) {
  console.log(`${lb} lb  n=${arr.length}  p10=${q(arr, 0.1).toFixed(0)}  p50=${q(arr, 0.5).toFixed(0)}  p90=${q(arr, 0.9).toFixed(0)}  max=${Math.max(...arr).toFixed(0)}`);
}
for (const [k, arr] of Object.entries(stats)) {
  console.log(`${k}: mean=${(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)} p90=${q(arr, 0.9).toFixed(1)}`);
}
