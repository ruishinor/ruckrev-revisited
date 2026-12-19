// Check the shipped models against the style guide (art/STYLE.md) and the budgets in
// art/palette.json.
//
//   npm run art:check          (node art/check.mjs)
//
// Every line is a rule from STYLE.md. A failed rule exits with code 1, so this can gate CI
// or a commit; warnings are printed but do not fail.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ART = dirname(fileURLToPath(import.meta.url));
const GAME = dirname(ART);
const MODELS = join(GAME, 'public', 'models');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const palette = JSON.parse(await readFile(join(ART, 'palette.json'), 'utf8'));
const B = palette.budgets;
const manifest = JSON.parse(await readFile(join(MODELS, 'manifest.json'), 'utf8'));

let failed = 0;
let warned = 0;
const ok = (msg) => console.log(`  ok    ${msg}`);
const fail = (msg) => {
  failed++;
  console.log(`  FAIL  ${msg}`);
};
const warn = (msg) => {
  warned++;
  console.log(`  warn  ${msg}`);
};
const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
const section = (name) => console.log(`\n${name}`);

// --- palette ------------------------------------------------------------------
section('palette');
const hex = /^#[0-9a-f]{6}$/i;
const badHex = Object.entries(palette.colors).filter(([, v]) => !hex.test(v));
check(!badHex.length, `every colour is #rrggbb${badHex.length ? `: ${badHex.map(([k]) => k).join(', ')}` : ''}`);

// names the Blender scripts look up must exist (an unknown name is parsed as a hex and breaks the build)
const used = new Set();
for (const f of await readdir(join(ART, 'blender'))) {
  if (!f.endsWith('.py')) continue;
  const src = await readFile(join(ART, 'blender', f), 'utf8');
  for (const m of src.matchAll(/\b(?:col|color)\(\s*'([a-z_0-9]+)'/g)) used.add(m[1]);
}
const missing = [...used].filter((n) => !(n in palette.colors));
check(!missing.length, `${used.size} palette names used by the Blender scripts all exist${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`);

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const near = (a, b, tol) => rgb(a).every((v, i) => Math.abs(v - rgb(b)[i]) <= tol);
const toHex = (f) => '#' + f.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');

// the renderer's own colour tables follow the palette
const constants = await readFile(join(GAME, 'src', 'shared', 'constants.ts'), 'utf8');
const team = constants.match(/TEAM_COLORS\s*=\s*\[\s*'(#[0-9a-f]{6})',\s*'(#[0-9a-f]{6})'/i);
if (team) {
  check(team[1].toLowerCase() === palette.colors.team_red && team[2].toLowerCase() === palette.colors.team_blue, `team colours in src/shared/constants.ts match team_red / team_blue`);
} else warn('could not read TEAM_COLORS from src/shared/constants.ts');
const worldSrc = await readFile(join(GAME, 'src', 'shared', 'world.ts'), 'utf8');
const terrainKeys = { Trail: 'trail', Grass: 'grass', Sand: 'sand', Mud: 'mud', Rock: 'rock' };
for (const m of worldSrc.matchAll(/name: '([A-Za-z ]+)',[^\n]*color: \[([\d., ]+)\]/g)) {
  const key = terrainKeys[m[1]];
  if (!key) continue;
  const c = toHex(m[2].split(',').map(Number));
  if (near(c, palette.colors[key], 12)) ok(`terrain ${m[1]} ${c} is within 12/255 of palette ${key} ${palette.colors[key]}`);
  else warn(`terrain ${m[1]} ${c} drifted from palette ${key} ${palette.colors[key]}`);
}

// --- manifest -----------------------------------------------------------------
section('manifest');
const assets = manifest.assets;
for (const [id, a] of Object.entries(assets)) check(existsSync(join(MODELS, a.file)), `${id}: ${a.file} exists`);
const variants = Number(constants.match(/RUCKER_VARIANTS\s*=\s*(\d+)/)?.[1] ?? 0);
const ruckerIds = Array.from({ length: variants }, (_, i) => `r${i + 1}`);
check(variants > 0 && ruckerIds.every((id) => assets[id]), `all ${variants} rucker variants (RUCKER_VARIANTS) are built`);
check(['cadre_m', 'cadre_f', 'gear', 'props'].every((id) => assets[id]), 'cadre_m, cadre_f, gear and props are built');

const docs = new Map();
const doc = async (id) => {
  if (!docs.has(id)) docs.set(id, await io.read(join(MODELS, assets[id].file)));
  return docs.get(id);
};
const role = (prim) => prim.getMaterial()?.getExtras()?.role;
function textureCheck(id, d, max = B.texture_max_px) {
  const big = d
    .getRoot()
    .listTextures()
    .filter((t) => {
      const s = t.getSize();
      return s && Math.max(s[0], s[1]) > max;
    });
  check(!big.length, `${id}: no texture over ${max} px`);
}
// Merged models (characters, rucks) carry their materials per vertex in _MAT:
// x team tint, y roughness, z metalness, w emissive (a fraction of the base colour).
function materialValues(d) {
  const out = { verts: 0, tinted: 0, emissive: 0, metal: 0, shiny: 0, missing: 0 };
  const v = [];
  for (const prim of d.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const a = prim.getAttribute('_MAT');
    if (!a) {
      out.missing++;
      continue;
    }
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, v);
      out.verts++;
      if (v[0] > 0.5) out.tinted++;
      if (v[3] > 0) out.emissive++;
      if (v[2] > 0) out.metal++;
      // matte unless the part is meant to shine: the reflective trim is the only metal
      else if (v[1] < 0.6) out.shiny++;
    }
  }
  return out;
}

