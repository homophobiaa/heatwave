import * as THREE from 'three';

/** registry for distance culling */
export const CULL_LIST: { obj: THREE.Object3D; x: number; z: number; r: number; max: number }[] = [];
export let CULL_SCALE = { v: 1 };

export function distanceCull(cx: number, cz: number) {
  const k = CULL_SCALE.v;
  for (const c of CULL_LIST) {
    const d = Math.hypot(c.x - cx, c.z - cz) - c.r;
    c.obj.visible = d < c.max * k;
  }
}

export interface InstSpec { matrix: THREE.Matrix4; color?: THREE.Color; ref?: { mesh: THREE.InstancedMesh; index: number } }

/**
 * Split instances into spatial chunks so frustum culling (camera AND shadow) works per chunk.
 */
export function chunkedInstances(geo: THREE.BufferGeometry, mat: THREE.Material, list: InstSpec[], opts: { chunk?: number; cast?: boolean; receive?: boolean; depthMat?: THREE.Material; maxDist?: number } = {}) {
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
    CULL_LIST.push({ obj: im, x: bs.center.x, z: bs.center.z, r: bs.radius, max: opts.maxDist ?? 700 });
  }
  return group;
}
