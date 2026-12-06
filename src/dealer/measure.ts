import { VehiclePhysics } from '../vehicles/VehiclePhysics';
import { baseConfig } from '../vehicles/Vehicles';

/**
 * Showroom figures measured by running the car's own physics on a flat test road (the same
 * model you drive), so a dealer never quotes a number the car cannot do. Cached per car.
 */
const cache = new Map<string, { t100: number; quarter: number }>();

const flat = {
  surfaceAt: (_x: number, _z: number, _y?: number, out?: any) => { out = out || {}; out.h = 0; out.type = 'road'; out.edge = -1; return out; },
};
const noWalls = { collideBox: (_a: number, _b: number, _c: number, _d: number, _e: number, _f: number, _g: number, out: unknown[]) => { out.length = 0; return out; } };

export function measure(id: string) {
  let r = cache.get(id);
  if (r) return r;
  const c = new VehiclePhysics(flat as any, noWalls as any);
  c.C = baseConfig(id);
  c.place(0, 0, 0);
  let t = 0, t100 = 0, quarter = 0, dist = 0;
  const inp = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  while (t < 30 && (!t100 || !quarter)) {
    c.step(1 / 120, inp);
    t += 1 / 120;
    dist += c.speed / 120;
    if (!t100 && c.speed * 3.6 >= 100) t100 = t;
    if (!quarter && dist >= 402.3) quarter = t;
  }
  r = { t100: +t100.toFixed(1), quarter: +quarter.toFixed(1) };
  cache.set(id, r);
  return r;
}
