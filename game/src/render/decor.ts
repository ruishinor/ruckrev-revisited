// Course scenery from the Blender-built props (game/art/blender/build_props.py):
// instanced trees with a distance LOD, bushes, rocks, trailside grass and stakes,
// inflatable arches at the start and checkpoints, aid stations with volunteers who
// cheer as you pass, and feather flags. Replaces WorldView's low-poly decor once
// props.glb has loaded.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry32, Noise2D, smoothstep } from '../shared/math';
import { Ter, type World } from '../shared/world';
import { CADRE_IDS, loadModel, modelNow } from './assets';
import { allTrees } from './groves';
import { HumanBody } from './human/humanBody';
import { bannerTexture, drawMark, loadLogo } from './textures';

interface PropPart {
  geometry: THREE.BufferGeometry;
  /** Mesh transform inside the prop (includes the quantization decode). */
  matrix: THREE.Matrix4;
  role: string;
}

/** The meshes of one named prop, with their transforms relative to the prop's origin. */
export function propParts(gltf: GLTF, name: string): PropPart[] {
  const root = gltf.scene.getObjectByName(name);
  if (!root) return [];
  gltf.scene.updateMatrixWorld(true);
  const parts: PropPart[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
    // props are authored at the origin, so world space of the loaded scene is prop space
    parts.push({ geometry: m.geometry, matrix: m.matrixWorld.clone(), role: (mat.userData?.role as string) ?? 'prop' });
  });
  return parts;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** Every part of one prop as an InstancedMesh, filled with the same placements. */
class InstancedProp {
  readonly meshes: THREE.InstancedMesh[] = [];
  constructor(
    private parts: PropPart[],
    capacity: number,
    material: (role: string) => THREE.Material,
    shadows: boolean,
  ) {
    for (const p of parts) {
      const im = new THREE.InstancedMesh(p.geometry, material(p.role), Math.max(1, capacity));
      im.castShadow = shadows && !p.role.startsWith('banner');
      im.receiveShadow = false;
      im.count = 0;
      // the sets span the course; per-set culling would almost never skip one
      im.frustumCulled = false;
      this.meshes.push(im);
    }
  }

  set(i: number, placement: THREE.Matrix4) {
    for (let k = 0; k < this.parts.length; k++) this.meshes[k].setMatrixAt(i, _m.multiplyMatrices(placement, this.parts[k].matrix));
  }

  commit(count: number) {
    for (const im of this.meshes) {
      im.count = count;
      im.instanceMatrix.needsUpdate = true;
    }
  }

  addTo(g: THREE.Object3D) {
    for (const m of this.meshes) g.add(m);
  }
}

function place(x: number, y: number, z: number, rotY: number, sx = 1, sy = sx, sz = sx, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.compose(_p.set(x, y, z), _q.setFromAxisAngle(Y, rotY), _s.set(sx, sy, sz));
}

interface Item {
  x: number;
  z: number;
  m: THREE.Matrix4;
}

/** Detail levels by camera distance: an item uses the first level it is nearer than; none past the last. */
interface LodSet {
  levels: { prop: InstancedProp; until: number }[];
  items: Item[];
}

/** Stable per-cell hash, so the grass around the camera is the same every time you pass. */
function hash2(i: number, j: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 1;
}

interface Volunteer {
  body: HumanBody;
  root: THREE.Group;
  x: number;
  z: number;
  cheer: number;
  t: number;
}

/** Wind shared by every swaying material: time and strength. */
const WIND = { uTime: { value: 0 }, uWind: { value: 1 } };
/** sin(ph) and sin(2.7 ph) both repeat after this many seconds, so time can wrap without a jump. */
const WIND_PERIOD = (20 * Math.PI) / 1.6;

/**
 * Bends vertices downwind by their aSway weight (0 at the base, metres at the top), in world
 * space, with gust waves that roll across the course. Geometry without aSway stays still.
 */
