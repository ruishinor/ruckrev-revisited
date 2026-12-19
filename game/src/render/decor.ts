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

/**
 * Every part of one prop as an InstancedMesh, filled with the same placements. The placements
 * in view come first: the colour pass draws only those, the shadow pass all of them (a shadow
 * can reach into the view from a tree behind the camera).
 */
class InstancedProp {
  readonly meshes: THREE.InstancedMesh[] = [];
  private total = 0;
  private inView = 0;
  constructor(
    private parts: PropPart[],
    capacity: number,
    material: (role: string) => THREE.Material,
    shadows: boolean,
    name = '',
  ) {
    for (const p of parts) {
      const im = new THREE.InstancedMesh(p.geometry, material(p.role), Math.max(1, capacity));
      im.name = parts.length > 1 ? `${name}:${p.role}` : name;
      im.castShadow = shadows && !p.role.startsWith('banner');
      im.receiveShadow = false;
      im.count = 0;
      // the sets span the course; per-set culling would almost never skip one
      im.frustumCulled = false;
      if (im.castShadow) {
        im.onBeforeRender = () => (im.count = this.inView);
        im.onBeforeShadow = () => (im.count = this.total);
      }
      this.meshes.push(im);
    }
  }

  set(i: number, placement: THREE.Matrix4) {
    for (let k = 0; k < this.parts.length; k++) this.meshes[k].setMatrixAt(i, _m.multiplyMatrices(placement, this.parts[k].matrix));
  }

