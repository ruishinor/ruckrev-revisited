// Team flags, pickups and particle effects.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
    this.group.name = 'flag';
    // pole and gilt tip as one vertex-coloured mesh: one draw call
    const paint = (g: THREE.BufferGeometry, hex: string) => {
      const c = new THREE.Color(hex);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).map((_, i) => (i % 3 === 0 ? c.r : i % 3 === 1 ? c.g : c.b)), 3));
      return g;
    };
    const staff = mergeGeometries([
      paint(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6).translate(0, 1.15, 0), '#d8d2c4'),
      paint(new THREE.SphereGeometry(0.06, 8, 6).translate(0, 2.32, 0), '#e8c05a'),
    ]);
    this.group.add(new THREE.Mesh(staff, new THREE.MeshLambertMaterial({ vertexColors: true })));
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

const _pm = new THREE.Matrix4();
const _pm2 = new THREE.Matrix4();
const _pq = new THREE.Quaternion();
const _pp = new THREE.Vector3();
const _ps = new THREE.Vector3();
const _pe = new THREE.Euler();
const _view = new THREE.Frustum();
const _bound = new THREE.Sphere();

/** Empty InstancedMesh with room for `capacity`, never frustum-culled (its instances span the course). */
function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, capacity: number, name: string): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, capacity));
  im.count = 0;
  im.frustumCulled = false;
  im.name = name;
  return im;
}

const KIND_COLOR_LINEAR: Record<string, THREE.Color> = Object.fromEntries(Object.entries(KIND_COLOR).map(([k, c]) => [k, new THREE.Color(c)]));

/**
 * Every pickup's ground ring, light beam and item drawn as instanced meshes: a handful of draw
 * calls however many pickups are in view. Each PickupView owns one slot in each mesh.
 */
export class PickupBatch {
  readonly group = new THREE.Group();
  readonly rings: THREE.InstancedMesh;
  /** Water and electrolyte beams: short, and they fade into the fog. */
  readonly beams: THREE.InstancedMesh;
  /** Plate beacons: tall, and seen through the fog from across the course. */
  readonly beacons: THREE.InstancedMesh;
  /** Per kind, the item's parts once props.glb is in: the mesh and the part's place in the item. */
  readonly items = new Map<string, { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[]>();
  private views: PickupView[] = [];
  private disposed = false;
  private counts = { rings: 0, beams: 0, beacons: 0 };
  private itemCounts = new Map<string, number>();

  constructor(private readonly capacity: number) {
    this.group.name = 'pickups';
    // flat on the ground: one face in view, so one pass draws it (double-sided transparent
    // materials otherwise draw twice)
    this.rings = instanced(
      new THREE.RingGeometry(0.55, 0.85, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }),
      capacity,
      'pickup_rings',
    );
    // a unit open cylinder standing on its foot, scaled per kind
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0);
    // additive: back and front faces add up the same in one pass as in two
    const beamMat = (opacity: number, fog: boolean) =>
      new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog });
    this.beams = instanced(beamGeo, beamMat(0.55, true), capacity, 'pickup_beams');
    this.beacons = instanced(beamGeo, beamMat(0.75, false), capacity, 'pickup_beacons');
    this.group.add(this.rings, this.beams, this.beacons);
    void loadModel('props').then((g) => g && this.useModel(g));
  }

  add(view: PickupView) {
    if (this.views.length >= this.capacity) throw new Error('PickupBatch is full');
    this.views.push(view);
  }

  /**
   * Animate every pickup and pack the ones on the field and in view into the instanced meshes:
   * only those are drawn (a hidden instance would still count its triangles). Call it after the
   * camera has moved for the frame.
   */
  update(dt: number, t: number, camera: THREE.Camera) {
    camera.updateMatrixWorld();
    _view.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const n = this.counts;
    n.rings = n.beams = n.beacons = 0;
    const items = this.itemCounts;
    items.clear();
    for (const v of this.views) {
      const f = v.update(dt, t);
      if (!f) continue;
      const k = v.info.k;
      // the 3 m margin keeps the long shadow (low sun) of an item just outside the view
      const g = v.group.position;
      _bound.center.set(g.x, g.y + (k === 's' ? 20 : 1.6), g.z);
      _bound.radius = k === 's' ? 21 : 2 + 3;
      if (!_view.intersectsSphere(_bound)) continue;
      const color = KIND_COLOR_LINEAR[k];
      this.rings.setMatrixAt(n.rings, f.ring);
      this.rings.setColorAt(n.rings++, color);
      const beams = k === 's' ? this.beacons : this.beams;
      const bi = k === 's' ? n.beacons++ : n.beams++;
      beams.setMatrixAt(bi, f.beam);
      beams.setColorAt(bi, color);
      const parts = f.item && this.items.get(k);
      if (parts) {
        const ii = items.get(k) ?? 0;
        for (const p of parts) p.mesh.setMatrixAt(ii, _pm2.multiplyMatrices(f.item!, p.local));
        items.set(k, ii + 1);
      }
    }
    const done = (im: THREE.InstancedMesh, count: number) => {
      im.count = count;
      // an empty batch draws nothing, but would still set up its program every frame
      im.visible = count > 0;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    };
    done(this.rings, n.rings);
    done(this.beams, n.beams);
    done(this.beacons, n.beacons);
    for (const [k, parts] of this.items) for (const p of parts) done(p.mesh, items.get(k) ?? 0);
  }

  dispose() {
    this.disposed = true;
    for (const im of [this.rings, this.beams, this.beacons]) {
      (im.material as THREE.MeshBasicMaterial).map?.dispose();
      (im.material as THREE.Material).dispose();
      im.dispose();
    }
    this.rings.geometry.dispose();
    this.beams.geometry.dispose();
    // item geometry and materials are shared (props.glb, pickupMaterial): only the instance buffers go
    for (const parts of this.items.values()) for (const p of parts) p.mesh.dispose();
  }

  /** Swap every pickup's procedural item for the Blender-built one (game/art/blender/build_props.py). */
  private useModel(gltf: GLTF) {
    if (this.disposed) return;
    for (const [k, name] of Object.entries(KIND_MODEL)) {
      const parts = propParts(gltf, name);
      if (!parts.length) continue;
      const box = new THREE.Box3();
      for (const p of parts) {
        if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
        box.union(p.geometry.boundingBox!.clone().applyMatrix4(p.matrix));
      }
      // centred on the bob point; the plate stands up like a wheel
      const centre = box.getCenter(new THREE.Vector3()).negate();
      const holder = new THREE.Matrix4().makeRotationX(k === 's' ? Math.PI / 2 : 0).multiply(new THREE.Matrix4().makeTranslation(centre));
      this.items.set(
        k,
        parts.map((p) => {
          const mesh = instanced(p.geometry, pickupMaterial(k), this.capacity, `pickup_${k}`);
          mesh.castShadow = true;
          this.group.add(mesh);
          return { mesh, local: holder.clone().multiply(p.matrix) };
        }),
      );
    }
    for (const v of this.views) v.dropFallback();
  }
}

