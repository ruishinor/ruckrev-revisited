// Team flags, pickups and particle effects.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { PickupInfo } from '../shared/protocol';
import type { World } from '../shared/world';
import { loadModel } from './assets';
import { propParts } from './decor';
import { beamTexture, flagTexture, radialTexture } from './textures';

// ---------------------------------------------------------------------------
// Flag

export class FlagView {
  readonly group = new THREE.Group();
  private cloth: THREE.Mesh;
  private base: Float32Array;
  private t = Math.random() * 10;
  constructor(public team: number) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), new THREE.MeshLambertMaterial({ color: '#d8d2c4' }));
    pole.position.y = 1.15;
    this.group.add(pole);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshLambertMaterial({ color: '#e8c05a' }));
    tip.position.y = 2.32;
    this.group.add(tip);
    const geo = new THREE.PlaneGeometry(1.15, 0.72, 14, 6);
    geo.translate(0.575, 0, 0);
    this.base = (geo.attributes.position.array as Float32Array).slice();
    this.cloth = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: flagTexture(team), side: THREE.DoubleSide }));
    this.cloth.position.y = 1.9;
    this.cloth.castShadow = true;
    this.group.add(this.cloth);
  }

  wave(dt: number, speed: number) {
    this.t += dt * (3 + Math.min(speed, 10) * 0.7);
    const pos = this.cloth.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const amp = 0.05 + Math.min(speed, 10) * 0.012;
    for (let i = 0; i < pos.count; i++) {
      const x = this.base[i * 3];
      const y = this.base[i * 3 + 1];
      arr[i * 3 + 2] = Math.sin(x * 5.5 - this.t * 2.2 + y * 1.8) * amp * (x / 1.15) * 2.2;
      arr[i * 3 + 1] = y - x * x * 0.04 * (1 - Math.min(speed, 8) / 8);
    }
    pos.needsUpdate = true;
    this.cloth.geometry.computeVertexNormals();
  }
}

// ---------------------------------------------------------------------------
// Pickups

const KIND_COLOR: Record<string, string> = { w: '#3fb6ff', e: '#ff9b1f', s: '#ffd24a' };
const KIND_MODEL: Record<string, string> = { w: 'pickup_water', e: 'pickup_electro', s: 'pickup_plate' };
const modelMats = new Map<string, THREE.Material>();

/** Vertex-coloured, with a faint glow in the pickup's colour so it pops off the trail. */
function pickupMaterial(k: string): THREE.Material {
  let m = modelMats.get(k);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(KIND_COLOR[k]).multiplyScalar(k === 's' ? 0.32 : 0.22) });
    modelMats.set(k, m);
  }
  return m;
}

export class PickupView {
  readonly group = new THREE.Group();
  private item: THREE.Group;
  private beam: THREE.Mesh;
  private ring: THREE.Mesh;
  active = true;
  private appear = 1;
  constructor(public info: PickupInfo, world: World) {
    const color = KIND_COLOR[info.k];
    this.item = new THREE.Group();
    if (info.k === 'w') {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.2, 0.56, 12),
        new THREE.MeshPhongMaterial({ color: '#4cc4ff', emissive: '#0b4f7a', shininess: 80, transparent: true, opacity: 0.92 }),
      );
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 10), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
      cap.position.y = 0.34;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.16, 12), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#334455' }));
      this.item.add(body, cap, band);
    } else if (info.k === 'e') {
      const pack = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.58, 0.12),
        new THREE.MeshLambertMaterial({ color: '#ff9b1f', emissive: '#7a3300' }),
      );
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.1, 0.13), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
      this.item.add(pack, stripe);
    } else {
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.62, 0.16, 20),
        new THREE.MeshPhongMaterial({ color: '#ffcc33', emissive: '#7a5200', shininess: 120, specular: '#fff6cc' }),
      );
      plate.rotation.x = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.2, 12), new THREE.MeshLambertMaterial({ color: '#4a3a10' }));
      hub.rotation.x = Math.PI / 2;
      this.item.add(plate, hub);
    }
    this.item.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    this.group.add(this.item);
    const beamH = info.k === 's' ? 40 : 3.2;
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(info.k === 's' ? 0.9 : 0.42, info.k === 's' ? 0.9 : 0.42, beamH, 12, 1, true),
      new THREE.MeshBasicMaterial({
        map: beamTexture(),
        color,
        transparent: true,
        opacity: info.k === 's' ? 0.75 : 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: info.k !== 's',
      }),
    );
    this.beam.position.y = beamH / 2;
    this.group.add(this.beam);
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.85, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.08;
    this.group.add(this.ring);
    this.group.position.set(info.x, world.heightAt(info.x, info.z), info.z);
    void loadModel('props').then((g) => g && this.useModel(g));
  }

  /** Swap the procedural item for the Blender-built one (game/art/blender/build_props.py). */
  private useModel(gltf: GLTF) {
    const parts = propParts(gltf, KIND_MODEL[this.info.k]);
    if (!parts.length) return;
    const model = new THREE.Group();
    const box = new THREE.Box3();
    for (const p of parts) {
      const m = new THREE.Mesh(p.geometry, pickupMaterial(this.info.k));
      m.matrixAutoUpdate = false;
      m.matrix.copy(p.matrix);
      m.castShadow = true;
      model.add(m);
      if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
      box.union(p.geometry.boundingBox!.clone().applyMatrix4(p.matrix));
    }
    // centred on the bob point; the plate stands up like a wheel
    model.position.copy(box.getCenter(new THREE.Vector3())).negate();
    const holder = new THREE.Group();
    holder.add(model);
    if (this.info.k === 's') holder.rotation.x = Math.PI / 2;
    this.item.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.item.clear();
    this.item.add(holder);
  }

  setActive(on: boolean) {
    if (on && !this.active) this.appear = 0;
    this.active = on;
  }

  update(dt: number, t: number) {
    this.appear = Math.min(1, this.appear + dt * 2.5);
    const vis = this.active;
    this.group.visible = vis;
    if (!vis) return;
    const s = this.appear * (this.info.k === 's' ? 1.25 : 1);
    this.item.scale.setScalar(s);
    this.item.position.y = 1.05 + Math.sin(t * 2.4 + this.info.id) * 0.16;
    this.item.rotation.y = t * (this.info.k === 's' ? 2.4 : 1.6);
    const p = 0.5 + 0.5 * Math.sin(t * 3 + this.info.id);
    this.ring.scale.setScalar(0.9 + p * 0.25);
  }
}

