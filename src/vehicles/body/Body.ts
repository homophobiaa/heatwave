import * as THREE from 'three';
import { GeoBuilder } from '../../utils/GeoBuilder';
import { Curve, type Knots } from './curve';

/*
 * Authored car bodies. A body is one continuous lofted surface: at every station along the car
 * a half cross-section is built from key points (bottom, rocker, shoulder crease, belt line,
 * glass base, roof edge, top centre) whose positions come from curves drawn in side and plan
 * view. Sharp key points become creases, soft ones flow. Wheel arches are cut by lifting the
 * lower section over each wheel; side windows, windscreen and rear window are holes in the
 * surface filled by glass panels with a dark frit border.
 *
 * Features (lights, grilles, intakes, seams, vents) are 2D outlines projected onto the surface
 * from the side, top, front or rear, so they follow its curvature exactly.
 *
 * Coordinates: metres, car forward +Z, right +X, origin on the ground under the car's centre.
 */

export type V2 = [number, number];
type KV = Knots | number;

export interface BodyDef {
  length: number;
  /** centreline top: bumper, hood, windscreen, roof, rear window, deck, tail (height by z) */
  top: Knots;
  /** underside height along the centre */
  bottom: Knots;
  /** belt line: the window sill along the cabin, the fender top over the hood and deck */
  belt: Knots;
  /** height of the shoulder crease (the widest line of the body) */
  shoulder: Knots;
  /** half-width at the shoulder (plan view, includes fender bulges) */
  width: Knots;
  /** half-width of the roof edge (over the hood and deck: where the top surface meets the side) */
  roofW: Knots;
  /** half-width at the rocker (default width - 0.04) */
  lower?: KV;
  /** how far the roof edge sits below the centreline top (crown), default 0.05 */
  rail?: KV;
  /** inset of the belt line from the shoulder (side tumble-in above the crease), default 0.04 */
  tuck?: KV;
  /** width of the pillar strip between side glass and windscreen, default 0.07 */
  pillar?: KV;
  /** height of the rocker corner above the bottom, default 0.08 */
  rocker?: KV;
  /** smoothness (0 crease .. 1 flowing) at the rocker, shoulder, belt and roof edge */
  soft?: { rocker?: number; shoulder?: number; belt?: number; rail?: number };
  /** outward bulge (m) of the lower side, upper side, side glass and top surface */
  bow?: { side?: KV; upper?: KV; glass?: KV; top?: KV };
  /** wheel arch openings: axle positions, opening radius and centre height */
  arch: { front: number; rear: number; r: number; cy: number; rRear?: number };
  /** windscreen: z of its top and its base */
  windshield: [number, number];
  /** rear window: z of its base and its top (omit for a car with no glass there) */
  backlight?: [number, number];
  /** side windows (daylight openings) as (z, y) outlines on the right side */
  sideGlass: V2[][];
  /** extra holes in the top surface filled with glass, as (x, z) outlines (glass roofs, canopies) */
  topGlass?: V2[][];
  /** windows painted on a near-vertical tail (van rear doors), as (x, y) outlines seen from behind; no hole is cut */
  rearGlass?: V2[][];
  /** section resolution multiplier */
  res?: number;
}

/** key points of a half-section, bottom centre round the right side to top centre */
const NK = 9;
/** samples between consecutive key points (near LOD, far LOD) */
const SEG_HI = [2, 2, 7, 5, 1, 7, 2, 7];
const SEG_LO = [1, 1, 3, 2, 1, 3, 1, 3];
/** tags of the segments: lower body .. top */
export const TAG = { bottom: 0, rockerUnder: 1, side: 2, upper: 3, belt: 4, glass: 5, rail: 6, top: 7 };

export interface Section {
  z: number;
  x: number[]; y: number[];
  /** segment tag of the span from sample i to i + 1 */
  tag: number[];
  /** sample i was lifted over a wheel (part of the wheel-arch ceiling) */
  lifted: boolean[];
  /** normal break (crease) at sample i */
  brk: boolean[];
  /** the key points (before arch lifting) */
  key: V2[];
}

const kv = (v: KV | undefined, d: number) => new Curve(v === undefined ? d : v);

/** a body ready to sample: curves built once */
export class BodyShape {
  readonly hl: number;
  private c: Record<string, Curve>;
  private soft: number[];

  constructor(public def: BodyDef) {
    this.hl = def.length / 2;
    const c = (k: Knots) => new Curve(k);
    this.c = {
      top: c(def.top), bottom: c(def.bottom), belt: c(def.belt), shoulder: c(def.shoulder), width: c(def.width), roofW: c(def.roofW),
      lower: def.lower === undefined ? new Curve(def.width.map(([z, w]) => [z, w - 0.04] as [number, number])) : kv(def.lower, 0),
      rail: kv(def.rail, 0.05), tuck: kv(def.tuck, 0.04), pillar: kv(def.pillar, 0.07), rocker: kv(def.rocker, 0.08),
      bowSide: kv(def.bow?.side, 0.01), bowUpper: kv(def.bow?.upper, 0.006), bowGlass: kv(def.bow?.glass, 0.012), bowTop: kv(def.bow?.top, 0),
    };
    const s = def.soft ?? {};
    // smoothness per key point A..I
    this.soft = [1, 0.6, s.rocker ?? 0.55, s.shoulder ?? 0.65, s.belt ?? 0.15, 0, s.rail ?? 0.35, 1, 1];
  }

