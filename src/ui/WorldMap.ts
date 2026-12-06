import { RoadNetwork } from '../world/roads/RoadNetwork';
import { BLIPS, drawBlip } from './Blips';
import { WORLD_HALF, landSD, sandFactor, urbanFactor, MARINA } from '../world/geo';
import type { StaticColliders } from '../physics/Colliders';

export interface BaseMap { canvas: HTMLCanvasElement; scale: number }
export interface Pt { x: number; z: number }

/** Renders the detailed paper map once: land use, water depth, buildings, roads, bridges */
export function createBaseMap(net: RoadNetwork, col: StaticColliders): BaseMap {
  const N = 4096;
  const scale = N / (WORLD_HALF * 2);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const g = canvas.getContext('2d')!;
  const R = 1024;
  const img = g.createImageData(R, R);
  for (let j = 0; j < R; j++)
    for (let i = 0; i < R; i++) {
      const x = -WORLD_HALF + ((i + 0.5) / R) * WORLD_HALF * 2;
      const z = -WORLD_HALF + ((j + 0.5) / R) * WORLD_HALF * 2;
      const d = landSD(x, z);
      let c: number[];
      if (d <= 0) {
        const t = Math.min(1, -d / 160);
        c = [Math.round(70 - 30 * t), Math.round(165 - 55 * t), Math.round(190 - 25 * t)];
        if (d > -6) c = [120, 196, 205];
      } else if (sandFactor(x, z) > 0.5) c = [226, 208, 160];
      else {
        const u = urbanFactor(x, z);
        const n = (Math.sin(x * 0.05) * Math.cos(z * 0.043) + 1) * 4;
        c = u > 0.5 ? [196 + n, 192 + n, 184 + n] : [128 + n, 160 + n, 104];
      }
      const k = (j * R + i) * 4;
      img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
    }
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = R;
  tmp.getContext('2d')!.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(tmp, 0, 0, N, N);
  const P = (x: number, z: number): [number, number] => [(x + WORLD_HALF) * scale, (z + WORLD_HALF) * scale];
  // marina docks
  g.fillStyle = '#b89a74';
  { const [x0, z0] = P(MARINA.x0, MARINA.z1 - 7); g.fillRect(x0, z0, (MARINA.x1 - MARINA.x0 + 60) * scale, 6 * scale); }
  // buildings & static objects (footprints)
  for (const c of col.all) {
    if (c.type !== 0 || (c.tag !== 'building' && c.tag !== 'car')) continue;
    if (c.hx > 200 || c.hz > 200) continue;
    const [px, pz] = P(c.x, c.z);
    g.save();
    g.translate(px, pz);
    g.rotate(-c.ang);
    const tall = c.y1 > 40;
    g.fillStyle = c.tag === 'car' ? 'rgba(90,90,100,0.6)' : tall ? '#7b7f8c' : '#a3a1a6';
    g.fillRect(-c.hx * scale, -c.hz * scale, c.hx * 2 * scale, c.hz * 2 * scale);
    if (c.tag === 'building') {
      g.strokeStyle = 'rgba(40,40,50,0.45)';
      g.lineWidth = 1;
      g.strokeRect(-c.hx * scale, -c.hz * scale, c.hx * 2 * scale, c.hz * 2 * scale);
    }
    g.restore();
  }
  // roads: casing, sidewalks, fill, centre lines
  g.lineCap = 'round'; g.lineJoin = 'round';
  const stroke = (filter: (k: string, elev: boolean) => boolean, color: string, widthM: (hw: number) => number, dash?: number[]) => {
    g.strokeStyle = color;
    g.setLineDash(dash ?? []);
    for (const e of net.edges) {
      if (!filter(e.kind, e.elevated)) continue;
      g.lineWidth = Math.max(1, widthM(e.halfW) * scale);
      g.beginPath();
      e.pts.forEach((p, i) => { const [x, z] = P(p.x, p.z); if (i) g.lineTo(x, z); else g.moveTo(x, z); });
      g.stroke();
    }
    g.setLineDash([]);
  };
  const ground = (k: string, el: boolean) => !el && k !== 'highway' && k !== 'ramp';
  const elev = (k: string, el: boolean) => el || k === 'highway' || k === 'ramp';
  stroke(ground, '#e6e1d6', (hw) => hw * 2 + 7);
  stroke(ground, '#3a3d45', (hw) => hw * 2 + 1.2);
  stroke(ground, '#5b5f69', (hw) => hw * 2);
  stroke(elev, '#1f2026', (hw) => hw * 2 + 4);
  stroke(elev, '#f0b43c', (hw) => hw * 2);
  stroke((k) => k === 'highway', '#fff3c4', () => 0.5, [12, 10]);
  stroke((k, el) => !el && (k === 'boulevard' || k === 'avenue'), '#e3c35a', () => 0.45);
  // intersections
  g.fillStyle = '#5b5f69';
  for (const n of net.nodes) {
    if (!n.hull || n.h > 1) continue;
    g.beginPath();
    n.hull.forEach((p, i) => { const [x, z] = P(p.x, p.z); if (i) g.lineTo(x, z); else g.moveTo(x, z); });
    g.closePath(); g.fill();
  }
  return { canvas, scale };
}

