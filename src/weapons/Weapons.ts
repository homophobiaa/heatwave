import * as THREE from 'three';
import { WEAPON_CONFIG, COMBAT_CONFIG, ROCKET_CONFIG, type WeaponId } from '../config';
import { buildRocket } from './GunModel';
import { RELOAD_BEATS } from './reloadAnim';
import type { StaticColliders } from '../physics/Colliders';
import type { RoadNetwork, SurfaceInfo } from '../world/roads/RoadNetwork';
import type { Life } from '../world/Life';
import type { Traffic, TrafficHit } from '../traffic/Traffic';
import type { AudioSystem } from '../audio/AudioSystem';
import type { CharacterVisual, Obb } from '../player/OnFoot';
import { WeaponFX } from './WeaponFX';
import { terrainHeight, WATER_LEVEL } from '../world/geo';

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'smg', 'shotgun', 'rpg'];

interface Rocket { p: THREE.Vector3; v: THREE.Vector3; t: number; mesh: THREE.Object3D }

type HitKind = 'none' | 'ground' | 'wall' | 'metal' | 'water' | 'flesh';

export interface WeaponInput {
  trigger: boolean; // held
  triggerHit: boolean; // pressed this frame
  aim: boolean; // aim button held
}

/**
 * Arcade hitscan guns for the player on foot. Rays go from the camera through the crosshair;
 * tracers and flashes start at the gun's muzzle.
 */
export class Weapons {
  current: WeaponId | null = null;
  ammo: Record<WeaponId, number> = { pistol: WEAPON_CONFIG.pistol.mag, smg: WEAPON_CONFIG.smg.mag, shotgun: WEAPON_CONFIG.shotgun.mag, rpg: WEAPON_CONFIG.rpg.mag };
  /** rockets in flight */
  rockets: Rocket[] = [];
  /** rocket detonations this frame, drained by Game (blast, damage, shockwave) */
  blasts: { x: number; y: number; z: number }[] = [];
  private rocketMesh: THREE.Object3D | null = null;
  reloading = 0;
  /** smoothed aim pose 0..1 */
  aim = 0;
  /** extra spread from sustained fire (radians) */
  bloom = 0;
  /** seconds the hit marker stays lit */
  hitMarker = 0;
  /** camera kick requested this frame (radians of pitch) */
  kick = 0;
  /** camera shake requested this frame */
  shake = 0;
  private cooldown = 0;
  private hipHold = 0;
  private pending = false;
  private surf: SurfaceInfo = { h: 0, type: 'road', edge: -1 };
  private tmp = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private muzzle = new THREE.Vector3();

  constructor(
    private col: StaticColliders, private net: RoadNetwork, private life: Life, private traffic: Traffic,
    private fx: WeaponFX, private audio: AudioSystem,
  ) {}

  get cfg() { return this.current ? WEAPON_CONFIG[this.current] : null; }
  /** true while the character should face the camera (aiming or just fired from the hip) */
  get aiming() { return !!this.current && (this.aimHeld || this.hipHold > 0); }
  private aimHeld = false;

  select(id: WeaponId | null) {
    if (id === this.current) return;
    this.current = id;
    this.reloading = 0; this.cooldown = 0.2; this.pending = false;
  }

  cycle(step: number) {
    const list: (WeaponId | null)[] = [null, ...WEAPON_ORDER];
    const i = list.indexOf(this.current);
    this.select(list[(i + step + list.length) % list.length]);
  }

  reload() {
    const c = this.cfg;
    if (!c || this.reloading > 0 || this.ammo[this.current!] >= c.mag) return;
    this.reloading = c.reload;
  }

  /** holster instantly (getting into a car) */
  /** stop aiming at once (knocked down) */
  lower() { this.aimHeld = false; this.hipHold = 0; this.aim = 0; }
  holster() { this.aim = 0; this.hipHold = 0; this.pending = false; this.reloading = 0; }

