// Static course visuals: sky, terrain, water, trail ribbon, scenery, gates.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, Noise2D, smoothstep } from '../shared/math';
import { TERRAIN, Ter, WATER_LEVEL, type World } from '../shared/world';
import { loadModel } from './assets';
import { type Chunk, ChunkedMesh, gridChunks } from './chunked';
import { Decor } from './decor';
import { allTrees } from './groves';
import { bannerTexture, beamTexture, groundDetailTexture, trailTexture, waterNormalTexture } from './textures';

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

export const SUN_DIR = new THREE.Vector3(-0.55, 0.42, 0.72).normalize();
export const FOG_COLOR = new THREE.Color('#e7c9a2');

function colorGeometry(geo: THREE.BufferGeometry, color: THREE.Color, jitter = 0, rnd?: () => number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const j = jitter && rnd ? 1 + (rnd() * 2 - 1) * jitter : 1;
    for (let k = 0; k < 3 && i + k < n; k++) {
      arr[(i + k) * 3] = color.r * j;
      arr[(i + k) * 3 + 1] = color.g * j;
      arr[(i + k) * 3 + 2] = color.b * j;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

export class WorldView {
  readonly group = new THREE.Group();
  readonly water: THREE.Mesh;
  private waterNormal: THREE.Texture;
  readonly gateBeam: THREE.Mesh;
  readonly gateRing: THREE.Mesh;
  private clouds: CloudLayer;
  readonly sky: THREE.Mesh;
  private terrain: ChunkedMesh;
  private range!: ChunkedMesh;
  /** Low-poly scenery shown until the Blender props arrive (and with ?lite=1). */
  private basicDecor = new THREE.Group();
  private decor: Decor | null = null;

  constructor(private world: World, quality: 'high' | 'low') {
    this.sky = this.buildSky();
    this.group.add(this.sky);
    this.terrain = this.buildTerrain(quality);
    this.group.add(this.terrain);
    const { mesh, normal } = this.buildWater();
    this.water = mesh;
    this.waterNormal = normal;
    this.group.add(mesh);
    this.group.add(this.buildTrail());
    this.group.add(this.buildMountains());
    this.basicDecor.add(this.buildTrees(quality), this.buildRocks(), this.buildMarkers(), this.buildGates());
    this.group.add(this.basicDecor);
    void loadModel('props').then((gltf) => {
      if (!gltf) return;
      this.decor = new Decor(world, gltf, quality);
      this.group.add(this.decor.group);
      this.group.remove(this.basicDecor);
      disposeTree(this.basicDecor);
    });
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(),
      color: '#ffd24a',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      // additive: back and front faces add up the same in one pass as in two
      forceSinglePass: true,
      fog: false,
    });
    this.gateBeam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 70, 20, 1, true), beamMat);
    this.gateBeam.renderOrder = 5;
    this.gateBeam.name = 'gateBeam';
    this.group.add(this.gateBeam);
    this.gateRing = new THREE.Mesh(
      new THREE.RingGeometry(6.5, 8.5, 40),
      // flat on the ground: only one face is ever in view, so one pass draws it
      new THREE.MeshBasicMaterial({ color: '#ffd24a', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }),
    );
    this.gateRing.rotation.x = -Math.PI / 2;
    this.gateRing.name = 'gateRing';
    this.group.add(this.gateRing);
    this.clouds = new CloudLayer();
    this.group.add(this.clouds.mesh);
  }

  /** Cull the terrain and the mountain range to the view. Call just before rendering. */
  cull(camera: THREE.Camera) {
    this.terrain.cull(camera);
    this.range.cull(camera);
  }

  private buildSky(): THREE.Mesh {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color('#2f62a6') },
        mid: { value: new THREE.Color('#8fb6dc') },
        horizon: { value: new THREE.Color('#f3c391') },
        sunDir: { value: SUN_DIR },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir;
        void main(){ float h = vDir.y; vec3 c = mix(horizon, mid, smoothstep(0.0, 0.22, h)); c = mix(c, top, smoothstep(0.2, 0.75, h));
          if (h < 0.0) c = horizon * 0.95;
          float s = max(dot(normalize(vDir), sunDir), 0.0); c += vec3(1.0,0.78,0.5) * pow(s, 18.0) * 0.55 + vec3(1.0,0.95,0.8) * pow(s, 900.0) * 2.0;
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>

        }`,
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat);
    m.name = 'sky';
    m.frustumCulled = false;
    m.renderOrder = -10;
    return m;
  }

  private buildTerrain(quality: 'high' | 'low'): ChunkedMesh {
    const W = this.world;
    const segs = W.n - 1;
    const geo = new THREE.PlaneGeometry(W.half * 2, W.half * 2, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const grassW = new Float32Array(pos.count);
    const nz = new Noise2D(31);
    const col = TERRAIN.map((t) => srgb(t.color[0], t.color[1], t.color[2]));
    const tmp = new THREE.Color();
    const grassDry = srgb(0.6, 0.57, 0.34);
    const grassLush = srgb(0.27, 0.48, 0.2);
    const grassCool = srgb(0.25, 0.42, 0.27);
    const bed = srgb(0.3, 0.38, 0.33);
    // vertex i sits on world grid node i (PlaneGeometry rows run along +x, then +z)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const gi = Math.round((x + W.half) / W.cell);
      const gj = Math.round((z + W.half) / W.cell);
      const id = gj * W.n + gi;
      const h = W.heights[id];
      pos.setY(i, h);
      const t = W.types[id] as Ter;
      tmp.copy(col[t]);
      const v = nz.get(x / 9, z / 9);
      if (t === Ter.GRASS) {
        // dry meadow patches and lush hollows
        tmp.lerp(grassDry, Math.max(0, nz.get(x / 40, z / 40)) * 0.75);
        tmp.lerp(grassLush, Math.max(0, nz.get(x / 23 + 7.7, z / 23 - 3.1)) * 0.7);
        tmp.lerp(grassCool, Math.max(0, nz.get(x / 61 - 3.3, z / 61 + 9.1)) * 0.6);
        if (h > 12) tmp.lerp(col[Ter.ROCK], Math.min(0.5, (h - 12) / 16));
        grassW[i] = 1;
      }
      if (t === Ter.WATER || t === Ter.DEEP) tmp.copy(bed);
      if (t === Ter.TRAIL) tmp.lerp(col[Ter.GRASS], 0.15);
      const k = 1 + v * 0.09;
      colors[i * 3] = tmp.r * k;
      colors[i * 3 + 1] = tmp.g * k;
      colors[i * 3 + 2] = tmp.b * k;
    }
    // soft shade under the trees, so they sit in the ground instead of floating on it
    for (const tr of allTrees(W, quality)) {
      const r = (tr.kind === 0 ? 2.3 : 2.7) * tr.scale;
      const rc = Math.ceil(r / W.cell);
      const ci = Math.round((tr.x + W.half) / W.cell);
      const cj = Math.round((tr.z + W.half) / W.cell);
      for (let dj = -rc; dj <= rc; dj++) {
        for (let di = -rc; di <= rc; di++) {
          const gi = ci + di;
          const gj = cj + dj;
          if (gi < 0 || gj < 0 || gi >= W.n || gj >= W.n) continue;
          const d = Math.hypot(gi * W.cell - W.half - tr.x, gj * W.cell - W.half - tr.z) / r;
          if (d >= 1) continue;
          const f = 1 - 0.3 * (1 - d) * (1 - d);
          const id = gj * W.n + gi;
          colors[id * 3] *= f;
          colors[id * 3 + 1] *= f;
          colors[id * 3 + 2] *= f * 0.96;
        }
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aGrass', new THREE.BufferAttribute(grassW, 1));
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const detail = groundDetailTexture();
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.detailMap = { value: detail };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aGrass;\nvarying vec2 vGround;\nvarying float vGrass;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz;\nvGrass = aGrass;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;\nvarying vec2 vGround;\nvarying float vGrass;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // two scales of the same tile so the repeat doesn't show
          vec2 dA = texture2D(detailMap, vGround * 0.25).rg;
          vec2 dB = texture2D(detailMap, vGround * 0.0577 + vec2(0.37, 0.71)).rg;
          vec2 dt = dA * 0.62 + dB * 0.38;
          diffuseColor.rgb *= 0.55 + 0.9 * mix(dt.g, dt.r, vGrass);
          // meadow grass grows in tussocks, darker in the gaps between them
          float tus = texture2D(detailMap, vGround * 0.41 + vec2(0.53, 0.19)).r;
          diffuseColor.rgb *= 1.0 + (tus - 0.5) * 1.1 * vGrass;`,
        );
    };
    mat.customProgramCacheKey = () => 'terrain-detail';
    // one draw call; chunks of 16 x 16 cells (32 m) outside the view are left out of it
    const { index, chunks } = gridChunks(pos, segs, 16);
    geo.setIndex(index);
    const mesh = new ChunkedMesh(geo, chunks, mat);
    mesh.name = 'terrain';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  private buildWater(): { mesh: THREE.Mesh; normal: THREE.Texture } {
    const normal = waterNormalTexture();
    normal.repeat.set(48, 48);
    const mat = new THREE.MeshPhongMaterial({
      color: '#2f86b3',
      specular: '#ffffff',
      shininess: 90,
      transparent: true,
      opacity: 0.8,
      normalMap: normal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      // the sky, rippled by the normal map: what makes it read as water from the trail
      envMap: skyReflection(),
      combine: THREE.MixOperation,
      reflectivity: 0.45,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(this.world.half * 2 + 600, this.world.half * 2 + 600, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'water';
    mesh.position.y = WATER_LEVEL - 0.12;
    mesh.renderOrder = 2;
    return { mesh, normal };
  }

  private buildTrail(): THREE.Mesh {
    const W = this.world;
    const T = W.trail;
    const step = 1.5;
    const n = Math.floor(T.length / step);
    const hw = W.trailHalfWidth * 0.86;
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = (i * T.length) / n;
      const [x, z] = T.point(s);
      const [tx, tz] = T.tangent(s);
      const t = W.typeAt(x, z);
      const tint = t === Ter.SAND ? [1.25, 1.2, 1.1] : t === Ter.MUD ? [0.55, 0.5, 0.45] : t === Ter.WATER ? [0.6, 0.65, 0.65] : [1, 1, 1];
      for (const side of [-1, 1]) {
        const px = x - tz * hw * side;
        const pz = z + tx * hw * side;
        positions.push(px, W.heightAt(px, pz) + 0.09, pz);
        uvs.push(side < 0 ? 0 : 1, s / 9);
        colors.push(tint[0], tint[1], tint[2]);
      }
      if (i < n) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const map = trailTexture();
    // the chase camera sees the trail at a grazing angle: sharpen it as far as the GPU allows
    map.anisotropy = 16;
    const mat = new THREE.MeshLambertMaterial({
      map,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'trail';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    return mesh;
  }

  private buildMountains(): THREE.Group {
    const g = new THREE.Group();
    // a continuous range around the course: a polar heightfield ring, peaks from ridged noise,
    // coloured forest -> rock -> snow by height and slope, then hazed by the fog
    const nz = new Noise2D(5);
    const A = 288;
    const R = 26;
    const r0 = this.world.half * 1.22;
    const r1 = 760;
    const pos = new Float32Array((A + 1) * (R + 1) * 3);
    const hs = new Float32Array((A + 1) * (R + 1));
    for (let ia = 0; ia <= A; ia++) {
      const th = (ia / A) * Math.PI * 2;
      // periodic in the angle: sample the noise on a circle
      const cx = Math.cos(th) * 2.4;
      const cz = Math.sin(th) * 2.4;
      for (let ir = 0; ir <= R; ir++) {
        const t = ir / R;
        const r = r0 + (r1 - r0) * Math.pow(t, 1.25);
        const env = smoothstep(0, 0.32, t) * (0.7 + 0.3 * smoothstep(0.32, 1, t));
        const base = 0.5 + 0.5 * nz.fbm(cx + t * 1.7, cz + t * 1.3, 4);
        const ridge = 1 - Math.abs(nz.get(cx * 2.3 + t * 3.1, cz * 2.3 - t * 2.2));
        const h = env * (34 + 150 * Math.pow(base, 1.7) + 70 * Math.pow(ridge, 4) * base) - 6;
        const i = ia * (R + 1) + ir;
        pos[i * 3] = Math.cos(th) * r;
        pos[i * 3 + 1] = h;
        pos[i * 3 + 2] = Math.sin(th) * r;
        hs[i] = h;
      }
    }
    const idx: number[] = [];
    // sectors of 12 steps around the ring, culled to the view like the terrain's chunks
    const sectors: Chunk[] = [];
    const corner = new THREE.Vector3();
    for (let ia = 0; ia < A; ia++) {
      if (ia % 12 === 0) sectors.push({ start: idx.length, count: 0, box: new THREE.Box3() });
      const sec = sectors[sectors.length - 1];
      for (let ir = 0; ir < R; ir++) {
        const a = ia * (R + 1) + ir;
        const b = (ia + 1) * (R + 1) + ir;
        // counter-clockwise seen from above (normals up)
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      for (let ir = 0; ir <= R; ir++) {
        for (const k of [ia * (R + 1) + ir, (ia + 1) * (R + 1) + ir]) sec.box.expandByPoint(corner.fromArray(pos, k * 3));
      }
      sec.count = idx.length - sec.start;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(hs.length * 3);
    const forest = srgb(0.17, 0.27, 0.19);
    const meadow = srgb(0.3, 0.4, 0.24);
    const rock = srgb(0.43, 0.44, 0.45);
    const rockDark = srgb(0.3, 0.31, 0.33);
    const snow = srgb(0.93, 0.94, 0.97);
    const c = new THREE.Color();
    const hazeLow = FOG_COLOR.clone();
    const hazeHigh = srgb(0.64, 0.72, 0.8);
    const haze = new THREE.Color();
    for (let i = 0; i < hs.length; i++) {
      const h = hs[i];
      const steep = 1 - nrm.getY(i);
      const n = nz.get(pos[i * 3] / 40, pos[i * 3 + 2] / 40);
      c.copy(forest).lerp(meadow, smoothstep(10, 40, h) * 0.6);
      c.lerp(steep > 0.35 ? rockDark : rock, smoothstep(45 + n * 18, 85 + n * 18, h + steep * 60));
      c.lerp(snow, smoothstep(118 + n * 22, 140 + n * 22, h) * (1 - smoothstep(0.45, 0.7, steep)));
      // baked aerial haze instead of the scene fog (which would turn the whole range tan):
      // the foot of the range fades into the warm ground fog, the heights into cool sky haze
      const t = (Math.hypot(pos[i * 3], pos[i * 3 + 2]) - r0) / (r1 - r0);
      haze.copy(hazeLow).lerp(hazeHigh, smoothstep(0, 110, h));
      c.lerp(haze, 0.3 + 0.32 * t + 0.25 * (1 - smoothstep(0, 30, h)));
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const range = new ChunkedMesh(geo, sectors, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }));
    range.matrixAutoUpdate = false;
    range.name = 'range';
    this.range = range;
    g.add(range);
    // far ground ring so the world does not end at the terrain edge
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(this.world.half * 1.38, 900, 48, 1),
      new THREE.MeshLambertMaterial({ color: srgb(0.3, 0.42, 0.25) }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.2;
    ring.name = 'groundRing';
    g.add(ring);
    // ground between the terrain's square edge and the ring, with a hole for the terrain itself
    // (a full plane would cover the lake and streams, which dip below it)
    const out = this.world.half * 1.4;
    const inn = this.world.half - 1;
    const v = (x: number, y: number) => new THREE.Vector2(x, y);
    const shape = new THREE.Shape([v(-out, -out), v(out, -out), v(out, out), v(-out, out)]);
    shape.holes.push(new THREE.Path([v(-inn, -inn), v(-inn, inn), v(inn, inn), v(inn, -inn)]));
    const skirtGeo = new THREE.ShapeGeometry(shape);
    skirtGeo.rotateX(-Math.PI / 2);
    const skirt = new THREE.Mesh(skirtGeo, new THREE.MeshLambertMaterial({ color: srgb(0.3, 0.42, 0.25) }));
    skirt.position.y = 0.6;
    skirt.name = 'skirt';
    g.add(skirt);
    return g;
  }

  private buildTrees(quality: 'high' | 'low'): THREE.Group {
    const g = new THREE.Group();
    const rnd = mulberry32(17);
    const trunk = srgb(0.36, 0.24, 0.15);
    const pineA = srgb(0.16, 0.36, 0.2);
    const pineB = srgb(0.2, 0.44, 0.24);
    const leaf = srgb(0.45, 0.6, 0.22);
    const pine = mergeGeometries([
      colorGeometry(new THREE.CylinderGeometry(0.22, 0.32, 1.8, 6).translate(0, 0.9, 0), trunk),
      colorGeometry(new THREE.ConeGeometry(1.9, 3.4, 7).translate(0, 2.9, 0), pineA, 0.08, rnd),
      colorGeometry(new THREE.ConeGeometry(1.45, 2.8, 7).translate(0, 4.4, 0), pineB, 0.08, rnd),
      colorGeometry(new THREE.ConeGeometry(0.9, 2.0, 7).translate(0, 5.7, 0), pineB, 0.08, rnd),
    ]);
    const birch = mergeGeometries([
      colorGeometry(new THREE.CylinderGeometry(0.18, 0.26, 2.6, 6).translate(0, 1.3, 0), srgb(0.86, 0.84, 0.78)),
      colorGeometry(new THREE.IcosahedronGeometry(1.7, 0).translate(0, 3.6, 0), leaf, 0.12, rnd),
      colorGeometry(new THREE.IcosahedronGeometry(1.1, 0).translate(0.7, 4.5, 0.3), leaf, 0.12, rnd),
    ]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const kinds = [pine, birch];
    const W = this.world;
    for (let kind = 0; kind < 2; kind++) {
      const list = allTrees(W, quality).filter((t) => t.kind === kind);
      const im = new THREE.InstancedMesh(kinds[kind], mat, list.length);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      const p = new THREE.Vector3();
      list.forEach((t, i) => {
        p.set(t.x, W.heightAt(t.x, t.z) - 0.2, t.z);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
        s.set(t.scale, t.scale * (0.9 + (i % 5) * 0.06), t.scale);
        m4.compose(p, q, s);
        im.setMatrixAt(i, m4);
      });
      im.castShadow = quality === 'high';
      im.receiveShadow = false;
      g.add(im);
    }
    // bushes
    const bushGeo = colorGeometry(new THREE.IcosahedronGeometry(0.9, 0), srgb(0.3, 0.5, 0.2), 0.15, rnd);
    const bushes = new THREE.InstancedMesh(bushGeo, mat, W.bushes.length);
    const m4 = new THREE.Matrix4();
    W.bushes.forEach((b, i) => {
      m4.compose(
        new THREE.Vector3(b.x, W.heightAt(b.x, b.z) + 0.25 * b.scale, b.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot),
        new THREE.Vector3(b.scale * 1.2, b.scale * 0.8, b.scale * 1.1),
      );
      bushes.setMatrixAt(i, m4);
    });
    g.add(bushes);
    return g;
  }

  private buildRocks(): THREE.InstancedMesh {
    const W = this.world;
    const rnd = mulberry32(23);
    const geo = colorGeometry(new THREE.DodecahedronGeometry(1, 0), srgb(0.55, 0.55, 0.53), 0.12, rnd);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), W.rocks.length);
    const m4 = new THREE.Matrix4();
    W.rocks.forEach((r, i) => {
      m4.compose(
        new THREE.Vector3(r.x, W.heightAt(r.x, r.z) + 0.1 * r.scale, r.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 0.5, r.rot, rnd() * 0.5)),
        new THREE.Vector3(r.scale * 1.2, r.scale * 0.7, r.scale),
      );
      im.setMatrixAt(i, m4);
    });
    im.castShadow = true;
    return im;
  }

  private buildMarkers(): THREE.InstancedMesh {
    const W = this.world;
    const T = W.trail;
    const geo = mergeGeometries([
      colorGeometry(new THREE.BoxGeometry(0.22, 1.2, 0.22).translate(0, 0.6, 0), srgb(0.45, 0.32, 0.2)),
      colorGeometry(new THREE.BoxGeometry(0.26, 0.22, 0.26).translate(0, 1.25, 0), srgb(1, 0.45, 0.1)),
    ]);
    const count = Math.floor(T.length / 22);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), count);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const s = i * 22 + 11;
      const [x, z] = T.point(s);
      const [tx, tz] = T.tangent(s);
      const side = i % 2 ? 1 : -1;
      const px = x - tz * (W.trailHalfWidth + 0.9) * side;
      const pz = z + tx * (W.trailHalfWidth + 0.9) * side;
      m4.makeTranslation(px, W.heightAt(px, pz) - 0.05, pz);
      im.setMatrixAt(i, m4);
    }
    return im;
  }

  private buildGates(): THREE.Group {
    const all = new THREE.Group();
    const W = this.world;
    const postMat = new THREE.MeshLambertMaterial({ color: '#2a2f33' });
    const footMat = new THREE.MeshLambertMaterial({ color: '#8b1a12' });
    for (const cp of W.checkpoints) {
      const g = new THREE.Group();
      const start = cp.i === 0;
      const span = W.trailHalfWidth * 2 + (start ? 4.4 : 3.2);
      const height = start ? 6.2 : 4.8;
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, height, 0.5), postMat);
        post.position.set((side * span) / 2, height / 2, 0);
        post.castShadow = true;
        g.add(post);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.9), footMat);
        foot.position.set((side * span) / 2, 0.25, 0);
        g.add(foot);
      }
      const title = start ? 'RUCK RUSH' : `CHECKPOINT ${cp.i}`;
      const sub = start ? 'START / FINISH · RUCKINGREVOLUTION.ORG' : cp.name.toUpperCase();
      const tex = bannerTexture(title, sub);
      // two single-sided planes so the text reads correctly from both directions
      const bannerGeo = new THREE.PlaneGeometry(span + 0.6, (span + 0.6) * (160 / 1024) * (start ? 1.25 : 1.1));
      const bannerMat = new THREE.MeshBasicMaterial({ map: tex });
      for (const flip of [0, Math.PI]) {
        const banner = new THREE.Mesh(bannerGeo, bannerMat);
        banner.position.set(0, height - 0.55, flip ? -0.03 : 0.03);
        banner.rotation.y = flip;
        g.add(banner);
      }
      const y = Math.min(W.heightAt(cp.x - 4, cp.z), W.heightAt(cp.x + 4, cp.z), W.heightAt(cp.x, cp.z)) - 0.2;
      g.position.set(cp.x, y, cp.z);
      g.rotation.y = cp.heading;
      all.add(g);
    }
    return all;
  }

  /** `focus` is the local player (null on the title screen): aid-station volunteers cheer for it. */
  update(dt: number, time: number, nextCp: number, camera: THREE.Camera, focus: THREE.Vector3 | null = null) {
    this.decor?.update(dt, camera, focus);
    this.waterNormal.offset.x = (time * 0.012) % 1;
    this.waterNormal.offset.y = (time * 0.008) % 1;
    this.clouds.update(dt, camera);
    this.sky.position.copy(camera.position);
    const cp = this.world.checkpoints[nextCp];
    if (cp) {
      const y = this.world.heightAt(cp.x, cp.z);
      this.gateBeam.visible = true;
      this.gateRing.visible = true;
      this.gateBeam.position.set(cp.x, y + 35, cp.z);
      this.gateRing.position.set(cp.x, y + 0.25, cp.z);
      const pulse = 0.5 + 0.5 * Math.sin(time * 4);
      (this.gateBeam.material as THREE.MeshBasicMaterial).opacity = 0.35 + pulse * 0.3;
      this.gateRing.scale.setScalar(0.92 + pulse * 0.12);
    } else {
      this.gateBeam.visible = false;
      this.gateRing.visible = false;
    }
  }
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      (mat as THREE.MeshBasicMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

const CLOUD_OPACITY = [0.92, 0.8, 0.68];
const _cv = new THREE.Vector3();

/**
 * Every cloud puff in one mesh: camera-facing quads expanded in the vertex shader, the way
 * three.js draws sprites, but one draw call instead of one per puff. The puffs are kept in
 * back-to-front order, as sprites would be sorted.
 */
class CloudLayer {
  readonly mesh: THREE.Mesh;
  private centres: Float32Array;
  private order: number[];
  private depth: Float32Array;

  constructor() {
    const rnd = mulberry32(41);
    const puffs: number[][] = [];
    for (let i = 0; i < 22; i++) {
      const n = 3 + Math.floor(rnd() * 4);
      const w = 40 + rnd() * 50;
      const local: number[][] = [];
      for (let k = 0; k < n; k++) {
        const sw = w * (0.55 + rnd() * 0.5);
        const sh = sw * (0.42 + rnd() * 0.15);
        const x = (k / Math.max(1, n - 1) - 0.5) * w * 0.9;
        const y = rnd() * 6;
        const z = (rnd() - 0.5) * 20;
        local.push([x, y, z, sw, sh, CLOUD_OPACITY[k % 3]]);
      }
      const a = rnd() * Math.PI * 2;
      const r = 160 + rnd() * 420;
      const cx = Math.cos(a) * r;
      const cy = 120 + rnd() * 70;
      const cz = Math.sin(a) * r;
      for (const p of local) puffs.push([p[0] + cx, p[1] + cy, p[2] + cz, p[3], p[4], p[5]]);
    }
    const n = puffs.length;
    const pos = new Float32Array(n * 12);
    const off = new Float32Array(n * 8);
    const uv = new Float32Array(n * 8);
    const alpha = new Float32Array(n * 4);
    const corners = [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5];
    this.centres = new Float32Array(n * 3);
    puffs.forEach(([x, y, z, w, h, o], i) => {
      this.centres.set([x, y, z], i * 3);
      for (let c = 0; c < 4; c++) {
        pos.set([x, y, z], (i * 4 + c) * 3);
        off.set([corners[c * 2] * w, corners[c * 2 + 1] * h], (i * 4 + c) * 2);
        uv.set([corners[c * 2] + 0.5, corners[c * 2 + 1] + 0.5], (i * 4 + c) * 2);
        alpha[i * 4 + c] = o;
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('offset', new THREE.BufferAttribute(off, 2));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(n * 6), 1).setUsage(THREE.DynamicDrawUsage));
    this.order = puffs.map((_, i) => i);
    this.depth = new Float32Array(n);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: cloudTexture() }, diffuse: { value: new THREE.Color('#fffaf4') } },
      vertexShader: `attribute vec2 offset; attribute float alpha; varying vec2 vUv; varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          mv.xy += offset;
          gl_Position = projectionMatrix * mv;
          vUv = uv;
          vAlpha = alpha;
        }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 diffuse; varying vec2 vUv; varying float vAlpha;
        void main() {
          gl_FragColor = vec4(diffuse, vAlpha) * texture2D(map, vUv);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'clouds';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
    this.writeOrder();
  }

  update(dt: number, camera: THREE.Camera) {
    this.mesh.rotation.y += dt * 0.004;
    // back to front along the view direction, as three.js sorts transparent sprites
    this.mesh.updateMatrixWorld();
    camera.getWorldDirection(_cv);
    const fx = _cv.x;
    const fy = _cv.y;
    const fz = _cv.z;
    const c = camera.position;
    const m = this.mesh.matrixWorld.elements;
    const P = this.centres;
    for (let i = 0; i < this.depth.length; i++) {
      const x = P[i * 3];
      const y = P[i * 3 + 1];
      const z = P[i * 3 + 2];
      const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
      this.depth[i] = (wx - c.x) * fx + (wy - c.y) * fy + (wz - c.z) * fz;
    }
    const prev = this.order.slice();
    this.order.sort((a, b) => this.depth[b] - this.depth[a]);
    for (let i = 0; i < prev.length; i++) {
      if (prev[i] !== this.order[i]) {
        this.writeOrder();
        return;
      }
    }
  }

  private writeOrder() {
    const index = this.mesh.geometry.index!;
    const a = index.array as Uint16Array;
    this.order.forEach((p, i) => {
      const v = p * 4;
      a.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
    });
    index.needsUpdate = true;
  }
}

/** Equirectangular sky gradient for water reflections (same colours as the sky dome). */
function skyReflection(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#2f62a6');
  g.addColorStop(0.3, '#6f9fd2');
  g.addColorStop(0.47, '#bcd2e6');
  g.addColorStop(0.5, '#f3c391');
  g.addColorStop(1, '#8a7a5a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft cloud puff: overlapping radial gradients, a little grey underneath. */
function cloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 22; i++) {
    const x = 40 + rnd() * 176;
    const y = 50 + rnd() * 40 - Math.abs(x - 128) * 0.12;
    const r = 18 + rnd() * 30;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
    const shade = Math.round(236 + (y - 60) * -0.4);
    grd.addColorStop(0, `rgba(255,255,255,0.55)`);
    grd.addColorStop(0.6, `rgba(${shade},${shade},${shade + 6},0.3)`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 256, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
