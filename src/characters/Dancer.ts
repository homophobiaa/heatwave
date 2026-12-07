import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Human } from './Human';
import { personMaterial, type People, type PersonKind } from './people';

/**
 * Strip-club dancers: one of the realistic bodies (the bikini one), optionally topless, with soft
 * tissue that moves on springs, and the routines they dance on the stage and in the private booth.
 *
 * Topless is made from the existing body at load: the bikini top's triangles are dropped (the
 * skin under it is still there, textured) and the small holes the character build cut in the body
 * where the cups pressed closest are closed again with a fan of triangles. Nothing is rebuilt
 * offline and no other person changes.
 *
 * Jiggle: each soft region (chest, seat) is a damped spring that trails its anchor bone. Its
 * offset goes to the vertex shader, which moves the vertices round that region's centre (in the
 * mesh's bind space, before skinning) by the offset, fading out to the region's edge.
 */

const BASE = 'beach_f';
const MAX_SPRINGS = 4;
/** how much fuller than the base body the dancers are: growth of the chest and seat from their centres */
const BUST = 0.85, SEAT = 0.45;

/** a soft region: centre (bind space), radius, the side it bulges to (+1 front, -1 back), its bone and spring */
interface Spring { c: THREE.Vector3; r: number; side: number; grow: number; bone: string; k: number; damp: number; max: number }

export interface DancerBody {
  kind: PersonKind;
  covered: THREE.BufferGeometry;
  topless: THREE.BufferGeometry | null;
  tex: { map: THREE.Texture; normal: THREE.Texture; mask: THREE.Texture };
  springs: Spring[];
}

type Img = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

function copyImage(img: Img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(img as CanvasImageSource, 0, 0);
  return { c, x };
}

/**
 * Close the holes in a body: boundary edges (used by one triangle) between skin vertices in the
 * chest are walked into loops, and each loop is fanned to a new vertex at its centre, raised a
 * little along the surface normal, with the average uv (so the atlas's own texture fills it) and
 * the skin weights of the nearest rim vertex. Returns a new geometry sharing nothing it changes.
 */
function fillHoles(g: THREE.BufferGeometry, keep: number[], inChest: (i: number) => boolean) {
  const edges = new Map<string, [number, number]>();
  for (let t = 0; t < keep.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = keep[t + k], b = keep[t + ((k + 1) % 3)];
    const key = a < b ? a + ',' + b : b + ',' + a;
    if (edges.has(key)) edges.delete(key); else edges.set(key, [a, b]);
  }
  const next = new Map<number, number>();
  for (const [a, b] of edges.values()) if (inChest(a) && inChest(b)) next.set(b, a); // walk the hole the other way round
  const loops: number[][] = [];
  const seen = new Set<number>();
  for (const s0 of next.keys()) {
    if (seen.has(s0)) continue;
    const loop: number[] = [];
    let v: number | undefined = s0;
    while (v !== undefined && !seen.has(v) && loop.length < 400) { seen.add(v); loop.push(v); v = next.get(v); }
    if (v === s0 && loop.length >= 3) loops.push(loop);
  }
  if (!loops.length) return { geo: g, filled: 0 };
  const n0 = g.attributes.position.count, add = loops.length;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const at = g.attributes[name] as THREE.BufferAttribute;
    const arr = new (at.array.constructor as any)((n0 + add) * at.itemSize);
    arr.set(at.array.subarray(0, n0 * at.itemSize));
    out.setAttribute(name, new THREE.BufferAttribute(arr, at.itemSize, at.normalized));
  }
  // the face morphs carry over; the new centre vertices (on the chest) do not move with them
  for (const name of Object.keys(g.morphAttributes)) {
    out.morphAttributes[name] = g.morphAttributes[name].map((at) => {
      const arr = new (at.array.constructor as any)((n0 + add) * at.itemSize);
      arr.set((at.array as Float32Array).subarray(0, n0 * at.itemSize));
      return new THREE.BufferAttribute(arr, at.itemSize, at.normalized);
    });
  }
  out.morphTargetsRelative = g.morphTargetsRelative;
  const P = out.attributes.position, N = out.attributes.normal, U = out.attributes.uv;
  const idx = keep.slice();
  loops.forEach((loop, li) => {
    const c = n0 + li;
    const cp = new THREE.Vector3(), cn = new THREE.Vector3();
    let cu = 0, cv = 0;
    for (const i of loop) { cp.x += P.getX(i); cp.y += P.getY(i); cp.z += P.getZ(i); if (N) cn.add(new THREE.Vector3(N.getX(i), N.getY(i), N.getZ(i))); if (U) { cu += U.getX(i); cv += U.getY(i); } }
    cp.divideScalar(loop.length); cn.normalize();
    let rad = 0;
    for (const i of loop) rad += Math.hypot(P.getX(i) - cp.x, P.getY(i) - cp.y, P.getZ(i) - cp.z);
    rad /= loop.length;
    cp.addScaledVector(cn, rad * 0.25);
    // every other attribute (skin index and weights...) from the rim vertex nearest the centre
    let near = loop[0], nd = 1e9;
    for (const i of loop) { const d = (P.getX(i) - cp.x) ** 2 + (P.getY(i) - cp.y) ** 2 + (P.getZ(i) - cp.z) ** 2; if (d < nd) { nd = d; near = i; } }
    for (const name of Object.keys(out.attributes)) {
      const at = out.attributes[name] as THREE.BufferAttribute;
      for (let k = 0; k < at.itemSize; k++) at.array[c * at.itemSize + k] = at.array[near * at.itemSize + k];
    }
    P.setXYZ(c, cp.x, cp.y, cp.z);
    if (N) N.setXYZ(c, cn.x, cn.y, cn.z);
    if (U) U.setXY(c, cu / loop.length, cv / loop.length);
    for (let k = 0; k < loop.length; k++) idx.push(loop[k], loop[(k + 1) % loop.length], c);
  });
  out.setIndex(idx);
  return { geo: out, filled: loops.length };
}

