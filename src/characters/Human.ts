import * as THREE from 'three';
import type { People, PersonInstance, PersonKind, Motion } from './people';
import { FACE_CONFIG } from '../config';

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
const _ef = new THREE.Vector3(), _ed = new THREE.Vector3(), _ea = new THREE.Vector3(), _eq = new THREE.Quaternion();
const MOODS = ['anger', 'fear', 'surprise'] as const;
export type Mood = (typeof MOODS)[number];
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

/**
 * Posture: the animation library's people stoop (pelvis to neck, against the body's own rest pose:
 * idle ~11 degrees, walk ~14, jog ~20, sprint ~35), which reads as hunched, chin-forward and old.
 * The spine is turned back towards a lean that grows with speed (people do lean into a run, just
 * not that far); the arms and head get the turn back so they still hang and look where the clip
 * had them. Standing, the hips also rise a little with the leg IK keeping the feet where the clip
 * put them, which straightens the knees.
 */
const UPRIGHT_KEEP = 2 * Math.PI / 180; // rad of forward lean left in when standing
const UPRIGHT_PER_MS = 2 * Math.PI / 180; // rad more allowed per m/s of speed
const UPRIGHT_TAKE = 0.9; // share of the excess taken out
const STRAIGHTEN = 0.024; // m the hips rise when standing

/** default share of the way idle hands open (see Human.relax) */
const RELAX = 0.7;

/** blend-space points: idle, walk, jog, sprint */
const LOCO = ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];
/**
 * Directional stepping (motion capture, see docs/ASSET_CREDITS.md): walking and running to each
 * side and backwards, slowest first. The travel direction picks a blend of the two nearest sets;
 * forwards is LOCO. A set that did not load falls back to forwards (run in reverse for backwards).
 */
const DIRECTIONS: { ang: number; clips: string[] }[] = [
  { ang: 0, clips: ['Walk_Fwd_Mocap_Loop', 'Jog_Fwd_Loop'] },
  { ang: Math.PI / 2, clips: ['Strafe_L_Loop', 'Run_Strafe_L_Loop'] },
  { ang: Math.PI, clips: ['Walk_Bwd_Loop', 'Run_Bwd_Loop'] },
  { ang: -Math.PI / 2, clips: ['Strafe_R_Loop', 'Run_Strafe_R_Loop'] },
];
/** clips during which the mouth moves */
const TALKING = new Set(['Idle_Talking_Loop', 'Sitting_Talking_Loop', 'Idle_TalkingPhone_Loop']);
/** seconds between blinks (min + random), and how far the jaw drops while talking (0..1) */
const BLINK_MIN = 2, BLINK_VAR = 4, MOUTH_OPEN = 0.75;

