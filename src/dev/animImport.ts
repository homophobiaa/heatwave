import * as THREE from 'three';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';
import { canonicalize, encodeLibrary, decodeLibrary, ANATOMY, type CanonClip, type CanonLibrary } from '../characters/retarget';
import { MOCAP, RETIRED, type MocapCut, type MocapSource } from './mocapList';

/**
 * Dev-only: imports motion-capture BVH files (CMU, 100STYLE; see docs/ASSET_CREDITS.md) into the
 * game's canonical animation library (`public/chars/anims.bin`).
 *
 * A BVH skeleton is renamed to mannequin bones, reduced to canonical form against a reference
 * frame (its T-pose), and each clip is corrected onto the library's own reference directions, so
 * new clips drive every body exactly like the Quaternius ones. Cuts are trimmed, turned to face
 * +Z, put at the origin, and loops get their ends blended so they cycle without a pop.
 *
 *   await anims.curves('cmu/140_01.bvh', 'cmu')  per-frame pelvis height, facing and feet (for choosing cuts)
 *   await anims.build()                          rebuild anims.bin: the current library plus every cut in mocapList.ts
 */

const SRC = '/scripts/.cache/mocap/';

/** BVH bone names to mannequin names, per source skeleton */
export const SKELETONS: Record<string, Record<string, string>> = {
  // CMU (Bruce Hahne's BVH conversion): T-pose added at frame 0
  cmu: {
    Hips: 'pelvis', LowerBack: 'spine_01', Spine: 'spine_02', Spine1: 'spine_03', Neck1: 'neck_01', Head: 'head',
    LeftShoulder: 'clavicle_l', LeftArm: 'upperarm_l', LeftForeArm: 'lowerarm_l', LeftHand: 'hand_l', LeftFingerBase: 'middle_01_l',
    RightShoulder: 'clavicle_r', RightArm: 'upperarm_r', RightForeArm: 'lowerarm_r', RightHand: 'hand_r', RightFingerBase: 'middle_01_r',
    LeftUpLeg: 'thigh_l', LeftLeg: 'calf_l', LeftFoot: 'foot_l', LeftToeBase: 'ball_l',
    RightUpLeg: 'thigh_r', RightLeg: 'calf_r', RightFoot: 'foot_r', RightToeBase: 'ball_r',
  },
  // 100STYLE (XSens, 28 bones)
  style: {
    Hips: 'pelvis', Chest: 'spine_01', Chest3: 'spine_02', Chest4: 'spine_03', Neck: 'neck_01', Head: 'head',
    LeftCollar: 'clavicle_l', LeftShoulder: 'upperarm_l', LeftElbow: 'lowerarm_l', LeftWrist: 'hand_l',
    RightCollar: 'clavicle_r', RightShoulder: 'upperarm_r', RightElbow: 'lowerarm_r', RightWrist: 'hand_r',
    LeftHip: 'thigh_l', LeftKnee: 'calf_l', LeftAnkle: 'foot_l', LeftToe: 'ball_l',
    RightHip: 'thigh_r', RightKnee: 'calf_r', RightAnkle: 'foot_r', RightToe: 'ball_r',
  },
};
/** bones mapped only so their parents have a direction (dropped from the clips) */
const AIM_ONLY = new Set(['middle_01_l', 'middle_01_r']);

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

async function loadBvh(file: string) {
  const text = await (await fetch(SRC + file)).text();
  const r = new BVHLoader().parse(text);
  const root = new THREE.Group();
  root.add(r.skeleton.bones[0]);
  const fps = Math.round(1 / (r.clip.tracks[0].times[1] - r.clip.tracks[0].times[0]));
  // the rest pose (every joint unturned at its offset), for sources whose rest pose is their T-pose
  const rest = new THREE.AnimationClip('__rest', 0, r.clip.tracks.map((t) => {
    const b = r.skeleton.bones.find((x) => t.name.startsWith(x.name + '.'))!;
    return t.name.endsWith('.quaternion') ? new THREE.QuaternionKeyframeTrack(t.name, [0], [0, 0, 0, 1]) : new THREE.VectorKeyframeTrack(t.name, [0], [b.position.x, b.position.y, b.position.z]);
  }));
  return { root, clip: r.clip, rest, fps, frames: r.clip.tracks[0].times.length };
}

/**
 * The reference (T-pose) clip, stood on the floor: the files' T-pose frames keep the root wherever
 * the take starts (CMU's lie on the ground) and their rest poses put the hips at 0, so the root is
 * moved up until the lowest toe is at the floor (y = 0 in both sources).
 */
