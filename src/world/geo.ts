/**
 * Geography of Leonida: coastlines, land mask, terrain height and districts.
 * World units are metres. +X = east, +Z = south (north is -Z).
 *
 *   mainland  |  bay  |  Vice Beach island (Alton / Collins / Ocean Dr) | beach | Atlantic
 */
import { clamp, smoothstep, noise2 } from '../utils/math';

export const WORLD_HALF = 1800;
export const WATER_LEVEL = -0.3;

export const mainEast = (z: number) => -78 + 22 * Math.sin(z * 0.0045 + 1) + 8 * Math.sin(z * 0.017);
export const islandWest = (z: number) => 352 + 10 * Math.sin(z * 0.007);
export const shoreEast = (z: number) => 905 + 16 * Math.sin(z * 0.0042) + 6 * Math.sin(z * 0.019);
const ISLAND_END = 1420;

export const MARINA = { x0: -335, x1: -60, z0: -1165, z1: -905 };

function sdBox(x: number, z: number, x0: number, x1: number, z0: number, z1: number, r: number) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const hx = (x1 - x0) / 2 - r, hz = (z1 - z0) / 2 - r;
  const qx = Math.abs(x - cx) - hx, qz = Math.abs(z - cz) - hz;
  const ox = Math.max(qx, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(qx, qz), 0) - r;
}

/** rounded outer coastline of the mainland (positive inside), with a gentle wobble */
export function outerD(x: number, z: number) {
  const wob = 9 * Math.sin(x * 0.011 + z * 0.006) + 6 * Math.sin(z * 0.023 - x * 0.004);
  return -sdBox(x, z, -1165, 420, -1485, 1485, 420) + wob;
}

/** signed distance (approx) to coast, positive on land */
export function landSD(x: number, z: number) {
  let dMain = Math.min(mainEast(z) - x, outerD(x, z));
  // marina basin carved out of the mainland, open to the bay on the east
  const sdM = sdBox(x, z, MARINA.x0, MARINA.x1 + 80, MARINA.z0, MARINA.z1, 18);
  dMain = Math.min(dMain, sdM);
  // island with rounded tips
  const az = Math.abs(z);
  const tip = az > ISLAND_END - 200 ? Math.pow((az - (ISLAND_END - 200)) / 200, 2) * 260 : 0;
  const w = islandWest(z) + tip;
  const e = shoreEast(z) - tip * 0.6;
  let dIsl = Math.min(x - w, e - x);
  dIsl = Math.min(dIsl, ISLAND_END - az);
  return Math.max(dMain, dIsl);
}

export function isOceanSide(x: number) {
  return x > 700;
}

/** terrain height: flat land at 0, beaches sloping into water, seawalls in the bay */
/** true where the nearest coast is an open-ocean beach (Atlantic side or the outer mainland shore) */
function beachCoast(x: number, z: number) {
  if (isOceanSide(x)) return true;
  return x < 250 && outerD(x, z) < mainEast(z) - x - 4;
}

export function terrainHeight(x: number, z: number) {
  const d = landSD(x, z);
  if (beachCoast(x, z)) {
    // gentle beach into the Atlantic
    if (d > 14) return 0;
    if (d > 0) {
      const t = 1 - d / 14;
      return -0.45 * t * t;
    }
    return -0.45 - Math.min(-d * 0.045, 1) * 2.5 - Math.max(0, -d - 60) * 0.02;
  }
  if (d > 0) return 0;
  // seawall: drop straight to bay floor
  return -2.2 - Math.min(-d * 0.03, 1) * 2.5;
}

/** sand factor: beaches on the ocean side */
export function sandFactor(x: number, z: number) {
  if (!isOceanSide(x)) {
    if (x < 250 && outerD(x, z) < mainEast(z) - x - 4) return smoothstep(34, 22, outerD(x, z));
    return 0;
  }
  const sx = shoreEast(z);
  return smoothstep(sx - 175, sx - 150, x);
}

/** urban paving factor (downtown plazas / beach town sidewalks) */
export function urbanFactor(x: number, z: number) {
  const dt = 1 - smoothstep(0, 60, Math.max(Math.abs(x + 450) - 310, Math.abs(z + 160) - 440, 0));
  const isl = x > 360 && x < 680 ? 0.55 : 0;
  return clamp(Math.max(dt, isl), 0, 1);
}

export type District = { name: string; sub: string };

export function districtAt(x: number, z: number): District {
  const d = landSD(x, z);
  if (d < -2) {
    if (x > 860) return { name: 'Atlantic Coast', sub: 'Vice Beach' };
    if (z < -880 && x < 0) return { name: 'Bayside Marina', sub: 'Vice City' };
    return { name: 'Leonida Bay', sub: 'Vice City' };
  }
  if (x > 300) {
    if (z > 1000) return { name: 'South Pointe', sub: 'Vice Beach' };
    if (z < -950) return { name: 'North Beach', sub: 'Vice Beach' };
    if (x > 600) return { name: 'Ocean Drive', sub: 'Vice Beach' };
    return { name: 'Collins Avenue', sub: 'Vice Beach' };
  }
  if (outerD(x, z) < 40) return { name: 'Sunset Shores', sub: 'Vice City' };
  if (x < -950) return { name: 'Leonida Turnpike', sub: 'I-95' };
  if (z < -870 && x > -520) return { name: 'Bayside Marina', sub: 'Vice City' };
  if (z < -600) return { name: 'Edgewater', sub: 'Vice City' };
  if (z < 330 && x > -900) return { name: 'Downtown', sub: 'Vice City' };
  if (z < 520) return { name: 'Little Havana', sub: 'Vice City' };
  return { name: 'Coral Heights', sub: 'Vice City' };
}

export const groundNoise = (x: number, z: number) => noise2(x * 0.02, z * 0.02);