export class Human {
  /** dev: the posture pass on/off */
  static upright = true;
  /** dev: the hip rise on/off */
  static straighten = true;
  /** dev: directional stepping clips on/off (off: forward clips twisted and reversed, as before) */
  static directionalClips = true;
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
  /** 0..1 how much the mouth moves as if speaking (talking idles add their own) */
  talk = 0;
  /** resting smile 0..1 (each person gets their own) */
  smile = Math.random() * 0.35;
  private blinkIn = 1 + Math.random() * 4;
  private blinkT = -1;
  private talkT = Math.random() * 10;
  private face: { inf: number[]; l: number; r: number; m: number; s: number; extra: number[]; mix: [number, number][][] } | null = null;
  /** how angry, scared and surprised the face should look (0..1, set by callers; the face eases there) */
  mood: Record<Mood, number> = { anger: 0, fear: 0, surprise: 0 };
  private moodNow: Record<Mood, number> = { anger: 0, fear: 0, surprise: 0 };
  /** a world point the eyes look at, or null to let them wander about straight ahead */
  gaze: THREE.Vector3 | null = null;
  private gazeV = new THREE.Vector3();
  /** point the eyes at a world point (sets `gaze`) */
  lookAt(x: number, y: number, z: number) { this.gaze = this.gazeV.set(x, y, z); }
  private eyeI: number[] | null = null;
  private wanderT = 0; private wanderY = 0; private wanderP = 0;
  /** walking backwards: the stepping clips run in reverse, so the feet keep pace going back */
  back = false;
  /**
   * direction of travel relative to the body's facing (rad, same sense as heading: + is to the
   * left, PI backwards). Picks the directional stepping clips when they are loaded.
   */
  moveDir = 0;
  /** whether the directional stepping clips loaded (else callers twist the legs instead) */
  get directional() {
    if (!Human.directionalClips) return false;
    if (this.dirMs === null) this.dirMs = DIRECTIONS.map((d) => d.clips.map((n) => this.motion(n)));
    return this.dirMs.every((set) => set.every((m) => m));
  }
  private dirMs: (Motion | null)[][] | null = null;
  /**
   * how far the legs are turned from where the upper body faces (rad, about up, same sense as heading).
   * The owner yaws the root by it so the stride follows the direction of travel; the spine turns
   * the chest back by the same amount, so the arms and aim stay on the original heading.
   */
  twist = 0;
  /** 0..1 a procedural kick of the right leg (raised, then snapped out) */
  legKick = 0;
  /**
   * 0..1 how far each hand's fingers close (the clips keep hands open): around a grip at 1, a
   * fist a little past it. Bends every finger's three joints about the knuckle line.
   */
  curlL = 0; curlR = 0;
  /**
   * 0..1 how far idle hands open from the clips' grip toward the body's flat rest hand. The
   * library's hands are half-closed in every clip, which reads as clenched fists at a glance;
   * relaxed hands are most of the way. Fades out on a hand that `curl` closes.
   */
  relax = RELAX;
  private fingers: [number[], number[]] | null = null;
  /** ground height under a point, for foot placement (null: no foot IK) */
  ground: ((x: number, z: number) => number) | null = null;
  private ikPelvis = 0;
  /** plant feet while walking/running (callers turn it off for ragdolls, driving, climbing) */
  footLock = true;
  /**
   * dancing: both feet stay where they are (wherever the hips go) while `anchor` is on; `dip`
   * lowers the hips (m) and `sway` (0..1) rolls them in a circle at `swayRate` (cycles/s), the
   * chest held steadier above them
   */
  anchor = false; dip = 0; sway = 0; swayRate = 0.5;
  private swayT = 0;
  /** this frame's hip rise for posture (m); the feet are held down by that much */
  private lift = 0;
  /**
   * each foot's contact height above the root: the lowest the locomotion clips put it. Per foot,
   * because a body's two feet need not touch down at the same height (shoes, rest pose).
   */
  private footH = [NaN, NaN];
  private lockOn = [false, false];
  private lockX = [0, 0]; private lockZ = [0, 0]; private lockY = [0, 0];
  /** anchored feet: how far each must rise to stay at its locked height */
  private upY = [0, 0];
  /** horizontal offset (world) applied to each foot: lock target minus animated spot */
  private offX = [0, 0]; private offZ = [0, 0];


