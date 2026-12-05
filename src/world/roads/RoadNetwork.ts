import * as THREE from 'three';
import { buildRoadData } from './roadData';
import { KINDS, halfWidthOf, type RoadEdge, type RoadNode, type RoadPoint } from './roadTypes';
import { clamp, smoothstep, distToSegment } from '../../utils/math';
import { terrainHeight, sandFactor, urbanFactor } from '../geo';

const CELL = 32;
export const ROAD_Y = 0.05;
export const SIDEWALK_Y = 0.16;

interface Seg { e: number; i: number; ax: number; az: number; bx: number; bz: number; ha: number; hb: number; sw: number; hw: number }
interface Hull { node: number; pts: { x: number; z: number }[]; minx: number; maxx: number; minz: number; maxz: number }

export type SurfaceType = 'road' | 'sidewalk' | 'grass' | 'sand' | 'paved' | 'water';
export interface SurfaceInfo { h: number; type: SurfaceType; edge: number }

export class RoadNetwork {
  nodes: RoadNode[] = [];
  edges: RoadEdge[] = [];
  private grid = new Map<number, Seg[]>();
  private hullGrid = new Map<number, Hull[]>();
  hulls: Hull[] = [];
  private nearTmp: { e: number; d: number; h: number; s: Seg }[] = [];

  constructor() {
    const data = buildRoadData();
    this.nodes = data.nodes.map((n, id) => ({ id, x: n.x, z: n.z, h: n.h, edges: [], trim: 0, signal: false, hull: null }));
    data.edges.forEach((d, id) => {
      const e: RoadEdge = {
        id, a: d.a, b: d.b, kind: d.kind, name: d.name, ctrl: d.ctrl ?? [], arch: d.arch ?? 0,
        pts: [], length: 0, halfW: halfWidthOf(d.kind), elevated: false,
      };
      this.sample(e);
      this.edges.push(e);
      this.nodes[d.a].edges.push(id);
      this.nodes[d.b].edges.push(id);
    });
    // drop isolated nodes' influence; compute trims & hulls
    for (const n of this.nodes) {
      const deg = n.edges.length;
      if (deg === 0) continue;
      const kinds = new Set(n.edges.map((e) => this.edges[e].kind));
      const maxHW = Math.max(...n.edges.map((e) => this.edges[e].halfW));
      if (deg >= 3) n.trim = maxHW + 2.0;
      else if (deg === 2 && kinds.size > 1) n.trim = maxHW * 0.6 + 1;
      else n.trim = 0;
      for (const e of n.edges) n.trim = Math.min(n.trim, this.edges[e].length * 0.45);
      if (n.trim > 0) n.hull = this.computeHull(n);
    }
    // Junctions are flat at the node's height out to the trim distance, so each edge must finish
    // its climb there (not at the node centre) or there is a step where the road meets the junction.
    for (const e of this.edges) this.profile(e);
    for (const n of this.nodes) {
      const deg = n.edges.length;
      if (deg === 0) continue;
      const ground = n.h < 0.5 && n.edges.every((ei) => !this.edges[ei].elevated || true);
      const signalKinds = n.edges.some((ei) => ['avenue', 'boulevard'].includes(this.edges[ei].kind));
      n.signal = deg >= 3 && ground && signalKinds && !n.edges.some((ei) => ['ramp', 'highway'].includes(this.edges[ei].kind));
    }
    this.buildGrid();
  }

