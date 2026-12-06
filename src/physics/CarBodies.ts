import type { StaticColliders, Contact } from './Colliders';
import type { RoadNetwork, SurfaceInfo } from '../world/roads/RoadNetwork';
import { CRASH_CONFIG } from '../config';

/**
 * Car-to-car collisions. The player's car is simulated by VehiclePhysics; every other car is
 * kinematic (traffic on its lane) or asleep (parked, left behind) until something touches it.
 * On contact it is promoted to a CarBody: a planar rigid body with mass, yaw inertia and tyres
 * that resist sliding, solved against the player, other bodies and the static world, and put
 * back to sleep once it has come to rest. Contacts use two-body impulses (both masses, both
 * inertias, the contact point, restitution and friction with its angular part), so a light car
 * glances off a heavy one, a pickup shoves a hatchback, and a nudge stays a nudge.
 */

export type BodyKind = 'loose' | 'traffic';

export class CarBody {
  vx = 0; vz = 0; w = 0;
  /** seconds spent nearly still */
  still = 0;
  asleep = false;
  constructor(
    public kind: BodyKind, public ref: unknown,
    public x: number, public y: number, public z: number, public h: number,
    public m: number, public I: number, public hx: number, public hz: number,
    /** braking deceleration the tyres manage along the car (m/s²): a parked car's handbrake, a driver's brakes */
    public brake: number,
  ) {}
}

/** a car that can be hit but is not simulated yet */
export interface Candidate {
  kind: 'parked' | 'loose' | 'traffic';
  ref: unknown;
  x: number; y: number; z: number; h: number;
  vx: number; vz: number;
  m: number; hx: number; hz: number;
}

/** the player's car as the solver sees it (VehiclePhysics fields) */
export interface PlayerBody {
  x: number; y: number; z: number; heading: number; vx: number; vz: number; yawRate: number;
  C: { mass: number; inertia: number; halfWidth: number; halfLength: number };
  impact: number; impactTag: string; impactPx: number; impactPz: number; impactNx: number; impactNz: number;
}

interface Box { x: number; z: number; h: number; hx: number; hz: number }
interface Hit { nx: number; nz: number; depth: number; px: number; pz: number }

/** SAT between two oriented boxes; the normal points from b to a */
export function boxContact(a: Box, b: Box): Hit | null {
  const ca = Math.cos(a.h), sa = Math.sin(a.h), cb = Math.cos(b.h), sb = Math.sin(b.h);
  // local x = (c, -s), local z = (s, c)
  const axes = [[ca, -sa], [sa, ca], [cb, -sb], [sb, cb]];
  const dx = a.x - b.x, dz = a.z - b.z;
  let minD = 1e9, nx = 0, nz = 0, axis = 0;
  for (let i = 0; i < 4; i++) {
    const [ux, uz] = axes[i];
    const pa = a.hx * Math.abs(axes[0][0] * ux + axes[0][1] * uz) + a.hz * Math.abs(axes[1][0] * ux + axes[1][1] * uz);
    const pb = b.hx * Math.abs(axes[2][0] * ux + axes[2][1] * uz) + b.hz * Math.abs(axes[3][0] * ux + axes[3][1] * uz);
    const dist = dx * ux + dz * uz;
    const o = pa + pb - Math.abs(dist);
    if (o <= 0) return null;
    if (o < minD) { minD = o; const sg = dist >= 0 ? 1 : -1; nx = ux * sg; nz = uz * sg; axis = i; }
  }
  // the penetrating feature: a corner of a when the axis is b's face, else a corner of b
  const corner = (o: Box, ox: number[], oz: number[], dir: number) => {
    let best = 1e9, px = o.x, pz = o.z;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = o.x + ox[0] * o.hx * sx + oz[0] * o.hz * sz, cz = o.z + ox[1] * o.hx * sx + oz[1] * o.hz * sz;
      const d = dir * (cx * nx + cz * nz);
      if (d < best) { best = d; px = cx; pz = cz; }
    }
    return [px, pz];
  };
  const [px, pz] = axis >= 2 ? corner(a, axes[0], axes[1], 1) : corner(b, axes[2], axes[3], -1);
  return { nx, nz, depth: minD, px, pz };
}

/** one side of a contact: velocity, mass properties, and how to apply an impulse */
interface Side { x: number; z: number; vx: number; vz: number; w: number; im: number; iI: number }

/**
 * Resolve a contact between A and B (normal from B to A). Returns the closing speed, or 0 if
 * they were already separating (so a resting contact never fires repeated impulses).
 */
