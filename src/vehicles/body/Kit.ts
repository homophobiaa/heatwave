import * as THREE from 'three';
import { GeoBuilder } from '../../utils/GeoBuilder';
import type { CarMods } from '../CarMods';
import { BodyShape, TAG, projectN, type BodyDef, type Proj, type V2 } from './Body';

/** the mesh layers a car is built from (same split as the template cars) */
export interface Layers {
  body: GeoBuilder; // painted
  glass: GeoBuilder;
  trim: GeoBuilder; // vertex-coloured plastics, rubber, grilles, lamp housings
  chrome: GeoBuilder;
  lights: GeoBuilder; // emissive: white head, orange indicator, red tail, grey reverse
}

/** emissive light colours understood by the car light shader */
export const LIGHT = { head: 0xffffff, indicator: 0xff8000, tail: 0xff0000, reverse: 0x666666 };

export interface DecalOpts {
  /** distance from the surface (m); negative sinks it */
  off?: number;
  /** holes as outlines in the same projection */
  holes?: V2[][];
  /** longest triangle edge before subdividing (m) */
  maxEdge?: number;
  color?: number;
}

const inPoly = (poly: V2[], u: number, v: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** signed area (positive = counter-clockwise) */
const area = (p: V2[]) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]); return a / 2; };

/** offset a closed outline inwards by d (mitred, for simple shapes) */
export function inset(poly: V2[], d: number): V2[] {
  const ccw = area(poly) > 0 ? 1 : -1, n = poly.length;
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n];
    const e0 = norm2([p[0] - a[0], p[1] - a[1]]), e1 = norm2([b[0] - p[0], b[1] - p[1]]);
    // inward normals of the two edges
    const n0: V2 = [-e0[1] * ccw, e0[0] * ccw], n1: V2 = [-e1[1] * ccw, e1[0] * ccw];
    const m = norm2([n0[0] + n1[0], n0[1] + n1[1]]);
    const cos = Math.max(0.35, m[0] * n0[0] + m[1] * n0[1]);
    return [p[0] + (m[0] * d) / cos, p[1] + (m[1] * d) / cos] as V2;
  });
}
const norm2 = (v: V2): V2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

/** an outline mirrored across u = 0 (left-right for front, rear and top projections) */
export const mirrorU = (p: V2[]): V2[] => p.map(([u, v]) => [-u, v] as V2).reverse();

/** an ellipse outline */
export function ellipse(cu: number, cv: number, ru: number, rv: number, n = 24, a0 = 0): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2; out.push([cu + Math.cos(a) * ru, cv + Math.sin(a) * rv]); }
  return out;
}

/** a rounded rectangle outline */
export function rrect(u0: number, v0: number, u1: number, v1: number, r: number, n = 4): V2[] {
  const out: V2[] = [];
  const c: [number, number, number][] = [[u1 - r, v0 + r, -Math.PI / 2], [u1 - r, v1 - r, 0], [u0 + r, v1 - r, Math.PI / 2], [u0 + r, v0 + r, Math.PI]];
  for (const [cu, cv, a0] of c) for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * (Math.PI / 2); out.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r]); }
  return out;
}

/** a polyline thickened into an outline of width w (for seams, strips and creases) */
export function stroke(pts: V2[], w: number): V2[] {
  const L: V2[] = [], R: V2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const t = norm2([b[0] - a[0], b[1] - a[1]]), n: V2 = [-t[1], t[0]];
    L.push([pts[i][0] + n[0] * w / 2, pts[i][1] + n[1] * w / 2]);
    R.push([pts[i][0] - n[0] * w / 2, pts[i][1] - n[1] * w / 2]);
  }
  return [...L, ...R.reverse()];
}