/** build the dancer body from the bikini person, or null if that body is not loaded */
export function dancerBody(P: People): DancerBody | null {
  const base = P.kinds.find((k) => k.id === BASE) ?? P.kinds.find((k) => k.female && k.age < 0.6);
  if (!base) return null;
  let sm: THREE.SkinnedMesh | null = null;
  base.scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !sm) sm = o as THREE.SkinnedMesh; });
  if (!sm) return null;
  const mesh = sm as THREE.SkinnedMesh;
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const pos = g.attributes.position, uv = g.attributes.uv, idx = g.index;
  const M = base.material;
  if (!idx || !uv || !M.map || !M.normalMap || !M.alphaMap) return null;
  const H = g.boundingBox!.max.y;

  // the mask's blue channel flags skin; anything else in the chest band is the bikini top
  const mk = copyImage(M.alphaMap.image as Img);
  const md = mk.x.getImageData(0, 0, mk.c.width, mk.c.height).data;
  const px = (u: number, v: number, w: number, h: number) => (Math.min(h - 1, Math.max(0, Math.floor(v * h))) * w + Math.min(w - 1, Math.max(0, Math.floor(u * w)))) * 4;
  const skinUV = (u: number, v: number) => md[px(u, v, mk.c.width, mk.c.height) + 2] > 128;
  const skin = (i: number) => skinUV(uv.getX(i), uv.getY(i));

  const keep: number[] = [];
  let removed = 0;
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const cu = (uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3, cv = (uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3;
    const cloth = !skin(a) || !skin(b) || !skin(c) || !skinUV(cu, cv);
    if (cloth && y > H * 0.62 && y < H * 0.8) { removed++; continue; }
    keep.push(a, b, c);
  }

  // soft regions: the most forward skin point each side of the chest, the most rearward of the seat
  const extreme = (s: number, y0: number, y1: number, front: boolean) => {
    let best = -1, bz = front ? -1e9 : 1e9;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), x = pos.getX(i) * s, z = pos.getZ(i);
      if (y < H * y0 || y > H * y1 || x < 0.025 || x > 0.16 || !skin(i)) continue;
      if (front ? z > bz : z < bz) { bz = z; best = i; }
    }
    return best;
  };
  const v3 = (i: number) => new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
  const springs: Spring[] = [];
  const chest: number[] = [];
  for (const s of [-1, 1]) {
    const a = extreme(s, 0.66, 0.77, true);
    if (a >= 0) { chest.push(a); springs.push({ c: v3(a).add(new THREE.Vector3(0, -0.012, -0.045)), r: 0.088, side: 1, grow: BUST, bone: 'spine_03', k: 105, damp: 3.2, max: 0.04 }); }
  }
  for (const s of [-1, 1]) {
    const a = extreme(s, 0.44, 0.56, false);
    if (a >= 0) springs.push({ c: v3(a).add(new THREE.Vector3(0, 0, 0.045)), r: 0.095, side: -1, grow: SEAT, bone: 'pelvis', k: 150, damp: 4.5, max: 0.03 });
  }

  const tex = { map: M.map, normal: M.normalMap, mask: M.alphaMap };
  let topless: THREE.BufferGeometry | null = null;
  if (removed > 20 && chest.length === 2) {
    const inChest = (i: number) => { const y = pos.getY(i); return y > H * 0.64 && y < H * 0.8 && pos.getZ(i) > 0.02 && Math.abs(pos.getX(i)) < 0.17 && skin(i); };
    topless = fillHoles(g, keep, inChest).geo;
    topless.boundingBox = g.boundingBox!.clone();
    topless.computeBoundingSphere();
  }

  // the dancers' own copy of the person, sharing its skeleton binding and retargeted motions
  const scene = SkeletonUtils.clone(base.scene);
  const kind: PersonKind = { ...base, id: 'dancer', scene };
  return { kind, covered: g, topless, tex, springs };
}

