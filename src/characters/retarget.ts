import * as THREE from 'three';

/**
 * Animation retargeting between humanoid skeletons that share (or are mapped to) the
 * Unreal-mannequin bone names: pelvis, spine_01..03, neck_01, head, clavicle/upperarm/lowerarm/hand,
 * fingers, thigh/calf/foot/ball.
 *
 * A source clip is reduced to a skeleton-independent form: for every bone and frame, the
 * model-space rotation it went through since the source's reference pose (a T-pose), plus the
 * pelvis's travel as a fraction of hip height. A target skeleton first turns each of its bones to
 * point where the source's did in that reference pose; playing a clip then applies the same
 * model-space turns to those aligned bones and converts them back to local rotations. So one clip
 * drives any body shape, height or rest pose, and is converted once per skeleton at load.
 */

/** Quaternius' first Universal Animation Library uses Rigify deform bones */
export const RIGIFY_MAP: Record<string, string> = {
  'DEF-hips': 'pelvis', 'DEF-spine.001': 'spine_01', 'DEF-spine.002': 'spine_02', 'DEF-spine.003': 'spine_03',
  'DEF-neck': 'neck_01', 'DEF-head': 'head',
};
for (const [s, l] of [['L', 'l'], ['R', 'r']] as const) {
  Object.assign(RIGIFY_MAP, {
    [`DEF-shoulder.${s}`]: `clavicle_${l}`, [`DEF-upper_arm.${s}`]: `upperarm_${l}`, [`DEF-forearm.${s}`]: `lowerarm_${l}`,
    [`DEF-hand.${s}`]: `hand_${l}`, [`DEF-thigh.${s}`]: `thigh_${l}`, [`DEF-shin.${s}`]: `calf_${l}`,
    [`DEF-foot.${s}`]: `foot_${l}`, [`DEF-toe.${s}`]: `ball_${l}`,
  });
  for (const f of ['index', 'middle', 'ring', 'pinky']) for (const k of [1, 2, 3]) RIGIFY_MAP[`DEF-f_${f}.0${k}.${s}`] = `${f}_0${k}_${l}`;
  for (const k of [1, 2, 3]) RIGIFY_MAP[`DEF-thumb.0${k}.${s}`] = `thumb_0${k}_${l}`;
}

/** which child a bone points at (for aligning rest poses) */
const AIM: Record<string, string> = { pelvis: 'spine_01', spine_01: 'spine_02', spine_02: 'spine_03', spine_03: 'neck_01', neck_01: 'head' };
for (const l of ['l', 'r']) {
  Object.assign(AIM, {
    [`clavicle_${l}`]: `upperarm_${l}`, [`upperarm_${l}`]: `lowerarm_${l}`, [`lowerarm_${l}`]: `hand_${l}`, [`hand_${l}`]: `middle_01_${l}`,
    [`thigh_${l}`]: `calf_${l}`, [`calf_${l}`]: `foot_${l}`, [`foot_${l}`]: `ball_${l}`,
  });
  for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) { AIM[`${f}_01_${l}`] = `${f}_02_${l}`; AIM[`${f}_02_${l}`] = `${f}_03_${l}`; }
}

/**
 * Bones whose rest direction is anatomy, not pose: where the rig puts the hip, spine, neck and
 * collarbone joints inside the body differs between skeletons (the mannequin's pelvis bone points
 * 46 degrees further forward than a MakeHuman one, its collarbones 38 degrees further back), while
 * both stand upright with level shoulders in their rest poses. Turning these to the source's
 * directions would bend the mesh into the source's anatomy (tipped hips, arched back, chest out,
 * shoulders and arms pulled back), so they keep their own rest rotation as the reference pose.
 * Limbs are different: T-pose against A-pose is a real difference in pose, so they are aligned.
 */
export const ANATOMY = new Set(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'clavicle_r']);

export interface CanonClip {
  name: string;
  duration: number;
  fps: number;
  frames: number;
  bones: string[];
  /** frames x bones x 4: model-space rotation since the reference pose */
  rot: Float32Array;
  /** frames x 3: pelvis travel since the reference pose, in hip heights (model space) */
  hips: Float32Array;
  /** ground speed the steps are made for, in hip heights per second (0 when standing) */
  speed: number;
}

