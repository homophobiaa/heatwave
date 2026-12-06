import type { CarShape } from './CarModel';

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export type P3 = [number, number, number];

/**
 * The analytic body of a car shape: the lofted lower body (a rounded superellipse section
 * swept along Z) and the glasshouse above the belt line. Everything that sits on the body,
 * from panel seams to mirrors, is placed with these functions so it follows the surface.
 */
export interface CarProfile {
  S: CarShape;
  hl: number;
  halfW(z: number): number;
  yBot(z: number): number;
  yTop(z: number): number;
  roofTop(z: number): number;
  /**
   * Point on the lower body at length z and section angle a: a = 0 is the right flank (+X),
   * pi/2 the top centre, pi the left flank, -pi/2 the bottom. Returns [x, y, z].
   */
  surf(z: number, a: number): P3;
  /** outward unit normal of the lower body at (z, a) */
  normal(z: number, a: number): P3;
  /** glasshouse point: t = 0 left base, 0.5 roof centre, 1 right base */
  cabin(z: number, t: number): P3;
  wsTop: number;
  fbTop: number;
}

export function carProfile(S: CarShape): CarProfile {
  const L = S.length, hl = L / 2, hw = S.width / 2;
  const ft = S.frontTaper ?? 0.22, rt = S.rearTaper ?? 0.1, fl = S.flare ?? 0;
  const flare = (z: number) => {
    if (!fl) return 0;
    let k = 0;
    for (const za of [S.frontAxle, S.rearAxle]) { const d = (z - za) / (S.wheelR + 0.32); k = Math.max(k, Math.exp(-d * d * 2.2)); }
    return fl * k;
  };
  const halfW = (z: number) => {
    const f = smooth(hl - 0.9, hl, z), r = smooth(-hl + 0.55, -hl, z);
    return (hw - fl) * (1 - ft * f * f - rt * r) * (1 - 0.025 * Math.cos((z / hl) * Math.PI)) + flare(z);
  };
  const arch = (z: number) => {
    let a = 0;
    for (const za of [S.frontAxle, S.rearAxle]) {
      const d = (z - za) / (S.wheelR + 0.13);
      if (Math.abs(d) < 1) a = Math.max(a, Math.sqrt(1 - d * d) * (S.wheelR * 2 - 0.1 - S.sill));
    }
    return a;
  };
  const yBot = (z: number) => {
    const endsUp = smooth(hl - 0.5, hl, z) * 0.12 + smooth(-hl + 0.45, -hl, z) * 0.18;
    return S.sill + endsUp + arch(z);
  };
  const yTop = (z: number) => {
    if (z > S.cabinFront) {
      const t = (z - S.cabinFront) / (hl - S.cabinFront);
      return S.belt + (S.hood - S.belt) * smooth(0, 0.25, t) + (S.nose - S.hood) * Math.pow(t, 2.2);
    }
    if (z < S.cabinRear + 0.3) {
      const t = (S.cabinRear + 0.3 - z) / (S.cabinRear + 0.3 + hl);
      return S.belt + (S.deck - S.belt) * smooth(0, 0.3, t) + (S.tail - S.deck) * smooth(0.6, 1, t);
    }
    return S.belt;
  };
  const surf = (z: number, a: number): P3 => {
    const w = halfW(z), y0 = yBot(z), y1 = yTop(z);
    const yc = (y0 + y1) / 2, hh = (y1 - y0) / 2;
    const ca = Math.cos(a), sa = Math.sin(a), p = S.squareness;
    let x = w * Math.sign(ca) * Math.pow(Math.abs(ca), p);
    let y = yc + hh * Math.sign(sa) * Math.pow(Math.abs(sa), p);
    if (sa > 0) x *= 1 - 0.08 * sa;
    if (sa < 0) y = Math.max(y, y0);
    return [x, y, z];
  };
  const normal = (z: number, a: number): P3 => {
    const e = 0.01;
    const p0 = surf(z, a), pa = surf(z, a + e), pz = surf(z + e, a);
    const ax = pa[0] - p0[0], ay = pa[1] - p0[1], az = pa[2] - p0[2];
    const zx = pz[0] - p0[0], zy = pz[1] - p0[1], zz = pz[2] - p0[2];
    // d/da x d/dz points outwards for this parametrisation
    let nx = ay * zz - az * zy, ny = az * zx - ax * zz, nz = ax * zy - ay * zx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    // fall back to the section direction where the surface degenerates (flat bottom, caps)
    if (!isFinite(nx) || l < 1e-7) return [Math.cos(a), Math.sin(a), 0];
    return [nx, ny, nz];
  };
  const cz0 = S.cabinRear, cz1 = S.cabinFront;
  const wsTop = cz1 - S.windshield, fbTop = cz0 + S.fastback;
  const roofTop = (z: number) => {
    if (z > wsTop) return S.roof + (S.belt - S.roof) * smooth(wsTop, cz1, z) ** 0.9;
    if (z < fbTop) return S.roof + (S.belt + 0.04 - S.roof) * smooth(fbTop, cz0, z);
    return S.roof + 0.02 * Math.sin(((z - fbTop) / (wsTop - fbTop)) * Math.PI);
  };
  const cabin = (z: number, t: number): P3 => {
    const yb = yTop(z) - 0.02, yt = roofTop(z);
    const wb = halfW(z) * 0.9, wt = halfW(z) * S.roofWidth;
    const a = t * Math.PI;
    const x = -Math.cos(a) * (wb + (wt - wb) * Math.sin(a) ** 0.6);
    const y = yb + (yt - yb) * Math.pow(Math.sin(a), 0.35);
    return [x, y, z];
  };
  return { S, hl, halfW, yBot, yTop, roofTop, surf, normal, cabin, wsTop, fbTop };
}
