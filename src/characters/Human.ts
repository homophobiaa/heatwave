import * as THREE from 'three';
import type { People, PersonInstance, PersonKind, Motion } from './people';

/**
 * Poses one person every frame from the shared motions:
 *
 * - a base layer: either the locomotion blend (idle, walk, jog, sprint and their crouched
 *   versions, phase-locked so the feet stay in step, played at the rate that matches the ground
 *   speed so they do not slide), or a single clip (jumping, climbing, falling, sitting, driving...).
 *   Changing the base cross-fades from the last pose.
 * - overlays for part of the body (aiming, reloading, punching...), set each frame.
 * - procedural touches: aim pitch through the spine, recoil, head look, and foot placement on
 *   uneven ground (two-bone leg IK with the pelvis lowered to the lower foot).
 */

export type BoneMask = 'upper' | 'arms' | 'rightArm' | 'leftArm' | 'head';

interface Base { motion: Motion | null; time: number; rate: number; loop: boolean }

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
// scratch for the procedural and IK passes (kept out of the per-frame path's allocations)
const _rq = new THREE.Quaternion(), _fq = new THREE.Quaternion(), _lq = new THREE.Quaternion();
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _pc = new THREE.Vector3(), _ax = new THREE.Vector3(), _to = new THREE.Vector3(), _tg = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

/**
 * Foot locking: while the animation has a foot down, that foot stays where it touched the ground
 * (two-bone IK bends the leg to it) instead of sliding with the body. It lets go when the clip
 * lifts the foot or the leg would have to stretch more than LOCK_REACH to stay there.
 */
const LOCK_CONTACT = 0.035; // m above that foot's own lowest point that still counts as down
const LOCK_REACH = 0.3; // m the planted foot may lag its animated spot before it lets go
const LOCK_RELEASE = 22; // 1/s: how fast a released foot returns to its animated spot


/** blend-space points: idle, walk, jog, sprint */
const LOCO = ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];

export class Human {
  readonly root = new THREE.Group();
  readonly inst: PersonInstance;
  readonly kind: PersonKind;
  private nb: number;
  /** this frame's pose: local quaternions per bone and the pelvis position */
  private pose: Float32Array;
  private hips = new THREE.Vector3();
  /** the pose being faded out of after a base change */
  private from: Float32Array;
  private fromHips = new THREE.Vector3();
  private fade = 0; private fadeT = 0;
  private base: Base = { motion: null, time: 0, rate: 1, loop: true };
  /** locomotion: on when the base is the blend space */
  private loco = true;
  private phase = 0;
  speed = 0;
  crouch = 0;
  /** the standing idle (people idle in different ways) */
  idle = 'Idle_Loop';
  private idleT = Math.random() * 10;
  private overlays: { motion: Motion; time: number; w: number; mask: Uint8Array }[] = [];
  private masks = new Map<BoneMask, Uint8Array>();
  private bi = new Map<string, number>();
  private bones: THREE.Bone[];
  private bindQ: Float32Array;
  /** procedural: spine pitch (rad, + up), arm kick (rad), head yaw (rad) */
  pitch = 0; kick = 0; lookYaw = 0;
  /** 0..1 a procedural kick of the right leg (raised, then snapped out) */
  legKick = 0;
  /**
   * 0..1 how far each hand's fingers close (the clips keep hands open): around a grip at 1, a
   * fist a little past it. Bends every finger's three joints about the knuckle line.
   */
  curlL = 0; curlR = 0;
  /** ground height under a point, for foot placement (null: no foot IK) */
  ground: ((x: number, z: number) => number) | null = null;
  private ikPelvis = 0;
  /** plant feet while walking/running (callers turn it off for ragdolls, driving, climbing) */
  footLock = true;
  /**
   * each foot's contact height above the root: the lowest the locomotion clips put it. Per foot,
   * because a body's two feet need not touch down at the same height (shoes, rest pose).
   */
  private footH = [-1, -1];
  private lockOn = [false, false];
  private lockX = [0, 0]; private lockZ = [0, 0];
  /** horizontal offset (world) applied to each foot: lock target minus animated spot */
  private offX = [0, 0]; private offZ = [0, 0];


  private legs: THREE.Bone[][] | null = null;
  private locoMs: (Motion | null)[] | null = null;
  private wts = [0, 0, 0, 0];
  private pts = [0, 0, 0, 0];