/** sample a smooth curve through control points (Catmull-Rom), for outlines with curved edges */
export function spline(pts: V2[], per = 6, closed = false): V2[] {
  const out: V2[] = [];
  const n = pts.length, P = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/**
 * Builds a car body from its definition into the layers, and offers projected features on it.
 */
export class Kit {
  readonly b: BodyShape;
  hi: boolean;
  /** stock parts the garage replaced, which the model leaves out: front, rear, skirts, exhaust, spoiler */
  skip = new Set<string>();
  /** exhaust tip tint override (garage tip finish) */
  tipTint?: number;
  /** the garage parts the car is built with (generated bodies build their aero from them) */
  mods?: CarMods;
  constructor(def: BodyDef, public L: Layers, public detail: number) {
    this.b = new BodyShape(def);
    this.hi = detail >= 0.8;
  }

  // ---------- the lofted shell ----------

  shell() {
    const b = this.b, def = b.def, hl = b.hl, lo = !this.hi;
    // stations: even spacing, denser at the ends, plus exact stations at every arch and glass edge
    const step = (lo ? 0.11 : 0.045) / (def.res ?? 1);
    const zs = new Set<number>();
    for (let z = -hl; z <= hl + 1e-6; z += step) zs.add(+z.toFixed(4));
    for (const e of [0.004, 0.012, 0.025, 0.045, 0.07, 0.1, 0.14]) { zs.add(-hl + e); zs.add(hl - e); }
    zs.add(-hl); zs.add(hl);
    const A = def.arch;
    for (const [za, r] of [[A.front, A.r], [A.rear, A.rRear ?? A.r]]) for (const s of [-1, 1]) { zs.add(za + s * (r - 0.002)); zs.add(za + s * (r + 0.004)); }
    if (!lo) for (let k = -6; k <= 6; k++) for (const za of [A.front, A.rear]) zs.add(za + k * 0.03);
    const zl = [...zs].filter((z) => z >= -hl && z <= hl).sort((p, q) => p - q);
    const secs = zl.map((z) => b.section(z, lo));
    const ns = secs[0].x.length;
    // full grid for one side, normals computed on it, then cells are sent to their layer
    const cols: number[] = []; // sample index per column (crease samples appear twice)
    for (let j = 0; j < ns; j++) { cols.push(j); if (secs[0].brk[j] && j > 0) cols.push(j); }
    const nc = cols.length;
    const pos = new Float32Array(zl.length * nc * 3);
    for (let i = 0; i < zl.length; i++) for (let c = 0; c < nc; c++) {
      const s = secs[i], j = cols[c], o = (i * nc + c) * 3;
      pos[o] = s.x[j]; pos[o + 1] = s.y[j]; pos[o + 2] = s.z;
    }
    const idx: number[] = [];
    const cellOf: { i: number; c: number }[] = [];
    for (let i = 0; i < zl.length - 1; i++) for (let c = 0; c < nc - 1; c++) {
      if (cols[c] === cols[c + 1]) continue; // the zero-width crease column pair
      const a = i * nc + c, bb = a + 1, d = a + nc, e = d + 1;
      idx.push(a, e, d, a, bb, e);
      cellOf.push({ i, c });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const nrm = g.getAttribute('normal');

    const side = def.sideGlass;
    const ws = def.windshield, bl = def.backlight;
    const inZ = (z: number, r?: [number, number]) => !!r && z >= Math.min(r[0], r[1]) - 1e-4 && z <= Math.max(r[0], r[1]) + 1e-4;
    const target = (i: number, c: number): GeoBuilder | null => {
      const s0 = secs[i], s1 = secs[i + 1], j0 = cols[c], j1 = cols[c + 1];
      const tag = s0.tag[j0];
      const corners: [number, number, number][] = [[s0.z, s0.x[j0], s0.y[j0]], [s0.z, s0.x[j1], s0.y[j1]], [s1.z, s1.x[j0], s1.y[j0]], [s1.z, s1.x[j1], s1.y[j1]]];
      // wheel-arch ceiling: dark liner
      if (s0.lifted[j0] && s0.lifted[j1] && s1.lifted[j0] && s1.lifted[j1]) return this.L.trim;
      if (tag === TAG.glass && side.some((p) => corners.every(([z, , y]) => inPoly(p, z, y)))) return null;
      if (tag === TAG.top) {
        if (corners.every(([z]) => inZ(z, ws)) || corners.every(([z]) => inZ(z, bl))) return null;
        if (def.topGlass?.some((p) => corners.every(([z, x]) => inPoly(p, x, z)))) return null;
      }
      if (tag <= TAG.rockerUnder) return this.L.trim; // underbody
      return this.L.body;
    };
    const maps = new Map<GeoBuilder, Map<number, number>[]>();
    for (const { i, c } of cellOf) {
      const B = target(i, c);
      if (!B) continue;
      if (B === this.L.trim) B.setColor(0x0a0a0b);
      let m = maps.get(B);
      if (!m) maps.set(B, (m = [new Map(), new Map()]));
      for (const sgn of [1, -1]) {
        const mm = m[sgn > 0 ? 0 : 1];
        const vid = (k: number) => {
          let v = mm.get(k);
          if (v === undefined) {
            v = B.vert(pos[k * 3] * sgn, pos[k * 3 + 1], pos[k * 3 + 2], nrm.getX(k) * sgn, nrm.getY(k), nrm.getZ(k), 0, 0);
            mm.set(k, v);
          }
          return v;
        };
        const a = i * nc + c, bb = a + 1, d = a + nc, e = d + 1;
        if (sgn > 0) { B.tri(vid(a), vid(e), vid(d)); B.tri(vid(a), vid(bb), vid(e)); }
        else { B.tri(vid(a), vid(d), vid(e)); B.tri(vid(a), vid(e), vid(bb)); }
      }
    }
    // end caps
    for (const [i, sgn] of [[0, -1], [zl.length - 1, 1]] as [number, number][]) {
      const s = secs[i], B = this.L.body;
      const cy = s.y.reduce((p, q) => p + q, 0) / s.y.length;
      const c0 = B.vert(0, cy, s.z, 0, 0, sgn, 0, 0);
      for (const side2 of [1, -1]) {
        const ids = s.x.map((x, j) => B.vert(x * side2, s.y[j], s.z, 0, 0, sgn, 0, 0));
        for (let j = 0; j < ids.length - 1; j++) (sgn * side2 > 0) ? B.tri(c0, ids[j], ids[j + 1]) : B.tri(c0, ids[j + 1], ids[j]);
      }
    }
    this.glassPanels();
  }

  /** glass in every hole, with a black ceramic frit band round the edge */
  private glassPanels() {
    const def = this.b.def, G = this.L.glass, T = this.L.trim;
    const frit = 0.04;
    for (const p of def.sideGlass) {
      for (const proj of ['side', 'sideL'] as Proj[]) {
        T.setColor(0x060607);
        this.decal(T, proj, p, { off: 0.004, holes: [inset(p, frit)], maxEdge: this.hi ? 0.06 : 0.2 });
        this.decal(G, proj, inset(p, frit * 0.6), { off: 0.003, maxEdge: this.hi ? 0.09 : 0.2 });
      }
    }
    const topPanel = (r: [number, number]) => {
      const z0 = Math.min(r[0], r[1]), z1 = Math.max(r[0], r[1]);
      const n = 14, R: V2[] = [], Lf: V2[] = [];
      for (let k = 0; k <= n; k++) {
        const z = z0 + ((z1 - z0) * k) / n, K = this.b.keys(z);
        // the glass reaches just past the pillar edge so it covers the hole fully
        const x = K[7][0] + 0.015;
        R.push([x, z]); Lf.push([-x, z]);
      }
      const poly = [...R, ...Lf.reverse()];
      T.setColor(0x060607);
      this.decal(T, 'top', poly, { off: 0.004, holes: [inset(poly, frit)], maxEdge: this.hi ? 0.06 : 0.2 });
      this.decal(G, 'top', inset(poly, frit * 0.6), { off: 0.003, maxEdge: this.hi ? 0.09 : 0.2 });
    };
    topPanel(def.windshield);
    if (def.backlight) topPanel(def.backlight);
    for (const p of def.rearGlass ?? []) {
      T.setColor(0x060607);
      this.decal(T, 'rear', p, { off: 0.003 });
      this.decal(G, 'rear', inset(p, frit * 0.6), { off: 0.006, maxEdge: this.hi ? 0.09 : 0.2 });
    }
    for (const p of def.topGlass ?? []) {
      T.setColor(0x060607);
      this.decal(T, 'top', p, { off: 0.004, holes: [inset(p, frit)] });
      this.decal(G, 'top', inset(p, frit * 0.6), { off: 0.003, maxEdge: this.hi ? 0.09 : 0.2 });
    }
  }

  // ---------- projected features ----------

  /** a flat outline projected onto the body, following its curvature */
  decal(B: GeoBuilder, proj: Proj, poly: V2[], o: DecalOpts = {}) {
    if (o.color !== undefined) B.setColor(o.color);
    const off = o.off ?? 0.003, maxE = o.maxEdge ?? (this.hi ? 0.05 : 0.12);
    const contour = area(poly) > 0 ? poly : [...poly].reverse();
    const holes = (o.holes ?? []).map((h) => (area(h) > 0 ? [...h].reverse() : h));
    const all = [...contour, ...holes.flat()];
    const faces = THREE.ShapeUtils.triangulateShape(contour.map((p) => new THREE.Vector2(p[0], p[1])), holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
    const cache = new Map<string, number>();
    const P = new Map<number, [THREE.Vector3, THREE.Vector3]>();
    const vid = (u: number, v: number) => {
      const k = `${u.toFixed(5)},${v.toFixed(5)}`;
      let id = cache.get(k);
      if (id === undefined) {
        const { p, n } = projectN(this.b, proj, u, v);
        p.addScaledVector(n, off);
        id = B.vert(p.x, p.y, p.z, n.x, n.y, n.z, u, v);
        cache.set(k, id);
        P.set(id, [p, n]);
      }
      return id;
    };
    const emit = (a: V2, bq: V2, c: V2, depth: number) => {
      const lab = Math.hypot(a[0] - bq[0], a[1] - bq[1]), lbc = Math.hypot(bq[0] - c[0], bq[1] - c[1]), lca = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const mx = Math.max(lab, lbc, lca);
      if (mx > maxE && depth < 10) {
        if (mx === lab) { const m: V2 = [(a[0] + bq[0]) / 2, (a[1] + bq[1]) / 2]; emit(a, m, c, depth + 1); emit(m, bq, c, depth + 1); }
        else if (mx === lbc) { const m: V2 = [(bq[0] + c[0]) / 2, (bq[1] + c[1]) / 2]; emit(a, bq, m, depth + 1); emit(a, m, c, depth + 1); }
        else { const m: V2 = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2]; emit(a, bq, m, depth + 1); emit(m, bq, c, depth + 1); }
        return;
      }
      const ia = vid(a[0], a[1]), ib = vid(bq[0], bq[1]), ic = vid(c[0], c[1]);
      const [pa, na] = P.get(ia)!, [pb] = P.get(ib)!, [pc] = P.get(ic)!;
      const tn = new THREE.Vector3().crossVectors(pb.clone().sub(pa), pc.clone().sub(pa));
      if (tn.dot(na) >= 0) B.tri(ia, ib, ic); else B.tri(ia, ic, ib);
    };
    for (const f of faces) emit(all[f[0]], all[f[1]], all[f[2]], 0);
  }

  /** a band of width w just inside an outline (frames, surrounds, lips) */
  ring(B: GeoBuilder, proj: Proj, poly: V2[], w: number, o: DecalOpts = {}) {
    this.decal(B, proj, poly, { ...o, holes: [inset(poly, w)] });
  }

  /** the side wall between two offsets along an outline (gives a feature real depth) */
  wall(B: GeoBuilder, proj: Proj, poly: V2[], off0: number, off1: number, color?: number) {
    if (color !== undefined) B.setColor(color);
    const step = this.hi ? 0.04 : 0.1;
    const pts: V2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], c = poly[(i + 1) % poly.length];
      const n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / step));
      for (let k = 0; k < n; k++) pts.push([a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n]);
    }
    const P = pts.map(([u, v]) => projectN(this.b, proj, u, v));
    const centroid = new THREE.Vector3();
    P.forEach((q) => centroid.add(q.p));
    centroid.multiplyScalar(1 / P.length);
    for (let i = 0; i < P.length; i++) {
      const A = P[i], C = P[(i + 1) % P.length];
      const a0 = A.p.clone().addScaledVector(A.n, off0), a1 = A.p.clone().addScaledVector(A.n, off1);
      const c0 = C.p.clone().addScaledVector(C.n, off0), c1 = C.p.clone().addScaledVector(C.n, off1);
      const n = new THREE.Vector3().crossVectors(c0.clone().sub(a0), a1.clone().sub(a0)).normalize();
      // face away from the outline's centre
      const mid = a0.clone().add(c0).multiplyScalar(0.5);
      if (n.dot(mid.sub(centroid)) < 0) n.negate();
      const q = [a0, c0, c1, a1].map((p) => B.vert(p.x, p.y, p.z, n.x, n.y, n.z, 0, 0));
      const tn = new THREE.Vector3().crossVectors(c0.clone().sub(a0), c1.clone().sub(a0));
      if (tn.dot(n) >= 0) { B.tri(q[0], q[1], q[2]); B.tri(q[0], q[2], q[3]); } else { B.tri(q[0], q[2], q[1]); B.tri(q[0], q[3], q[2]); }
    }
  }

  /** a raised (off > 0) or recessed (off < 0) panel: face plus wall back to the surface */
  boss(B: GeoBuilder, proj: Proj, poly: V2[], off: number, color?: number, o: DecalOpts = {}) {
    if (color !== undefined) B.setColor(color);
    this.decal(B, proj, poly, { ...o, off });
    this.wall(B, proj, poly, Math.min(0, off) - 0.002, Math.max(0, off) + 0.001);
  }

  /** both sides: an outline drawn for the right (side projection) or the +x half (front/rear/top) */
  both(f: (proj: Proj, mirror: (p: V2[]) => V2[]) => void, proj: Proj) {
    if (proj === 'side') { f('side', (p) => p); f('sideL', (p) => p); return; }
    f(proj, (p) => p);
    f(proj, mirrorU);
  }

  /** surface point and normal */
  at(proj: Proj, u: number, v: number) { return projectN(this.b, proj, u, v); }
}