  update(dt: number, inp: WeaponInput, cam: THREE.Camera, player: { x: number; y: number; z: number }, visual: CharacterVisual, obstacles: Obb[]) {
    this.kick = 0; this.shake = 0;
    this.hitMarker = Math.max(0, this.hitMarker - dt);
    this.cooldown -= dt;
    this.hipHold -= dt;
    this.aimHeld = inp.aim;
    const c = this.cfg;
    if (!c) { this.aim = Math.max(0, this.aim - dt * 6); return; }
    if (this.reloading > 0) {
      // mechanical noises on the animation's beats
      const p0 = 1 - this.reloading / c.reload;
      this.reloading -= dt;
      const p1 = 1 - Math.max(0, this.reloading) / c.reload;
      for (const [at, kind] of RELOAD_BEATS[this.current!]) if (at > p0 && at <= p1) this.audio.clack(kind);
      if (this.reloading <= 0) this.ammo[this.current!] = c.mag;
    }
    this.bloom = Math.max(0, this.bloom - dt * (c.spreadMax * 2.2));
    if (inp.triggerHit || (c.auto && inp.trigger)) { this.pending = true; this.hipHold = 0.9; }
    if (!inp.trigger && !inp.triggerHit && c.auto) this.pending = false;
    // raise the gun quickly when aiming or firing from the hip
    const want = this.aiming ? 1 : 0;
    this.aim += (want - this.aim) * Math.min(1, dt * 16);
    if (this.pending && this.cooldown <= 0 && this.aim > 0.85 && this.reloading <= 0) {
      if (this.ammo[this.current!] <= 0) { this.audio.click(); this.pending = false; this.cooldown = 0.3; this.reload(); return; }
      this.fire(c, cam, player, visual, obstacles);
      this.ammo[this.current!]--;
      this.cooldown = c.rate;
      if (!c.auto) this.pending = false;
      if (this.ammo[this.current!] <= 0) this.reload();
    }
  }

  /** current total spread including movement and bloom (radians) */
  spread(moving: boolean) {
    const c = this.cfg; if (!c) return 0;
    return c.spread * (this.aimHeld ? 1 : 1.8) + this.bloom + (moving ? c.spread * 0.8 : 0);
  }

  /** a bullet hit a car that is not traffic: an obstacle's ref, or a static 'car' collider */
  onCarHit?: (target: unknown, damage: number, dx: number, dz: number) => void;

  private moving = false;
  setMoving(m: boolean) { this.moving = m; }
  /** first person: the muzzle of the gun in view (returns false to use the character's) */
  muzzleFrom?: (id: WeaponId, out: THREE.Vector3) => boolean;

  private fire(c: (typeof WEAPON_CONFIG)[WeaponId], cam: THREE.Camera, player: { x: number; y: number; z: number }, visual: CharacterVisual, obstacles: Obb[]) {
    const id = this.current!;
    if (!this.muzzleFrom?.(id, this.muzzle)) visual.muzzle(this.muzzle);
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const camPos = cam.getWorldPosition(new THREE.Vector3());
    // start rays level with the player so nothing between camera and character is hit
    const tStart = Math.max(0, (player.x - camPos.x) * fwd.x + (player.y + 1.4 - camPos.y) * fwd.y + (player.z - camPos.z) * fwd.z - 0.2);
    const spread = this.spread(this.moving);
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    if (id === 'rpg') {
      // aim the rocket from the tube at whatever the crosshair is on, so it lands where you point
      const o = this.tmp.copy(camPos).addScaledVector(fwd, tStart);
      const hit = this.trace(o, fwd, c.range, obstacles);
      const target = o.clone().addScaledVector(fwd, hit.t);
      const dir = target.sub(this.muzzle).normalize();
      if (dir.dot(fwd) < 0.5) dir.copy(fwd);
      this.launch(this.muzzle, dir);
      this.fx.backblast(this.muzzle.clone().addScaledVector(dir, -1.3), dir.clone().negate());
      this.audio.gunshot('rpg');
      visual.recoil(c.recoil * 3);
      this.kick = c.recoil; this.shake = c.shake;
      this.life.panic(player.x, player.z, COMBAT_CONFIG.panicRadius * 1.5);
      this.traffic.panic(player.x, player.z, COMBAT_CONFIG.panicRadius * 1.5);
      return;
    }
    let anyHit = false;
    for (let k = 0; k < c.pellets; k++) {
      // uniform disc sample in the spread cone
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * spread;
      this.dir.copy(fwd).addScaledVector(right, Math.cos(a) * rr).addScaledVector(up, Math.sin(a) * rr).normalize();
      const o = this.tmp.copy(camPos).addScaledVector(this.dir, tStart);
      const hit = this.trace(o, this.dir, c.range, obstacles);
      const end = o.clone().addScaledVector(this.dir, hit.t);
      if (k < 3 || Math.random() < 0.4) this.fx.tracer(this.muzzle, end);
      if (hit.kind === 'none') continue;
      const n = hit.kind === 'ground' || hit.kind === 'water' ? new THREE.Vector3(0, 1, 0) : this.dir.clone().negate();
      this.fx.impact(end, n, hit.kind);
      const hx = this.dir.x, hz = this.dir.z, hl = Math.hypot(hx, hz) || 1;
      if (hit.ped !== undefined) { this.life.knock(hit.ped, hx / hl, hz / hl, c.force); anyHit = true; }
      if (hit.car) { this.traffic.damage(hit.car, c.damage, hx / hl, hz / hl); anyHit = true; }
      if (hit.obj !== undefined) { this.onCarHit?.(hit.obj, c.damage, hx / hl, hz / hl); anyHit = true; }
      if (k < 2) this.audio.bulletHit(hit.kind, end.x, end.y, end.z);
    }
    if (anyHit) this.hitMarker = 0.18;
    this.fx.muzzle(this.muzzle, fwd, id === 'shotgun');
    this.audio.gunshot(id);
    visual.recoil(c.recoil * 3);
    this.kick = c.recoil * (this.aimHeld ? 0.7 : 1);
    this.shake = c.shake;
    this.bloom = Math.min(c.spreadMax, this.bloom + c.spreadPerShot);
    // gunfire scares everyone around
    this.life.panic(player.x, player.z, COMBAT_CONFIG.panicRadius);
    this.traffic.panic(player.x, player.z, COMBAT_CONFIG.panicRadius);
  }

