// Unit conversion, score display and rank tiers.

import { KG_PER_LB, KG_WEIGHTS, KM_PER_MI, LB_PER_KG, LB_WEIGHTS, MI_PER_UNIT, type Unit } from './constants';

/** Actual pack weight in pounds for a weight choice. */
export function packLb(unit: Unit, idx: number): number {
  const i = Math.max(0, Math.min(3, idx | 0));
  return unit === 'kg' ? KG_WEIGHTS[i] * LB_PER_KG : LB_WEIGHTS[i];
}

export function packLabel(unit: Unit, idx: number): string {
  const i = Math.max(0, Math.min(3, idx | 0));
  return unit === 'kg' ? `${KG_WEIGHTS[i]} kg` : `${LB_WEIGHTS[i]} lb`;
}

/** Canonical score is pound-miles. kg-km = lb-mi * 0.4536 * 1.6093. */
export function scoreIn(unit: Unit, lbMi: number): number {
  return unit === 'kg' ? lbMi * KG_PER_LB * KM_PER_MI : lbMi;
}

export function scoreUnit(unit: Unit): string {
  return unit === 'kg' ? 'kg-km' : 'lb-mi';
}

export function scoreUnitLong(unit: Unit): string {
  return unit === 'kg' ? 'kilogram-kilometres' : 'pound-miles';
}

export function fmtInt(v: number): string {
  return Math.round(v).toLocaleString('en-US');
}

export function fmtScore(unit: Unit, lbMi: number): string {
  return fmtInt(scoreIn(unit, lbMi));
}

export function distIn(unit: Unit, worldUnits: number): number {
  const mi = worldUnits * MI_PER_UNIT;
  return unit === 'kg' ? mi * KM_PER_MI : mi;
}

export function fmtDist(unit: Unit, worldUnits: number): string {
  return `${distIn(unit, worldUnits).toFixed(2)} ${unit === 'kg' ? 'km' : 'mi'}`;
}

/** Pace string from world speed, e.g. "15:42 /mi". */
export function fmtPace(unit: Unit, speed: number): string {
  if (speed < 0.5) return '--:--';
  let minPer = 1 / (speed * MI_PER_UNIT);
  if (unit === 'kg') minPer /= KM_PER_MI;
  if (minPer > 99) return '--:--';
  const m = Math.floor(minPer);
  const s = Math.round((minPer - m) * 60);
  return `${m}:${String(s === 60 ? 59 : s).padStart(2, '0')}`;
}

export function paceUnit(unit: Unit): string {
  return unit === 'kg' ? '/km' : '/mi';
}

/** Average pace over a whole round from distance (world units) and seconds. */
export function fmtAvgPace(unit: Unit, distU: number, seconds: number): string {
  if (distU < 1) return '--:--';
  return fmtPace(unit, distU / seconds);
}

export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface Tier {
  min: number;
  name: string;
  blurb: string;
}

/** Rank tiers by canonical pound-miles in one 4-minute round (calibrated with bot runs). */
export const TIERS: Tier[] = [
  { min: 0, name: 'RECRUIT', blurb: 'Everyone starts somewhere. Lace up and go again.' },
  { min: 250, name: 'RUCKER', blurb: 'Steady miles under load. The habit is forming.' },
  { min: 500, name: 'TRAIL GRINDER', blurb: 'You manage pace, water and feet like a pro.' },
  { min: 850, name: 'ROAD WARRIOR', blurb: 'Heavy pack, high mileage, no excuses.' },
  { min: 1250, name: 'IRON RUCKER', blurb: 'Serious work capacity. The cadre would nod.' },
  { min: 1750, name: 'RUCK LEGEND', blurb: 'Elite pacing under brutal load.' },
  { min: 2400, name: 'REVOLUTIONARY', blurb: 'Top of the Rucking Revolution. Now go do it for real.' },
];

export function tierFor(lbMi: number): { tier: Tier; index: number; next: Tier | null } {
  let index = 0;
  for (let i = 0; i < TIERS.length; i++) if (lbMi >= TIERS[i].min) index = i;
  return { tier: TIERS[index], index, next: TIERS[index + 1] ?? null };
}

export function defaultUnit(): Unit {
  try {
    const lang = (navigator.language || 'en-US').toLowerCase();
    if (lang === 'en-us' || lang.endsWith('-us') || lang === 'en-lr' || lang === 'my') return 'lb';
    return 'kg';
  } catch {
    return 'lb';
  }
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
