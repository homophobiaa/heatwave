import * as THREE from 'three';
import { clamp, damp, wrapAngle } from '../utils/math';
import type { RoadNetwork, SurfaceInfo } from '../world/roads/RoadNetwork';
import type { StaticColliders, Contact } from '../physics/Colliders';
import { terrainHeight, WATER_LEVEL } from '../world/geo';
import { FOOT_CONFIG } from '../config';
import { CharacterVisual } from '../characters/CharacterRig';

export interface Obb { x: number; z: number; hx: number; hz: number; ang: number; y0: number; y1: number; ref?: unknown }

export { CharacterVisual } from '../characters/CharacterRig';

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
  /** vertical speed at the last touchdown (for effects/camera) */
  landedSpeed = 0;
  private contacts: Contact[] = [];
  private surf: SurfaceInfo = { h: 0, type: 'road', edge: -1 };

  constructor(private net: RoadNetwork, private col: StaticColliders) {}

  get speed() { return Math.hypot(this.vx, this.vz); }

  place(x: number, z: number, heading: number, yHint: number) {
    this.x = x; this.z = z; this.heading = heading;
    this.y = this.net.surfaceAt(x, z, yHint + 0.5, this.surf).h;
    this.vx = this.vz = this.vy = 0;
    this.airborne = false;
    this.jumping = false; this.jumpQueued = 0; this.land = 0; this.recover = 0; this.sinceGround = 0;
  }

  /** move: input relative to camera yaw */
  /** while aiming the character faces the camera and strafes at walking pace */
  update(dt: number, inp: { fwd: number; right: number; sprint: boolean; jump: boolean; aim?: boolean }, camYaw: number, obstacles: Obb[]) {
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    // camera right = (-cos, sin) in our convention (local -x)
    const rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
    let mx = fx * inp.fwd + rx * inp.right, mz = fz * inp.fwd + rz * inp.right;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const F = FOOT_CONFIG;
    this.recover = Math.max(0, this.recover - dt);
    const maxSpeed = (inp.aim ? F.aimSpeed : inp.sprint ? F.runSpeed : F.walkSpeed) * (this.recover > 0 ? 0.45 : 1);
    const tvx = mx * maxSpeed, tvz = mz * maxSpeed;
    // in the air the jump can be steered a little but keeps its take-off momentum
    const accel = this.airborne ? F.airControl : 12;
    this.vx += (tvx - this.vx) * Math.min(1, dt * accel);
    this.vz += (tvz - this.vz) * Math.min(1, dt * accel);
    if (inp.aim) this.heading += wrapAngle(camYaw - this.heading) * damp(22, dt);
    else if (ml > 0.1) {
      const target = Math.atan2(mx, mz);
      this.heading += wrapAngle(target - this.heading) * damp(12, dt);
    }
    // jump: edge-triggered, buffered just before landing and allowed just after stepping off a ledge
    if (inp.jump && !this.prevJump) this.jumpQueued = F.jumpBuffer;
    this.prevJump = inp.jump;
    this.jumpQueued = Math.max(0, this.jumpQueued - dt);
    const canJump = !this.jumping && (!this.airborne || this.sinceGround < F.coyoteTime) && this.recover < 0.15 && !inp.aim;
    if (this.jumpQueued > 0 && canJump) {
      this.jumpQueued = 0;
      this.vy = F.jumpSpeed;
      // a running jump carries a little extra forward push
      const sp = Math.hypot(this.vx, this.vz);
      if (sp > 0.5) { const k = 1 + F.runJumpBoost * clamp(sp / F.runSpeed, 0, 1); this.vx *= k; this.vz *= k; }
      this.airborne = true; this.jumping = true; this.land = 0;
    }

    // horizontal move, blocked by deep water
    const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    if (terrainHeight(nx, nz) > WATER_LEVEL - 0.6 || this.net.surfaceAt(nx, nz, this.y).h > terrainHeight(nx, nz) + 0.3) { this.x = nx; this.z = nz; }
    else { this.vx = 0; this.vz = 0; }

    // static collisions
    const cs = this.col.collideBox(this.x, this.z, 0.28, 0.28, 0, this.y + 0.35, this.y + 1.7, this.contacts);
    for (const c of cs) {
      this.x += c.nx * c.depth; this.z += c.nz * c.depth;
      const vn = this.vx * c.nx + this.vz * c.nz;
      if (vn < 0) { this.vx -= vn * c.nx; this.vz -= vn * c.nz; }
    }
    // dynamic obstacles (cars); standing on a roof is handled as ground below
    let roof = -Infinity;
    for (const o of obstacles) {
      if (this.y + 1.6 < o.y0) continue;
      if (this.y > o.y1 - 0.25) {
        const c = Math.cos(o.ang), s = Math.sin(o.ang);
        const dx = this.x - o.x, dz = this.z - o.z;
        if (Math.abs(dx * c - dz * s) < o.hx && Math.abs(dx * s + dz * c) < o.hz) roof = Math.max(roof, o.y1);
        continue;
      }
      const c = Math.cos(o.ang), s = Math.sin(o.ang);
      const dx = this.x - o.x, dz = this.z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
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
    const ground = Math.max(this.net.surfaceAt(this.x, this.z, this.y + 0.1, this.surf).h, roof);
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
    this.visual.animate(dt, Math.hypot(this.vx, this.vz), this.airborne, this.vy, this.land);
  }
}