const JIGGLE_VS = /* glsl */ `
  for (int j = 0; j < ${MAX_SPRINGS}; j++) {
    vec3 dj = transformed - uJC[j];
    float wj = (1.0 - smoothstep(0.0, uJR[j], length(dj * vec3(1.0, 1.0, 0.8)))) * smoothstep(-0.015, 0.02, dj.z * uJS[j]);
    float sj = wj * wj * (3.0 - 2.0 * wj);
    // fuller: pushed out from the centre (most along the side it faces), then the spring's swing
    transformed += dj * uJK[j] * sj + vec3(0.0, 0.0, uJS[j] * uJK[j] * 0.02 * sj) + uJO[j] * sj;
  }
`;

const _m = new THREE.Matrix4(), _m3 = new THREE.Matrix3(), _a = new THREE.Vector3(), _d = new THREE.Vector3();

export type DancerMode = 'sway' | 'dance' | 'back' | 'circle' | 'lean' | 'walk';

/** one dancer: a skinned body, its springs, and a routine */
export class Dancer {
  readonly root = new THREE.Group();
  readonly human: Human;
  private mat: THREE.MeshStandardMaterial;
  private U = {
    uJC: { value: Array.from({ length: MAX_SPRINGS }, () => new THREE.Vector3(0, -10, 0)) },
    uJO: { value: Array.from({ length: MAX_SPRINGS }, () => new THREE.Vector3()) },
    uJR: { value: Array.from({ length: MAX_SPRINGS }, () => 0.001) },
    uJS: { value: Array.from({ length: MAX_SPRINGS }, () => 1) },
    uJK: { value: Array.from({ length: MAX_SPRINGS }, () => 0) },
  };
  private mass: THREE.Vector3[] = [];
  private vel: THREE.Vector3[] = [];
  private boneIdx: number[] = [];
  private settled = false;
  /** world placement: where she dances, and the heading she faces */
  x = 0; y = 0; z = 0; heading = 0;
  /** the heading she turns towards (eased) */
  face = 0;
  mode: DancerMode = 'sway';
  private modeT = 0; private modeLen = 6;
  private orbit = 0;
  /** routine clock and a per-dancer offset so they do not move in step */
  private t = Math.random() * 20;
  topless = false;