  /** key points of the half-section at z (clamped so the outline never folds) */
  keys(z: number): V2[] {
    const c = this.c;
    const yb = c.bottom.at(z), ws = c.width.at(z), wl = Math.min(ws, c.lower.at(z)), yt = c.top.at(z);
    const rail = c.rail.at(z), tuck = c.tuck.at(z), wr = Math.min(c.roofW.at(z), ws - tuck - 0.015);
    const yG = yt - rail;
    const yE = Math.min(c.belt.at(z), yG - 0.016);
    const yD = Math.min(c.shoulder.at(z), yE - 0.012);
    const yC = Math.min(yb + c.rocker.at(z), yD - 0.01);
    const xH = Math.max(0.02, wr - c.pillar.at(z));
    return [
      [0, yb], [Math.max(0.01, wl - 0.07), yb], [wl, yC], [ws, yD], [ws - tuck, yE], [ws - tuck - 0.012, yE + 0.012],
      [wr, yG], [xH, yt - rail * 0.3], [0, yt],
    ];
  }

  /** wheel-arch ceiling height at z (or -inf away from the wheels) */
  archY(z: number) {
    const a = this.def.arch;
    let y = -Infinity;
    for (const [za, r] of [[a.front, a.r], [a.rear, a.rRear ?? a.r]]) {
      const d = z - za;
      if (Math.abs(d) < r) y = Math.max(y, a.cy + Math.sqrt(r * r - d * d));
    }
    return y;
  }

  private memo = new Map<string, Section>();
  /** sampled half-section at z (right side), lo = coarse; memoised (features query the same stations often) */
  section(z: number, lo = false, fine = 1): Section {
    const key = `${z.toFixed(5)}|${lo ? 1 : 0}|${fine}`;
    let s = this.memo.get(key);
    if (!s) {
      if (this.memo.size > 40000) this.memo.clear();
      s = this.sectionAt(z, lo, fine);
      this.memo.set(key, s);
    }
    return s;
  }