/** Dijkstra over the road graph, returning a polyline from A to B */
export class Router {
  private adj: { to: number; e: number; w: number }[][] = [];
  constructor(private net: RoadNetwork) {
    this.adj = net.nodes.map(() => []);
    for (const e of net.edges) {
      this.adj[e.a].push({ to: e.b, e: e.id, w: e.length });
      this.adj[e.b].push({ to: e.a, e: e.id, w: e.length });
    }
  }

  route(from: Pt, to: Pt): { pts: Pt[]; length: number } | null {
    const A = this.net.nearest(from.x, from.z, 800), B = this.net.nearest(to.x, to.z, 800);
    if (!A || !B) return null;
    const N = this.net.nodes.length;
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const prevE = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    // seed with both ends of the start edge
    dist[A.e.a] = A.s; dist[A.e.b] = A.e.length - A.s;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < N; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0) break;
      done[u] = 1;
      for (const n of this.adj[u]) {
        const d = dist[u] + n.w;
        if (d < dist[n.to]) { dist[n.to] = d; prev[n.to] = u; prevE[n.to] = n.e; }
      }
    }
    const viaA = dist[B.e.a] + B.s, viaB = dist[B.e.b] + (B.e.length - B.s);
    const endNode = viaA <= viaB ? B.e.a : B.e.b;
    if (!isFinite(Math.min(viaA, viaB))) return null;
    // walk back
    const chainNodes: number[] = [];
    for (let n = endNode; n >= 0; n = prev[n]) chainNodes.unshift(n);
    const pts: Pt[] = [{ x: from.x, z: from.z }, { x: A.x, z: A.z }];
    // partial start edge to first node
    const first = chainNodes[0];
    const sEdge = (e: typeof A.e, s0: number, s1: number) => {
      const step = s1 > s0 ? 6 : -6;
      for (let s = s0; step > 0 ? s < s1 : s > s1; s += step) { const p = this.net.pointAt(e, s); pts.push({ x: p.x, z: p.z }); }
      const p = this.net.pointAt(e, s1); pts.push({ x: p.x, z: p.z });
    };
    sEdge(A.e, A.s, first === A.e.a ? 0 : A.e.length);
    for (let i = 1; i < chainNodes.length; i++) {
      const n = chainNodes[i];
      const e = this.net.edges[prevE[n]];
      const forward = e.a === chainNodes[i - 1];
      const src = forward ? e.pts : [...e.pts].reverse();
      for (const p of src) pts.push({ x: p.x, z: p.z });
    }
    sEdge(B.e, endNode === B.e.a ? 0 : B.e.length, B.s);
    pts.push({ x: to.x, z: to.z });
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    return { pts, length };
  }
}

