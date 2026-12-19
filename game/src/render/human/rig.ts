// Anatomical control of a MakeHuman game_engine skeleton.
//
// Rotations are given in the character's own frame (Three.js axes after glTF
// conversion): +X is the character's left, +Y up, +Z forward. They are applied
// relative to the rest pose:  local = restLocal * W^-1 * R * W,  where W is the
// bone's rest orientation in model space. A child bone's frame follows its
// parent, so "flex the knee about X" stays anatomical whatever the hip does.
import * as THREE from 'three';

export const AX = new THREE.Vector3(1, 0, 0);
export const AY = new THREE.Vector3(0, 1, 0);
export const AZ = new THREE.Vector3(0, 0, 1);

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qr = new THREE.Quaternion();
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();

interface BoneRest {
  bone: THREE.Bone;
  local: THREE.Quaternion;
  pos: THREE.Vector3;
  /** rest orientation in model space and its inverse */
  w: THREE.Quaternion;
  wi: THREE.Quaternion;
  /** rest position in model space */
  mp: THREE.Vector3;
}

export class HumanRig {
  private rest = new Map<string, BoneRest>();
  /** Rest-pose measurements used by the gait (metres, model space). */
  readonly thigh: number;
  readonly shin: number;
  readonly hipY: number;
  /** Elbow hinge axes taken from the rest pose bend (model space). */
  readonly elbowAxis: Record<'l' | 'r', THREE.Vector3>;
  /** Upper-arm abduction in the rest pose (radians, positive = away from the body). */
  readonly armRestAbd: number;
  readonly elbowRestFlex: number;

  constructor(readonly root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const m = new THREE.Matrix4();
    const s = new THREE.Vector3();
    root.traverse((o) => {
      const b = o as THREE.Bone;
      if (!b.isBone) return;
      m.multiplyMatrices(rootInv, b.matrixWorld);
      const w = new THREE.Quaternion();
      const mp = new THREE.Vector3();
      m.decompose(mp, w, s);
      this.rest.set(b.name, { bone: b, local: b.quaternion.clone(), pos: b.position.clone(), w, wi: w.clone().invert(), mp });
    });
    const p = (n: string) => this.rest.get(n)?.mp ?? new THREE.Vector3();
    this.thigh = p('thigh_l').distanceTo(p('calf_l')) || 0.42;
    this.shin = p('calf_l').distanceTo(p('foot_l')) || 0.42;
    this.hipY = p('thigh_l').y;
    const axis = (side: 'l' | 'r') => {
      const up = v1.subVectors(p('lowerarm_' + side), p('upperarm_' + side)).normalize();
      const fo = v2.subVectors(p('hand_' + side), p('lowerarm_' + side)).normalize();
      const a = new THREE.Vector3().crossVectors(up, fo);
      if (a.lengthSq() < 1e-6) return AX.clone();
      a.normalize();
      // flexing must bring the hand forward (+Z): orient the axis so that a positive
      // rotation of the upper-arm direction about it moves toward +Z
      const test = up.clone().applyAxisAngle(a, 0.3);
      if (test.z < up.z) a.negate();
      return a;
    };
    this.elbowAxis = { l: axis('l'), r: axis('r') };
    const ua = v1.subVectors(p('lowerarm_l'), p('upperarm_l')).normalize();
    this.armRestAbd = Math.atan2(ua.x, -ua.y);
    const fa = v2.subVectors(p('hand_l'), p('lowerarm_l')).normalize();
    this.elbowRestFlex = Math.acos(THREE.MathUtils.clamp(ua.dot(fa), -1, 1));
  }

  has(name: string) {
    return this.rest.has(name);
  }

  bone(name: string): THREE.Bone | undefined {
    return this.rest.get(name)?.bone;
  }

  restModelPos(name: string): THREE.Vector3 | undefined {
    return this.rest.get(name)?.mp;
  }

  /**
   * Pose a bone: rotations about model-space axes, applied in order (each pair
   * is axis, angle in radians). No pairs resets it to rest.
   */
  set(name: string, a1?: THREE.Vector3, r1 = 0, a2?: THREE.Vector3, r2 = 0, a3?: THREE.Vector3, r3 = 0) {
    const r = this.rest.get(name);
    if (!r) return;
    qr.identity();
    if (a1 && r1) qr.multiply(qa.setFromAxisAngle(a1, r1));
    if (a2 && r2) qr.multiply(qa.setFromAxisAngle(a2, r2));
    if (a3 && r3) qr.multiply(qa.setFromAxisAngle(a3, r3));
    // local = restLocal * wi * R * w
    qb.copy(r.wi).multiply(qr).multiply(r.w);
    r.bone.quaternion.copy(r.local).multiply(qb);
  }

  /** Flex / twist / abduct shorthand: x about X, y about Y, z about Z. */
  xyz(name: string, x: number, y = 0, z = 0) {
    this.set(name, AY, y, AX, x, AZ, z);
  }

  /** Offset a bone's position by a model-space vector (used for the pelvis bob / crouch). */
  offset(name: string, dx: number, dy: number, dz: number) {
    const r = this.rest.get(name);
    if (!r) return;
    const parent = r.bone.parent;
    v1.set(dx, dy, dz);
    if (parent && (parent as THREE.Bone).isBone) {
      const pr = this.rest.get(parent.name);
      if (pr) v1.applyQuaternion(pr.wi);
    }
    r.bone.position.copy(r.pos).add(v1);
  }

  resetAll() {
    for (const r of this.rest.values()) {
      r.bone.quaternion.copy(r.local);
      r.bone.position.copy(r.pos);
    }
  }
}