  constructor(private people: People, kind: PersonKind) {
    this.kind = kind;
    this.inst = people.spawn(kind);
    this.root.add(this.inst.root);
    this.bones = this.inst.bones;
    this.nb = this.bones.length;
    this.pose = new Float32Array(this.nb * 4);
    this.from = new Float32Array(this.nb * 4);
    this.bindQ = new Float32Array(this.nb * 4);
    this.bones.forEach((b, i) => { this.bi.set(b.name, i); b.quaternion.toArray(this.bindQ, i * 4); });
    this.pose.set(this.bindQ); this.from.set(this.bindQ);
    this.hips.copy(this.bones[this.bi.get('pelvis')!].position);
    const under = (top: string[]) => {
      const m = new Uint8Array(this.nb);
      const set = new Set(top.map((n) => this.bones[this.bi.get(n)!]).filter(Boolean));
      this.bones.forEach((b, i) => { for (let p: THREE.Object3D | null = b; p; p = p.parent) if (set.has(p as THREE.Bone)) { m[i] = 1; break; } });
      return m;
    };
    this.masks.set('upper', under(['spine_02']));
    this.masks.set('arms', under(['clavicle_l', 'clavicle_r']));
    this.masks.set('rightArm', under(['clavicle_r']));
    this.masks.set('leftArm', under(['clavicle_l']));
    this.masks.set('head', under(['neck_01']));
  }

  bone(name: string) { return this.bones[this.bi.get(name)!]; }
  motion(name: string) { return this.people.motion(this.kind, name); }

  /** switch the base to the locomotion blend space */
  setLoco(fade = 0.2) {
    if (this.loco) return;
    this.startFade(fade);
    this.loco = true;
  }

  /**
   * Switch the base to one clip. time: where to start; rate: playback speed (0 holds the time,
   * so the caller can scrub it with `scrub`). Re-playing the current clip does nothing unless
   * `restart`.
   */
  play(name: string, o: { fade?: number; loop?: boolean; rate?: number; time?: number; restart?: boolean } = {}) {
    const m = this.motion(name);
    if (!m) return false;
    if (!this.loco && this.base.motion === m && !o.restart) { this.base.rate = o.rate ?? this.base.rate; return true; }
    this.startFade(o.fade ?? 0.2);
    this.loco = false;
    this.base = { motion: m, time: o.time ?? 0, rate: o.rate ?? 1, loop: o.loop ?? false };
    return true;
  }
  /** the base clip's progress 0..1 (1 when looping is off and it has ended) */
  get progress() { return this.base.motion ? Math.min(1, this.base.time / this.base.motion.duration) : 1; }
  get playing() { return this.loco ? null : this.base.motion?.name ?? null; }
  /** set the base clip's position (0..1) */
  scrub(p: number) { if (this.base.motion) this.base.time = Math.max(0, Math.min(1, p)) * this.base.motion.duration; }

  /** an overlay for this frame: a clip at `time` (s) over the masked bones with weight w */
  overlay(name: string, time: number, w: number, mask: BoneMask = 'upper') {
    if (w <= 0.001) return;
    const m = this.motion(name);
    if (m) this.overlays.push({ motion: m, time, w: Math.min(1, w), mask: this.masks.get(mask)! });
  }

  private startFade(t: number) {
    this.from.set(this.pose); this.fromHips.copy(this.hips);
    this.fade = t > 0 ? 1 : 0; this.fadeT = t;
  }

