import { describe, expect, it } from 'vitest';
import { Host, type HostConn } from '../src/shared/host';
import { getWorld, Ter } from '../src/shared/world';
import { gaitSpeed, MAX_SPEED, makeMover, noMods, shuffleFormMul, stepMover } from '../src/shared/physics';
import { fmtPace, packLb, scoreIn, tierFor } from '../src/shared/format';
import { PROTOCOL_VERSION, SHUFFLE_FORM_SECONDS } from '../src/shared/constants';
import type { ServerMsg } from '../src/shared/protocol';

function fakeConn(id: string) {
  const inbox: ServerMsg[] = [];
  const conn: HostConn = { id, send: (m) => inbox.push(m), close: () => undefined };
  return { conn, inbox };
}

function run(host: Host, seconds: number, dt = 0.05) {
  for (let t = 0; t < seconds; t += dt) host.tick(dt);
}

describe('world', () => {
  const w = getWorld();
  it('builds a loop of sensible length with checkpoints and pickups', () => {
    expect(w.trail.length).toBeGreaterThan(850);
    expect(w.trail.length).toBeLessThan(1250);
    expect(w.checkpoints).toHaveLength(6);
    expect(w.pickupSpots.filter((p) => p.k === 'w').length).toBeGreaterThanOrEqual(14);
    for (const p of w.pickupSpots) expect(w.isBlocked(p.x, p.z)).toBe(false);
  });
  it('has varied terrain along the trail', () => {
    const seen = new Set<number>();
    for (let s = 0; s < w.trail.length; s += 2) {
      const [x, z] = w.trail.point(s);
      seen.add(w.typeAt(x, z));
      expect(w.isBlocked(x, z)).toBe(false);
    }
    expect(seen.has(Ter.TRAIL)).toBe(true);
    expect(seen.has(Ter.SAND)).toBe(true);
    expect(seen.has(Ter.MUD)).toBe(true);
    expect(seen.has(Ter.WATER)).toBe(true);
  });
  it('start slots are on land', () => {
    for (let i = 0; i < 8; i++) {
      const s = w.startSlot(i);
      expect(w.isBlocked(s.x, s.z)).toBe(false);
    }
  });
});

describe('physics', () => {
  const w = getWorld();
  it('heavier packs drain stamina faster and sprinting drains most', () => {
    const drain = (lb: number, sprint: boolean) => {
      const s = w.startSlot(0);
      const m = makeMover(s.x, s.z, s.h, w);
      for (let i = 0; i < 60; i++) stepMover(m, noMods(lb), { x: Math.sin(s.h), z: Math.cos(s.h), sprint }, 1 / 30, w);
      return 100 - m.stamina;
    };
    expect(drain(45, false)).toBeGreaterThan(drain(10, false));
    expect(drain(20, true)).toBeGreaterThan(drain(20, false) * 4);
  });
  it('rest recovers and running dry bonks', () => {
    const s = w.startSlot(0);
    const m = makeMover(s.x, s.z, s.h, w);
    m.stamina = 1;
    let bonked = false;
    for (let i = 0; i < 300 && !bonked; i++) bonked = stepMover(m, noMods(45), { x: Math.sin(s.h), z: Math.cos(s.h), sprint: true }, 1 / 30, w).bonked;
    expect(bonked).toBe(true);
    expect(m.bonkT).toBeGreaterThan(0);
    const m2 = makeMover(s.x, s.z, s.h, w);
    m2.stamina = 20;
    for (let i = 0; i < 30; i++) stepMover(m2, noMods(20), { x: 0, z: 0, sprint: false }, 1 / 30, w);
    expect(m2.stamina).toBeGreaterThan(25);
  });
  it('the HUD pace is the pace you see on screen', () => {
    // one world metre per real second reads as one metre per trail second
    expect(fmtPace('lb', 1609.344 / (15 * 60))).toBe('15:00');
    expect(fmtPace('kg', 1000 / (10 * 60))).toBe('10:00');
  });
  it('marches at real ruck paces and the shuffle is a burst, not a run', () => {
    const mmss = (v: number) => 1609.344 / v / 60; // minutes per mile
    // Army / British Army march standard: 15:00 min/mile; GORUCK: 15-20
    expect(mmss(gaitSpeed(20, false))).toBeGreaterThan(14.5);
    expect(mmss(gaitSpeed(20, false))).toBeLessThan(15.5);
    expect(mmss(gaitSpeed(45, false))).toBeLessThan(17.5);
    expect(gaitSpeed(45, false)).toBeLessThan(gaitSpeed(20, false));
    // ruck shuffle: around 12:00 min/mile, nowhere near running speed
    expect(mmss(gaitSpeed(20, true))).toBeGreaterThan(11.5);
    expect(mmss(gaitSpeed(20, true))).toBeLessThan(12.5);
    expect(MAX_SPEED).toBeLessThan(2.8);
  });
  it('a long shuffle breaks form and costs more per second', () => {
    expect(shuffleFormMul(0)).toBe(1);
    expect(shuffleFormMul(SHUFFLE_FORM_SECONDS)).toBe(1);
    expect(shuffleFormMul(SHUFFLE_FORM_SECONDS + 4)).toBeGreaterThan(1.4);
    expect(shuffleFormMul(60)).toBe(2);
    const s = w.startSlot(0);
    const m = makeMover(s.x, s.z, s.h, w);
    for (let i = 0; i < 30 * 16; i++) stepMover(m, noMods(10), { x: Math.sin(s.h), z: Math.cos(s.h), sprint: true }, 1 / 30, w);
    expect(m.shuffleT).toBeGreaterThan(SHUFFLE_FORM_SECONDS);
    for (let i = 0; i < 30 * 10; i++) stepMover(m, noMods(10), { x: Math.sin(s.h), z: Math.cos(s.h), sprint: false }, 1 / 30, w);
    expect(m.shuffleT).toBe(0);
  });
});