  private legs: THREE.Bone[][] | null = null;
  private locoMs: (Motion | null)[] | null = null;
  private style: string | null = null;
  /** a walk clip to walk with instead of the standard one (a person's own gait), or null */
  get walkStyle() { return this.style; }
  set walkStyle(name: string | null) { if (name !== this.style) { this.style = name; this.locoMs = null; } }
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
    // the rest pose's own pelvis-to-neck lean (the spawn is in its bind pose)
    const pel = this.bone('pelvis'), nk = this.bone('neck_01');
    if (pel && nk) {
      this.inst.root.updateMatrixWorld(true);
      const inv = _q.copy(this.inst.root.getWorldQuaternion(_q2)).invert();
      pel.getWorldPosition(_pa); nk.getWorldPosition(_pb);
      _pb.sub(_pa).applyQuaternion(inv);
      this.restLean = Math.atan2(_pb.z, _pb.y);
    }
  }
  /** rad: forward lean of the rest pose, pelvis to neck */
  private restLean = 0;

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

  /**
   * Run `fn` with the bones in a clip's pose at time t (s), then put them back as they were (for
   * measuring a clip on this body without disturbing what it shows).
   */
  withPose(name: string, t: number, fn: () => void) {
    const m = this.motion(name);
    if (!m) return;
    const keep = this.bones.map((b) => b.quaternion.clone()), pel = this.bone('pelvis'), keepP = pel.position.clone();
    const f = Math.max(0, Math.min(m.frames - 1, Math.round(t * m.fps)));
    for (let i = 0; i < this.nb; i++) { const tr = m.tracks.q[i]; if (tr) this.bones[i].quaternion.fromArray(tr, f * 4); }
    pel.position.fromArray(m.tracks.hips, f * 3);
    this.root.updateMatrixWorld(true);
    fn();
    this.bones.forEach((b, i) => b.quaternion.copy(keep[i]));
    pel.position.copy(keepP);
    this.root.updateMatrixWorld(true);
  }

  /**
   * Move the root (position and heading) without moving the body: the pelvis is re-expressed
   * under the new root, and the pose as it now stands becomes the one the next cross-fade starts
   * from. Used when a fall hands over to a get-up anchored where the body lies, and back.
   */
  rebase(x: number, y: number, z: number, yaw: number, host: THREE.Object3D = this.root) {
    const pel = this.bone('pelvis');
    pel.updateWorldMatrix(true, false);
    const W = pel.matrixWorld.clone();
    host.position.set(x, y, z);
    host.rotation.set(0, yaw, 0);
    host.updateMatrixWorld(true);
    const par = pel.parent!;
    par.updateWorldMatrix(true, false);
    const L = new THREE.Matrix4().copy(par.matrixWorld).invert().multiply(W);
    L.decompose(pel.position, pel.quaternion, _v);
    pel.updateWorldMatrix(false, true);
    for (let i = 0; i < this.nb; i++) this.bones[i].quaternion.toArray(this.pose, i * 4);
    this.hips.copy(pel.position);
  }

  /** cross-fade from the current pose over t seconds (a change the blend itself cannot smooth) */
  blendFrom(t: number) { this.startFade(t); }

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

  /**
   * Measure a stepping clip on this skeleton (once per body and clip), by posing it frame by frame:
   * - strike: where in the cycle (0..1) the left foot strikes, the frame its ball of the foot is
   *   furthest along the clip's direction of travel. Stepping clips start on different feet;
   *   phase-locking them by strike keeps a blend of two from scissoring the legs.
   * - stance: how fast a planted foot moves back under the body (m/s at rate 1), the median over
   *   frames where a ball of the foot is within 1.5 cm of its lowest. That is the ground speed the
   *   clip is made for on this body; the libraries' own speed figures were off by up to 50% here,
   *   which let planted feet drift out of their locks.
   */
  private calibrate(m: Motion) {
    if (m.strike !== undefined) return;
    const balls = [this.bone('ball_l') ?? this.bone('foot_l'), this.bone('ball_r') ?? this.bone('foot_r')], pel = this.bone('pelvis');
    if (!balls[0] || !balls[1] || !pel) { m.strike = 0; m.stance = m.speed; return; }
    const keep = this.bones.map((b) => b.quaternion.clone()), keepP = pel.position.clone();
    const dx = Math.sin(m.dir), dz = Math.cos(m.dir);
    const inv = new THREE.Matrix4();
    const P: number[][] = [[], []];
    let best = -Infinity, at = 0;
    for (let f = 0; f < m.frames; f++) {
      for (let i = 0; i < this.nb; i++) { const tr = m.tracks.q[i]; if (tr) this.bones[i].quaternion.fromArray(tr, f * 4); }
      pel.position.fromArray(m.tracks.hips, f * 3);
      this.inst.root.updateMatrixWorld(true);
      inv.copy(this.inst.root.matrixWorld).invert();
      for (let k = 0; k < 2; k++) {
        balls[k].getWorldPosition(_v).applyMatrix4(inv);
        P[k].push(_v.x, _v.y, _v.z);
        if (k === 0) { const along = _v.x * dx + _v.z * dz; if (along > best) { best = along; at = f; } }
      }
    }
    this.bones.forEach((b, i) => b.quaternion.copy(keep[i]));
    pel.position.copy(keepP);
    void at;
    // strike: the start of the left foot's longest stretch on the ground (cyclic)
    {
      const t = P[0], F = m.frames - 1; // the last frame repeats the first
      let lo = Infinity; for (let i = 1; i < t.length; i += 3) lo = Math.min(lo, t[i]);
      const on = (f: number) => t[((f % F) * 3) + 1] < lo + 0.03;
      let bestLen = 0, bestAt = 0;
      for (let f = 0; f < F; f++) {
        if (!on(f) || on(f + F - 1)) continue; // a run starts here
        let n = 0; while (n < F && on(f + n)) n++;
        if (n > bestLen) { bestLen = n; bestAt = f; }
      }
      m.strike = bestLen ? bestAt / F : 0;
    }
    const sp: number[] = [];
    for (let k = 0; k < 2; k++) {
      const t = P[k];
      let lo = Infinity; for (let i = 1; i < t.length; i += 3) lo = Math.min(lo, t[i]);
      for (let f = 1; f < m.frames; f++) {
        const a = (f - 1) * 3, b = f * 3;
        if (t[a + 1] < lo + 0.015 && t[b + 1] < lo + 0.015) sp.push(Math.hypot(t[b] - t[a], t[b + 2] - t[a + 2]) * m.fps);
      }
    }
    sp.sort((a, b) => a - b);
    m.stance = sp.length >= 3 ? sp[sp.length >> 1] : m.speed;
    if (m.speed > 0 && m.stance < 0.15) m.stance = m.speed;
  }
  private strikeOf(m: Motion) { if (!Human.alignStrike) return 0; if (m.strike === undefined) this.calibrate(m); return m.strike!; }
  /** dev: phase-align stepping clips by their left foot strike */
  static alignStrike = true;
  /** the ground speed (m/s) a stepping clip's feet stay planted at, on this body */
  private natural(m: Motion) { if (m.stance === undefined) this.calibrate(m); return m.stance!; }

  private stepMs: Motion[] = [];
  private stepWs: number[] = [];

  /** weights along one direction's speed points (idle at 0): adds the stepping clips, returns the idle share */
  private speedBlend(ms: (Motion | null)[], v: number, w: number) {
    const pts = this.pts, wts = this.wts, n = ms.length;
    pts[0] = 0; for (let k = 0; k < n; k++) { const m = ms[k]; pts[k + 1] = m ? this.natural(m) || 1 : 1; }
    for (let k = 0; k <= n; k++) wts[k] = 0;
    if (v <= 0.05) wts[0] = 1;
    else if (v >= pts[n]) wts[n] = 1;
    else for (let k = 0; k < n; k++) if (v <= pts[k + 1]) { const t = (v - pts[k]) / (pts[k + 1] - pts[k]); wts[k] = 1 - t; wts[k + 1] = t; break; }
    for (let k = 1; k <= n; k++) { const m = ms[k - 1]; if (m && wts[k] > 0) { this.stepMs.push(m); this.stepWs.push(wts[k] * w); } }
    return wts[0] * w;
  }

  /**
   * The locomotion blend: idle → walk → jog → sprint by speed, in the direction of travel
   * (forwards, to either side, backwards, and blends between neighbours), crouched versions by
   * `crouch`. Every stepping clip runs on one shared phase, offset so their left feet strike
   * together, advancing so the blended stride covers the ground speed.
   */
  private locomotion(dt: number, out: Float32Array, hips: THREE.Vector3, w: number) {
    const v = this.speed;
    const ms = this.locoMs ?? (this.locoMs = LOCO.map((n, i) => (i === 0 && this.style ? this.motion(this.style) : null) ?? this.motion(n)));
    const idle = this.motion(this.idle) ?? this.motion('Idle_Loop');
    this.idleT += dt;
    this.stepMs.length = 0; this.stepWs.length = 0;
    let idleW = 0;
    // direction: forwards plus the side or backwards set the travel leans to
    const dirOk = this.directional && !this.back;
    const c = Math.cos(this.moveDir), s = Math.sin(this.moveDir);
    if (dirOk && v > 0.05 && Math.abs(this.moveDir) > 0.02) {
      const wf = Math.max(0, c), wb = Math.max(0, -c), wl = Math.max(0, s), wr = Math.max(0, -s), sum = wf + wb + wl + wr;
      if (wf > 0) idleW += this.speedBlend(this.dirMs![0], v, wf / sum);
      if (wl > 0) idleW += this.speedBlend(this.dirMs![1], v, wl / sum);
      if (wb > 0) idleW += this.speedBlend(this.dirMs![2], v, wb / sum);
      if (wr > 0) idleW += this.speedBlend(this.dirMs![3], v, wr / sum);
    } else idleW = this.speedBlend(ms, v, 1);
    // the shared phase advances so the blended stride covers the ground speed
    let dur = 0, nat = 0, sw = 0;
    const S = this.stepMs, W = this.stepWs;
    for (let k = 0; k < S.length; k++) { dur += W[k] * S[k].duration; nat += W[k] * this.natural(S[k]); sw += W[k]; }
    if (sw > 0) {
      dur /= sw; nat /= sw;
      const rate = nat > 0.01 ? Math.max(0.55, v / nat) : 1;
      this.phase = (this.phase + ((this.back ? -1 : 1) * dt * rate) / dur + 1) % 1;
    }
    const cw = this.crouch;
    const stand = (1 - cw) * w;
    if (idle && idleW > 0) this.sample(idle, this.idleT, true, out, hips, idleW * stand);
    for (let k = 0; k < S.length; k++) {
      const m = S[k], p = (this.phase + this.strikeOf(m)) % 1;
      this.sample(m, p * m.duration, true, out, hips, W[k] * stand);
    }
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
    // stand straighter: only where the foot pass runs to keep the feet down
    const moving = Math.min(1, this.speed / 3);
    this.lift = (this.ground || this.footLock) && this.loco && Human.straighten ? STRAIGHTEN * (1 - 0.7 * moving) * (1 - this.crouch) : 0;
    const sc = this.inst.root.getWorldScale(_v).y || 1;
    if (this.lift) pel.position.y += this.lift / sc;
    if (this.dip) pel.position.y -= this.dip / sc;
    this.swayT += dt * this.swayRate;
    this.expressions(dt);
    this.relaxHands();
    this.procedural();
    this.eyes(dt);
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

  /** open the clips' half-closed hands toward the rest hand (see `relax`) */
  private relaxHands() {
    if (this.relax <= 0.01) return;
    const F = this.fingers ?? (this.fingers = (['l', 'r'] as const).map((s) => {
      const ids: number[] = [];
      for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (let j = 1; j <= 3; j++) { const i = this.bi.get(`${f}_0${j}_${s}`); if (i !== undefined) ids.push(i); }
      return ids;
    }) as [number[], number[]]);
    const B = this.bones;
    for (let s = 0; s < 2; s++) {
      // runners carry their hands loosely closed: open them less with speed
      const k = this.relax * (1 - 0.6 * Math.min(1, this.speed / 4)) * (1 - Math.min(1, (s ? this.curlR : this.curlL) * 2));
      if (k <= 0.01) continue;
      for (const i of F[s]) { _q.fromArray(this.bindQ, i * 4); B[i].quaternion.slerp(_q, k); }
    }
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
    this.root.updateMatrixWorld(true);
    const rq = this.root.getWorldQuaternion(_rq);
    const right = _v3.copy(X).applyQuaternion(rq);
    this.posture(rq, right);
    if (!this.pitch && !this.twist && !this.kick && this.legKick <= 0 && !this.lookYaw && this.curlL < 0.01 && this.curlR < 0.01 && this.sway < 0.01) return;
    if (this.twist) {
      // the chest turns back to the heading the legs left: most in the upper spine
      const up = _v2.copy(Y).applyQuaternion(rq);
      for (const [n, k] of [['spine_01', 0.28], ['spine_02', 0.36], ['spine_03', 0.36]] as const) {
        const b = this.bone(n); b.updateMatrixWorld(true);
        this.turn(b, up, -this.twist * k);
      }
      right.applyAxisAngle(up, -this.twist);
    }
    // aim pitch through the spine (split so the back bends, not just the neck); + is up
    if (this.pitch) {
      for (const [n, k] of [['spine_01', 0.25], ['spine_02', 0.35], ['spine_03', 0.4]] as const) {
        const b = this.bone(n); if (!b) continue;
        b.updateMatrixWorld(true);
        this.turn(b, right, -this.pitch * k);
      }
    }
    if (this.sway >= 0.01) {
      // a hip circle: the pelvis rolls and tilts a quarter turn apart; the spine takes most of it back
      const a = this.sway, ph = this.swayT * Math.PI * 2;
      const fwd = _ax.set(0, 0, 1).applyQuaternion(rq), up = _to.set(0, 1, 0).applyQuaternion(rq);
      const roll = 0.2 * a * Math.sin(ph), tilt = 0.12 * a * Math.cos(ph), yaw = 0.12 * a * Math.sin(ph * 0.5);
      const pel = this.bone('pelvis');
      pel.updateMatrixWorld(true);
      this.turn(pel, fwd, roll); this.turn(pel, right, tilt); this.turn(pel, up, yaw);
      for (const [n, k] of [['spine_01', -0.45], ['spine_02', -0.3], ['spine_03', -0.15]] as const) {
        const b = this.bone(n); b.updateMatrixWorld(true);
        this.turn(b, fwd, roll * k); this.turn(b, right, tilt * k * 0.8); this.turn(b, up, yaw * k);
      }
      // arms loose and a little out, swinging against the hips
      for (const [n, sgn] of [['upperarm_l', 1], ['upperarm_r', -1]] as const) {
        const b = this.bone(n); b.updateMatrixWorld(true);
        this.turn(b, fwd, sgn * a * (0.1 + 0.06 * Math.sin(ph + sgn)));
      }
      const hd = this.bone('head'); hd.updateMatrixWorld(true); this.turn(hd, fwd, -roll * 0.5);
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

  /**
   * The face (morph targets baked from MakeHuman's expression units): blinks every few seconds
   * (sometimes twice), a mouth that moves in syllables while talking, and a resting smile.
   */
  private expressions(dt: number) {
    if (this.face === null) {
      const m = this.inst.mesh, d = m.morphTargetDictionary, inf = m.morphTargetInfluences;
      if (!d || !inf || d.blink_l === undefined) { this.face = { inf: [], l: -1, r: -1, m: -1, s: -1, extra: [], mix: [] }; return; }
      // the mood shapes (older builds have none: then moods change nothing)
      const mix = MOODS.map((k) => Object.entries(FACE_CONFIG.moods[k]).filter(([n]) => d[n] !== undefined).map(([n, v]) => [d[n], v] as [number, number]));
      const extra = [...new Set(mix.flat().map(([i]) => i))];
      this.face = { inf, l: d.blink_l, r: d.blink_r, m: d.mouth ?? -1, s: d.smile ?? -1, extra, mix };
    }
    const f = this.face;
    if (f.l < 0) return;
    // blink: 60 ms down, 90 ms up
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) { this.blinkT = 0; this.blinkIn = Math.random() < 0.15 ? 0.25 : BLINK_MIN + Math.random() * BLINK_VAR; }
    let b = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      b = this.blinkT < 0.06 ? this.blinkT / 0.06 : Math.max(0, 1 - (this.blinkT - 0.06) / 0.09);
      if (this.blinkT > 0.15) this.blinkT = -1;
    }
    f.inf[f.l] = f.inf[f.r] = b;
    // talking: syllables (two beating rates) with pauses between phrases
    const talking = Math.max(this.talk, TALKING.has(this.playing ?? '') || (this.loco && TALKING.has(this.idle) && this.speed < 0.3) ? 1 : 0);
    let mo = 0;
    if (talking > 0) {
      this.talkT += dt;
      const t = this.talkT, phrase = Math.sin(t * 0.9) > -0.35 ? 1 : 0;
      mo = talking * phrase * Math.max(0, 0.5 * Math.sin(t * 13) + 0.35 * Math.sin(t * 7.3 + 1) + 0.1) * MOUTH_OPEN;
    }
    if (f.m >= 0) f.inf[f.m] += (mo - f.inf[f.m]) * (1 - Math.exp(-dt * 25));
    // moods: come on fast, fade slowly; the strongest one also wipes the resting smile
    let strongest = 0;
    for (let k = 0; k < MOODS.length; k++) {
      const m = MOODS[k], want = Math.min(1, Math.max(0, this.mood[m])), cur = this.moodNow[m];
      this.moodNow[m] = cur + (want - cur) * (1 - Math.exp(-dt * (want > cur ? FACE_CONFIG.rise : FACE_CONFIG.fall)));
      strongest = Math.max(strongest, this.moodNow[m]);
    }
    for (const i of f.extra) f.inf[i] = 0;
    if (strongest > 0.003) {
      for (let k = 0; k < MOODS.length; k++) {
        const w = this.moodNow[MOODS[k]];
        if (w > 0.003) for (const [i, v] of f.mix[k]) f.inf[i] = Math.min(FACE_CONFIG.shapeMax, f.inf[i] + w * v);
      }
    }
    if (f.s >= 0) f.inf[f.s] = this.smile * (1 - strongest);
    if (this.faceOverride) {
      const d = this.inst.mesh.morphTargetDictionary!;
      for (const [k, v] of this.faceOverride) if (d[k] !== undefined) f.inf[d[k]] = v;
    }
  }
  /**
   * The eyes (the eye_l / eye_r bones the build adds): towards `gaze` when a turn of the eyes can
   * reach it, otherwise small wandering glances about straight ahead. Each eye bone points its +Y
   * axis along the line of sight.
   */
  private eyes(dt: number) {
    if (this.eyeI === null) this.eyeI = ['eye_l', 'eye_r'].map((n) => this.bi.get(n)).filter((i): i is number => i !== undefined);
    if (!this.eyeI.length) return;
    const F = FACE_CONFIG;
    this.wanderT -= dt;
    if (this.wanderT <= 0) {
      this.wanderT = F.wanderMin + Math.random() * F.wanderVar;
      this.wanderY = (Math.random() * 2 - 1) * F.wanderYaw;
      this.wanderP = (Math.random() * 2 - 1) * F.wanderPitch;
    }
    for (const i of this.eyeI) {
      const b = this.bones[i];
      b.quaternion.fromArray(this.bindQ, i * 4);
      b.updateWorldMatrix(true, false);
      const f = _ef.set(0, 1, 0).applyQuaternion(b.getWorldQuaternion(_eq));
      let k = 1;
      if (this.gaze) {
        const d = _ed.copy(this.gaze).sub(b.getWorldPosition(_ea)).normalize();
        const ang = f.angleTo(d);
        if (ang < F.gazeGiveUp && ang > 1e-3) {
          this.turn(b, _ea.crossVectors(f, d).normalize(), Math.min(ang, F.gazeMax));
          k = 0.25;   // locked on: only a flicker of wandering
        }
      }
      this.turn(b, Y, this.wanderY * k);
      this.turn(b, _ea.crossVectors(f, Y).normalize(), -this.wanderP * k);
    }
  }

  /** dev: morph influences forced each frame (the inspector's face sliders) */
  faceOverride: Map<string, number> | null = null;

  /** turn the spine back towards upright (see UPRIGHT_*) */
  private posture(rq: THREE.Quaternion, right: THREE.Vector3) {
    if (!this.loco || !Human.upright) return;
    const k = UPRIGHT_TAKE * (1 - this.crouch);
    if (k < 0.02) return;
    const pel = this.bone('pelvis'), nk = this.bone('neck_01');
    if (!pel || !nk) return;
    const fwd = _ax.set(0, 0, 1).applyQuaternion(rq);
    const keep = UPRIGHT_KEEP + UPRIGHT_PER_MS * this.speed;
    // the spine bends about joints above the pelvis, so one pass only gets part of the way: two
    for (let pass = 0; pass < 2; pass++) {
      pel.getWorldPosition(_pa); nk.getWorldPosition(_pb);
      _pb.sub(_pa);
      // measured against this body's own rest pose, which stands straight
      const lean = Math.atan2(_pb.dot(fwd), _pb.y) - this.restLean;
      if (lean <= keep + 0.005) return;
      const fix = (lean - keep) * k;
      for (const [n, w] of [['spine_01', 0.4], ['spine_02', 0.35], ['spine_03', 0.25]] as const) {
        const b = this.bone(n); if (!b) continue;
        b.updateMatrixWorld(true);
        this.turn(b, right, -fix * w);
      }
      // the arms and head hang from the chest: give them back the turn, so straightening the back
      // does not swing the arms behind the body or tip the face up
      for (const n of ['clavicle_l', 'clavicle_r', 'neck_01']) {
        const b = this.bone(n); if (!b) continue;
        b.updateMatrixWorld(true);
        this.turn(b, right, fix * (n === 'neck_01' ? 0.8 : 1));
      }
      nk.updateMatrixWorld(true);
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
        this.footH[i] = Number.isNaN(this.footH[i]) ? h : Math.min(this.footH[i] + dt * 0.002, h);
      }
    }
    const anchored = this.anchor;
    const lockable = anchored || (this.footLock && this.loco && this.speed > 0.12 && this.crouch < 0.5);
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
      const down = anchored || (lockable && !Number.isNaN(this.footH[i]) && _v2.y - rootY < this.footH[i] + LOCK_CONTACT);

      if (down) {
        if (!this.lockOn[i]) { this.lockOn[i] = true; this.lockX[i] = _v2.x + this.offX[i]; this.lockZ[i] = _v2.z + this.offZ[i]; this.lockY[i] = _v2.y + (anchored ? this.dip - this.lift : 0); }
        this.upY[i] = anchored ? this.lockY[i] - _v2.y : 0;
        const ox = this.lockX[i] - _v2.x, oz = this.lockZ[i] - _v2.z;
        const reach = anchored ? 0.8 : LOCK_REACH;
        if (ox * ox + oz * oz > reach * reach) this.lockOn[i] = false; // stretched too far: let go
        else { this.offX[i] = ox; this.offZ[i] = oz; }
      } else { this.lockOn[i] = false; this.upY[i] = 0; }
      if (!this.lockOn[i]) {
        const k = Math.exp(-dt * LOCK_RELEASE);
        this.offX[i] *= k; this.offZ[i] *= k;
      }
      if (Math.abs(this.offX[i]) + Math.abs(this.offZ[i]) > 0.004 || Math.abs(off[i]) > 0.01 || anchored || this.lift > 0.002) any = true;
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
      const lift = anchored ? this.upY[i] : off[i] - this.ikPelvis - this.lift, ox = this.offX[i], oz = this.offZ[i];
      if (Math.abs(lift) < 0.005 && Math.abs(ox) + Math.abs(oz) < 0.004) continue;
      ft.getWorldPosition(_tg);
      _tg.x += ox; _tg.y += lift; _tg.z += oz;
      this.twoBone(th, ca, ft, _tg);
    }
  }

  /** put an arm's wrist (the hand bone) at a world point, keeping the hand's world rotation */
  reachArm(side: 'l' | 'r', target: THREE.Vector3) {
    const a = this.bone(`upperarm_${side}`), b = this.bone(`lowerarm_${side}`), c = this.bone(`hand_${side}`);
    if (!a || !b || !c) return;
    a.updateMatrixWorld(true);
    this.twoBone(a, b, c, target);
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

