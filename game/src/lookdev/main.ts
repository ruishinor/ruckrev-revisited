// Dev-only lookdev page (not in the production build): inspect generated
// assets under game lighting. Query: ?v=r1&view=quad|front|back|side|threeq&pose=rest|test
// (other views: ?lineup=1, ?anim=march, ?carry=1, ?props=1, ?packs=1)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadModel } from '../render/assets';
import { HumanBody } from '../render/human/humanBody';
import { MotionDriver, type MotionPose } from '../render/human/motion';
import { HumanRig } from '../render/human/rig';

const q = new URLSearchParams(location.search);
const id = q.get('v') ?? 'r1';
const view = q.get('view') ?? 'quad';
const pose = q.get('pose') ?? 'rest';
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#9fb3c4');
scene.add(new THREE.HemisphereLight('#cfe3ff', '#6b5a3a', 1.2));
const sun = new THREE.DirectionalLight('#ffe2b8', 2.8);
sun.position.set(-3, 5, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.MeshStandardMaterial({ color: '#7d6a4f', roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const loader = new GLTFLoader();
const info = document.getElementById('info')!;
if (q.get('lineup')) lineup();
else if (q.get('carry')) carryScene();
else if (q.get('props')) propsGrid();
else if (q.get('packs')) packsScene();
else if (q.get('anim')) animStrip(q.get('anim')!);
else loader.load(`/models/ruckers/${id}.glb`, (gltf) => {
  const root = gltf.scene;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.userData.role === 'kit_top') mat.color.set('#d8392b');
    }
  });
  scene.add(root);
  const bones: Record<string, THREE.Bone> = {};
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
  });
  if (pose === 'test') {
    bones.thigh_l?.rotateX(-0.6);
    bones.calf_l?.rotateX(0.9);
    bones.upperarm_r?.rotateZ(0.8);
    bones.spine_02?.rotateX(0.25);
    bones.head?.rotateY(0.5);
  }
  const box = new THREE.Box3().setFromObject(root);
  info.textContent = `${id}  height ${(box.max.y - box.min.y).toFixed(3)} m  bones ${Object.keys(bones).length}\n${renderer.info.render.triangles} tris`;
  (window as unknown as { ready: boolean }).ready = true;
  draw();
});

const cams: Record<string, [number, number, number]> = { front: [0, 1.1, 3.2], back: [0, 1.3, -3.2], side: [3.2, 1.1, 0], threeq: [2.3, 1.6, 2.3], headf: [0.5, 1.7, 1.1], headb: [-0.6, 1.75, -1.0] };
const lookY: Record<string, number> = { headf: 1.6, headb: 1.6 };
function draw() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const views = view === 'quad' ? ['front', 'back', 'side', 'threeq'] : view === 'head' ? ['headf', 'headb'] : [view];
  renderer.setScissorTest(true);
  views.forEach((v, i) => {
    const cols = views.length > 1 ? 2 : 1;
    const vw = w / cols;
    const vh = views.length > 2 ? h / 2 : h;
    const x = (i % cols) * vw;
    const y = h - (Math.floor(i / cols) + 1) * vh;
    const cam = new THREE.PerspectiveCamera(32, vw / vh, 0.1, 50);
    cam.position.set(...cams[v]);
    cam.lookAt(0, lookY[v] ?? 0.92, 0);
    renderer.setViewport(x, y, vw, vh);
    renderer.setScissor(x, y, vw, vh);
    renderer.render(scene, cam);
  });
}

async function lineup() {
  const manifest = await (await fetch('/models/manifest.json')).json();
  const ids = Object.keys(manifest.assets).filter((k) => manifest.assets[k].file.startsWith('ruckers/'));
  const team = ['#d8392b', '#2b74d6'];
  ground.scale.setScalar(4);
  const loaded = await Promise.all(ids.map((k) => loader.loadAsync(`/models/${manifest.assets[k].file}`)));
  loaded.forEach((g, i) => {
    g.scene.position.x = (i - (ids.length - 1) / 2) * 0.95;
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.userData.role === 'kit_top') mat.color.set(team[i % 2]);
    });
    scene.add(g.scene);
  });
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  renderer.setScissorTest(true);
  const back = q.get('lineup') === 'back';
  for (const [row, dir] of [[0, 1], [1, -1]] as const) {
    const cam = new THREE.OrthographicCamera(-ids.length * 0.5, ids.length * 0.5, 1.12, -0.95, 0.1, 50);
    cam.position.set(0, 0.95, 6 * dir * (back ? -1 : 1));
    cam.lookAt(0, 0.95, 0);
    renderer.setViewport(0, row * (h / 2), w, h / 2);
    renderer.setScissor(0, row * (h / 2), w, h / 2);
    cam.left = -((w / (h / 2)) * 2.07) / 2;
    cam.right = -cam.left;
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
  }
  info.textContent = ids.map((k) => `${k} ${manifest.assets[k].height}m ${manifest.assets[k].glbTris}t ${manifest.assets[k].kb}KB`).join('   ');
  (window as unknown as { ready: boolean }).ready = true;
}

