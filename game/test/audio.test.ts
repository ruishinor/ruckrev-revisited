import { describe, expect, it } from 'vitest';
import { TEX_ORDER } from '../src/audio/engine';
import { cheerFrom, effortFrom, fatigueFrom, GROUPS, heartFrom, LAYERS, SOUNDS } from '../src/audio/library';

const ALL = [...SOUNDS, ...LAYERS];

describe('sound library', () => {
  it('gives every sound and layer a unique id (the soundboard and saved notes key on it)', () => {
    const ids = ALL.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it('describes every entry for the soundboard', () => {
    for (const d of ALL) {
      expect(GROUPS).toContain(d.group);
      expect(d.name.length).toBeGreaterThan(2);
      expect(d.when.length).toBeGreaterThan(10);
      expect(d.rev).toBeGreaterThanOrEqual(1);
    }
    for (const g of GROUPS) expect(ALL.some((d) => d.group === g)).toBe(true);
  });

  it('keeps variant defaults among their choices and sliders in range', () => {
    for (const d of SOUNDS) for (const p of d.params ?? []) expect(p.choices?.some((c) => c.value === p.def)).toBe(true);
    for (const l of LAYERS) for (const p of l.params) expect(p.def).toBeGreaterThanOrEqual(p.min ?? 0), expect(p.def).toBeLessThanOrEqual(p.max ?? 1);
  });

  it('only waits on textures that exist', () => {
    for (const l of LAYERS) for (const n of l.needs ?? []) expect(TEX_ORDER).toContain(n);
  });
});

describe('body mix', () => {
  const base = { started: true, moving: true, speed01: 0.62, sprint: false, grade: 0, loadLb: 30, carried: false, frozen: false };
  it('works harder when sprinting, climbing or loaded, and stays in 0..1', () => {
    const walk = effortFrom(base);
    expect(effortFrom({ ...base, sprint: true, speed01: 1 })).toBeGreaterThan(walk);
    expect(effortFrom({ ...base, grade: 0.15 })).toBeGreaterThan(walk);
    expect(effortFrom({ ...base, loadLb: 45 })).toBeGreaterThan(effortFrom({ ...base, loadLb: 10 }));
    expect(effortFrom({ ...base, sprint: true, speed01: 1, grade: 0.5, loadLb: 200 })).toBeLessThanOrEqual(1);
    expect(effortFrom({ ...base, started: false })).toBe(0);
    expect(effortFrom({ ...base, carried: true })).toBe(0);
  });
  it('maps stamina to fatigue and heartbeat', () => {
    expect(fatigueFrom(100)).toBe(0);
    expect(fatigueFrom(0)).toBe(1);
    expect(heartFrom(50)).toBe(0);
    expect(heartFrom(0)).toBe(1);
    expect(cheerFrom(5, true)).toBe(1);
    expect(cheerFrom(5, false)).toBe(0);
    expect(cheerFrom(60, true)).toBe(0);
  });
});
