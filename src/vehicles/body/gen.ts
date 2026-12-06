import type { BodyDef, V2 } from './Body';
import type { Knots } from './curve';
import type { Kit } from './Kit';
import type { PanelSpec } from './panels';
import type { CarShape } from '../CarModel';

/**
 * Lofted bodies for the roster cars that have no hand-authored body: the side and plan lines
 * (top, underside, belt, shoulder, width, roof edge) are drawn from the car's measured
 * proportions (overhangs, hood, deck, roof and glass positions, tapers, flares), with optional
 * per-car shaping, so every car gets the same lofted surface, real glass outlines and opening
 * panels as the hero cars. Each car's own lamps, grille and details come from its model entry.
 */

/** optional per-car shaping on top of the measured lines (all metres) */
export interface GenShape {
  /** hood bulge along the centre (power dome) */
  dome?: number;
  /** extra rise of the roof's peak above the measured roof height (negative flattens) */
  crown?: number;
  /** windscreen curvature: 0 straight .. 1 strongly bowed */
  bow?: number;
  /** wedge: the belt rises toward the tail by this much */
  wedge?: number;
  /** how far the C-pillar's glass runs back past the backlight top (SUV/estate D-pillar) */
  glassBack?: number;
  /** door count override and B-pillar position (0..1 along the glass) */
  doors?: 2 | 4; bpillar?: number;
  /** crease sharpness at the shoulder (0 soft .. 1 sharp) */
  crease?: number;
  /** tumblehome: how far the glass leans in (m) */
  tuck?: number;
  /** pickup: the cab ends here and a load bed runs to the tail */
  bedFrom?: number;
  /** panel van: no side glass behind this z */
  panelFrom?: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function genBody(S: CarShape, g: GenShape = {}): BodyDef {
  const hl = S.length / 2, W2 = S.width / 2, R = S.wheelR, FA = S.frontAxle, RA = S.rearAxle;
  const N = S.nose, H = S.hood, B = S.belt, D = S.deck, T = S.tail, RF = S.roof + (g.crown ?? 0);
  const zWB = Math.min(S.cabinFront, hl - 0.45), zWT = zWB - S.windshield;
  const zBB = Math.max(S.cabinRear, -hl + 0.06), zBT = Math.min(zBB + S.fastback, zWT - 0.25);
  const cowl = Math.max(H, B - 0.02) + 0.01;
  const gc = clamp(S.sill * 0.55, 0.11, 0.3);
  const deckEnd = -hl + 0.13;
  const hasDeck = zBB > deckEnd + 0.12;
  const bed = g.bedFrom;

  // ---- side profile: centreline top ----
  const top: Knots = [
    [hl, N - 0.09], [hl - 0.035, N - 0.025], [hl - 0.1, N + 0.012],
    [hl - 0.3, N + (H - N) * 0.72], [Math.max(zWB + 0.3, hl - 0.65), H + (g.dome ?? 0) * 0.6], [zWB + 0.08, cowl + (g.dome ?? 0) * 0.3], [zWB, cowl],
  ];
  // windscreen: a bowed line up to the header
  const bw = 0.3 + 0.25 * (g.bow ?? 0.5);
  top.push([zWB + (zWT - zWB) * 0.35, cowl + (RF - cowl) * (0.35 + bw * 0.35)], [zWB + (zWT - zWB) * 0.72, cowl + (RF - cowl) * (0.74 + bw * 0.15)], [zWT, RF - 0.03]);
  // roof: peak a little behind the header
  const zPk = zWT - (zWT - zBT) * 0.32;
  top.push([zPk, RF], [zBT, RF - 0.045]);
  if (bed !== undefined) {
    // pickup: the cab's back wall drops to the bed rails
    top.push([bed + 0.06, RF - 0.06], [bed + 0.02, D + 0.1], [bed - 0.04, D], [-hl + 0.06, D], [-hl, D - 0.06]);
  } else if (hasDeck) {
    const yb = Math.max(D, B) + 0.025;
    top.push([zBT + (zBB - zBT) * 0.55, yb + (RF - yb) * 0.42], [zBB, yb], [zBB - 0.15, D + 0.01], [deckEnd, D], [-hl + 0.035, T - 0.02], [-hl, T - 0.1]);
  } else {
    // hatch, estate, SUV: the backlight runs to the tail; a short spoiler lip over it
    top.push([zBB + 0.03, Math.max(D, B) + 0.06], [-hl + 0.02, T - 0.02], [-hl, T - 0.12]);
  }

  // ---- underside ----
  const bottom: Knots = [[hl, gc + 0.14], [hl - 0.03, gc + 0.055], [hl - 0.1, gc + 0.025], [FA, gc + 0.012], [0, gc], [RA, gc + 0.03], [-hl + 0.15, gc + 0.07], [-hl, gc + 0.13]];

  // ---- belt: the window sill, the fender tops over the hood and deck ----
  const wedge = g.wedge ?? 0.02;
  const belt: Knots = [
    [hl, N - 0.13], [hl - 0.04, N - 0.055], [hl - 0.18, N + (H - N) * 0.45 - 0.02], [hl - 0.55, H - 0.035],
    [zWB, B - 0.035], [zWT, B], [zBT, B + wedge], [zBB, Math.max(B, D) + wedge * 0.5 - 0.01],
  ];
  if (bed !== undefined) belt.push([bed, D - 0.04], [-hl + 0.05, D - 0.05], [-hl, D - 0.1]);
  else belt.push([-hl + 0.15, Math.min(D, T + 0.02) - 0.03], [-hl, T - 0.13]);
  // keep it in z order without duplicates (short cars can squeeze the stations)
  const sortK = (k: Knots) => k.sort((a, b) => b[0] - a[0]).filter((p, i, a) => i === 0 || a[i - 1][0] - p[0] > 0.015);

  // ---- shoulder crease ----
  const ysh = S.sill + (B - S.sill) * 0.64;
  const shoulder: Knots = [[hl, N - 0.21], [hl - 0.25, ysh - 0.05], [FA, ysh], [RA, ysh + wedge * 0.5], [-hl + 0.2, Math.min(ysh, T - 0.12)], [-hl, T - 0.24]];

  // ---- plan view: half-width at the shoulder, with arch flares and tapered ends ----
  const ft = S.frontTaper ?? 0.22, rt = S.rearTaper ?? 0.1, fl = S.flare ?? 0;
  const fe = clamp(1 - 1.5 * ft, 0.42, 0.82), re = clamp(1 - 1.5 * rt, 0.5, 0.86);
  const prog = [0, 0.35, 0.62, 0.82, 0.93, 0.985];
  const offs = [0, 0.012, 0.035, 0.085, 0.19, 0.42];
  const base = W2 - fl;
  const width: Knots = [];
  for (let i = 0; i < offs.length; i++) width.push([hl - offs[i], base * (fe + (1 - fe) * prog[i])]);
  width.push([FA, W2], [(FA + RA) / 2, base - 0.005], [RA, W2]);
  for (let i = offs.length - 1; i >= 0; i--) width.push([-hl + offs[i], base * (re + (1 - re) * prog[i])]);
  const wAt = (z: number) => {
    const k = [...width].sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < k.length - 1; i++) if (z >= k[i][0] && z <= k[i + 1][0]) return k[i][1] + ((k[i + 1][1] - k[i][1]) * (z - k[i][0])) / (k[i + 1][0] - k[i][0]);
    return W2;
  };

