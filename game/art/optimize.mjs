// Post-process raw Blender exports (art/build/**) into shipped assets
// (public/models/**) and write public/models/manifest.json.
//
//   node art/optimize.mjs
//
// Blender records intent as material custom properties (exported as glTF
// extras): rr_role, rr_factor (base colour factor), rr_alpha ('mask'),
// rr_emissive. This step turns those into real glTF material settings, then
// prunes, deduplicates and quantizes (KHR_mesh_quantization: no WASM decoder
// needed in the browser). Merged models carry the rest of their materials per
// vertex in the custom _MAT attribute, quantized like any other.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join as joinPrimitives, prune, quantize, weld } from '@gltf-transform/functions';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ART = dirname(fileURLToPath(import.meta.url));
const GAME = dirname(ART);
const BUILD = join(ART, 'build');
const OUT = join(GAME, 'public', 'models');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function listGlb(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listGlb(p)));
    else if (e.name.endsWith('.glb')) out.push(p);
  }
  return out.sort();
}

function applyMaterialIntent(doc) {
  const roles = {};
  for (const m of doc.getRoot().listMaterials()) {
    const x = m.getExtras() ?? {};
    const role = x.rr_role;
    if (Array.isArray(x.rr_factor)) m.setBaseColorFactor(x.rr_factor.slice(0, 4));
    if (x.rr_alpha === 'mask') {
      m.setAlphaMode('MASK');
      m.setAlphaCutoff(0.5);
      m.setDoubleSided(true);
    } else if (m.getAlphaMode() === 'BLEND' && role && role !== 'glass') {
      // Blender's hashed alpha exports as BLEND; opaque surfaces must not sort as transparent.
      m.setAlphaMode('OPAQUE');
    }
    if (typeof x.rr_emissive === 'number') {
      const f = m.getBaseColorFactor();
      m.setEmissiveFactor([f[0] * x.rr_emissive, f[1] * x.rr_emissive, f[2] * x.rr_emissive]);
    }
    // Garments are open shells: render their inside so sleeves and leg openings never show through.
    if (['kit_top', 'kit_under', 'kit_bottom', 'kit_vest', 'webbing'].includes(role)) m.setDoubleSided(true);
    if (role) {
      m.setExtras({ role });
      roles[m.getName()] = role;
    }
    // Clothing and skin are matte; the exporter's defaults are too shiny.
    if (role && !['reflective', 'metal', 'glass'].includes(role)) {
      m.setMetallicFactor(0);
      m.setRoughnessFactor(Math.max(m.getRoughnessFactor(), role === 'skin' ? 0.62 : 0.82));
    }
  }
  return roles;
}

// Roles the game paints a canvas texture onto at runtime (brand banners, the rucks with their
// patch): their UVs must survive even though the file has no texture for them.
const runtimeTextured = (role) => typeof role === 'string' && (role.startsWith('banner') || role === 'ruck');

/** prune()'s attribute cleanup, minus the runtime-textured UVs it would also remove. */
function dropUnusedAttributes(doc) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      if (!mat) continue;
      const textured =
        runtimeTextured(mat.getExtras()?.role) ||
        [mat.getBaseColorTexture(), mat.getNormalTexture(), mat.getEmissiveTexture(), mat.getOcclusionTexture(), mat.getMetallicRoughnessTexture()].some(Boolean);
      for (const s of prim.listSemantics()) {
        const unused = (!textured && (s.startsWith('TEXCOORD_') || s === 'TANGENT')) || (s.startsWith('COLOR_') && s !== 'COLOR_0');
        if (unused) prim.setAttribute(s, null);
      }
    }
  }
}

// Empties the renderer attaches things to (keep them even though they hold nothing).
const anchor = (name) => /(^|_)(socket|mount)(_|$)/.test(name);

/** Leaf nodes left empty by join(), except the anchors. */
function dropEmptyNodes(doc) {
  let removed = true;
  while (removed) {
    removed = false;
    for (const node of doc.getRoot().listNodes()) {
      if (node.getMesh() || node.getSkin() || node.getCamera() || node.listChildren().length || anchor(node.getName())) continue;
      // only nodes inside a prop: top-level nodes are the props themselves
      if (!node.listParents().some((p) => p.propertyType === 'Node')) continue;
      node.dispose();
      removed = true;
    }
  }
}

async function processFile(src) {
  const doc = await io.read(src);
  const roles = applyMaterialIntent(doc);
  const skinned = doc.getRoot().listSkins().length > 0;
  await doc.transform(
    weld(),
    dedup(),
    // props: merge sibling parts that share a material (one draw call each). Characters and
    // rucks arrive as one mesh with one material already (merged in Blender: an atlas and
    // vertex colours), and join() would skip skinned meshes anyway.
    // Only parts inside a prop are joined, never the props themselves (top-level nodes).
    // join()'s own cleanup prunes every empty leaf node, sockets and flag mounts included, so it
    // is off here and dropEmptyNodes() removes only the leftovers.
    ...(skinned ? [] : [joinPrimitives({ keepNamed: false, cleanup: false, filter: (node) => node.listParents().some((p) => p.propertyType === 'Node') }), dropEmptyNodes]),
    dropUnusedAttributes,
    // keepLeaves: sockets are empty nodes the renderer attaches gear to
    prune({ keepAttributes: true, keepLeaves: true }),
    // one quantization volume for the whole file: per-mesh volumes would give every
    // skinned mesh its own copy of the skin (different inverse bind matrices)
    // _MAT (team tint, roughness, metalness, emissive per vertex) needs no more than 8 bits.
    // Rucks are flat-coloured parts with no normal map, merged into one mesh that carries its
    // colour per vertex: 8-bit normals are plenty there, and keep gear.glb near the size it had
    // as separate parts. (Colours stay 16-bit: 8-bit linear visibly shifts the near-black webbing.)
    quantize({ quantizePosition: 14, quantizeNormal: Object.values(roles).includes('ruck') ? 8 : 10, quantizeTexcoord: 12, quantizeColor: 16, quantizeWeight: 8, quantizeGeneric: 8, quantizationVolume: 'scene' }),
    // ...so the copies quantize() made are identical again and collapse to one skin
    dedup(),
  );
  const rel = relative(BUILD, src);
  const dst = join(OUT, rel);
  await mkdir(dirname(dst), { recursive: true });
  await io.write(dst, doc);
  const tris = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
  const s = await stat(dst);
  const metaPath = src.replace(/\.glb$/, '.json');
  const meta = await readFile(metaPath, 'utf8').then(JSON.parse).catch(() => ({}));
  const prims = doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().length, 0);
  return { ...meta, file: relative(OUT, dst), kb: Math.round(s.size / 1024), glbTris: tris, drawCalls: prims, skins: doc.getRoot().listSkins().length, roles };
}

const files = await listGlb(BUILD);
if (!files.length) {
  console.error('No raw exports in art/build. Run the Blender scripts first (see art/README.md).');
  process.exit(1);
}
const manifest = { version: 2, generated: 'art/optimize.mjs', assets: {} };
for (const f of files) {
  const r = await processFile(f);
  manifest.assets[basename(f, '.glb')] = r;
  console.log(`${r.file.padEnd(28)} ${String(r.kb).padStart(5)} KB  ${String(r.glbTris).padStart(6)} tris  ${String(r.drawCalls).padStart(3)} draws  ${r.skins} skins`);
}
await writeFile(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log(`wrote ${relative(GAME, join(OUT, 'manifest.json'))}`);
