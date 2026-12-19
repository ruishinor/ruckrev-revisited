// Runtime loader for the Blender-generated models in public/models (built by game/art,
// see art/README.md). Models stream in the background: a view shows the procedural
// fallback figure until its model has arrived, then swaps.
import * as THREE from 'three';
import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type * as SkeletonUtilsNS from 'three/addons/utils/SkeletonUtils.js';
import { RUCKER_VARIANTS, TEAM_COLORS } from '../shared/constants';
import { drawMark, loadLogo } from './textures';

export interface AssetMeta {
  file: string;
  kb: number;
  role?: string;
  sex?: string;
  height?: number;
  rucks?: Record<string, { w: number; d: number; h: number }>;
}

interface Manifest {
  version: number;
  assets: Record<string, AssetMeta>;
}

export const RUCKER_IDS = Array.from({ length: RUCKER_VARIANTS }, (_, i) => `r${i + 1}`);
export const CADRE_IDS = ['cadre_m', 'cadre_f'] as const;

// The loader and SkeletonUtils are a separate chunk, fetched with the first model, so the
// title screen doesn't wait for them.
let loaderP: Promise<GLTFLoader> | null = null;
let SkeletonUtils: typeof SkeletonUtilsNS | null = null;
function getLoader(): Promise<GLTFLoader> {
  loaderP ??= Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/utils/SkeletonUtils.js')]).then(([l, su]) => {
    SkeletonUtils = su;
    return new l.GLTFLoader();
  });
  return loaderP;
}
let manifestP: Promise<Manifest | null> | null = null;
const pending = new Map<string, Promise<GLTF | null>>();
const loaded = new Map<string, GLTF>();
let enabled = !/[?&]lite=1\b/.test(typeof location === 'undefined' ? '' : location.search);

/** Turn the detailed models off (e.g. `?lite=1`, or a device that can't keep up). */
export function setModelsEnabled(on: boolean) {
  enabled = on;
}

export function modelsEnabled() {
  return enabled;
}

export function getManifest(): Promise<Manifest | null> {
  manifestP ??= fetch('/models/manifest.json')
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
    .catch(() => null);
  return manifestP;
}

/** Start loading a model once; resolves with it, or null when it is unavailable. */
export function loadModel(id: string): Promise<GLTF | null> {
  if (!enabled) return Promise.resolve(null);
  let p = pending.get(id);
  if (!p) {
    p = getManifest()
      .then(async (m) => {
        const meta = m?.assets[id];
        if (!meta) return null;
        const gltf = await (await getLoader()).loadAsync(`/models/${meta.file}`);
        prepare(gltf);
        loaded.set(id, gltf);
        return gltf;
      })
      .catch((e: unknown) => {
        console.warn(`model ${id} unavailable`, e);
        return null;
      });
    pending.set(id, p);
  }
  return p;
}

/** The model if it has already loaded (no waiting). */
export function modelNow(id: string): GLTF | undefined {
  return enabled ? loaded.get(id) : undefined;
}

/** Warm the cache with the models a match is about to show (the local player's first). */
export function preloadRuckers(skins: number[]) {
  void loadModel('gear');
  for (const s of skins) void loadModel(riderId(s));
}

export function riderId(skin: number): string {
  return RUCKER_IDS[((skin % RUCKER_IDS.length) + RUCKER_IDS.length) % RUCKER_IDS.length];
}

/** glTF's _MAT arrives as _mat; the shaders read it as aMat. */
function renameMaterialValues(g: THREE.BufferGeometry) {
  if (g.attributes._mat && !g.attributes.aMat) {
    g.setAttribute('aMat', g.attributes._mat);
    g.deleteAttribute('_mat');
  }
}

function prepare(gltf: GLTF) {
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    renameMaterialValues(m.geometry);
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    // characters and rucks are one mesh each now: the whole of it casts the shadow
    m.castShadow = true;
    m.receiveShadow = false;
    for (const mat of mats) {
      // the pipeline bakes the look into factors; keep the shading cheap and matte
      const s = mat as THREE.MeshStandardMaterial;
      if (s.isMeshStandardMaterial) s.envMapIntensity = 0;
    }
  });
}

/** One Skeleton for every skinned part of a character, so bones update once per frame. */
function shareSkeleton(root: THREE.Object3D): THREE.Skeleton | null {
  let shared: THREE.Skeleton | null = null;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    if (!shared) shared = m.skeleton;
    else if (m.skeleton !== shared && sameBind(m.skeleton, shared)) m.bind(shared, m.bindMatrix);
  });
  return shared;
}

function sameBind(a: THREE.Skeleton, b: THREE.Skeleton): boolean {
  if (a.bones.length !== b.bones.length) return false;
  for (let i = 0; i < a.bones.length; i++) {
    if (a.bones[i] !== b.bones[i]) return false;
    const x = a.boneInverses[i].elements;
    const y = b.boneInverses[i].elements;
    for (let k = 0; k < 16; k++) if (Math.abs(x[k] - y[k]) > 1e-5) return false;
  }
  return true;
}

