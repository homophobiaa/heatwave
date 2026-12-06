import { RoadNetwork } from './roads/RoadNetwork';
import { KINDS } from './roads/roadTypes';
import { landSD, MARINA } from './geo';
import type { StaticColliders } from '../physics/Colliders';

/** a building plot facing a road: centre, ground height, facing angle (local +z points at the road) */
export interface Plot {
  x: number; z: number; y: number; ang: number;
  /** distance from the requested spot */
  d: number;
}

export interface PlotSpec {
  /** footprint along the road and away from it (m) */
  width: number;
  depth: number;
  /** gap between the back of the sidewalk and the front of the footprint (m) */
  setback: number;
  /** search radius around the requested spot (m) */
  radius: number;
  /** a driveway from the kerb to the footprint that must be clear: its width and offset along the road */
  drive?: { width: number; offset: number };
}

const ROAD_KINDS = ['street', 'local', 'avenue', 'oceandrive', 'boulevard'];

/**
 * Finds the free roadside plot closest to (tx, tz) for a building that faces the road, clear of
 * water, roads, sidewalks, the marina and existing colliders. Shared by garages and dealerships,
 * which claim their plots before the city's buildings are placed.
 */
export function findPlot(net: RoadNetwork, colliders: StaticColliders, tx: number, tz: number, P: PlotSpec): (Plot & { drive?: { x: number; z: number; len: number } }) | null {
  let best: (Plot & { drive?: { x: number; z: number; len: number } }) | null = null;
  const tmp: unknown[] = [];
  for (const e of net.edges) {
    if (e.elevated || !ROAD_KINDS.includes(e.kind)) continue;
    const k = KINDS[e.kind];
    const tA = net.nodes[e.a].trim + 6, tB = net.nodes[e.b].trim + 6;
    for (let s = tA + P.width / 2; s < e.length - tB - P.width / 2; s += 4) {
      const pc = net.pointAt(e, s);
      if (Math.hypot(pc.x - tx, pc.z - tz) > P.radius) continue;
      for (const side of [-1, 1]) {
        const nx = -pc.tz * side, nz = pc.tx * side;
        const off = e.halfW + k.sidewalk + P.setback + P.depth / 2;
        const cx = pc.x + nx * off, cz = pc.z + nz * off;
        const d = Math.hypot(cx - tx, cz - tz);
        if (best && d >= best.d) continue;
        const ang = Math.atan2(-nx, -nz);
        if (!plotFree(net, colliders, cx, cz, ang, P.width, P.depth)) continue;
        let drive: { x: number; z: number; len: number } | undefined;
        if (P.drive) {
          // the driveway from the kerb to the plot must be clear of lamps, palms and benches
          const len = e.halfW + k.sidewalk + P.setback;
          const along = P.drive.offset; // local +x is (cos ang, -sin ang) in world space
          const dx = pc.x + nx * (e.halfW + len / 2) + Math.cos(ang) * along, dz = pc.z + nz * (e.halfW + len / 2) - Math.sin(ang) * along;
          tmp.length = 0;
          colliders.collideBox(dx, dz, P.drive.width / 2, len / 2, ang, 0, 3, tmp as any);
          if (tmp.length) continue;
          drive = { x: dx, z: dz, len };
        }
        best = { x: cx, z: cz, y: pc.h, ang, d, drive };
      }
    }
  }
  return best;
}

function plotFree(net: RoadNetwork, colliders: StaticColliders, cx: number, cz: number, ang: number, W: number, D: number) {
  const c = Math.cos(ang), s = Math.sin(ang);
  for (let lx = -W / 2 - 1; lx <= W / 2 + 1; lx += 2.5) for (let lz = -D / 2 - 1; lz <= D / 2 + 1; lz += 2.5) {
    const x = cx + lx * c + lz * s, z = cz - lx * s + lz * c;
    if (landSD(x, z) < 6) return false;
    const sf = net.surfaceAt(x, z);
    if (sf.type === 'road' || sf.type === 'sidewalk') return false;
    if (x > MARINA.x0 - 10 && x < MARINA.x1 + 90 && z > MARINA.z0 - 10 && z < MARINA.z1 + 10) return false;
  }
  const tmp: unknown[] = [];
  colliders.collideBox(cx, cz, W / 2 + 1.5, D / 2 + 1.5, ang, 0, 10, tmp as any);
  return tmp.length === 0;
}

/** local plot coordinates (x along the road, z towards it) to world */
export function plotToWorld(g: { x: number; z: number; ang: number }, lx: number, lz: number) {
  const c = Math.cos(g.ang), s = Math.sin(g.ang);
  return { x: g.x + lx * c + lz * s, z: g.z - lx * s + lz * c };
}

/** world coordinates to a plot's local frame */
export function worldToPlot(g: { x: number; z: number; ang: number }, x: number, z: number) {
  const dx = x - g.x, dz = z - g.z, c = Math.cos(g.ang), s = Math.sin(g.ang);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}
