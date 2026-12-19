// Wire protocol between clients and the authoritative host. JSON over a
// reliable channel (WebRTC data channel or WebSocket).

import type { Unit } from './constants';
import type { PickupKind } from './world';

export type Mode = 'team' | 'rivals';
export type Phase = 'lobby' | 'countdown' | 'playing' | 'results';

// Player status bits in snapshots.
export const F_SPRINT = 1;
export const F_BONK = 2;
export const F_CARRYING = 4;
export const F_CARRIED = 8;
export const F_FLAG = 16;
export const F_HOTSPOT = 32;
export const F_BLISTER = 64;
export const F_FIXING = 128;
export const F_FROZEN = 256;
export const F_SURGE = 512;
export const F_ELECTRO = 1024;
export const F_WET = 2048;
export const F_MOVING = 4096;
export const F_GONE = 8192;

// Client state bits.
export const C_SPRINT = 1;
export const C_BONK = 2;
export const C_FIXING = 4;
export const C_MOVING = 8;

export interface LobbyPlayer {
  id: string;
  name: string;
  w: number;
  unit: Unit;
  ready: boolean;
  host: boolean;
  waiting: boolean;
}

export interface StartPlayer {
  n: number;
  id: string;
  name: string;
  team: number;
  bot: boolean;
  lb: number;
  unit: Unit;
  w: number;
  x: number;
  z: number;
  h: number;
  skin: number;
}

export interface PickupInfo {
  id: number;
  k: PickupKind;
  x: number;
  z: number;
}

export type CadreType = 'race' | 'gold' | 'huddle';
export interface CadreState {
  type: CadreType;
  text: string;
  ends: number;
  /** Total length of the order in seconds (for the countdown bar). */
  dur: number;
}

/** [n, x, z, heading, speed, flags, stamina, score, cpNext, partner, streak, hotspotT, fixProgress, laps] */
export type SnapPlayer = [number, number, number, number, number, number, number, number, number, number, number, number, number, number];
/** [team, state(0 carried, 1 falling, 2 down), carrierN, x, z, fallT] */
export type SnapFlag = [number, number, number, number, number, number];

export type GameEvent =
  | { k: 'cp'; n: number; i: number; b: number }
  | { k: 'lap'; n: number; lap: number; b: number }
  | { k: 'pk'; n: number; id: number; kind: PickupKind }
  | { k: 'stam'; n: number; d: number }
  | { k: 'hot'; n: number }
  | { k: 'fix'; n: number; b: number }
  | { k: 'blis'; n: number }
  | { k: 'bfix'; n: number }
  | { k: 'streak'; n: number; lvl: number }
  | { k: 'bonk'; n: number }
  | { k: 'ffall'; team: number; n: number }
  | { k: 'fsave'; team: number; n: number; b: number }
  | { k: 'fdown'; team: number; p: number }
  | { k: 'fpass'; team: number; from: number; to: number }
  | { k: 'carry'; a: number; b: number }
  | { k: 'drop'; a: number; b: number; x: number; z: number }
  | { k: 'freeze'; n: number; d: number }
  | { k: 'cadre'; c: CadreState }
  | { k: 'cwin'; n: number; b: number }
  | { k: 'final' }
  | { k: 'surge'; id: number; name: string }
  | { k: 'left'; n: number };

export interface PlayerStats {
  water: number;
  electro: number;
  surges: number;
  hotspots: number;
  hotspotsFixed: number;
  blisters: number;
  flagSaves: number;
  flagSeconds: number;
  carries: number;
  carrySeconds: number;
  bonks: number;
  cadreWins: number;
  maxStreak: number;
  checkpoints: number;
  /** Seconds spent in a ruck shuffle burst. */
  shuffleSeconds: number;
}

/** Where the score came from. base is the literal weight x distance carried. */
export interface ScoreBreakdown {
  base: number;
  mult: number;
  cp: number;
  extra: number;
  pen: number;
}

export interface ResultRow {
  n: number;
  id: string;
  name: string;
  team: number;
  bot: boolean;
  lb: number;
  unit: Unit;
  w: number;
  score: number;
  distU: number;
  laps: number;
  place: number;
  stats: PlayerStats;
  bd: ScoreBreakdown;
}

export interface TeamResult {
  team: number;
  score: number;
  members: number;
}

export type ServerMsg =
  | { t: 'welcome'; id: string; room: string; v: number; host: boolean }
  | { t: 'lobby'; room: string; mode: Mode; bots: boolean; phase: Phase; players: LobbyPlayer[]; timeLeft: number }
  | { t: 'start'; mode: Mode; dur: number; cd: number; players: StartPlayer[]; you: number; pk: PickupInfo[] }
  | { t: 'snap'; tm: number; ps: SnapPlayer[]; fl: SnapFlag[]; pk: string; cadre: CadreState | null }
  | { t: 'ev'; e: GameEvent[] }
  | { t: 'end'; mode: Mode; rows: ResultRow[]; teams: TeamResult[]; winner: number; dur: number }
  | { t: 'err'; code: string; msg: string }
  | { t: 'pong'; c: number; h: number };

export type ClientMsg =
  | { t: 'hello'; v: number; name: string; w: number; unit: Unit; sid: string }
  | { t: 'set'; name?: string; w?: number; unit?: Unit; ready?: boolean }
  | { t: 'cfg'; mode?: Mode; bots?: boolean }
  | { t: 'go' }
  | { t: 'st'; x: number; z: number; h: number; v: number; s: number; f: number }
  | { t: 'act'; a: 'carry' | 'pass' }
  | { t: 'again' }
  | { t: 'ping'; c: number };

export function emptyStats(): PlayerStats {
  return {
    water: 0,
    electro: 0,
    surges: 0,
    hotspots: 0,
    hotspotsFixed: 0,
    shuffleSeconds: 0,
    blisters: 0,
    flagSaves: 0,
    flagSeconds: 0,
    carries: 0,
    carrySeconds: 0,
    bonks: 0,
    cadreWins: 0,
    maxStreak: 0,
    checkpoints: 0,
  };
}

export const r2 = (v: number) => Math.round(v * 100) / 100;
export const r1 = (v: number) => Math.round(v * 10) / 10;