// --- characters -----------------------------------------------------------------
section('characters');
for (const id of [...ruckerIds, 'cadre_m', 'cadre_f'].filter((i) => assets[i])) {
  const a = assets[id];
  const cadre = a.role === 'cadre';
  const d = await doc(id);
  const root = d.getRoot();
  const skins = root.listSkins();
  const names = new Set(root.listNodes().map((n) => n.getName()));
  const sockets = ['socket_ruck', 'socket_head', 'socket_hand_l', 'socket_hand_r'].filter((s) => !names.has(s));
  const roles = root.listMaterials().map((m) => m.getExtras()?.role);
  const mv = materialValues(d);
  const fails = [];
  if (skins.length !== 1) fails.push(`${skins.length} skins (want 1: one shared skeleton)`);
  else if (skins[0].listJoints().length !== B.rucker_bones) fails.push(`${skins[0].listJoints().length} bones (want ${B.rucker_bones})`);
  if (sockets.length) fails.push(`missing ${sockets.join(', ')}`);
  // one body, one atlas material the game swaps for its team-tinted copy
  if (roles.length !== 1 || roles[0] !== 'character') fails.push(`materials ${roles.join(', ')} (want one, role character)`);
  if (mv.missing) fails.push('no _MAT attribute (material values per vertex)');
  // ruckers wear the team colour; course staff (cadre) wear hi-vis instead
  if (!cadre && !mv.tinted) fails.push('nothing takes the team tint (_MAT.x: the tee)');
  if (cadre && mv.tinted) fails.push(`${mv.tinted} vertices take the team tint (course staff wear no team colour)`);
  if (cadre && !mv.emissive) fails.push('no emissive vertices (_MAT.w: the hi-vis vest of the course staff)');
  if (a.glbTris > B.rucker_tris) fails.push(`${a.glbTris} tris > ${B.rucker_tris}`);
  const dc = cadre ? B.cadre_draw_calls : B.rucker_draw_calls;
  if (a.drawCalls > dc) fails.push(`${a.drawCalls} draw calls > ${dc}`);
  const kb = B.glb_kb[cadre ? 'cadre' : 'rucker'];
  if (a.kb > kb) fails.push(`${a.kb} KB > ${kb}`);
  const [hMin, hMax] = B.rucker_height_m;
  if (!(a.height >= hMin && a.height <= hMax)) fails.push(`height ${a.height} m outside ${hMin}-${hMax}`);
  if (mv.shiny) fails.push(`not matte: ${mv.shiny} vertices with roughness < 0.6 and no metal`);
  check(!fails.length, `${id}: ${a.glbTris} tris, ${a.drawCalls} draws, ${a.kb} KB, ${a.height} m${fails.length ? ` -- ${fails.join('; ')}` : ''}`);
  // every part shares one atlas, so it may be larger than a single part's texture
  textureCheck(id, d, B.character_atlas_px);
}
const kits = new Set(Object.entries(palette.colors).filter(([k]) => k.startsWith('kit_')).map(([, v]) => v.toLowerCase()));
const ruckersJson = JSON.parse(await readFile(join(ART, 'ruckers.json'), 'utf8'));
const offKit = ruckersJson.variants.filter((v) => v.bottomColor && !kits.has(v.bottomColor.toLowerCase())).map((v) => `${v.id} ${v.bottomColor}`);
check(!offKit.length, `kit colours in art/ruckers.json come from the palette's kit_* colours${offKit.length ? ` (off-palette: ${offKit.join(', ')})` : ''}`);

