import * as THREE from 'three';
import { BREAK_CONFIG as B } from '../config';
import type { Col, StaticColliders } from '../physics/Colliders';

/** the built-in kinds, plus any clutter prop listed in BREAK_CONFIG */
export type BreakKind = 'lamp' | 'bin' | 'hydrant' | 'meter' | 'bench' | (string & {});

/** a prop standing in the street, drawn as one instance of a batch */
interface Prop {
  kind: BreakKind;
  x: number; y: number; z: number; ang: number;
  /** the instance (and the lamp's head and light pool) to hide while it is knocked down */
  refs: { mesh: THREE.InstancedMesh; index: number }[];
  matrices: THREE.Matrix4[];
  col?: Col; colY?: [number, number];
  /** time it was knocked down (s), or -1 while standing */
  down: number;
}

/** a knocked-down prop flying, tumbling or lying on the ground */
interface Debris {
  prop: Prop;
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  /** angular velocity (rad/s, world axis) */
  w: THREE.Vector3;
  /** a lamp topples about its base until it has fallen far enough to come loose */
  pinned: boolean;
  t: number;
  rest: number;
  /** hydrant water left (s) */
  spray: number;
}

interface KindSpec { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[]; box: THREE.Box3; corners: THREE.Vector3[]; pool: THREE.Mesh[] }

const CELL = 16;
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _a = new THREE.Vector3();
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Street furniture a car can knock over: lamps topple from their base, bins, hydrants, parking
 * meters and benches are thrown and tumble to rest, hydrants spray water. Standing props stay in
 * their instanced batches; a knocked-down one is hidden there and drawn by a pooled mesh until it
 * respawns, out of sight, a while later.
 */
export class Breakables {
  readonly group = new THREE.Group();
  private grid = new Map<string, Prop[]>();
  private kinds = new Map<BreakKind, KindSpec>();
  private debris: Debris[] = [];
  private down: Prop[] = [];
  private time = 0;
  /** what broke this frame, for sound and effects: kind, where, how hard */
  readonly events: { kind: BreakKind; x: number; y: number; z: number; speed: number }[] = [];
  /** hydrants spraying: where, for the game to draw water */
  readonly sprays: { x: number; y: number; z: number }[] = [];

  constructor(private col: StaticColliders) {}

