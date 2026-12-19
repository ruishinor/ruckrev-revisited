// A rucker in the world. Shows the detailed Blender-built character (game/art) once its
// model has loaded, and the original low-poly figure until then (or with ?lite=1).
// Both animate the march / ruck shuffle / bonk / carry / burpee / foot-care procedurally.
import * as THREE from 'three';
import { TEAM_COLORS } from '../shared/constants';
import { angleDelta } from '../shared/math';
import { loadModel, modelNow, riderId } from './assets';
import { HumanBody } from './human/humanBody';
import type { MotionPose } from './human/motion';
import { nameTagTexture, radialTexture } from './textures';

const SKINS = ['#f1c7a3', '#e0ac85', '#c68b62', '#9c6644', '#7a4b2f', '#f6d6bd'];
const PANTS = ['#3a3f2f', '#2d3540', '#4a3d2c', '#33302d'];
const RUCK_COLORS = ['#6b6a3c', '#7d6a4b', '#3b3f34', '#1f2224'];

const matCache = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string): THREE.MeshLambertMaterial {
  let m = matCache.get(color);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, flatShading: true });
    matCache.set(color, m);
  }
  return m;
}

const SHADOW_AT = new THREE.Matrix4().makeTranslation(0, 0.04, 0);
const GLOW_AT = new THREE.Matrix4().makeTranslation(0, 0.06, 0);
const _dm = new THREE.Matrix4();

/**
 * Every rucker's soft ground shadow and glow ring, as two instanced meshes: two draw calls for
 * the whole field instead of two per rucker. Each RuckerView holds a slot; update() places
 * them all just before the frame is drawn.
 */
export class RuckerDecals {
  readonly group = new THREE.Group();
  private readonly shadows: THREE.InstancedMesh;
  private readonly glows: THREE.InstancedMesh;
  private readonly glowOpacity: THREE.InstancedBufferAttribute;
  private readonly views: (RuckerView | null)[] = [];

  constructor(private readonly capacity = 32) {
    this.group.name = 'decals';
    const shadowTex = radialTexture('rgba(0,0,0,0.5)', 'rgba(0,0,0,0)');
    this.shadows = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
      capacity,
    );
    this.shadows.renderOrder = 3;
    this.shadows.name = 'blob';
    const glowGeo = new THREE.RingGeometry(0.55, 0.75, 24).rotateX(-Math.PI / 2);
    this.glowOpacity = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    glowGeo.setAttribute('aOpacity', this.glowOpacity);
    // flat on the ground: one face in view, so one pass draws it
    const glowMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    glowMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aOpacity;\nvarying float vOpacity;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpacity = aOpacity;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vOpacity;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vOpacity;');
    };
    glowMat.customProgramCacheKey = () => 'rucker-glow';
    this.glows = new THREE.InstancedMesh(glowGeo, glowMat, capacity);
    this.glows.name = 'glow';
    this.glows.setColorAt(0, new THREE.Color('#ffd24a'));
    for (const im of [this.shadows, this.glows]) {
      im.count = 0;
      im.frustumCulled = false;
      this.group.add(im);
    }
  }

  add(view: RuckerView): number {
    let slot = this.views.indexOf(null);
    if (slot < 0) slot = this.views.push(view) - 1;
    else this.views[slot] = view;
    if (slot >= this.capacity) throw new Error('RuckerDecals is full');
    return slot;
  }

  remove(slot: number) {
    this.views[slot] = null;
  }

  /** Put every rucker's shadow and glow under it, packed: hidden ones are left out of the draw. */
  update() {
    let ns = 0;
    let ng = 0;
    for (const v of this.views) {
      const root = v?.root;
      if (!v || !root || !root.visible || !root.parent) continue;
      root.updateWorldMatrix(true, false);
      if (v.shadowShown) this.shadows.setMatrixAt(ns++, _dm.multiplyMatrices(root.matrixWorld, SHADOW_AT));
      if (v.glowOpacity > 0) {
        this.glows.setMatrixAt(ng, _dm.multiplyMatrices(root.matrixWorld, GLOW_AT));
        this.glows.setColorAt(ng, v.glowColor);
        this.glowOpacity.setX(ng++, v.glowOpacity);
      }
    }
    this.shadows.count = ns;
    this.glows.count = ng;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.glows.instanceMatrix.needsUpdate = true;
    this.glows.instanceColor!.needsUpdate = true;
    this.glowOpacity.needsUpdate = true;
  }
}

