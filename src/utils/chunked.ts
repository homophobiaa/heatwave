import * as THREE from 'three';

/** registry for distance culling */
export interface CullEntry { obj: THREE.Object3D; x: number; z: number; r: number; max: number; min?: number; fixed?: boolean }
/** registry for distance culling; min/fixed entries are level-of-detail bands (not scaled by the preset) */
export const CULL_LIST: CullEntry[] = [];
export let CULL_SCALE = { v: 1 };

export function distanceCull(cx: number, cz: number) {
  const k = CULL_SCALE.v;
  for (const c of CULL_LIST) {
    const d = Math.hypot(c.x - cx, c.z - cz) - c.r;
    c.obj.visible = c.fixed ? d < c.max && d >= (c.min ?? -1e9) : d < c.max * k && d >= (c.min ?? -1e9);
  }
}

export interface InstSpec { matrix: THREE.Matrix4; color?: THREE.Color; ref?: { mesh: THREE.InstancedMesh; index: number } }

/**
 * Split instances into spatial chunks so frustum culling (camera AND shadow) works per chunk.
 */
export function chunkedInstances(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: InstSpec[], opts: { chunk?: number; cast?: boolean; receive?: boolean; depthMat?: THREE.Material; maxDist?: number; minDist?: number; fixed?: boolean; entries?: CullEntry[] } = {}) {
  const chunk = opts.chunk ?? 260;
  const group = new THREE.Group();
  const buckets = new Map<string, InstSpec[]>();
  const p = new THREE.Vector3();
  for (const it of list) {
    p.setFromMatrixPosition(it.matrix);
    const k = `${Math.floor(p.x / chunk)},${Math.floor(p.z / chunk)}`;
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(it);
  }
  for (const [, b] of buckets) {
    const im = new THREE.InstancedMesh(geo, mat, b.length);
    b.forEach((it, i) => {
      im.setMatrixAt(i, it.matrix);
      it.ref = { mesh: im, index: i };
      if (it.color) im.setColorAt(i, it.color);
    });
    im.castShadow = opts.cast ?? true;
    im.receiveShadow = opts.receive ?? true;
    if (opts.depthMat) im.customDepthMaterial = opts.depthMat;
    im.computeBoundingSphere();
    im.userData.full = b.length;
    group.add(im);
    const bs = im.boundingSphere!;
    let e: CullEntry = { obj: im, x: bs.center.x, z: bs.center.z, r: bs.radius, max: opts.maxDist ?? 700, min: opts.minDist, fixed: opts.fixed };
    if (opts.entries) {
      // LOD bands: measure the chunk from the instance positions alone so every LOD of the same
      // chunk gets the same centre and radius and the bands meet exactly
      const c = new THREE.Vector3(), q = new THREE.Vector3();
      b.forEach((it) => c.add(q.setFromMatrixPosition(it.matrix)));
      c.divideScalar(b.length);
      let r = 0;
      b.forEach((it) => (r = Math.max(r, q.setFromMatrixPosition(it.matrix).distanceTo(c))));
      e = { ...e, x: c.x, z: c.z, r: r + 3 };
      opts.entries.push(e);
    }
    CULL_LIST.push(e);
  }
  return group;
}