describe('format', () => {
  it('converts units', () => {
    expect(packLb('lb', 3)).toBe(45);
    expect(Math.round(packLb('kg', 3))).toBe(44);
    expect(scoreIn('kg', 100)).toBeCloseTo(72.99, 1);
    expect(tierFor(0).tier.name).toBe('RECRUIT');
    expect(tierFor(99999).tier.name).toBe('REVOLUTIONARY');
  });
});

describe('host match', () => {
  it('runs a full solo match with bots and produces results', () => {
    const host = new Host({ room: 'TEST1', durationSec: 60, seed: 7, solo: true });
    const a = fakeConn('a');
    host.attach(a.conn);
    host.handle('a', { t: 'hello', v: PROTOCOL_VERSION, name: 'Tester', w: 2, unit: 'lb', sid: 's1' });
    host.handle('a', { t: 'cfg', mode: 'team' });
    host.handle('a', { t: 'go' });
    expect(a.inbox.some((m) => m.t === 'start')).toBe(true);
    expect(host.players.length).toBe(4);
    run(host, 3.2);
    expect(host.phase).toBe('playing');
    // Move the human along the trail at walking pace.
    const me = host.players[0];
    const w = host.world;
    let s = w.trail.nearest(me.m.x, me.m.z).s;
    for (let t = 0; t < 61; t += 0.05) {
      s += 6 * 0.05;
      const [x, z] = w.trail.point(s);
      host.handle('a', { t: 'st', x, z, h: 0, v: 6, s: 80, f: 8 });
      host.tick(0.05);
    }
    expect(host.phase).toBe('results');
    const end = a.inbox.find((m) => m.t === 'end');
    expect(end && end.t === 'end').toBe(true);
    if (end && end.t === 'end') {
      const mine = end.rows.find((r) => r.id === 'a')!;
      expect(mine.score).toBeGreaterThan(20);
      expect(mine.stats.checkpoints).toBeGreaterThan(0);
      const bots = end.rows.filter((r) => r.bot);
      expect(bots.every((r) => r.score > 5)).toBe(true);
    }
  });

  it('rivals mode fills two teams and both flags exist', () => {
    const host = new Host({ room: 'TEST2', durationSec: 30, seed: 3 });
    const a = fakeConn('a');
    const b = fakeConn('b');
    host.attach(a.conn);
    host.attach(b.conn);
    host.handle('a', { t: 'hello', v: PROTOCOL_VERSION, name: 'A', w: 1, unit: 'lb', sid: 'sa' });
    host.handle('b', { t: 'hello', v: PROTOCOL_VERSION, name: 'B', w: 3, unit: 'kg', sid: 'sb' });
    host.handle('b', { t: 'cfg', mode: 'rivals' }); // not owner: ignored
    expect(host.mode).toBe('team');
    host.handle('a', { t: 'cfg', mode: 'rivals' });
    host.handle('a', { t: 'go' });
    expect(host.flags).toHaveLength(2);
    expect(host.players.filter((p) => p.team === 0).length).toBe(3);
    expect(host.players.filter((p) => p.team === 1).length).toBe(3);
    run(host, 34);
    expect(host.phase).toBe('results');
  });

  it('flag falls when the carrier bonks and is saved by a nearby teammate', () => {
    const host = new Host({ room: 'TEST3', durationSec: 120, seed: 11 });
    const a = fakeConn('a');
    const b = fakeConn('b');
    host.attach(a.conn);
    host.attach(b.conn);
    host.handle('a', { t: 'hello', v: PROTOCOL_VERSION, name: 'A', w: 1, unit: 'lb', sid: 'sa' });
    host.handle('b', { t: 'hello', v: PROTOCOL_VERSION, name: 'B', w: 1, unit: 'lb', sid: 'sb' });
    host.handle('a', { t: 'cfg', bots: false });
    host.handle('a', { t: 'go' });
    run(host, 3.2);
    const [pa, pb] = host.players;
    expect(host.flags[0].carrier).toBe(pa.n);
    host.handle('a', { t: 'st', x: pa.m.x, z: pa.m.z, h: 0, v: 0, s: 0, f: 2 });
    host.handle('b', { t: 'st', x: pa.m.x + 2, z: pa.m.z, h: 0, v: 0, s: 50, f: 0 });
    run(host, 0.2);
    const saved = b.inbox.some((m) => m.t === 'ev' && m.e.some((e) => e.k === 'fsave'));
    expect(saved).toBe(true);
    expect(host.flags[0].carrier).toBe(pb.n);
  });

  it('buddy carry adds load and releases on request', () => {
    const host = new Host({ room: 'TEST4', durationSec: 120, seed: 5 });
    const a = fakeConn('a');
    const b = fakeConn('b');
    host.attach(a.conn);
    host.attach(b.conn);
    host.handle('a', { t: 'hello', v: PROTOCOL_VERSION, name: 'A', w: 1, unit: 'lb', sid: 'sa' });
    host.handle('b', { t: 'hello', v: PROTOCOL_VERSION, name: 'B', w: 1, unit: 'lb', sid: 'sb' });
    host.handle('a', { t: 'cfg', bots: false });
    host.handle('a', { t: 'go' });
    run(host, 3.2);
    const [pa, pb] = host.players;
    host.handle('b', { t: 'st', x: pa.m.x + 1.5, z: pa.m.z, h: 0, v: 0, s: 20, f: 0 });
    host.handle('a', { t: 'st', x: pa.m.x, z: pa.m.z, h: 0, v: 0, s: 90, f: 0 });
    run(host, 0.1);
    host.handle('a', { t: 'act', a: 'carry' });
    expect(pa.carrying).toBe(pb.n);
    expect(pb.carriedBy).toBe(pa.n);
    host.handle('b', { t: 'act', a: 'carry' });
    expect(pa.carrying).toBe(-1);
    expect(pb.carriedBy).toBe(-1);
  });
});

describe('lobby names', () => {
  it('numbers duplicate callsigns', () => {
    const h = new Host({ room: 'NAMES' });
    const got: Record<string, string> = {};
    for (const id of ['a', 'b', 'c']) {
      h.attach({ id, send: () => undefined, close: () => undefined });
      h.handle(id, { t: 'hello', v: PROTOCOL_VERSION, name: 'Rucker', w: 1, unit: 'lb', sid: id });
    }
    for (const p of h.lobbyPlayers()) got[p.id] = p.name;
    expect(got).toEqual({ a: 'Rucker', b: 'Rucker 2', c: 'Rucker 3' });
    h.handle('c', { t: 'set', name: 'rucker' });
    expect(h.lobbyPlayers().find((p) => p.id === 'c')!.name).toBe('rucker 3');
  });
});
