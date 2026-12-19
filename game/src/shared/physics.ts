// Movement and stamina model shared by bots (on the host) and the local player
// (on each client). The numbers encode the rucking lessons: weight, terrain,
// slope and pace all cost stamina; standing still recovers it. The fastest gait
// is the ruck shuffle ("sprint" in code), and it only pays in short bursts.

import {
  ACCEL,
  BLISTER_DRAIN_MUL,
  BLISTER_SPEED_MUL,
  BONK_REGEN,
  BONK_SECONDS,
  CARRIED_REGEN,
  CARRY_SPEED_MUL,
  DECEL,
  FLAG_DRAIN_MUL,
  MIN_SHUFFLE_STAMINA,
  REST_REGEN,
  SHUFFLE_DRAIN,
  SHUFFLE_FORM_MAX,
  SHUFFLE_FORM_SECONDS,
  SHUFFLE_MUL,
  STAMINA_MAX,
  TURN_RATE,
  WALK_DRAIN,
  WALK_SPEED,
} from './constants';
import { angleDelta, clamp } from './math';
import { TERRAIN, Ter, type World } from './world';

export interface Mover {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  heading: number;
  stamina: number;
  bonkT: number;
  wet: number;
  /** In a ruck shuffle burst this step. */
  sprinting: boolean;
  /** Seconds of continuous shuffle; past SHUFFLE_FORM_SECONDS form breaks down. */
  shuffleT: number;
  moving: boolean;
  speed: number;
  grade: number;
  ter: Ter;
}

export interface MoverMods {
  packLb: number;
  /** Extra load from a buddy carry (body + their pack). */
  extraLb: number;
  blister: boolean;
  flag: boolean;
  carrying: boolean;
  electro: boolean;
  frozen: boolean;
  carried: boolean;
  fixing: boolean;
}

export interface MoveIntent {
  /** World-space desired direction; length 0..1 is analog speed. */
  x: number;
  z: number;
  sprint: boolean;
}

export const noMods = (packLb: number): MoverMods => ({
  packLb,
  extraLb: 0,
  blister: false,
  flag: false,
  carrying: false,
  electro: false,
  frozen: false,
  carried: false,
  fixing: false,
});

export function makeMover(x: number, z: number, heading: number, world: World): Mover {
  return {
    x,
    z,
    y: world.groundAt(x, z),
    vx: 0,
    vz: 0,
    heading,
    stamina: STAMINA_MAX,
    bonkT: 0,
    wet: 0,
    sprinting: false,
    shuffleT: 0,
    moving: false,
    speed: 0,
    grade: 0,
    ter: world.typeAt(x, z),
  };
}

/** Stamina cost multiplier of the load on your back. 10 lb 0.75, 20 lb 1.05, 45 lb 1.8. */
export const loadFactor = (lb: number) => 0.45 + 0.03 * lb;
/** Top-speed multiplier of pack weight. 10 lb 1.015, 45 lb 0.857. */
export const weightSpeedMul = (lb: number) => clamp(1.06 - 0.0045 * lb, 0.7, 1.05);
export const MAX_SPEED = WALK_SPEED * SHUFFLE_MUL * 1.16;

/** Full-stick speed on flat trail for a pack, marching or in a ruck shuffle burst (m/s). */
export const gaitSpeed = (packLb: number, shuffle: boolean) => WALK_SPEED * (shuffle ? SHUFFLE_MUL : 1) * weightSpeedMul(packLb);

/** Shuffle drain multiplier: 1 for a short burst, climbing to SHUFFLE_FORM_MAX as form breaks down. */
export function shuffleFormMul(shuffleT: number): number {
  return 1 + (SHUFFLE_FORM_MAX - 1) * clamp((shuffleT - SHUFFLE_FORM_SECONDS) / 8, 0, 1);
}

function slopeSpeedMul(grade: number): number {
  if (grade > 0) return Math.max(0.45, 1 - 1.6 * grade);
  return Math.min(1.15, 1 - 0.6 * grade);
}

function slopeDrainMul(grade: number): number {
  if (grade > 0) return Math.min(3, 1 + 4 * grade);
  return 0.85;
}

export interface StepResult {
  /** True on the frame the mover bonked (stamina hit zero). */
  bonked: boolean;
  /** Distance actually covered this step. */
  moved: number;
}