function resolve(A: Side, B: Side, c: Hit, mu: number) {
  const rax = c.px - A.x, raz = c.pz - A.z, rbx = c.px - B.x, rbz = c.pz - B.z;
  // point velocity: v + w × r = (vx + w rz, vz - w rx)
  const vrx = A.vx + A.w * raz - (B.vx + B.w * rbz), vrz = A.vz - A.w * rax - (B.vz - B.w * rbx);
  const vn = vrx * c.nx + vrz * c.nz;
  if (vn >= -0.02) return 0; // resting or separating: no impulse, no wake-up
  const e = bounce(-vn);
  const raN = raz * c.nx - rax * c.nz, rbN = rbz * c.nx - rbx * c.nz;
  const k = A.im + B.im + raN * raN * A.iI + rbN * rbN * B.iI;
  const j = (-(1 + e) * vn) / k;
  apply(A, B, c.nx, c.nz, j, raN, rbN);
  // friction along the contact, with its turning effect, capped by Coulomb's law
  const tx = -c.nz, tz = c.nx;
  const vt = vrx * tx + vrz * tz;
  const raT = raz * tx - rax * tz, rbT = rbz * tx - rbx * tz;
  const kt = A.im + B.im + raT * raT * A.iI + rbT * rbT * B.iI;
  const jt = Math.max(-mu * j, Math.min(mu * j, -vt / kt));
  apply(A, B, tx, tz, jt, raT, rbT);
  return -vn;
}
function apply(A: Side, B: Side, nx: number, nz: number, j: number, raN: number, rbN: number) {
  A.vx += nx * j * A.im; A.vz += nz * j * A.im; A.w += raN * j * A.iI;
  B.vx -= nx * j * B.im; B.vz -= nz * j * B.im; B.w -= rbN * j * B.iI;
}

/** restitution: a little bounce in a nudge, almost none in a big crash (crumple zones) */
const bounce = (v: number) => CRASH_CONFIG.restitution * Math.max(0.25, 1 - v / CRASH_CONFIG.crumpleSpeed);

const WALL: Side = { x: 0, z: 0, vx: 0, vz: 0, w: 0, im: 0, iI: 0 };

export interface HitEvent { a: CarBody | 'player'; b: CarBody; speed: number; x: number; z: number }

export class CarWorld {
  bodies: CarBody[] = [];
  /** contacts this frame, drained by Game for damage, sound and shake */
  hits: HitEvent[] = [];
  private surf = { h: 0 } as SurfaceInfo;
  private contacts: Contact[] = [];

  constructor(private net: RoadNetwork, private col: StaticColliders) {}

  /**
   * One physics step: integrate the bodies, then solve player-body, body-body and body-world
   * contacts. Candidates touched by the player or a moving body are promoted through `wake`.
   */
  step(dt: number, player: PlayerBody | null, cands: Candidate[], wake: (c: Candidate) => CarBody | null) {
    for (const b of this.bodies) if (!b.asleep) this.integrate(b, dt);
    const P = player ? this.playerSide(player) : null;
    const pBox = player ? { x: player.x, z: player.z, h: player.heading, hx: player.C.halfWidth, hz: player.C.halfLength } : null;
    // wake candidates something is touching
    for (let i = 0; i < cands.length; i++) {
      const cd = cands[i];
      const box = { x: cd.x, z: cd.z, h: cd.h, hx: cd.hx, hz: cd.hz };
      let touched = !!(pBox && player && Math.abs(player.y - cd.y) < 1.6 && boxContact(pBox, box));
      if (!touched) for (const b of this.bodies) if (!b.asleep && Math.abs(b.y - cd.y) < 1.6 && boxContact(b, box)) { touched = true; break; }
      if (!touched) continue;
      // the list lives for the whole frame's substeps: a woken car must not be woken again
      cands.splice(i--, 1);
      const b = wake(cd);
      if (b) { b.vx = cd.vx; b.vz = cd.vz; this.bodies.push(b); }
    }
    // the player against every body
    if (P && player && pBox) {
      for (const b of this.bodies) {
        if (Math.abs(player.y - b.y) > 1.6) continue;
        const c = boxContact(pBox, b);
        if (!c) continue;
        const B = this.side(b);
        const corr = Math.max(0, c.depth - 0.005) * 0.85, tot = P.im + B.im;
        player.x += c.nx * corr * (P.im / tot); player.z += c.nz * corr * (P.im / tot);
        b.x -= c.nx * corr * (B.im / tot); b.z -= c.nz * corr * (B.im / tot);
        P.x = player.x; P.z = player.z; pBox.x = player.x; pBox.z = player.z;
        const v = resolve(P, B, c, CRASH_CONFIG.friction);
        if (v > 0) {
          this.store(b, B);
          if (v > CRASH_CONFIG.minEvent) this.hits.push({ a: 'player', b, speed: v, x: c.px, z: c.pz });
          if (v > player.impact) { player.impact = v; player.impactTag = 'car'; player.impactPx = c.px; player.impactPz = c.pz; player.impactNx = c.nx; player.impactNz = c.nz; }
          b.asleep = false; b.still = 0;
        }
      }
      player.vx = P.vx; player.vz = P.vz; player.yawRate = P.w;
    }
    // bodies against each other
    for (let i = 0; i < this.bodies.length; i++) for (let k = i + 1; k < this.bodies.length; k++) {
      const a = this.bodies[i], b = this.bodies[k];
      if ((a.asleep && b.asleep) || Math.abs(a.y - b.y) > 1.6) continue;
      const c = boxContact(a, b);
      if (!c) continue;
      const A = this.side(a), B = this.side(b), tot = A.im + B.im;
      const corr = Math.max(0, c.depth - 0.005) * 0.85;
      a.x += c.nx * corr * (A.im / tot); a.z += c.nz * corr * (A.im / tot);
      b.x -= c.nx * corr * (B.im / tot); b.z -= c.nz * corr * (B.im / tot);
      const v = resolve(A, B, c, CRASH_CONFIG.friction);
      if (v > 0) {
        this.store(a, A); this.store(b, B);
        a.asleep = b.asleep = false; a.still = b.still = 0;
        if (v > CRASH_CONFIG.minEvent) this.hits.push({ a, b, speed: v, x: c.px, z: c.pz });
      }
    }
    // bodies against the static world (walls, poles, buildings): infinitely heavy
    for (const b of this.bodies) {
      if (b.asleep) continue;
      const cs = this.col.collideBox(b.x, b.z, b.hx, b.hz, b.h, b.y + 0.2, b.y + 1.3, this.contacts, 'car');
      for (const c of cs) {
        b.x += c.nx * c.depth; b.z += c.nz * c.depth;
        const B = this.side(b);
        if (resolve(B, WALL, c, CRASH_CONFIG.friction) > 0) this.store(b, B);
      }
    }
  }

