import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { RNG, clamp } from '../utils/math';
import { RoadNetwork } from './roads/RoadNetwork';
import { KINDS, type RoadEdge } from './roads/roadTypes';
import { landSD, MARINA } from './geo';
import { StaticColliders } from '../physics/Colliders';
import { createFacadeMaterial } from '../rendering/FacadeMaterial';
import { createSignAtlas, NEON_COLORS } from '../rendering/Atlases';
import { PALETTE } from '../config';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';

export type Zone = 'deco' | 'condo' | 'tower' | 'midrise' | 'house' | 'strip' | 'luxury' | 'none';

export interface Spots {
  palms: { x: number; z: number; s: number; lean?: number }[];
  bushes: { x: number; z: number; s: number }[];
  seating: { x: number; z: number; ang: number }[];
  parked: { x: number; z: number; ang: number; h: number }[];
  ac: { x: number; y: number; z: number; ang: number }[];
  hedges: { x: number; z: number; ang: number; len: number }[];
  /** ground that street props must leave free: doorways and driveways out to the road (oriented boxes) */
  clear: ClearZone[];
}

/** an oriented box: centre, half width (local x), half length (local z), angle */
export interface ClearZone { x: number; z: number; hw: number; hl: number; ang: number }

/** whether (x, z), with a margin r, lies inside any of the zones */
export function inClearZone(zones: ClearZone[], x: number, z: number, r = 0) {
  for (const q of zones) {
    const dx = x - q.x, dz = z - q.z;
    if (Math.abs(dx) > q.hw + q.hl + r || Math.abs(dz) > q.hw + q.hl + r) continue;
    const c = Math.cos(q.ang), s = Math.sin(q.ang);
    if (Math.abs(dx * c - dz * s) < q.hw + r && Math.abs(dx * s + dz * c) < q.hl + r) return true;
  }
  return false;
}

interface Facade { style: number; cellW: number; cellH: number; winW: number; winH: number; ground: number; store: number; glass: THREE.Color; top: number }

const CHUNK = 450;
/** how far a doorway or driveway is kept clear from the building's front, out across the sidewalk (m) */
const DOOR_PATH = 13;

export class BuildingSystem {
  group = new THREE.Group();
  private chunks = new Map<string, GeoBuilder>();
  private neon = new GeoBuilder();
  private signs = new GeoBuilder();
  private flat = new GeoBuilder(); // driveways, parking lots, pools
  private pools = new GeoBuilder();
  private placed = new StaticColliders();
  private rng = new RNG(1337);
  private atlas = createSignAtlas();
  count = 0;

  constructor(private net: RoadNetwork, private colliders: StaticColliders, private spots: Spots) {}

  private zoneFor(e: RoadEdge, x: number, z: number, side: number, nx: number): Zone {
    const k = e.kind;
    if (k === 'highway' || k === 'ramp' || k === 'bridge' || k === 'bridge1') return 'none';
    if (x > 300) {
      if (k === 'oceandrive') return nx < 0 ? 'deco' : 'none';
      if (k === 'avenue') return nx > 0 ? 'condo' : 'deco';
      if (k === 'street') return x < 420 && nx < 0 ? 'luxury' : 'midrise';
      if (k === 'local') return x > 560 ? 'deco' : 'midrise';
      return 'midrise';
    }
    if (x < -1060) return 'strip';
    if (z < -1180) return x > -330 ? 'luxury' : 'midrise';
    if (z < -860) return 'condo';
    if (z < -600) return x > -300 ? 'condo' : 'midrise';
    if (z < 300) {
      if (x > -175 && nx > 0) return 'condo';
      if (x < -790) return 'midrise';
      return 'tower';
    }
    if (z < 540) return 'midrise';
    if (k === 'boulevard' && nx > 0) return 'condo';
    return 'house';
  }

  private builder(x: number, z: number) {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let b = this.chunks.get(key);
    if (!b) {
      b = new GeoBuilder();
      b.addAttr('aWin', 4, [0, 0, 0, 0]);
      b.addAttr('aWin2', 4, [0, 0, 0, 0]);
      b.addAttr('aGlass', 4, [0.5, 0.6, 0.7, 0]);
      this.chunks.set(key, b);
    }
    return b;
  }

  /** facade box */
  private fbox(b: GeoBuilder, x: number, y: number, z: number, sx: number, sy: number, sz: number, ang: number, color: number | THREE.Color, F: Facade | null, faces = [1, 1, 1, 1, 1, 0]) {
    b.setColor(color);
    b.set('aWin', F ? [F.cellW, F.cellH, F.winW, F.winH] : [1, 1, 0, 0]);
    b.set('aGlass', F ? [F.glass.r, F.glass.g, F.glass.b, F.top] : [0.5, 0.6, 0.7, 0]);
    b.box(x, y, z, sx, sy, sz, ang, faces, (face) => {
      const w = face < 2 ? sz : sx;
      if (face >= 4 || !F) b.set('aWin2', [0, 0, w, 0]);
      else b.set('aWin2', [F.style, F.ground, w, F.store]);
    });
  }

  private plain(b: GeoBuilder, x: number, y: number, z: number, sx: number, sy: number, sz: number, ang: number, color: number | THREE.Color, faces = [1, 1, 1, 1, 1, 1]) {
    this.fbox(b, x, y, z, sx, sy, sz, ang, color, null, faces);
  }

