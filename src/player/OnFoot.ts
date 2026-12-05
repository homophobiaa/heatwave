import * as THREE from 'three';
import { clamp, damp, wrapAngle } from '../utils/math';
import type { RoadNetwork, SurfaceInfo } from '../world/roads/RoadNetwork';
import type { StaticColliders, Contact } from '../physics/Colliders';
import { terrainHeight, WATER_LEVEL } from '../world/geo';
import { buildGun, MUZZLE } from '../weapons/GunModel';
import type { WeaponId } from '../config';

export interface Obb { x: number; z: number; hx: number; hz: number; ang: number; y0: number; y1: number; ref?: unknown }

const G = 9.81;

/** Simple articulated character built from boxes, with a procedural walk/run cycle */
export class CharacterVisual {
  root = new THREE.Group();
  private hips = new THREE.Group();
  private legL = new THREE.Group(); private legR = new THREE.Group();
  private armL = new THREE.Group(); private armR = new THREE.Group();
  private torso: THREE.Mesh;
  private cycle = 0;
  /** gun held in the right hand; one mesh per weapon, only the current one visible */
  private hand = new THREE.Group();
  private guns = new Map<WeaponId, THREE.Mesh>();
  private weapon: WeaponId | null = null;
  /** 0 = relaxed, 1 = arms up aiming */
  aim = 0;
  /** aim pitch in radians (+ = up) */
  aimPitch = 0;
  private kick = 0;
  private walk = { l: 0, r: 0 };

  constructor() {
    const mat = (c: number, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const shirt = mat(0xff4f8b, 0.7), pants = mat(0xf2efe6), skin = mat(0xd9a066, 0.6), shoe = mat(0x1a1a1a), hair = mat(0x1b120c, 0.9), shades = mat(0x050505, 0.2);
    const box = (w: number, h: number, d: number, m: THREE.Material, y = 0, z = 0, x = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      return mesh;
    };
    this.hips.position.y = 0.95;
    this.root.add(this.hips);
    // torso (open floral-ish shirt colour) + head
    this.torso = box(0.44, 0.58, 0.25, shirt, 0.32);
    this.hips.add(this.torso);
    this.hips.add(box(0.42, 0.14, 0.23, pants, 0.0));
    const head = new THREE.Group();
    head.position.y = 0.76;
    head.add(box(0.21, 0.25, 0.23, skin, 0.0));
    head.add(box(0.23, 0.07, 0.25, hair, 0.14));
    head.add(box(0.2, 0.05, 0.03, shades, 0.03, 0.12));
    head.add(box(0.09, 0.08, 0.09, skin, -0.16));
    this.hips.add(head);
    // legs (pivot at the hip)
    for (const [g, x] of [[this.legL, 0.11], [this.legR, -0.11]] as [THREE.Group, number][]) {
      g.position.set(x, 0, 0);
      g.add(box(0.16, 0.86, 0.18, pants, -0.43));
      g.add(box(0.17, 0.08, 0.28, shoe, -0.9, 0.05));
      this.hips.add(g);
    }
    // arms (pivot at the shoulder)
    for (const [g, x] of [[this.armL, 0.29], [this.armR, -0.29]] as [THREE.Group, number][]) {
      g.position.set(x, 0.56, 0);
      g.add(box(0.12, 0.3, 0.13, shirt, -0.13));
      g.add(box(0.1, 0.3, 0.11, skin, -0.42));
      g.rotation.order = 'YXZ';
      this.hips.add(g);
    }
    // the hand holder maps gun space (+Z barrel, +Y up) onto the arm: barrel along the arm (-Y)
    this.hand.position.set(0, -0.56, 0.02);
    this.hand.rotation.x = Math.PI / 2;
    this.armR.add(this.hand);
  }

  setWeapon(id: WeaponId | null) {
    this.weapon = id;
    if (id && !this.guns.has(id)) { const g = buildGun(id); this.guns.set(id, g); this.hand.add(g); }
    this.guns.forEach((g, k) => (g.visible = k === id));
  }

  /** recoil kick of the arms */
  recoil(amount: number) { this.kick = Math.min(0.5, this.kick + amount); }

  /** world position of the current muzzle */
  muzzle(out: THREE.Vector3) {
    const g = this.weapon ? this.guns.get(this.weapon) : null;
    if (!g) return out.copy(this.root.position).setY(this.root.position.y + 1.4);
    this.root.updateMatrixWorld(true);
    return out.copy(MUZZLE[this.weapon!]).applyMatrix4(g.matrixWorld);
  }

  animate(dt: number, speed: number, airborne: boolean) {
    const run = clamp(speed / 6.5, 0, 1);
    const amp = speed < 0.15 ? 0 : 0.45 + run * 0.45;
    this.cycle += dt * (speed < 0.15 ? 0 : 3.2 + speed * 1.15);
    const s = Math.sin(this.cycle);
    const k = 1 - Math.exp(-dt * 14);
    const set = (g: THREE.Group, v: number) => { g.rotation.x += (v - g.rotation.x) * k; };
    // arms: smoothed walk swing, then blended into the aim pose
    const w = this.walk;
    const armT = airborne ? [-2.4, -2.4] : [-s * amp * 0.9, s * amp * 0.9];
    if (airborne) { set(this.legL, -0.5); set(this.legR, 0.3); }
    else { set(this.legL, s * amp); set(this.legR, -s * amp); }
    w.l += (armT[0] - w.l) * k; w.r += (armT[1] - w.r) * k;
    this.kick *= Math.exp(-dt * 14);
    const a = this.weapon ? this.aim : 0;
    // relaxed with a gun: hold it low and slightly forward, less swing
    const relaxedR = this.weapon ? w.r * 0.4 - 0.35 : w.r;
    const raise = -Math.PI / 2 - this.aimPitch - this.kick;
    const two = this.weapon === 'pistol' ? 0.85 : 1;
    this.armR.rotation.x = relaxedR * (1 - a) + raise * a;
    this.armR.rotation.y = 0.12 * a;
    this.armL.rotation.x = w.l * (1 - a * two) + (raise + 0.12) * a * two;
    this.armL.rotation.y = -0.62 * a * two;
    // bob and lean
    this.hips.position.y = 0.95 + (speed > 0.15 && !airborne ? Math.abs(Math.cos(this.cycle)) * 0.05 * (0.5 + run) : 0);
    this.hips.rotation.x += (run * 0.18 - this.hips.rotation.x) * k;
    this.torso.rotation.y = Math.sin(this.cycle) * 0.08 * run * (1 - this.aim);
  }
}

/** On-foot player controller */
export class OnFoot {
  x = 0; y = 0; z = 0;
  heading = 0;
  vx = 0; vz = 0; vy = 0;
  airborne = false;
  visual = new CharacterVisual();
  private contacts: Contact[] = [];
  private surf: SurfaceInfo = { h: 0, type: 'road', edge: -1 };

