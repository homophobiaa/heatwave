import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { RNG } from '../utils/math';
import { RoadNetwork, SIDEWALK_Y, type SurfaceInfo } from './roads/RoadNetwork';
import { KINDS, type RoadEdge } from './roads/roadTypes';
import { shoreEast, terrainHeight, landSD } from './geo';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { COMBAT_CONFIG } from '../config';

const SHIRTS = [0xffffff, 0xff5c8a, 0x2ec4b6, 0xffbe3d, 0x6a5cff, 0xff7f50, 0x1d3557, 0xe9c46a, 0xf4a261, 0x90be6d, 0x111111, 0xf1faee];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0xa86b3c];

function personGeo() {
  // tinted part (shirt) and untinted part (skin, legs, hair) share one origin at the feet
  const shirt = new GeoBuilder();
  shirt.setColor(0xffffff);
  shirt.box(0, 1.17, 0, 0.42, 0.56, 0.24);
  shirt.box(-0.26, 1.18, 0, 0.1, 0.48, 0.12);
  shirt.box(0.26, 1.18, 0, 0.1, 0.48, 0.12);
  const rest = new GeoBuilder();
  rest.setColor(0x2b2f3a);
  rest.box(-0.1, 0.45, 0, 0.15, 0.9, 0.17);
  rest.box(0.1, 0.45, 0, 0.15, 0.9, 0.17);
  rest.setColor(0xffffff); // skin, tinted per-skin mesh
  return { shirt: shirt.build(), rest: rest.build() };
}
function headGeo() {
  const b = new GeoBuilder();
  b.setColor(0xffffff);
  b.geometry(new THREE.IcosahedronGeometry(0.13, 1), new THREE.Matrix4().makeTranslation(0, 1.62, 0));
  b.box(-0.26, 0.9, 0, 0.08, 0.12, 0.09);
  b.box(0.26, 0.9, 0, 0.08, 0.12, 0.09);
  return b.build();
}

interface Ped {
  e: RoadEdge; s: number; off: number; dir: number; speed: number; phase: number;
  x: number; y: number; z: number; ang: number;
  flee: number; fvx: number; fvz: number;
  standing: boolean;
  /** knocked down: seconds left lying, fall progress 0..1, knocked position and slide velocity */
  down: number; fall: number; kx: number; kz: number; ky: number; kvx: number; kvz: number;
  /** running away from a threat */
  panic: number;
}

/** Pedestrians walking the sidewalks + people on the beach, and seagulls */
export class Life {
  group = new THREE.Group();
  private peds: Ped[] = [];
  private shirt!: THREE.InstancedMesh;
  private legs!: THREE.InstancedMesh;
  private heads!: THREE.InstancedMesh;
  private birds!: THREE.InstancedMesh;
  private birdState: { cx: number; cz: number; r: number; h: number; sp: number; ph: number }[] = [];
  private rng = new RNG(808);

  constructor(private net: RoadNetwork) {}