  /** lay out every lot; `pause` lets the loading screen repaint between streets */
  async generate(pause: () => Promise<void> = async () => {}) {
    const net = this.net;
    for (const e of net.edges) {
      await pause();
      const k = KINDS[e.kind];
      if (e.elevated) continue;
      const tA = net.nodes[e.a].trim + 4, tB = net.nodes[e.b].trim + 4;
      for (const side of [-1, 1]) {
        let s = tA + this.rng.range(0, 6);
        while (s < e.length - tB) {
          const p = net.pointAt(e, s);
          const nx = -p.tz * side, nz = p.tx * side;
          const zone = this.zoneFor(e, p.x, p.z, side, nx);
          const spec = this.lotSpec(zone);
          if (!spec) { s += 30; continue; }
          const W = spec.w, D = spec.d;
          const sc = s + W / 2;
          if (sc + W / 2 > e.length - tB) break;
          const pc = net.pointAt(e, sc);
          const nxc = -pc.tz * side, nzc = pc.tx * side;
          const off = e.halfW + k.sidewalk + spec.setback + D / 2;
          const cx = pc.x + nxc * off, cz = pc.z + nzc * off;
          const ang = Math.atan2(-nxc, -nzc); // local +z faces the road
          if (this.lotFree(cx, cz, W / 2, D / 2, ang, zone)) {
            this.placed.addBox(cx, cz, W / 2 + 1, D / 2 + 1, ang, -10, 1000);
            this.build(zone, cx, cz, ang, W, D, { x: pc.x + nxc * (e.halfW + 0.5), z: pc.z + nzc * (e.halfW + 0.5), sw: k.sidewalk, edge: e });
            s += W + spec.gap;
          } else s += 7;
        }
      }
    }
    await pause();
    this.finish();
  }

  private lotSpec(zone: Zone) {
    const r = this.rng;
    switch (zone) {
      case 'deco': return { w: r.range(20, 32), d: r.range(24, 34), setback: 0.6, gap: r.range(1.5, 5) };
      case 'condo': return { w: r.range(30, 42), d: r.range(26, 34), setback: r.range(4, 9), gap: r.range(8, 16) };
      case 'tower': return { w: r.range(32, 48), d: r.range(30, 44), setback: r.range(1, 4), gap: r.range(3, 8) };
      case 'midrise': return { w: r.range(16, 28), d: r.range(18, 26), setback: 0.4, gap: r.range(1, 4) };
      case 'house': return { w: r.range(20, 25), d: r.range(26, 32), setback: 0.5, gap: r.range(0.5, 2) };
      case 'luxury': return { w: r.range(30, 40), d: r.range(28, 36), setback: 1, gap: r.range(1, 3) };
      case 'strip': return { w: r.range(55, 85), d: r.range(55, 65), setback: 2, gap: r.range(15, 40) };
      default: return null;
    }
  }

