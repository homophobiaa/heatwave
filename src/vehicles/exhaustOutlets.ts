/**
 * Where a car's exhaust gas leaves it: recorded by the parts that build tailpipes (authored tips,
 * garage tips, side exits) while a body is built, in body space, so flames and heat come out of
 * the actual outlets - one, two, four or out of the sills.
 */
export interface Outlet {
  x: number; y: number; z: number;
  /** direction the gas leaves in (unit, body space) */
  dx: number; dy: number; dz: number;
  /** bore radius (m) */
  r: number;
}

let sink: Outlet[] | null = null;

/** run a body build and collect the outlets its parts record */
export function collectOutlets<T>(build: () => T): { result: T; outlets: Outlet[] } {
  const prev = sink, list: Outlet[] = [];
  sink = list;
  try { return { result: build(), outlets: list }; } finally { sink = prev; }
}

/** called by the parts that build a tailpipe */
export function addOutlet(o: Outlet) { sink?.push(o); }

/** a car whose body records no tailpipe (hidden under the bumper): two under the rear valance */
export function fallbackOutlets(halfLength: number, track: number, y = 0.3): Outlet[] {
  return [1, -1].map((s) => ({ x: s * track * 0.28, y, z: -halfLength + 0.08, dx: 0, dy: -0.05, dz: -1, r: 0.04 }));
}