// Skinned bounds don't follow the bones; one generous sphere (character space) covers
// every pose, including the burpee plank and the carried drape.
const BODY_SPHERE = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);

/**
 * Per-vertex material values of the merged models (art/blender/build_ruckers.py merge_character,
 * build_gear.py), in the aMat attribute: x = tint by the team colour (the tee), y = roughness,
 * z = metalness, w = emissive as a share of the base colour. One material, so one draw call,
 * for a whole character with its skin, kit, hair and gear.
 */
function useMaterialValues(m: THREE.MeshStandardMaterial, team: THREE.Color) {
  const uTeam = { value: team };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTeam = uTeam;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMat;\nvarying vec4 vMat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTeam;\nvarying vec4 vMat;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), uTeam, vMat.x);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vMat.y;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMat.z;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vMat.w;');
  };
  m.customProgramCacheKey = () => 'rr-material-values';
}

const WHITE = new THREE.Color(1, 1, 1);
const teamCache = new Map<string, THREE.Material>();
/** The character's material for a team (null: no team, e.g. course staff): only the tint differs. */
function teamMaterial(mat: THREE.MeshStandardMaterial, team: number | null): THREE.Material {
  const key = `${mat.uuid}:${team}`;
  let t = teamCache.get(key);
  if (!t) {
    const c = mat.clone();
    useMaterialValues(c, team === null ? WHITE : new THREE.Color(TEAM_COLORS[team] ?? TEAM_COLORS[0]));
    teamCache.set(key, c);
    t = c;
  }
  return t;
}

/**
 * For pages that load a character with their own GLTFLoader (the lookdev page): give it the
 * game's material, the tee in `tee` (or untinted with null).
 */
export function wearColours(root: THREE.Object3D, tee: THREE.ColorRepresentation | null) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    renameMaterialValues(m.geometry);
    const mat = m.material as THREE.MeshStandardMaterial;
    if (Array.isArray(m.material) || mat.userData?.role !== 'character') return;
    const c = mat.clone();
    c.envMapIntensity = 0;
    useMaterialValues(c, tee === null ? WHITE : new THREE.Color(tee));
    m.material = c;
  });
}

/** A posable copy of a character model: team-coloured tee, one draw call, shared skeleton. */
export function instantiateCharacter(id: string, team: number | null): THREE.Object3D | null {
  const g = modelNow(id);
  if (!g) return null;
  // loaded with the loader, so it is there whenever a model is
  const root = SkeletonUtils!.clone(g.scene);
  shareSkeleton(root);
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    if (m.isSkinnedMesh) m.boundingSphere = BODY_SPHERE.clone();
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!Array.isArray(m.material) && mat.userData?.role === 'character') m.material = teamMaterial(mat, team);
  });
  return root;
}

/** Ruck model for a pack weight in lb; its flag mount is the child named `<id>_mount_flag`. */
export function instantiateRuck(packLb: number): { ruck: THREE.Object3D; mount: THREE.Object3D | null } | null {
  const g = modelNow('gear');
  if (!g) return null;
  const id = packLb >= 40 ? 'ruck_45' : packLb >= 28 ? 'ruck_30' : packLb >= 18 ? 'ruck_20' : 'ruck_10';
  const src = g.scene.getObjectByName(id);
  if (!src) return null;
  const ruck = src.clone(true);
  ruck.position.set(0, 0, 0);
  ruck.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material as THREE.Material).userData?.role === 'ruck') m.material = ruckMaterial();
  });
  return { ruck, mount: ruck.getObjectByName(`${id}_mount_flag`) ?? null };
}

let ruckMat: THREE.MeshStandardMaterial | null = null;
/**
 * Every ruck's one material (art/blender/build_gear.py merges each ruck into one mesh): the
 * colours are vertex colours, the roughness is in aMat, and the map is the canvas below. Its top
 * half is the brand patch, the hex mark on a dark ground (3:2, like the patches), redrawn when the
 * logo image arrives; under it a band of that ground for the patch's edges, then white for
 * every other face.
 */
function ruckMaterial(): THREE.MeshStandardMaterial {
  if (ruckMat) return ruckMat;
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 256;
  const draw = () => {
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#16191b';
    ctx.fillRect(0, 0, 192, 192);
    drawMark(ctx, 96, 64, 112);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 192, 192, 64);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // glTF UVs start at the top of the image
  tex.flipY = false;
  ruckMat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0 });
  ruckMat.userData.role = 'ruck';
  useMaterialValues(ruckMat, WHITE);
  void loadLogo().then(() => {
    draw();
    tex.needsUpdate = true;
  });
  return ruckMat;
}
