// A big static mesh drawn with one call but culled in pieces: its index buffer holds only
// the chunks inside the camera's view, rewritten whenever that set changes. The terrain and
// the mountain range keep the culling of many small meshes without a draw call per chunk.
import * as THREE from 'three';

/** A run of the index buffer (start and count in indices) and the bounds of its triangles. */
export interface Chunk {
  start: number;
  count: number;
  box: THREE.Box3;
}

const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();

export class ChunkedMesh extends THREE.Mesh {
  private readonly all: Uint16Array | Uint32Array;
  private readonly inView: Uint8Array;

  /** `geometry`'s index must list the chunks one after another, as `chunks` describes them. */
  constructor(
    geometry: THREE.BufferGeometry,
    private readonly chunks: Chunk[],
    material: THREE.Material,
  ) {
    super(geometry, material);
    const index = geometry.index!;
    index.setUsage(THREE.DynamicDrawUsage);
    this.all = (index.array as Uint16Array | Uint32Array).slice();
    // 2 = unknown: the first cull always rewrites
    this.inView = new Uint8Array(chunks.length).fill(2);
    this.frustumCulled = false;
  }

  /** Keep only the chunks the camera can see. The camera's matrices must be current. */
  cull(camera: THREE.Camera) {
    this.updateWorldMatrix(true, false);
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
    _frustum.setFromProjectionMatrix(_m);
    let changed = false;
    for (let i = 0; i < this.chunks.length; i++) {
      const v = _frustum.intersectsBox(this.chunks[i].box) ? 1 : 0;
      if (v !== this.inView[i]) {
        this.inView[i] = v;
        changed = true;
      }
    }
    if (!changed) return;
    const index = this.geometry.index!;
    const dst = index.array as Uint16Array | Uint32Array;
    let n = 0;
    for (let i = 0; i < this.chunks.length; i++) {
      if (!this.inView[i]) continue;
      const c = this.chunks[i];
      dst.set(this.all.subarray(c.start, c.start + c.count), n);
      n += c.count;
    }
    this.geometry.setDrawRange(0, n);
    index.clearUpdateRanges();
    if (n > 0) index.addUpdateRange(0, n);
    index.needsUpdate = true;
  }
}

/**
 * The index of a (segs x segs) grid of quads whose vertices run row by row (PlaneGeometry
 * order), cut into square chunks of `size` cells, with each chunk's bounds from `position`.
 */
export function gridChunks(position: THREE.BufferAttribute, segs: number, size: number): { index: number[]; chunks: Chunk[] } {
  const n = segs + 1;
  const index: number[] = [];
  const chunks: Chunk[] = [];
  const v = new THREE.Vector3();
  for (let cj = 0; cj < segs; cj += size) {
    for (let ci = 0; ci < segs; ci += size) {
      const start = index.length;
      const box = new THREE.Box3();
      const i1 = Math.min(ci + size, segs);
      const j1 = Math.min(cj + size, segs);
      for (let j = cj; j < j1; j++) {
        for (let i = ci; i < i1; i++) {
          // same winding as PlaneGeometry
          const a = j * n + i;
          const b = (j + 1) * n + i;
          index.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
      for (let j = cj; j <= j1; j++) for (let i = ci; i <= i1; i++) box.expandByPoint(v.fromBufferAttribute(position, j * n + i));
      chunks.push({ start, count: index.length - start, box });
    }
  }
  return { index, chunks };
}
