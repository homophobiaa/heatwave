import { districtAt } from '../world/geo';
import { VEHICLES } from './Vehicles';
import type { District, VehicleDef } from './VehicleDef';

/**
 * Which roster car appears where. Every car has a base rarity weight and per-district
 * multipliers (luxury cars cluster around Ocean Drive and the marina, work trucks in the
 * industrial and residential streets, hypercars almost never). Traffic and parked cars use
 * the same tables so a district looks consistent.
 */

interface Rand { next(): number }

/** the traffic district for a world position (highway roads count as highway anywhere) */
export function trafficDistrict(x: number, z: number, highway = false): District {
  if (highway) return 'highway';
  const n = districtAt(x, z).name;
  switch (n) {
    case 'Ocean Drive': case 'South Pointe': case 'North Beach': case 'Collins Avenue': case 'Atlantic Coast': return 'beach';
    case 'Bayside Marina': case 'Sunset Shores': return 'marina';
    case 'Downtown': return 'downtown';
    case 'Leonida Turnpike': return 'highway';
    case 'Edgewater': return 'industrial';
    default: return 'residential';
  }
}

const DISTRICTS: District[] = ['beach', 'downtown', 'marina', 'residential', 'industrial', 'highway'];

function table(filter: (d: VehicleDef) => boolean) {
  const out = {} as Record<District, { cum: number[]; defs: VehicleDef[]; total: number }>;
  for (const dist of DISTRICTS) {
    const defs: VehicleDef[] = [], cum: number[] = [];
    let total = 0;
    for (const d of VEHICLES) {
      if (!filter(d)) continue;
      const w = d.traffic.weight * (d.traffic.districts?.[dist] ?? 1);
      if (w <= 0) continue;
      total += w; defs.push(d); cum.push(total);
    }
    out[dist] = { cum, defs, total };
  }
  return out;
}

const TRAFFIC = table(() => true);
// parked cars: everyday and luxury models people actually leave at the kerb (keeps the number of
// distinct parked models, and so draw calls, in check; the rare exotics are for traffic)
const PARKED = table((d) => d.traffic.weight >= 0.8 && d.class !== 'hyper');

export function pickVehicle(r: Rand, district: District, parked = false): VehicleDef {
  const t = (parked ? PARKED : TRAFFIC)[district];
  const u = r.next() * t.total;
  let lo = 0, hi = t.cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t.cum[m] < u) lo = m + 1; else hi = m; }
  return t.defs[lo];
}

/** the ids that can be parked (for building their instanced meshes) */
export const PARKED_IDS = [...new Set(DISTRICTS.flatMap((d) => PARKED[d].defs.map((v) => v.id)))];

// bright aftermarket paints for the occasional customised car
const CUSTOM_PAINTS = [0xff2d7a, 0x2ee6d6, 0x8a2be2, 0x39ff14, 0xff6a00, 0x00b3ff, 0xffd23f, 0xd4af37, 0x111111, 0xf5f5f5];

/** a factory paint for the car, or an aftermarket one if it is a customised example */
export function pickPaint(r: Rand, d: VehicleDef, custom: boolean) {
  const P = custom ? CUSTOM_PAINTS : d.traffic.paints;
  return P[Math.floor(r.next() * P.length) % P.length];
}

export function isCustom(r: Rand, d: VehicleDef) {
  return r.next() < (d.traffic.customChance ?? 0.05);
}