  /** `count` placements were set, the first `inView` of them in view. */
  commit(count: number, inView = count) {
    this.total = count;
    this.inView = inView;
    for (const im of this.meshes) {
      im.count = im.castShadow ? count : inView;
      // an empty level draws nothing, but would still set up its program every frame
      im.visible = im.count > 0;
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
  /** cull: may leave out items outside the view (levels that cast shadows keep every item, for the shadow pass). */
  levels: { prop: InstancedProp; until: number; cull: boolean }[];
  items: Item[];
}

/** Items nearer than this always draw: a wide canopy beside the camera can reach into the view. */
const KEEP_NEAR = 24;
/** Margin added to half the horizontal field of view when leaving out items behind and beside the camera. */
const VIEW_MARGIN = (30 * Math.PI) / 180;
/** The camera may turn this far before the sets are re-culled (well inside VIEW_MARGIN). */
const RECULL_TURN = Math.cos((10 * Math.PI) / 180);

/** Cosine of the half-angle of the horizontal cone that holds everything in view, with margin; -1 for all around. */
function viewCone(camera: THREE.Camera): number {
  const pc = camera as THREE.PerspectiveCamera;
  if (!pc.isPerspectiveCamera) return -1;
  const half = Math.atan(Math.tan((pc.fov * Math.PI) / 360) * pc.aspect) + VIEW_MARGIN;
  return half >= Math.PI ? -1 : Math.cos(half);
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

/**
 * Props that never move (stakes, flag poles, aid stations, arch frames), pre-placed and merged
 * into one mesh per shadow setting: one draw call for the lot instead of one per prop.
 */
class StaticBatch {
  private pieces: { geo: THREE.BufferGeometry; m: THREE.Matrix4; shadow: boolean }[] = [];

  add(parts: PropPart[], placement: THREE.Matrix4, shadow: boolean) {
    for (const p of parts) this.pieces.push({ geo: p.geometry, m: placement.clone().multiply(p.matrix), shadow });
  }

  /** The merged meshes: casters and non-casters apart where there are shadows, else together. */
  build(material: THREE.Material, shadows: boolean): THREE.Mesh[] {
    const groups = shadows ? [this.pieces.filter((p) => p.shadow), this.pieces.filter((p) => !p.shadow)] : [this.pieces];
    return groups
      .filter((g) => g.length)
      .map((g, i) => {
        const mesh = new THREE.Mesh(mergePieces(g), material);
        mesh.name = shadows ? (i === 0 ? 'static_props' : 'static_props_noshadow') : 'static_props';
        mesh.castShadow = shadows && g[0].shadow;
        mesh.matrixAutoUpdate = false;
        return mesh;
      });
  }
}

/** One float geometry (position, normal, vertex colour) from transformed copies of quantized props. */
function mergePieces(pieces: { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[]): THREE.BufferGeometry {
  let nv = 0;
  let ni = 0;
  for (const p of pieces) {
    nv += p.geo.attributes.position.count;
    ni += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3);
  const nrm = new Float32Array(nv * 3);
  const col = new Float32Array(nv * 3);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  let vo = 0;
  let io = 0;
  for (const p of pieces) {
    const P = p.geo.attributes.position;
    const N = p.geo.attributes.normal;
    const C = p.geo.attributes.color;
    nm.getNormalMatrix(p.m);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(p.m).toArray(pos, (vo + i) * 3);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nrm, (vo + i) * 3);
      if (C) v.fromBufferAttribute(C, i).toArray(col, (vo + i) * 3);
      else v.set(1, 1, 1).toArray(col, (vo + i) * 3);
    }
    // a mirroring placement turns the triangles inside out
    const flip = p.m.determinant() < 0;
    const I = p.geo.index;
    const n = I ? I.count : P.count;
    for (let t = 0; t < n; t += 3) {
      const a = (I ? I.getX(t) : t) + vo;
      const b = (I ? I.getX(t + 1) : t + 1) + vo;
      const c = (I ? I.getX(t + 2) : t + 2) + vo;
      idx[io++] = a;
      idx[io++] = flip ? c : b;
      idx[io++] = flip ? b : c;
    }
    vo += P.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

const GRASS_CELL = 1.3;

export class Decor {
  readonly group = new THREE.Group();
  /** Start/finish and checkpoint arches, in checkpoint order. */
  readonly gates: THREE.Group[] = [];
  private lodSets: LodSet[] = [];
  private outLevel: number[] = [];
  private outItem: Item[] = [];
  private lodAt = new THREE.Vector2(1e9, 1e9);
  /** Horizontal view direction and cone the sets were last culled with. */
  private lodDir = new THREE.Vector2(0, 0);
  private lodCone = 2;
  private grass: InstancedProp[];
  private grassAt = new THREE.Vector2(1e9, 1e9);
  private grassR: number;
  private grassNoise = new Noise2D(612);
  private volunteers: Volunteer[] = [];
  private stationSpots: { x: number; z: number; h: number }[] = [];
  private mats = new Map<string, THREE.Material>();
  private statics = new StaticBatch();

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
    this.grass = ['grass_a', 'grass_b'].map((n) => new InstancedProp(withSway(upright(propParts(gltf, n)), 0.09), cap, material, false, n));
    for (const g of this.grass) g.addTo(this.group);
    // stakes with flagging tape, alternating sides like the old markers
    const T = W.trail;
    const stakeCount = Math.floor(T.length / 22);
    const stake = propParts(gltf, 'stake');
    for (let i = 0; i < stakeCount; i++) {
      const s = i * 22 + 11;
      const [x, z] = T.point(s);
      const [tx, tz] = T.tangent(s);
      const side = i % 2 ? 1 : -1;
      const px = x - tz * (W.trailHalfWidth + 0.9) * side;
      const pz = z + tx * (W.trailHalfWidth + 0.9) * side;
      this.statics.add(stake, place(px, W.heightAt(px, pz) - 0.05, pz, i * 1.7), false);
    }

    this.buildArches();
    this.buildStations(hi);
    for (const m of this.statics.build(this.material('prop'), hi)) this.group.add(m);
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
    // neighbouring levels that only differ in reach are one level (low quality: the near trees
    // cast no shadows, so the near and middle levels are the same mesh and one draw call)
    const merged: [string, number, boolean, number?][] = [];
    for (const l of levels) {
      const last = merged[merged.length - 1];
      if (last && last[0] === l[0] && last[2] === l[2] && (last[3] ?? 0) === (l[3] ?? 0)) last[1] = l[1];
      else merged.push([...l]);
    }
    const set: LodSet = {
      levels: merged.map(([name, until, shadows, sway]) => ({
        prop: new InstancedProp(withSway(propParts(this.gltf, name), sway ?? 0), items.length, m, shadows, `${name}<${until}`),
        until,
        cull: !shadows,
      })),
      items,
    };
    for (const l of set.levels) l.prop.addTo(this.group);
    this.lodSets.push(set);
  }

  /**
   * Fill each level with the items in its distance band. Levels that cast no shadows leave out
   * items outside the horizontal view cone (cosine `cone`, around the direction fx, fz): their
   * triangles would only be clipped.
   */
  private updateLods(cx: number, cz: number, fx: number, fz: number, cone: number) {
    const keep2 = KEEP_NEAR * KEEP_NEAR;
    const outK = this.outLevel;
    const outT = this.outItem;
    for (const set of this.lodSets) {
      const L = set.levels;
      const lim = L.map((l) => l.until * l.until);
      const n = L.map(() => 0);
      outK.length = outT.length = 0;
      for (const t of set.items) {
        const dx = t.x - cx;
        const dz = t.z - cz;
        const d2 = dx * dx + dz * dz;
        for (let k = 0; k < L.length; k++) {
          if (d2 < lim[k]) {
            if (d2 > keep2 && dx * fx + dz * fz < cone * Math.sqrt(d2)) {
              // out of view: only a level that casts shadows still needs it, after the ones in view
              if (!L[k].cull) {
                outK.push(k);
                outT.push(t);
              }
              break;
            }
            L[k].prop.set(n[k]++, t.m);
            break;
          }
        }
      }
      const inView = n.slice();
      for (let i = 0; i < outK.length; i++) L[outK[i]].prop.set(n[outK[i]]++, outT[i].m);
      L.forEach((l, k) => l.prop.commit(n[k], inView[k]));
    }
  }

  /**
   * Re-seed the tufts in a circle around (cx, cz), leaving out those outside the view cone
   * from the camera at (ex, ez). Each grid cell hashes to the same tuft every time.
   */
  private updateGrass(cx: number, cz: number, ex: number, ez: number, fx: number, fz: number, cone: number) {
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
        const vx = x - ex;
        const vz = z - ez;
        const v2 = vx * vx + vz * vz;
        if (v2 > 16 && vx * fx + vz * fz < cone * Math.sqrt(v2)) continue;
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
      // stand on the lower of the two feet
      const half = start ? 5.5 : 4.7;
      const cx = Math.cos(cp.heading);
      const cz = -Math.sin(cp.heading);
      const y = Math.min(W.heightAt(cp.x + cx * half, cp.z + cz * half), W.heightAt(cp.x - cx * half, cp.z - cz * half), W.heightAt(cp.x, cp.z)) - 0.1;
      g.position.set(cp.x, y, cp.z);
      g.rotation.y = cp.heading;
      g.name = start ? 'arch_start' : `arch_cp${cp.i}`;
      g.updateMatrix();
      const parts = propParts(this.gltf, start ? 'arch_start' : 'arch_cp');
      // the frame joins the static batch; the banner, with this arch's own text, stays apart
      this.statics.add(
        parts.filter((p) => !p.role.startsWith('banner')),
        g.matrix,
        true,
      );
      for (const part of parts.filter((p) => p.role.startsWith('banner'))) {
        const mat = new THREE.MeshBasicMaterial({ map: gltfTexture(bannerTexture(start ? 'RUCK RUSH' : `CHECKPOINT ${cp.i}`, start ? 'START / FINISH · RUCKINGREVOLUTION.ORG' : cp.name.toUpperCase())) });
        const mesh = new THREE.Mesh(part.geometry, mat);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(part.matrix);
        g.add(mesh);
      }
      this.gates.push(g);
      this.group.add(g);
    }
    // feather flags beside the start arch and each checkpoint
    const flagParts = propParts(this.gltf, 'feather_flag');
    const flagPoles = flagParts.filter((p) => !p.role.startsWith('banner'));
    const flags = new InstancedProp(
      flagParts.filter((p) => p.role.startsWith('banner')),
      W.checkpoints.length * 4,
      (r) => this.material(r),
      true,
      'feather_flag',
    );
    let n = 0;
    for (const cp of W.checkpoints) {
      const start = cp.i === 0;
      const along = [Math.sin(cp.heading), Math.cos(cp.heading)];
      const across = [Math.cos(cp.heading), -Math.sin(cp.heading)];
      const spots = start ? [[-7.6, -3], [7.6, -3], [-7.6, 3], [7.6, 3]] : [[-6.4, -2.5], [6.4, 2.5]];
      for (const [a, b] of spots) {
        const x = cp.x + across[0] * a + along[0] * b;
        const z = cp.z + across[1] * a + along[1] * b;
        const m = place(x, W.heightAt(x, z) - 0.05, z, cp.heading + (a < 0 ? Math.PI : 0) + 0.3);
        flags.set(n++, m);
        this.statics.add(flagPoles, m, true);
      }
    }
    flags.commit(n);
    flags.addTo(this.group);
  }

  /** An aid station at every third water spot: canopy, table, coolers and a volunteer. */
  private buildStations(shadows: boolean) {
    const W = this.world;
    const spots = W.pickupSpots.filter((p) => p.k === 'w').filter((_, i) => i % 3 === 1);
    const tentParts = propParts(this.gltf, 'tent');
    // the valance keeps its own (textured) material: instanced; the rest joins the static batch
    const valances = new InstancedProp(
      tentParts.filter((p) => p.role.startsWith('banner')),
      spots.length,
      (r) => this.material(r),
      shadows,
      'tent',
    );
    const tent = tentParts.filter((p) => !p.role.startsWith('banner'));
    const table = propParts(this.gltf, 'table');
    const jug = propParts(this.gltf, 'jug');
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
      const tm = place(cx, W.heightAt(cx, cz) - 0.05, cz, face);
      valances.set(i, tm);
      this.statics.add(tent, tm, shadows);
      const [bx, bz] = at(W.trailHalfWidth + 2.6, 0);
      const by = W.heightAt(bx, bz) - 0.03;
      this.statics.add(table, place(bx, by, bz, face), shadows);
      const ax = Math.cos(face);
      const az = -Math.sin(face);
      this.statics.add(jug, place(bx + ax * 0.5, by + 0.75, bz + az * 0.5, face + 0.4), false);
      this.statics.add(jug, place(bx - ax * 0.45, by + 0.75, bz - az * 0.45, face - 0.9), false);
      const [vx, vz] = at(W.trailHalfWidth + 3.5, (i % 2 ? 1 : -1) * 1.3);
      this.stationSpots.push({ x: vx, z: vz, h: face });
    });
    valances.commit(spots.length);
    valances.addTo(this.group);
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
    camera.getWorldDirection(_p);
    const fl = Math.hypot(_p.x, _p.z) || 1;
    const fx = _p.x / fl;
    const fz = _p.z / fl;
    const cone = viewCone(camera);
    const turned = fx * this.lodDir.x + fz * this.lodDir.y < RECULL_TURN || Math.abs(cone - this.lodCone) > 0.02;
    if (turned || (this.lodAt.x - c.x) ** 2 + (this.lodAt.y - c.z) ** 2 > 36) {
      this.lodAt.set(c.x, c.z);
      this.lodDir.set(fx, fz);
      this.lodCone = cone;
      this.updateLods(c.x, c.z, fx, fz, cone);
    }
    // the grass field sits ahead of the camera, where the eye is
    const gx = c.x + fx * this.grassR * 0.42;
    const gz = c.z + fz * this.grassR * 0.42;
    if ((this.grassAt.x - gx) ** 2 + (this.grassAt.y - gz) ** 2 > 6) {
      this.grassAt.set(gx, gz);
      this.updateGrass(gx, gz, c.x, c.z, fx, fz, cone);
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