const LABELS: { name: string; x: number; z: number; big?: boolean }[] = [
  { name: 'VICE BEACH', x: 560, z: -500, big: true },
  { name: 'Ocean Drive', x: 690, z: 300 },
  { name: 'Collins Ave', x: 470, z: -100 },
  { name: 'South Pointe', x: 540, z: 1220 },
  { name: 'North Beach', x: 560, z: -1080 },
  { name: 'DOWNTOWN', x: -440, z: -150, big: true },
  { name: 'Leonida Bay', x: 140, z: 150 },
  { name: 'Bayside Marina', x: -210, z: -1035 },
  { name: 'Palm Island', x: -230, z: -1300 },
  { name: 'Edgewater', x: -560, z: -760 },
  { name: 'Little Havana', x: -560, z: 380 },
  { name: 'CORAL HEIGHTS', x: -500, z: 900, big: true },
  { name: 'Sunset Shores', x: -1125, z: 150 },
  { name: 'GULF OF LEONIDA', x: -1500, z: -400, big: true },
  { name: 'Leonida Turnpike', x: -1060, z: -300 },
  { name: 'ATLANTIC OCEAN', x: 1250, z: 0, big: true },
  { name: 'MacArthur Causeway', x: 110, z: -660 },
  { name: 'Venetian Causeway', x: 110, z: 490 },
];

/** Full-screen pause map: pan, zoom, hover info, waypoint & GPS route */
export class BigMap {
  open = false;
  waypoint: Pt | null = null;
  private el: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cx = 0; private cz = 0; // view centre (world)
  private zoom = 0.5; // screen px per metre
  private drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null;
  private hover: Pt | null = null;
  private info: HTMLDivElement;
  player: { x: number; z: number; heading: number } = { x: 0, z: 0, heading: 0 };
  route: Pt[] | null = null;
  onWaypoint: (p: Pt | null) => void = () => {};

