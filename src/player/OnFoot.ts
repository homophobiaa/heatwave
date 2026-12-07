import * as THREE from 'three';
import { clamp, damp, wrapAngle } from '../utils/math';
import type { RoadNetwork, SurfaceInfo } from '../world/roads/RoadNetwork';
import type { StaticColliders, Contact } from '../physics/Colliders';
import { terrainHeight, WATER_LEVEL } from '../world/geo';
import { FOOT_CONFIG } from '../config';
import { CharacterVisual } from '../characters/CharacterRig';
import { Fall } from '../characters/Ragdoll';

/**
 * A box the walker collides with (cars). y1 is the top; a car can give a stepped profile instead:
 * the hood/deck at `belt` and the roof at `roof` (heights above y0) between `cab0` and `cab1`
 * (car-local z, +z forward), so the walker can climb onto the hood and up onto the roof.
 */
export interface Obb { x: number; z: number; hx: number; hz: number; ang: number; y0: number; y1: number; ref?: unknown; belt?: number; roof?: number; cab0?: number; cab1?: number }

/** height of an obstacle's top at car-local z */
export function obbTop(o: Obb, lz: number) {
  if (o.belt === undefined) return o.y1;
  return o.y0 + (o.roof !== undefined && lz > o.cab0! && lz < o.cab1! ? o.roof : o.belt);
}

export { CharacterVisual } from '../characters/CharacterRig';

const _pel = new THREE.Vector3();

/** On-foot player controller */
export class OnFoot {
  x = 0; y = 0; z = 0;
  heading = 0;
  vx = 0; vz = 0; vy = 0;
  airborne = false;
  visual = new CharacterVisual();
  /** seconds since leaving the ground without jumping (coyote time) */
  private sinceGround = 0;
  /** seconds a jump press stays queued (jump buffer) */
  private jumpQueued = 0;
  private prevJump = false;
  private jumping = false;
  /** 0..1 landing squash, decays after touchdown */
  land = 0;
  /** seconds of reduced control after a hard landing */
  private recover = 0;
  /** shove from a hit, decaying (m/s) */
  private shx = 0; private shz = 0;
  /** vertical speed at the last touchdown (for effects/camera) */
  landedSpeed = 0;
  private contacts: Contact[] = [];
  /** crouched (toggled), and how far into the crouch the body is (eased, 0..1) */
  crouched = false;
  crouchW = 0;
  private prevCrouch = false;
  /** climbing onto a car: progress, duration and the path from the start to the spot on top */
  climb: { t: number; dur: number; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number } | null = null;
  /** 0..1 progress of the current climb, or -1 (for the animation) */
  get climbing() { return this.climb ? this.climb.t / this.climb.dur : -1; }
  /** the ground under the player's feet (for footstep sounds) */
  readonly surf: SurfaceInfo = { h: 0, type: 'road', edge: -1 };

  /** knocked down: the ragdoll fall and get-up (null when standing), and seconds lying so far */
  fall: Fall | null = null;
  private lying = 0;
  /** down (falling, lying or getting up): no control meanwhile */
  get down() { return !!this.fall?.active; }
  private groundFn = (x: number, z: number) => Math.max(this.net.surfaceAt(x, z, this.y + 1, this.surf).h, this.floorAt?.(x, z) ?? -Infinity, WATER_LEVEL - 1.2);

  constructor(private net: RoadNetwork, private col: StaticColliders) {}

  /**
   * Knock the player over (a blast, a fall from height): velocity (m/s) given to the body at height
   * `at` above the feet (-1 the whole body). Needs the skinned body; the stick figure only staggers.
   */
  knockDown(vx: number, vy: number, vz: number, at = -1) {
    const h = this.visual.human;
    // in the water (swimming) there is nothing to fall onto: just a shove
    const wet = this.net.surfaceAt(this.x, this.z, this.y + 1, this.surf).type === 'water' && !this.fall?.active;
    if (!h || !h.motion('GetUp_Back') || wet) { this.stagger(vx, vz, 0.3); return; }
    if (!this.fall) this.fall = new Fall(h, this.groundFn, this.visual.root);
    const wasDown = this.fall.active;
    this.fall.knock(vx, vy, vz, at, wasDown ? 0 : this.vx, wasDown ? 0 : this.vz);
    this.vx = this.vz = this.vy = 0; this.shx = this.shz = 0;
    this.lying = 0; this.climb = null; this.crouched = false;
    this.airborne = false; this.jumping = false; this.land = 0;
    this.visual.grounded();
  }