  private lotFree(cx: number, cz: number, hx: number, hz: number, ang: number, zone: Zone) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const minLand = zone === 'luxury' || zone === 'house' || zone === 'condo' ? 2 : 5;
    const step = 5;
    for (let lx = -hx; lx <= hx + 0.01; lx += Math.max(1, (2 * hx) / Math.ceil((2 * hx) / step))) {
      for (let lz = -hz; lz <= hz + 0.01; lz += Math.max(1, (2 * hz) / Math.ceil((2 * hz) / step))) {
        const x = cx + lx * c + lz * s, z = cz - lx * s + lz * c;
        if (landSD(x, z) < minLand) return false;
        const sf = this.net.surfaceAt(x, z);
        if (sf.type === 'road' || sf.type === 'sidewalk') return false;
        // marina basin promenade
        if (x > MARINA.x0 - 8 && x < MARINA.x1 + 90 && z > MARINA.z0 - 8 && z < MARINA.z1 + 8) return false;
      }
    }
    const tmp: any[] = [];
    this.placed.collideBox(cx, cz, hx, hz, ang, 0, 10, tmp);
    if (tmp.length) return false;
    tmp.length = 0;
    this.colliders.collideBox(cx, cz, hx, hz, ang, 0, 10, tmp);
    return tmp.length === 0;
  }

  private build(zone: Zone, cx: number, cz: number, ang: number, W: number, D: number, road: { x: number; z: number; sw: number; edge: RoadEdge }) {
    this.count++;
    // the front door looks onto the road: keep a path from it across the sidewalk free of props
    const door = this.L(cx, cz, ang, 0, D / 2 + DOOR_PATH / 2 - 1);
    this.spots.clear.push({ x: door.x, z: door.z, hw: 1.9, hl: DOOR_PATH / 2, ang });
    switch (zone) {
      case 'deco': return this.deco(cx, cz, ang, W, D, road);
      case 'condo': return this.condo(cx, cz, ang, W, D);
      case 'tower': return this.tower(cx, cz, ang, W, D);
      case 'midrise': return this.midrise(cx, cz, ang, W, D);
      case 'house': return this.house(cx, cz, ang, W, D, false);
      case 'luxury': return this.house(cx, cz, ang, W, D, true);
      case 'strip': return this.strip(cx, cz, ang, W, D);
    }
  }

  private L(cx: number, cz: number, ang: number, lx: number, lz: number) {
    const c = Math.cos(ang), s = Math.sin(ang);
    return { x: cx + lx * c + lz * s, z: cz - lx * s + lz * c };
  }

  private neonBar(x: number, y: number, z: number, sx: number, sy: number, sz: number, ang: number, color: string | number) {
    this.neon.setColor(new THREE.Color(color as any));
    this.neon.box(x, y, z, sx, sy, sz, ang, [1, 1, 1, 1, 1, 1]);
  }

  private sign(x: number, y: number, z: number, w: number, h: number, ang: number, index: number) {
    const uv = this.atlas.uvOf(index);
    const c = Math.cos(ang), s = Math.sin(ang);
    const hw = w / 2, hh = h / 2;
    // facing local +z
    const P = (lx: number, ly: number) => [x + lx * c, y + ly, z - lx * s];
    const nx = s, nz = c;
    const b = this.signs;
    const i0 = b.vert(...(P(-hw, -hh) as [number, number, number]), nx, 0, nz, uv.u0, uv.v0);
    b.vert(...(P(hw, -hh) as [number, number, number]), nx, 0, nz, uv.u1, uv.v0);
    b.vert(...(P(hw, hh) as [number, number, number]), nx, 0, nz, uv.u1, uv.v1);
    b.vert(...(P(-hw, hh) as [number, number, number]), nx, 0, nz, uv.u0, uv.v1);
    b.quadIdx(i0, i0 + 1, i0 + 2, i0 + 3);
  }

  // ───────────────────────────── ART DECO HOTEL ─────────────────────────────
  private deco(cx: number, cz: number, ang: number, W: number, D: number, road: { x: number; z: number; sw: number; edge: RoadEdge }) {
    const r = this.rng;
    const b = this.builder(cx, cz);
    const isOD = road.edge.kind === 'oceandrive';
    const floors = isOD ? r.int(3, 5) : r.int(2, 4);
    const fh = 3.3, gTop = 4.2;
    const H = gTop + (floors - 1) * fh + 1.4;
    const color = new THREE.Color(r.pick(PALETTE.pastels));
    const trim = new THREE.Color(r.pick([0xffffff, 0xfff6e8, 0xf2fbff])).lerp(color, 0.15);
    const accent = new THREE.Color(r.pick(PALETTE.pastels)).multiplyScalar(0.9);
    const F: Facade = { style: 1, cellW: r.pick([2.4, 2.8, 3.2]), cellH: fh, winW: r.range(0.42, 0.6), winH: r.range(0.45, 0.6), ground: gTop, store: 1, glass: new THREE.Color(r.pick(PALETTE.glass)), top: H - 1.2 };
    const P = (lx: number, lz: number) => this.L(cx, cz, ang, lx, lz);
    // main block
    this.fbox(b, cx, H / 2, cz, W, H, D, ang, color, F);
    // eyebrows across the front
    for (let f = 1; f < floors; f++) {
      const y = gTop + (f - 1) * fh + fh * 0.88;
      const p = P(0, D / 2 + 0.35);
      this.plain(b, p.x, y, p.z, W - 0.6, 0.16, 0.75, ang, trim);
    }
    // entrance canopy over ground floor
    {
      const p = P(0, D / 2 + 1.2);
      this.plain(b, p.x, gTop - 0.15, p.z, W * 0.9, 0.3, 2.4, ang, trim);
    }
    // pilasters
    const nP = W > 26 ? 4 : 2;
    for (let i = 0; i < nP; i++) {
      const lx = -W / 2 + 0.5 + (i * (W - 1)) / (nP - 1);
      const p = P(lx, D / 2 + 0.2);
      this.plain(b, p.x, H / 2 + 0.3, p.z, 0.7, H + 0.6, 0.5, ang, trim);
    }
    // central fin / tower
    const finW = r.range(2.6, 4.2);
    const finH = H + r.range(3, 7);
    const fp = P(r.chance(0.6) ? 0 : (W / 2 - finW) * r.pick([-1, 1]), D / 2 - 0.6);
    this.plain(b, fp.x, finH / 2, fp.z, finW, finH, 2.4, ang, accent);
    // stepped crown
    const sp = P(0, D * 0.1);
    this.plain(b, sp.x, H + 0.6, sp.z, W * 0.5, 1.2, D * 0.4, ang, trim);
    this.plain(b, sp.x, H + 1.6, sp.z, W * 0.3, 0.8, D * 0.25, ang, accent);
    // parapet band (colored stripe)
    {
      const p = P(0, D / 2 + 0.06);
      this.plain(b, p.x, H - 0.6, p.z, W, 0.5, 0.15, ang, accent, [1, 1, 1, 1, 1, 0]);
    }
    // rounded corner tower
    if (r.chance(0.4)) {
      const sideX = r.pick([-1, 1]);
      const cp = P(sideX * (W / 2 - 1.5), D / 2 - 1.5);
      b.setColor(color);
      b.set('aWin', [2.2, fh, 0.5, 0.5]);
      b.set('aWin2', [1, gTop, 3.8 * Math.PI, 0]);
      b.set('aGlass', [F.glass.r, F.glass.g, F.glass.b, H - 1.2]);
      b.cylinder(cp.x, 0, cp.z, 3.6, H + 1.2, 18, true);
      b.setColor(trim);
      b.set('aWin2', [0, 0, 1, 0]);
      for (let f = 1; f < floors; f++) b.cylinder(cp.x, gTop + (f - 1) * fh + fh * 0.88, cp.z, 3.95, 0.16, 18, true);
    }
    // neon
    const neonCol = r.pick(NEON_COLORS);
    {
      const p = P(0, D / 2 + 0.3);
      this.neonBar(p.x, H - 0.25, p.z, W * 0.96, 0.1, 0.1, ang, neonCol);
      if (r.chance(0.6)) this.neonBar(p.x, gTop + 0.25, p.z, W * 0.9, 0.08, 0.08, ang, r.pick(NEON_COLORS));
      // vertical neon on the fin
      const fp2 = P(0, 0);
      const fx = fp.x - fp2.x, fz = fp.z - fp2.z;
      const fpn = this.L(fx + cx, fz + cz, ang, 0, 1.25);
      for (const o of [-finW / 2 + 0.25, finW / 2 - 0.25]) {
        const q = this.L(fpn.x, fpn.z, ang, o, 0);
        this.neonBar(q.x, finH / 2 + 1, q.z, 0.09, finH - 3, 0.09, ang, neonCol);
      }
    }
    // name sign
    const idx = r.int(0, this.atlas.hotelCount - 1);
    {
      const p = P(0, D / 2 + 2.45);
      this.sign(p.x, gTop + 0.55, p.z, Math.min(W * 0.7, 11), Math.min(W * 0.7, 11) / 4, ang, idx);
      const p2 = P(0, D / 2 + 0.36);
      if (H > 12) this.sign(p2.x, H - 1.8, p2.z, Math.min(W * 0.55, 10), Math.min(W * 0.55, 10) / 4, ang, idx);
    }
    // outdoor seating on the sidewalk / terrace
    if (isOD) {
      for (let i = 0; i < 3; i++) {
        const lx = -W / 2 + 3 + (i * (W - 6)) / 2;
        const p = P(lx, D / 2 + 3.2 + r.range(0, 1));
        this.spots.seating.push({ x: p.x, z: p.z, ang });
      }
    }
    // AC units on the roof
    for (let i = 0; i < r.int(1, 3); i++) {
      const p = P(r.range(-W / 2 + 2, W / 2 - 2), r.range(-D / 2 + 2, -D / 4));
      this.spots.ac.push({ x: p.x, y: H, z: p.z, ang });
    }
    this.colliders.addBox(cx, cz, W / 2, D / 2, ang, -1, H, 'building');
  }

  // ───────────────────────────── CONDO TOWER ─────────────────────────────
  private condo(cx: number, cz: number, ang: number, W: number, D: number) {
    const r = this.rng;
    const b = this.builder(cx, cz);
    const P = (lx: number, lz: number) => this.L(cx, cz, ang, lx, lz);
    const podH = 7.5;
    const floors = r.int(10, 30);
    const fh = 3.15;
    const H = podH + floors * fh;
    const wall = new THREE.Color(r.pick([0xffffff, 0xf6f1e8, 0xeef6f7, 0xfbe9e1, 0xe8f0ff]));
    const glass = new THREE.Color(r.pick(PALETTE.glass));
    const accent = new THREE.Color(r.pick([0x5fc7c9, 0xf3a1b5, 0x87a9e0, 0xf2c48d]));
    // podium
    this.fbox(b, cx, podH / 2, cz, W, podH, D, ang, wall.clone().multiplyScalar(0.92), { style: 1, cellW: 4, cellH: 3.5, winW: 0.8, winH: 0.5, ground: podH, store: 1, glass, top: podH }, [1, 1, 1, 1, 1, 0]);
    const tw = W - 4, td = D - 6;
    const rounded = r.chance(0.3);
    const F: Facade = { style: 3, cellW: r.pick([2.2, 3.0]), cellH: fh, winW: 0.94, winH: r.range(0.55, 0.7), ground: podH, store: 0, glass, top: H - 0.5 };
    if (rounded) {
      b.setColor(wall);
      b.set('aWin', [F.cellW, fh, F.winW, F.winH]);
      b.set('aWin2', [3, podH, 1000, 0]);
      b.set('aGlass', [glass.r, glass.g, glass.b, H - 0.5]);
      const rad = Math.min(tw, td) / 2;
      b.cylinder(cx, podH, cz, rad, H - podH, 28, true);
      b.set('aWin2', [0, 0, 1, 0]);
      b.setColor(0xffffff);
      for (let f = 1; f < floors; f += 1) b.cylinder(cx, podH + f * fh - 0.1, cz, rad + 1.3, 0.22, 28, true);
    } else {
      this.fbox(b, cx, podH + (H - podH) / 2, cz, tw, H - podH, td, ang, wall, F);
      // balconies front & back
      for (const side of [1, -1]) {
        for (let f = 1; f < floors; f++) {
          const y = podH + f * fh - 0.1;
          const p = P(0, side * (td / 2 + 0.95));
          this.plain(b, p.x, y, p.z, tw - 1.0, 0.22, 1.9, ang, 0xffffff, [1, 1, 1, 1, 1, 1]);
          const pr = P(0, side * (td / 2 + 1.85));
          b.setColor(glass.clone().multiplyScalar(0.8));
          b.set('aWin', [1, 1, 0, 0]);
          b.set('aGlass', [glass.r, glass.g, glass.b, 999]);
          b.box(pr.x, y + 0.6, pr.z, tw - 1.0, 1.0, 0.06, ang, [1, 1, 1, 1, 1, 0], () => b.set('aWin2', [5, 0, 1, 0]));
        }
      }
      // accent vertical stripe
      const ps = P(tw / 2 - 1.2, td / 2 + 0.1);
      this.plain(b, ps.x, (podH + H) / 2, ps.z, 2.0, H - podH, 0.4, ang, accent, [1, 1, 1, 1, 1, 0]);
    }
    // roof crown
    const rp = P(0, 0);
    this.plain(b, rp.x, H + 1.8, rp.z, tw * 0.5, 3.6, td * 0.5, ang, wall.clone().multiplyScalar(0.9));
    if (r.chance(0.5)) {
      const c = r.pick(NEON_COLORS);
      const pf = P(0, td * 0.25 + 0.05);
      this.neonBar(pf.x, H + 3.5, pf.z, tw * 0.5, 0.12, 0.12, ang, c);
      const pb = P(0, -td * 0.25 - 0.05);
      this.neonBar(pb.x, H + 3.5, pb.z, tw * 0.5, 0.12, 0.12, ang, c);
    }
    // palms near entrance
    for (const sx of [-1, 1]) {
      const p = P(sx * (W / 2 - 2), D / 2 + 2.5);
      this.spots.palms.push({ x: p.x, z: p.z, s: r.range(0.9, 1.2) });
    }
    this.colliders.addBox(cx, cz, W / 2, D / 2, ang, -1, H, 'building');
  }

  // ───────────────────────────── GLASS TOWER ─────────────────────────────
  private tower(cx: number, cz: number, ang: number, W: number, D: number) {
    const r = this.rng;
    const b = this.builder(cx, cz);
    const P = (lx: number, lz: number) => this.L(cx, cz, ang, lx, lz);
    const dc = Math.hypot(cx + 420, cz + 170);
    const centre = clamp(1 - dc / 520, 0, 1);
    let H = 35 + centre * centre * 170 * r.range(0.6, 1.25) + r.range(0, 30);
    if (r.chance(0.08) && centre > 0.4) H += 60;
    const glass = new THREE.Color(r.pick(PALETTE.glass));
    const frame = new THREE.Color(r.pick([0xe9eef2, 0xc8d2da, 0x8a96a3, 0xf2efe8, 0x2c3440]));
    const podH = 8;
    const F = (top: number): Facade => ({ style: 2, cellW: r.pick([1.6, 1.8, 2.2]), cellH: 3.9, winW: 0.9, winH: r.range(0.62, 0.82), ground: podH, store: 0, glass, top });
    // podium with storefront
    this.fbox(b, cx, podH / 2, cz, W, podH, D, ang, frame.clone().lerp(new THREE.Color(0xf4efe6), 0.6), { style: 1, cellW: 5, cellH: 4, winW: 0.8, winH: 0.6, ground: podH, store: 1, glass, top: podH }, [1, 1, 1, 1, 1, 0]);
    const kind = r.next();
    if (kind < 0.22) {
      // cylindrical tower
      const rad = Math.min(W, D) / 2 - 2;
      b.setColor(frame);
      b.set('aWin', [1.8, 3.9, 0.9, 0.75]);
      b.set('aWin2', [2, podH, 1000, 0]);
      b.set('aGlass', [glass.r, glass.g, glass.b, H]);
      b.cylinder(cx, podH, cz, rad, H - podH, 32, true);
      b.setColor(frame);
      b.set('aWin2', [0, 0, 1, 0]);
      b.cylinder(cx, H, cz, rad * 0.7, 4, 24, true);
      this.neonBar(cx, H + 0.3, cz, 0.1, 0.1, 0.1, 0, '#ffffff');
      this.colliders.addCircle(cx, cz, rad, -1, H, 'building');
      this.colliders.addBox(cx, cz, W / 2, D / 2, ang, -1, podH, 'building');
    } else {
      // stacked setbacks
      const tiers = r.int(1, 3);
      let y = podH, w = W - 2, d = D - 2;
      for (let t = 0; t < tiers; t++) {
        const th = t === tiers - 1 ? H - y : (H - podH) * r.range(0.35, 0.55);
        this.fbox(b, cx, y + th / 2, cz, w, th, d, ang, frame, F(y + th));
        // horizontal fins every few floors for some towers
        if (kind > 0.75) {
          for (let fy = y + 7.8; fy < y + th - 1; fy += 7.8) this.plain(b, cx, fy, cz, w + 0.6, 0.25, d + 0.6, ang, frame);
        }
        y += th;
        w *= r.range(0.7, 0.86);
        d *= r.range(0.7, 0.86);
      }
      // crown
      const crown = r.next();
      if (crown < 0.35) {
        this.plain(b, cx, H + 3, cz, w * 0.8, 6, d * 0.8, ang, frame);
        b.setColor(0xdfe4e8); b.set('aWin2', [0, 0, 1, 0]);
        b.cylinder(cx, H + 6, cz, 0.5, r.range(15, 35), 8, true, 0.12);
      } else if (crown < 0.7) {
        // lit crown band
        this.plain(b, cx, H + 2.5, cz, w * 1.02, 5, d * 1.02, ang, frame.clone().multiplyScalar(0.7));
        const c = r.pick(NEON_COLORS);
        for (const sz of [-1, 1]) {
          const p = P(0, sz * (d * 0.51 + 0.05));
          this.neonBar(p.x, H + 4.9, p.z, w * 1.02, 0.25, 0.1, ang, c);
          this.neonBar(p.x, H + 0.1, p.z, w * 1.02, 0.25, 0.1, ang, c);
        }
        for (const sx of [-1, 1]) {
          const p = P(sx * (w * 0.51 + 0.05), 0);
          this.neonBar(p.x, H + 4.9, p.z, 0.1, 0.25, d * 1.02, ang, c);
          this.neonBar(p.x, H + 0.1, p.z, 0.1, 0.25, d * 1.02, ang, c);
        }
      } else {
        // mechanical + helipad
        this.plain(b, cx, H + 1.5, cz, w * 0.5, 3, d * 0.5, ang, 0xb8bcc0);
        this.plain(b, cx, H + 0.15, cz, w * 0.9, 0.3, d * 0.9, ang, 0x666b70);
      }
      // aviation light
      this.neonBar(cx, H + 0.5, cz, 0.4, 0.4, 0.4, 0, '#ff2020');
      this.colliders.addBox(cx, cz, W / 2, D / 2, ang, -1, H, 'building');
    }
    for (let i = 0; i < 2; i++) {
      const p = P(r.range(-W / 2 + 3, W / 2 - 3), D / 2 + 2.2);
      this.spots.palms.push({ x: p.x, z: p.z, s: r.range(0.8, 1.1) });
    }
  }

  // ───────────────────────────── MID-RISE / SHOPS ─────────────────────────────
  private midrise(cx: number, cz: number, ang: number, W: number, D: number) {
    const r = this.rng;
    const b = this.builder(cx, cz);
    const P = (lx: number, lz: number) => this.L(cx, cz, ang, lx, lz);
    const lh = cz > 280 && cz < 540 && cx < 0;
    const floors = lh ? r.int(1, 3) : r.int(2, 6);
    const gTop = 4.4, fh = 3.3;
    const H = gTop + (floors - 1) * fh + 1.0;
    const pal = lh ? [0xffd35c, 0x4fd1c5, 0xff8a65, 0xf06292, 0x9ccc65, 0x64b5f6, 0xffb74d] : PALETTE.pastels;
    const color = new THREE.Color(r.pick(pal));
    const glass = new THREE.Color(r.pick(PALETTE.glass));
    this.fbox(b, cx, H / 2, cz, W, H, D, ang, color, { style: 1, cellW: r.pick([2.6, 3.0, 3.6]), cellH: fh, winW: r.range(0.4, 0.6), winH: r.range(0.45, 0.6), ground: gTop, store: 1, glass, top: H - 0.8 });
    // cornice
    this.plain(b, cx, H + 0.2, cz, W + 0.5, 0.4, D + 0.5, ang, color.clone().lerp(new THREE.Color(0xffffff), 0.5));
    // awning
    const awn = new THREE.Color(r.pick([0xd8344f, 0x1f8a70, 0x234e9e, 0xf2a03d, 0x111111, 0xffffff]));
    {
      const p = P(0, D / 2 + 1.0);
      b.setColor(awn);
      b.set('aWin', [1, 1, 0, 0]); b.set('aWin2', [0, 0, 1, 0]);
      const c = Math.cos(ang), s = Math.sin(ang);
      const hw = W * 0.42;
      const Q = (lx: number, ly: number, lz: number) => [p.x + lx * c + lz * s, ly, p.z - lx * s + lz * c];
      b.quad([Q(-hw, gTop - 1.4, 1.0), Q(hw, gTop - 1.4, 1.0), Q(hw, gTop - 0.4, -1.0), Q(-hw, gTop - 0.4, -1.0)]);
      b.quad([Q(-hw, gTop - 1.9, 1.0), Q(hw, gTop - 1.9, 1.0), Q(hw, gTop - 1.4, 1.0), Q(-hw, gTop - 1.4, 1.0)]);
    }
    // shop sign
    if (r.chance(0.75)) {
      const p = P(0, D / 2 + 0.12);
      const idx = this.atlas.shopOffset + r.int(0, this.atlas.shopCount - 1);
      this.sign(p.x, gTop + 0.2, p.z, Math.min(W * 0.6, 7), Math.min(W * 0.6, 7) / 4, ang, idx);
    }
    for (let i = 0; i < r.int(1, 4); i++) {
      const p = P(r.range(-W / 2 + 1.5, W / 2 - 1.5), r.range(-D / 2 + 1.5, D / 2 - 3));
      this.spots.ac.push({ x: p.x, y: H, z: p.z, ang: ang + r.pick([0, Math.PI / 2]) });
    }
    this.colliders.addBox(cx, cz, W / 2, D / 2, ang, -1, H, 'building');
  }

  // ───────────────────────────── HOUSES ─────────────────────────────
  private house(cx: number, cz: number, ang: number, W: number, D: number, luxury: boolean) {
    const r = this.rng;
    const b = this.builder(cx, cz);
    const P = (lx: number, lz: number) => this.L(cx, cz, ang, lx, lz);
    const hw = luxury ? r.range(16, 22) : r.range(10, 13.5);
    const hd = luxury ? r.range(12, 16) : r.range(9, 12);
    const floors = luxury ? 2 : r.chance(0.3) ? 2 : 1;
    const fh = 3.2;
    const H = floors * fh;
    const modern = luxury ? r.chance(0.7) : r.chance(0.25);
    const wall = new THREE.Color(modern ? r.pick([0xffffff, 0xf5f2ec, 0xeaeaea]) : r.pick([0xfff3d6, 0xf9d5c2, 0xd7f0e8, 0xfbe3ea, 0xffffff, 0xe6ecff, 0xfde7b4]));
    const glass = new THREE.Color(r.pick(PALETTE.glass));
    const hz = D / 2 - hd / 2 - (luxury ? 6 : 7); // front yard depth
    const front = this.L(cx, cz, ang, r.range(-1.5, 1.5), hz);
    const F: Facade = { style: modern ? 3 : 1, cellW: modern ? 4.2 : 3.4, cellH: fh, winW: modern ? 0.85 : 0.42, winH: modern ? 0.7 : 0.5, ground: 0.0, store: 0, glass, top: H - 0.3 };
    this.fbox(b, front.x, H / 2, front.z, hw, H, hd, ang, wall, F);
    if (modern) {
      // flat roof slab with overhang + second volume offset
      this.plain(b, front.x, H + 0.2, front.z, hw + 1.2, 0.4, hd + 1.2, ang, 0xf8f8f8);
      if (luxury) {
        const q = this.L(front.x, front.z, ang, hw * 0.25, -hd * 0.1);
        this.fbox(b, q.x, H + 0.4 + fh / 2, q.z, hw * 0.6, fh, hd * 0.8, ang, wall, { ...F, ground: H + 0.4, top: H + fh });
        this.plain(b, q.x, H + 0.4 + fh + 0.2, q.z, hw * 0.6 + 1.0, 0.35, hd * 0.8 + 1.0, ang, 0xf8f8f8);
      }
    } else {
      this.hipRoof(b, front.x, H, front.z, hw + 0.9, hd + 0.9, ang, r.pick([0xb5532f, 0xc8693f, 0xa8462a, 0xd9d9d9, 0x9a5b3c]));
    }
    // garage + driveway
    const gs = r.pick([-1, 1]);
    const gx = gs * (hw / 2 + 3.2);
    const gp = this.L(front.x, front.z, ang, gx, hd / 2 - 3.2);
    this.fbox(b, gp.x, 1.6, gp.z, 6.2, 3.2, 6.4, ang, wall, null);
    if (!modern) this.hipRoof(b, gp.x, 3.2, gp.z, 6.8, 7.0, ang, 0xb5532f);
    else this.plain(b, gp.x, 3.35, gp.z, 6.8, 0.3, 7.0, ang, 0xf8f8f8);
    const gd = this.L(gp.x, gp.z, ang, 0, 3.22);
    this.plain(b, gd.x, 1.25, gd.z, 4.8, 2.5, 0.05, ang, 0xdddcd8, [1, 1, 1, 1, 0, 0]);
    // driveway (flat concrete)
    const dwLen = D / 2 - (hz + hd / 2) + 0.5;
    const dw = this.L(cx, cz, ang, gx + (front.x - cx) * 0, hz + hd / 2 + dwLen / 2);
    const dwc = this.L(front.x, front.z, ang, gx, 0);
    const dwp = this.L(dwc.x, dwc.z, ang, 0, hd / 2 + dwLen / 2);
    this.flatQuad(dwp.x, dwp.z, 5, dwLen + 2.5, ang, 0xcfcac0, 0.025);
    // the car has to get from the garage to the street: no lamp, palm or bench across the drive
    const dwk = this.L(dwc.x, dwc.z, ang, 0, hd / 2 + (dwLen + DOOR_PATH) / 2);
    this.spots.clear.push({ x: dwk.x, z: dwk.z, hw: 3, hl: (dwLen + DOOR_PATH) / 2, ang });
    void dw;
    if (r.chance(0.55)) {
      const car = this.L(dwc.x, dwc.z, ang, 0, hd / 2 + 3.8);
      this.spots.parked.push({ x: car.x, z: car.z, ang: ang + (r.chance(0.5) ? 0 : Math.PI), h: 0.03 });
    }
    // pool in the back yard
    if (luxury || r.chance(0.55)) {
      const pw = luxury ? 10 : r.range(5, 7), pd = luxury ? 5 : r.range(3, 4);
      const pp = this.L(front.x, front.z, ang, r.range(-2, 2), -hd / 2 - pd / 2 - 2.2);
      if (landSD(pp.x, pp.z) > 2) {
        this.flatQuad(pp.x, pp.z, pw + 1.6, pd + 1.6, ang, 0xf1ede4, 0.04);
        this.poolQuad(pp.x, pp.z, pw, pd, ang);
      }
    }
    // hedges / walls on lot sides
    for (const sx of [-1, 1]) {
      const hp = P(sx * (W / 2 - 0.4), 0);
      this.spots.hedges.push({ x: hp.x, z: hp.z, ang, len: D - 2 });
    }
    // yard palms & bushes
    const np = luxury ? 4 : r.int(1, 2);
    for (let i = 0; i < np; i++) {
      const p = P(r.range(-W / 2 + 2, W / 2 - 2), D / 2 - r.range(1.5, 5));
      this.spots.palms.push({ x: p.x, z: p.z, s: r.range(0.65, 1.0), lean: r.range(0, 0.35) });
    }
    for (let i = 0; i < 4; i++) {
      const p = this.L(front.x, front.z, ang, r.range(-hw / 2, hw / 2), hd / 2 + 1.0);
      this.spots.bushes.push({ x: p.x, z: p.z, s: r.range(0.6, 1.2) });
    }
    if (luxury) {
      const fence = P(0, D / 2 - 0.3);
      this.plain(b, fence.x, 0.9, fence.z, W - 8, 1.8, 0.4, ang, 0xf4efe6);
    }
    this.colliders.addBox(front.x, front.z, hw / 2, hd / 2, ang, -1, H + 3, 'building');
    this.colliders.addBox(gp.x, gp.z, 3.1, 3.2, ang, -1, 3.5, 'building');
  }

  private hipRoof(b: GeoBuilder, cx: number, y: number, cz: number, w: number, d: number, ang: number, color: number) {
    b.setColor(color);
    b.set('aWin', [1, 1, 0, 0]); b.set('aWin2', [0, 0, 1, 0]);
    const c = Math.cos(ang), s = Math.sin(ang);
    const Q = (lx: number, ly: number, lz: number) => [cx + lx * c + lz * s, y + ly, cz - lx * s + lz * c];
    const h = Math.min(w, d) * 0.28;
    const hw = w / 2, hd = d / 2;
    if (w >= d) {
      const rl = hw - hd;
      b.quad([Q(-hw, 0, hd), Q(hw, 0, hd), Q(rl, h, 0), Q(-rl, h, 0)]);
      b.quad([Q(hw, 0, -hd), Q(-hw, 0, -hd), Q(-rl, h, 0), Q(rl, h, 0)]);
      const t1 = [Q(hw, 0, hd), Q(hw, 0, -hd), Q(rl, h, 0)];
      const t2 = [Q(-hw, 0, -hd), Q(-hw, 0, hd), Q(-rl, h, 0)];
      for (const t of [t1, t2]) b.quad([t[0], t[1], t[2], t[2]]);
    } else {
      const rl = hd - hw;
      b.quad([Q(hw, 0, hd), Q(hw, 0, -hd), Q(0, h, -rl), Q(0, h, rl)]);
      b.quad([Q(-hw, 0, -hd), Q(-hw, 0, hd), Q(0, h, rl), Q(0, h, -rl)]);
      const t1 = [Q(-hw, 0, hd), Q(hw, 0, hd), Q(0, h, rl)];
      const t2 = [Q(hw, 0, -hd), Q(-hw, 0, -hd), Q(0, h, -rl)];
      for (const t of [t1, t2]) b.quad([t[0], t[1], t[2], t[2]]);
    }
  }

  private flatQuad(cx: number, cz: number, w: number, d: number, ang: number, color: number, y: number) {
    const b = this.flat;
    b.setColor(color);
    const c = Math.cos(ang), s = Math.sin(ang);
    const Q = (lx: number, lz: number) => [cx + lx * c + lz * s, y, cz - lx * s + lz * c];
    b.quad([Q(-w / 2, d / 2), Q(w / 2, d / 2), Q(w / 2, -d / 2), Q(-w / 2, -d / 2)], [[-1, 0], [-1, 0], [-1, 0], [-1, 0]]);
  }
  private poolQuad(cx: number, cz: number, w: number, d: number, ang: number) {
    const b = this.pools;
    const c = Math.cos(ang), s = Math.sin(ang);
    const Q = (lx: number, lz: number) => [cx + lx * c + lz * s, 0.07, cz - lx * s + lz * c];
    b.quad([Q(-w / 2, d / 2), Q(w / 2, d / 2), Q(w / 2, -d / 2), Q(-w / 2, -d / 2)]);
  }

  // ───────────────────────────── STRIP MALL ─────────────────────────────
  private strip(cx: number, cz: number, ang: number, W: number, D: number) {
    const r = this.rng;
    const b = this.builder(cx, cz);
    const bd = 18, H = 5.6;
    const bp = this.L(cx, cz, ang, 0, -D / 2 + bd / 2);
    const color = new THREE.Color(r.pick([0xf3e3c3, 0xe8d5c4, 0xffffff, 0xf2d0a9]));
    this.fbox(b, bp.x, H / 2, bp.z, W, H, bd, ang, color, { style: 0, cellW: 3, cellH: 3, winW: 0.5, winH: 0.5, ground: H, store: 1, glass: new THREE.Color(0x6c8fa8), top: H });
    const band = this.L(bp.x, bp.z, ang, 0, bd / 2 + 0.3);
    this.plain(b, band.x, H + 0.2, band.z, W, 1.6, 0.6, ang, new THREE.Color(r.pick([0xd8344f, 0x1f8a70, 0x234e9e, 0xf2a03d])));
    for (let i = 0; i < Math.floor(W / 16); i++) {
      const p = this.L(band.x, band.z, ang, -W / 2 + 8 + i * 16, 0.35);
      this.sign(p.x, H + 0.2, p.z, 6, 1.5, ang, this.atlas.shopOffset + r.int(0, this.atlas.shopCount - 1));
    }
    // parking lot in front
    const lot = this.L(cx, cz, ang, 0, bd / 2);
    this.flatQuad(lot.x, lot.z, W, D - bd, ang, 0x3a3a3c, 0.03);
    for (let i = 0; i < W / 3 - 1; i++) {
      const p = this.L(lot.x, lot.z, ang, -W / 2 + 2 + i * 2.9, 0);
      this.flatQuad(p.x, p.z, 0.12, 5, ang, 0xe8e8e8, 0.035);
      if (r.chance(0.35)) {
        const q = this.L(p.x, p.z, ang, 1.45, 0);
        this.spots.parked.push({ x: q.x, z: q.z, ang: ang + (r.chance(0.5) ? 0 : Math.PI), h: 0.03 });
      }
    }
    this.colliders.addBox(bp.x, bp.z, W / 2, bd / 2, ang, -1, H + 1, 'building');
  }

  private finish() {
    const facadeMat = createFacadeMaterial();
    for (const [, b] of this.chunks) {
      const m = new THREE.Mesh(b.build(), facadeMat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    }
    const neonMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    neonMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(1.1, 4.0, uNight);');
    };
    const neon = new THREE.Mesh(this.neon.build(), neonMat);
    this.group.add(neon);
    const signMat = new THREE.MeshBasicMaterial({ map: this.atlas.tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    signMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(1.15, 3.2, uNight);');
    };
    const signs = new THREE.Mesh(this.signs.build(), signMat);
    signs.renderOrder = 2;
    this.group.add(signs);
    const flatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 });
    const flat = new THREE.Mesh(this.flat.build(), flatMat);
    flat.receiveShadow = true;
    this.group.add(flat);
    const poolMat = new THREE.MeshStandardMaterial({ color: 0x29c6e0, roughness: 0.05, metalness: 0.2, emissive: 0x0a5a6a, emissiveIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
    const pools = new THREE.Mesh(this.pools.build(), poolMat);
    this.group.add(pools);
  }
}