/** Render a strip of frames of one motion: ?anim=march|shuffle|walk|<pose>&frames=8&rows=2 */
async function animStrip(anim: string) {
  const gltf = await loader.loadAsync(`/models/ruckers/${id}.glb`);
  const root = gltf.scene;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.userData.role === 'kit_top') mat.color.set('#2b74d6');
  });
  scene.add(root);
  const rig = new HumanRig(root);
  const drv = new MotionDriver(rig);
  // real rucking speeds (m/s): an easy walk, the 15:00 min/mile march, the ruck shuffle
  const speeds: Record<string, number> = { idle: 0, walk: 1.4, march: 1.8, shuffle: 2.3 };
  const pose = (speeds[anim] === undefined ? anim : 'run') as MotionPose;
  const speed = speeds[anim] ?? (anim === 'carry' ? 3.6 : 0);
  const sprint = anim === 'shuffle';
  const load = Number(q.get('load') ?? 0.5);
  const input = { dt: 1 / 60, speed, sprint, pose, grade: Number(q.get('grade') ?? 0), load, fatigue: Number(q.get('fatigue') ?? 0), limp: Number(q.get('limp') ?? 0), turn: 0 };
  for (let k = 0; k < 240; k++) drv.update(input);
  const n = Number(q.get('frames') ?? 8);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  renderer.setScissorTest(true);
  const rows = q.get('rows') === '2' ? 2 : 1;
  const cellW = w / n;
  const cellH = h / rows;
  // advance to the next stride start so frames cover one full cycle
  const cycleSteps = 200;
  const frames: number[] = [];
  if (speed > 0.2) {
    let guard = 0;
    while (drv.phase > 0.02 && guard++ < 2000) drv.update(input);
  }
  for (let f = 0; f < n; f++) {
    frames.push(drv.phase);
    for (let r = 0; r < rows; r++) {
      const cam = new THREE.PerspectiveCamera(30, cellW / cellH, 0.1, 50);
      if (r === 0) cam.position.set(4.2, 1.05, 0.4);
      else cam.position.set(0.6, 1.5, -4.2);
      cam.lookAt(0, 0.88, 0);
      renderer.setViewport(f * cellW, h - (r + 1) * cellH, cellW, cellH);
      renderer.setScissor(f * cellW, h - (r + 1) * cellH, cellW, cellH);
      renderer.render(scene, cam);
    }
    // step forward 1/n of a stride (or of the pose loop for poses)
    const target = speed > 0.2 ? (f + 1) / n : 0;
    if (speed > 0.2) {
      let guard = 0;
      while (((drv.phase - target + 1) % 1) > 0.5 / n && guard++ < cycleSteps * 4) drv.update(input);
    } else for (let k = 0; k < Math.round(60 / n); k++) drv.update(input);
  }
  info.textContent = `${id} ${anim} speed ${speed} load ${load}  phases ${frames.map((x) => x.toFixed(2)).join(' ')}`;
  (window as unknown as { ready: boolean }).ready = true;
}

/**
 * In-game bodies (ruck by pack weight, flag socket) in a fireman's carry, from four sides:
 * ?carry=1&v=r2&rider=r6&lb=45&speed=3.6
 */
async function carryScene() {
  const riderIdQ = q.get('rider') ?? 'r6';
  const lb = Number(q.get('lb') ?? 45);
  const speed = Number(q.get('speed') ?? 3.6);
  await Promise.all([loadModel(id), loadModel(riderIdQ), loadModel('gear')]);
  const carrier = HumanBody.create(id, 0, lb);
  const rider = HumanBody.create(riderIdQ, 0, 20);
  if (!carrier || !rider) {
    info.textContent = 'models missing';
    (window as unknown as { ready: boolean }).ready = true;
    return;
  }
  const cRoot = new THREE.Group();
  const rRoot = new THREE.Group();
  cRoot.add(carrier.model);
  rRoot.add(rider.model);
  scene.add(cRoot, rRoot);
  for (const b of [carrier, rider])
    b.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.frustumCulled = false;
    });
  // a little flag on the carrier's ruck, like the team flag in a match
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.2, 6), new THREE.MeshStandardMaterial({ color: '#d8d2c4' }));
  pole.position.y = 0.6;
  carrier.flagSocket.add(pole);
  const base = { dt: 1 / 60, sprint: false, grade: 0, load: lb / 45, fatigue: 0.3, limp: 0, turn: 0 };
  for (let k = 0; k < 300; k++) {
    carrier.update({ ...base, speed, pose: 'carry' });
    carrier.placeRider(rider, cRoot, rRoot);
    rider.update({ ...base, speed: 0, pose: 'carried', load: 0.4 });
  }
  const views: [number, number, number][] = [[0.4, 1.4, 3.6], [3.6, 1.3, 0.2], [-0.4, 1.6, -3.6], [2.6, 2.4, 2.6]];
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  renderer.setScissorTest(true);
  views.forEach((v, i) => {
    const vw = w / 2;
    const vh = h / 2;
    const x = (i % 2) * vw;
    const y = h - (Math.floor(i / 2) + 1) * vh;
    const cam = new THREE.PerspectiveCamera(34, vw / vh, 0.1, 50);
    cam.position.set(...v);
    cam.lookAt(0, 1.15, 0);
    renderer.setViewport(x, y, vw, vh);
    renderer.setScissor(x, y, vw, vh);
    renderer.render(scene, cam);
  });
  info.textContent = `carry: ${id} carries ${riderIdQ}, ${lb} lb ruck, speed ${speed}`;
  (window as unknown as { ready: boolean }).ready = true;
}