  private sample(e: RoadEdge) {
    const A = this.nodesRaw(e.a), B = this.nodesRaw(e.b);
    const ctrl = [new THREE.Vector3(A.x, 0, A.z), ...e.ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), new THREE.Vector3(B.x, 0, B.z)];
    let raw: THREE.Vector3[];
    const approxLen = ctrl.reduce((acc, p, i) => (i ? acc + p.distanceTo(ctrl[i - 1]) : 0), 0);
    const n = Math.max(2, Math.ceil(approxLen / (ctrl.length > 2 ? 3.5 : 6)));
    if (ctrl.length === 2) {
      raw = [];
      for (let i = 0; i <= n; i++) raw.push(ctrl[0].clone().lerp(ctrl[1], i / n));
    } else {
      const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
      raw = curve.getSpacedPoints(n);
    }
    let s = 0;
    const pts: RoadPoint[] = [];
    for (let i = 0; i < raw.length; i++) {
      if (i > 0) s += raw[i].distanceTo(raw[i - 1]);
      pts.push({ x: raw[i].x, z: raw[i].z, h: 0, s, tx: 0, tz: 0 });
    }
    e.length = s;
    let maxAbove = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const t = s > 0 ? p.s / s : 0;
      // bridge arches ease in and out of level so entrances have no slope kink
      const ease = smoothstep(0, 0.12, t) * smoothstep(0, 0.12, 1 - t);
      p.h = A.h + (B.h - A.h) * smoothstep(0, 1, t) + e.arch * Math.sin(Math.PI * t) * ease;
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(pts.length - 1, i + 1)];
      const dx = p1.x - p0.x, dz = p1.z - p0.z, l = Math.hypot(dx, dz) || 1;
      p.tx = dx / l; p.tz = dz / l;
      maxAbove = Math.max(maxAbove, p.h - Math.min(0, terrainHeight(p.x, p.z)));
    }
    e.pts = pts;
    e.elevated = maxAbove > 1.5 || KINDS[e.kind].barrier;
  }

  /** heights along an edge, flat across each end's junction trim */
  private profile(e: RoadEdge) {
    const A = this.nodes[e.a], B = this.nodes[e.b];
    const ta = A.trim, tb = B.trim, span = Math.max(1, e.length - ta - tb);
    for (const p of e.pts) {
      const t = clamp((p.s - ta) / span, 0, 1);
      const ease = smoothstep(0, 0.12, t) * smoothstep(0, 0.12, 1 - t);
      p.h = A.h + (B.h - A.h) * smoothstep(0, 1, t) + e.arch * Math.sin(Math.PI * t) * ease;
    }
  }

  private nodesRaw(i: number) {
    return this.nodes[i];
  }

  /** point along edge at distance s from node a */
  pointAt(e: RoadEdge, s: number): RoadPoint {
    const pts = e.pts;
    s = clamp(s, 0, e.length);
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].s <= s) lo = mid; else hi = mid;
    }
    const a = pts[lo], b = pts[hi];
    const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
    const tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t;
    const l = Math.hypot(tx, tz) || 1;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t, s, tx: tx / l, tz: tz / l };
  }

  /** end of edge at node, tangent pointing away from node */
  endInfo(e: RoadEdge, nodeId: number, dist: number) {
    if (e.a === nodeId) {
      const p = this.pointAt(e, dist);
      return p;
    }
    const p = this.pointAt(e, e.length - dist);
    return { ...p, tx: -p.tx, tz: -p.tz };
  }

  private computeHull(n: RoadNode) {
    const pts: { x: number; z: number }[] = [];
    for (const ei of n.edges) {
      const e = this.edges[ei];
      const p = this.endInfo(e, n.id, n.trim);
      const rx = -p.tz, rz = p.tx;
      pts.push({ x: p.x + rx * e.halfW, z: p.z + rz * e.halfW });
      pts.push({ x: p.x - rx * e.halfW, z: p.z - rz * e.halfW });
      // also the point at the node itself (covers obtuse gaps)
      const p0 = this.endInfo(e, n.id, 0);
      pts.push({ x: p0.x + rx * e.halfW, z: p0.z + rz * e.halfW });
      pts.push({ x: p0.x - rx * e.halfW, z: p0.z - rz * e.halfW });
    }
    return convexHull(pts);
  }

  private key(cx: number, cz: number) {
    return (cx + 1000) * 4096 + (cz + 1000);
  }

  private buildGrid() {
    for (const e of this.edges) {
      const sw = KINDS[e.kind].sidewalk;
      const pad = e.halfW + sw + 1;
      for (let i = 0; i < e.pts.length - 1; i++) {
        const a = e.pts[i], b = e.pts[i + 1];
        const seg: Seg = { e: e.id, i, ax: a.x, az: a.z, bx: b.x, bz: b.z, ha: a.h, hb: b.h, sw, hw: e.halfW };
        const x0 = Math.floor((Math.min(a.x, b.x) - pad) / CELL), x1 = Math.floor((Math.max(a.x, b.x) + pad) / CELL);
        const z0 = Math.floor((Math.min(a.z, b.z) - pad) / CELL), z1 = Math.floor((Math.max(a.z, b.z) + pad) / CELL);
        for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
          const k = this.key(cx, cz);
          let arr = this.grid.get(k);
          if (!arr) this.grid.set(k, (arr = []));
          arr.push(seg);
        }
      }
    }
    for (const n of this.nodes) {
      if (!n.hull) continue;
      const xs = n.hull.map((p) => p.x), zs = n.hull.map((p) => p.z);
      const h: Hull = { node: n.id, pts: n.hull, minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs) };
      this.hulls.push(h);
      for (let cx = Math.floor(h.minx / CELL); cx <= Math.floor(h.maxx / CELL); cx++)
        for (let cz = Math.floor(h.minz / CELL); cz <= Math.floor(h.maxz / CELL); cz++) {
          const k = this.key(cx, cz);
          let arr = this.hullGrid.get(k);
          if (!arr) this.hullGrid.set(k, (arr = []));
          arr.push(h);
        }
    }
  }

  /** Highest drivable surface below yRef (+step tolerance). */
  surfaceAt(x: number, z: number, yRef = 1e9, out?: SurfaceInfo): SurfaceInfo {
    const res = out ?? { h: 0, type: 'grass' as SurfaceType, edge: -1 };
    const th = terrainHeight(x, z);
    res.h = th; res.edge = -1;
    if (th < -0.35) res.type = 'water';
    else if (sandFactor(x, z) > 0.5) res.type = 'sand';
    else if (urbanFactor(x, z) > 0.5) res.type = 'paved';
    else res.type = 'grass';
    const k = this.key(Math.floor(x / CELL), Math.floor(z / CELL));
    const segs = this.grid.get(k);
    const lim = yRef + 1.3;
    let roadH = -1e9, roadE = -1, swH = -1e9, swE = -1;
    if (segs) {
      // Per edge, only the nearest segment counts: a neighbouring segment's clamped end point is
      // also "on the road" near a joint, and taking the max of those turned every slope into a
      // staircase of sample heights (the bridge wobble). Different edges (overpasses) still compete.
      const near = this.nearTmp; near.length = 0;
      for (const s of segs) {
        const r = distToSegment(x, z, s.ax, s.az, s.bx, s.bz);
        if (r.d >= s.hw + s.sw) continue;
        let k = 0;
        while (k < near.length && near[k].e !== s.e) k++;
        if (k === near.length) near.push({ e: s.e, d: r.d, h: s.ha + (s.hb - s.ha) * r.t, s });
        else if (r.d < near[k].d) { near[k].d = r.d; near[k].h = s.ha + (s.hb - s.ha) * r.t; near[k].s = s; }
      }
      for (const n of near) {
        const s = n.s;
        if (n.d < s.hw) {
          const h = n.h + ROAD_Y;
          if (h <= lim && h > roadH) { roadH = h; roadE = s.e; }
        } else if (s.sw > 0) {
          const h = n.h + SIDEWALK_Y;
          if (h <= lim && h > swH) { swH = h; swE = s.e; }
        }
      }
    }
    const hulls = this.hullGrid.get(k);
    if (hulls) {
      for (const hu of hulls) {
        if (x < hu.minx || x > hu.maxx || z < hu.minz || z > hu.maxz) continue;
        if (!pointInConvex(hu.pts, x, z)) continue;
        const h = this.nodes[hu.node].h + ROAD_Y;
        if (h <= lim && h > roadH) { roadH = h; roadE = this.nodes[hu.node].edges[0]; }
      }
    }
    if (roadE >= 0 && swH < roadH + 0.5) swE = -1;
    if (swE >= 0 && swH > res.h - 0.05 && swH > roadH) { res.h = swH; res.type = 'sidewalk'; res.edge = swE; }
    else if (roadE >= 0 && roadH > res.h - 0.1) { res.h = roadH; res.type = 'road'; res.edge = roadE; }
    return res;
  }

  /** nearest road edge point */
  nearest(x: number, z: number, maxR = 400, preferGround = false) {
    let best = null as { e: RoadEdge; s: number; d: number; x: number; z: number } | null;
    for (let r = 1; r * CELL <= maxR + CELL; r++) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
        const segs = this.grid.get(this.key(i, j));
        if (!segs) continue;
        for (const s of segs) {
          const e = this.edges[s.e];
          if (preferGround && e.elevated) continue;
          const q = distToSegment(x, z, s.ax, s.az, s.bx, s.bz);
          if (!best || q.d < best.d) {
            const a = e.pts[s.i], b = e.pts[s.i + 1];
            best = { e, s: a.s + (b.s - a.s) * q.t, d: q.d, x: q.cx, z: q.cz };
          }
        }
      }
      if (best && best.d < r * CELL) break;
    }
    return best;
  }

  laneOffset(e: RoadEdge, lane: number) {
    const k = KINDS[e.kind];
    return k.median / 2 + (lane + 0.5) * k.laneW;
  }

  /** world position of a lane at distance `d` travelled along edge in direction dir */
  lanePos(e: RoadEdge, dir: 1 | -1, lane: number, d: number) {
    const s = dir === 1 ? d : e.length - d;
    const p = this.pointAt(e, s);
    const tx = p.tx * dir, tz = p.tz * dir;
    const off = this.laneOffset(e, lane);
    return { x: p.x - tz * off, z: p.z + tx * off, h: p.h + ROAD_Y, tx, tz };
  }
}

export function convexHull(points: { x: number; z: number }[]) {
  const pts = points.slice().sort((a, b) => (a.x === b.x ? a.z - b.z : a.x - b.x));
  const cross = (o: any, a: any, b: any) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower: any[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: any[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop(); lower.pop();
  return lower.concat(upper) as { x: number; z: number }[];
}

export function pointInConvex(poly: { x: number; z: number }[], x: number, z: number) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const c = (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x);
    if (c !== 0) {
      const s = c > 0 ? 1 : -1;
      if (sign === 0) sign = s; else if (s !== sign) return false;
    }
  }
  return true;
}