  /** sample a motion into `out` (accumulating with weight w) */
  private sample(m: Motion, time: number, loop: boolean, out: Float32Array, hips: THREE.Vector3, w: number, mask?: Uint8Array) {
    let t = time;
    if (loop) { t %= m.duration; if (t < 0) t += m.duration; } else t = Math.max(0, Math.min(m.duration, t));
    const ft = t * m.fps;
    const f0 = Math.min(m.frames - 1, Math.floor(ft)), f1 = loop ? (f0 + 1) % m.frames : Math.min(m.frames - 1, f0 + 1);
    const a = ft - f0;
    const Q = m.tracks.q;
    for (let i = 0; i < this.nb; i++) {
      const tr = Q[i];
      if (!tr || (mask && !mask[i])) continue;
      const o0 = f0 * 4, o1 = f1 * 4;
      let x1 = tr[o1], y1 = tr[o1 + 1], z1 = tr[o1 + 2], w1 = tr[o1 + 3];
      if (tr[o0] * x1 + tr[o0 + 1] * y1 + tr[o0 + 2] * z1 + tr[o0 + 3] * w1 < 0) { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1; }
      let x = tr[o0] + (x1 - tr[o0]) * a, y = tr[o0 + 1] + (y1 - tr[o0 + 1]) * a, z = tr[o0 + 2] + (z1 - tr[o0 + 2]) * a, ww = tr[o0 + 3] + (w1 - tr[o0 + 3]) * a;
      const o = i * 4;
      // accumulate in the hemisphere of what is there
      if (out[o] * x + out[o + 1] * y + out[o + 2] * z + out[o + 3] * ww < 0) { x = -x; y = -y; z = -z; ww = -ww; }
      out[o] += x * w; out[o + 1] += y * w; out[o + 2] += z * w; out[o + 3] += ww * w;
    }
    const H = m.tracks.hips, h0 = f0 * 3, h1 = f1 * 3;
    hips.x += (H[h0] + (H[h1] - H[h0]) * a) * w;
    hips.y += (H[h0 + 1] + (H[h1 + 1] - H[h0 + 1]) * a) * w;
    hips.z += (H[h0 + 2] + (H[h1 + 2] - H[h0 + 2]) * a) * w;
  }

  private acc = new Float32Array(0);
  private accH = new THREE.Vector3();

  /** the locomotion blend: idle → walk → jog → sprint by speed, crouched versions by `crouch` */
  private locomotion(dt: number, out: Float32Array, hips: THREE.Vector3, w: number) {
    const v = this.speed;
    const ms = this.locoMs ?? (this.locoMs = LOCO.map((n) => this.motion(n)));
    const idle = this.motion(this.idle) ?? this.motion('Idle_Loop');
    this.idleT += dt;
    // weights along the blend space
    const pts = this.pts, wts = this.wts;
    pts[0] = 0; for (let k = 0; k < 3; k++) pts[k + 1] = ms[k]?.speed ?? 1;
    wts[0] = wts[1] = wts[2] = wts[3] = 0;
    if (v <= 0.05) wts[0] = 1;
    else if (v >= pts[3]) wts[3] = 1;
    else for (let k = 0; k < 3; k++) if (v <= pts[k + 1]) { const t = (v - pts[k]) / (pts[k + 1] - pts[k]); wts[k] = 1 - t; wts[k + 1] = t; break; }
    // the stepping clips share one phase: it advances so the blended stride covers the ground speed
    let dur = 0, nat = 0, sw = 0;
    for (let k = 1; k < 4; k++) if (wts[k] > 0 && ms[k - 1]) { dur += wts[k] * ms[k - 1]!.duration; nat += wts[k] * ms[k - 1]!.speed; sw += wts[k]; }
    if (sw > 0) {
      dur /= sw; nat /= sw;
      const rate = nat > 0.01 ? Math.max(0.55, v / nat) : 1;
      this.phase = (this.phase + (dt * rate) / dur) % 1;
    }
    const cw = this.crouch;
    const stand = (1 - cw) * w;
    if (idle && wts[0] > 0) this.sample(idle, this.idleT, true, out, hips, wts[0] * stand);
    for (let k = 1; k < 4; k++) { const m = ms[k - 1]; if (m && wts[k] > 0) this.sample(m, this.phase * m.duration, true, out, hips, wts[k] * stand); }
    if (cw > 0.001) {
      const ci = this.motion('Crouch_Idle_Loop'), cf = this.motion('Crouch_Fwd_Loop');
      const mv = cf ? Math.min(1, v / Math.max(0.3, cf.speed)) : 0;
      if (ci) this.sample(ci, this.idleT, true, out, hips, (1 - mv) * cw * w);
      if (cf && mv > 0) this.sample(cf, (this.idleT * Math.max(0.6, v / Math.max(0.3, cf.speed))) % cf.duration, true, out, hips, mv * cw * w);
    }
  }