  constructor(P: People, private body: DancerBody, topless: boolean, private pole: { x: number; z: number } | null = null) {
    this.human = new Human(P, body.kind);
    this.root.add(this.human.root);
    const mesh = this.human.inst.mesh;
    const t = body.tex;
    const { m } = personMaterial(t.map, t.normal, t.mask);
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r);
      Object.assign(sh.uniforms, this.U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec3 uJC[${MAX_SPRINGS}]; uniform vec3 uJO[${MAX_SPRINGS}]; uniform float uJR[${MAX_SPRINGS}]; uniform float uJS[${MAX_SPRINGS}]; uniform float uJK[${MAX_SPRINGS}];`)
        .replace('#include <skinning_vertex>', JIGGLE_VS + '#include <skinning_vertex>');
    };
    m.customProgramCacheKey = () => 'dancer-v1';
    mesh.material = this.mat = m;
    body.springs.forEach((s, i) => {
      this.U.uJC.value[i].copy(s.c); this.U.uJR.value[i] = s.r; this.U.uJS.value[i] = s.side; this.U.uJK.value[i] = s.grow;
      this.mass.push(new THREE.Vector3()); this.vel.push(new THREE.Vector3());
      this.boneIdx.push(mesh.skeleton.bones.indexOf(this.human.bone(s.bone)));
    });
    this.setTopless(topless);
    this.human.idle = 'Idle_Loop';
  }

  setTopless(on: boolean) {
    const b = this.body, go = on && !!b.topless;
    this.topless = go;
    this.human.inst.mesh.geometry = go ? b.topless! : b.covered;
  }

  /** place at a spot and face; snaps the springs */
  place(x: number, y: number, z: number, heading: number) {
    this.x = x; this.y = y; this.z = z; this.heading = this.face = heading;
    this.settled = false;
    this.human.resetFeet();
  }

  private next(modes: DancerMode[]) {
    this.modeT = 0;
    this.mode = modes[Math.floor(Math.random() * modes.length)];
    this.modeLen = this.mode === 'dance' ? 4 + Math.random() * 3 : this.mode === 'circle' ? 6 + Math.random() * 4 : 5 + Math.random() * 5;
  }

  /** dance on the stage round `home` (facing the room at `homeFace`) */
  stage(dt: number, home: { x: number; y: number; z: number; a: number }) {
    this.modeT += dt;
    if (this.modeT > this.modeLen) this.next(this.pole ? ['sway', 'sway', 'back', 'dance', 'circle'] : ['sway', 'back', 'dance']);
    const h = this.human;
    if (this.mode === 'circle' && this.pole) {
      // walk slowly round the pole, one hand's reach from it
      const R = 0.42, w = 0.75;
      this.orbit += dt * w;
      const tx = this.pole.x + Math.sin(this.orbit) * R, tz = this.pole.z + Math.cos(this.orbit) * R;
      this.x += (tx - this.x) * Math.min(1, dt * 4); this.z += (tz - this.z) * Math.min(1, dt * 4);
      this.face = this.orbit + Math.PI / 2;
      h.anchor = false; h.setLoco(0.4); h.speed = R * w; h.sway = 0.25; h.dip = 0;
    } else {
      // drift back to the spot (the end of an orbit), then dance there
      this.x += (home.x - this.x) * Math.min(1, dt * 1.5); this.z += (home.z - this.z) * Math.min(1, dt * 1.5);
      const away = this.mode === 'back';
      this.face = home.a + (away ? Math.PI : 0) + 0.25 * Math.sin(this.t * 0.31);
      this.routine(dt, this.mode === 'dance' ? 'dance' : away ? 'back' : 'sway');
      if (this.pole) this.orbit = Math.atan2(this.x - this.pole.x, this.z - this.pole.z);
    }
    this.y = home.y;
    this.finish(dt);
  }

  /** a private dance for someone seated at `seat` facing `seatA`; `t` is seconds into it */
  lap(dt: number, seat: { x: number; y: number; z: number; a: number }, t: number) {
    const fx = Math.sin(seat.a), fz = Math.cos(seat.a);
    const beat = t % 24;
    const mode: DancerMode = beat < 6 ? 'sway' : beat < 12 ? 'back' : beat < 18 ? 'lean' : 'dance';
    const dist = mode === 'lean' ? 0.74 : mode === 'back' ? 0.62 : 0.82;
    const tx = seat.x + fx * dist, tz = seat.z + fz * dist;
    this.x += (tx - this.x) * Math.min(1, dt * 2.5); this.z += (tz - this.z) * Math.min(1, dt * 2.5);
    this.y = seat.y;
    this.face = seat.a + Math.PI + (mode === 'back' ? Math.PI : 0);
    this.routine(dt, mode);
    if (mode === 'back') this.human.dip = 0.18 + 0.06 * Math.sin(t * 2.6);
    this.finish(dt);
  }

  /** walk to a point (m/s), facing where she goes; true when there */
  walkTo(dt: number, x: number, z: number, y: number) {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz);
    const h = this.human;
    h.anchor = false; h.sway = 0; h.dip = 0; h.setLoco(0.3);
    if (d < 0.05) { h.speed = 0; this.y = y; this.finish(dt); return true; }
    const v = Math.min(1.05, d * 2);
    this.x += (dx / d) * v * dt; this.z += (dz / d) * v * dt; this.y = y;
    this.face = Math.atan2(dx, dz);
    h.speed = v;
    this.finish(dt);
    return false;
  }

  private routine(dt: number, mode: DancerMode) {
    const h = this.human, t = this.t;
    const turning = Math.abs(Math.atan2(Math.sin(this.face - this.heading), Math.cos(this.face - this.heading))) > 0.35;
    if (mode === 'dance') {
      h.play('Dance_Loop', { loop: true, rate: 0.75, fade: 0.4 });
      h.anchor = false; h.sway = 0.35; h.dip = 0;
    } else {
      h.setLoco(0.5); h.speed = 0;
      // the feet stay put while she sways; they are let go to turn round
      h.anchor = !turning;
      h.sway = mode === 'back' ? 1 : mode === 'lean' ? 0.7 : 0.85;
      h.swayRate = mode === 'back' ? 0.62 : 0.42;
      h.dip = mode === 'back' ? 0.1 + 0.05 * Math.sin(t * 2.6) : 0.025 + 0.025 * Math.sin(t * 1.3);
      h.pitch = mode === 'lean' ? -0.22 - 0.06 * Math.sin(t * 1.3) : mode === 'back' ? -0.25 : 0;
    }
    if (mode !== 'lean' && mode !== 'back') h.pitch = 0;
  }

  private finish(dt: number) {
    this.t += dt;
    const d = Math.atan2(Math.sin(this.face - this.heading), Math.cos(this.face - this.heading));
    this.heading += d * Math.min(1, dt * 3);
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.heading;
    this.human.update(dt);
    this.jiggle(dt);
  }

  /** spring the soft regions after their bones and hand the offsets to the shader */
  private jiggle(dt: number) {
    const mesh = this.human.inst.mesh, sk = mesh.skeleton;
    this.root.updateMatrixWorld(true);
    const S = this.body.springs;
    const n = Math.min(4, Math.max(1, Math.ceil(dt * 240))), h = Math.min(dt, 0.1) / n;
    for (let i = 0; i < S.length; i++) {
      const s = S[i], b = sk.bones[this.boneIdx[i]];
      if (!b) continue;
      // bind space -> world for a point carried by this bone
      _m.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse).multiply(b.matrixWorld).multiply(sk.boneInverses[this.boneIdx[i]]).multiply(mesh.bindMatrix);
      _a.copy(s.c).applyMatrix4(_m);
      const m = this.mass[i], v = this.vel[i];
      if (!this.settled || m.distanceToSquared(_a) > 0.25) { m.copy(_a); v.set(0, 0, 0); }
      for (let k = 0; k < n; k++) {
        _d.subVectors(_a, m).multiplyScalar(s.k).addScaledVector(v, -s.damp);
        v.addScaledVector(_d, h);
        m.addScaledVector(v, h);
      }
      _d.subVectors(m, _a);
      const l = _d.length();
      if (l > s.max) { _d.multiplyScalar(s.max / l); m.copy(_a).add(_d); v.multiplyScalar(0.6); }
      // world offset -> bind space
      _m3.setFromMatrix4(_m).invert();
      this.U.uJO.value[i].copy(_d).applyMatrix3(_m3);
    }
    this.settled = true;
  }

  dispose() { this.mat.dispose(); }
}
