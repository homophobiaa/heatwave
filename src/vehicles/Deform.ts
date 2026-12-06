import * as THREE from 'three';
import { DEFORM_CONFIG as D } from '../config';
import type { CarVisual } from './CarModel';

/** one hit, in body space: where, which way the metal was pushed (unit), how deep and how wide */
export interface Dent { x: number; y: number; z: number; dx: number; dy: number; dz: number; depth: number; radius: number; seed: number }

interface Slot {
  mesh: THREE.Mesh;
  /** the shared geometry the body was built with; put back on repair */
  orig: THREE.BufferGeometry;
  geo: THREE.BufferGeometry;
  p0: Float32Array;
  /** body space to this mesh's space */
  toMesh: THREE.Matrix4;
  rot: THREE.Matrix3;
}

/** per visual: the cloned geometries being bent and how many of the car's dents are already in them */
const bent = new WeakMap<CarVisual, { slots: Slot[]; applied: number }>();

/** the meshes that make up the car: body, glass, trim, lights, the opening panels and the cabin behind them (not the wheel, first-person cockpit or flames) */
function shellMeshes(v: CarVisual) {
  const out: THREE.Mesh[] = [];
  const take = (o: THREE.Object3D) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    if (Array.isArray(m.material) || mat.blending === THREE.AdditiveBlending || mat.side === THREE.BackSide) return;
    const pos = m.geometry.getAttribute('position');
    if (!pos || (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return;
    out.push(m);
  };
  // everything bolted to the body, nested parts (aero, panels, exhaust) and the cabin included (a door
  // pushed in must push its door card too, or the card shows through), but not the first-person
  // cockpit or the steering wheel
  const walk = (o: THREE.Object3D) => {
    if (o === v.steeringWheel || o.name === 'cockpit') return;
    take(o);
    for (const c of o.children) walk(c);
  };
  for (const c of v.body.children) walk(c);
  return out;
}

function prepare(v: CarVisual) {
  let b = bent.get(v);
  if (b) return b;
  v.body.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(v.body.matrixWorld).invert();
  const slots: Slot[] = [];
  for (const mesh of shellMeshes(v)) {
    const orig = mesh.geometry;
    // the body's geometry is shared with every car of the model: bend a private copy of its
    // positions and normals, and keep sharing the rest (index, colours, uvs stay on the GPU once)
    const geo = new THREE.BufferGeometry();
    geo.setIndex(orig.index);
    for (const [name, at] of Object.entries(orig.attributes)) geo.setAttribute(name, name === 'position' || name === 'normal' ? (at as THREE.BufferAttribute).clone() : at);
    for (const gr of orig.groups) geo.addGroup(gr.start, gr.count, gr.materialIndex);
    geo.drawRange = { ...orig.drawRange };
    mesh.geometry = geo;
    const toBody = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    const toMesh = toBody.clone().invert();
    slots.push({ mesh, orig, geo, p0: (geo.getAttribute('position').array as Float32Array).slice(), toMesh, rot: new THREE.Matrix3().setFromMatrix4(toMesh) });
  }
  b = { slots, applied: 0 };
  bent.set(v, b);
  return b;
}

const c = new THREE.Vector3(), d = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), g = new THREE.Vector3(), n = new THREE.Vector3();

/** a cheap smooth value noise for crumples, fixed per dent by its seed */
const crumple = (x: number, y: number, z: number, s: number) =>
  0.5 + 0.5 * Math.sin(x * 13.7 + s) * Math.sin(y * 9.1 - s * 1.7) * Math.sin(z * 11.3 + s * 0.6) + 0.25 * Math.sin(x * 31 + z * 27 + s);

