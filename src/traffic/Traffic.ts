import * as THREE from 'three';
import { RoadNetwork } from '../world/roads/RoadNetwork';
import { KINDS, type RoadEdge } from '../world/roads/roadTypes';
import { buildCarGeometry, LEFT_WHEEL } from '../vehicles/CarModel';
import { vehicle, VEHICLES } from '../vehicles/Vehicles';
import { pickVehicle, pickPaint, isCustom, trafficDistrict } from '../vehicles/Spawner';
import { mergeGeos } from '../utils/mergeGeos';
import { RNG, clamp } from '../utils/math';
import { COMBAT_CONFIG } from '../config';
import type { WeaponFX } from '../weapons/WeaponFX';
import type { VehiclePhysics } from '../vehicles/VehiclePhysics';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';

interface Car {
  active: boolean;
  e: RoadEdge; dir: 1 | -1; lane: number; d: number;
  speed: number; target: number;
  x: number; y: number; z: number; heading: number;
  variant: number; slot: number;
  // knocked state
  crashed: number; vx: number; vz: number; spin: number;
  wheel: number;
  // combat: health, burning fuse before exploding, wreck flag, airborne flip, panicked driving
  hp: number; fuse: number; burnt: boolean; burnT: number;
  vy: number; groundY: number; roll: number; rollV: number; panic: number;
  color: number;
  /** an aftermarket example: custom paint, lowered */
  custom: boolean;
  // turning through intersection
  turn: { p0: THREE.Vector3; p1: THREE.Vector3; p2: THREE.Vector3; t: number; len: number; next: RoadEdge; ndir: 1 | -1; nlane: number } | null;
}

/** every roster car can appear in traffic; instance slots per model follow its rarity */
const VARIANTS = VEHICLES.filter((d) => d.traffic.weight > 0).map((d) => d.id);
const VARIANT_OF = new Map(VARIANTS.map((id, i) => [id, i]));
const SLOTS = VARIANTS.map((id) => Math.max(3, Math.min(22, Math.round(3 + vehicle(id).traffic.weight * 1.4))));
/** models common enough to build at load; the rest are built the first time one spawns */
const PREBUILD = 2;
const WHITE = new THREE.Color(1, 1, 1);
const CHARRED = new THREE.Color(0x1a1715);
const CHARRED_DETAIL = new THREE.Color(0x2a2624);

export interface TrafficHit { car: Car; t: number }
export interface Explosion { x: number; y: number; z: number }

/** a traffic car the player can take over */
export interface TrafficCarInfo { shape: string; color: number; custom: boolean; x: number; y: number; z: number; heading: number; speed: number; hp: number }

/** Lightweight lane-following civilian traffic, rendered with instancing */
export class Traffic {
  cars: Car[] = [];
  /** per LOD (0 near, 1 far), per variant */
  private bodies: (THREE.InstancedMesh | undefined)[][] = [[], []];
  private details: (THREE.InstancedMesh | undefined)[][] = [[], []];
  private wheels: (THREE.InstancedMesh | undefined)[][] = [[], []];
  /** cars closer than this to the camera use the detailed model */
  nearDist = 60;
  /** last LOD counts, for the perf overlay */
  lodCounts = [0, 0];
  private eye = new THREE.Vector3();
  private rng = new RNG(2024);
  private density = 30;
  readonly shapes = VARIANTS.map((v) => vehicle(v).shape);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private free: number[][] = VARIANTS.map((_, v) => Array.from({ length: SLOTS[v] }, (_, k) => SLOTS[v] - 1 - k));
  private mats!: { paint: THREE.Material; detail: THREE.Material; wheel: THREE.Material };