export interface CanonLibrary {
  /** model-space direction each bone points in the reference pose */
  dirs: Record<string, [number, number, number]>;
  clips: CanonClip[];
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

/** model-space (relative to `space`) rotation and position of a bone */
function modelTRS(b: THREE.Object3D, inv: THREE.Matrix4, q: THREE.Quaternion, p: THREE.Vector3) {
  _m.multiplyMatrices(inv, b.matrixWorld);
  _m.decompose(p, q, _v2);
}

/**
 * Reduce the clips of a loaded glTF to canonical form. `map` renames source bones to mannequin
 * names (identity when absent); `refClip` is a clip whose first frame is the T-pose.
 */
export function canonicalize(gltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }, opts: { map?: Record<string, string>; refClip: string; fps?: number; only?: string[] }): CanonLibrary {
  const fps = opts.fps ?? 30;
  const scene = gltf.scene;
  const byName = new Map<string, THREE.Bone>();
  // the loader sanitises node names (DEF-spine.001 arrives as DEF-spine001), so match both spellings
  const map = opts.map ? { ...opts.map } : undefined;
  if (map) for (const [k, v] of Object.entries(opts.map!)) map[THREE.PropertyBinding.sanitizeNodeName(k)] = v;
  scene.traverse((o) => { if ((o as THREE.Bone).isBone) { const n = map ? map[o.name] : o.name; if (n) byName.set(n, o as THREE.Bone); } });
  const names = [...byName.keys()];
  const pelvis = byName.get('pelvis');
  if (!pelvis) throw new Error('canonicalize: no pelvis');
  // model space: the parent of the skeleton's top bone
  let top: THREE.Object3D = pelvis;
  while (top.parent && (top.parent as THREE.Bone).isBone) top = top.parent;
  const space = top.parent ?? scene;
  const mixer = new THREE.AnimationMixer(scene);
  const sample = (clip: THREE.AnimationClip, t: number) => {
    mixer.stopAllAction();
    // play once and hold the end: a repeating action wraps the clip's last moment back to its first frame
    const a = mixer.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.reset().play(); mixer.setTime(t);
    scene.updateMatrixWorld(true);
  };
  const inv = new THREE.Matrix4();
  const ref = gltf.animations.find((c) => c.name === opts.refClip);
  if (!ref) throw new Error('canonicalize: no reference clip ' + opts.refClip);
  sample(ref, 0);
  inv.copy(space.matrixWorld).invert();
  const refQ = new Map<string, THREE.Quaternion>(), refP = new Map<string, THREE.Vector3>();
  for (const n of names) { const q = new THREE.Quaternion(), p = new THREE.Vector3(); modelTRS(byName.get(n)!, inv, q, p); refQ.set(n, q); refP.set(n, p); }
  const dirs: CanonLibrary['dirs'] = {};
  for (const n of names) {
    const c = AIM[n];
    if (c && refP.has(c)) { _v.copy(refP.get(c)!).sub(refP.get(n)!).normalize(); dirs[n] = [_v.x, _v.y, _v.z]; }
  }
  // hip height: pelvis above the lower foot
  const hipH = refP.get('pelvis')!.y - Math.min(refP.get('foot_l')?.y ?? 0, refP.get('foot_r')?.y ?? 0);
  const clips: CanonClip[] = [];
  for (const clip of gltf.animations) {
    if (clip.name === opts.refClip) continue;
    if (opts.only && !opts.only.includes(clip.name)) continue;
    const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
    const rot = new Float32Array(frames * names.length * 4), hips = new Float32Array(frames * 3);
    // the feet: the lower one is planted, and slides back at the speed the body moves forward
    const feet: number[][] = [];
    for (let f = 0; f < frames; f++) {
      sample(clip, Math.min(clip.duration, f / fps));
      inv.copy(space.matrixWorld).invert();
      names.forEach((n, i) => {
        const p = new THREE.Vector3();
        modelTRS(byName.get(n)!, inv, _q, p);
        _q2.copy(refQ.get(n)!).invert();
        _q.multiply(_q2); // since the reference: q * ref^-1
        rot.set([_q.x, _q.y, _q.z, _q.w], (f * names.length + i) * 4);
        if (n === 'pelvis') { p.sub(refP.get('pelvis')!).divideScalar(hipH); hips.set([p.x, p.y, p.z], f * 3); }
      });
      const fp: number[] = [];
      for (const n of ['ball_l', 'ball_r']) { const b = byName.get(n); if (b) { modelTRS(b, inv, _q, _v); fp.push(_v.x / hipH, _v.y / hipH, _v.z / hipH); } }
      feet.push(fp);
    }
    clips.push({ name: clip.name, duration: clip.duration, fps, frames, bones: names, rot, hips, speed: stepSpeed(feet, hips, fps) });
  }
  mixer.stopAllAction();
  return { dirs, clips };
}

/**
 * How fast a clip's steps carry the body, in hip heights per second: the median horizontal speed
 * of the body over the planted (lower) foot, across frames where one foot is clearly down.
 */
