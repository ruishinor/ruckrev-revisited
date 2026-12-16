// Static course visuals: sky, terrain, water, trail ribbon, scenery, gates.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, Noise2D } from '../shared/math';
import { TERRAIN, Ter, WATER_LEVEL, type World } from '../shared/world';
import { bannerTexture, beamTexture, trailTexture, waterNormalTexture } from './textures';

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
  readonly gates: THREE.Group[] = [];
  readonly gateBeam: THREE.Mesh;
  readonly gateRing: THREE.Mesh;
  private clouds: THREE.Group;
  readonly sky: THREE.Mesh;

  constructor(private world: World, quality: 'high' | 'low') {
    this.sky = this.buildSky();
    this.group.add(this.sky);
    this.group.add(this.buildTerrain());
    const { mesh, normal } = this.buildWater();
    this.water = mesh;
    this.waterNormal = normal;
    this.group.add(mesh);
    this.group.add(this.buildTrail());
    this.group.add(this.buildMountains());
    this.group.add(this.buildTrees(quality));
    this.group.add(this.buildRocks());
    this.group.add(this.buildMarkers());
    this.buildGates();
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(),
      color: '#ffd24a',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.gateBeam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 70, 20, 1, true), beamMat);
    this.gateBeam.renderOrder = 5;
    this.group.add(this.gateBeam);
    this.gateRing = new THREE.Mesh(
      new THREE.RingGeometry(6.5, 8.5, 40),
      new THREE.MeshBasicMaterial({ color: '#ffd24a', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.gateRing.rotation.x = -Math.PI / 2;
    this.group.add(this.gateRing);
    this.clouds = this.buildClouds();
    this.group.add(this.clouds);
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
    m.frustumCulled = false;
    m.renderOrder = -10;
    return m;
  }

  private buildTerrain(): THREE.Mesh {
    const W = this.world;
    const segs = W.n - 1;
    const geo = new THREE.PlaneGeometry(W.half * 2, W.half * 2, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const nz = new Noise2D(31);
    const col = TERRAIN.map((t) => srgb(t.color[0], t.color[1], t.color[2]));
    const tmp = new THREE.Color();
    const grassDry = srgb(0.55, 0.58, 0.3);
    const bed = srgb(0.3, 0.38, 0.33);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const gi = Math.round((x + W.half) / W.cell);
      const gj = Math.round((z + W.half) / W.cell);
      const id = gj * W.n + gi;
      const h = W.heights[id];
      pos.setY(i, h);
      let t = W.types[id] as Ter;
      tmp.copy(col[t]);
      const v = nz.get(x / 9, z / 9);
      if (t === Ter.GRASS) {
        tmp.lerp(grassDry, Math.max(0, nz.get(x / 40, z / 40)) * 0.9);
        if (h > 12) tmp.lerp(col[Ter.ROCK], Math.min(0.5, (h - 12) / 16));
      }
      if (t === Ter.WATER || t === Ter.DEEP) tmp.copy(bed);
      if (t === Ter.TRAIL) tmp.lerp(col[Ter.GRASS], 0.15);
      const k = 1 + v * 0.09;
      colors[i * 3] = tmp.r * k;
      colors[i * 3 + 1] = tmp.g * k;
      colors[i * 3 + 2] = tmp.b * k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  private buildWater(): { mesh: THREE.Mesh; normal: THREE.Texture } {
    const normal = waterNormalTexture();
    normal.repeat.set(60, 60);
    const mat = new THREE.MeshPhongMaterial({
      color: '#2f86b3',
      specular: '#ffffff',
      shininess: 90,
      transparent: true,
      opacity: 0.78,
      normalMap: normal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(this.world.half * 2 + 600, this.world.half * 2 + 600, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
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
    const mat = new THREE.MeshLambertMaterial({
      map: trailTexture(),
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    return mesh;
  }

  private buildMountains(): THREE.Group {
    const g = new THREE.Group();
    const rnd = mulberry32(5);
    const geos: THREE.BufferGeometry[] = [];
    const rock = srgb(0.42, 0.45, 0.46);
    const forest = srgb(0.2, 0.33, 0.22);
    const snow = srgb(0.95, 0.96, 0.98);
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2 + rnd() * 0.12;
      const r = 360 + rnd() * 140;
      const h = 70 + rnd() * 120;
      const rad = 60 + rnd() * 70;
      const cone = new THREE.ConeGeometry(rad, h, 7, 3);
      cone.translate(0, h / 2 - 8, 0);
      const pos = cone.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        if (pos.getY(v) > 0 && pos.getY(v) < h - 9) {
          pos.setX(v, pos.getX(v) * (0.85 + rnd() * 0.3));
          pos.setZ(v, pos.getZ(v) * (0.85 + rnd() * 0.3));
        }
      }
      const nonIdx = cone.toNonIndexed();
      const p2 = nonIdx.attributes.position as THREE.BufferAttribute;
      const cols = new Float32Array(p2.count * 3);
      for (let v = 0; v < p2.count; v += 3) {
        const y = (p2.getY(v) + p2.getY(v + 1) + p2.getY(v + 2)) / 3;
        const c = y > h * 0.68 ? snow : y > h * 0.28 ? rock : forest;
        for (let k = 0; k < 3; k++) {
          cols[(v + k) * 3] = c.r;
          cols[(v + k) * 3 + 1] = c.g;
          cols[(v + k) * 3 + 2] = c.b;
        }
      }
      nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      nonIdx.deleteAttribute('uv');
      nonIdx.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
      geos.push(nonIdx);
    }
    const merged = mergeGeometries(geos);
    merged.computeVertexNormals();
    const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    g.add(mesh);
    // far ground ring so the world does not end at the terrain edge
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(this.world.half * 1.38, 900, 48, 1),
      new THREE.MeshLambertMaterial({ color: srgb(0.3, 0.42, 0.25) }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.2;
    g.add(ring);
    const skirt = new THREE.Mesh(
      new THREE.PlaneGeometry(this.world.half * 2.8, this.world.half * 2.8),
      new THREE.MeshLambertMaterial({ color: srgb(0.3, 0.42, 0.25) }),
    );
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = 0.6;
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
      const list = W.trees.filter((t) => t.kind === kind);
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

  private buildGates() {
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
      this.gates.push(g);
      this.group.add(g);
    }
  }

  private buildClouds(): THREE.Group {
    const g = new THREE.Group();
    const rnd = mulberry32(41);
    const mat = new THREE.MeshLambertMaterial({ color: '#fff4ea', flatShading: true, emissive: '#5a4a40' });
    for (let i = 0; i < 18; i++) {
      const c = new THREE.Group();
      const parts = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < parts; k++) {
        const s = 8 + rnd() * 10;
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), mat);
        m.position.set(k * s * 1.2 - parts * 5, rnd() * 4, rnd() * 8);
        m.scale.y = 0.55;
        c.add(m);
      }
      const a = rnd() * Math.PI * 2;
      const r = 120 + rnd() * 380;
      c.position.set(Math.cos(a) * r, 110 + rnd() * 60, Math.sin(a) * r);
      c.rotation.y = rnd() * Math.PI;
      g.add(c);
    }
    return g;
  }

  update(dt: number, time: number, nextCp: number, camera: THREE.Camera) {
    this.waterNormal.offset.x = (time * 0.012) % 1;
    this.waterNormal.offset.y = (time * 0.008) % 1;
    this.clouds.rotation.y += dt * 0.004;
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