  /** step a fall: the walker's spot follows the body; back in control once it stands */
  private updateFall(dt: number) {
    const f = this.fall!;
    const ph = f.update(dt, this.lying > FOOT_CONFIG.lieTime);
    if (ph === 'lying') this.lying += dt;
    if (f.rag && ph !== 'rising') {
      const a = f.rag.axis();
      this.x = a.x; this.z = a.z;
      this.y = this.groundFn(a.x, a.z);
    } else if (ph === 'rising' && this.visual.human) {
      const p = this.visual.human.bone('pelvis').getWorldPosition(_pel);
      this.x = p.x; this.z = p.z;
    } else if (ph === 'done') {
      this.x = f.stand.x; this.z = f.stand.z; this.y = f.stand.y; this.heading = f.stand.yaw;
      this.visual.root.position.set(this.x, this.y, this.z);
      this.visual.root.rotation.y = this.heading;
      this.airborne = false; this.land = 0; this.recover = 0.3;
    }
  }

  get speed() { return Math.hypot(this.vx, this.vz); }

  place(x: number, z: number, heading: number, yHint: number) {
    this.x = x; this.z = z; this.heading = heading;
    const h = this.net.surfaceAt(x, z, (Number.isFinite(yHint) ? yHint : 0) + 0.5, this.surf).h;
    this.y = Number.isFinite(h) ? h : 0;
    // the body's own root is only moved by update(), which does not run while driving: put it here,
    // or a ragdoll started before the next update (a car blast) is built from the stale, far-off pose
    this.visual.root.position.set(x, this.y, z);
    this.visual.root.rotation.y = heading;
    this.visual.root.updateMatrixWorld(true);
    this.vx = this.vz = this.vy = 0;
    this.airborne = false;
    this.jumping = false; this.jumpQueued = 0; this.land = 0; this.recover = 0; this.sinceGround = 0;
    this.climb = null; this.crouched = false;
    if (this.fall?.active) { this.fall = null; this.visual.human?.setLoco(0); }
  }

  /** knocked back by a punch: shoved along (dx, dz) and slowed for a moment */
  stagger(dx: number, dz: number, force: number) {
    this.shx += dx * force; this.shz += dz * force;
    this.recover = Math.max(this.recover, 0.4);
  }

  /** shift the walker (a lunge into a punch); collisions push them back out on the next update */
  nudge(dx: number, dz: number) { this.x += dx; this.z += dz; this.nudged += Math.hypot(dx, dz); }
  /** distance nudged since the last update: animated as walking so the legs step instead of gliding */
  private nudged = 0;
  /** eased speed of recent nudges (m/s) */
  private nudgeSpeed = 0;