function stepSpeed(feet: number[][], hips: Float32Array, fps: number) {
  if (feet.length < 3 || feet[0].length < 6) return 0;
  let ground = Infinity;
  for (const b of feet) ground = Math.min(ground, b[1], b[4]);
  const v: number[] = [];
  for (let f = 1; f < feet.length; f++) {
    const a = feet[f - 1], b = feet[f];
    const k = b[1] < b[4] ? 0 : 3;
    // only while that foot is on the ground (sprints spend much of the cycle in the air)
    if (b[k + 1] > ground + 0.03 || a[k + 1] > ground + 0.03) continue;
    const hx = (hips[f * 3] - hips[(f - 1) * 3]) - (b[k] - a[k]), hz = (hips[f * 3 + 2] - hips[(f - 1) * 3 + 2]) - (b[k + 2] - a[k + 2]);
    v.push(Math.hypot(hx, hz) * fps);
  }
  if (v.length < 3) return 0;
  v.sort((x, y) => x - y);
  const s = v[v.length >> 1];
  return s < 0.15 ? 0 : s;
}

/** pack a library into one binary file: a JSON header, then int16 rotations and float32 hips per clip */
export function encodeLibrary(lib: CanonLibrary): ArrayBuffer {
  const head = { dirs: lib.dirs, clips: lib.clips.map((c) => ({ name: c.name, duration: c.duration, fps: c.fps, frames: c.frames, bones: c.bones, speed: +c.speed.toFixed(4) })) };
  const json = new TextEncoder().encode(JSON.stringify(head));
  const hl = (json.length + 3) & ~3;
  let size = 4 + hl;
  for (const c of lib.clips) size += c.rot.length * 2 + c.hips.length * 4 + ((c.rot.length * 2) & 2);
  const buf = new ArrayBuffer(size), dv = new DataView(buf);
  dv.setUint32(0, json.length, true);
  new Uint8Array(buf, 4, json.length).set(json);
  let o = 4 + hl;
  for (const c of lib.clips) {
    const r = new Int16Array(buf, o, c.rot.length);
    for (let i = 0; i < c.rot.length; i++) r[i] = Math.round(Math.max(-1, Math.min(1, c.rot[i])) * 32767);
    o += c.rot.length * 2; o += o & 2;
    new Float32Array(buf, o, c.hips.length).set(c.hips);
    o += c.hips.length * 4;
  }
  return buf;
}

export function decodeLibrary(buf: ArrayBuffer): CanonLibrary {
  const dv = new DataView(buf);
  const jl = dv.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl)));
  let o = 4 + ((jl + 3) & ~3);
  const clips: CanonClip[] = head.clips.map((h: Omit<CanonClip, 'rot' | 'hips'>) => {
    const n = h.frames * h.bones.length * 4;
    const r16 = new Int16Array(buf, o, n), rot = new Float32Array(n);
    for (let i = 0; i < n; i += 4) {
      // renormalise after quantisation
      const x = r16[i] / 32767, y = r16[i + 1] / 32767, z = r16[i + 2] / 32767, w = r16[i + 3] / 32767, l = 1 / (Math.hypot(x, y, z, w) || 1);
      rot[i] = x * l; rot[i + 1] = y * l; rot[i + 2] = z * l; rot[i + 3] = w * l;
    }
    o += n * 2; o += o & 2;
    const hips = new Float32Array(buf.slice(o, o + h.frames * 12));
    o += h.frames * 12;
    return { ...h, rot, hips };
  });
  return { dirs: head.dirs, clips };
}

/** what a target skeleton needs to play canonical clips */
export interface RetargetBinding {
  bones: Map<string, THREE.Bone>;
  /** model-space rotation of each bone once aligned to the reference pose */
  alignedQ: Map<string, THREE.Quaternion>;
  /** model-space bind rotation of each bone's parent chain root (for unmapped parents) */
  bindQ: Map<THREE.Object3D, THREE.Quaternion>;
  space: THREE.Object3D;
  hipH: number;
  pelvisBind: THREE.Vector3;
}

/** align a skinned skeleton (in its bind pose) to a library's reference pose */
export function bindSkeleton(skeleton: THREE.Skeleton, lib: CanonLibrary): RetargetBinding {
  skeleton.pose();
  const bones = new Map<string, THREE.Bone>();
  for (const b of skeleton.bones) bones.set(b.name, b);
  const pelvis = bones.get('pelvis')!;
  let top: THREE.Object3D = pelvis;
  while (top.parent && (top.parent as THREE.Bone).isBone) top = top.parent;
  const space = top.parent!;
  space.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const bindQ = new Map<THREE.Object3D, THREE.Quaternion>(), bindP = new Map<string, THREE.Vector3>();
  for (const b of skeleton.bones) { const q = new THREE.Quaternion(), p = new THREE.Vector3(); modelTRS(b, inv, q, p); bindQ.set(b, q); bindP.set(b.name, p); }
  const alignedQ = new Map<string, THREE.Quaternion>();
  for (const [n, b] of bones) {
    const d = lib.dirs[n], c = AIM[n];
    const q = bindQ.get(b)!.clone();
    if (d && c && bindP.has(c) && !ANATOMY.has(n)) {
      _v.copy(bindP.get(c)!).sub(bindP.get(n)!).normalize();
      _v2.set(d[0], d[1], d[2]);
      _q.setFromUnitVectors(_v, _v2);
      q.premultiply(_q);
    }
    alignedQ.set(n, q);
  }
  const hipH = bindP.get('pelvis')!.y - Math.min(bindP.get('foot_l')?.y ?? 0, bindP.get('foot_r')?.y ?? 0);
  return { bones, alignedQ, bindQ, space, hipH, pelvisBind: pelvis.position.clone() };
}