  /** wake and push a body (explosions) */
  push(b: CarBody, vx: number, vz: number, w: number) { b.vx += vx; b.vz += vz; b.w += w; b.asleep = false; b.still = 0; }

  /** forget a body (its owner removed or took over the car) */
  remove(ref: unknown) { this.bodies = this.bodies.filter((b) => b.ref !== ref); }

  find(ref: unknown) { return this.bodies.find((b) => b.ref === ref); }

  /** bodies that came to rest this step are dropped; the owner keeps their final pose */
  sleepers() {
    const out = this.bodies.filter((b) => b.asleep);
    if (out.length) this.bodies = this.bodies.filter((b) => !b.asleep);
    return out;
  }

  private integrate(b: CarBody, dt: number) {
    const K = CRASH_CONFIG;
    // tyres: sideways sliding is resisted at about one g, rolling along the car by the brakes
    const fx = Math.sin(b.h), fz = Math.cos(b.h), rx = Math.cos(b.h), rz = -Math.sin(b.h);
    let vf = b.vx * fx + b.vz * fz, vr = b.vx * rx + b.vz * rz;
    const slide = (v: number, a: number) => v - Math.sign(v) * Math.min(Math.abs(v), a * dt);
    vf = slide(vf, b.brake);
    vr = slide(vr, K.lateralGrip);
    b.vx = fx * vf + rx * vr; b.vz = fz * vf + rz * vr;
    // a spinning car scrubs its tyres too
    b.w = slide(b.w * (1 - K.spinDamp * dt), K.spinDecel);
    b.x += b.vx * dt; b.z += b.vz * dt; b.h += b.w * dt;
    b.y = this.net.surfaceAt(b.x, b.z, b.y + 0.5, this.surf).h;
    if (Math.hypot(b.vx, b.vz) < 0.15 && Math.abs(b.w) < 0.08) { b.still += dt; if (b.still > K.sleepAfter) { b.asleep = true; b.vx = b.vz = b.w = 0; } }
    else b.still = 0;
  }

  private side(b: CarBody): Side { return { x: b.x, z: b.z, vx: b.vx, vz: b.vz, w: b.w, im: 1 / b.m, iI: 1 / b.I }; }
  private store(b: CarBody, s: Side) { b.vx = s.vx; b.vz = s.vz; b.w = s.w; }
  private playerSide(p: PlayerBody): Side {
    return { x: p.x, z: p.z, vx: p.vx, vz: p.vz, w: p.yawRate, im: 1 / p.C.mass, iI: 1 / (p.C.inertia * 1.4) };
  }
}

/** yaw inertia of a car body from its mass and footprint (as configFor does for the player) */
export const carInertia = (m: number, hx: number, hz: number) => (m * ((2 * hz) ** 2 + (2 * hx) ** 2) / 12) * 0.78;
