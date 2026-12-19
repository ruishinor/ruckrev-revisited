// Procedural motion for ruckers: a data-driven gait (loaded march and ruck
// shuffle stride tables from typical human joint-angle curves) plus blended poses.
//
// Rucking is walking under load, never running (art/STYLE.md, section 5): the
// march is a brisk heel-strike walk at ~130 steps/min; the ruck shuffle is short,
// quick, low steps at ~175/min with a midfoot landing and the swing foot kept low.
// Feet track under the hips, not out at the rest pose's A-stance.
//
// Everything is driven by game state, not baked clips, so stride length and
// cadence follow the real speed, heavier packs lean further forward, slopes
// tilt the body, a blister becomes a limp and low stamina slumps the head.
import { AX, AY, AZ, type HumanRig } from './rig';

const D = Math.PI / 180;

export type MotionPose = 'run' | 'bonk' | 'carry' | 'carried' | 'fix' | 'burpee' | 'celebrate' | 'idle';

export interface MotionInput {
  dt: number;
  /** ground speed, m/s (1 world unit = 1 m visually) */
  speed: number;
  sprint: boolean;
  pose: MotionPose;
  /** rise over run along the direction of travel, positive uphill */
  grade: number;
  /** pack load 0..1 (45 lb / 20 kg = 1) */
  load: number;
  /** 0 fresh .. 1 empty tank */
  fatigue: number;
  /** 0..1 blister severity */
  limp: number;
  /** heading rate, rad/s, positive turning left */
  turn: number;
}

// Stride tables: 10 samples per stride, phase 0 = this leg's foot strike. Degrees.
// hip: + flexion (thigh forward); knee: + flexion; ankle: + dorsiflexion (toes up).
// Loaded march: a brisk walk, heel strike, a little extra knee bend under the pack.
const MARCH = {
  hip: [24, 19, 11, 3, -5, -9, -5, 9, 22, 27],
  knee: [6, 18, 16, 9, 6, 11, 38, 58, 42, 12],
  ankle: [0, -6, 3, 8, 10, 4, -14, -10, -1, 2],
};
// Ruck shuffle: short, quick, low steps. Midfoot landing, barely any flight, and
// the swing foot stays low: the knee bends ~70 deg at most where a run passes 100.
const SHUFFLE = {
  hip: [20, 14, 7, 0, -7, -11, -3, 12, 21, 23],
  knee: [16, 30, 33, 24, 17, 30, 56, 68, 50, 26],
  ankle: [3, 12, 15, 9, -9, -16, -4, 6, 8, 5],
};
/** Half the step width: feet land ~15 cm apart, under the body (a loaded walk widens it a little). */
const STEP_HALF_WIDTH = 0.075;