/** a canonical clip converted for one skeleton: local rotations per bone and the pelvis position */
export interface BoneTracks {
  /** per bone of the skeleton (same order as skeleton.bones): frames x 4 local quaternions, or null */
  q: (Float32Array | null)[];
  /** frames x 3: the pelvis's local position */
  hips: Float32Array;
}

/** convert a canonical clip into local bone rotations for a bound skeleton */
export function buildTracks(bind: RetargetBinding, skeleton: THREE.Skeleton, clip: CanonClip, opts: { inPlace?: boolean } = {}): BoneTracks {
  const nb = clip.bones.length;
  const idx = new Map(clip.bones.map((n, i) => [n, i]));
  // process parents before children: order the target's bones by depth
  const order = skeleton.bones.filter((b) => idx.has(b.name));
  const depth = (b: THREE.Object3D) => { let d = 0; for (let p = b.parent; p && (p as THREE.Bone).isBone; p = p.parent) d++; return d; };
  order.sort((a, b) => depth(a) - depth(b));
  const q: (Float32Array | null)[] = skeleton.bones.map((b) => (idx.has(b.name) ? new Float32Array(clip.frames * 4) : null));
  const slot = new Map(skeleton.bones.map((b, i) => [b, i]));
  const hips = new Float32Array(clip.frames * 3);
  const world = new Map<THREE.Object3D, THREE.Quaternion>();
  const pelvis = bind.bones.get('pelvis')!;
  const pq = pelvis.parent && (pelvis.parent as THREE.Bone).isBone ? bind.bindQ.get(pelvis.parent)! : new THREE.Quaternion();
  const pqInv = pq.clone().invert();
  const pScale = pelvis.parent ? pelvis.parent.getWorldScale(new THREE.Vector3()).x / bind.space.getWorldScale(new THREE.Vector3()).x : 1;
  const tmp = new THREE.Quaternion();
  for (let f = 0; f < clip.frames; f++) {
    world.clear();
    for (const b of order) {
      const o = (f * nb + idx.get(b.name)!) * 4;
      const w = new THREE.Quaternion(clip.rot[o], clip.rot[o + 1], clip.rot[o + 2], clip.rot[o + 3]).multiply(bind.alignedQ.get(b.name)!);
      world.set(b, w);
      const pw = world.get(b.parent!) ?? bind.bindQ.get(b.parent!) ?? tmp.identity();
      _q.copy(pw).invert().multiply(w);
      const a = q[slot.get(b)!]!;
      // keep consecutive keys in the same hemisphere so interpolation takes the short way
      if (f > 0 && a[f * 4 - 4] * _q.x + a[f * 4 - 3] * _q.y + a[f * 4 - 2] * _q.z + a[f * 4 - 1] * _q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      a.set([_q.x, _q.y, _q.z, _q.w], f * 4);
    }
    _v.set(clip.hips[f * 3], clip.hips[f * 3 + 1], clip.hips[f * 3 + 2]).multiplyScalar(bind.hipH);
    if (opts.inPlace) { _v.x = 0; _v.z = 0; }
    _v.applyQuaternion(pqInv).divideScalar(pScale || 1).add(bind.pelvisBind);
    hips.set([_v.x, _v.y, _v.z], f * 3);
  }
  return { q, hips };
}

/** turn a canonical clip into a THREE.AnimationClip for a bound skeleton */
export function buildClip(bind: RetargetBinding, clip: CanonClip, opts: { inPlace?: boolean } = {}): THREE.AnimationClip {
  const bones = [...bind.bones.values()];
  const sk = { bones } as THREE.Skeleton;
  const t = buildTracks(bind, sk, clip, opts);
  const times = new Float32Array(clip.frames);
  for (let f = 0; f < clip.frames; f++) times[f] = Math.min(clip.duration, f / clip.fps);
  const tracks: THREE.KeyframeTrack[] = [];
  bones.forEach((b, i) => { if (t.q[i]) tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, t.q[i]!)); });
  tracks.push(new THREE.VectorKeyframeTrack(`${bind.bones.get('pelvis')!.name}.position`, times, t.hips));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