  private launch(from: THREE.Vector3, dir: THREE.Vector3) {
    this.rocketMesh ??= buildRocket();
    const mesh = this.rocketMesh.clone();
    this.fx.group.add(mesh);
    const p = from.clone().addScaledVector(dir, 0.15);
    this.rockets.push({ p, v: dir.clone().multiplyScalar(ROCKET_CONFIG.launch), t: 0, mesh });
  }

  /**
   * Fly the rockets (every frame, on foot or not): boost to speed, drop a little, trail smoke,
   * and detonate on the first thing the path touches or when the motor burns out.
   */
  updateRockets(dt: number, obstacles: Obb[]) {
    const R = ROCKET_CONFIG, d = new THREE.Vector3();
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += dt;
      const sp = R.launch + (R.speed - R.launch) * Math.min(1, r.t / R.boost);
      r.v.setLength(sp);
      r.v.y -= R.gravity * dt;
      const len = r.v.length() * dt;
      d.copy(r.v).normalize();
      const hit = this.trace(r.p, d, len + 0.1, obstacles);
      if (hit.kind !== 'none' || r.t > R.life) {
        const at = r.p.clone().addScaledVector(d, hit.kind === 'none' ? len : Math.max(0, hit.t - 0.15));
        const hl = Math.hypot(d.x, d.z) || 1;
        // a direct hit wrecks a car or throws a person before the blast does the rest
        if (hit.car) this.traffic.damage(hit.car, WEAPON_CONFIG.rpg.damage, d.x / hl, d.z / hl);
        if (hit.obj !== undefined) this.onCarHit?.(hit.obj, WEAPON_CONFIG.rpg.damage, d.x / hl, d.z / hl);
        if (hit.ped !== undefined) this.life.knock(hit.ped, d.x / hl, d.z / hl, R.pedForce);
        this.blasts.push({ x: at.x, y: hit.kind === 'ground' || hit.kind === 'water' ? at.y - 0.3 : at.y - 0.8, z: at.z });
        this.fx.group.remove(r.mesh);
        this.rockets.splice(i, 1);
        if (hit.kind !== 'none') this.hitMarker = 0.25;
        continue;
      }
      r.p.addScaledVector(r.v, dt);
      r.mesh.position.copy(r.p);
      r.mesh.lookAt(r.p.x + d.x, r.p.y + d.y, r.p.z + d.z);
      this.fx.rocketTrail(r.p, d.clone().negate(), dt);
    }
  }

  /** a fist or a foot against cars and walls: dents the car it lands on; returns what was hit */
  /** true when nothing static (walls, buildings) stands between two points */
  sees(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) { return this.col.raycast(x0, y0, z0, x1, y1, z1, 0) >= 0.999; }

  meleeTrace(o: THREE.Vector3, d: THREE.Vector3, reach: number, obstacles: Obb[], damage: number): 'metal' | 'wall' | null {
    const hit = this.trace(o, d, reach, obstacles);
    if (hit.kind === 'metal') {
      if (hit.car) this.traffic.damage(hit.car, damage, d.x, d.z);
      else if (hit.obj !== undefined && hit.obj !== 'own') this.onCarHit?.(hit.obj, damage, d.x, d.z);
      return 'metal';
    }
    return hit.kind === 'wall' ? 'wall' : null;
  }

  /** nearest hit along the ray: pedestrians, traffic, parked/static colliders, other cars, ground and water */
  private trace(o: THREE.Vector3, d: THREE.Vector3, range: number, obstacles: Obb[]) {
    let t = range, kind: HitKind = 'none';
    let ped: number | undefined, car: TrafficHit['car'] | undefined, obj: unknown;
    // static world (buildings, poles, parked cars)
    const f = this.col.raycast(o.x, o.y, o.z, o.x + d.x * range, o.y + d.y * range, o.z + d.z * range, 0);
    if (f < 1) { t = f * range; const cc = this.carCollider(o, d, t); kind = cc ? 'metal' : 'wall'; obj = cc ?? undefined; }
    // the player's own car and cars left behind
    for (const b of obstacles) {
      const tb = rayObb(o, d, b, t);
      if (tb < t) { t = tb; kind = 'metal'; obj = b.ref; }
    }
    const g = this.ground(o, d, t);
    if (g.t < t) { t = g.t; kind = g.water ? 'water' : 'ground'; }
    const tr = this.traffic.hitTest(o.x, o.y, o.z, d.x, d.y, d.z, t);
    if (tr && tr.t < t) { t = tr.t; kind = 'metal'; car = tr.car; obj = undefined; }
    const ph = this.life.hitTest(o.x, o.y, o.z, d.x, d.y, d.z, t);
    if (ph && ph.t < t) { t = ph.t; kind = 'flesh'; ped = ph.i; car = undefined; obj = undefined; }
    return { t, kind, ped, car, obj };
  }

  /** the 'car' static collider (parked car or wreck) at a hit point, if any */
  private carCollider(o: THREE.Vector3, d: THREE.Vector3, t: number) {
    const x = o.x + d.x * t, z = o.z + d.z * t;
    const near = this.col.query(x - 0.5, x + 0.5, z - 0.5, z + 0.5);
    for (const c of near) if (c.tag === 'car') {
      const dx = x - c.x, dz = z - c.z;
      if (c.type === 0 ? Math.abs(dx * c.c - dz * c.s) < c.hx + 0.3 && Math.abs(dx * c.s + dz * c.c) < c.hz + 0.3 : dx * dx + dz * dz < (c.r + 0.3) ** 2) return c;
    }
    return null;
  }

  /** march along the ray against roads, sidewalks, terrain and water */
  private ground(o: THREE.Vector3, d: THREE.Vector3, tMax: number) {
    const miss = { t: Infinity, water: false };
    if (d.y > 0.05) return miss;
    const below = (t: number) => {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const h = this.net.surfaceAt(x, z, y + 0.3, this.surf).h;
      const water = terrainHeight(x, z) < WATER_LEVEL && this.surf.edge < 0;
      return { hit: y <= (water ? WATER_LEVEL : h), water };
    };
    const step = 0.8;
    let prev = 0;
    for (let t = step; t <= tMax + step; t += step) {
      const tt = Math.min(t, tMax);
      const b = below(tt);
      if (b.hit) {
        let lo = prev, hi = tt;
        for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (below(m).hit) hi = m; else lo = m; }
        return { t: hi, water: b.water };
      }
      prev = tt;
      if (tt >= tMax) break;
    }
    return miss;
  }
}

/** ray vs. an oriented box obstacle (cars in the Obb form used by the on-foot controller) */
function rayObb(o: THREE.Vector3, d: THREE.Vector3, b: Obb, tMax: number) {
  const c = Math.cos(b.ang), s = Math.sin(b.ang);
  const rx = o.x - b.x, rz = o.z - b.z;
  const lx = rx * c - rz * s, lz = rx * s + rz * c;
  const ldx = d.x * c - d.z * s, ldz = d.x * s + d.z * c;
  let t0 = 0, t1 = tMax;
  const slab = (p: number, v: number, lo: number, hi: number) => {
    if (Math.abs(v) < 1e-8) return p >= lo && p <= hi;
    let a = (lo - p) / v, e = (hi - p) / v;
    if (a > e) [a, e] = [e, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, e);
    return t0 <= t1;
  };
  if (!slab(lx, ldx, -b.hx, b.hx) || !slab(lz, ldz, -b.hz, b.hz) || !slab(o.y, d.y, b.y0, b.y1)) return Infinity;
  return t0;
}