const refClip = (b: Awaited<ReturnType<typeof loadBvh>>, f: number) => {
  const c = f < 0 ? b.rest.clone() : THREE.AnimationUtils.subclip(b.clip, '__ref', f, f + 1, b.fps);
  c.name = '__ref';
  const rootName = b.root.children[0].name;
  const tr = c.tracks.find((t) => t.name === rootName + '.position')!;
  tr.values[0] = 0; tr.values[1] = 0; tr.values[2] = 0;
  const mixer = new THREE.AnimationMixer(b.root);
  mixer.clipAction(c).play(); mixer.setTime(0);
  b.root.updateMatrixWorld(true);
  let min = Infinity;
  b.root.traverse((o) => { if ((o as THREE.Bone).isBone && /Toe/.test(o.name)) min = Math.min(min, o.getWorldPosition(_v).y); });
  mixer.stopAllAction(); mixer.uncacheRoot(b.root);
  tr.values[1] = -min;
  return c;
};

/** rotation about +Y that turns `yaw` to 0 */
const yawQ = (yaw: number) => _q2.setFromAxisAngle(_v2.set(0, 1, 0), -yaw).clone();

/** facing of a canonical frame: the pelvis's turned forward (+Z), on the ground plane */
function facing(c: CanonClip, f: number) {
  const i = c.bones.indexOf('pelvis'), o = (f * c.bones.length + i) * 4;
  _q.set(c.rot[o], c.rot[o + 1], c.rot[o + 2], c.rot[o + 3]);
  _v.set(0, 0, 1).applyQuaternion(_q);
  return Math.atan2(_v.x, _v.z);
}

/** pre-rotate a whole clip about up (rotations and travel) */
function turnClip(c: CanonClip, q: THREE.Quaternion) {
  for (let f = 0; f < c.frames; f++) {
    for (let b = 0; b < c.bones.length; b++) {
      const o = (f * c.bones.length + b) * 4;
      _q.set(c.rot[o], c.rot[o + 1], c.rot[o + 2], c.rot[o + 3]).premultiply(q);
      c.rot[o] = _q.x; c.rot[o + 1] = _q.y; c.rot[o + 2] = _q.z; c.rot[o + 3] = _q.w;
    }
    _v.set(c.hips[f * 3], c.hips[f * 3 + 1], c.hips[f * 3 + 2]).applyQuaternion(q);
    c.hips[f * 3] = _v.x; c.hips[f * 3 + 1] = _v.y; c.hips[f * 3 + 2] = _v.z;
  }
}

/** a clip with its bones' reference directions corrected onto the library's (see the header) */
function align(c: CanonClip, srcDirs: CanonLibrary['dirs'], libDirs: CanonLibrary['dirs']) {
  const keep = c.bones.map((n) => !AIM_ONLY.has(n));
  const bones = c.bones.filter((_, i) => keep[i]);
  const rot = new Float32Array(c.frames * bones.length * 4);
  const fix = c.bones.map((n) => {
    const s = srcDirs[n], l = libDirs[n];
    if (!s || !l || ANATOMY.has(n)) return null;
    return new THREE.Quaternion().setFromUnitVectors(_v.set(l[0], l[1], l[2]), _v2.set(s[0], s[1], s[2]));
  });
  for (let f = 0; f < c.frames; f++) {
    let j = 0;
    for (let b = 0; b < c.bones.length; b++) {
      if (!keep[b]) continue;
      const o = (f * c.bones.length + b) * 4;
      _q.set(c.rot[o], c.rot[o + 1], c.rot[o + 2], c.rot[o + 3]);
      if (fix[b]) _q.multiply(fix[b]!);
      rot.set([_q.x, _q.y, _q.z, _q.w], (f * bones.length + j++) * 4);
    }
  }
  return { ...c, bones, rot };
}

/** blend a loop's last `n` frames into its first ones so it cycles smoothly; travel is made linear */
function closeLoop(c: CanonClip, n: number) {
  const nb = c.bones.length, F = c.frames;
  for (let k = 0; k < n; k++) {
    const f = F - n + k, w = (k + 1) / (n + 1); // towards the start pose
    const g = k; // matching frame at the start, one cycle later
    for (let b = 0; b < nb; b++) {
      const o = (f * nb + b) * 4, o2 = (g * nb + b) * 4;
      _q.set(c.rot[o], c.rot[o + 1], c.rot[o + 2], c.rot[o + 3]);
      _q2.set(c.rot[o2], c.rot[o2 + 1], c.rot[o2 + 2], c.rot[o2 + 3]);
      _q.slerp(_q2, w * w * (3 - 2 * w));
      c.rot.set([_q.x, _q.y, _q.z, _q.w], o);
    }
  }
  // the last frame is the first one again (the player wraps from it to frame 1)
  for (let b = 0; b < nb * 4; b++) c.rot[(F - 1) * nb * 4 + b] = c.rot[b];
  const y0 = c.hips[1], y1 = c.hips[(F - 1) * 3 + 1];
  for (let f = 0; f < F; f++) c.hips[f * 3 + 1] -= (y1 - y0) * (f / (F - 1));
}