/** Periodic Catmull-Rom through evenly spaced samples. */
function curve(t: readonly number[], p: number): number {
  const n = t.length;
  const x = (((p % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const f = x - i;
  const p0 = t[(i - 1 + n) % n];
  const p1 = t[i % n];
  const p2 = t[(i + 1) % n];
  const p3 = t[(i + 2) % n];
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const approach = (v: number, target: number, rate: number) => v + (target - v) * Math.min(1, rate);

/** Semantic joint state in degrees (and metres for the pelvis offset). */
class Joints {
  pelvis = [0, 0, 0]; // pitch (anterior tilt +), yaw (+ left), roll (+ lean right)
  off = [0, 0, 0];
  spine = [0, 0, 0]; // total flex, yaw, lateral; distributed over three bones
  neck = 0;
  head = [0, 0, 0];
  clav = [0, 0]; // elevation l, r
  sh = [0, 0, 0, 0, 0, 0]; // flex l, abd l, twist l, flex r, abd r, twist r
  elbow = [0, 0];
  wrist = [0, 0];
  hip = [0, 0, 0, 0]; // flex l, abd l, flex r, abd r
  knee = [0, 0];
  ankle = [0, 0];
  toe = [0, 0];

  copy(o: Joints) {
    for (const k of KEYS) {
      const a = this[k];
      const b = o[k];
      if (typeof a === 'number') (this as unknown as Record<string, number>)[k] = b as number;
      else for (let i = 0; i < (a as number[]).length; i++) (a as number[])[i] = (b as number[])[i];
    }
    return this;
  }

  mix(o: Joints, w: number, only?: readonly Key[]) {
    if (w <= 0) return this;
    for (const k of only ?? KEYS) {
      const a = this[k];
      const b = o[k];
      if (typeof a === 'number') (this as unknown as Record<string, number>)[k] = lerp(a, b as number, w);
      else for (let i = 0; i < (a as number[]).length; i++) (a as number[])[i] = lerp((a as number[])[i], (b as number[])[i], w);
    }
    return this;
  }
}
type Key = Exclude<keyof Joints, 'copy' | 'mix'>;
const KEYS: readonly Key[] = ['pelvis', 'off', 'spine', 'neck', 'head', 'clav', 'sh', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'toe'];
const UPPER: readonly Key[] = ['spine', 'neck', 'head', 'clav', 'sh', 'elbow', 'wrist'];

const POSES: MotionPose[] = ['bonk', 'carry', 'carried', 'fix', 'burpee', 'celebrate'];

export class MotionDriver {
  phase = Math.random();
  private t = Math.random() * 10;
  private shufW = 0;
  private moveW = 0;
  /** Hip abduction that brings the feet in from the rest A-stance to under the hips (deg, outward +). */
  private footIn = 0;
  private bank = 0;
  private lean = 0;
  private breath = 0;
  private exert = 0;
  private poseW: Record<string, number> = {};
  private poseT: Record<string, number> = {};
  private drinkT = -1;
  private g = new Joints();
  private p = new Joints();
  private out = new Joints();
  /** last foot strikes, for footstep sounds / dust */
  onStep: ((foot: 0 | 1, strength: number) => void) | null = null;
  private lastHalf = 0;

  constructor(private rig: HumanRig) {
    const hipP = rig.restModelPos('thigh_l');
    const footP = rig.restModelPos('foot_l');
    if (hipP && footP && hipP.y > footP.y) {
      const drop = hipP.y - footP.y;
      const restAbd = Math.atan2(footP.x - hipP.x, drop); // MakeHuman rests at ~5.7 deg outward
      const want = Math.atan2(STEP_HALF_WIDTH - Math.abs(hipP.x), drop);
      this.footIn = (want - restAbd) / D;
    }
    for (const k of POSES) {
      this.poseW[k] = 0;
      this.poseT[k] = 0;
    }
  }

  /** Quick hand-to-mouth gesture layered over whatever the body is doing. */
  drink() {
    this.drinkT = 0;
  }

  update(i: MotionInput) {
    const dt = Math.min(i.dt, 0.1);
    this.t += dt;
    const v = Math.max(0, i.speed);
    this.shufW = approach(this.shufW, i.sprint && v > 1.2 ? 1 : 0, dt * 5);
    this.moveW = approach(this.moveW, smooth(0.15, 0.9, v), dt * 8);
    this.exert = approach(this.exert, i.sprint ? 1 : v > 1.2 ? 0.45 : 0.1, dt * 0.4);
    const shuf = this.shufW;
    const mw = this.moveW;

    // cadence: a march at ~107-134 steps/min by speed, the shuffle at ~175-180
    const fMarch = clamp(1.45 + 0.42 * v, 1.5, 2.45);
    const fShuffle = clamp(2.7 + 0.12 * v, 2.75, 3.1);
    const fStep = lerp(fMarch, fShuffle, shuf);
    const pR = (this.phase + 0.5) % 1;
    const rStance = pR < 0.4 ? 1 : 0;
    const limpRate = 1 + i.limp * 0.45 * rStance;
    if (v > 0.12) this.phase = (this.phase + (dt * fStep * limpRate) / 2) % 1;
    const half = this.phase < 0.5 ? 0 : 1;
    if (half !== this.lastHalf && v > 0.5) this.onStep?.(half as 0 | 1, clamp(v / 2.7, 0.2, 1));
    this.lastHalf = half;

    // the shuffle's steps are shorter than the march's (~0.77 m vs ~0.83 m): quick and low
    const stepLen = v / fStep;
    const kMarch = clamp(stepLen / 0.72, 0, 1.25);
    const kShuf = clamp(stepLen / 0.76, 0.6, 1.15);
    const g = this.g;
    const legAngles = (p: number) => {
      const mHip = curve(MARCH.hip, p) * kMarch;
      const mKnee = curve(MARCH.knee, p) * kMarch;
      const mAnk = curve(MARCH.ankle, p) * kMarch;
      const sHip = curve(SHUFFLE.hip, p) * kShuf;
      const sKnee = curve(SHUFFLE.knee, p) * kShuf;
      const sAnk = curve(SHUFFLE.ankle, p) * kShuf;
      return [lerp(mHip, sHip, shuf) * mw + 2, lerp(mKnee, sKnee, shuf) * mw + 5 + i.load * 4, lerp(mAnk, sAnk, shuf) * mw + 2];
    };
    const [hl, kl, al] = legAngles(this.phase);
    const [hr, kr, ar] = legAngles(pR);
    g.hip[0] = hl;
    g.hip[2] = hr;
    g.hip[1] = this.footIn;
    g.hip[3] = this.footIn;
    g.knee[0] = kl;
    g.knee[1] = kr * (1 - i.limp * 0.25);
    g.ankle[0] = al;
    g.ankle[1] = ar;
    g.toe[0] = g.toe[1] = 0;

    // arms swing opposite to the legs: relaxed on the march, compact and bent in the shuffle
    const amp = lerp(15 * Math.min(kMarch, 1.1), 24, shuf) * mw * (1 - 0.45 * i.fatigue);
    const c = Math.cos(2 * Math.PI * this.phase);
    const adduct = -(this.rig.armRestAbd / D - 9 + shuf * 2);
    g.sh[0] = -amp * c + shuf * 4;
    g.sh[1] = adduct;
    g.sh[2] = 0;
    g.sh[3] = amp * c + shuf * 4;
    g.sh[4] = adduct;
    g.sh[5] = 0;
    const elbowBase = lerp(22, 78, shuf) - this.rig.elbowRestFlex / D;
    g.elbow[0] = elbowBase + Math.max(0, -c) * amp * 0.35;
    g.elbow[1] = elbowBase + Math.max(0, c) * amp * 0.35;
    g.wrist[0] = g.wrist[1] = 6;
    g.clav[0] = g.clav[1] = shuf * 2 - i.fatigue * 4;

    // pelvis and trunk: lean from the ankles under the pack (~5 deg light, ~11 deg at 45 lb)
    const yawAmp = lerp(5, 6, shuf) * mw;
    g.pelvis[0] = shuf * 3 + i.load * 3;
    g.pelvis[1] = -yawAmp * c;
    this.bank = approach(this.bank, clamp(-i.turn * v * 1.4, -14, 14), dt * 5);
    g.pelvis[2] = this.bank + i.limp * 5 * rStance;
    const leanTarget = lerp(3, 7, shuf) * mw + i.load * 8 + clamp(i.grade, -0.3, 0.45) * 34 + i.fatigue * 7;
    this.lean = approach(this.lean, leanTarget, dt * 4);
    this.breath += dt * lerp(1.6, 5.5, this.exert);
    g.spine[0] = this.lean + Math.sin(this.breath) * lerp(0.8, 2.2, this.exert);
    g.spine[1] = yawAmp * 0.7 * c;
    g.spine[2] = -this.bank * 0.3;
    g.neck = -this.lean * 0.45;
    g.head[0] = -this.lean * 0.3 + i.fatigue * 13;
    g.head[1] = -g.spine[1] * 0.5;
    g.head[2] = 0;

    // keep the stance foot on the ground (closed-form leg kinematics); the shuffle has
    // only a small lift, never a running flight phase
    const drop = (h: number, k: number) => this.rig.thigh + this.rig.shin - (this.rig.thigh * Math.cos(h * D) + this.rig.shin * Math.cos((h - k) * D));
    const ground = -Math.min(drop(hl, kl), drop(hr, kr));
    const marchBob = -0.022 * Math.cos(4 * Math.PI * this.phase);
    const shufBob = 0.026 * Math.max(0, Math.cos(4 * Math.PI * (this.phase - 0.38)));
    g.off[0] = 0;
    g.off[1] = lerp(ground + marchBob * mw, ground * 0.85 + shufBob * mw, shuf);
    g.off[2] = 0;

    // ---- poses -------------------------------------------------------------
    const out = this.out.copy(g);
    for (const k of POSES) {
      const on = i.pose === k;
      this.poseW[k] = approach(this.poseW[k], on ? 1 : 0, dt * (on ? 7 : 5));
      this.poseT[k] = on ? this.poseT[k] + dt : 0;
      const w = this.poseW[k];
      if (w < 0.002) continue;
      const P = this.p.copy(g);
      const only = this.buildPose(k, P, this.poseT[k], i);
      out.mix(P, w, only);
    }
    if (this.drinkT >= 0) {
      this.drinkT += dt;
      const d = this.drinkT / 1.15;
      if (d >= 1) this.drinkT = -1;
      else {
        const w = Math.sin(Math.PI * d) ** 0.6;
        const P = this.p.copy(out);
        P.sh[3] = 92;
        P.sh[4] = -8;
        P.elbow[1] = 128 - this.rig.elbowRestFlex / D;
        P.wrist[1] = 25;
        P.head[0] = -16;
        out.mix(P, w, ['sh', 'elbow', 'wrist', 'head']);
      }
    }
    this.apply(out);
  }

  /** Fill P with the target pose; return which joints it drives (undefined = all). */
  private buildPose(k: MotionPose, P: Joints, t: number, i: MotionInput): readonly Key[] | undefined {
    const restAbd = this.rig.armRestAbd / D;
    const restElbow = this.rig.elbowRestFlex / D;
    switch (k) {
      case 'bonk': {
        // hands on knees, heaving
        const heave = Math.sin(t * 7.5) * 2.5;
        P.spine = [42 + heave, 0, 0];
        P.neck = -14;
        P.head = [-12, 0, 0];
        P.sh = [58, -(restAbd - 13), 0, 58, -(restAbd - 13), 0];
        P.elbow = [6 - restElbow, 6 - restElbow];
        P.clav = [6, 6];
        if (i.speed < 0.4) {
          P.hip = [38, 4, 38, 4];
          P.knee = [24, 24];
          P.ankle = [14, 14];
          P.pelvis = [8, 0, 0];
          P.off = [0, -0.07, 0];
          return undefined;
        }
        return UPPER;
      }
      case 'carry': {
        // fireman's carry: right arm over the casualty's legs, left arm free
        P.spine = [Math.max(P.spine[0], 16) + 4, P.spine[1] * 0.5, 0];
        P.neck = -10;
        P.head = [-6, 0, 0];
        // right arm forward and folded back over the casualty's thighs
        P.sh[3] = 84;
        P.sh[4] = -(restAbd - 28);
        P.elbow[1] = 118 - restElbow;
        P.sh[0] = P.sh[0] * 0.6 + 20;
        P.elbow[0] = 70 - restElbow;
        P.clav = [8, 10];
        return UPPER;
      }
      case 'carried': {
        // draped across the carrier's shoulders: limp, legs folded, arms hanging
        P.pelvis = [0, 0, 0];
        P.off = [0, 0, 0];
        // waist on the shoulders: torso and arms hang down one side, legs down the other
        P.spine = [40, 0, 0];
        P.neck = 22;
        P.head = [14, 0, 0];
        P.sh = [95, -(restAbd - 14), 0, 95, -(restAbd - 14), 0];
        P.elbow = [12 - restElbow, 16 - restElbow];
        P.hip = [100, 4, 94, 4];
        P.knee = [42, 50];
        P.ankle = [-20, -20];
        P.clav = [0, 0];
        return undefined;
      }
      case 'fix': {
        // kneel on the right knee, left foot forward, taping the left foot
        const tape = Math.sin(t * 9) * 9;
        P.pelvis = [6, 0, 0];
        P.off = [0, -(this.rig.thigh + this.rig.shin) * 0.55, 0.05];
        P.hip = [92, 6, -4, 4];
        P.knee = [102, 118];
        P.ankle = [8, -38];
        P.toe = [0, 40];
        P.spine = [36, -6, 0];
        P.neck = 12;
        P.head = [16, 0, 0];
        P.sh = [62, -(restAbd - 16), 0, 66 + tape * 0.4, -(restAbd - 20), 0];
        P.elbow = [36 - restElbow, 44 + tape - restElbow];
        P.clav = [4, 4];
        return undefined;
      }
      case 'burpee': {
        // squat -> plank -> squat -> jump, 1.2 reps per second (matches the 3 s penalty)
        const u = (t * 1.2) % 1;
        const L = this.rig.thigh + this.rig.shin;
        const squat = (s: number) => {
          P.hip = [100 * s, 6, 100 * s, 6];
          P.knee = [118 * s, 118 * s];
          P.ankle = [26 * s, 26 * s];
          P.spine = [30 * s, 0, 0];
          P.sh = [70 * s, -(restAbd - 10), 0, 70 * s, -(restAbd - 10), 0];
          P.elbow = [10 - restElbow, 10 - restElbow];
          P.off = [0, -L * 0.48 * s, 0];
          P.pelvis = [0, 0, 0];
          P.head = [-8 * s, 0, 0];
          P.neck = -10 * s;
        };
        if (u < 0.25) squat(u / 0.25);
        else if (u < 0.5) {
          // plank: body pitched forward, arms straight down to the ground
          squat(1 - (u - 0.25) / 0.25);
          const pl = Math.sin(((u - 0.25) / 0.25) * Math.PI);
          P.pelvis = [80 * pl, 0, 0];
          P.off = [0, -L * (0.48 + 0.2 * pl), 0.3 * pl];
          P.sh = [80 + 10 * pl, -(restAbd - 8), 0, 80 + 10 * pl, -(restAbd - 8), 0];
          P.hip = [100 * (1 - pl), 4, 100 * (1 - pl), 4];
          P.knee = [118 * (1 - pl), 118 * (1 - pl)];
          P.ankle = [-20 * pl, -20 * pl];
          P.neck = -30 * pl;
        } else if (u < 0.75) squat(1 - (u - 0.5) / 0.25 + 0.0001);
        else {
          const j = Math.sin(((u - 0.75) / 0.25) * Math.PI);
          squat(0);
          P.off = [0, 0.22 * j, 0];
          P.sh = [150 * j + 10, -(restAbd - 6), 0, 150 * j + 10, -(restAbd - 6), 0];
          P.ankle = [-22 * j, -22 * j];
        }
        return undefined;
      }
      case 'celebrate': {
        const hop = Math.abs(Math.sin(t * 5.5));
        P.off = [0, 0.1 * hop - 0.03, 0];
        P.sh = [150, 28 - restAbd, 0, 150, 28 - restAbd, 0];
        P.elbow = [14 - restElbow, 14 - restElbow];
        P.head = [-14, 0, 0];
        P.neck = -6;
        P.spine = [-4, 0, 0];
        P.hip = [8 + 10 * (1 - hop), 3, 8 + 10 * (1 - hop), 3];
        P.knee = [16 * (1 - hop) + 4, 16 * (1 - hop) + 4];
        P.ankle = [-14 * hop, -14 * hop];
        P.pelvis = [0, 0, 0];
        return undefined;
      }
      default:
        return undefined;
    }
  }

  private apply(j: Joints) {
    const r = this.rig;
    r.set('pelvis', AY, j.pelvis[1] * D, AX, j.pelvis[0] * D, AZ, j.pelvis[2] * D);
    r.offset('pelvis', j.off[0], j.off[1], j.off[2]);
    const [sf, sy, sl] = j.spine;
    r.set('spine_01', AY, sy * 0.25 * D, AX, sf * 0.25 * D, AZ, sl * 0.3 * D);
    r.set('spine_02', AY, sy * 0.35 * D, AX, sf * 0.35 * D, AZ, sl * 0.35 * D);
    r.set('spine_03', AY, sy * 0.4 * D, AX, sf * 0.4 * D, AZ, sl * 0.35 * D);
    r.set('neck_01', AX, j.neck * D);
    r.set('head', AY, j.head[1] * D, AX, j.head[0] * D, AZ, j.head[2] * D);
    r.set('clavicle_l', AZ, j.clav[0] * D);
    r.set('clavicle_r', AZ, -j.clav[1] * D);
    // shoulders: twist, then flex (about X; arm forward = negative), then abduction (about Z)
    r.set('upperarm_l', AY, j.sh[2] * D, AX, -j.sh[0] * D, AZ, j.sh[1] * D);
    r.set('upperarm_r', AY, -j.sh[5] * D, AX, -j.sh[3] * D, AZ, -j.sh[4] * D);
    r.set('lowerarm_l', r.elbowAxis.l, j.elbow[0] * D);
    r.set('lowerarm_r', r.elbowAxis.r, j.elbow[1] * D);
    r.set('hand_l', r.elbowAxis.l, j.wrist[0] * D);
    r.set('hand_r', r.elbowAxis.r, j.wrist[1] * D);
    r.set('thigh_l', AX, -j.hip[0] * D, AZ, j.hip[1] * D);
    r.set('thigh_r', AX, -j.hip[2] * D, AZ, -j.hip[3] * D);
    r.set('calf_l', AX, j.knee[0] * D);
    r.set('calf_r', AX, j.knee[1] * D);
    // counter-roll the feet by the hip abduction so the soles stay flat on the ground
    r.set('foot_l', AX, -j.ankle[0] * D, AZ, -j.hip[1] * D);
    r.set('foot_r', AX, -j.ankle[1] * D, AZ, j.hip[3] * D);
    r.set('ball_l', AX, -j.toe[0] * D);
    r.set('ball_r', AX, -j.toe[1] * D);
    // relaxed loose fists
    for (const side of ['l', 'r'] as const) {
      const ax = r.elbowAxis[side];
      for (const f of ['index', 'middle', 'ring', 'pinky']) {
        r.set(`${f}_01_${side}`, ax, 28 * D);
        r.set(`${f}_02_${side}`, ax, 50 * D);
        r.set(`${f}_03_${side}`, ax, 34 * D);
      }
      r.set(`thumb_02_${side}`, ax, 12 * D);
    }
  }
}
