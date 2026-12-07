/**
 * Unarmed fighting: a punch combo (jab, cross, uppercut) and a kick, with a soft lock-on to the
 * nearest person in front, a short lunge into the blow, and hits on people, cars and walls.
 * The character rig reads `move`, `progress` and `guard` to animate it.
 */
import * as THREE from 'three';
import { MELEE_CONFIG, type MeleeMove } from '../config';
import type { Life } from '../world/Life';
import type { AudioSystem } from '../audio/AudioSystem';
import type { Weapons } from './Weapons';
import type { Obb } from '../player/OnFoot';

const COMBO: MeleeMove[] = ['jab', 'cross', 'upper'];

export class Melee {
  move: MeleeMove | null = null;
  /** seconds into the current move */
  private t = 0;
  private struck = false;
  private queued: MeleeMove | null = null;
  private combo = -1;
  private sinceMove = 99;
  /** 0..1 fists up (eased) */
  guard = 0;
  /** yaw the character turns to while attacking, or null */
  face: number | null = null;
  /** camera kick and shake from the last landed blow (read once per frame) */
  kick = 0; shake = 0;

  constructor(private life: Life, private audio: AudioSystem, private weapons: Weapons) {}

  /** 0..1 through the current move, or -1 */
  get progress() { return this.move ? Math.min(1, this.t / MELEE_CONFIG.moves[this.move].dur) : -1; }

  /** the person held in the lock-on (right mouse), or null */
  locked: { x: number; z: number } | null = null;
  /** 0..1 eased lock-on, for the camera zoom */
  lockAmt = 0;
  /** yaw from the walker to the locked person, or null */
  lockYaw: number | null = null;

  reset() { this.move = null; this.queued = null; this.face = null; this.guard = 0; this.sinceMove = 99; this.locked = null; this.lockYaw = null; this.lockAmt = 0; }

  /** seconds the locked person has been out of sight */
  private hidden = 0;

  /** hold the lock-on: pick the visible person nearest the aim, then follow them while held */
  private track(dt: number, hold: boolean, me: { x: number; y: number; z: number }, yaw: number) {
    const C = MELEE_CONFIG;
    // eye to chest, past walls and buildings
    const seen = (x: number, z: number) => this.weapons.sees(me.x, me.y + 1.5, me.z, x, me.y + 1.2, z);
    if (!hold) this.locked = null;
    else if (!this.locked) {
      this.locked = this.life.meleeTarget(me.x, me.z, Math.sin(yaw), Math.cos(yaw), C.holdRange, C.holdArc, false, seen);
      this.hidden = 0;
    } else {
      // follow the same person: the nearest one close to where they were
      const L = this.locked, d = Math.hypot(L.x - me.x, L.z - me.z);
      const dx = (L.x - me.x) / (d || 1), dz = (L.z - me.z) / (d || 1);
      this.locked = d > C.holdRange + 3 ? null : this.life.meleeTarget(me.x, me.z, dx, dz, d + 1.5, d > 1.5 ? 0.9 : -1, false);
      // a pole or palm passing between is fine; behind a wall for a moment lets go
      this.hidden = this.locked && !seen(this.locked.x, this.locked.z) ? this.hidden + dt : 0;
      if (this.hidden > C.holdLost) this.locked = null;
    }
    this.lockYaw = this.locked ? Math.atan2(this.locked.x - me.x, this.locked.z - me.z) : null;
    this.lockAmt += ((this.locked ? 1 : hold ? 0.35 : 0) - this.lockAmt) * Math.min(1, dt * 8);
  }