  /**
   * A car top within reach in front of the walker (or under the point it is moving into):
   * returns where to climb to, or null. reach = how far above the feet a hand can grab.
   */
  private ledge(obstacles: Obb[], dirX: number, dirZ: number, reach: number) {
    let best: { x: number; y: number; z: number } | null = null;
    for (const o of obstacles) {
      const c = Math.cos(o.ang), s = Math.sin(o.ang);
      // probe a little past the near edge, along the facing direction
      for (const d of [0.45, 0.7, 0.95]) {
        const px = this.x + dirX * d, pz = this.z + dirZ * d;
        const dx = px - o.x, dz = pz - o.z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) > o.hx || Math.abs(lz) > o.hz) continue;
        const top = obbTop(o, lz);
        const h = top - this.y;
        if (h < 0.3 || h > reach) break;
        // land a bit inside the edge so the feet are on the surface, clear of the side
        const ix = clamp(lx, -o.hx + 0.25, o.hx - 0.25), iz = clamp(lz, -o.hz + 0.25, o.hz - 0.25);
        const ty = obbTop(o, iz);
        if (!best || ty < best.y) best = { x: o.x + ix * c + iz * s, y: ty, z: o.z - ix * s + iz * c };
        break;
      }
    }
    return best;
  }

  /** room to stand up here (nothing static overhead within standing height) */
  private canStand() {
    return !this.col.collideBox(this.x, this.z, 0.25, 0.25, 0, this.y + FOOT_CONFIG.crouchHeight, this.y + 1.7, this.contacts).some((c) => c.tag !== 'car');
  }

  private startClimb(to: { x: number; y: number; z: number }) {
    const h = to.y - this.y;
    this.climb = { t: 0, dur: 0.3 + 0.5 * clamp(h / 1.4, 0, 1), x0: this.x, y0: this.y, z0: this.z, x1: to.x, y1: to.y, z1: to.z };
    this.heading = Math.atan2(to.x - this.x, to.z - this.z);
    this.vx = this.vz = this.vy = 0;
    this.jumping = false; this.jumpQueued = 0; this.airborne = false;
  }

  /** move: input relative to camera yaw */
  /** while aiming the character faces the camera and strafes at walking pace */
  /** extra walkable floors (building interiors): height at (x, z), or -Infinity */
  floorAt?: (x: number, z: number) => number;

  update(dt: number, inp: { fwd: number; right: number; sprint: boolean; jump: boolean; aim?: boolean; crouch?: boolean; face?: number | null }, camYaw: number, obstacles: Obb[]): void {
    if (this.fall?.active) { this.updateFall(dt); return; }
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    // camera right = (-cos, sin) in our convention (local -x)
    const rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
    let mx = fx * inp.fwd + rx * inp.right, mz = fz * inp.fwd + rz * inp.right;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const F = FOOT_CONFIG;
    // climbing: follow the path up and over the edge, then stand on top
    if (this.climb) {
      const C = this.climb;
      C.t = Math.min(C.dur, C.t + dt);
      const p = C.t / C.dur;
      // rise first (hands pulling up), then move in over the edge
      const up = 1 - (1 - clamp(p / 0.7, 0, 1)) ** 2, inn = clamp((p - 0.35) / 0.65, 0, 1);
      const ein = inn * inn * (3 - 2 * inn);
      this.x = C.x0 + (C.x1 - C.x0) * ein;
      this.z = C.z0 + (C.z1 - C.z0) * ein;
      this.y = C.y0 + (C.y1 - C.y0) * up;
      if (p >= 1) { this.climb = null; this.sinceGround = 0; }
      this.visual.root.position.set(this.x, this.y, this.z);
      this.visual.root.rotation.y = this.heading;
      this.visual.animate(dt, 0, false, 0, 0, p >= 1 ? -1 : p);
      this.prevJump = inp.jump;
      return;
    }
    this.recover = Math.max(0, this.recover - dt);
    // crouch: toggled; sprinting off or jumping stands back up (a jump from a crouch only stands)
    let want = this.crouched;
    if (inp.crouch && !this.prevCrouch && !this.airborne) want = !want;
    this.prevCrouch = !!inp.crouch;
    if (want && inp.sprint && Math.hypot(inp.fwd, inp.right) > 0.3) want = false;
    if (want && inp.jump && !this.prevJump) { want = false; this.prevJump = true; }
    // no headroom (under something low): stay down
    this.crouched = want || (this.crouched && !this.canStand());
    this.crouchW += ((this.crouched ? 1 : 0) - this.crouchW) * Math.min(1, dt * 9);
    this.visual.crouch = this.crouchW;
    const fight = inp.face !== undefined && inp.face !== null;
    const maxSpeed = (this.crouched ? F.crouchSpeed : inp.aim || fight ? F.aimSpeed : inp.sprint ? F.runSpeed : F.walkSpeed) * (this.recover > 0 ? 0.45 : 1);
    const tvx = mx * maxSpeed, tvz = mz * maxSpeed;
    // in the air the jump can be steered a little but keeps its take-off momentum
    const accel = this.airborne ? F.airControl : 12;
    this.vx += (tvx - this.vx) * Math.min(1, dt * accel);
    this.vz += (tvz - this.vz) * Math.min(1, dt * accel);
    if (fight) this.heading += wrapAngle(inp.face! - this.heading) * damp(30, dt);
    else if (inp.aim) this.heading += wrapAngle(camYaw - this.heading) * damp(22, dt);
    else if (ml > 0.1) {
      const target = Math.atan2(mx, mz);
      this.heading += wrapAngle(target - this.heading) * damp(12, dt);
    }
    // jump: edge-triggered, buffered just before landing and allowed just after stepping off a ledge
    if (inp.jump && !this.prevJump) this.jumpQueued = F.jumpBuffer;
    this.prevJump = inp.jump;
    this.jumpQueued = Math.max(0, this.jumpQueued - dt);
    const canJump = !this.jumping && (!this.airborne || this.sinceGround < F.coyoteTime) && this.recover < 0.15 && !inp.aim;
    // jump in front of something too high to hop onto: climb it instead (like vaulting onto a car)
    if (this.jumpQueued > 0 && canJump && !this.airborne) {
      const to = this.ledge(obstacles, Math.sin(this.heading), Math.cos(this.heading), F.climbReach);
      if (to && to.y - this.y > F.hopHeight) { this.startClimb(to); return this.update(0, inp, camYaw, obstacles); }
    }
    if (this.jumpQueued > 0 && canJump) {
      this.jumpQueued = 0;
      this.vy = F.jumpSpeed;
      // a running jump carries a little extra forward push
      const sp = Math.hypot(this.vx, this.vz);
      if (sp > 0.5) { const k = 1 + F.runJumpBoost * clamp(sp / F.runSpeed, 0, 1); this.vx *= k; this.vz *= k; }
      this.airborne = true; this.jumping = true; this.land = 0;
    }

    // horizontal move, blocked by deep water
    const nx = this.x + (this.vx + this.shx) * dt, nz = this.z + (this.vz + this.shz) * dt;
    const sd = Math.exp(-dt * 7); this.shx *= sd; this.shz *= sd;
    if (terrainHeight(nx, nz) > WATER_LEVEL - 0.6 || this.net.surfaceAt(nx, nz, this.y).h > terrainHeight(nx, nz) + 0.3) { this.x = nx; this.z = nz; }
    else { this.vx = 0; this.vz = 0; }

    // static collisions
    const cs = this.col.collideBox(this.x, this.z, 0.28, 0.28, 0, this.y + 0.35, this.y + (this.crouched ? F.crouchHeight : 1.7), this.contacts);
    for (const c of cs) {
      if (c.tag === 'car') continue; // parked cars come in as obstacles (with a top to climb onto)
      this.x += c.nx * c.depth; this.z += c.nz * c.depth;
      const vn = this.vx * c.nx + this.vz * c.nz;
      if (vn < 0) { this.vx -= vn * c.nx; this.vz -= vn * c.nz; }
    }
    // dynamic obstacles (cars): their hood, deck and roof are ground; their sides are walls
    let roof = -Infinity;
    for (const o of obstacles) {
      if (this.y + 1.6 < o.y0) continue;
      const c = Math.cos(o.ang), s = Math.sin(o.ang);
      const dx = this.x - o.x, dz = this.z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const inside = Math.abs(lx) < o.hx && Math.abs(lz) < o.hz;
      const top = obbTop(o, clamp(lz, -o.hz, o.hz));
      if (this.y > top - 0.25) {
        if (inside) roof = Math.max(roof, top);
        continue;
      }
      // standing on the hood or deck and walking into the cabin: the roof's edge is a wall along the car
      if (inside && o.belt !== undefined && this.y > o.y0 + o.belt - 0.25) {
        roof = Math.max(roof, o.y0 + o.belt);
        const edge = Math.abs(lz - o.cab0!) < Math.abs(lz - o.cab1!) ? o.cab0! : o.cab1!;
        const nlz = edge + (edge === o.cab0 ? -0.01 : 0.01);
        this.x += (nlz - lz) * s; this.z += (nlz - lz) * c;
        continue;
      }
      // in the air beside a car whose top is within reach: catch the edge and climb up
      if (this.airborne && !inp.aim && Math.abs(lx) < o.hx + 0.35 && Math.abs(lz) < o.hz + 0.35) {
        const sp = Math.hypot(this.vx, this.vz);
        const to = this.ledge([o], sp > 0.3 ? this.vx / sp : Math.sin(this.heading), sp > 0.3 ? this.vz / sp : Math.cos(this.heading), F.grabReach);
        if (to) { this.startClimb(to); return this.update(0, inp, camYaw, obstacles); }
      }
      const hx = o.hx + 0.3, hz = o.hz + 0.3;
      if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
        const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
        let ox = 0, oz = 0;
        if (px < pz) ox = Math.sign(lx) * px; else oz = Math.sign(lz) * pz;
        // back to world (local x axis = (c,-s), local z axis = (s,c))
        this.x += ox * c + oz * s;
        this.z += -ox * s + oz * c;
      }
    }

    // vertical: snappy arcade gravity, heavier on the way down so jumps do not float
    const ground = Math.max(this.net.surfaceAt(this.x, this.z, this.y + 0.1, this.surf).h, roof, this.floorAt?.(this.x, this.z) ?? -Infinity);
    const g = F.gravity * (this.vy < 0 || !this.jumping ? F.fallGravity : 1);
    this.vy = Math.max(this.vy - g * dt, -F.maxFall);
    let ny = this.y + this.vy * dt;
    if (ny <= ground) {
      // touchdown (or walking up a kerb/slope: climb steps smoothly)
      ny = ground > this.y + 0.45 ? Math.min(ground, this.y + dt * 4) : ground;
      if (this.airborne) {
        const impact = -this.vy;
        this.landedSpeed = impact;
        this.land = clamp(impact / 9, 0.25, 1);
        if (impact > F.hardLanding) this.recover = clamp((impact - F.hardLanding) * 0.06, 0.1, 0.5);
        if (impact > F.fallDown && this.visual.human) {
          // too far to land on the feet: the legs fold and the body pitches the way it was going
          // (forwards when dropping straight down)
          this.y = ground; this.visual.root.position.y = ground;
          const hs = Math.hypot(this.vx, this.vz), ux = hs > 0.5 ? this.vx / hs : Math.sin(this.heading), uz = hs > 0.5 ? this.vz / hs : Math.cos(this.heading);
          const tip = 1.2 + impact * 0.06;
          this.knockDown(ux * tip, 0, uz * tip, 1.2);
          return;
        }
      }
      this.vy = 0; this.airborne = false; this.jumping = false; this.sinceGround = 0;
    } else if (!this.airborne && ny - ground < F.stepDown) {
      // walking down a kerb or slope: stay on the ground instead of flickering airborne
      ny = ground; this.vy = 0; this.sinceGround = 0;
    } else {
      if (!this.airborne) this.sinceGround = 0;
      this.airborne = true;
      this.sinceGround += dt;
    }
    this.y = Math.max(ny, WATER_LEVEL - 1.2);
    this.land = Math.max(0, this.land - dt * 3.2);

    this.visual.root.position.set(this.x, this.y, this.z);
    this.visual.root.rotation.y = this.heading;
    // a lunge is a step: hold its speed a moment so the walk blend gets a foot down and across
    const ns = dt > 0 ? this.nudged / dt : 0;
    this.nudged = 0;
    this.nudgeSpeed = ns > this.nudgeSpeed ? ns : this.nudgeSpeed * Math.exp(-dt * 6);
    // travel relative to the facing: aiming strafes, and the legs follow the travel
    const dir = Math.atan2(Math.sin(Math.atan2(this.vx, this.vz) - this.heading), Math.cos(Math.atan2(this.vx, this.vz) - this.heading));
    this.visual.animate(dt, Math.max(Math.hypot(this.vx, this.vz), this.nudgeSpeed > 0.2 ? this.nudgeSpeed : 0), this.airborne, this.vy, this.land, -1, dir);
  }
}