/** Where a pickup's instances go this frame (scratch matrices, valid until the next update). */
interface PickupFrame {
  ring: THREE.Matrix4;
  beam: THREE.Matrix4;
  /** null while the procedural item is showing */
  item: THREE.Matrix4 | null;
}
const _frame: PickupFrame = { ring: new THREE.Matrix4(), beam: new THREE.Matrix4(), item: null };
const _itemM = new THREE.Matrix4();

export class PickupView {
  /** Holds the procedural item until the Blender-built one arrives. */
  readonly group = new THREE.Group();
  private item: THREE.Group | null;
  active = true;
  private appear = 1;
  constructor(
    public info: PickupInfo,
    world: World,
    batch: PickupBatch,
  ) {
    this.group.name = `pickup_${info.k}`;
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
    this.group.position.set(info.x, world.heightAt(info.x, info.z), info.z);
    batch.add(this);
    if (batch.items.size) this.dropFallback();
  }

  /** The instanced Blender-built item has arrived: retire the procedural one. */
  dropFallback() {
    if (!this.item) return;
    this.item.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.group.remove(this.item);
    this.item = null;
  }

  setActive(on: boolean) {
    if (on && !this.active) this.appear = 0;
    this.active = on;
  }

  /** Advance the bob and spin; where its instances go, or null while it is off the field. Called by PickupBatch. */
  update(dt: number, t: number): PickupFrame | null {
    const k = this.info.k;
    this.appear = Math.min(1, this.appear + dt * 2.5);
    this.group.visible = this.active;
    if (!this.active) return null;
    const g = this.group.position;
    const s = this.appear * (k === 's' ? 1.25 : 1);
    const y = 1.05 + Math.sin(t * 2.4 + this.info.id) * 0.16;
    const spin = t * (k === 's' ? 2.4 : 1.6);
    if (this.item) {
      this.item.scale.setScalar(s);
      this.item.position.y = y;
      this.item.rotation.y = spin;
      _frame.item = null;
    } else _frame.item = _itemM.compose(_pp.set(g.x, g.y + y, g.z), _pq.setFromEuler(_pe.set(0, spin, 0)), _ps.setScalar(s));
    const pulse = 0.5 + 0.5 * Math.sin(t * 3 + this.info.id);
    _frame.ring.compose(_pp.set(g.x, g.y + 0.08, g.z), _pq.identity(), _ps.setScalar(0.9 + pulse * 0.25));
    const r = k === 's' ? 0.9 : 0.42;
    _frame.beam.compose(_pp.set(g.x, g.y, g.z), _pq.identity(), _ps.set(r, k === 's' ? 40 : 3.2, r));
    return _frame;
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