  // ---- roof edge: over the hood and deck it is where the top meets the side ----
  const Wr = W2 * S.roofWidth * 1.02, hood = W2 * 0.78;
  const roofW: Knots = [];
  for (const z of [hl, hl - 0.035, hl - 0.1, hl - 0.25]) roofW.push([z, Math.min(wAt(z) - 0.12, hood)]);
  roofW.push([zWB + 0.25, hood], [zWB, W2 * 0.75], [zWT, Wr + 0.035], [zPk, Wr], [zBT, Wr + 0.01]);
  if (bed !== undefined) roofW.push([bed + 0.02, Wr], [bed - 0.04, W2 - 0.1], [-hl, W2 - 0.12]);
  else if (hasDeck) roofW.push([zBB, W2 * 0.74], [zBB - 0.2, W2 * 0.77], [-hl + 0.25, Math.min(wAt(-hl + 0.25) - 0.12, W2 * 0.77)], [-hl + 0.035, wAt(-hl + 0.035) - 0.14], [-hl, wAt(-hl) - 0.14]);
  else roofW.push([-hl + 0.1, Math.min(Wr + 0.04, wAt(-hl + 0.1) - 0.12)], [-hl, Math.min(Wr, wAt(-hl) - 0.16)]);

  // a tall, upright tail (van): the rear doors carry two framed windows instead of one glass wall
  const tall = bed === undefined && !hasDeck && zBT - zBB < 0.2 && RF - Math.max(D, B) > 0.85;
  let rearGlass: V2[][] | undefined;
  if (tall) {
    const y1 = RF - 0.14, y0 = Math.max(Math.max(D, B) + 0.2, y1 - 0.62), x1 = Wr - 0.1, x0 = 0.035;
    rearGlass = [-1, 1].map((s) => {
      const q: V2[] = [[x0 * s, y0], [x1 * s, y0], [x1 * s, y1], [x0 * s, y1]];
      return s > 0 ? q : q.reverse();
    });
  }