function press(slot: Slot, dent: Dent) {
  c.set(dent.x, dent.y, dent.z).applyMatrix4(slot.toMesh);
  d.set(dent.dx, dent.dy, dent.dz).applyMatrix3(slot.rot).normalize();
  const pos = slot.geo.getAttribute('position') as THREE.BufferAttribute;
  const nrm = slot.geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const P = pos.array as Float32Array, N = nrm?.array as Float32Array | undefined, P0 = slot.p0;
  const R = dent.radius, Rv = R * D.tall, A = dent.depth;
  let touched = false;
  for (let i = 0; i < pos.count; i++) {
    const o = i * 3;
    // the falloff is an ellipsoid: dents spread further up and down a panel than they run along it
    const ex = (P[o] - c.x) / R, ey = (P[o + 1] - c.y) / Rv, ez = (P[o + 2] - c.z) / R;
    const r2 = ex * ex + ey * ey + ez * ez;
    if (r2 >= 1) continue;
    touched = true;
    const w = 1 - r2;
    const k = 0.55 + 0.9 * crumple(P0[o], P0[o + 1], P0[o + 2], dent.seed);
    const s = A * w * w * k;
    p.set(P[o] + d.x * s, P[o + 1] + d.y * s, P[o + 2] + d.z * s);
    // never further than the cap from where the panel was built
    q.set(p.x - P0[o], p.y - P0[o + 1], p.z - P0[o + 2]);
    if (q.lengthSq() > D.cap * D.cap) q.setLength(D.cap);
    P[o] = P0[o] + q.x; P[o + 1] = P0[o + 1] + q.y; P[o + 2] = P0[o + 2] + q.z;
    if (N) {
      // tilt the normal by the slope of the dent across the surface, so the dent catches the light
      const gs = -4 * w * A * k;
      g.set((gs * ex) / R, (gs * ey) / Rv, (gs * ez) / R);
      n.set(N[o], N[o + 1], N[o + 2]);
      const gn = g.dot(n), dn = d.dot(n);
      g.addScaledVector(n, -gn);
      n.addScaledVector(g, -dn).normalize();
      N[o] = n.x; N[o + 1] = n.y; N[o + 2] = n.z;
    }
  }
  if (!touched) return;
  pos.needsUpdate = true;
  if (nrm) nrm.needsUpdate = true;
  slot.geo.computeBoundingSphere();
}

/**
 * A hit on a car at a world point. `nx, nz` is the way the car was pushed (out of what it hit),
 * `speed` the closing speed (m/s). Returns the dent, or null when the hit was too soft to bend metal.
 */
export function dentFromHit(v: CarVisual, x: number, z: number, nx: number, nz: number, speed: number, heading: number, y?: number): Dent | null {
  const over = speed - D.minSpeed;
  if (over <= 0) return null;
  const sh = Math.sin(heading), ch = Math.cos(heading);
  const root = v.body.parent ?? v.body;
  const wx = x - root.position.x, wz = z - root.position.z;
  // world to body space (body +z is the car's forward, (sin h, cos h))
  const lx = wx * ch - wz * sh, lz = wx * sh + wz * ch;
  const dx = nx * ch - nz * sh, dz = nx * sh + nz * ch;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: lx, y: y ?? D.height, z: lz,
    dx: dx / len, dy: -0.12, dz: dz / len,
    depth: Math.min(D.maxDepth, over * D.depthPerMs),
    radius: Math.min(D.maxRadius, D.radius + over * D.radiusPerMs),
    seed: Math.random() * 100,
  };
}

/** bend the visual by every dent in the list it has not taken yet (also after the visual is rebuilt) */
export function applyDents(v: CarVisual, dents: Dent[]) {
  if (!dents.length) return;
  const b = prepare(v);
  for (; b.applied < dents.length; b.applied++) for (const s of b.slots) press(s, dents[b.applied]);
}

/** straighten the body: the shared geometry goes back and the bent copies are dropped */
export function repairDents(v: CarVisual) {
  const b = bent.get(v);
  if (!b) return;
  for (const s of b.slots) { s.mesh.geometry = s.orig; s.geo.dispose(); }
  bent.delete(v);
}

/** how damaged a body looks, 0 (straight) .. 1 (badly crumpled) */
export const dentAmount = (dents: Dent[]) => Math.min(1, dents.reduce((a, t) => a + t.depth * t.radius, 0) / D.wrecked);