// ---------------------------------------------------------------------------
// Particles

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  r: number;
  g: number;
  b: number;
  grav: number;
  drag: number;
}

class ParticlePool {
  readonly points: THREE.Points;
  private parts: Particle[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  constructor(
    private max: number,
    additive: boolean,
  ) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d); if (r > 0.25) discard; float a = vA * smoothstep(0.25, 0.05, r); gl_FragColor = vec4(vC, a);
#include <colorspace_fragment>
}`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
  }

  setScale(px: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = px;
  }

  spawn(p: Particle) {
    if (this.parts.length >= this.max) this.parts.shift();
    this.parts.push(p);
  }

  update(dt: number) {
    const ps = this.parts;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.grav * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d;
      p.vy *= d;
      p.vz *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      ps[w++] = p;
    }
    ps.length = w;
    for (let i = 0; i < this.max; i++) {
      if (i < w) {
        const p = ps[i];
        this.pos[i * 3] = p.x;
        this.pos[i * 3 + 1] = p.y;
        this.pos[i * 3 + 2] = p.z;
        this.col[i * 3] = p.r;
        this.col[i * 3 + 1] = p.g;
        this.col[i * 3 + 2] = p.b;
        const k = p.life / p.max;
        this.size[i] = p.size * (0.6 + 0.4 * k);
        this.alpha[i] = Math.min(1, k * 1.6);
      } else {
        this.alpha[i] = 0;
        this.size[i] = 0;
      }
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.size as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    g.setDrawRange(0, w);
  }
}

const tmpColor = new THREE.Color();

export class Fx {
  readonly group = new THREE.Group();
  private soft = new ParticlePool(700, false);
  private glow = new ParticlePool(500, true);
  constructor() {
    this.group.add(this.soft.points, this.glow.points);
  }

  setViewportHeight(h: number) {
    this.soft.setScale(h * 0.9);
    this.glow.setScale(h * 0.9);
  }

  private emit(pool: ParticlePool, x: number, y: number, z: number, color: string, n: number, speed: number, up: number, size: number, life: number, grav = 9, drag = 1.5) {
    tmpColor.set(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      const l = life * (0.6 + Math.random() * 0.6);
      pool.spawn({
        x: x + (Math.random() - 0.5) * 0.3,
        y: y + Math.random() * 0.2,
        z: z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(a) * s,
        vy: up * (0.5 + Math.random() * 0.8),
        vz: Math.sin(a) * s,
        life: l,
        max: l,
        size: size * (0.7 + Math.random() * 0.6),
        r: tmpColor.r,
        g: tmpColor.g,
        b: tmpColor.b,
        grav,
        drag,
      });
    }
  }

  dust(x: number, y: number, z: number, color = '#b99872', n = 2) {
    this.emit(this.soft, x, y + 0.05, z, color, n, 0.8, 1.0, 0.32, 0.7, 1.5, 2.5);
  }
  splash(x: number, y: number, z: number, mud: boolean) {
    this.emit(this.soft, x, y + 0.1, z, mud ? '#4a3524' : '#cfefff', 4, 2.2, 3.4, 0.18, 0.55, 12, 1);
  }
  burst(x: number, y: number, z: number, color: string, n = 26) {
    this.emit(this.glow, x, y, z, color, n, 4.5, 5, 0.28, 0.8, 7, 2);
    this.emit(this.glow, x, y, z, '#ffffff', Math.floor(n / 3), 2.5, 3, 0.2, 0.5, 4, 2);
  }
  sparkle(x: number, y: number, z: number, color = '#ffe27a') {
    this.emit(this.glow, x, y, z, color, 1, 0.6, 1.5, 0.22, 0.6, -0.5, 1);
  }
  confetti(x: number, y: number, z: number, n = 60) {
    const cols = ['#e23b2e', '#ffd24a', '#ffffff', '#2f7fe0', '#4ad66d'];
    for (let i = 0; i < n; i++) this.emit(this.soft, x, y + 1.5, z, cols[i % cols.length], 1, 5, 8, 0.22, 1.8, 9, 1.2);
  }
  update(dt: number) {
    this.soft.update(dt);
    this.glow.update(dt);
  }
}

export function makeBlobTexture() {
  return radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
}