export function stepMover(m: Mover, mods: MoverMods, intent: MoveIntent, dt: number, world: World): StepResult {
  const res: StepResult = { bonked: false, moved: 0 };
  const ter = world.typeAt(m.x, m.z);
  m.ter = ter;
  const T = TERRAIN[ter];
  const bonked = m.bonkT > 0;

  let ix = intent.x;
  let iz = intent.z;
  let mag = Math.hypot(ix, iz);
  if (mag > 1) {
    ix /= mag;
    iz /= mag;
    mag = 1;
  }
  const locked = mods.frozen || mods.carried || mods.fixing;
  if (locked) {
    ix = 0;
    iz = 0;
    mag = 0;
  }
  const dirx = mag > 1e-4 ? ix / mag : Math.sin(m.heading);
  const dirz = mag > 1e-4 ? iz / mag : Math.cos(m.heading);
  const h0 = world.heightAt(m.x, m.z);
  const grade = (world.heightAt(m.x + dirx * 1.5, m.z + dirz * 1.5) - h0) / 1.5;
  m.grade = grade;

  const canSprint = intent.sprint && !bonked && !mods.carrying && m.stamina > MIN_SHUFFLE_STAMINA && mag > 0.3;
  let target =
    gaitSpeed(mods.packLb, canSprint) *
    T.speed *
    slopeSpeedMul(grade) *
    (mods.blister ? BLISTER_SPEED_MUL : 1) *
    (mods.carrying ? CARRY_SPEED_MUL : 1) *
    (mods.flag ? 0.97 : 1) *
    (bonked ? 0.4 : 1) *
    mag;
  if (T.speed === 0) target = 0;

  // Accelerate toward desired velocity.
  const dvx = dirx * target - m.vx;
  const dvz = dirz * target - m.vz;
  const dl = Math.hypot(dvx, dvz);
  const speedNow = Math.hypot(m.vx, m.vz);
  const maxDv = (target >= speedNow ? ACCEL : DECEL) * dt;
  if (dl > maxDv && dl > 1e-6) {
    m.vx += (dvx / dl) * maxDv;
    m.vz += (dvz / dl) * maxDv;
  } else {
    m.vx += dvx;
    m.vz += dvz;
  }

  // Integrate with simple wall sliding against deep water / bounds.
  let nx = m.x + m.vx * dt;
  let nz = m.z + m.vz * dt;
  if (world.isBlocked(nx, nz)) {
    if (!world.isBlocked(nx, m.z)) {
      nz = m.z;
      m.vz *= 0.2;
    } else if (!world.isBlocked(m.x, nz)) {
      nx = m.x;
      m.vx *= 0.2;
    } else {
      nx = m.x;
      nz = m.z;
      m.vx = 0;
      m.vz = 0;
    }
  }
  res.moved = Math.hypot(nx - m.x, nz - m.z);
  m.x = nx;
  m.z = nz;
  m.y = world.groundAt(m.x, m.z);
  m.speed = Math.hypot(m.vx, m.vz);
  m.moving = m.speed > 0.6;
  m.sprinting = canSprint && m.moving;
  // Form recovers twice as fast as it slips: march a few seconds between bursts.
  m.shuffleT = m.sprinting ? m.shuffleT + dt : Math.max(0, m.shuffleT - dt * 2);

  if (m.speed > 0.3) {
    const want = Math.atan2(m.vx, m.vz);
    const d = angleDelta(m.heading, want);
    const maxTurn = TURN_RATE * dt;
    m.heading += clamp(d, -maxTurn, maxTurn);
  }

  // Stamina.
  if (bonked) {
    m.bonkT = Math.max(0, m.bonkT - dt);
    m.stamina += BONK_REGEN * dt;
  } else if (mods.carried) {
    m.stamina += CARRIED_REGEN * dt;
  } else if (mods.frozen) {
    // burpees: no recovery
  } else if (!m.moving) {
    m.stamina += REST_REGEN * dt;
  } else {
    const effort = m.sprinting ? SHUFFLE_DRAIN * shuffleFormMul(m.shuffleT) : WALK_DRAIN * clamp(m.speed / WALK_SPEED, 0.3, 1.3);
    const drain =
      effort *
      loadFactor(mods.packLb + mods.extraLb) *
      T.drain *
      slopeDrainMul(grade) *
      (mods.electro ? 0.5 : 1) *
      (mods.blister ? BLISTER_DRAIN_MUL : 1) *
      (mods.flag ? FLAG_DRAIN_MUL : 1);
    m.stamina -= drain * dt;
  }
  if (m.stamina <= 0 && !bonked) {
    m.stamina = 0;
    m.bonkT = BONK_SECONDS;
    res.bonked = true;
  }
  m.stamina = clamp(m.stamina, 0, STAMINA_MAX);

  if (T.wet) m.wet = 1;
  else m.wet = Math.max(0, m.wet - dt / 20);
  return res;
}

/** Real-world pace in minutes per mile for a world speed (trail-time scaled). */
export function paceMinPerMile(speedUnitsPerSec: number, miPerUnit: number): number {
  if (speedUnitsPerSec < 0.5) return Infinity;
  return 1 / (speedUnitsPerSec * miPerUnit);
}