  const tk = g.tuck ?? 0.06;
  const crease = g.crease ?? clamp(S.squareness * 1.6, 0.2, 0.75);
  return {
    length: S.length,
    top: sortK(top), bottom, belt: sortK(belt), shoulder, width, roofW: sortK(roofW),
    rail: [[hl, 0.03], [zWB, 0.035], [zWT, 0.045], [zBT, 0.045], [-hl, 0.03]],
    tuck: [[hl, 0.03], [zWB, 0.04], [zWT, tk], [zBT, tk + 0.01], [-hl, 0.06]],
    pillar: 0.075, rocker: 0.1,
    soft: { rocker: 0.45, shoulder: 1 - crease, belt: 0.12, rail: 0.35 },
    bow: { side: 0.012, upper: 0.004, glass: 0.014, top: 0.01 },
    arch: { front: FA, rear: RA, r: R + 0.045, cy: R + 0.004 },
    windshield: [zWT, zWB],
    backlight: bed !== undefined || tall ? undefined : [zBB, zBT],
    rearGlass,
    sideGlass: [],
    res: 1,
  };
}

/** window outline: sill along the belt from zf back to zb, the given corners, roof edge back to zf */
export function dloGen(k: Kit, zf: number, zb: number, corner: V2[] = [], zt = zb): V2[] {
  const n = 14, top: V2[] = [], bot: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const z = zf + ((zb - zf) * i) / n;
    bot.push([z, k.b.keys(z)[5][1] - 0.02]);
    const z2 = zf + ((zt - zf) * i) / n;
    top.push([z2, k.b.keys(z2)[6][1] - 0.012]);
  }
  return [...bot, ...corner, ...top.reverse()];
}

/** where the glass and doors are for a generated body */
export function glassPlan(S: CarShape, g: GenShape, doors: 2 | 4) {
  const hl = S.length / 2;
  const zWB = Math.min(S.cabinFront, hl - 0.45), zWT = zWB - S.windshield;
  const zBB = Math.max(S.cabinRear, -hl + 0.06), zBT = Math.min(zBB + S.fastback, zWT - 0.25);
  const zf = zWB - 0.13;
  // glass ends at the C-pillar (or the D-pillar of an estate or SUV)
  const zb = g.bedFrom !== undefined ? g.bedFrom + 0.12 : Math.max(zBT + 0.06 - (g.glassBack ?? 0), zBB + 0.12);
  const bp = g.bpillar ?? (doors === 4 ? 0.48 : 0.72);
  const zB = zf + (zb - zf) * bp;
  return { zWB, zWT, zBB, zBT, zf, zb, zB };
}

/** the side glass for a generated body: two or three openings split at the pillars */
export function genSetup(k: Kit, S: CarShape, g: GenShape, doors: 2 | 4) {
  const P = glassPlan(S, g, doors);
  const out: V2[][] = [];
  const end = g.panelFrom !== undefined ? Math.max(P.zb, g.panelFrom) : P.zb;
  if (doors === 4) {
    out.push(dloGen(k, P.zf, P.zB + 0.05));
    if (g.panelFrom === undefined || g.panelFrom < P.zB - 0.1) {
      const rearEnd = Math.max(end, P.zb);
      out.push(dloGen(k, P.zB - 0.05, rearEnd + 0.04, [[rearEnd - 0.02, k.b.keys(rearEnd)[5][1] + 0.04]], rearEnd + 0.12));
    }
  } else {
    out.push(dloGen(k, P.zf, P.zB + 0.04));
    if (g.panelFrom === undefined && P.zB - P.zb > 0.25) out.push(dloGen(k, P.zB - 0.04, P.zb + 0.02, [[P.zb + 0.04, k.b.keys(P.zb)[5][1] + 0.05]], P.zb + 0.14));
  }
  k.b.def.sideGlass = out;
}

/** opening hood, doors and boot (or tailgate) for a generated body */
export function genPanels(S: CarShape, g: GenShape, doors: 2 | 4, engine: PanelSpec['engine'], layout: 'I' | 'V', cover: number): PanelSpec {
  const hl = S.length / 2, P = glassPlan(S, g, doors);
  const hasDeck = P.zBB > -hl + 0.25 && g.bedFrom === undefined;
  const door = { z0: P.zWB + 0.07, z1: doors === 4 ? P.zB - 0.03 : Math.max(P.zB - 0.05, P.zWB - 1.35) };
  const hood = { z0: P.zWB + 0.07, z1: hl - 0.12 };
  if (engine === 'mid') return { hood, trunk: { z0: P.zBB - 0.05, z1: -hl + 0.12 }, door, engine, layout };
  const trunk = g.bedFrom !== undefined ? undefined
    : hasDeck ? { z0: P.zBB - 0.03, z1: -hl + 0.05 }
    : { z0: P.zBT + 0.03, z1: -hl, hatch: { yMin: S.tail - 0.42 } };
  return { hood, trunk, door, engine, layout, cover };
}