/** Every environment prop in a grid, sized to fit its cell: ?props=1[&only=pine_a,rock_b] */
async function propsGrid() {
  const gltf = await loader.loadAsync('/models/props/props.glb');
  const only = (q.get('only') ?? '').split(',').filter(Boolean);
  const items = gltf.scene.children.filter((o) => !only.length || only.includes(o.name));
  const cols = Math.ceil(Math.sqrt(items.length * 1.6));
  const rows = Math.ceil(items.length / cols);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  renderer.setScissorTest(true);
  ground.scale.setScalar(6);
  const labels: string[] = [];
  items.forEach((it, i) => {
    for (const o of items) o.visible = o === it;
    it.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    scene.add(it);
    const box = new THREE.Box3().setFromObject(it);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) * 0.62 + 0.05;
    const cw = w / cols;
    const ch = h / rows;
    const cam = new THREE.PerspectiveCamera(32, cw / ch, 0.05, 200);
    const dist = r / Math.tan((16 * Math.PI) / 180);
    cam.position.set(c.x + dist * 0.62, c.y + dist * 0.38, c.z + dist * 0.7);
    cam.lookAt(c);
    const x = (i % cols) * cw;
    const y = h - (Math.floor(i / cols) + 1) * ch;
    renderer.setViewport(x, y, cw, ch);
    renderer.setScissor(x, y, cw, ch);
    renderer.render(scene, cam);
    let t = 0;
    it.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) t += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    });
    labels.push(`${it.name} ${t}t ${size.y.toFixed(1)}m`);
  });
  info.textContent = labels.join('  ·  ');
  (window as unknown as { ready: boolean }).ready = true;
}

/**
 * The four rucks on in-game bodies, with a flag pole on each mount:
 * ?packs=1&vs=r4,r2,r7,r8&anim=march|shuffle|idle&phase=0.25
 * Columns are the pack classes (10/20/30/45 lb); rows: rear three-quarter, side, close rear.
 */
async function packsScene() {
  const lbs = [10, 20, 30, 45];
  const vs = (q.get('vs') ?? id).split(',');
  const ids = lbs.map((_, i) => vs[i % vs.length]);
  await Promise.all([...new Set(ids), 'gear'].map((k) => loadModel(k)));
  const anim = q.get('anim') ?? 'march';
  const speed = anim === 'shuffle' ? 2.3 : anim === 'march' ? 1.8 : 0;
  const phase = Number(q.get('phase') ?? 0.25);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  renderer.setScissorTest(true);
  // camera x, y, z and look-at height
  const cams: [number, number, number, number][] = [
    [-1.9, 1.75, -2.7, 1.1],
    [3.1, 1.25, 0.0, 1.0],
    [0.35, 1.3, -1.45, 1.12],
  ];
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6), new THREE.MeshStandardMaterial({ color: '#d8d2c4' }));
  pole.position.y = 0.5;
  const labels: string[] = [];
  lbs.forEach((lb, i) => {
    const body = HumanBody.create(ids[i], 0, lb);
    if (!body) return;
    body.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
    });
    body.flagSocket.add(pole);
    scene.add(body.model);
    const input = { dt: 1 / 60, speed, sprint: anim === 'shuffle', pose: 'run' as MotionPose, grade: 0, load: lb / 45, fatigue: 0, limp: 0, turn: 0 };
    for (let k = 0; k < 240; k++) body.update(input);
    let guard = 0;
    while (speed > 0 && Math.abs(body.motion.phase - phase) > 0.012 && guard++ < 3000) body.update(input);
    const cw = w / lbs.length;
    const ch = h / cams.length;
    cams.forEach(([x, y, z, ly], r) => {
      const cam = new THREE.PerspectiveCamera(r === 2 ? 28 : 30, cw / ch, 0.05, 50);
      cam.position.set(x, y, z);
      cam.lookAt(0, ly, 0);
      renderer.setViewport(i * cw, h - (r + 1) * ch, cw, ch);
      renderer.setScissor(i * cw, h - (r + 1) * ch, cw, ch);
      renderer.render(scene, cam);
    });
    scene.remove(body.model);
    labels.push(`${ids[i]} ${lb} lb`);
  });
  info.textContent = `packs (${anim}): ${labels.join('  ·  ')}`;
  (window as unknown as { ready: boolean }).ready = true;
}
