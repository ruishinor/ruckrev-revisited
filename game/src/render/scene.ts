// Renderer, lights, camera rig and adaptive resolution.
import * as THREE from 'three';
import { angleDelta, clamp } from '../shared/math';
import { WALK_SPEED } from '../shared/constants';
import type { World } from '../shared/world';
import { Fx } from './props';
import { RuckerDecals } from './rucker';
import { FOG_COLOR, SUN_DIR, WorldView } from './worldView';

export type Quality = 'high' | 'low';

export function detectQuality(): Quality {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  return coarse || small ? 'low' : 'high';
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly worldView: WorldView;
  readonly fx = new Fx();
  /** Ground shadows and glow rings of every rucker on the field. */
  readonly decals = new RuckerDecals();
  readonly sun: THREE.DirectionalLight;
  readonly dynamic = new THREE.Group();
  quality: Quality;
  camYaw = 0;
  camPitch = 0.32;
  camDist = 6.4;
  /** Dev-only camera override for screenshots, in metres relative to the followed runner. */
  debugCam: { fwd: number; side: number; up: number; lookUp: number; lookFwd: number } | null = null;
  private manualT = 0;
  private shakeT = 0;
  private shakeAmp = 0;
  fov = 62;
  fovTarget = 62;
  reduceMotion = false;
  private maxRatio: number;
  private ratio: number;
  private frameTimes: number[] = [];
  private adaptT = 0;
  private camPos = new THREE.Vector3();
  private lookPos = new THREE.Vector3();
  private initialized = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private world: World,
    quality: Quality,
  ) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance' });
    this.maxRatio = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.5);
    this.ratio = this.maxRatio;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1400);
    this.scene.fog = new THREE.Fog(FOG_COLOR, 110, 520);
    this.scene.background = FOG_COLOR.clone();
    const hemi = new THREE.HemisphereLight('#cfe3ff', '#6b5a3a', 1.35);
    this.scene.add(hemi);
    // soft sky fill from opposite the low sun, so the shaded side of the ruckers (the side
    // the chase camera sees when they run into the sun) keeps its colour instead of going black
    const fill = new THREE.DirectionalLight('#b9cbe6', 0.85);
    fill.position.set(-SUN_DIR.x, 0.55, -SUN_DIR.z);
    this.scene.add(fill);
    this.sun = new THREE.DirectionalLight('#ffe0b5', 2.6);
    this.sun.position.copy(SUN_DIR).multiplyScalar(80);
    if (quality === 'high') {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(2048, 2048);
      const sc = this.sun.shadow.camera;
      sc.left = -34;
      sc.right = 34;
      sc.top = 34;
      sc.bottom = -34;
      sc.near = 10;
      sc.far = 200;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.04;
    }
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.worldView = new WorldView(world, quality);
    this.scene.add(this.worldView.group);
    this.scene.add(this.dynamic);
    this.scene.add(this.fx.group);
    this.scene.add(this.decals.group);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Wider FOV in portrait so you can still see the trail ahead.
    this.fovBase = w < h ? 74 : 62;
    this.camera.updateProjectionMatrix();
    this.fx.setViewportHeight(h * this.ratio);
  }

  fovBase = 62;

  shake(amount: number, time = 0.35) {
    if (this.reduceMotion) return;
    this.shakeAmp = Math.max(this.shakeAmp, amount);
    this.shakeT = Math.max(this.shakeT, time);
  }

  /** User dragged the camera. */
  rotateManual(dx: number, dy: number) {
    this.camYaw -= dx * 0.006;
    this.camPitch = clamp(this.camPitch + dy * 0.004, 0.08, 1.1);
    this.manualT = 1.4;
  }

  snapBehind(heading: number) {
    this.camYaw = heading;
    this.initialized = false;
  }

  /** Swing the camera behind the player quickly (march lock engaged). */
  snapBehindSoft(_heading: number) {
    this.manualT = 0;
    this.alignBoost = 0.8;
  }

  private alignBoost = 0;

  follow(target: THREE.Vector3, heading: number, speed: number, dt: number, sprinting: boolean, boost: number) {
    this.manualT = Math.max(0, this.manualT - dt);
    this.alignBoost = Math.max(0, this.alignBoost - dt);
    if (this.manualT <= 0 && (speed > 0.8 || this.alignBoost > 0)) {
      const rate = 1.6 * clamp(speed / WALK_SPEED, 0.2, 1.4) * (this.alignBoost > 0 ? 5 : 1);
      this.camYaw += angleDelta(this.camYaw, heading) * Math.min(1, dt * rate);
    }
    if (this.manualT <= 0) this.camPitch += (0.3 - this.camPitch) * Math.min(1, dt * 0.8);
    const dist = this.camDist + (sprinting ? 0.3 : 0) + boost * 0.6;
    const cx = target.x - Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist;
    const cz = target.z - Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist;
    let cy = target.y + 1.5 + Math.sin(this.camPitch) * dist;
    const ground = this.world.heightAt(cx, cz) + 1.1;
    if (cy < ground) cy = ground;
    const want = new THREE.Vector3(cx, cy, cz);
    const look = new THREE.Vector3(target.x + Math.sin(this.camYaw) * 3, target.y + 1.35, target.z + Math.cos(this.camYaw) * 3);
    if (!this.initialized) {
      this.camPos.copy(want);
      this.lookPos.copy(look);
      this.initialized = true;
    } else {
      this.camPos.lerp(want, Math.min(1, dt * 9));
      this.lookPos.lerp(look, Math.min(1, dt * 12));
    }
    this.camera.position.copy(this.camPos);
    if (this.debugCam) {
      const d = this.debugCam;
      const fx = Math.sin(heading);
      const fz = Math.cos(heading);
      // the runner's right is (-cos h, +sin h)
      this.camPos.set(target.x + fx * d.fwd - fz * d.side, target.y + d.up, target.z + fz * d.fwd + fx * d.side);
      this.lookPos.set(target.x + fx * d.lookFwd, target.y + d.lookUp, target.z + fz * d.lookFwd);
      this.camera.position.copy(this.camPos);
    }
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmp * Math.max(0, this.shakeT) * 2.2;
      this.camera.position.x += (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a;
    } else this.shakeAmp = 0;
    this.camera.lookAt(this.lookPos);
    this.fovTarget = this.fovBase + (this.reduceMotion ? 0 : (sprinting ? 3 : 0) + boost * 5);
    this.updateFov(dt);
    // keep the shadow frustum around the player
    this.sun.position.set(target.x + SUN_DIR.x * 80, target.y + SUN_DIR.y * 80, target.z + SUN_DIR.z * 80);
    this.sun.target.position.copy(target);
  }

  private updateFov(dt: number) {
    this.fov += (this.fovTarget - this.fov) * Math.min(1, dt * 4);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Slow cinematic orbit used behind menus. */
  orbit(t: number, dt: number) {
    const W = this.world;
    const s = (t * 9) % W.trail.length;
    const [x, z] = W.trail.point(s);
    const [tx, tz] = W.trail.tangent(s);
    const y = W.heightAt(x, z);
    const side = Math.sin(t * 0.12) * 16;
    this.camera.position.set(x - tx * 14 - tz * side, y + 9 + Math.sin(t * 0.2) * 2, z - tz * 14 + tx * side);
    const ground = W.heightAt(this.camera.position.x, this.camera.position.z) + 2;
    if (this.camera.position.y < ground) this.camera.position.y = ground;
    this.camera.lookAt(x + tx * 10, y + 1.5, z + tz * 10);
    this.fovTarget = this.fovBase;
    this.updateFov(dt);
    this.sun.position.set(x + SUN_DIR.x * 80, y + SUN_DIR.y * 80, z + SUN_DIR.z * 80);
    this.sun.target.position.set(x, y, z);
    this.initialized = false;
  }

  render(dt: number) {
    this.adapt(dt);
    this.camera.updateMatrixWorld();
    this.worldView.cull(this.camera);
    this.decals.update();
    this.renderer.render(this.scene, this.camera);
  }

  /** Lower the internal resolution when frames are slow (phones), raise it when there is headroom. */
  private adapt(dt: number) {
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    this.adaptT += dt;
    if (this.adaptT < 2 || this.frameTimes.length < 60) return;
    this.adaptT = 0;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    let next = this.ratio;
    if (avg > 1 / 45) next = Math.max(0.7, this.ratio - 0.2);
    else if (avg < 1 / 58) next = Math.min(this.maxRatio, this.ratio + 0.1);
    if (Math.abs(next - this.ratio) > 0.01) {
      this.ratio = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }
}