  /**
   * Run one frame; returns how far to lunge this frame (metres along `face`).
   * `yaw` is where an attack goes when nobody is in front: the camera while guarding, else the heading.
   */
  update(dt: number, inp: { punch: boolean; kick: boolean; guard: boolean; lock: boolean }, me: { x: number; y: number; z: number }, yaw: number, obstacles: Obb[]) {
    this.kick = 0; this.shake = 0;
    this.sinceMove += dt;
    const C = MELEE_CONFIG;
    this.track(dt, inp.lock, me, yaw);
    // attacks go at the locked person
    if (this.lockYaw !== null) yaw = this.lockYaw;
    const next = COMBO[((this.move || this.sinceMove < C.comboWindow) ? this.combo + 1 : 0) % COMBO.length];
    const want: MeleeMove | null = inp.kick ? 'kick' : inp.punch ? next : null;
    if (want) {
      if (!this.move) this.start(want, me, yaw);
      else if (this.t > 0.35 * C.moves[this.move].dur) this.queued = want;
    }
    let lunge = 0;
    if (this.move) {
      const M = C.moves[this.move];
      this.t += dt;
      if (!this.struck && this.t < M.b * M.dur && this.face !== null) {
        // step into the blow: close in on a locked target (stopping at arm's length), else a short step
        const tg = this.life.meleeTarget(me.x, me.z, Math.sin(this.face), Math.cos(this.face), C.lockRange, 0.2, M.kick);
        if (tg) {
          const gap = Math.hypot(tg.x - me.x, tg.z - me.z) - (M.kick ? 0.95 : 0.75);
          // re-aim at a moving target while closing in
          this.face = Math.atan2(tg.x - me.x, tg.z - me.z);
          lunge = Math.max(0, Math.min(gap, C.closeSpeed * dt));
        } else lunge = M.lunge * dt;
      }
      if (!this.struck && this.t >= M.b * M.dur) { this.struck = true; this.strike(this.move, me, obstacles); }
      if (this.t >= M.dur) {
        this.move = null;
        if (this.queued) { const q = this.queued; this.queued = null; this.start(q, me, this.face ?? yaw); }
        else this.face = null;
      }
    }
    const up = inp.guard || this.move !== null || this.sinceMove < C.guardHold;
    this.guard += ((up ? 1 : 0) - this.guard) * Math.min(1, dt * 12);
    return lunge;
  }

  private start(m: MeleeMove, me: { x: number; z: number }, yaw: number) {
    const C = MELEE_CONFIG, M = C.moves[m];
    if (m !== 'kick') this.combo = COMBO.indexOf(m);
    this.move = m; this.t = 0; this.struck = false; this.sinceMove = 0;
    // turn to the nearest person in front, if any
    const tg = this.life.meleeTarget(me.x, me.z, Math.sin(yaw), Math.cos(yaw), C.lockRange, C.lockArc, M.kick);
    this.face = tg ? Math.atan2(tg.x - me.x, tg.z - me.z) : yaw;
    this.audio.punch('whiff', m === 'kick' || m === 'upper' ? 1.2 : 0.8);
  }

  private strike(m: MeleeMove, me: { x: number; y: number; z: number }, obstacles: Obb[]) {
    const C = MELEE_CONFIG, M = C.moves[m];
    const fx = Math.sin(this.face ?? 0), fz = Math.cos(this.face ?? 0);
    const reach = M.kick ? C.kickReach : C.reach;
    if (this.life.melee(me.x, me.z, fx, fz, reach, C.arc, M.kick, M.damage, M.force, M.knock)) {
      this.audio.punch('flesh', M.knock ? 1.3 : 1);
      this.kick = M.knock ? 0.05 : 0.025; this.shake = M.knock ? 0.35 : 0.18;
      return;
    }
    // cars and walls: a short ray at chest (punch) or knee (kick) height
    const o = new THREE.Vector3(me.x, me.y + (M.kick ? 0.55 : 1.35), me.z);
    const hit = this.weapons.meleeTrace(o, new THREE.Vector3(fx, 0, fz), reach + 0.2, obstacles, M.damage * 0.08);
    if (hit === 'metal') { this.audio.punch('metal'); this.shake = 0.2; }
    else if (hit === 'wall') { this.audio.punch('wall'); this.shake = 0.15; }
  }
}