  constructor(private net: RoadNetwork, private col: StaticColliders) {}

  get speed() { return Math.hypot(this.vx, this.vz); }

  place(x: number, z: number, heading: number, yHint: number) {
    this.x = x; this.z = z; this.heading = heading;
    this.y = this.net.surfaceAt(x, z, yHint + 0.5, this.surf).h;
    this.vx = this.vz = this.vy = 0;
    this.airborne = false;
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
    const maxSpeed = inp.aim ? 2.2 : inp.sprint ? 6.8 : 2.4;
    const tvx = mx * maxSpeed, tvz = mz * maxSpeed;
    const accel = this.airborne ? 2 : 12;
    this.vx += (tvx - this.vx) * Math.min(1, dt * accel);
    this.vz += (tvz - this.vz) * Math.min(1, dt * accel);
    if (inp.aim) this.heading += wrapAngle(camYaw - this.heading) * damp(22, dt);
    else if (ml > 0.1) {
      const target = Math.atan2(mx, mz);
      this.heading += wrapAngle(target - this.heading) * damp(12, dt);
    }
    if (inp.jump && !this.airborne) { this.vy = 4.6; this.airborne = true; }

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
    // dynamic obstacles (cars)
    for (const o of obstacles) {
      if (this.y + 1.6 < o.y0 || this.y > o.y1) continue;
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

    // vertical
    const ground = this.net.surfaceAt(this.x, this.z, this.y + 0.1, this.surf).h;
    this.vy -= G * dt;
    let ny = this.y + this.vy * dt;
    if (ny <= ground) {
      ny = ground > this.y + 0.45 ? Math.min(ground, this.y + dt * 4) : ground;
      this.vy = 0; this.airborne = false;
    } else if (ny > ground + 0.08) this.airborne = true;
    else if (!this.airborne) { ny = ground; this.vy = 0; }
    this.y = Math.max(ny, WATER_LEVEL - 1.2);

    this.visual.root.position.set(this.x, this.y, this.z);
    this.visual.root.rotation.y = this.heading;
    this.visual.animate(dt, Math.hypot(this.vx, this.vz), this.airborne);
  }
}