/** frames [a, b) of a canonical clip */
function slice(c: CanonClip, a: number, b: number): CanonClip {
  const nb = c.bones.length;
  return { ...c, frames: b - a, duration: (b - a - 1) / c.fps, rot: c.rot.slice(a * nb * 4, b * nb * 4), hips: c.hips.slice(a * 3, b * 3) };
}

const LOOP_BONES = ['thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'upperarm_l', 'upperarm_r', 'spine_02'];
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * The best single cycle in a long take: frames s..s+L (L within the cut's period range) whose end
 * pose matches its start (rotations with the body's facing taken out), walking straight (little
 * facing change) in the cut's travel direction relative to the facing.
 */
function findLoop(c: CanonClip, period: [number, number], travel: number) {
  const nb = c.bones.length, F = c.frames;
  const ids = LOOP_BONES.map((n) => c.bones.indexOf(n)).filter((i) => i >= 0);
  const face = Array.from({ length: F }, (_, f) => facing(c, f));
  const feat = new Float32Array(F * ids.length * 4);
  for (let f = 0; f < F; f++) {
    const inv = yawQ(face[f]);
    ids.forEach((b, k) => {
      const o = (f * nb + b) * 4;
      _q.set(c.rot[o], c.rot[o + 1], c.rot[o + 2], c.rot[o + 3]).premultiply(inv);
      feat.set([_q.x, _q.y, _q.z, _q.w], (f * ids.length + k) * 4);
    });
  }
  let best = { s: 0, L: period[0], cost: Infinity };
  for (let s = 0; s + period[1] < F; s += 1) for (let L = period[0]; L <= period[1]; L++) {
    let d = 0;
    for (let k = 0; k < ids.length; k++) {
      const o = (s * ids.length + k) * 4, o2 = ((s + L) * ids.length + k) * 4;
      d += 1 - Math.abs(feat[o] * feat[o2] + feat[o + 1] * feat[o2 + 1] + feat[o + 2] * feat[o2 + 2] + feat[o + 3] * feat[o2 + 3]);
    }
    // straight: facing barely changes over the cycle or within it
    const turn = Math.abs(wrapA(face[s + L] - face[s])) + Math.abs(wrapA(face[s + (L >> 1)] - face[s]));
    const dx = c.hips[(s + L) * 3] - c.hips[s * 3], dz = c.hips[(s + L) * 3 + 2] - c.hips[s * 3 + 2];
    const dirErr = Math.abs(wrapA(Math.atan2(dx, dz) - face[s] - travel));
    const moved = Math.hypot(dx, dz);
    const cost = d * 20 + turn * 2 + dirErr * 1.5 + (moved < 0.3 ? 5 : 0);
    if (cost < best.cost) best = { s, L, cost };
  }
  return best;
}

/** take a loop's facing drift out: frame f turns back by its share of the cycle's total turn */
function straighten(c: CanonClip) {
  const drift = wrapA(facing(c, c.frames - 1) - facing(c, 0));
  const nb = c.bones.length;
  const x0 = c.hips[0], z0 = c.hips[2];
  for (let f = 0; f < c.frames; f++) {
    const q = yawQ((drift * f) / (c.frames - 1));
    for (let b = 0; b < nb; b++) {
      const o = (f * nb + b) * 4;
      _q.set(c.rot[o], c.rot[o + 1], c.rot[o + 2], c.rot[o + 3]).premultiply(q);
      c.rot[o] = _q.x; c.rot[o + 1] = _q.y; c.rot[o + 2] = _q.z; c.rot[o + 3] = _q.w;
    }
    _v.set(c.hips[f * 3] - x0, c.hips[f * 3 + 1], c.hips[f * 3 + 2] - z0).applyQuaternion(q);
    c.hips[f * 3] = _v.x + x0; c.hips[f * 3 + 2] = _v.z + z0;
  }
}

/** reduce one cut to a canonical clip in the library's frame */
async function cutClip(src: MocapSource, cut: MocapCut, lib: CanonLibrary, cache: Map<string, Awaited<ReturnType<typeof loadBvh>>>) {
  let b = cache.get(cut.file);
  if (!b) { b = await loadBvh(cut.file); cache.set(cut.file, b); }
  const ref = refClip(b, src.ref);
  const end = Math.min(cut.end, b.frames - 1);
  const sub = THREE.AnimationUtils.subclip(b.clip, cut.name, cut.start, end + 1, b.fps);
  if (cut.mirror) mirrorClip(sub);
  const can = canonicalize({ scene: b.root, animations: [ref, sub] }, { map: SKELETONS[src.skeleton], refClip: '__ref', fps: 30 });
  let c = align(can.clips[0], can.dirs, lib.dirs);
  let found = '';
  if (cut.period) {
    const L = findLoop(c, cut.period, cut.travel ?? 0);
    c = slice(c, L.s, L.s + L.L + 1);
    found = ` (frames ${cut.start + Math.round((L.s * b.fps) / 30)}+${Math.round((L.L * b.fps) / 30)}, cost ${L.cost.toFixed(2)})`;
  }
  if (cut.loop) straighten(c);
  // face +Z: at the frame the cut names (default: averaged over the clip for loops, the first frame otherwise)
  let yaw: number;
  if (cut.face === 'mean' || (cut.face === undefined && cut.loop)) {
    let sx = 0, sz = 0;
    for (let f = 0; f < c.frames; f++) { const a = facing(c, f); sx += Math.sin(a); sz += Math.cos(a); }
    yaw = Math.atan2(sx, sz);
  } else yaw = facing(c, cut.face === 'end' ? c.frames - 1 : typeof cut.face === 'number' ? cut.face : 0);
  turnClip(c, yawQ(yaw + (cut.turn ?? 0)));
  // travel from the start (x, z); height stays relative to the reference
  const x0 = c.hips[0], z0 = c.hips[2];
  for (let f = 0; f < c.frames; f++) { c.hips[f * 3] -= x0; c.hips[f * 3 + 2] -= z0; }
  if (cut.loop) closeLoop(c, Math.min(6, c.frames >> 3));
  c.name = cut.name;
  // a mocap cycle carries its real travel: the ground it covers per second is its speed
  const n = c.frames - 1;
  c.speed = cut.loop ? Math.hypot(c.hips[n * 3] - c.hips[0], c.hips[n * 3 + 2] - c.hips[2]) / c.duration : 0;
  if (c.speed < 0.15) c.speed = 0;
  (c as CanonClip & { note?: string }).note = found;
  return c;
}

/**
 * Mirror a BVH clip left to right (for a missing side: sidestep left from right). Every bone's
 * rotation is reflected through the X=0 plane and left/right tracks swap.
 */
function mirrorClip(clip: THREE.AnimationClip) {
  const by = new Map(clip.tracks.map((t) => [t.name, t]));
  const other = (n: string) => n.replace(/Left|Right/g, (s) => (s === 'Left' ? 'Right' : 'Left'));
  const done = new Set<string>();
  for (const t of clip.tracks) {
    if (done.has(t.name)) continue;
    const o = by.get(other(t.name)) ?? t;
    const fix = (v: Float32Array | number[], q: boolean) => {
      const a = Float32Array.from(v);
      for (let i = 0; i < a.length; i += q ? 4 : 3) { if (q) { a[i + 1] = -a[i + 1]; a[i + 2] = -a[i + 2]; } else a[i] = -a[i]; }
      return a;
    };
    const q = t.name.endsWith('.quaternion');
    const tv = fix(t.values, q), ov = fix(o.values, q);
    t.values = ov; o.values = tv;
    done.add(t.name); done.add(o.name);
  }
}

export function installAnimImport() {
  const w = window as any;
  w.anims = {
    /** per-frame (at 30 fps) pelvis height (m in hip heights), facing (deg) and lowest foot, of a whole file */
    async curves(file: string, skeleton: 'cmu' | 'style', refFrame = skeleton === 'cmu' ? 0 : -1, step = 10) {
      const b = await loadBvh(file);
      const ref = refClip(b, refFrame);
      const all = THREE.AnimationUtils.subclip(b.clip, 'all', 0, b.frames, b.fps);
      const can = canonicalize({ scene: b.root, animations: [ref, all] }, { map: SKELETONS[skeleton], refClip: '__ref', fps: 30 });
      const c = can.clips[0];
      const rows: string[] = [];
      for (let f = 0; f < c.frames; f += step) {
        const i = c.bones.indexOf('pelvis'), o = (f * c.bones.length + i) * 4;
        _q.set(c.rot[o], c.rot[o + 1], c.rot[o + 2], c.rot[o + 3]);
        const up = _v.set(0, 1, 0).applyQuaternion(_q).y, fy = _v.set(0, 0, 1).applyQuaternion(_q).y;
        rows.push(`${Math.round(f * (b.fps / 30))}: y ${(1 + c.hips[f * 3 + 1]).toFixed(2)} x ${c.hips[f * 3].toFixed(2)} z ${c.hips[f * 3 + 2].toFixed(2)} face ${(facing(c, f) * 57.3).toFixed(0)} up ${up.toFixed(2)} fwdY ${fy.toFixed(2)}`);
      }
      return `${file}: ${b.frames} frames at ${b.fps} fps\n` + rows.join('\n');
    },
    /**
     * Try cuts without writing anything: they are added to a loaded People library (replacing
     * clips of the same name) and every body forgets its converted motions, so they play at once.
     */
    async preview(people: { lib: CanonLibrary; kinds: { motions: Map<string, unknown> }[]; player: { motions: Map<string, unknown> } | null }, skeleton: 'cmu' | 'style', cuts: MocapCut[], ref = skeleton === 'cmu' ? 0 : -1) {
      const cache = new Map<string, Awaited<ReturnType<typeof loadBvh>>>();
      const notes: string[] = [];
      for (const cut of cuts) {
        const c = await cutClip({ skeleton, ref, cuts: [] }, cut, people.lib, cache);
        people.lib.clips = people.lib.clips.filter((x) => x.name !== c.name);
        people.lib.clips.push(c);
        notes.push(`${c.name} ${c.frames}f ${c.speed.toFixed(2)}${(c as { note?: string }).note ?? ''}`);
      }
      for (const k of [...people.kinds, ...(people.player ? [people.player] : [])]) k.motions.clear();
      return notes;
    },
    /** rebuild the library: current anims.bin minus re-imported names, plus every cut; posts it to the shot receiver */
    async build(post = true) {
      const lib = decodeLibrary(await (await fetch('/chars/anims.bin?' + Date.now())).arrayBuffer());
      const names = new Set(MOCAP.flatMap((s) => s.cuts.map((c) => c.name)));
      const out: CanonLibrary = { dirs: lib.dirs, clips: lib.clips.filter((c) => !names.has(c.name) && !RETIRED.has(c.name)) };
      // clips sampled before canonicalize held the end: their last frame wrapped to the first
      const repaired: string[] = [];
      for (const c of out.clips) {
        if (/Loop/.test(c.name) || c.frames < 3) continue;
        const n = c.bones.length * 4, L = (c.frames - 1) * n, P = (c.frames - 2) * n;
        let first = 0, prev = 0;
        for (let i = 0; i < n; i += 4) {
          first += 1 - Math.abs(c.rot[L + i] * c.rot[i] + c.rot[L + i + 1] * c.rot[i + 1] + c.rot[L + i + 2] * c.rot[i + 2] + c.rot[L + i + 3] * c.rot[i + 3]);
          prev += 1 - Math.abs(c.rot[L + i] * c.rot[P + i] + c.rot[L + i + 1] * c.rot[P + i + 1] + c.rot[L + i + 2] * c.rot[P + i + 2] + c.rot[L + i + 3] * c.rot[P + i + 3]);
        }
        if (first < 0.01 && prev > 1) {
          c.rot.copyWithin(L, P, P + n);
          c.hips.copyWithin((c.frames - 1) * 3, (c.frames - 2) * 3, (c.frames - 1) * 3);
          repaired.push(c.name);
        }
      }
      if (repaired.length) console.info('anims: repaired end frames of', repaired.join(', '));
      const cache = new Map<string, Awaited<ReturnType<typeof loadBvh>>>();
      for (const src of MOCAP) for (const cut of src.cuts) {
        try { out.clips.push(await cutClip(src, cut, lib, cache)); } catch (e) { console.warn('mocap cut failed', cut.name, e); }
      }
      const buf = encodeLibrary(out);
      if (post) {
        const b64 = btoa(Array.from(new Uint8Array(buf), (x) => String.fromCharCode(x)).join(''));
        await fetch('http://127.0.0.1:5199/anims', { method: 'POST', body: 'data:image/bin;base64,' + b64 });
      }
      return { clips: out.clips.length, bytes: buf.byteLength, added: out.clips.filter((c) => names.has(c.name)).map((c) => `${c.name} ${c.frames}f ${c.speed.toFixed(2)}${(c as { note?: string }).note ?? ''}`) };
    },
  };
}