  /** add a kind of prop: its shared geometry and material, and the instances placed in the world */
  add(kind: BreakKind, geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: { x: number; y: number; z: number; ang: number; ref?: { mesh: THREE.InstancedMesh; index: number }; extra?: { mesh: THREE.InstancedMesh; index: number }[]; col?: Col }[]) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    const box = geo.boundingBox!.clone();
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    // a few meshes made up front (hidden), so their shaders are compiled while the game loads
    const pool: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) pool.push(this.newMesh(geo, mat));
    this.kinds.set(kind, { geo, mat, box, corners, pool });
    for (const it of list) {
      if (!it.ref) continue;
      const refs = [it.ref, ...(it.extra ?? [])];
      const matrices = refs.map((r) => { const m = new THREE.Matrix4(); r.mesh.getMatrixAt(r.index, m); return m; });
      const p: Prop = { kind, x: it.x, y: it.y, z: it.z, ang: it.ang, refs, matrices, col: it.col, colY: it.col ? [it.col.y0, it.col.y1] : undefined, down: -1 };
      const k = this.key(Math.floor(it.x / CELL), Math.floor(it.z / CELL));
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(p);
    }
  }

  private newMesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    m.visible = false;
    m.matrixAutoUpdate = true;
    this.group.add(m);
    return m;
  }

  private key(cx: number, cz: number) { return cx + ',' + cz; }

  /**
   * Knock down every prop the car's box (inflated by how far it moves this frame) touches fast enough.
   * Returns how much of the car's speed the hits took (0..1).
   */
  sweep(x: number, z: number, heading: number, hx: number, hz: number, vx: number, vz: number, dt: number) {
    const speed = Math.hypot(vx, vz);
    if (speed < 1) return 0;
    const ahead = speed * dt * 2 + 0.3;
    const sh = Math.sin(heading), ch = Math.cos(heading);
    const reach = Math.hypot(hx, hz) + ahead + 1;
    let slow = 0;
    for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++)
      for (let cz = Math.floor((z - reach) / CELL); cz <= Math.floor((z + reach) / CELL); cz++) {
        const a = this.grid.get(this.key(cx, cz));
        if (!a) continue;
        for (const p of a) {
          if (p.down >= 0) continue;
          const dx = p.x - x, dz = p.z - z;
          const lx = dx * ch - dz * sh, lz = dx * sh + dz * ch;
          const r = B.radius[p.kind];
          if (Math.abs(lx) > hx + r || Math.abs(lz) > hz + r + ahead) continue;
          if (speed < B.minSpeed[p.kind]) continue;
          this.knock(p, vx, vz, dx, dz, speed);
          slow += B.slow[p.kind];
        }
      }
    return Math.min(0.6, slow);
  }

  /** knock down props around a blast */
  blast(x: number, y: number, z: number, radius: number) {
    for (let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++)
      for (let cz = Math.floor((z - radius) / CELL); cz <= Math.floor((z + radius) / CELL); cz++) {
        const a = this.grid.get(this.key(cx, cz));
        if (!a) continue;
        for (const p of a) {
          if (p.down >= 0) continue;
          const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
          if (d > radius) continue;
          const f = (1 - d / radius) * 14 + 4;
          this.knock(p, (dx / (d || 1)) * f, (dz / (d || 1)) * f, dx, dz, f, y);
        }
      }
  }

  private knock(p: Prop, vx: number, vz: number, dx: number, dz: number, speed: number, blastY?: number) {
    p.down = this.time;
    for (const r of p.refs) { r.mesh.setMatrixAt(r.index, HIDE); r.mesh.instanceMatrix.needsUpdate = true; }
    if (p.col) this.col.disable(p.col);
    this.down.push(p);
    this.events.push({ kind: p.kind, x: p.x, y: p.y + 0.5, z: p.z, speed });
    // the pooled mesh, or the oldest debris when too many are lying about
    const spec = this.kinds.get(p.kind)!;
    let mesh = spec.pool.pop();
    if (!mesh) {
      // too much lying about: the oldest piece of the same kind is cleared away and its mesh reused
      const old = this.debris.length >= B.maxDebris ? this.debris.findIndex((d) => d.prop.kind === p.kind) : -1;
      mesh = old >= 0 ? this.debris.splice(old, 1)[0].mesh : this.newMesh(spec.geo, spec.mat);
    }
    mesh.position.set(p.x, p.y, p.z);
    mesh.quaternion.setFromAxisAngle(_v.set(0, 1, 0), p.ang);
    mesh.visible = true;
    const sp = Math.hypot(vx, vz) || 1;
    const ux = vx / sp, uz = vz / sp;
    const lamp = p.kind === 'lamp';
    // thrown along the car's travel, a little to the side it was struck, and up
    const side = Math.hypot(dx, dz) || 1;
    const k = B.throw[p.kind];
    const v = new THREE.Vector3((ux * 0.8 + (dx / side) * 0.2) * speed * k, lamp ? 0 : (blastY !== undefined ? 0.6 : 0.25) * speed * k + 1.5, (uz * 0.8 + (dz / side) * 0.2) * speed * k);
    // spin about the horizontal axis across the push, plus some tumble
    const axis = _a.set(uz, 0, -ux).normalize();
    const w = axis.clone().multiplyScalar(lamp ? Math.min(2.2, 0.35 + speed * 0.06) : speed * B.spin[p.kind] * (0.7 + Math.random() * 0.6));
    if (!lamp) w.add(new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4));
    this.debris.push({ prop: p, mesh, v, w, pinned: lamp, t: 0, rest: 0, spray: p.kind === 'hydrant' ? B.sprayTime : 0 });
  }

  /** step the debris; bring props back where nobody is looking */
  update(dt: number, ground: (x: number, z: number) => number, cam: THREE.Vector3) {
    this.time += dt;
    this.events.length = 0;
    this.sprays.length = 0;
    const g = 9.8;
    for (const d of this.debris) {
      d.t += dt;
      const m = d.mesh, spec = this.kinds.get(d.prop.kind)!;
      if (d.spray > 0) { d.spray -= dt; this.sprays.push({ x: d.prop.x, y: d.prop.y + 0.15, z: d.prop.z }); }
      if (d.rest > 1.5) continue;
      if (d.pinned) {
        // toppling about the base: gravity's torque grows as it leans
        const tilt = Math.acos(Math.min(1, _v.set(0, 1, 0).applyQuaternion(m.quaternion).y));
        const wl = d.w.length();
        if (wl > 1e-4) d.w.multiplyScalar((wl + dt * 1.6 * Math.sin(Math.max(0.15, tilt))) / wl);
        if (tilt > 1.15) { d.pinned = false; d.v.set(d.w.z, 0, -d.w.x).multiplyScalar(0.6); }
      } else {
        d.v.y -= g * dt;
        m.position.addScaledVector(d.v, dt);
      }
      const wl = d.w.length();
      if (wl > 1e-5) { _q.setFromAxisAngle(_a.copy(d.w).divideScalar(wl), wl * dt); m.quaternion.premultiply(_q); }
      // a toppling lamp turns about its base, so only a loose one meets the ground
      if (d.pinned) continue;
      // rest on the ground: lift by how far the lowest corner went under, bounce and scrub
      m.updateMatrix();
      let low = Infinity;
      for (const c of spec.corners) { _v.copy(c).applyMatrix4(m.matrix); low = Math.min(low, _v.y - ground(_v.x, _v.z)); }
      if (low < 0) {
        m.position.y -= low;
        if (d.v.y < 0) d.v.y *= -0.25;
        d.v.x *= 0.82; d.v.z *= 0.82;
        d.w.multiplyScalar(0.8);
      }
      // settled: stop simulating it
      if (low < 0.05 && d.v.lengthSq() < 0.04 && d.w.lengthSq() < 0.04) d.rest += dt; else d.rest = 0;
    }
    // back to standing after a while, if the spot is out of sight and nothing still lies there
    for (let i = this.down.length - 1; i >= 0; i--) {
      const p = this.down[i];
      if (this.time - p.down < B.respawn) continue;
      if (Math.hypot(p.x - cam.x, p.z - cam.z) < B.respawnDistance) continue;
      this.down.splice(i, 1);
      p.down = -1;
      p.refs.forEach((r, j) => { r.mesh.setMatrixAt(r.index, p.matrices[j]); r.mesh.instanceMatrix.needsUpdate = true; });
      if (p.col && p.colY) { p.col.y0 = p.colY[0]; p.col.y1 = p.colY[1]; }
      const di = this.debris.findIndex((d) => d.prop === p);
      if (di >= 0) {
        const d = this.debris.splice(di, 1)[0];
        d.mesh.visible = false;
        this.kinds.get(p.kind)!.pool.push(d.mesh);
      }
    }
  }
}
