import * as THREE from 'three';
import { CarVisual, authoredBody } from '../vehicles/CarModel';
import { VEHICLES } from '../vehicles/Vehicles';

/**
 * Interior fit check: every vertex of each car's cabin and steering wheel must lie inside its
 * body (under the roof and glass, inside the sides, inboard of the wheel-well liners).
 * Returns the cars with vertices outside, the worst overshoot (m) and where it is.
 */
export function interiorTest(ids: string[] = VEHICLES.map((d) => d.id), tol = 0.005) {
  const v3 = new THREE.Vector3();
  const rows: { id: string; bad: number; of: number; worst: number; at?: number[]; kind?: string }[] = [];
  for (const id of ids) {
    const v = new CarVisual(id, 0xffffff, 1.4);
    const S = v.shape, b = authoredBody(S);
    if (!b || !v.interior || !v.steeringWheel) continue;
    v.steeringWheel.updateMatrix();
    const liner = S.track / 2 - 0.15;
    let bad = 0, of = 0, worst = 0, at: number[] | undefined, kind: string | undefined;
    for (const [geo, m] of [[v.interior.geometry, null], [(v.steeringWheel.children[0] as THREE.Mesh).geometry, v.steeringWheel.matrix]] as [THREE.BufferGeometry, THREE.Matrix4 | null][]) {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v3.fromBufferAttribute(p, i);
        if (m) v3.applyMatrix4(m);
        of++;
        const top = v3.y - b.topY(v3.x, v3.z);
        // under a wheel arch's ceiling the side is cut away: the well's liner is the limit there
        const side = v3.y < b.archY(v3.z) + 0.03 ? Math.abs(v3.x) - Math.min(liner, b.keys(v3.z)[3][0]) : Math.abs(v3.x) - b.sideX(v3.z, v3.y);
        const d = Math.max(top, side);
        if (d > tol) {
          bad++;
          if (d > worst) { worst = d; at = [v3.x, v3.y, v3.z].map((q) => +q.toFixed(2)); kind = top > side ? 'roof/glass' : 'side/arch'; }
        }
      }
    }
    rows.push({ id, bad, of, worst: +worst.toFixed(3), at, kind });
    v.root.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) mm.geometry.dispose(); });
  }
  return { pass: rows.every((r) => r.bad === 0), failing: rows.filter((r) => r.bad > 0), checked: rows.length };
}