  update(dt: number) {
    const n4 = this.nb * 4;
    if (this.acc.length !== n4) this.acc = new Float32Array(n4);
    const acc = this.acc, H = this.accH.set(0, 0, 0);
    acc.fill(0);
    if (this.loco) this.locomotion(dt, acc, H, 1);
    else if (this.base.motion) {
      const b = this.base, m = b.motion!;
      b.time += dt * b.rate;
      if (b.loop) b.time %= m.duration; else b.time = Math.min(m.duration, b.time);
      this.sample(m, b.time, b.loop, acc, H, 1);
    }
    // normalise; bones nothing drove keep their bind rotation
    const P = this.pose;
    for (let i = 0; i < n4; i += 4) {
      const l = Math.hypot(acc[i], acc[i + 1], acc[i + 2], acc[i + 3]);
      if (l < 1e-6) { P[i] = this.bindQ[i]; P[i + 1] = this.bindQ[i + 1]; P[i + 2] = this.bindQ[i + 2]; P[i + 3] = this.bindQ[i + 3]; }
      else { P[i] = acc[i] / l; P[i + 1] = acc[i + 1] / l; P[i + 2] = acc[i + 2] / l; P[i + 3] = acc[i + 3] / l; }
    }
    this.hips.copy(H);
    // cross-fade from the previous base
    if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt / Math.max(1e-3, this.fadeT));
      const k = this.fade * this.fade * (3 - 2 * this.fade);
      for (let i = 0; i < n4; i += 4) this.slerpInto(P, i, this.from, i, k);
      this.hips.lerp(this.fromHips, k);
    }
    // overlays
    const tmp = this.tmp.length === n4 ? this.tmp : (this.tmp = new Float32Array(n4));
    for (const o of this.overlays) {
      tmp.fill(0);
      this.sample(o.motion, o.time, false, tmp, _v3.set(0, 0, 0), 1, o.mask);
      for (let i = 0; i < this.nb; i++) {
        if (!o.mask[i] || !o.motion.tracks.q[i]) continue;
        const j = i * 4, l = Math.hypot(tmp[j], tmp[j + 1], tmp[j + 2], tmp[j + 3]) || 1;
        tmp[j] /= l; tmp[j + 1] /= l; tmp[j + 2] /= l; tmp[j + 3] /= l;
        this.slerpInto(P, j, tmp, j, o.w);
      }
    }
    this.overlays.length = 0;
    // write the pose
    const B = this.bones;
    for (let i = 0; i < this.nb; i++) B[i].quaternion.fromArray(P, i * 4);
    const pel = B[this.bi.get('pelvis')!];
    pel.position.copy(this.hips);
    this.procedural();
    // feet need world positions; without them the renderer updates the matrices before drawing
    if (this.ground || this.footLock) {
      this.inst.root.updateMatrixWorld(true);
      this.feet(dt);
    }
  }
  private tmp = new Float32Array(0);

  private slerpInto(P: Float32Array, i: number, S: Float32Array, j: number, k: number) {
    _q.fromArray(P, i); _q2.fromArray(S, j);
    _q.slerp(_q2, k);
    _q.toArray(P, i);
  }

  /** a world-space rotation applied to a bone (keeps its children following) */
  private turn(b: THREE.Bone, axisWorld: THREE.Vector3, ang: number) {
    if (Math.abs(ang) < 1e-5) return;
    b.parent!.getWorldQuaternion(_q2);
    _v.copy(axisWorld).applyQuaternion(_q2.invert());
    _q.setFromAxisAngle(_v, ang);
    b.quaternion.premultiply(_q);
  }

  private procedural() {
    if (!this.pitch && !this.kick && this.legKick <= 0 && !this.lookYaw && this.curlL < 0.01 && this.curlR < 0.01) return;
    this.root.updateMatrixWorld(true);
    const rq = this.root.getWorldQuaternion(_rq);
    const right = _v3.copy(X).applyQuaternion(rq);
    // aim pitch through the spine (split so the back bends, not just the neck); + is up
    if (this.pitch) {
      for (const [n, k] of [['spine_01', 0.25], ['spine_02', 0.35], ['spine_03', 0.4]] as const) {
        const b = this.bone(n); if (!b) continue;
        b.updateMatrixWorld(true);
        this.turn(b, right, -this.pitch * k);
      }
    }
    if (this.kick) {
      for (const n of ['upperarm_r', 'upperarm_l']) { const b = this.bone(n); if (b) { b.updateMatrixWorld(true); this.turn(b, right, -this.kick * (n.endsWith('r') ? 1 : 0.7)); } }
    }
    if (this.legKick > 0) {
      const k = this.legKick;
      const th = this.bone('thigh_r'), ca = this.bone('calf_r');
      // 0..0.55 chamber (thigh up, knee folded), 0.55..1 snap (knee straightens)
      th.updateMatrixWorld(true); this.turn(th, right, -1.65 * Math.min(1, k / 0.55));
      ca.updateMatrixWorld(true); this.turn(ca, right, 1.9 * (k < 0.55 ? k / 0.55 : (1 - k) / 0.45));
    }
    if (this.curlR >= 0.01) this.curl('r', this.curlR);
    if (this.curlL >= 0.01) this.curl('l', this.curlL);
    if (this.lookYaw) {
      const up = _v2.copy(Y).applyQuaternion(rq);
      const nk = this.bone('neck_01'), hd = this.bone('head');
      if (nk) { nk.updateMatrixWorld(true); this.turn(nk, up, this.lookYaw * 0.4); }
      if (hd) { hd.updateMatrixWorld(true); this.turn(hd, up, this.lookYaw * 0.6); }
    }
  }

  private static FINGERS = ['index', 'middle', 'ring', 'pinky'];
  /** per finger joint (base, middle, tip): radians at curl 1 */
  private static CURL = [0.95, 1.25, 0.8];
  /**
   * Close one hand's fingers. The knuckle line (index base minus pinky base) is the bend axis;
   * positive about it closes a right hand and negative a left one (measured on the skeleton).
   */
  private curl(side: 'l' | 'r', k: number) {
    const ib = this.bone(`index_01_${side}`), pb = this.bone(`pinky_01_${side}`);
    if (!ib || !pb) return;
    ib.getWorldPosition(_pa); pb.getWorldPosition(_pb);
    const axis = _ax.copy(_pa).sub(_pb).normalize();
    const sign = side === 'r' ? 1 : -1;
    for (const f of Human.FINGERS) {
      for (let j = 0; j < 3; j++) {
        const b = this.bone(`${f}_0${j + 1}_${side}`);
        if (!b) break;
        b.updateMatrixWorld(true);
        // the little finger closes a touch more, the index a touch less (it sits on the trigger)
        const w = f === 'index' ? 0.85 : f === 'pinky' ? 1.08 : 1;
        this.turn(b, axis, sign * Human.CURL[j] * k * w);
      }
    }
  }

  /** forget planted feet (teleports, respawns, mode changes) */
  resetFeet() {
    this.lockOn[0] = this.lockOn[1] = false;
    this.offX[0] = this.offX[1] = this.offZ[0] = this.offZ[1] = 0;
  }

  /**
   * Foot placement after the pose is written:
   * - ground: each foot's ground (relative to the root) offsets that leg; the pelvis drops to the
   *   lower one and the higher leg bends to reach its ground (only kerb-sized differences).
   * - locking: a foot the animation has down stays where it touched (see LOCK_*), so walking at
   *   speeds between the clips' own speeds, turning or blending does not make the feet skate.
   * Both are solved together with one two-bone IK per leg.
   */
  private feet(dt: number) {
    const g = this.ground;
    const legs = this.legs ?? (this.legs = [['thigh_l', 'calf_l', 'foot_l', 'ball_l'], ['thigh_r', 'calf_r', 'foot_r', 'ball_r']].map(([a, b, c, d]) => [this.bone(a), this.bone(b), this.bone(c), this.bone(d) ?? this.bone(c)]));
    if (!legs[0][2] || !legs[1][2]) return;
    const rootY = this.root.getWorldPosition(_v).y;
    if (this.loco) {
      // the feet's contact height above the root: the lowest the locomotion clips put them,
      // relaxing upward very slowly so one odd frame cannot spoil it
      for (let i = 0; i < 2; i++) {
        legs[i][3].getWorldPosition(_v2);
        const h = _v2.y - rootY;
        this.footH[i] = this.footH[i] < 0 ? h : Math.min(this.footH[i] + dt * 0.002, h);
      }
    }
    const lockable = this.footLock && this.loco && this.speed > 0.12 && this.crouch < 0.5;
    const off = [0, 0];
    let any = false;

    for (let i = 0; i < 2; i++) {
      // contact is judged at the ball of the foot (runners land on it, the ankle stays high)
      const f = legs[i][3];
      f.getWorldPosition(_v2);
      if (g) {
        // ground under the foot, relative to the ground the root stands on. Only kerbs, steps and
        // slopes: a bigger gap means the root stands on something the ground query does not see (a
        // car roof, a floor indoors), so that foot is left alone
        const d = g(_v2.x, _v2.z) - rootY;
        off[i] = Math.abs(d) > 0.32 ? 0 : d;
      }
      // planted: the animation has this foot down
      const down = lockable && this.footH[i] >= 0 && _v2.y - rootY < this.footH[i] + LOCK_CONTACT;

      if (down) {
        if (!this.lockOn[i]) { this.lockOn[i] = true; this.lockX[i] = _v2.x + this.offX[i]; this.lockZ[i] = _v2.z + this.offZ[i]; }
        const ox = this.lockX[i] - _v2.x, oz = this.lockZ[i] - _v2.z;
        if (ox * ox + oz * oz > LOCK_REACH * LOCK_REACH) this.lockOn[i] = false; // stretched too far: let go
        else { this.offX[i] = ox; this.offZ[i] = oz; }
      } else this.lockOn[i] = false;
      if (!this.lockOn[i]) {
        const k = Math.exp(-dt * LOCK_RELEASE);
        this.offX[i] *= k; this.offZ[i] *= k;
      }
      if (Math.abs(this.offX[i]) + Math.abs(this.offZ[i]) > 0.004 || Math.abs(off[i]) > 0.01) any = true;
    }
    const drop = Math.min(0, off[0], off[1]);
    // ease the pelvis so steps on kerbs do not pop
    this.ikPelvis += (drop - this.ikPelvis) * 0.35;
    if (!any && Math.abs(this.ikPelvis) < 1e-4) return;
    if (Math.abs(this.ikPelvis) >= 1e-4) {
      const pel = this.bone('pelvis');
      pel.parent!.getWorldQuaternion(_q2);
      const sc = pel.parent!.getWorldScale(_v2).y || 1;
      pel.position.add(_v.set(0, this.ikPelvis / sc, 0).applyQuaternion(_q2.invert()));
      this.inst.root.updateMatrixWorld(true);
    }
    for (let i = 0; i < 2; i++) {
      const [th, ca, ft] = legs[i];
      const lift = off[i] - this.ikPelvis, ox = this.offX[i], oz = this.offZ[i];
      if (Math.abs(lift) < 0.005 && Math.abs(ox) + Math.abs(oz) < 0.004) continue;
      ft.getWorldPosition(_tg);
      _tg.x += ox; _tg.y += lift; _tg.z += oz;
      this.twoBone(th, ca, ft, _tg);
    }
  }

  private twoBone(a: THREE.Bone, b: THREE.Bone, c: THREE.Bone, target: THREE.Vector3) {
    const footQ = c.getWorldQuaternion(_fq);
    const pa = a.getWorldPosition(_pa), pb = b.getWorldPosition(_pb), pc = c.getWorldPosition(_pc);
    const la = pa.distanceTo(pb), lb = pb.distanceTo(pc);
    const lt = Math.min(la + lb - 1e-3, Math.max(Math.abs(la - lb) + 1e-3, pa.distanceTo(target)));
    // knee: change the angle at b to make |a..c| = lt
    const cur = pa.distanceTo(pc);
    const angNow = Math.acos(THREE.MathUtils.clamp((la * la + lb * lb - cur * cur) / (2 * la * lb), -1, 1));
    const angWant = Math.acos(THREE.MathUtils.clamp((la * la + lb * lb - lt * lt) / (2 * la * lb), -1, 1));
    const ab = _v.copy(pb).sub(pa), bc = _v2.copy(pc).sub(pb);
    const axis = _ax.crossVectors(ab, bc);
    if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0).applyQuaternion(this.root.quaternion); else axis.normalize();
    this.turn(b, axis, angNow - angWant);
    b.updateMatrixWorld(true); c.updateMatrixWorld(true);
    // hip: swing the chain so the foot lands on the target
    c.getWorldPosition(pc);
    const from = pc.sub(pa).normalize(), to = _to.copy(target).sub(pa).normalize();
    _q.setFromUnitVectors(from, to);
    a.parent!.getWorldQuaternion(_q2);
    const local = _lq.copy(_q2).invert().multiply(_q).multiply(_q2);
    a.quaternion.premultiply(local);
    a.updateMatrixWorld(true);
    // keep the foot's world orientation from the animation
    c.parent!.getWorldQuaternion(_q2);
    c.quaternion.copy(_q2.invert().multiply(footQ));
    c.updateMatrixWorld(true);
  }

  dispose() { this.root.removeFromParent(); }
}