  constructor(private net: RoadNetwork, private scene: THREE.Scene) {
    const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.5 });
    const detail = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3 });
    detail.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (vColor.r > 0.9 && vColor.g > 0.9 && vColor.b > 0.9) totalEmissiveRadiance += vec3(3.0, 2.8, 2.4) * uNight;
          else if (vColor.r > 0.9 && vColor.g < 0.1) totalEmissiveRadiance += vec3(2.0, 0.05, 0.03) * (0.15 + uNight);`);
    };
    const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide });
    this.mats = { paint, detail, wheel: wheelMat };
    VARIANTS.forEach((id, v) => { if (vehicle(id).traffic.weight >= PREBUILD) this.ensure(v); });
  }

  /** build a model's instanced meshes (both levels of detail) the first time it is needed */
  private ensure(v: number) {
    if (this.bodies[0][v]) return;
    const tint = (geo: THREE.BufferGeometry, c: number) => {
      geo = geo.clone();
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(c), 3));
      return geo;
    };
    const n = SLOTS[v], S = this.shapes[v];
    for (const lod of [0, 1]) {
      const g = buildCarGeometry(S, lod === 0 ? 0.85 : 0.55, { lod });
      // glass and chrome colours baked into the detail mesh's vertex colours
      const det = mergeGeos([tint(g.glass, 0.05), g.trim, tint(g.chrome, 0.78), g.lights]);
      const b = new THREE.InstancedMesh(g.body, this.mats.paint, n);
      const d = new THREE.InstancedMesh(det, this.mats.detail, n);
      const w = new THREE.InstancedMesh(g.wheel, this.mats.wheel, n * 4);
      for (let k = 0; k < n; k++) { b.setColorAt(k, WHITE); d.setColorAt(k, WHITE); }
      // only the painted body casts a shadow: glass, trim and wheels add little to it and each
      // would cost a shadow-pass draw call per model
      for (const im of [b, d, w]) { im.count = 0; im.castShadow = im === b; im.frustumCulled = false; this.scene.add(im); }
      this.bodies[lod][v] = b; this.details[lod][v] = d; this.wheels[lod][v] = w;
    }
  }

  setDensity(n: number) { this.density = n; }
  get targetCount() { return this.density; }

  private spawn(px: number, pz: number) {
    const r = this.rng;
    // random edge near the player but not too close
    for (let attempt = 0; attempt < 12; attempt++) {
      const e = this.net.edges[r.int(0, this.net.edges.length - 1)];
      const s = r.range(0, e.length);
      const p = this.net.pointAt(e, s);
      const dist = Math.hypot(p.x - px, p.z - pz);
      if (dist < 140 || dist > 420) continue;
      const def = pickVehicle(r, trafficDistrict(p.x, p.z, e.kind === 'highway' || e.kind === 'ramp'));
      const variant = VARIANT_OF.get(def.id) ?? 0;
      const slot = this.free[variant].pop();
      if (slot === undefined) continue;
      const dir: 1 | -1 = r.chance(0.5) ? 1 : -1;
      const k = KINDS[e.kind];
      const lane = r.int(0, k.lanes - 1);
      const car: Car = {
        active: true, e, dir, lane, d: dir === 1 ? s : e.length - s, speed: k.speed * 0.8, target: k.speed,
        x: p.x, y: p.h, z: p.z, heading: 0, variant, slot, crashed: 0, vx: 0, vz: 0, spin: 0, wheel: 0, turn: null,
        hp: COMBAT_CONFIG.carHealth, fuse: 0, burnt: false, burnT: 0, vy: 0, groundY: p.h, roll: 0, rollV: 0, panic: 0,
        color: 0, custom: isCustom(r, def),
      };
      car.color = pickPaint(r, def, car.custom);
      this.ensure(variant);
      for (const l of [0, 1]) { this.bodies[l][variant]!.setColorAt(slot, new THREE.Color(car.color)); this.details[l][variant]!.setColorAt(slot, WHITE); }
      this.colorsDirty = true;
      this.cars.push(car);
      return;
    }
  }

  private despawn(c: Car) {
    c.active = false;
    this.free[c.variant].push(c.slot);
  }

  private chooseNext(c: Car) {
    const endNode = c.dir === 1 ? c.e.b : c.e.a;
    const node = this.net.nodes[endNode];
    const opts = node.edges.filter((id) => id !== c.e.id);
    if (!opts.length) return { e: c.e, dir: (-c.dir) as 1 | -1 };
    const ne = this.net.edges[opts[this.rng.int(0, opts.length - 1)]];
    return { e: ne, dir: (ne.a === endNode ? 1 : -1) as 1 | -1 };
  }

  /** explosions this frame, drained by Game for sound, camera shake and pedestrians */
  explosions: Explosion[] = [];
  private colorsDirty = false;

  /** walker: the player on foot, treated as an obstacle in the lane and as the centre for spawning */
  update(dt: number, player: VehiclePhysics, phase: (n: number) => number, walker?: { x: number; y: number; z: number }) {
    const px = walker?.x ?? player.x, pz = walker?.z ?? player.z;
    this.cars = this.cars.filter((c) => c.active);
    if (this.cars.length < this.density) this.spawn(px, pz);
    for (const c of this.cars) {
      const dist = Math.hypot(c.x - px, c.z - pz);
      if (dist > 480) { this.despawn(c); continue; }
      if (c.panic > 0) c.panic -= dt;
      if (c.crashed > 0) {
        c.crashed -= dt;
        c.x += c.vx * dt; c.z += c.vz * dt;
        const grounded = c.y <= c.groundY + 0.01 && c.vy === 0;
        const fr = grounded ? 1.6 : 0.2;
        c.vx *= 1 - dt * fr; c.vz *= 1 - dt * fr;
        c.heading += c.spin * dt; c.spin *= 1 - dt * (grounded ? 2 : 0.3);
        if (!grounded) {
          // airborne after an explosion: fall, bounce once, settle on wheels or roof
          c.vy -= 9.81 * dt;
          c.y += c.vy * dt;
          c.roll += c.rollV * dt;
          if (c.y <= c.groundY) {
            c.y = c.groundY;
            if (c.vy < -5) { c.vy = -c.vy * 0.22; c.rollV *= 0.4; } else { c.vy = 0; c.rollV = 0; }
          }
        } else if (c.roll !== 0) {
          const rest = Math.round(c.roll / Math.PI) * Math.PI;
          c.roll += (rest - c.roll) * Math.min(1, dt * 6);
        }
        if (c.fuse > 0) { c.fuse -= dt; if (c.fuse <= 0) this.explode(c); }
        if (c.burnT > 0) c.burnT -= dt;
        if (c.crashed <= 0 && dist > 120) { this.despawn(c); continue; }
        // knocked off its lane: stays put until it is far enough away to despawn unseen
        if (c.crashed <= 0) c.crashed = 0.5;
        continue;
      }
      // desired speed: slow for cars ahead and red lights
      let target = KINDS[c.e.kind].speed * (c.panic > 0 ? 1.55 : 1);
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      let gap = 1e9;
      for (const o of this.cars) {
        if (o === c || !o.active) continue;
        const dx = o.x - c.x, dz = o.z - c.z;
        const ahead = dx * fx + dz * fz;
        if (ahead <= 0 || ahead > 40) continue;
        const lat = Math.abs(dx * fz - dz * fx);
        if (lat < 2.2 && Math.abs(o.y - c.y) < 3) gap = Math.min(gap, ahead);
      }
      {
        const dx = player.x - c.x, dz = player.z - c.z;
        const ahead = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 40 && lat < 2.6 && Math.abs(player.y - c.y) < 3) gap = Math.min(gap, ahead);
      }
      if (walker) {
        // stop for the player on foot
        const dx = walker.x - c.x, dz = walker.z - c.z;
        const ahead = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 30 && lat < 1.9 && Math.abs(walker.y - c.y) < 3) gap = Math.min(gap, ahead + 2);
      }
      if (gap < 40) target = Math.min(target, Math.max(0, (gap - 7) * 0.7));
      if (!c.turn) {
        const remain = c.e.length - c.d;
        const endNode = c.dir === 1 ? c.e.b : c.e.a;
        const node = this.net.nodes[endNode];
        if (node.signal && remain < node.trim + 18 && c.panic <= 0) {
          // which axis is this edge?
          const ph = phase(endNode);
          const idx = node.edges.indexOf(c.e.id);
          const axis = this.axisOf(endNode, idx);
          const green = (axis === 0 && ph === 0) || (axis === 1 && ph === 2);
          const yellow = (axis === 0 && ph === 1) || (axis === 1 && ph === 3);
          const stopAt = remain - node.trim - 4;
          if (!green && !(yellow && stopAt < 6)) target = Math.min(target, Math.max(0, stopAt) * 0.6);
        }
      }
      c.speed += clamp(target - c.speed, -9 * dt, 3.5 * dt);
      c.speed = Math.max(0, c.speed);
      // advance
      if (c.turn) {
        const T = c.turn;
        T.t += (c.speed * dt) / Math.max(T.len, 0.1);
        if (T.t >= 1) {
          c.e = T.next; c.dir = T.ndir; c.lane = T.nlane;
          c.d = this.net.nodes[c.dir === 1 ? c.e.a : c.e.b].trim;
          c.turn = null;
        } else {
          const t = T.t, it = 1 - t;
          const x = it * it * T.p0.x + 2 * it * t * T.p1.x + t * t * T.p2.x;
          const z = it * it * T.p0.z + 2 * it * t * T.p1.z + t * t * T.p2.z;
          const y = it * T.p0.y + t * T.p2.y;
          const tx = 2 * it * (T.p1.x - T.p0.x) + 2 * t * (T.p2.x - T.p1.x);
          const tz = 2 * it * (T.p1.z - T.p0.z) + 2 * t * (T.p2.z - T.p1.z);
          c.x = x; c.z = z; c.y = y; c.heading = Math.atan2(tx, tz);
        }
      }
      if (!c.turn) {
        c.d += c.speed * dt;
        const endNode = c.dir === 1 ? c.e.b : c.e.a;
        const trim = this.net.nodes[endNode].trim;
        if (c.d >= c.e.length - trim) {
          const nx = this.chooseNext(c);
          const k = KINDS[nx.e.kind];
          const nlane = Math.min(c.lane, k.lanes - 1);
          const startTrim = this.net.nodes[nx.dir === 1 ? nx.e.a : nx.e.b].trim;
          const a = this.net.lanePos(c.e, c.dir, c.lane, c.e.length - trim);
          const b = this.net.lanePos(nx.e, nx.dir, nlane, startTrim);
          const p0 = new THREE.Vector3(a.x, a.h, a.z), p2 = new THREE.Vector3(b.x, b.h, b.z);
          // control point: intersection of the two tangents (fallback midpoint)
          const den = a.tx * b.tz - a.tz * b.tx;
          let p1 = p0.clone().lerp(p2, 0.5);
          if (Math.abs(den) > 0.15) {
            const t = ((b.x - a.x) * b.tz - (b.z - a.z) * b.tx) / den;
            if (t > 0 && t < 40) p1 = new THREE.Vector3(a.x + a.tx * t, (a.h + b.h) / 2, a.z + a.tz * t);
          }
          const len = p0.distanceTo(p1) + p1.distanceTo(p2);
          if (len < 0.5 || trim === 0) {
            c.e = nx.e; c.dir = nx.dir; c.lane = nlane; c.d = startTrim;
          } else c.turn = { p0, p1, p2, t: 0, len, next: nx.e, ndir: nx.dir, nlane };
        } else {
          const p = this.net.lanePos(c.e, c.dir, c.lane, c.d);
          c.x = p.x; c.z = p.z; c.y = p.h; c.heading = Math.atan2(p.tx, p.tz);
        }
      }
      c.wheel += (c.speed / 0.34) * dt;
      // collision with player car (simple circle push)
      const dx = c.x - player.x, dz = c.z - player.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 9 && Math.abs(player.y - c.y) < 2) {
        const d = Math.sqrt(d2) || 1;
        const nx = dx / d, nz = dz / d;
        const rel = (player.vx - Math.sin(c.heading) * c.speed) * nx + (player.vz - Math.cos(c.heading) * c.speed) * nz;
        if (rel > 0) {
          // player loses some momentum, traffic car is shoved
          const j = rel * 0.55;
          player.vx -= nx * j; player.vz -= nz * j;
          player.impact = Math.max(player.impact, rel);
          player.impactTag = 'car';
          c.crashed = 4 + Math.random() * 3;
          c.vx = Math.sin(c.heading) * c.speed + nx * rel * 1.1;
          c.vz = Math.cos(c.heading) * c.speed + nz * rel * 1.1;
          c.spin = (Math.random() - 0.5) * rel * 0.5;
          c.turn = null;
        }
        const push = 3 - d;
        player.x -= nx * push * 0.5; player.z -= nz * push * 0.5;
      }
    }
    this.render();
  }

  /** ray vs. car boxes (in each car's frame) */
  hitTest(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number): TrafficHit | null {
    let best: TrafficHit | null = null, bt = tMax;
    for (const c of this.cars) {
      if (!c.active) continue;
      const S = this.shapes[c.variant];
      const rx = ox - c.x, rz = oz - c.z;
      // quick reject on the distance along the ray
      const tc = -(rx * dx + rz * dz);
      if (tc < -4 || tc > bt + 4) continue;
      const cs = Math.cos(c.heading), sn = Math.sin(c.heading);
      // local axes: x = (cos, -sin), z = (sin, cos)
      const lx = rx * cs - rz * sn, lz = rx * sn + rz * cs;
      const flipped = Math.abs(c.roll) > 1.2;
      const ly = oy - c.y;
      const ldx = dx * cs - dz * sn, ldz = dx * sn + dz * cs;
      let t0 = 0, t1 = bt;
      const slab = (o: number, d: number, lo: number, hi: number) => {
        if (Math.abs(d) < 1e-8) return o >= lo && o <= hi;
        let a = (lo - o) / d, b = (hi - o) / d;
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        return t0 <= t1;
      };
      if (!slab(lx, ldx, -S.width / 2, S.width / 2) || !slab(lz, ldz, -S.length / 2, S.length / 2) || !slab(ly, dy, S.sill * 0.5, S.roof)) continue;
      // the cabin is shorter than the body: reject the empty space above hood and trunk
      const hy = ly + dy * t0, hz = lz + ldz * t0;
      if (!flipped && hy > S.belt + 0.05 && (hz > S.cabinFront + 0.25 || hz < S.cabinRear - 0.25)) {
        // the ray may still hit the cabin further along; step past the corner and retest once
        continue;
      }
      if (t0 < bt) { bt = t0; best = { car: c, t: t0 }; }
    }
    return best;
  }

  /** shoot a car: (dx, dz) is the bullet direction */
  damage(c: Car, amount: number, dx: number, dz: number) {
    if (c.burnt) return;
    c.panic = COMBAT_CONFIG.panicTime;
    c.hp -= amount;
    if (c.hp <= 0 && c.fuse <= 0) {
      // engine catches fire: the car coasts to a stop and burns, then explodes
      c.fuse = COMBAT_CONFIG.burnTime;
      if (c.crashed <= 0) {
        c.vx = Math.sin(c.heading) * c.speed; c.vz = Math.cos(c.heading) * c.speed;
        c.groundY = c.y;
      }
      c.crashed = 1e4;
      c.vx += dx * 0.5; c.vz += dz * 0.5;
      c.spin += (Math.random() - 0.5) * 0.4;
      c.turn = null;
    }
  }

  /** gunfire nearby: drivers floor it and run lights */
  panic(x: number, z: number, r: number) {
    for (const c of this.cars) if ((c.x - x) ** 2 + (c.z - z) ** 2 < r * r) c.panic = COMBAT_CONFIG.panicTime;
  }

  private explode(c: Car) {
    c.burnt = true; c.hp = 0; c.fuse = 0; c.burnT = 18;
    c.crashed = 40;
    c.vy = 6.5 + Math.random() * 3;
    c.rollV = (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5);
    c.spin += (Math.random() - 0.5) * 2;
    for (const l of [0, 1]) { this.bodies[l][c.variant]!.setColorAt(c.slot, CHARRED); this.details[l][c.variant]!.setColorAt(c.slot, CHARRED_DETAIL); }
    this.colorsDirty = true;
    this.explosions.push({ x: c.x, y: c.y, z: c.z });
  }

  /** explosion shockwave from anywhere: shove and damage nearby cars (chain reactions) */
  blast(x: number, z: number, R: number) {
    for (const o of this.cars) {
      if (!o.active || o.burnt) continue;
      const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz) || 1;
      if (d > R || d < 0.5) continue; // d < 0.5: the exploding car itself
      const k = 1 - d / R;
      if (o.crashed <= 0) { o.crashed = 3; o.vx = Math.sin(o.heading) * o.speed; o.vz = Math.cos(o.heading) * o.speed; o.turn = null; o.groundY = o.y; }
      o.vx += (dx / d) * 9 * k; o.vz += (dz / d) * 9 * k;
      o.spin += (Math.random() - 0.5) * 3 * k;
      this.damage(o, COMBAT_CONFIG.explosionDamage * k, dx / d, dz / d);
      if (o.fuse > 0) o.fuse = Math.min(o.fuse, 0.4 + Math.random() * 0.6);
    }
    this.panic(x, z, COMBAT_CONFIG.panicRadius * 1.5);
  }

  /** nearest drivable traffic car (not wrecked or burning) within range */
  nearest(x: number, z: number, range: number) {
    let best: Car | null = null, bd = range;
    for (const c of this.cars) {
      if (!c.active || c.burnt || c.fuse > 0 || Math.abs(c.roll) > 0.3) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    return best ? { car: best, d: bd } : null;
  }

  /** remove a traffic car because the player has taken it; returns what the player needs to rebuild it */
  take(c: Car): TrafficCarInfo {
    const info = { shape: VARIANTS[c.variant], color: c.color, custom: c.custom, x: c.x, y: c.y, z: c.z, heading: c.heading, speed: c.crashed > 0 ? 0 : c.speed, hp: c.hp };
    this.despawn(c);
    return info;
  }

  /** fire, smoke and smoulder from damaged cars */
  effects(fx: WeaponFX, dt: number) {
    for (const c of this.cars) {
      if (!c.active) continue;
      const S = this.shapes[c.variant];
      const f = S.length * 0.32;
      const hx = c.x + Math.sin(c.heading) * f, hz = c.z + Math.cos(c.heading) * f;
      if (c.fuse > 0) fx.burn(hx, c.y + S.hood, hz, dt, 1);
      else if (c.burnt && c.burnT > 0) fx.burn(c.x, c.y + (Math.abs(c.roll) > 1.2 ? 0.5 : S.belt), c.z, dt, Math.min(1, c.burnT / 8) + 0.3);
      else if (!c.burnt && c.hp < 45) fx.smoulder(hx, c.y + S.hood, hz, dt);
    }
  }

  private axisCache = new Map<number, number[]>();
  private axisOf(node: number, idx: number) {
    let axes = this.axisCache.get(node);
    if (!axes) {
      const n = this.net.nodes[node];
      let ref = 0;
      axes = n.edges.map((ei, i) => {
        const p = this.net.endInfo(this.net.edges[ei], node, n.trim);
        const a = Math.atan2(p.tx, p.tz);
        if (i === 0) ref = a;
        let d = Math.abs(((a - ref) % Math.PI + Math.PI) % Math.PI);
        d = Math.min(d, Math.PI - d);
        return d < Math.PI / 4 ? 0 : 1;
      });
      this.axisCache.set(node, axes);
    }
    return axes[idx] ?? 0;
  }

  private eul = new THREE.Euler();
  /** camera position for choosing each car's level of detail */
  setEye(p: THREE.Vector3) { this.eye.copy(p); }

  private render() {
    const counts = [VARIANTS.map(() => 0), VARIANTS.map(() => 0)];
    const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    // instanced meshes are indexed by slot; we write all slots and hide inactive ones by scale 0
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const l of [0, 1]) for (let v = 0; v < VARIANTS.length; v++) {
      const b = this.bodies[l][v], d = this.details[l][v], wh = this.wheels[l][v];
      if (!b || !d || !wh) continue;
      for (let s = 0; s < SLOTS[v]; s++) {
        b.setMatrixAt(s, hidden); d.setMatrixAt(s, hidden);
        for (let w = 0; w < 4; w++) wh.setMatrixAt(s * 4 + w, hidden);
      }
    }
    const wm = new THREE.Matrix4(), rot = new THREE.Matrix4();
    const near2 = this.nearDist * this.nearDist;
    this.lodCounts[0] = this.lodCounts[1] = 0;
    for (const c of this.cars) {
      if (!c.active) continue;
      const S = this.shapes[c.variant];
      const l = (c.x - this.eye.x) ** 2 + (c.z - this.eye.z) ** 2 < near2 ? 0 : 1;
      this.lodCounts[l]++;
      if (c.roll !== 0) this.q.setFromEuler(this.eul.set(0, c.heading, c.roll, 'YXZ'));
      else this.q.setFromAxisAngle(up, c.heading);
      // lift the body while it rolls so an upside-down car rests on its roof
      this.m.compose(new THREE.Vector3(c.x, c.y + S.roof * 0.5 * (1 - Math.cos(c.roll)) - (c.custom ? 0.03 : 0), c.z), this.q, one);
      this.bodies[l][c.variant]!.setMatrixAt(c.slot, this.m);
      this.details[l][c.variant]!.setMatrixAt(c.slot, this.m);
      let w = 0;
      for (const z of [S.frontAxle, S.rearAxle]) for (const sx of [-1, 1]) {
        wm.makeTranslation(sx * S.track / 2, S.wheelR, z);
        // left wheels: the same wheel turned half a turn, spinning the other way in its own frame
        if (sx < 0) wm.multiply(LEFT_WHEEL);
        rot.makeRotationX(sx < 0 ? -c.wheel : c.wheel);
        wm.multiply(rot);
        wm.premultiply(this.m);
        this.wheels[l][c.variant]!.setMatrixAt(c.slot * 4 + w++, wm);
      }
      counts[l][c.variant] = Math.max(counts[l][c.variant], c.slot + 1);
    }
    const dirty = this.colorsDirty;
    for (const l of [0, 1]) for (let v = 0; v < VARIANTS.length; v++) {
      const n = counts[l][v], b = this.bodies[l][v], d = this.details[l][v], w = this.wheels[l][v];
      if (!b || !d || !w) continue;
      b.count = n; d.count = n; w.count = n * 4;
      // an empty model costs no draw call
      b.visible = d.visible = w.visible = n > 0;
      b.instanceMatrix.needsUpdate = true;
      d.instanceMatrix.needsUpdate = true;
      w.instanceMatrix.needsUpdate = true;
      if (dirty) {
        const ic = b.instanceColor; if (ic) ic.needsUpdate = true;
        const dc = d.instanceColor; if (dc) dc.needsUpdate = true;
      }
    }
    this.colorsDirty = false;
  }
}