  constructor(private base: BaseMap, private net: RoadNetwork, private districtAt: (x: number, z: number) => { name: string; sub: string }) {
    this.el = document.createElement('div');
    this.el.id = 'bigmap';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <canvas></canvas>
      <div class="bm-header"><span class="bm-title">HEATWAVE</span><span class="bm-sub">MAP</span></div>
      <div class="bm-info"></div>
      <div class="bm-legend">
        <div><i style="background:#f0b43c"></i>Turnpike / ramps</div>
        <div><i style="background:#5b5f69"></i>Streets</div>
        <div><i style="background:#7b7f8c"></i>High-rise</div>
        <div><i style="background:#e2d0a0"></i>Beach</div>
        <div><i style="background:#c13bff"></i>GPS route</div>
      </div>
      <div class="bm-help"><b>Click</b> set waypoint &nbsp; <b>Right-click</b> clear &nbsp; <b>Drag</b> pan &nbsp; <b>Scroll / + -</b> zoom &nbsp; <b>Space</b> center on you &nbsp; <b>M / Esc</b> close</div>`;
    document.body.appendChild(this.el);
    this.cv = this.el.querySelector('canvas')!;
    this.ctx = this.cv.getContext('2d')!;
    this.info = this.el.querySelector('.bm-info')!;
    const toWorld = (sx: number, sy: number): Pt => ({ x: this.cx + (sx - this.cv.width / 2) / this.zoom, z: this.cz + (sy - this.cv.height / 2) / this.zoom });
    this.cv.addEventListener('mousedown', (e) => { if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: false }; });
    window.addEventListener('mousemove', (e) => {
      if (!this.open) return;
      const r = this.cv.getBoundingClientRect();
      const dpr = this.cv.width / r.width;
      this.hover = toWorld((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr);
      if (this.drag) {
        const dx = (e.clientX - this.drag.x) * dpr, dy = (e.clientY - this.drag.y) * dpr;
        if (Math.abs(dx) + Math.abs(dy) > 4) this.drag.moved = true;
        this.cx = this.drag.cx - dx / this.zoom;
        this.cz = this.drag.cz - dy / this.zoom;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (!this.open || !this.drag) return;
      if (!this.drag.moved && e.button === 0) {
        const r = this.cv.getBoundingClientRect();
        const dpr = this.cv.width / r.width;
        this.setWaypoint(toWorld((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr));
      }
      this.drag = null;
    });
    this.cv.addEventListener('contextmenu', (e) => { e.preventDefault(); this.setWaypoint(null); });
    this.cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.cv.getBoundingClientRect();
      const dpr = this.cv.width / r.width;
      const sx = (e.clientX - r.left) * dpr, sy = (e.clientY - r.top) * dpr;
      const before = toWorld(sx, sy);
      this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.0015));
      const after = toWorld(sx, sy);
      this.cx += before.x - after.x; this.cz += before.z - after.z;
    }, { passive: false });
  }

  private setZoom(z: number) {
    const fit = Math.min(this.cv.width, this.cv.height) / (WORLD_HALF * 2);
    this.zoom = Math.max(fit * 0.9, Math.min(6, z));
  }

  setWaypoint(p: Pt | null) {
    if (p) {
      // snap to the nearest road
      const n = this.net.nearest(p.x, p.z, 600);
      if (n) p = { x: n.x, z: n.z };
    }
    this.waypoint = p;
    this.onWaypoint(p);
  }

  toggle(force?: boolean) {
    this.open = force ?? !this.open;
    this.el.classList.toggle('hidden', !this.open);
    if (this.open) {
      this.resize();
      this.cx = this.player.x; this.cz = this.player.z;
      this.setZoom(Math.min(this.cv.width, this.cv.height) / 1600);
      document.exitPointerLock?.();
    }
  }

  private resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.cv.width = Math.round(innerWidth * dpr);
    this.cv.height = Math.round(innerHeight * dpr);
  }

  /** keyboard handling while open (called each frame by the game) */
  keys(down: (...c: string[]) => boolean, hit: (c: string) => boolean, dt: number) {
    const pan = (600 / this.zoom) * dt;
    if (down('KeyW', 'ArrowUp')) this.cz -= pan;
    if (down('KeyS', 'ArrowDown')) this.cz += pan;
    if (down('KeyA', 'ArrowLeft')) this.cx -= pan;
    if (down('KeyD', 'ArrowRight')) this.cx += pan;
    if (down('Equal', 'NumpadAdd', 'KeyE')) this.setZoom(this.zoom * (1 + dt * 2));
    if (down('Minus', 'NumpadSubtract', 'KeyQ')) this.setZoom(this.zoom / (1 + dt * 2));
    if (hit('Space')) { this.cx = this.player.x; this.cz = this.player.z; }
    if (hit('Enter') && this.hover) this.setWaypoint(this.hover);
    this.cx = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.cx));
    this.cz = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.cz));
  }

  draw(t: number) {
    if (!this.open) return;
    const c = this.ctx, W = this.cv.width, H = this.cv.height;
    const k = this.base.scale;
    c.fillStyle = '#286ea5';
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(W / 2, H / 2);
    c.scale(this.zoom / k, this.zoom / k);
    c.translate(-(this.cx + WORLD_HALF) * k, -(this.cz + WORLD_HALF) * k);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.base.canvas, 0, 0);
    c.restore();
    const S = (x: number, z: number): [number, number] => [W / 2 + (x - this.cx) * this.zoom, H / 2 + (z - this.cz) * this.zoom];
    const ui = Math.min(2, Math.max(1, W / 1600));
    // route
    if (this.route && this.route.length > 1) {
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (const [w, col] of [[9 * ui, 'rgba(40,0,60,0.55)'], [5 * ui, '#c13bff']] as [number, string][]) {
        c.strokeStyle = col; c.lineWidth = w;
        c.beginPath();
        this.route.forEach((p, i) => { const [x, y] = S(p.x, p.z); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
        c.stroke();
      }
    }
    // labels
    c.textAlign = 'center';
    for (const L of LABELS) {
      const [x, y] = S(L.x, L.z);
      if (x < -200 || x > W + 200 || y < -50 || y > H + 50) continue;
      const big = !!L.big;
      if (!big && this.zoom < 0.35) continue;
      c.font = `${big ? 700 : 600} ${Math.round((big ? 22 : 14) * ui)}px Oswald, sans-serif`;
      c.lineWidth = 4 * ui; c.strokeStyle = 'rgba(0,0,0,0.55)';
      c.fillStyle = big ? '#ffffff' : '#f6e9ff';
      const txt = big ? L.name.split('').join(String.fromCharCode(8202)) : L.name;
      c.strokeText(txt, x, y); c.fillText(txt, x, y);
    }
    // street names when zoomed in
    if (this.zoom > 1.2) {
      c.font = `600 ${Math.round(14 * ui)}px Inter, sans-serif`;
      c.fillStyle = '#ffffff';
      const seen = new Set<string>();
      for (const e of this.net.edges) {
        const mid = e.pts[Math.floor(e.pts.length / 2)];
        const [x, y] = S(mid.x, mid.z);
        if (x < 0 || x > W || y < 0 || y > H) continue;
        const key = e.name + Math.round(mid.x / 300) + Math.round(mid.z / 300);
        if (seen.has(key)) continue;
        seen.add(key);
        c.save();
        c.translate(x, y);
        let a = Math.atan2(mid.tz, mid.tx);
        if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
        c.rotate(a);
        c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 3 * ui;
        c.strokeText(e.name, 0, 4); c.fillText(e.name, 0, 4);
        c.restore();
      }
    }
    // garages and other places
    for (const b of BLIPS) {
      const [x, y] = S(b.x, b.z);
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      drawBlip(c, x, y, b.kind, 11 * ui);
      if (this.zoom > 0.6) {
        c.font = `600 ${Math.round(13 * ui)}px Oswald, sans-serif`;
        c.lineWidth = 3 * ui; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.fillStyle = '#fff';
        c.strokeText(b.name.toUpperCase(), x, y + 26 * ui); c.fillText(b.name.toUpperCase(), x, y + 26 * ui);
      }
    }
    // waypoint
    if (this.waypoint) {
      const [x, y] = S(this.waypoint.x, this.waypoint.z);
      const pulse = 1 + Math.sin(t * 5) * 0.15;
      c.fillStyle = '#c13bff'; c.strokeStyle = '#fff'; c.lineWidth = 2.5 * ui;
      c.beginPath();
      c.moveTo(x, y); c.lineTo(x - 9 * ui * pulse, y - 20 * ui * pulse); c.arc(x, y - 22 * ui * pulse, 9 * ui * pulse, Math.PI * 0.85, Math.PI * 0.15); c.closePath();
      c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y - 22 * ui * pulse, 3.5 * ui, 0, Math.PI * 2); c.fill();
    }
    // player arrow
    {
      const [x, y] = S(this.player.x, this.player.z);
      c.save();
      c.translate(x, y);
      // world heading: forward (sin h, cos h) in (x,z) = screen (sin h, cos h)
      c.rotate(Math.PI - this.player.heading);
      c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 6;
      c.fillStyle = '#ffffff'; c.strokeStyle = '#1a1a1a'; c.lineWidth = 2 * ui;
      c.beginPath(); c.moveTo(0, -13 * ui); c.lineTo(10 * ui, 11 * ui); c.lineTo(0, 5 * ui); c.lineTo(-10 * ui, 11 * ui); c.closePath();
      c.fill(); c.stroke();
      c.restore();
    }
    // hover crosshair + info
    if (this.hover) {
      const [x, y] = S(this.hover.x, this.hover.z);
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x - 12, y); c.lineTo(x + 12, y); c.moveTo(x, y - 12); c.lineTo(x, y + 12); c.stroke();
      const d = this.districtAt(this.hover.x, this.hover.z);
      const n = this.net.nearest(this.hover.x, this.hover.z, 60);
      const street = n && n.d < 25 ? n.e.name : '';
      const distP = Math.hypot(this.hover.x - this.player.x, this.hover.z - this.player.z);
      this.info.innerHTML = `<div class="bm-d">${d.name}</div><div class="bm-s">${d.sub.toUpperCase()}${street ? ' · ' + street : ''}</div><div class="bm-m">${(distP / 1609).toFixed(2)} mi from you</div>` +
        (this.waypoint && this.route ? `<div class="bm-w">Waypoint · ${(routeLen(this.route) / 1609).toFixed(2)} mi by road</div>` : '');
    }
  }
}

export function routeLen(pts: Pt[]) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return l;
}