// --- gear -----------------------------------------------------------------------
section('gear');
{
  const d = await doc('gear');
  const nodes = d.getRoot().listNodes();
  for (const id of ['ruck_10', 'ruck_20', 'ruck_30', 'ruck_45']) {
    const n = nodes.find((x) => x.getName() === id);
    if (!n) {
      fail(`${id}: missing`);
      continue;
    }
    let draws = 0;
    let mount = false;
    n.traverse((c) => {
      draws += c.getMesh()?.listPrimitives().length ?? 0;
      if (c.getName() === `${id}_mount_flag`) mount = true;
    });
    check(mount && draws <= B.gear_draw_calls_per_ruck, `${id}: flag mount ${mount ? 'present' : 'MISSING'}, ${draws} draws (max ${B.gear_draw_calls_per_ruck})`);
  }
  const rucks = d.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).filter((p) => role(p) === 'ruck');
  check(rucks.length >= 4 && rucks.every((p) => p.getAttribute('TEXCOORD_0')), `rucks keep their UVs for the brand patch (${rucks.length})`);
  const mv = materialValues(d);
  check(!mv.missing && !mv.tinted && !mv.shiny, `rucks carry matte, untinted material values per vertex (_MAT)${mv.missing ? `; ${mv.missing} primitives without _MAT` : ''}${mv.tinted ? `; ${mv.tinted} tinted vertices` : ''}${mv.shiny ? `; ${mv.shiny} shiny vertices` : ''}`);
  check(assets.gear.kb <= B.glb_kb.gear, `gear.glb ${assets.gear.kb} KB (max ${B.glb_kb.gear})`);
  textureCheck('gear', d);
}

// --- props ----------------------------------------------------------------------
section('props');
{
  // everything src/render/decor.ts and src/render/props.ts ask for
  const required = [
    ...['pine_a', 'pine_b', 'pine_c', 'birch_a', 'birch_b'].flatMap((n) => [n, `${n}_lod`, `${n}_far`]),
    ...['bush_a', 'bush_b'].flatMap((n) => [n, `${n}_lod`]),
    ...['rock_a', 'rock_b', 'rock_c'].flatMap((n) => [n, `${n}_lod`]),
    'grass_a', 'grass_b', 'stake', 'table', 'jug', 'tent', 'feather_flag', 'arch_start', 'arch_cp',
    'pickup_water', 'pickup_electro', 'pickup_plate',
  ];
  const cat = (n) =>
    /_far$/.test(n) ? 'tree_far'
      : /^(pine|birch)_[a-z]_lod$/.test(n) ? 'tree_lod'
        : /^(pine|birch)_[a-z]$/.test(n) ? 'tree'
          : /^bush_[a-z]_lod$/.test(n) ? 'bush_lod'
            : /^bush_/.test(n) ? 'bush'
              : /^rock_[a-z]_lod$/.test(n) ? 'rock_lod'
                : /^rock_/.test(n) ? 'rock'
                  : /^grass_/.test(n) ? 'grass'
                    : /^pickup_/.test(n) ? 'pickup'
                      : /^(tent|feather_flag|arch_)/.test(n) ? 'landmark'
                        : 'small';
  const d = await doc('props');
  const top = d.getRoot().listScenes()[0].listChildren();
  const byName = new Map(top.map((n) => [n.getName(), n]));
  const absent = required.filter((n) => !byName.has(n));
  check(!absent.length, `all ${required.length} props the game uses are in props.glb${absent.length ? ` (missing: ${absent.join(', ')})` : ''}`);
  const tris = assets.props.tris ?? {};
  const over = Object.entries(tris).filter(([n, t]) => t > B.prop_tris[cat(n)]);
  check(!over.length, `every prop within its triangle budget${over.length ? `: ${over.map(([n, t]) => `${n} ${t} > ${B.prop_tris[cat(n)]} (${cat(n)})`).join(', ')}` : ''}`);
  check(assets.props.glbTris <= B.prop_tris.total, `props total ${assets.props.glbTris} tris (max ${B.prop_tris.total})`);
  // one mesh per prop (plus its banner), so the game can instance it in one draw
  const multi = top.filter((n) => {
    let prims = 0;
    n.traverse((c) => (prims += c.getMesh()?.listPrimitives().filter((p) => !String(role(p)).startsWith('banner')).length ?? 0));
    return prims > 1;
  });
  check(!multi.length, `each prop is one draw call (banners aside)${multi.length ? `: ${multi.map((n) => n.getName()).join(', ')}` : ''}`);
  const banners = d.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).filter((p) => String(role(p)).startsWith('banner'));
  check(banners.length >= 4 && banners.every((p) => p.getAttribute('TEXCOORD_0')), `banners keep their UVs for the runtime brand textures (${banners.length})`);
  check(assets.props.kb <= B.glb_kb.props, `props.glb ${assets.props.kb} KB (max ${B.glb_kb.props})`);
  textureCheck('props', d);
}

console.log(`\n${failed ? `${failed} failed` : 'all rules pass'}${warned ? `, ${warned} warning${warned > 1 ? 's' : ''}` : ''}`);
process.exit(failed ? 1 : 0);
