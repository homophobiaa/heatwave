/**
 * Where a car's exhaust gas leaves it, in body space: each model's recipe lists its real tailpipes,
 * so flames and heat come out of the actual outlets - one, two, four or out of the sills.
 */
export interface Outlet {
  x: number; y: number; z: number;
  /** direction the gas leaves in (unit, body space) */
  dx: number; dy: number; dz: number;
  /** bore radius (m) */
  r: number;
}

/** a model whose recipe lists no tailpipes at all: two under the rear valance */
export function fallbackOutlets(halfLength: number, track: number, y = 0.3): Outlet[] {
  return [1, -1].map((s) => ({ x: s * track * 0.28, y, z: -halfLength + 0.08, dx: 0, dy: -0.05, dz: -1, r: 0.04 }));
}