  build(count = 950) {
    const r = this.rng;
    // sidewalk walkers on busy streets
    const busy = this.net.edges.filter((e) => !e.elevated && KINDS[e.kind].sidewalk >= 3.5 && (e.kind === 'oceandrive' || e.kind === 'avenue' || e.kind === 'boulevard' || e.kind === 'street'));
    const weights = busy.map((e) => e.length * (e.kind === 'oceandrive' ? 9 : e.pts[0].x > 300 ? 2.5 : 1));
    const total = weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < count; i++) {
      let pick = r.next() * total, e = busy[0];
      for (let k = 0; k < busy.length; k++) { pick -= weights[k]; if (pick <= 0) { e = busy[k]; break; } }
      const k = KINDS[e.kind];
      const side = r.pick([-1, 1]);
      const off = side * (e.halfW + 0.8 + r.next() * (k.sidewalk - 1.6));
      this.peds.push({ e, s: r.range(0, e.length), off, dir: r.pick([-1, 1]), speed: r.range(1.1, 1.7), phase: r.range(0, 10), x: 0, y: 0, z: 0, ang: 0, flee: 0, fvx: 0, fvz: 0, standing: r.chance(0.12), down: 0, fall: 0, kx: 0, kz: 0, ky: 0, kvx: 0, kvz: 0, panic: 0 });
    }
    // beach-goers (static, standing or lying)
    const beach: { x: number; z: number; ang: number; lying: boolean }[] = [];
    for (let i = 0; i < 420; i++) {
      const z = r.range(-1150, 1150);
      const x = shoreEast(z) - r.range(8, 120);
      if (landSD(x, z) < -0.5) continue;
      beach.push({ x, z, ang: r.range(0, 6.28), lying: r.chance(0.45) });
    }
    const n = this.peds.length + beach.length;
    const pg = personGeo();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.shirt = new THREE.InstancedMesh(pg.shirt, mat, n);
    this.legs = new THREE.InstancedMesh(pg.rest, mat, n);
    this.heads = new THREE.InstancedMesh(headGeo(), mat, n);
    for (let i = 0; i < n; i++) {
      this.shirt.setColorAt(i, new THREE.Color(r.pick(SHIRTS)));
      this.heads.setColorAt(i, new THREE.Color(r.pick(SKIN)));
      this.legs.setColorAt(i, new THREE.Color(r.pick([0x2b2f3a, 0x3d5a80, 0xe8e2d0, 0x111111, 0x8d99ae, 0xffffff])).multiplyScalar(3.2));
    }
    // beach people at the end of the buffers, set once
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    beach.forEach((b, j) => {
      const i = this.peds.length + j;
      const y = Math.max(terrainHeight(b.x, b.z), -0.2);
      if (b.lying) q.setFromEuler(new THREE.Euler(-Math.PI / 2, b.ang, 0, 'YXZ'));
      else q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.ang);
      m.compose(new THREE.Vector3(b.x, y + (b.lying ? 0.15 : 0), b.z), q, one);
      for (const im of [this.shirt, this.legs, this.heads]) im.setMatrixAt(i, m);
    });
    for (const im of [this.shirt, this.legs, this.heads]) { im.castShadow = true; im.frustumCulled = false; this.group.add(im); }
    this.buildTowels(beach);
    this.buildBirds();
    return this;
  }

  private buildTowels(beach: { x: number; z: number; ang: number; lying: boolean }[]) {
    const geo = new THREE.BoxGeometry(0.9, 0.02, 1.9);
    const list = beach.filter((b) => b.lying);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.95 }), list.length);
    const m = new THREE.Matrix4();
    list.forEach((b, i) => {
      m.makeRotationY(b.ang).setPosition(b.x, Math.max(terrainHeight(b.x, b.z), -0.2) + 0.02, b.z);
      im.setMatrixAt(i, m);
      im.setColorAt(i, new THREE.Color(this.rng.pick([0xff5c8a, 0x2ec4b6, 0xffbe3d, 0x6a5cff, 0xffffff, 0xff7f50, 0x3a86ff])));
    });
    im.receiveShadow = true;
    this.group.add(im);
  }

  private buildBirds() {
    const g = new THREE.BufferGeometry();
    // simple gull: two wings + body
    const v = [0, 0, 0.35, -1.0, 0.08, -0.05, 0, 0, -0.25, 0, 0, 0.35, 0, 0, -0.25, 1.0, 0.08, -0.05];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ color: 0xf4f1ea, side: THREE.DoubleSide, fog: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = GLOBAL_UNIFORMS.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.21;
          transformed.y += abs(position.x) * sin(uTime * 7.0 + ph) * 0.55;`);
    };
    const n = 60;
    this.birds = new THREE.InstancedMesh(g, mat, n);
    this.birds.frustumCulled = false;
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const flock = i % 5;
      const centres = [[780, -300], [780, 500], [150, -100], [-200, -1000], [850, 1050]];
      this.birdState.push({ cx: centres[flock][0] + r.range(-30, 30), cz: centres[flock][1] + r.range(-30, 30), r: r.range(25, 70), h: r.range(18, 40), sp: r.range(0.12, 0.25) * r.pick([-1, 1]), ph: r.range(0, 6.28) });
    }
    this.group.add(this.birds);
  }

  private surf: SurfaceInfo = { h: 0, type: 'road', edge: -1 };

  /** run along the sidewalk away from (x, z) */
  private fleeFrom(p: Ped, x: number, z: number) {
    const pt = this.net.pointAt(p.e, p.s);
    p.dir = (p.x - x) * pt.tx + (p.z - z) * pt.tz >= 0 ? 1 : -1;
  }

  /** knock pedestrian i over, pushed along (dx, dz) */
  knock(i: number, dx: number, dz: number, force: number, time = COMBAT_CONFIG.pedKnockdown) {
    const p = this.peds[i];
    if (p.down <= 0 && p.fall <= 0) {
      p.kx = p.x; p.kz = p.z; p.ky = p.y;
      p.ang = Math.atan2(-dx, -dz); // face the hit, fall away from it
    }
    p.flee = 0;
    p.down = Math.max(p.down, time);
    p.kvx += dx * force; p.kvz += dz * force;
  }

  /**
   * Ray test against walking pedestrians (vertical cylinders; lying bodies as a low sphere).
   * Returns the nearest hit within tMax.
   */
  hitTest(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number) {
    let best = tMax, hit = -1;
    const a = dx * dx + dz * dz;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      const fx = ox - p.x, fz = oz - p.z;
      // quick reject: closest approach in plan view
      const tc = -(fx * dx + fz * dz) / (a || 1);
      if (tc < -1 || tc > best + 1) continue;
      if (p.fall > 0.5) {
        // lying: sphere around the torso, behind the feet
        const cx = p.x - Math.sin(p.ang) * 0.8, cz = p.z - Math.cos(p.ang) * 0.8, cy = p.y + 0.2;
        const gx = ox - cx, gy = oy - cy, gz = oz - cz;
        const b = gx * dx + gy * dy + gz * dz, c = gx * gx + gy * gy + gz * gz - 0.36;
        const disc = b * b - c;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t > 0 && t < best) { best = t; hit = i; }
        continue;
      }
      const R = 0.3;
      const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - R * R;
      const disc = b * b - 4 * a * c;
      if (disc < 0 || a < 1e-8) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0 || t > best) continue;
      const y = oy + dy * t;
      if (y < p.y || y > p.y + 1.8) continue;
      best = t; hit = i;
    }
    return hit >= 0 ? { i: hit, t: best } : null;
  }

  /** gunfire or an explosion nearby: people run away */
  panic(x: number, z: number, r: number) {
    for (const p of this.peds) {
      if (p.down > 0) continue;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > r * r) continue;
      if (p.panic <= 0) this.fleeFrom(p, x, z);
      p.panic = COMBAT_CONFIG.panicTime;
    }
  }

  /** explosion: knock down everyone close, scare everyone around */
  blast(x: number, z: number, r: number) {
    this.peds.forEach((p, i) => {
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      if (d < r) this.knock(i, dx / (d || 1), dz / (d || 1), 9 * (1 - d / r) + 2);
    });
    this.panic(x, z, r * 5);
  }

  /** pedestrians simulated and drawn in full near the player this frame / all pedestrians */
  nearCount = 0;
  get total() { return this.peds.length; }

  update(dt: number, px: number, pz: number, speed: number, t: number) {
    this.nearCount = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      const dxp = p.x - px, dzp = p.z - pz;
      const d2 = dxp * dxp + dzp * dzp;
      if (d2 > 260 * 260 && p.flee <= 0) {
        // far away: cheap update, hide, forget any knock-down
        p.down = 0; p.fall = 0; p.panic = 0;
        p.s += p.dir * p.speed * dt;
        if (p.s < 0 || p.s > p.e.length) { p.dir *= -1; p.s = Math.max(0, Math.min(p.e.length, p.s)); }
        m.makeScale(0, 0, 0);
        this.shirt.setMatrixAt(i, m); this.legs.setMatrixAt(i, m); this.heads.setMatrixAt(i, m);
        const pt = this.net.pointAt(p.e, p.s);
        p.x = pt.x - pt.tz * p.off; p.z = pt.z + pt.tx * p.off;
        continue;
      }
      this.nearCount++;
      let bob = 0, tilt = 0;
      if (p.down > 0 || p.fall > 0) {
        // knocked down: topple backwards, slide, lie still, then get up and run
        if (p.down > 0) {
          p.down -= dt;
          p.fall = Math.min(1, p.fall + dt * 4.5);
          const sp = Math.hypot(p.kvx, p.kvz);
          if (sp > 0.05) {
            p.kx += p.kvx * dt; p.kz += p.kvz * dt;
            const f = Math.max(0, 1 - dt * 5);
            p.kvx *= f; p.kvz *= f;
            p.ky = this.net.surfaceAt(p.kx, p.kz, p.ky + 0.4, this.surf).h;
          }
          if (p.down <= 0) { p.panic = COMBAT_CONFIG.panicTime; this.fleeFrom(p, px, pz); }
        } else p.fall = Math.max(0, p.fall - dt * 1.8);
        // ease the fall (fast start, settle) and blend back to the path while getting up
        const f = p.fall, e = 1 - (1 - f) * (1 - f);
        tilt = e * Math.PI / 2;
        const pt = this.net.pointAt(p.e, p.s);
        const pathX = pt.x - pt.tz * p.off, pathZ = pt.z + pt.tx * p.off, pathY = pt.h + SIDEWALK_Y;
        const w = p.down > 0 ? 1 : f;
        p.x = pathX + (p.kx - pathX) * w; p.z = pathZ + (p.kz - pathZ) * w; p.y = pathY + (p.ky - pathY) * w;
        if (p.down <= 0 && p.fall <= 0) p.flee = 0;
      } else if (p.flee > 0) {
        // diving out of the way
        p.flee -= dt;
        p.x += p.fvx * dt; p.z += p.fvz * dt;
        p.fvx *= 1 - dt * 2; p.fvz *= 1 - dt * 2;
        p.ang = Math.atan2(p.fvx, p.fvz);
        bob = Math.abs(Math.sin(t * 16 + p.phase)) * 0.12;
        if (p.flee <= 0) { // return to path
          const pt = this.net.pointAt(p.e, p.s);
          p.x = pt.x - pt.tz * p.off; p.z = pt.z + pt.tx * p.off;
        }
      } else {
        const running = p.panic > 0;
        if (running) p.panic -= dt;
        if (!p.standing || running) {
          p.s += p.dir * (running ? 5.2 : p.speed) * dt;
          if (p.s < 0 || p.s > p.e.length) { p.dir *= -1; p.s = Math.max(0, Math.min(p.e.length, p.s)); }
        }
        const pt = this.net.pointAt(p.e, p.s);
        p.x = pt.x - pt.tz * p.off; p.z = pt.z + pt.tx * p.off;
        p.y = pt.h + SIDEWALK_Y;
        p.ang = Math.atan2(pt.tx * p.dir, pt.tz * p.dir) + (p.standing && !running ? 1.2 : 0);
        bob = running ? Math.abs(Math.sin(t * 15 + p.phase)) * 0.1 : p.standing ? 0 : Math.abs(Math.sin(t * 6 * p.speed + p.phase)) * 0.05;
        // react to the player car
        if (d2 < 49 && speed > 2.5) {
          const d = Math.sqrt(d2) || 1;
          if (d2 < 3.2 && speed > 7) this.knock(i, dxp / d, dzp / d, Math.min(6, speed * 0.4), 3.5);
          else { p.flee = 1.1; p.fvx = (dxp / d) * 5.5; p.fvz = (dzp / d) * 5.5; }
        }
      }
      q.setFromEuler(new THREE.Euler(tilt ? -tilt : 0, p.ang, 0, 'YXZ'));
      pos.set(p.x, p.y + bob + (tilt ? 0.15 : 0), p.z);
      m.compose(pos, q, one);
      this.shirt.setMatrixAt(i, m); this.legs.setMatrixAt(i, m); this.heads.setMatrixAt(i, m);
    }
    for (const im of [this.shirt, this.legs, this.heads]) im.instanceMatrix.needsUpdate = true;
    // birds
    this.birdState.forEach((b, i) => {
      const a = t * b.sp + b.ph;
      const x = b.cx + Math.cos(a) * b.r, z = b.cz + Math.sin(a) * b.r;
      const y = b.h + Math.sin(t * 0.7 + b.ph) * 3;
      const heading = Math.atan2(-Math.sin(a) * Math.sign(b.sp), Math.cos(a) * Math.sign(b.sp));
      q.setFromAxisAngle(up, heading);
      m.compose(pos.set(x, y, z), q, one);
      this.birds.setMatrixAt(i, m);
    });
    this.birds.instanceMatrix.needsUpdate = true;
  }
}
