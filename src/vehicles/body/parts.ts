import * as THREE from 'three';
import type { GeoBuilder } from '../../utils/GeoBuilder';
import type { Kit } from './Kit';
import type { Proj, V2 } from './Body';
import { addOutlet } from '../exhaustOutlets';

/** shared 3D parts for authored bodies (mirrors, exhaust tips, fins) */

const M = () => new THREE.Matrix4();

/** an exhaust tip pushed out of the rear surface: outer shell, rolled lip, dark bore */
export function exhaustTip(k: Kit, x: number, y: number, r: number, len = 0.06, shape: 'round' | 'oval' = 'round', ry = r, tint = 0xffffff) {
  const hi = k.hi;
  const at = k.at('rear', x, y);
  const z = at.p.z;
  const seg = hi ? 20 : 8;
  const sc = shape === 'oval' ? ry / r : 1;
  const C = k.L.chrome, T = k.L.trim;
  const tube = new THREE.CylinderGeometry(r, r, len, seg, 1, true).rotateX(Math.PI / 2);
  const m = M().makeTranslation(x, y, z - len / 2 + 0.01).multiply(M().makeScale(1, sc, 1));
  C.setColor(k.tipTint ?? tint);
  C.geometry(tube, m);
  C.geometry(new THREE.TorusGeometry(r - 0.004, 0.006, 5, seg), M().makeTranslation(x, y, z - len + 0.012).multiply(M().makeScale(1, sc, 1)));
  T.setColor(0x050505);
  T.geometry(new THREE.CircleGeometry(r - 0.006, seg).rotateY(Math.PI), M().makeTranslation(x, y, z - len + 0.03).multiply(M().makeScale(1, sc, 1)));
  addOutlet({ x, y, z: z - len + 0.01, dx: 0, dy: 0, dz: -1, r: Math.min(r, ry) });
}

/**
 * Door mirror: an aero housing on a stalk from the door top. (x, y, z) is the housing centre on
 * the right side; mirrored for the left.
 */
export function mirrors(k: Kit, x: number, y: number, z: number, o: { len?: number; h?: number; w?: number; stalk?: number; painted?: boolean; twin?: boolean } = {}) {
  const len = o.len ?? 0.2, h = o.h ?? 0.1, w = o.w ?? 0.075;
  const B = o.painted ? k.L.body : k.L.trim;
  if (!o.painted) B.setColor(0x0d0e10);
  const seg = k.hi ? 14 : 7;
  for (const s of [1, -1]) {
    // housing: a squashed sphere, flatter at the back where the glass is
    const g = new THREE.SphereGeometry(0.5, seg, Math.max(5, seg - 4));
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * 0.35);
    g.computeVertexNormals();
    B.geometry(g, M().makeTranslation(s * x, y, z).multiply(M().makeRotationY(s * 0.08)).multiply(M().makeScale(len, h, w * 2)));
    // glass
    k.L.glass.geometry(new THREE.CircleGeometry(0.5, seg).rotateY(Math.PI), M().makeTranslation(s * x, y, z - w * 0.33).multiply(M().makeScale(len * 0.9, h * 0.82, 1)));
    // stalk(s) to the door
    const inner = s * (k.b.sideX(z, y - h * 0.3) - 0.01);
    const stalks = o.twin ? [-0.025, 0.035] : [0];
    for (const dz of stalks) {
      const sx = (s * x - s * len * 0.35 + inner) / 2, sl = Math.abs(s * x - s * len * 0.35 - inner) + 0.02;
      k.L.trim.setColor(0x0d0e10);
      k.L.trim.geometry(new THREE.BoxGeometry(sl, o.stalk ?? 0.018, 0.035), M().makeTranslation(sx, y - h * 0.3, z + dz));
    }
  }
}

/** a thin fin standing off a surface along a line (diffuser strakes, canards) */
export function fin(B: GeoBuilder, a: THREE.Vector3, b: THREE.Vector3, up: THREE.Vector3, h: number, t = 0.008) {
  const d = b.clone().sub(a), len = d.length();
  const mid = a.clone().add(b).multiplyScalar(0.5).addScaledVector(up, h / 2);
  const x = d.clone().normalize(), y = up.clone().normalize(), z = new THREE.Vector3().crossVectors(x, y).normalize();
  const m = M().makeBasis(x, y, z).setPosition(mid);
  B.geometry(new THREE.BoxGeometry(len, h, t), m);
}

/** horizontal slats across an opening (grille bars), drawn as thin projected strips */
export function slats(k: Kit, B: GeoBuilder, proj: Proj, u0: number, u1: number, v0: number, v1: number, n: number, w: number, off: number, clip?: V2[]) {
  for (let i = 0; i < n; i++) {
    const v = v0 + ((v1 - v0) * (i + 0.5)) / n;
    let a = u0, b = u1;
    if (clip) {
      // shrink to the clip outline at this height
      const xs: number[] = [];
      for (let p = 0, q = clip.length - 1; p < clip.length; q = p++) {
        const [x0, y0] = clip[q], [x1, y1] = clip[p];
        if ((y0 - v) * (y1 - v) <= 0 && y0 !== y1) xs.push(x0 + ((x1 - x0) * (v - y0)) / (y1 - y0));
      }
      if (xs.length < 2) continue;
      a = Math.min(...xs) + 0.006; b = Math.max(...xs) - 0.006;
    }
    k.boss(B, proj, [[a, v - w / 2], [b, v - w / 2], [b, v + w / 2], [a, v + w / 2]], off);
  }
}