  private sectionAt(z: number, lo: boolean, fine: number): Section {
    const K = this.keys(z), c = this.c;
    const segs = (lo ? SEG_LO : SEG_HI).map((n) => Math.max(1, Math.round(n * fine)));
    const bows = [0, 0.002, c.bowSide.at(z), c.bowUpper.at(z), 0, c.bowGlass.at(z), 0, c.bowTop.at(z)];
    // tangent directions at each key point: a blend of the chord and the smooth (Catmull) direction
    const dir = (a: V2, b: V2): V2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const smooth: V2[] = K.map((_, i) => (i === 0 ? [1, 0] : i === NK - 1 ? [-1, 0] : dir(K[i - 1], K[i + 1])));
    const x: number[] = [], y: number[] = [], tag: number[] = [], brk: boolean[] = [];
    for (let s = 0; s < NK - 1; s++) {
      const P0 = K[s], P1 = K[s + 1], ch = dir(P0, P1), L = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]);
      const mix = (a: V2, b: V2, t: number): V2 => { const v: V2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
      const T0 = mix(ch, smooth[s], this.soft[s]), T1 = mix(ch, smooth[s + 1], this.soft[s + 1]);
      const nrm: V2 = [ch[1], -ch[0]];
      const n = segs[s];
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        const bw = bows[s] * 4 * t * (1 - t);
        x.push(h00 * P0[0] + h10 * L * T0[0] + h01 * P1[0] + h11 * L * T1[0] + nrm[0] * bw);
        y.push(h00 * P0[1] + h10 * L * T0[1] + h01 * P1[1] + h11 * L * T1[1] + nrm[1] * bw);
        tag.push(s);
        brk.push(k === 0 && this.soft[s] < 0.3);
      }
    }
    x.push(K[NK - 1][0]); y.push(K[NK - 1][1]); tag.push(NK - 2); brk.push(false);
    // wheel arches: lift the lower section over the wheel
    const ay = this.archY(z);
    const lifted = x.map(() => false);
    if (ay > -Infinity) {
      for (let i = 0; i < x.length; i++) {
        if (tag[i] > TAG.upper) break;
        if (y[i] < ay) { y[i] = ay; lifted[i] = true; }
      }
    }
    return { z, x, y, tag, lifted, brk, key: K };
  }

  // ---------- surface queries (used to project features) ----------

  /** x of the right side surface at (z, y), searching the outermost crossing */
  sideX(z: number, yq: number) {
    const s = this.section(z, false, 2);
    let best = -1;
    for (let i = 0; i < s.x.length - 1; i++) {
      const y0 = s.y[i], y1 = s.y[i + 1];
      if ((yq - y0) * (yq - y1) > 0 || y0 === y1) continue;
      const t = (yq - y0) / (y1 - y0), xx = s.x[i] + (s.x[i + 1] - s.x[i]) * t;
      if (xx > best) best = xx;
    }
    if (best < 0) {
      // above or below the section: clamp to the nearest end of the side
      let bi = 0, bd = 1e9;
      for (let i = 0; i < s.x.length; i++) { const d = Math.abs(s.y[i] - yq); if (s.x[i] > 0.05 && d < bd) { bd = d; bi = i; } }
      best = s.x[bi];
    }
    return best;
  }

  /** height of the top surface at (x, z) */
  topY(xq: number, z: number) {
    const s = this.section(z, false, 2);
    const ax = Math.abs(xq);
    let best = -Infinity;
    for (let i = 0; i < s.x.length - 1; i++) {
      if (s.tag[i] < TAG.upper) continue;
      const x0 = s.x[i], x1 = s.x[i + 1];
      if ((ax - x0) * (ax - x1) > 0 || x0 === x1) continue;
      const t = (ax - x0) / (x1 - x0), yy = s.y[i] + (s.y[i + 1] - s.y[i]) * t;
      if (yy > best) best = yy;
    }
    return best === -Infinity ? s.y[s.y.length - 1] : best;
  }

  /** (x, y) inside the section at z */
  inside(z: number, xq: number, yq: number) {
    // the same resolution as the near mesh, so projected features sit on the visible surface
    return insideSec(this.section(z, false), xq, yq);
  }

  /** stations every 4 mm over the last 0.6 m at each end, for fast front and rear projection */
  private ends?: { f: number[]; r: number[] };

  /** z of the front (dir 1) or rear (dir -1) surface at (x, y) */
  endZ(xq: number, yq: number, dir: 1 | -1) {
    const hl = this.hl, step = 0.004, n = 150;
    if (!this.ends) {
      const f: number[] = [], r: number[] = [];
      for (let k = 0; k <= n; k++) { f.push(hl - k * step); r.push(-(hl - k * step)); }
      this.ends = { f, r };
    }
    const zs = dir > 0 ? this.ends.f : this.ends.r;
    // walk in from the end until inside; a point outside the body's end outline (a lip or
    // splitter below the bumper) stays on the end plane instead of running down the car
    let k = 0;
    for (; k <= n; k++) if (this.inside(zs[k], xq, yq)) break;
    if (k > n) return dir * hl;
    if (k === 0) return zs[0];
    let zo = zs[k - 1], zi = zs[k];
    for (let it = 0; it < 6; it++) {
      const zm = (zo + zi) / 2;
      if (insideSec(this.sectionAt(zm, false, 1), xq, yq)) zi = zm; else zo = zm;
    }
    return (zo + zi) / 2;
  }
}

/** (x, y) inside a half-section (mirrored across the centreline) */
function insideSec(s: Section, xq: number, yq: number) {
    const ax = Math.abs(xq);
    // polygon: the half outline closed along the centreline
    let inside = false;
    const n = s.x.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = s.x[i], yi = s.y[i], xj = s.x[j], yj = s.y[j];
      if ((yi > yq) !== (yj > yq) && ax < ((xj - xi) * (yq - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

// ---------- projections ----------

export type Proj = 'side' | 'sideL' | 'top' | 'front' | 'rear';

/** a projected point and the surface normal there */
export interface SP { p: THREE.Vector3; n: THREE.Vector3 }

export function project(b: BodyShape, proj: Proj, u: number, v: number): THREE.Vector3 {
  switch (proj) {
    case 'side': return new THREE.Vector3(b.sideX(u, v), v, u);
    case 'sideL': return new THREE.Vector3(-b.sideX(u, v), v, u);
    case 'top': return new THREE.Vector3(u, b.topY(u, v), v);
    case 'front': return new THREE.Vector3(u, v, b.endZ(u, v, 1));
    case 'rear': return new THREE.Vector3(u, v, b.endZ(u, v, -1));
  }
}

const HINT: Record<Proj, THREE.Vector3> = {
  side: new THREE.Vector3(1, 0, 0), sideL: new THREE.Vector3(-1, 0, 0), top: new THREE.Vector3(0, 1, 0),
  front: new THREE.Vector3(0, 0, 1), rear: new THREE.Vector3(0, 0, -1),
};

export function projectN(b: BodyShape, proj: Proj, u: number, v: number): SP {
  const e = 0.012;
  const p = project(b, proj, u, v);
  const pu = project(b, proj, u + e, v).sub(p), pv = project(b, proj, u, v + e).sub(p);
  const n = new THREE.Vector3().crossVectors(pu, pv);
  if (n.lengthSq() < 1e-12) n.copy(HINT[proj]);
  n.normalize();
  if (n.dot(HINT[proj]) < 0) n.negate();
  return { p, n };
}