const SWAY_PROJECT = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 swayW = modelMatrix * mvPosition;
float swayPh = dot( swayW.xz, vec2( 0.11, 0.07 ) ) + uTime * 1.6;
float swayK = ( sin( swayPh ) * 0.6 + sin( swayPh * 2.7 + 1.3 ) * 0.22 + 0.4 ) * aSway * uWind;
swayW.xz += vec2( 0.86, 0.5 ) * swayK;
mvPosition = viewMatrix * swayW;
gl_Position = projectionMatrix * mvPosition;`;

/**
 * A material that sways with the wind. upLit: both faces keep the (upward) vertex normal, so
 * thin double-sided blades are lit like the ground instead of going dark on their back faces.
 */
function swaying<T extends THREE.Material>(m: T, upLit = false): T {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = WIND.uTime;
    sh.uniforms.uWind = WIND.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSway;\nuniform float uTime;\nuniform float uWind;')
      .replace('#include <project_vertex>', SWAY_PROJECT);
    if (upLit) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
  };
  m.customProgramCacheKey = () => (upLit ? 'sway-uplit' : 'sway');
  return m;
}

/** Copies of the parts with a sway weight: zero at the foot, `amount` metres at the top, rising with height squared. */
function withSway(parts: PropPart[], amount: number): PropPart[] {
  if (!amount) return parts;
  const v = new THREE.Vector3();
  let lo = Infinity;
  let hi = -Infinity;
  for (const pt of parts) {
    const pos = pt.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(pt.matrix);
      lo = Math.min(lo, v.y);
      hi = Math.max(hi, v.y);
    }
  }
  const span = Math.max(1e-4, hi - lo);
  return parts.map((pt) => {
    const g = pt.geometry.clone();
    const pos = g.attributes.position;
    const w = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(pt.matrix);
      const k = (v.y - lo) / span;
      w[i] = amount * k * k;
    }
    g.setAttribute('aSway', new THREE.BufferAttribute(w, 1));
    return { ...pt, geometry: g };
  });
}

const GRASS_CELL = 1.3;

export class Decor {
  readonly group = new THREE.Group();
  /** Start/finish and checkpoint arches, in checkpoint order. */
  readonly gates: THREE.Group[] = [];
  private lodSets: LodSet[] = [];
  private lodAt = new THREE.Vector2(1e9, 1e9);
  private grass: InstancedProp[];
  private grassAt = new THREE.Vector2(1e9, 1e9);
  private grassR: number;
  private grassNoise = new Noise2D(612);
  private volunteers: Volunteer[] = [];
  private stationSpots: { x: number; z: number; h: number }[] = [];
  private mats = new Map<string, THREE.Material>();

  constructor(
    private world: World,
    private gltf: GLTF,
    quality: 'high' | 'low',
  ) {
    const W = world;
    const hi = quality === 'high';
    const material = (role: string) => this.material(role);

    // trees: three pines and two birches, each with a near and a far version
    const kinds: [number, string][] = [
      [0, 'pine_a'],
      [0, 'pine_b'],
      [0, 'pine_c'],
      [1, 'birch_a'],
      [1, 'birch_b'],
    ];
    const byName = new Map<string, Item[]>();
    allTrees(W, quality).forEach((t, i) => {
      const options = kinds.filter(([k]) => k === t.kind);
      const name = options[(i * 7 + Math.floor(t.scale * 10)) % options.length][1];
      const y = W.heightAt(t.x, t.z) - 0.1;
      const s = t.scale * (name.startsWith('pine') ? 0.95 : 0.9);
      const item = { x: t.x, z: t.z, m: place(t.x, y, t.z, t.rot, s, s * (0.92 + (i % 5) * 0.05), s) };
      byName.set(name, [...(byName.get(name) ?? []), item]);
    });
    for (const [name, items] of byName) {
      // only near trees cast shadows: the shadow map covers a few dozen metres around the player
      // near trees sway in the wind; far ones are too small to show it
      const sway = name.startsWith('pine') ? 0.16 : 0.22;
      this.addLodSet(items, [
        [name, 50, hi, sway],
        [name, 95, false, sway],
        [`${name}_lod`, 230, false, sway * 0.7],
        [`${name}_far`, Infinity, false],
      ]);
    }

    // bushes (too small to see past ~150 m) and rocks
    const bushes = ['bush_a', 'bush_b'].map(() => [] as Item[]);
    W.bushes.forEach((b, i) =>
      bushes[i % 2].push({ x: b.x, z: b.z, m: place(b.x, W.heightAt(b.x, b.z) - 0.05, b.z, b.rot, b.scale * 1.15, b.scale * (0.85 + (i % 3) * 0.1), b.scale * 1.1) }),
    );
    bushes.forEach((items, k) => {
      const name = k ? 'bush_b' : 'bush_a';
      this.addLodSet(items, [
        [name, 60, false, 0.06],
        [`${name}_lod`, 150, false, 0.06],
      ]);
    });
    const rnd = mulberry32(23);
    const rocks = ['rock_a', 'rock_b', 'rock_c'].map(() => [] as Item[]);
    W.rocks.forEach((r, i) => {
      const m = place(r.x, W.heightAt(r.x, r.z) - 0.12 * r.scale, r.z, r.rot, r.scale * 1.1, r.scale * 0.9, r.scale);
      m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3)));
      rocks[i % 3].push({ x: r.x, z: r.z, m });
    });
    rocks.forEach((items, k) => {
      const name = ['rock_a', 'rock_b', 'rock_c'][k];
      this.addLodSet(items, [
        [name, 80, hi],
        [`${name}_lod`, Infinity, false],
      ]);
    });

    // grass tufts in a field that follows the camera
    this.grassR = hi ? 36 : 24;
    const cap = Math.ceil(Math.PI * (this.grassR / GRASS_CELL + 1.5) ** 2);
    // blades lit like the ground they grow from (side-lit thin blades go almost black): normals
    // point up, and the double-sided material keeps them up on the back faces too
    const upright = (parts: PropPart[]) =>
      parts.map((pt) => {
        const g = pt.geometry.clone();
        const n = g.attributes.normal.count;
        const up = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) up[i * 3 + 1] = 1;
        g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
        return { ...pt, geometry: g };
      });
    this.grass = ['grass_a', 'grass_b'].map((n) => new InstancedProp(withSway(upright(propParts(gltf, n)), 0.09), cap, material, false));
    for (const g of this.grass) g.addTo(this.group);
    // stakes with flagging tape, alternating sides like the old markers
    const T = W.trail;
    const stakeCount = Math.floor(T.length / 22);
    const stakes = new InstancedProp(propParts(gltf, 'stake'), stakeCount, material, false);
    for (let i = 0; i < stakeCount; i++) {
      const s = i * 22 + 11;
      const [x, z] = T.point(s);
      const [tx, tz] = T.tangent(s);
      const side = i % 2 ? 1 : -1;
      const px = x - tz * (W.trailHalfWidth + 0.9) * side;
      const pz = z + tx * (W.trailHalfWidth + 0.9) * side;
      stakes.set(i, place(px, W.heightAt(px, pz) - 0.05, pz, i * 1.7));
    }
    stakes.commit(stakeCount);
    stakes.addTo(this.group);

    this.buildArches();
    this.buildStations(hi);
  }

  private material(role: string): THREE.Material {
    let m = this.mats.get(role);
    if (m) return m;
    if (role === 'grass') m = swaying(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true);
    else if (role === 'banner_tent') m = new THREE.MeshLambertMaterial({ map: valanceTexture() });
    else if (role === 'banner_flag') m = new THREE.MeshLambertMaterial({ map: featherTexture(), side: THREE.DoubleSide });
    // trees and bushes carry sway weights; rocks, tables and the rest have none and stay put
    else m = swaying(new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.mats.set(role, m);
    return m;
  }

  /** levels: [prop name, use within this distance, cast shadows, sway in metres] from near to far. */
  private addLodSet(items: Item[], levels: [string, number, boolean, number?][]) {
    const m = (r: string) => this.material(r);
    const set: LodSet = {
      levels: levels.map(([name, until, shadows, sway]) => ({ prop: new InstancedProp(withSway(propParts(this.gltf, name), sway ?? 0), items.length, m, shadows), until })),
      items,
    };
    for (const l of set.levels) l.prop.addTo(this.group);
    this.lodSets.push(set);
  }

  private updateLods(cx: number, cz: number) {
    for (const set of this.lodSets) {
      const L = set.levels;
      const lim = L.map((l) => l.until * l.until);
      const n = L.map(() => 0);
      for (const t of set.items) {
        const d2 = (t.x - cx) ** 2 + (t.z - cz) ** 2;
        for (let k = 0; k < L.length; k++) {
          if (d2 < lim[k]) {
            L[k].prop.set(n[k]++, t.m);
            break;
          }
        }
      }
      L.forEach((l, k) => l.prop.commit(n[k]));
    }
  }

  /** Re-seed the tufts in a circle around (cx, cz). Each grid cell hashes to the same tuft every time. */
  private updateGrass(cx: number, cz: number) {
    const W = this.world;
    const R = this.grassR;
    const cell = GRASS_CELL;
    const n = [0, 0];
    let st = 1;
    const rn = () => {
      st ^= st << 13;
      st ^= st >>> 17;
      st ^= st << 5;
      return (st >>> 0) / 4294967296;
    };
    const m = new THREE.Matrix4();
    for (let j = Math.floor((cz - R) / cell); j <= Math.ceil((cz + R) / cell); j++) {
      for (let i = Math.floor((cx - R) / cell); i <= Math.ceil((cx + R) / cell); i++) {
        st = hash2(i, j);
        const x = (i + rn()) * cell;
        const z = (j + rn()) * cell;
        const d = Math.hypot(x - cx, z - cz);
        if (d > R || Math.abs(x) > W.half - 2 || Math.abs(z) > W.half - 2) continue;
        // patchy meadow: dense clumps, bare stretches
        if (rn() > 0.32 + 0.6 * smoothstep(-0.35, 0.4, this.grassNoise.get(x / 13, z / 13))) continue;
        if (W.typeAt(x, z) !== Ter.GRASS) continue;
        const td = W.trailInfo(x, z).dist;
        if (td < W.trailHalfWidth + 0.15) continue;
        const k = rn() < 0.5 ? 0 : 1;
        // taller along the trail edge; grow in at the edge of the field instead of popping
        const sc = (0.75 + rn() * 0.9) * (td < W.trailHalfWidth + 2.5 ? 1.2 : 1) * smoothstep(R, R * 0.72, d);
        if (sc < 0.06) continue;
        this.grass[k].set(n[k]++, place(x, W.heightAt(x, z) - 0.03, z, rn() * Math.PI * 2, sc, sc * (0.8 + rn() * 0.5), sc, m));
      }
    }
    this.grass.forEach((g, k) => g.commit(n[k]));
  }

  private buildArches() {
    const W = this.world;
    for (const cp of W.checkpoints) {
      const start = cp.i === 0;
      const g = new THREE.Group();
      for (const part of propParts(this.gltf, start ? 'arch_start' : 'arch_cp')) {
        const banner = part.role.startsWith('banner');
        const mat = banner ? new THREE.MeshBasicMaterial({ map: gltfTexture(bannerTexture(start ? 'RUCK RUSH' : `CHECKPOINT ${cp.i}`, start ? 'START / FINISH · RUCKINGREVOLUTION.ORG' : cp.name.toUpperCase())) }) : this.material(part.role);
        const mesh = new THREE.Mesh(part.geometry, mat);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(part.matrix);
        mesh.castShadow = !banner;
        g.add(mesh);
      }
      // stand on the lower of the two feet
      const half = start ? 5.5 : 4.7;
      const cx = Math.cos(cp.heading);
      const cz = -Math.sin(cp.heading);
      const y = Math.min(W.heightAt(cp.x + cx * half, cp.z + cz * half), W.heightAt(cp.x - cx * half, cp.z - cz * half), W.heightAt(cp.x, cp.z)) - 0.1;
      g.position.set(cp.x, y, cp.z);
      g.rotation.y = cp.heading;
      this.gates.push(g);
      this.group.add(g);
    }
    // feather flags beside the start arch and each checkpoint
    const flags = new InstancedProp(propParts(this.gltf, 'feather_flag'), W.checkpoints.length * 4, (r) => this.material(r), true);
    let n = 0;
    for (const cp of W.checkpoints) {
      const start = cp.i === 0;
      const along = [Math.sin(cp.heading), Math.cos(cp.heading)];
      const across = [Math.cos(cp.heading), -Math.sin(cp.heading)];
      const spots = start ? [[-7.6, -3], [7.6, -3], [-7.6, 3], [7.6, 3]] : [[-6.4, -2.5], [6.4, 2.5]];
      for (const [a, b] of spots) {
        const x = cp.x + across[0] * a + along[0] * b;
        const z = cp.z + across[1] * a + along[1] * b;
        flags.set(n++, place(x, W.heightAt(x, z) - 0.05, z, cp.heading + (a < 0 ? Math.PI : 0) + 0.3));
      }
    }
    flags.commit(n);
    flags.addTo(this.group);
  }

  /** An aid station at every third water spot: canopy, table, coolers and a volunteer. */
  private buildStations(shadows: boolean) {
    const W = this.world;
    const spots = W.pickupSpots.filter((p) => p.k === 'w').filter((_, i) => i % 3 === 1);
    const tents = new InstancedProp(propParts(this.gltf, 'tent'), spots.length, (r) => this.material(r), shadows);
    const tables = new InstancedProp(propParts(this.gltf, 'table'), spots.length, (r) => this.material(r), shadows);
    const jugs = new InstancedProp(propParts(this.gltf, 'jug'), spots.length * 2, (r) => this.material(r), false);
    spots.forEach((sp, i) => {
      const info = W.trailInfo(sp.x, sp.z);
      const [x0, z0] = W.trail.point(info.s);
      const [tx, tz] = W.trail.tangent(info.s);
      // which side of the trail the water sits on; the station goes further out on that side
      const side = Math.sign((sp.x - x0) * -tz + (sp.z - z0) * tx) || 1;
      const nx = -tz * side;
      const nz = tx * side;
      // face the trail: local +Z (front) points back toward the centre line
      const face = Math.atan2(-nx, -nz);
      const at = (off: number, along: number) => [x0 + nx * off + tx * along, z0 + nz * off + tz * along] as const;
      const [cx, cz] = at(W.trailHalfWidth + 4.4, 0);
      tents.set(i, place(cx, W.heightAt(cx, cz) - 0.05, cz, face));
      const [bx, bz] = at(W.trailHalfWidth + 2.6, 0);
      const by = W.heightAt(bx, bz) - 0.03;
      tables.set(i, place(bx, by, bz, face));
      const ax = Math.cos(face);
      const az = -Math.sin(face);
      jugs.set(i * 2, place(bx + ax * 0.5, by + 0.75, bz + az * 0.5, face + 0.4));
      jugs.set(i * 2 + 1, place(bx - ax * 0.45, by + 0.75, bz - az * 0.45, face - 0.9));
      const [vx, vz] = at(W.trailHalfWidth + 3.5, (i % 2 ? 1 : -1) * 1.3);
      this.stationSpots.push({ x: vx, z: vz, h: face });
    });
    for (const ip of [tents, tables]) {
      ip.commit(spots.length);
      ip.addTo(this.group);
    }
    jugs.commit(spots.length * 2);
    jugs.addTo(this.group);
    // volunteers arrive with their models
    CADRE_IDS.forEach((id) => void loadModel(id).then(() => this.addVolunteers()));
  }

  private addVolunteers() {
    if (this.volunteers.length || !CADRE_IDS.every((id) => modelNow(id))) return;
    this.stationSpots.forEach((s, i) => {
      const body = HumanBody.create(CADRE_IDS[i % 2], null, null);
      if (!body) return;
      const root = new THREE.Group();
      root.add(body.model);
      root.position.set(s.x, this.world.heightAt(s.x, s.z), s.z);
      root.rotation.y = s.h + (i % 2 ? -0.35 : 0.35);
      root.visible = false;
      this.group.add(root);
      this.volunteers.push({ body, root, x: s.x, z: s.z, cheer: 0, t: i * 1.3 });
    });
  }

  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3 | null) {
    WIND.uTime.value = (WIND.uTime.value + dt) % WIND_PERIOD;
    const c = camera.position;
    if ((this.lodAt.x - c.x) ** 2 + (this.lodAt.y - c.z) ** 2 > 36) {
      this.lodAt.set(c.x, c.z);
      this.updateLods(c.x, c.z);
    }
    // the grass field sits ahead of the camera, where the eye is
    camera.getWorldDirection(_p);
    const fl = Math.hypot(_p.x, _p.z) || 1;
    const gx = c.x + (_p.x / fl) * this.grassR * 0.42;
    const gz = c.z + (_p.z / fl) * this.grassR * 0.42;
    if ((this.grassAt.x - gx) ** 2 + (this.grassAt.y - gz) ** 2 > 6) {
      this.grassAt.set(gx, gz);
      this.updateGrass(gx, gz);
    }
    for (const v of this.volunteers) {
      const d2 = (v.x - c.x) ** 2 + (v.z - c.z) ** 2;
      v.root.visible = d2 < 85 * 85;
      if (!v.root.visible) continue;
      v.t += dt;
      // cheer when a runner comes by
      const near = focus ? (v.x - focus.x) ** 2 + (v.z - focus.z) ** 2 < 14 * 14 : false;
      v.cheer = near ? Math.min(1, v.cheer + dt * 3) : Math.max(0, v.cheer - dt);
      const pose = v.cheer > 0.5 ? 'celebrate' : 'idle';
      v.body.update({ dt, speed: 0, sprint: false, pose, grade: 0, load: 0, fatigue: 0, limp: 0, turn: 0 });
    }
  }
}

/** Canvas textures default to flipY; glTF UVs start at the top of the image. */
function gltfTexture<T extends THREE.Texture>(t: T): T {
  t.flipY = false;
  return t;
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const tex = gltfTexture(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  void loadLogo().then(() => {
    draw(ctx);
    tex.needsUpdate = true;
  });
  return tex;
}

/** Tent valance: brand red with the mark and AID STATION. */
function valanceTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 104, (ctx) => {
    ctx.fillStyle = '#c6362a';
    ctx.fillRect(0, 0, 1024, 104);
    ctx.fillStyle = '#f4efe6';
    ctx.fillRect(0, 92, 1024, 12);
    drawMark(ctx, 70, 48, 80);
    drawMark(ctx, 954, 48, 80);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 64px "Barlow Condensed", Arial, sans-serif';
    ctx.fillText('AID STATION · WATER', 512, 50);
  });
}

/** Feather flag: dark with a red edge, the mark at the top and RUCK RUSH running up the flag. */
function featherTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 1024, (ctx) => {
    ctx.fillStyle = '#16191b';
    ctx.fillRect(0, 0, 256, 1024);
    ctx.fillStyle = '#e23b2e';
    ctx.fillRect(220, 0, 36, 1024);
    drawMark(ctx, 110, 120, 150);
    ctx.save();
    ctx.translate(118, 640);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#f4efe6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 132px "Barlow Condensed", Arial, sans-serif';
    ctx.fillText('RUCK RUSH', 0, 0);
    ctx.restore();
  });
}
