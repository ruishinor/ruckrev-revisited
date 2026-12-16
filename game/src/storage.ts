// Everything the game keeps in the browser (localStorage). Listed in the privacy notice.
import type { Mode } from './shared/protocol';
import type { Unit } from './shared/constants';
import { defaultUnit } from './shared/format';

const K_SETTINGS = 'rr_settings';
const K_GATE = 'rr_gate';
const K_TIPS = 'rr_tips';
const K_STATS = 'rr_stats';
const K_LEAD_QUEUE = 'rr_lead_queue';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw) as T;
    return v && typeof v === 'object' ? { ...fallback, ...v } : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode / storage full: the game still works */
  }
}

export interface Settings {
  name: string;
  w: number;
  unit: Unit;
  mode: Mode;
  sfx: boolean;
  music: boolean;
  haptics: boolean;
}

export function loadSettings(): Settings {
  const s = read<Settings>(K_SETTINGS, { name: '', w: 1, unit: defaultUnit(), mode: 'team', sfx: true, music: true, haptics: true });
  s.w = Math.max(0, Math.min(3, Math.round(Number(s.w) || 0)));
  if (s.unit !== 'lb' && s.unit !== 'kg') s.unit = defaultUnit();
  if (s.mode !== 'team' && s.mode !== 'rivals') s.mode = 'team';
  return s;
}

export function saveSettings(s: Settings) {
  write(K_SETTINGS, s);
  try {
    localStorage.setItem('rr_haptics', s.haptics ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export interface GateState {
  unlocked: boolean;
  at: number;
}

export function gateUnlocked(): boolean {
  return read<GateState>(K_GATE, { unlocked: false, at: 0 }).unlocked === true;
}

export function setGateUnlocked() {
  write(K_GATE, { unlocked: true, at: Date.now() });
}

export function loadTips(): Set<string> {
  try {
    const raw = localStorage.getItem(K_TIPS);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

export function saveTips(s: Set<string>) {
  write(K_TIPS, [...s]);
}

export interface LifetimeStats {
  rounds: number;
  /** Canonical pound-miles. */
  total: number;
  best: number;
  distU: number;
  wins: number;
}

export function loadStats(): LifetimeStats {
  return read<LifetimeStats>(K_STATS, { rounds: 0, total: 0, best: 0, distU: 0, wins: 0 });
}

export function saveStats(s: LifetimeStats) {
  write(K_STATS, s);
}

// --- lead submission with retry ------------------------------------------------

export interface LeadPayload {
  name: string;
  email: string;
  marketing: boolean;
  consentText: string;
  privacyVersion: string;
  locale: string;
  source: string;
  website?: string;
}

function readQueue(): LeadPayload[] {
  try {
    const raw = localStorage.getItem(K_LEAD_QUEUE);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? (v as LeadPayload[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(q: LeadPayload[]) {
  try {
    if (q.length) localStorage.setItem(K_LEAD_QUEUE, JSON.stringify(q.slice(-3)));
    else localStorage.removeItem(K_LEAD_QUEUE);
  } catch {
    /* ignore */
  }
}

async function postLead(p: LeadPayload): Promise<'ok' | 'retry' | 'drop'> {
  try {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 10000);
    const res = await fetch('/api/lead', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(p),
      signal: ctrl.signal,
      keepalive: true,
    });
    window.clearTimeout(t);
    if (res.ok) return 'ok';
    // 4xx: bad input, retrying will not help
    return res.status >= 400 && res.status < 500 && res.status !== 429 ? 'drop' : 'retry';
  } catch {
    return 'retry';
  }
}

/** Sends the sign-up; if the network fails it is kept locally and retried on the next visit. */
export async function submitLead(p: LeadPayload): Promise<boolean> {
  const r = await postLead(p);
  if (r === 'retry') writeQueue([...readQueue(), p]);
  return r === 'ok';
}

export async function flushLeadQueue() {
  const q = readQueue();
  if (!q.length) return;
  const keep: LeadPayload[] = [];
  for (const p of q) {
    const r = await postLead(p);
    if (r === 'retry') keep.push(p);
  }
  writeQueue(keep);
}
