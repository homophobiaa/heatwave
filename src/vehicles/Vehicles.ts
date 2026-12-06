import { SHAPES } from './CarModel';
import { applyPerformance, STOCK_PERF, type PerfMods, type FitMods } from './Performance';
import { configFor, type VehicleDef } from './VehicleDef';
import { ROSTER } from './roster';
import { MODELS } from './body/models';
import { fleetModel } from './body/models/fleet';

/**
 * The vehicle registry. Every roster car's body is registered as a shape under its id,
 * so `new CarVisual(id)` works for any car, and the id is what saves and traffic store.
 */
export const VEHICLES: VehicleDef[] = ROSTER;
const byId = new Map(VEHICLES.map((d) => [d.id, d]));
// cars without a hand-authored body get a generated one, keyed by their id
for (const d of VEHICLES) {
  if (!d.shape.model) { d.shape.model = d.id; MODELS[d.id] = fleetModel(d.id, d.shape); }
  SHAPES[d.id] = d.shape;
}

/** the player's car when there is no save */
export const DEFAULT_VEHICLE = 'saetta';

/** older saves and generic bodies name a body type; map it to a roster car */
const ALIASES: Record<string, string> = { supercar: 'saetta', sedan: 'meridian', suv: 'xr5', compact: 'civetta', coupe: 'stallion' };

export function vehicle(id: string): VehicleDef {
  return byId.get(id) ?? byId.get(ALIASES[id] ?? '') ?? byId.get(DEFAULT_VEHICLE)!;
}

export function hasVehicle(id: string) {
  return byId.has(id) || id in ALIASES;
}

const baseCache = new Map<string, ReturnType<typeof configFor>>();
/** base physics for a car (cached; treat as read-only) */
export function baseConfig(id: string) {
  const d = vehicle(id);
  let c = baseCache.get(d.id);
  if (!c) baseCache.set(d.id, (c = configFor(d)));
  return c;
}

/** physics for a car with its garage upgrades */
export function carConfig(id: string, perf: PerfMods = STOCK_PERF, fit: FitMods = {}) {
  return applyPerformance(baseConfig(id), perf, fit);
}
