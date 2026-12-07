import { RoadNetwork } from '../world/roads/RoadNetwork';
import { POIS, CATEGORIES, categoryInfo, poisOf, drawPoiIcon, drawPin, type Poi, type PoiCategory, type PoiIcon } from './poi';
import { WORLD_HALF, landSD, sandFactor, urbanFactor, MARINA } from '../world/geo';
import type { StaticColliders } from '../physics/Colliders';

export interface BaseMap { canvas: HTMLCanvasElement; scale: number }
export interface Pt { x: number; z: number }

/** Renders the detailed paper map once: land use, water depth, buildings, roads, bridges */
export async function createBaseMap(net: RoadNetwork, col: StaticColliders, pause: () => Promise<void> = async () => {}): Promise<BaseMap> {
  const N = 4096;
  const scale = N / (WORLD_HALF * 2);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const g = canvas.getContext('2d')!;
  const R = 1024;
  const img = g.createImageData(R, R);
  for (let j = 0; j < R; j++) {
    if (j % 64 === 0) await pause();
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
  }
  await pause();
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

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** gamepad buttons (standard mapping) the map listens to */
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

/**
 * Full-screen pause map: pan, zoom, hover info, GPS waypoints, and the points of interest from
 * `poi.ts` — hover and click an icon for its panel, set a waypoint to its entrance, or cycle
 * through places by category from the legend, the keyboard or a gamepad.
 */
/** pictograms as images for the DOM (sidebar, panel), drawn once with the map's own icon code */
const ICON_URLS = new Map<string, string>();
const CATEGORY_ICON: Record<PoiCategory, PoiIcon> = { garage: 'spray', dealer: 'car', landmark: 'star', place: 'door' };
function iconUrl(cat: PoiCategory, icon: PoiIcon = CATEGORY_ICON[cat]) {
  const key = cat + icon;
  let u = ICON_URLS.get(key);
  if (!u) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    drawPoiIcon(c.getContext('2d')!, 32, 31, { category: cat, icon }, 26);
    u = c.toDataURL();
    ICON_URLS.set(key, u);
  }
  return u;
}

export class BigMap {
  open = false;
  waypoint: Pt | null = null;
  /** the place the waypoint leads to, if it was set from one */
  waypointPoi: Poi | null = null;
  private el: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cx = 0; private cz = 0; // view centre (world)
  private zoom = 0.5; // screen px per metre
  private drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null;
  private hover: Pt | null = null;
  private hoverPoi: Poi | null = null;
  private selected: Poi | null = null;
  /** the selection's distance by road (m), measured when it was picked */
  private selRoad: number | null = null;
  /** a category whose icons are lit on the map (hovering its tab) */
  private legendHover: PoiCategory | null = null;
  /** the Map Index: which category it lists, and whether it has keyboard / pad focus */
  private tab: PoiCategory = CATEGORIES[0].id;
  private focus = false;
  /** eased camera move towards a picked place */
  private fly: { x: number; z: number; zoom: number } | null = null;
  /** true while the gamepad drives the map: the cursor is the reticle at the screen centre */
  private padMode = false;
  private padWas: boolean[] = [];
  private info: HTMLDivElement;
  private panel: HTMLDivElement;
  private side: HTMLDivElement;
  private help: HTMLDivElement;
  player: { x: number; z: number; heading: number } = { x: 0, z: 0, heading: 0 };
  route: Pt[] | null = null;
  units: () => 'mph' | 'kmh' = () => 'mph';
  /** road distance from the player to a point, or null when unreachable */
  roadDistance: (to: Pt) => number | null = () => null;
  onWaypoint: (p: Pt | null, poi: Poi | null) => void = () => {};