function box(w: number, h: number, d: number, color: string, y = 0, x = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export type Pose = MotionPose;

/** Animation inputs beyond speed and pose; only the detailed body uses them. */
export interface MotionExtras {
  /** 0 fresh .. 1 empty tank */
  fatigue?: number;
  /** 0..1 blister severity */
  limp?: number;
}

/**
 * One rucker: body (detailed or low-poly), name tag, ground shadow and sprint ring.
 * The API is the same whichever body is showing.
 */
export class RuckerView {
  readonly root = new THREE.Group();
  /** Parent for the team flag; it moves with the ruck of whichever body is showing. */
  readonly flagMount = new THREE.Group();
  pose: Pose = 'run';
  /** Foot strikes of the detailed body: footstep sounds and dust in step with the feet. */
  onStep: ((foot: 0 | 1, strength: number) => void) | null = null;
  private box: BoxBody | null = null;
  private human: HumanBody | null = null;
  private tag: THREE.Sprite | null = null;
  /** Read by RuckerDecals: the ground shadow shows unless this rucker is being carried. */
  shadowShown = true;
  readonly glowColor = new THREE.Color('#ffd24a');
  glowOpacity = 0;
  private readonly decalSlot: number;
  private load: number;
  private lastHeading = Number.NaN;
  private turn = 0;
  private disposed = false;

  constructor(
    public name: string,
    public team: number,
    readonly skin: number,
    readonly packLb: number,
    showTag: boolean,
    tagSub: string,
    private readonly decals: RuckerDecals,
  ) {
    this.load = Math.min(1, packLb / 45);
    this.decalSlot = decals.add(this);
    const id = riderId(skin);
    if (!this.useHuman(id)) {
      this.box = new BoxBody(team, skin, packLb);
      this.root.add(this.box.body);
      this.mountFlag(this.box.flagSocket, false);
      void Promise.all([loadModel(id), loadModel('gear')]).then(() => {
        if (!this.disposed) this.useHuman(id);
      });
    }
    if (showTag) this.setTag(name, tagSub);
  }

  /** True once the detailed model is showing. */
  get detailed(): boolean {
    return this.human !== null;
  }

  private useHuman(id: string): boolean {
    if (!modelNow(id) || !modelNow('gear')) return false;
    const h = HumanBody.create(id, this.team, this.packLb);
    if (!h) return false;
    if (this.box) {
      this.root.remove(this.box.body);
      this.box.dispose();
      this.box = null;
    }
    this.human = h;
    this.root.add(h.model);
    h.motion.onStep = (foot, strength) => this.onStep?.(foot, strength);
    this.mountFlag(h.flagSocket, true);
    return true;
  }

  private mountFlag(socket: THREE.Object3D, trailing: boolean) {
    socket.add(this.flagMount);
    this.flagMount.position.set(0, 0, 0);
    // detailed ruck: the cloth streams back at 45°, so the chase camera still sees it face-on enough
    this.flagMount.rotation.set(0, trailing ? Math.PI / 4 : 0, 0);
  }

  setTag(name: string, sub: string) {
    if (this.tag) {
      this.root.remove(this.tag);
      (this.tag.material as THREE.SpriteMaterial).map?.dispose();
    }
    const { tex, aspect } = nameTagTexture(name, TEAM_COLORS[this.team] ?? '#fff', sub);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
    const h = 0.62;
    sp.scale.set(h * aspect, h, 1);
    sp.position.y = 2.55;
    sp.renderOrder = 10;
    sp.name = 'tag';
    this.tag = sp;
    this.root.add(sp);
  }

  setGlow(color: string | null, opacity: number) {
    if (color) this.glowColor.set(color);
    this.glowOpacity = opacity;
  }

  /** Hand-to-mouth sip, layered over whatever the body is doing (detailed body only). */
  drink() {
    this.human?.motion.drink();
  }

  /**
   * Advance animation. Call after placing root (position, and heading in rotation.y).
   * speed in world units per second; grade is rise over run along the heading.
   */
  animate(dt: number, speed: number, sprint: boolean, pose: Pose, grade: number, extra?: MotionExtras) {
    this.pose = pose;
    if (pose === 'carried') this.lastHeading = Number.NaN;
    else if (dt > 0) {
      const h = this.root.rotation.y;
      const d = Number.isNaN(this.lastHeading) ? 0 : angleDelta(this.lastHeading, h);
      const rate = Math.max(-4, Math.min(4, d / dt));
      this.turn += (rate - this.turn) * Math.min(1, dt * 8);
      this.lastHeading = h;
    }
    if (this.human) {
      this.human.update({ dt, speed, sprint, pose, grade, load: this.load, fatigue: extra?.fatigue ?? 0, limp: extra?.limp ?? 0, turn: this.turn });
    } else this.box?.animate(dt, speed, sprint, pose, grade);
    this.shadowShown = pose !== 'carried';
  }

  /** Put a carried teammate across this rucker's shoulders. Call after this view's animate(). */
  placeRider(rider: RuckerView, dt: number) {
    if (this.human && rider.human) this.human.placeRider(rider.human, this.root, rider.root);
    else {
      const h = this.root.rotation.y;
      const p = this.root.position;
      rider.root.position.set(p.x + Math.cos(h) * 0.95, p.y + 1.62, p.z - Math.sin(h) * 0.95);
      rider.root.rotation.set(0, h, Math.PI / 2);
    }
    rider.animate(dt, 0, false, 'carried', 0);
  }

  dispose() {
    this.disposed = true;
    this.decals.remove(this.decalSlot);
    this.box?.dispose();
    (this.tag?.material as THREE.SpriteMaterial | undefined)?.map?.dispose();
  }
}

/** The original low-poly figure: shown until the detailed model loads, or with ?lite=1. */
class BoxBody {
  readonly body = new THREE.Group();
  private torso = new THREE.Group();
  private head: THREE.Mesh;
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private foreL = new THREE.Group();
  private foreR = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private shinL = new THREE.Group();
  private shinR = new THREE.Group();
  readonly ruck: THREE.Group;
  /** Flag pole socket on top of the ruck. */
  readonly flagSocket = new THREE.Group();
  private phase = Math.random() * 10;
  pose: Pose = 'run';
  private poseT = 0;

  constructor(team: number, skin: number, packLb: number) {
    const shirt = TEAM_COLORS[team] ?? TEAM_COLORS[0];
    const shirtDark = team === 1 ? '#1c4f93' : '#8f1e16';
    const skinC = SKINS[skin % SKINS.length];
    const pants = PANTS[skin % PANTS.length];
    // legs
    for (const [leg, shin, x] of [
      [this.legL, this.shinL, -0.11],
      [this.legR, this.shinR, 0.11],
    ] as const) {
      leg.position.set(x, 0.92, 0);
      leg.add(box(0.15, 0.44, 0.17, pants, -0.22));
      shin.position.set(0, -0.44, 0);
      shin.add(box(0.13, 0.42, 0.14, pants, -0.21));
      shin.add(box(0.15, 0.1, 0.3, '#1d1d1b', -0.44, 0, 0.05));
      leg.add(shin);
      this.body.add(leg);
    }
    this.body.add(box(0.38, 0.2, 0.25, pants, 0.98));
    // torso group pivots at hips so it can lean
    this.torso.position.set(0, 1.02, 0);
    this.body.add(this.torso);
    this.torso.add(box(0.46, 0.56, 0.28, shirt, 0.3));
    this.torso.add(box(0.47, 0.1, 0.29, shirtDark, 0.04));
    this.head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), mat(skinC));
    this.head.position.set(0, 0.76, 0.02);
    this.head.castShadow = true;
    this.torso.add(this.head);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(shirtDark));
    cap.position.set(0, 0.79, 0.02);
    this.torso.add(cap);
    this.torso.add(box(0.3, 0.03, 0.14, shirtDark, 0.79, 0, 0.16));
    // ruck sized by weight
    const rh = 0.46 + packLb * 0.004;
    const rd = 0.2 + packLb * 0.0026;
    this.ruck = new THREE.Group();
    const ruckColor = RUCK_COLORS[packLb >= 40 ? 3 : packLb >= 28 ? 2 : packLb >= 18 ? 1 : 0];
    this.ruck.add(box(0.44, rh, rd, ruckColor, 0, 0, 0));
    this.ruck.add(box(0.46, 0.08, rd + 0.02, '#2b2b26', rh / 2 - 0.02, 0, 0));
    this.ruck.add(box(0.36, rh * 0.42, 0.06, ruckColor, -rh * 0.12, 0, -rd / 2 - 0.03));
    const patch = box(0.13, 0.13, 0.02, '#b3241c', rh * 0.18, 0, -rd / 2 - 0.065);
    this.ruck.add(patch);
    this.ruck.position.set(0, 0.36, -0.14 - rd / 2);
    this.torso.add(this.ruck);
    // straps
    for (const x of [-0.14, 0.14]) this.torso.add(box(0.06, 0.5, 0.3, '#262622', 0.32, x, 0.005));
    this.flagSocket.position.set(0.16, rh / 2 + 0.05, 0);
    this.ruck.add(this.flagSocket);
    // arms
    for (const [arm, fore, x] of [
      [this.armL, this.foreL, -0.3],
      [this.armR, this.foreR, 0.3],
    ] as const) {
      arm.position.set(x, 0.52, 0);
      arm.add(box(0.12, 0.3, 0.13, shirt, -0.14));
      fore.position.set(0, -0.29, 0);
      fore.add(box(0.11, 0.27, 0.11, skinC, -0.13));
      arm.add(fore);
      this.torso.add(arm);
    }
  }

  /** Advance animation. speed in u/s; sprint boolean; dt seconds. */
  animate(dt: number, speed: number, sprint: boolean, pose: Pose, groundTilt: number) {
    this.poseT = pose === this.pose ? this.poseT : 0;
    this.pose = pose;
    this.poseT += dt;
    const sp = Math.min(speed, 4);
    // march ~130 steps/min, ruck shuffle ~175: short, quick, low steps (never a run)
    if (sp > 0.12) this.phase += dt * Math.PI * (sprint ? 2.9 : 1.45 + 0.42 * sp);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    let amp = Math.min(1, sp / 1.9) * (sprint ? 0.55 : 0.6);
    let lean = 0.12 + (sprint ? 0.08 : 0.03) + groundTilt * 0.3;
    let bob = Math.abs(s) * (sprint ? 0.035 : 0.025) * Math.min(1, sp / 1.5);
    let bodyY = 0;
    let armsUp = 0;
    let kneel = 0;
    let headDown = 0;
    this.body.rotation.set(0, 0, 0);
    switch (pose) {
      case 'bonk':
        amp *= 0.5;
        lean = 0.55;
        headDown = 0.5;
        break;
      case 'carry':
        amp *= 0.75;
        lean = 0.32;
        armsUp = 1;
        break;
      case 'carried':
        amp = 0;
        bob = 0;
        lean = 0;
        break;
      case 'fix': {
        amp = 0;
        kneel = 1;
        lean = 0.55;
        headDown = 0.6;
        break;
      }
      case 'burpee': {
        amp = 0;
        const k = (this.poseT * 1.2) % 1;
        // squat -> plank -> squat -> jump
        if (k < 0.25) bodyY = -0.45 * (k / 0.25);
        else if (k < 0.5) {
          bodyY = -0.55;
          lean = 1.35;
        } else if (k < 0.75) bodyY = -0.45 * (1 - (k - 0.5) / 0.25);
        else bodyY = Math.sin(((k - 0.75) / 0.25) * Math.PI) * 0.35;
        if (k > 0.25 && k < 0.5) armsUp = -0.6;
        if (k > 0.75) armsUp = 1;
        break;
      }
    }
    this.legL.rotation.x = s * amp * 0.9;
    this.legR.rotation.x = -s * amp * 0.9;
    this.shinL.rotation.x = -Math.max(0, c) * amp * 1.1 - kneel * 1.5;
    this.shinR.rotation.x = -Math.max(0, -c) * amp * 1.1;
    if (kneel) {
      this.legL.rotation.x = -1.4;
      this.legR.rotation.x = 0.2;
      this.shinR.rotation.x = -1.6;
      bodyY = -0.42;
    }
    if (pose === 'carried') {
      this.legL.rotation.x = 0.2;
      this.legR.rotation.x = -0.1;
    }
    this.torso.rotation.x = lean;
    this.head.rotation.x = headDown;
    const armSwing = amp * 0.85;
    if (armsUp > 0) {
      this.armL.rotation.x = -2.6 * armsUp;
      this.armR.rotation.x = -2.6 * armsUp;
      this.foreL.rotation.x = -0.6;
      this.foreR.rotation.x = -0.6;
    } else if (armsUp < 0) {
      this.armL.rotation.x = -1.6;
      this.armR.rotation.x = -1.6;
      this.foreL.rotation.x = 0;
      this.foreR.rotation.x = 0;
    } else if (kneel) {
      this.armL.rotation.x = -0.9;
      this.armR.rotation.x = -0.6;
      this.foreL.rotation.x = -0.5;
      this.foreR.rotation.x = -0.7;
    } else {
      this.armL.rotation.x = -s * armSwing;
      this.armR.rotation.x = s * armSwing;
      this.foreL.rotation.x = -0.5 - Math.max(0, -s) * armSwing * 0.6;
      this.foreR.rotation.x = -0.5 - Math.max(0, s) * armSwing * 0.6;
    }
    if (pose === 'bonk') {
      this.armL.rotation.x = 0.15;
      this.armR.rotation.x = 0.1;
      this.foreL.rotation.x = -0.1;
      this.foreR.rotation.x = -0.1;
    }
    this.body.position.y = bob + bodyY;
  }

  dispose() {
    this.body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}
