import * as THREE from 'three';
import type { Human } from './Human';
import { RAGDOLL_CONFIG as C } from '../config';

/**
 * Falls: a light Verlet ragdoll for the tumble, then a motion-captured get-up chosen by how the
 * body came to rest (face down, on the back), started from where it actually lies.
 *
 * The ragdoll is 17 points at the skeleton's joints (hips, chest, head, shoulders, elbows, hands,
 * thighs, knees, ankles, toes) held together by distance constraints: the torso is a rigid frame,
 * the limbs are chains, knees only bend forwards. Points collide with the ground. Each frame the
 * bones are turned to follow the points (pelvis and chest take their whole orientation from the
 * torso frame, limbs swing towards their next joint, keeping their twist), so the clip pose the
 * body was in when it was hit carries into the fall and the limbs trail and flop on their own.
 * Measured in the inspector (dev PC, in-app browser): 0.03 ms a frame to simulate one body, 0.18 ms
 * with posing the bones; a body lying still stops simulating.
 */

const JOINTS = ['pelvis', 'spine_03', 'head', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r'] as const;
type J = (typeof JOINTS)[number];
const IX = Object.fromEntries(JOINTS.map((n, i) => [n, i])) as Record<J, number>;
/** contact radius of each point (m): how far it stays above the ground */
const RADIUS: Record<J, number> = {
  pelvis: 0.11, spine_03: 0.12, head: 0.1, thigh_l: 0.09, calf_l: 0.06, foot_l: 0.05, ball_l: 0.03, thigh_r: 0.09, calf_r: 0.06, foot_r: 0.05, ball_r: 0.03,
  upperarm_l: 0.06, lowerarm_l: 0.045, hand_l: 0.04, upperarm_r: 0.06, lowerarm_r: 0.045, hand_r: 0.04,
};
/** rigid groups (every pair constrained) and chains (neighbours constrained) */
const TORSO: J[] = ['pelvis', 'spine_03', 'thigh_l', 'thigh_r', 'upperarm_l', 'upperarm_r'];
const LINKS: [J, J][] = [
  ['spine_03', 'head'], ['upperarm_l', 'head'], ['upperarm_r', 'head'],
  ['thigh_l', 'calf_l'], ['calf_l', 'foot_l'], ['foot_l', 'ball_l'], ['calf_l', 'ball_l'],
  ['thigh_r', 'calf_r'], ['calf_r', 'foot_r'], ['foot_r', 'ball_r'], ['calf_r', 'ball_r'],
  ['upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'hand_l'], ['upperarm_r', 'lowerarm_r'], ['lowerarm_r', 'hand_r'],
];
/** limbs that may not fold shut: a minimum distance across the joint (share of the straight length) */
const FOLD: [J, J, J, number][] = [
  ['thigh_l', 'calf_l', 'foot_l', 0.45], ['thigh_r', 'calf_r', 'foot_r', 0.45],
  ['upperarm_l', 'lowerarm_l', 'hand_l', 0.35], ['upperarm_r', 'lowerarm_r', 'hand_r', 0.35],
];
/** hips that may not flex past about a right angle: knee to chest at least this share of the 90-degree distance */
const HIP: [J, J, number][] = [['thigh_l', 'calf_l', 0.92], ['thigh_r', 'calf_r', 0.92]];
/** limb points lose extra speed each step (stands in for muscle tone; stops limbs whipping) */
const LIMB_DAMP = 0.985;
/** stiffness of the soft "muscle tone" springs, per constraint iteration (0..1) */
const TONE = 0.03;
const LIMBS = new Set<J>(['calf_l', 'foot_l', 'ball_l', 'calf_r', 'foot_r', 'ball_r', 'lowerarm_l', 'hand_l', 'lowerarm_r', 'hand_r']);
/** bone -> the point its far end follows */
const AIMS: [string, J, J][] = [
  ['thigh_l', 'thigh_l', 'calf_l'], ['calf_l', 'calf_l', 'foot_l'], ['foot_l', 'foot_l', 'ball_l'],
  ['thigh_r', 'thigh_r', 'calf_r'], ['calf_r', 'calf_r', 'foot_r'], ['foot_r', 'foot_r', 'ball_r'],
  ['upperarm_l', 'upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'lowerarm_l', 'hand_l'],
  ['upperarm_r', 'upperarm_r', 'lowerarm_r'], ['lowerarm_r', 'lowerarm_r', 'hand_r'],
];

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _s = new THREE.Vector3(), _u = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();

/** a body frame from a left-pointing side vector and an up vector, as a rotation */
function frame(side: THREE.Vector3, up: THREE.Vector3, out: THREE.Quaternion) {
  const u = _a.copy(up).normalize();
  const f = _b.crossVectors(side, u).normalize();
  const l = _c.crossVectors(u, f);
  _m.makeBasis(l, u, f);
  return out.setFromRotationMatrix(_m);
}

export type FallFace = 'up' | 'down';

export class Ragdoll {
  readonly p = JOINTS.map(() => new THREE.Vector3());
  private o = JOINTS.map(() => new THREE.Vector3());
  private cons: [number, number, number][] = [];
  private folds: [number, number, number][] = [];
  private damp: number[];
  /** soft springs towards a relaxed, mostly straight leg and hip */
  private tone: [number, number, number][] = [];
  /** torso frames at the start and the bones' world rotations then */
  private pelvis0 = new THREE.Quaternion(); private chest0 = new THREE.Quaternion();
  private qPel = new THREE.Quaternion(); private qSp = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  private qNeck = new THREE.Quaternion();
  private dp = new THREE.Quaternion(); private dc = new THREE.Quaternion();
  /** seconds the body has been nearly still */
  still = 0;
  t = 0;
  constructor(private h: Human, private ground: (x: number, z: number) => number) {
    h.root.updateWorldMatrix(true, true); // parents too: a host may have moved this frame
    JOINTS.forEach((n, i) => { h.bone(n).getWorldPosition(this.p[i]); this.o[i].copy(this.p[i]); });
    const dist = (a: number, b: number) => this.p[a].distanceTo(this.p[b]);
    for (let a = 0; a < TORSO.length; a++) for (let b = a + 1; b < TORSO.length; b++) this.cons.push([IX[TORSO[a]], IX[TORSO[b]], dist(IX[TORSO[a]], IX[TORSO[b]])]);
    for (const [a, b] of LINKS) this.cons.push([IX[a], IX[b], dist(IX[a], IX[b])]);
    for (const [a, b, c, k] of FOLD) this.folds.push([IX[a], IX[c], (dist(IX[a], IX[b]) + dist(IX[b], IX[c])) * k]);
    const chest = IX.spine_03;
    for (const [t, k, f] of HIP) this.folds.push([chest, IX[k], Math.hypot(dist(chest, IX[t]), dist(IX[t], IX[k])) * f]);
    for (const [t, k, f] of [['thigh_l', 'calf_l', 'foot_l'], ['thigh_r', 'calf_r', 'foot_r']] as [J, J, J][]) {
      const leg = dist(IX[t], IX[k]) + dist(IX[k], IX[f]);
      this.tone.push([IX[t], IX[f], leg * 0.85]);
      this.tone.push([chest, IX[k], (dist(chest, IX[t]) + dist(IX[t], IX[k])) * 0.85]);
    }
    this.damp = JOINTS.map((n) => C.damping * (LIMBS.has(n) ? LIMB_DAMP : 1));
    this.torso(this.pelvis0, this.chest0);
    h.bone('pelvis').getWorldQuaternion(this.qPel);
    ['spine_01', 'spine_02', 'spine_03'].forEach((n, i) => h.bone(n).getWorldQuaternion(this.qSp[i]));
    h.bone('neck_01').getWorldQuaternion(this.qNeck);
  }

  /** the pelvis and chest frames from the points */
  private torso(pel: THREE.Quaternion, chest: THREE.Quaternion) {
    const P = this.p;
    frame(_s.copy(P[IX.thigh_l]).sub(P[IX.thigh_r]), _u.copy(P[IX.spine_03]).sub(P[IX.pelvis]), pel);
    _u.copy(P[IX.upperarm_l]).add(P[IX.upperarm_r]).multiplyScalar(0.5).sub(P[IX.pelvis]);
    frame(_s.copy(P[IX.upperarm_l]).sub(P[IX.upperarm_r]), _u, chest);
  }

  /**
   * Push the body: every point gets velocity v (m/s); `at` (a world height above the feet's ground)
   * weights it towards the points near that height (a bumper takes the legs, a punch the chest).
   */
  push(vx: number, vy: number, vz: number, at = -1, dt = 1 / 60) {
    const g = this.ground(this.p[0].x, this.p[0].z);
    for (let i = 0; i < this.p.length; i++) {
      const w = at < 0 ? 1 : Math.max(0.25, 1 - Math.abs(this.p[i].y - g - at) / 1.1);
      this.o[i].x -= vx * w * dt; this.o[i].y -= vy * w * dt; this.o[i].z -= vz * w * dt;
    }
    this.still = 0;
  }

  /** set every point moving at the same velocity (the body's own motion when it is hit) */
  carry(vx: number, vz: number, dt = 1 / 60) { for (let i = 0; i < this.p.length; i++) { this.o[i].x = this.p[i].x - vx * dt; this.o[i].z = this.p[i].z - vz * dt; } }

  /** the legs give way: knees forward, hips drop (people fold when knocked, they don't topple like planks) */
  buckle(speed = C.buckle, dt = 1 / 60) {
    this.torso(_q, _q2);
    const fwd = _d.set(0, 0, 1).applyQuaternion(_q);
    for (const k of [IX.calf_l, IX.calf_r]) this.o[k].addScaledVector(fwd, -speed * dt);
    for (const k of [IX.pelvis, IX.thigh_l, IX.thigh_r]) this.o[k].y += speed * 0.6 * dt;
  }

  step(dt: number) {
    if (dt <= 0) return;
    this.t += dt;
    const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / sub;
    let move = 0;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < this.p.length; i++) {
        const p = this.p[i], o = this.o[i];
        const k = this.damp[i];
        const vx = (p.x - o.x) * k, vy = (p.y - o.y) * k, vz = (p.z - o.z) * k;
        o.copy(p);
        p.x += vx; p.y += vy - C.gravity * h * h; p.z += vz;
      }
      for (let it = 0; it < C.iterations; it++) {
        for (const [a, b, L] of this.cons) {
          const pa = this.p[a], pb = this.p[b];
          _a.subVectors(pb, pa);
          const d = _a.length() || 1e-6;
          _a.multiplyScalar(((d - L) / d) * 0.5);
          pa.add(_a); pb.sub(_a);
        }
        for (const [a, c, min] of this.folds) {
          const pa = this.p[a], pc = this.p[c];
          _a.subVectors(pc, pa);
          const d = _a.length() || 1e-6;
          if (d < min) { _a.multiplyScalar(((d - min) / d) * 0.5); pa.add(_a); pc.sub(_a); }
        }
        for (const [a, c, L] of this.tone) {
          const pa = this.p[a], pc = this.p[c];
          _a.subVectors(pc, pa);
          const d = _a.length() || 1e-6;
          if (d < L) { _a.multiplyScalar(((d - L) / d) * 0.5 * TONE); pa.add(_a); pc.sub(_a); }
        }
        this.knees();
        this.collide();
      }
    }
    for (let i = 0; i < this.p.length; i++) move = Math.max(move, this.p[i].distanceTo(this.o[i]) / h);
    this.still = move < C.stillSpeed ? this.still + dt : 0;
  }

  /** knees bend forwards only: a knee behind the hip-ankle line is pushed in front of it */
  private knees() {
    const P = this.p;
    this.torso(_q, _q2);
    const fwd = _d.set(0, 0, 1).applyQuaternion(_q);
    for (const [t, k, f] of [[IX.thigh_l, IX.calf_l, IX.foot_l], [IX.thigh_r, IX.calf_r, IX.foot_r]]) {
      const mid = _a.copy(P[t]).add(P[f]).multiplyScalar(0.5);
      const off = _b.copy(P[k]).sub(mid);
      const back = off.dot(fwd);
      if (back < 0) P[k].addScaledVector(fwd, -back * 0.8);
    }
  }

  /** points stay above the ground; ones touching it lose most of their slide */
  private collide() {
    for (let i = 0; i < this.p.length; i++) {
      const p = this.p[i], o = this.o[i];
      const g = this.ground(p.x, p.z) + RADIUS[JOINTS[i]];
      if (p.y < g) {
        p.y = g;
        o.x += (p.x - o.x) * C.friction; o.z += (p.z - o.z) * C.friction;
        o.y = p.y; // no bounce
      }
    }
  }

  /** turn the bones to follow the points (after `step`) */
  apply() {
    const h = this.h, P = this.p;
    const pel = h.bone('pelvis');
    const dp = this.dp, dc = this.dc;
    this.torso(dp, dc);
    dp.multiply(_q.copy(this.pelvis0).invert());
    dc.multiply(_q.copy(this.chest0).invert());
    // pelvis: world position and rotation
    this.setWorld(pel, _q.copy(dp).multiply(this.qPel), P[IX.pelvis]);
    // spine: from the pelvis's turn to the chest's
    ['spine_01', 'spine_02', 'spine_03'].forEach((n, i) => {
      const k = (i + 1) / 3;
      this.setWorld(h.bone(n), _q.copy(dp).slerp(dc, k).multiply(this.qSp[i]));
    });
    // neck: the chest's turn, then towards the head point
    const nk = h.bone('neck_01');
    this.setWorld(nk, _q.copy(dc).multiply(this.qNeck));
    this.aim(nk, h.bone('head'), P[IX.head]);
    for (const [bone, , to] of AIMS) this.aim(h.bone(bone), h.bone(to), P[IX[to]]);
  }

  /** set a bone's world rotation (and optionally position), children following */
  private setWorld(b: THREE.Object3D, q: THREE.Quaternion, pos?: THREE.Vector3) {
    const par = b.parent!;
    par.updateWorldMatrix(true, false);
    par.getWorldQuaternion(_q2);
    b.quaternion.copy(_q2.invert().multiply(q));
    if (pos) {
      const local = _a.copy(pos);
      par.worldToLocal(local);
      b.position.copy(local);
    }
    b.updateWorldMatrix(false, true);
  }

  /** swing a bone so the child joint points at `target` (keeps its twist) */
  private aim(b: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) {
    b.updateWorldMatrix(true, true);
    const pb = b.getWorldPosition(_a), pc = child.getWorldPosition(_b);
    const cur = _c.subVectors(pc, pb).normalize(), want = _d.subVectors(target, pb).normalize();
    if (cur.dot(want) > 0.99999) return;
    _q.setFromUnitVectors(cur, want);
    b.getWorldQuaternion(_q2);
    this.setWorld(b, _q.multiply(_q2));
  }

  /** which way up the body lies: the pelvis's forward pointing up means on the back */
  face(): FallFace {
    this.torso(_q, _q2);
    return _d.set(0, 0, 1).applyQuaternion(_q).y > 0 ? 'up' : 'down';
  }

  /** the pelvis point and the direction from it to the head (plan view, unit) */
  axis() {
    const P = this.p;
    const dx = P[IX.head].x - P[IX.pelvis].x, dz = P[IX.head].z - P[IX.pelvis].z, l = Math.hypot(dx, dz) || 1;
    return { x: P[IX.pelvis].x, y: P[IX.pelvis].y, z: P[IX.pelvis].z, hx: dx / l, hz: dz / l };
  }
}

/** a get-up clip's lying pose measured on one body: pelvis offset and head direction at its first frame */
interface LieInfo { px: number; pz: number; hx: number; hz: number }
const lieCache = new WeakMap<object, Map<string, LieInfo>>();

export const GETUP: Record<FallFace, string> = { up: 'GetUp_Back', down: 'GetUp_Front' };

/**
 * A fall from start to standing again: `knock` starts (or adds to) the tumble; `update` steps it
 * and reports the phase. The owner moves its logical position to `x, z` while down and gets the
 * standing spot and heading from `stand` when the get-up has finished.
 */
export class Fall {
  rag: Ragdoll | null = null;
  phase: 'falling' | 'lying' | 'rising' | 'done' = 'done';
  private clip = '';
  private rate = 1;
  /** where the body stands after the get-up (world) and its heading */
  stand = { x: 0, y: 0, z: 0, yaw: 0 };
  /**
   * host: the object placed at the body's spot and heading (the Human's own root, or a parent of
   * it such as the player's visual root); its world parent must be unrotated, unscaled
   */
  constructor(private h: Human, private ground: (x: number, z: number) => number, private host: THREE.Object3D = h.root) {}

  get active() { return this.phase !== 'done'; }

  /**
   * Knock the body over (or hit it again while down): velocity (m/s) given to the body, weighted
   * to the points near height `at` above the ground (-1: the whole body), plus the velocity it was
   * already moving at.
   */
  knock(vx: number, vy: number, vz: number, at = -1, carryX = 0, carryZ = 0) {
    if (!this.rag || this.phase === 'rising' || this.phase === 'done') {
      // the legs' own twist (strafing) goes into the host's heading first
      if (this.host !== this.h.root) { this.h.root.rotation.set(0, 0, 0); this.h.root.position.set(0, 0, 0); this.h.twist = 0; }
      this.h.footLock = false;
      this.h.resetFeet();
      this.rag = new Ragdoll(this.h, this.ground);
      this.rag.carry(carryX, carryZ);
      this.rag.buckle();
      this.phase = 'falling';
    }
    this.rag.push(vx, vy, vz, at);
  }

  /** step the fall; `getUp` true once the owner wants the body back on its feet */
  update(dt: number, getUp: boolean) {
    const h = this.h;
    if (this.phase === 'falling' || this.phase === 'lying') {
      const r = this.rag!;
      // a body lying still is left as it is (nothing else poses it meanwhile)
      if (this.phase === 'falling' || r.still < 1) { r.step(dt); r.apply(); }
      if (r.still > C.settle || r.t > C.maxTumble) this.phase = 'lying';
      if (this.phase === 'lying' && getUp) this.rise();
    } else if (this.phase === 'rising') {
      h.update(dt);
      if (h.playing !== this.clip || h.progress >= 1) this.finish();
    }
    return this.phase;
  }

  /** start the get-up that matches how the body lies, from where it lies */
  private rise() {
    const h = this.h, r = this.rag!;
    const face = r.face();
    this.clip = GETUP[face];
    const m = h.motion(this.clip);
    if (!m) { this.finish(); return; }
    const L = this.lie(this.clip);
    const ax = r.axis();
    // turn the clip so its head lies where this body's head lies, then put its pelvis on this pelvis
    const yaw = Math.atan2(ax.hx, ax.hz) - Math.atan2(L.hx, L.hz);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const ox = L.px * c + L.pz * s, oz = -L.px * s + L.pz * c;
    const x = ax.x - ox, z = ax.z - oz;
    h.rebase(x, this.ground(x, z), z, yaw, this.host);
    this.rate = C.getUpRate;
    h.play(this.clip, { fade: C.getUpBlend, rate: this.rate, restart: true });
    this.phase = 'rising';
    // where the clip ends: its last pelvis spot, on the ground
    const H = m.tracks.hips, n = (m.frames - 1) * 3;
    const ex = H[n] - H[0], ez = H[n + 2] - H[2];
    this.stand.x = x + ex * c + ez * s; this.stand.z = z - ex * s + ez * c;
    this.stand.y = this.ground(this.stand.x, this.stand.z);
    this.stand.yaw = yaw;
  }

  private finish() {
    const h = this.h;
    this.phase = 'done';
    this.rag = null;
    h.footLock = true;
    if (this.clip) h.rebase(this.stand.x, this.stand.y, this.stand.z, this.stand.yaw, this.host);
    h.setLoco(0.6);
    this.clip = '';
  }

  /** how a get-up clip lies at its start on this body: pelvis offset from the root, head direction */
  private lie(clip: string): LieInfo {
    const h = this.h;
    let map = lieCache.get(h.kind);
    if (!map) lieCache.set(h.kind, (map = new Map()));
    const hit = map.get(clip);
    if (hit) return hit;
    const keep = { p: h.root.position.clone(), q: h.root.quaternion.clone() };
    h.root.position.set(0, 0, 0); h.root.rotation.set(0, 0, 0);
    let out: LieInfo = { px: 0, pz: 0, hx: 0, hz: 1 };
    h.withPose(clip, 0, () => {
      // in the root's own frame (the root may sit under a moved, turned host)
      h.root.updateMatrixWorld(true);
      const pel = h.root.worldToLocal(h.bone('pelvis').getWorldPosition(new THREE.Vector3()));
      const hd = h.root.worldToLocal(h.bone('head').getWorldPosition(new THREE.Vector3()));
      const dx = hd.x - pel.x, dz = hd.z - pel.z, l = Math.hypot(dx, dz) || 1;
      out = { px: pel.x, pz: pel.z, hx: dx / l, hz: dz / l };
    });
    h.root.position.copy(keep.p); h.root.quaternion.copy(keep.q);
    h.root.updateMatrixWorld(true);
    map.set(clip, out);
    return out;
  }
}