  constructor(private base: BaseMap, private net: RoadNetwork, private districtAt: (x: number, z: number) => { name: string; sub: string }) {
    this.el = document.createElement('div');
    this.el.id = 'bigmap';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <canvas></canvas>
      <div class="bm-top"><span class="bm-title">HEATWAVE</span><span class="bm-page">Map</span></div>
      <div class="bm-info"></div>
      <div class="bm-side"></div>
      <div class="bm-panel hidden"></div>
      <div class="bm-help"></div>`;
    document.body.appendChild(this.el);
    this.cv = this.el.querySelector('canvas')!;
    this.ctx = this.cv.getContext('2d')!;
    this.info = this.el.querySelector('.bm-info')!;
    this.panel = this.el.querySelector('.bm-panel')!;
    this.side = this.el.querySelector('.bm-side')!;
    this.help = this.el.querySelector('.bm-help')!;
    const local = (e: MouseEvent) => {
      const r = this.cv.getBoundingClientRect();
      const dpr = this.cv.width / r.width;
      return { sx: (e.clientX - r.left) * dpr, sy: (e.clientY - r.top) * dpr, dpr };
    };
    this.cv.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: false };
      this.setFocus(false);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.open) return;
      this.setPadMode(false);
      const { sx, sy, dpr } = local(e);
      this.hover = this.toWorld(sx, sy);
      if (e.target === this.cv) this.setHoverPoi(!this.drag?.moved ? this.poiAt(sx, sy) : null);
      if (this.drag) {
        const dx = (e.clientX - this.drag.x) * dpr, dy = (e.clientY - this.drag.y) * dpr;
        if (Math.abs(dx) + Math.abs(dy) > 4) { this.drag.moved = true; this.fly = null; }
        this.cx = this.drag.cx - dx / this.zoom;
        this.cz = this.drag.cz - dy / this.zoom;
      }
      this.cv.style.cursor = this.drag?.moved ? 'grabbing' : this.hoverPoi ? 'pointer' : 'crosshair';
    });
    window.addEventListener('mouseup', (e) => {
      if (!this.open || !this.drag) return;
      if (!this.drag.moved && e.button === 0) {
        const { sx, sy } = local(e);
        const p = this.poiAt(sx, sy);
        if (p) this.select(p, false);
        else if (this.selected) this.select(null);
        else this.setWaypoint(this.toWorld(sx, sy));
      }
      this.drag = null;
    });
    this.cv.addEventListener('contextmenu', (e) => { e.preventDefault(); this.setWaypoint(null); });
    this.cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.fly = null;
      const { sx, sy } = local(e);
      const before = this.toWorld(sx, sy);
      this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.0015));
      const after = this.toWorld(sx, sy);
      this.cx += before.x - after.x; this.cz += before.z - after.z;
    }, { passive: false });
    // sidebar, panel and hint-bar buttons
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!t) return;
      const act = t.dataset.act;
      if (act === 'tab') this.setTab(t.dataset.cat as PoiCategory, true);
      else if (act === 'row') { const p = POIS.find((q) => q.id === t.dataset.id); if (p) this.select(p); }
      else if (act === 'wp') this.toggleWaypoint();
      else if (act === 'prev') this.step(-1);
      else if (act === 'next') this.step(1);
      else if (act === 'close') this.select(null);
      else if (act === 'side') this.setFocus(!this.focus);
    });
    // hovering a tab lights its icons on the map; hovering a row lights that place
    this.side.addEventListener('mouseover', (e) => {
      const t = e.target as HTMLElement;
      const tab = t.closest('[data-act="tab"]') as HTMLElement | null;
      this.legendHover = (tab?.dataset.cat as PoiCategory) ?? null;
      const row = t.closest('[data-act="row"]') as HTMLElement | null;
      this.setHoverPoi(row ? POIS.find((q) => q.id === row.dataset.id) ?? null : null);
    });
    this.side.addEventListener('mouseleave', () => { this.legendHover = null; this.setHoverPoi(null); });
  }

  private toWorld(sx: number, sy: number): Pt {
    return { x: this.cx + (sx - this.cv.width / 2) / this.zoom, z: this.cz + (sy - this.cv.height / 2) / this.zoom };
  }
  private toScreen(x: number, z: number): [number, number] {
    return [this.cv.width / 2 + (x - this.cx) * this.zoom, this.cv.height / 2 + (z - this.cz) * this.zoom];
  }
  private get ui() { return Math.min(2, Math.max(1, this.cv.width / 1600)); }

  /** the place whose icon is under a screen point */
  private poiAt(sx: number, sy: number): Poi | null {
    let best: Poi | null = null, bd = 17 * this.ui;
    for (const p of POIS) {
      const [x, y] = this.toScreen(p.x, p.z);
      const d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** the place under the cursor (map or sidebar): lit on the map and in the list */
  private setHoverPoi(p: Poi | null) {
    if (p === this.hoverPoi) return;
    this.hoverPoi = p;
    this.side.querySelectorAll('.bm-row.hov').forEach((r) => r.classList.remove('hov'));
    if (p) this.side.querySelector(`.bm-row[data-id="${p.id}"]`)?.classList.add('hov');
  }

  private setZoom(z: number) {
    const fit = Math.min(this.cv.width, this.cv.height) / (WORLD_HALF * 2);
    this.zoom = Math.max(fit * 0.9, Math.min(6, z));
  }

  private fmt(m: number) {
    if (this.units() === 'kmh') return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
    return `${(m / 1609).toFixed(m < 1609 ? 2 : 1)} mi`;
  }

  /** set a waypoint; a free point snaps to the nearest road, a place's entrance is used as it is */
  setWaypoint(p: Pt | null, poi: Poi | null = null) {
    if (p && !poi) {
      const n = this.net.nearest(p.x, p.z, 600);
      if (n) p = { x: n.x, z: n.z };
    }
    this.waypoint = p;
    this.waypointPoi = p ? poi : null;
    this.onWaypoint(p, this.waypointPoi);
    this.renderPanel();
    this.renderSide();
    this.renderHelp();
  }

  /** set the waypoint to the selected place, or remove it if it already leads there */
  private toggleWaypoint() {
    const s = this.selected;
    if (!s) return;
    if (this.waypointPoi === s) this.setWaypoint(null);
    else this.setWaypoint({ ...s.entrance }, s);
  }

  /** pick a place (or none); fly = centre the map on it. The Map Index follows the selection */
  select(p: Poi | null, fly = true) {
    this.selected = p;
    this.selRoad = p ? this.roadDistance(p.entrance) : null;
    if (p) this.tab = p.category;
    if (p && fly) this.fly = { x: p.x, z: p.z, zoom: Math.max(this.zoom, 0.9) };
    this.renderPanel();
    this.renderSide();
    this.renderHelp();
  }

  /** places of a category ordered nearest first, so cycling starts close to you */
  private ordered(c: PoiCategory) {
    const P = this.player;
    return poisOf(c).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
  }

  /** next (or previous) place of a category; starts at the nearest */
  cycleCategory(c: PoiCategory, dir = 1) {
    const list = this.ordered(c);
    if (!list.length) return;
    const i = this.selected?.category === c ? list.indexOf(this.selected) : -1;
    this.select(list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length]);
  }

  /** show a category in the Map Index; pick = also select its nearest place */
  private setTab(c: PoiCategory, pick = false) {
    this.tab = c;
    if (pick) this.cycleCategory(c);
    else this.renderSide();
  }

  /** the neighbouring category tab */
  private stepTab(dir: number) {
    const n = CATEGORIES.length, i = CATEGORIES.findIndex((c) => c.id === this.tab);
    this.setTab(CATEGORIES[(i + dir + n) % n].id, true);
  }

  /** previous or next place in the selection's category, or the nearest place of any kind */
  step(dir: number) {
    if (this.selected) { this.cycleCategory(this.selected.category, dir); return; }
    if (this.focus) { this.cycleCategory(this.tab, dir); return; }
    const P = this.player;
    const near = [...POIS].sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
    if (near) this.select(near);
  }

  /** the Map Index takes the arrows / d-pad while focused */
  private setFocus(on: boolean) {
    if (on === this.focus) return;
    this.focus = on;
    this.side.classList.toggle('focus', on);
    if (on && !this.selected) this.cycleCategory(this.tab);
    this.renderHelp();
  }

  /** Escape / B: leave the Map Index, then drop the selection, then close. True if it handled it */
  private back() {
    if (this.focus) { this.setFocus(false); return true; }
    if (this.selected) { this.select(null); return true; }
    return false;
  }

  toggle(force?: boolean) {
    this.open = force ?? !this.open;
    this.el.classList.toggle('hidden', !this.open);
    if (this.open) {
      this.resize();
      this.cx = this.player.x; this.cz = this.player.z;
      this.fly = null;
      this.setZoom(Math.min(this.cv.width, this.cv.height) / 1600);
      if (this.selected) this.selRoad = this.roadDistance(this.selected.entrance);
      this.renderSide();
      this.renderPanel();
      this.renderHelp();
      document.exitPointerLock?.();
    } else this.setFocus(false);
  }

  private resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.cv.width = Math.round(innerWidth * dpr);
    this.cv.height = Math.round(innerHeight * dpr);
  }

  private setPadMode(on: boolean) {
    if (on === this.padMode) return;
    this.padMode = on;
    this.el.classList.toggle('pad', on);
    this.renderHelp();
  }

  /** a control prompt: a keyboard key or a pad button glyph, then what it does */
  private hint(key: string, pad: string, label: string, act?: string) {
    const glyph = this.padMode ? `<b class="bm-pad bm-pad-${pad.toLowerCase().replace(/[^a-z]/g, '')}">${pad}</b>` : `<kbd>${key}</kbd>`;
    return `<span${act ? ` data-act="${act}" class="bm-hint-act"` : ''}>${glyph}${label}</span>`;
  }

  /** the hint bar: only the actions that apply right now */
  private renderHelp() {
    const s = this.selected, h: string[] = [];
    if (s) h.push(this.hint('Enter', 'A', this.waypointPoi === s ? 'Remove waypoint' : 'Set waypoint', 'wp'));
    else if (this.focus) h.push(this.hint('Enter', 'A', 'Select'));
    else h.push(this.hint('Click', 'A', 'Select / waypoint'));
    if (this.focus) {
      h.push(this.hint('↑↓', '✛', 'Places'), this.hint('←→', 'LB RB', 'Categories'));
    } else {
      h.push(this.hint('L', '▶', 'Map index', 'side'), this.hint('Z X', 'LB RB', 'Previous / next'));
      h.push(this.padMode ? this.hint('', 'LS', 'Move') : this.hint('Drag', '', 'Move'), this.padMode ? this.hint('', 'LT RT', 'Zoom') : this.hint('Scroll', '', 'Zoom'));
    }
    if (this.waypoint) h.push(this.hint('Del', 'X', 'Clear waypoint'));
    h.push(this.hint('Space', 'Y', 'Your position'));
    h.push(this.hint('Esc', 'B', this.focus || s ? 'Back' : 'Close'));
    this.help.innerHTML = h.join('');
  }

  /** the Map Index down the left: category tabs with icons, then the tab's places nearest first */
  private renderSide() {
    const cat = categoryInfo(this.tab);
    const list = this.ordered(this.tab), P = this.player;
    let h = `<div class="bm-sh"><span>Map index</span><kbd>L</kbd></div><div class="bm-tabs">`;
    for (const c of CATEGORIES) {
      h += `<button class="bm-tab${c.id === this.tab ? ' on' : ''}" data-act="tab" data-cat="${c.id}" style="--c:${c.color}" title="${c.label} (${c.key})">
        <img src="${iconUrl(c.id)}" alt=""><em>${poisOf(c.id).length}</em></button>`;
    }
    h += `</div><div class="bm-cat" style="--c:${cat.color}"><span>${cat.label}</span><em>${list.length} ${list.length === 1 ? 'place' : 'places'}</em></div><div class="bm-list">`;
    for (const p of list) {
      const on = p === this.selected, wp = p === this.waypointPoi;
      h += `<div class="bm-row${on ? ' on' : ''}${p === this.hoverPoi ? ' hov' : ''}" data-act="row" data-id="${p.id}" style="--c:${cat.color}">
        <img src="${iconUrl(p.category, p.icon)}" alt="">
        <span class="bm-rn">${esc(p.name)}<small>${esc(p.district)}</small></span>
        <span class="bm-rd">${wp ? '<i class="bm-wpdot" title="Waypoint"></i>' : ''}${this.fmt(Math.hypot(p.entrance.x - P.x, p.entrance.z - P.z))}</span></div>`;
    }
    h += `</div><div class="bm-roads"><div><i style="background:#f0b43c"></i>Turnpike</div><div><i style="background:#5b5f69"></i>Streets</div><div><i style="background:#c13bff"></i>GPS route</div></div>`;
    this.side.innerHTML = h;
    this.side.style.setProperty('--c', cat.color);
    this.side.querySelector('.bm-row.on')?.scrollIntoView({ block: 'nearest' });
  }

  /** the selected place's card on the right */
  private renderPanel() {
    const p = this.selected;
    this.panel.classList.toggle('hidden', !p);
    if (!p) return;
    const c = categoryInfo(p.category);
    const P = this.player;
    const straight = Math.hypot(p.entrance.x - P.x, p.entrance.z - P.z);
    const isWp = this.waypointPoi === p;
    const road = isWp && this.route ? routeLen(this.route) : this.selRoad;
    const list = this.ordered(p.category);
    this.panel.style.setProperty('--c', c.color);
    // restart the slide-in on every new selection
    this.panel.classList.remove('in'); void this.panel.offsetWidth; this.panel.classList.add('in');
    this.panel.innerHTML = `
      <div class="bm-ph">
        <img src="${iconUrl(p.category, p.icon)}" alt="">
        <div><div class="bm-chip">${c.one}</div><div class="bm-where">${esc(p.district)} · ${esc(p.sub)}</div></div>
        <span class="bm-of">${list.indexOf(p) + 1} / ${list.length}</span>
      </div>
      <div class="bm-name">${esc(p.name)}</div>
      <div class="bm-stats">
        <div><small>Distance</small><b>${this.fmt(straight)}</b></div>
        <div><small>By road</small><b>${road != null ? this.fmt(road) : '—'}</b></div>
        ${isWp ? '<div class="bm-wpon"><small>GPS</small><b>Active</b></div>' : ''}
      </div>
      <p>${esc(p.blurb)}</p>
      ${p.list?.length ? `<div class="bm-lt">${esc(p.listTitle ?? '')}</div><ul>${p.list.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      <div class="bm-acts">
        <button class="bm-wp${isWp ? ' on' : ''}" data-act="wp">${this.padMode ? '<b class="bm-pad bm-pad-a">A</b>' : '<kbd>Enter</kbd>'}${isWp ? 'Remove waypoint' : 'Set waypoint'}</button>
        <button data-act="prev" title="Previous">‹</button><button data-act="next" title="Next">›</button>
        <button data-act="close" title="Close">✕</button>
      </div>`;
  }

  /** keyboard and gamepad while open (called each frame); returns true when the map should close */
  keys(down: (...c: string[]) => boolean, hit: (c: string) => boolean, dt: number, gp: Gamepad | null = null): boolean {
    let close = false;
    // gamepad: edge-detected buttons, stick pan, trigger zoom
    const pressed = (i: number) => !!gp?.buttons[i]?.pressed;
    const tap = (i: number) => pressed(i) && !this.padWas[i];
    let panX = 0, panZ = 0, zoomIn = 0;
    if (gp) {
      const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
      if (Math.abs(ax) > 0.15) panX = ax;
      if (Math.abs(ay) > 0.15) panZ = ay;
      zoomIn = (gp.buttons[PAD.RT]?.value ?? 0) - (gp.buttons[PAD.LT]?.value ?? 0);
      const ry = gp.axes[3] ?? 0;
      if (Math.abs(ry) > 0.2) zoomIn -= ry;
      if (panX || panZ || Math.abs(zoomIn) > 0.05 || gp.buttons.some((b) => b.pressed)) this.setPadMode(true);
      if (this.padMode && !this.focus) {
        this.hover = this.toWorld(this.cv.width / 2, this.cv.height / 2);
        this.setHoverPoi(this.poiAt(this.cv.width / 2, this.cv.height / 2));
      }
      if (tap(PAD.A)) {
        if (this.focus) { if (this.selected) this.toggleWaypoint(); }
        else if (this.hoverPoi && this.hoverPoi !== this.selected) this.select(this.hoverPoi);
        else if (this.selected) this.toggleWaypoint();
        else if (this.hover) this.setWaypoint(this.hover);
      }
      if (tap(PAD.B) && !this.back()) close = true;
      if (tap(PAD.X)) this.setWaypoint(null);
      if (tap(PAD.Y)) this.fly = { x: this.player.x, z: this.player.z, zoom: this.zoom };
      if (this.focus) {
        if (tap(PAD.UP)) this.cycleCategory(this.tab, -1);
        if (tap(PAD.DOWN)) this.cycleCategory(this.tab, 1);
        if (tap(PAD.LB) || tap(PAD.LEFT)) this.stepTab(-1);
        if (tap(PAD.RB) || tap(PAD.RIGHT)) this.stepTab(1);
      } else {
        if (tap(PAD.LB)) this.step(-1);
        if (tap(PAD.RB)) this.step(1);
        if (tap(PAD.RIGHT)) this.setFocus(true);
        if (tap(PAD.UP) || tap(PAD.DOWN)) this.stepTab(tap(PAD.UP) ? -1 : 1);
      }
      this.padWas = gp.buttons.map((b) => b.pressed);
    }
    const pan = (600 / this.zoom) * dt;
    if (this.focus) {
      // the Map Index has the arrows: up/down through places, left/right through categories
      if (hit('ArrowUp') || hit('KeyW')) this.cycleCategory(this.tab, -1);
      if (hit('ArrowDown') || hit('KeyS')) this.cycleCategory(this.tab, 1);
      if (hit('ArrowLeft') || hit('KeyA')) this.stepTab(-1);
      if (hit('ArrowRight') || hit('KeyD')) this.stepTab(1);
    }
    const kx = (this.focus ? 0 : (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0)) + (this.focus ? 0 : panX);
    const kz = (this.focus ? 0 : (down('KeyS', 'ArrowDown') ? 1 : 0) - (down('KeyW', 'ArrowUp') ? 1 : 0)) + (this.focus ? 0 : panZ);
    if (kx || kz) { this.fly = null; this.cx += kx * pan; this.cz += kz * pan; }
    const kzoom = (down('Equal', 'NumpadAdd', 'KeyE') ? 1 : 0) - (down('Minus', 'NumpadSubtract', 'KeyQ') ? 1 : 0) + zoomIn;
    if (kzoom) { if (this.fly) this.fly.zoom = this.zoom; this.setZoom(this.zoom * (1 + dt * 2 * Math.abs(kzoom)) ** Math.sign(kzoom)); }
    if (hit('Space')) this.fly = { x: this.player.x, z: this.player.z, zoom: this.zoom };
    if (hit('KeyL')) this.setFocus(!this.focus);
    for (const c of CATEGORIES) if (hit('Digit' + c.key) || hit('Numpad' + c.key)) this.cycleCategory(c.id, down('ShiftLeft', 'ShiftRight') ? -1 : 1);
    if (hit('KeyZ') || hit('BracketLeft') || hit('PageUp')) this.step(-1);
    if (hit('KeyX') || hit('BracketRight') || hit('PageDown')) this.step(1);
    if (hit('Enter') || hit('NumpadEnter')) {
      if (this.selected) this.toggleWaypoint();
      else if (this.hoverPoi) this.select(this.hoverPoi);
      else if (this.hover && !this.focus) this.setWaypoint(this.hover);
    }
    if (hit('Backspace') || hit('Delete')) this.setWaypoint(null);
    if (hit('Escape') && !this.back()) close = true;
    if (this.fly) {
      const k = Math.min(1, dt * 7);
      this.cx += (this.fly.x - this.cx) * k;
      this.cz += (this.fly.z - this.cz) * k;
      this.setZoom(this.zoom + (this.fly.zoom - this.zoom) * k);
      if (Math.hypot(this.fly.x - this.cx, this.fly.z - this.cz) * this.zoom < 0.5 && Math.abs(this.fly.zoom - this.zoom) < 0.005) this.fly = null;
    }
    this.cx = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.cx));
    this.cz = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, this.cz));
    return close;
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
    const S = (x: number, z: number) => this.toScreen(x, z);
    const ui = this.ui;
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
    // the selected place's entrance: a dashed lead from the icon to where the GPS goes
    const sel = this.selected;
    if (sel && Math.hypot(sel.entrance.x - sel.x, sel.entrance.z - sel.z) * this.zoom > 18 * ui) {
      const [x0, y0] = S(sel.x, sel.z), [x1, y1] = S(sel.entrance.x, sel.entrance.z);
      c.strokeStyle = '#fff'; c.lineWidth = 2 * ui; c.setLineDash([5 * ui, 4 * ui]);
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]);
      c.fillStyle = categoryInfo(sel.category).color; c.strokeStyle = '#fff';
      c.beginPath(); c.arc(x1, y1, 4.5 * ui, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    // waypoint
    if (this.waypoint) {
      const [x, y] = S(this.waypoint.x, this.waypoint.z);
      drawPin(c, x, y, 9 * ui * (1 + Math.sin(t * 5) * 0.12));
    }
    // places: icons stay the same size on screen; names show when zoomed in, hovered or picked
    const order = [...POIS].sort((a, b) => (a === sel || a === this.hoverPoi ? 1 : 0) - (b === sel || b === this.hoverPoi ? 1 : 0));
    for (const p of order) {
      const [x, y] = S(p.x, p.z);
      if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
      const hov = p === this.hoverPoi, picked = p === sel, lit = this.legendHover === p.category;
      const glow = picked ? 0.6 + Math.sin(t * 4) * 0.4 : lit ? 0.5 : 0;
      drawPoiIcon(c, x, y, p, 11 * ui, glow, hov || picked ? 1.25 : 1);
      if (this.zoom > 0.6 || hov || picked || lit) {
        const name = p.name.toUpperCase();
        c.font = `600 ${Math.round(13 * ui)}px Oswald, sans-serif`;
        const ty = y + 28 * ui;
        if (hov || picked) {
          const w = c.measureText(name).width + 14 * ui;
          c.fillStyle = 'rgba(12,6,24,0.85)';
          c.fillRect(x - w / 2, ty - 13 * ui, w, 18 * ui);
          c.fillStyle = categoryInfo(p.category).color;
          c.fillRect(x - w / 2, ty + 5 * ui - 2 * ui, w, 2 * ui);
          c.fillStyle = '#fff';
          c.fillText(name, x, ty);
        } else {
          c.lineWidth = 3 * ui; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.fillStyle = '#fff';
          c.strokeText(name, x, ty); c.fillText(name, x, ty);
        }
      }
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
    // cursor: a crosshair under the mouse, or the gamepad reticle at the centre
    if (this.hover) {
      const [x, y] = S(this.hover.x, this.hover.z);
      if (this.padMode) {
        c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2 * ui;
        c.beginPath(); c.arc(x, y, 16 * ui, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.moveTo(x - 24 * ui, y); c.lineTo(x - 10 * ui, y); c.moveTo(x + 10 * ui, y); c.lineTo(x + 24 * ui, y);
        c.moveTo(x, y - 24 * ui); c.lineTo(x, y - 10 * ui); c.moveTo(x, y + 10 * ui); c.lineTo(x, y + 24 * ui); c.stroke();
      } else if (!this.hoverPoi) {
        c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x - 12, y); c.lineTo(x + 12, y); c.moveTo(x, y - 12); c.lineTo(x, y + 12); c.stroke();
      }
      const hp = this.hoverPoi;
      const at = hp ?? this.hover;
      const d = hp ? { name: hp.name, sub: `${hp.district} · ${hp.sub}` } : this.districtAt(at.x, at.z);
      const n = hp ? null : this.net.nearest(at.x, at.z, 60);
      const street = n && n.d < 25 ? n.e.name : '';
      const distP = Math.hypot(at.x - this.player.x, at.z - this.player.z);
      this.info.innerHTML = `<div class="bm-d">${esc(d.name)}</div><div class="bm-s">${esc(d.sub.toUpperCase())}${street ? ' · ' + esc(street) : ''}</div><div class="bm-m">${this.fmt(distP)} from you</div>` +
        (this.waypoint && this.route ? `<div class="bm-w">Waypoint${this.waypointPoi ? ' · ' + esc(this.waypointPoi.name) : ''} · ${this.fmt(routeLen(this.route))} by road</div>` : '');
    }
  }
}

export function routeLen(pts: Pt[]) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return l;
}
