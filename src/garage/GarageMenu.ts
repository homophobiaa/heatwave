import * as THREE from 'three';
import { LIVERIES, CARBON } from '../vehicles/paintShader';
import { AERO_MATS, TIP_FINISHES } from '../vehicles/aero';
import { PAINTS, FINISHES, RIM_STYLES, RIM_COLORS, CALIPER_COLORS, UNDERGLOW, INTERIORS, type CarMods } from '../vehicles/CarMods';
import { PERF_LEVELS, perfStats, applyPerformance, type PerfMods, type CarConfig } from '../vehicles/Performance';
import type { Garage } from './Garages';
import { worldToPlot } from '../world/plots';
import type { CarVisual } from '../vehicles/CarModel';

/** what the garage needs from the game */
export interface GarageHost {
  color: number;
  mods: CarMods;
  perf: PerfMods;
  /** the car's base physics configuration (before upgrades) */
  base: CarConfig;
  /** apply the working copy to the car (rebuild = geometry changed) */
  apply(rebuild: boolean): void;
  /** leave the garage */
  exit(): void;
  /** the car's body is a baked model: bolt-on body parts and cabin colours do not apply to it */
  baked(): boolean;
  /** the car is electric: no exhaust to tune */
  electric(): boolean;
  /** how damaged the car is, 0..1 */
  damage(): number;
  /** straighten the body and restore its health */
  repair(): void;
}

type Cam = 'overview' | 'front' | 'rear' | 'side' | 'wheel' | 'engine' | 'top' | 'interior' | 'stance' | 'exhaust' | 'pipes' | 'rearHigh';
interface Item { label: string; count: number; get(): number; set(i: number): void; value(i: number): string; cam: Cam; rebuild?: boolean; swatch?: (i: number) => number; hidden?: () => boolean }
interface Menu { title: string; cam: Cam; all: Item[]; items: Item[] }

/**
 * camera presets: yaw from the car's nose (rad), distance, height, look-at height, and the
 * point orbited as a fraction of the car (x of half-track, z of half-length)
 */
const CAMS: Record<Cam, [number, number, number, number, number, number]> = {
  overview: [0.8, 5.6, 1.8, 0.55, 0, 0],
  front: [0.4, 4.2, 1.0, 0.45, 0, 0.45],
  rear: [Math.PI - 0.5, 4.3, 1.3, 0.6, 0, -0.45],
  side: [Math.PI / 2, 5.0, 1.0, 0.5, 0, 0],
  wheel: [1.35, 2.3, 0.6, 0.3, 1, 0.6],
  engine: [0.12, 3.3, 2.5, 0.7, 0, 0.55],
  top: [0.6, 3.8, 3.4, 0.3, 0, 0],
  // through the open driver's door into the cabin
  interior: [Math.PI / 2 + 0.3, 1.9, 1.5, 0.72, 0.15, -0.02],
  // low along the side at wheel height, to read ride height and fitment
  stance: [1.15, 4.6, 0.32, 0.45, 0, 0.1],
  // low behind the car: tips and diffuser
  exhaust: [Math.PI - 0.3, 2.9, 0.45, 0.4, 0, -0.75],
  // right at the tailpipes, to watch the flames
  pipes: [Math.PI - 0.55, 1.75, 0.32, 0.3, 0, -0.85],
  // the whole back of the car from above the boot
  rearHigh: [Math.PI + 0.25, 5.2, 2.2, 0.5, 0, -0.3],
};
if (import.meta.env.DEV) (window as unknown as { __garageCams: typeof CAMS }).__garageCams = CAMS;
/** the same engine view for a mid-engined car: over the open rear cover */
const ENGINE_REAR: [number, number, number, number, number, number] = [Math.PI - 0.35, 2.4, 3.3, 0.7, 0, -0.32];

/** the view chips along the bottom (keys 1-6) */
const VIEWS: { name: string; cam: Cam }[] = [
  { name: 'Overview', cam: 'overview' }, { name: 'Engine', cam: 'engine' }, { name: 'Interior', cam: 'interior' },
  { name: 'Wheels', cam: 'wheel' }, { name: 'Rear', cam: 'exhaust' }, { name: 'Stance', cam: 'stance' },
  { name: 'Tailpipes', cam: 'pipes' }, { name: 'Rear high', cam: 'rearHigh' },
];

/** the workshop's inside (plot-local metres) the camera stays in */
const ROOM = { x: 6.0, z0: -8.0, z1: 8.0, y0: 0.18, y1: 5.3 };

const SPOILERS = ['Stock', 'Removed', 'Lip', 'Ducktail', 'Wing', 'GT wing', 'Swan-neck wing'];
const FRONTS = ['Stock', 'Sport lip', 'Race splitter'];
const REARS = ['Stock', 'Sport valance', 'Race diffuser'];
const SKIRTS = ['Stock', 'Side skirts', 'Removed'];
const EXHAUSTS = ['Stock', 'Twin round', 'Quad', 'Large centre', 'Side exit'];
const TINTS = [{ n: 'Light', v: 0 }, { n: 'Medium', v: 0.35 }, { n: 'Dark', v: 0.7 }, { n: 'Limo', v: 1 }];
const HEADS = ['Warm white', 'Xenon blue', 'Golden yellow'];
const DROPS = [{ n: 'Stock', v: 0 }, { n: 'Lowered 2 cm', v: 0.02 }, { n: 'Lowered 4 cm', v: 0.04 }, { n: 'Slammed 6 cm', v: 0.06 }];

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/**
 * The tuning menu: categories of mods applied live to the car, with a camera that frames
 * the part being changed (orbit with the mouse or Q/E).
 */
export class GarageMenu {
  private el: HTMLElement;
  private menus: Menu[];
  private stack: number[] = [];
  private sel = 0;
  private garage: Garage | null = null;
  private yaw = 0.8; private dist = 5.6; private elev = 0.2; private look = 0.55;
  private tx = 0; private tz = 0;
  /** the player's orbit on top of the framed view: yaw, elevation and zoom factor */
  private uYaw = 0; private uEl = 0; private uZoom = 1;
  private get manual() { return this.uYaw !== 0 || this.uEl !== 0 || this.uZoom !== 1; }
  /** a view chip picked by the player, until the selection changes */
  private view: Cam | null = null;
  private lastKey: Cam | null = null;
  private t = 0;
  private dragging = false;
  private views: HTMLElement;

  constructor(private host: GarageHost) {
    this.el = document.createElement('div');
    this.el.id = 'garage';
    this.el.className = 'hidden';
    document.body.appendChild(this.el);
    const H = host;
    const perfItem = (label: string, key: keyof PerfMods, cam?: Cam): Item => ({
      label, count: PERF_LEVELS[key].length, get: () => H.perf[key], set: (i) => (H.perf[key] = i), value: (i) => PERF_LEVELS[key][i], cam: cam ?? (key === 'brakes' || key === 'tyres' ? 'wheel' : key === 'suspension' ? 'side' : 'engine'),
    });
    // exhaust upgrades do nothing on an electric car: say so instead of pretending
    const exItem = (label: string, key: 'exhaust' | 'overrun' | 'flames', cam: Cam): Item => {
      const it = perfItem(label, key, cam);
      return { ...it, value: (i) => (H.electric() ? 'n/a (electric)' : it.value(i)) };
    };
    const modItem = (label: string, key: keyof CarMods, names: string[], cam: Cam, rebuild = true, swatch?: (i: number) => number): Item => ({
      label, count: names.length, get: () => H.mods[key], set: (i) => (H.mods[key] = i), value: (i) => names[i], cam, rebuild, swatch,
    });
    const valueItem = (label: string, key: keyof CarMods, opts: { n: string; v: number }[], cam: Cam): Item => ({
      label, count: opts.length, cam, rebuild: true,
      get: () => { const v = H.mods[key]; let b = 0; opts.forEach((o, i) => { if (Math.abs(o.v - v) < Math.abs(opts[b].v - v)) b = i; }); return b; },
      set: (i) => (H.mods[key] = opts[i].v), value: (i) => opts[i].n,
    });
    // a baked body has its own bumpers, skirts, cabin and tailpipes, and its factory wheel its own rim, tyre and brakes:
    // options that would change nothing are left out of the lists
    const noKit = () => H.baked(), ownWheel = () => H.baked() && !(H.mods.rim > 0);
    const hide = (it: Item, hidden: () => boolean): Item => ({ ...it, hidden });
    const menus: Omit<Menu, 'items'>[] = [
      { title: 'Paint', cam: 'overview', all: [
        { label: 'Colour', count: PAINTS.length, cam: 'overview', get: () => Math.max(0, PAINTS.findIndex((p) => p.c === H.color)), set: (i) => (H.color = PAINTS[i].c), value: (i) => PAINTS[i].name, swatch: (i) => PAINTS[i].c },
        modItem('Finish', 'finish', FINISHES.map((f) => f.name), 'overview', false),
        modItem('Livery', 'livery', LIVERIES, 'overview', false),
        modItem('Second colour', 'second', PAINTS.map((p) => p.name), 'overview', false, (i) => PAINTS[i].c),
        modItem('Carbon fibre', 'carbon', CARBON.map((c) => c.name), 'top', false),
      ] },
      { title: 'Wheels', cam: 'wheel', all: [
        modItem('Rim design', 'rim', RIM_STYLES, 'wheel'),
        hide(modItem('Rim colour', 'rimColor', RIM_COLORS.map((c) => c.name), 'wheel', true, (i) => RIM_COLORS[i].c), ownWheel),
        hide(modItem('Brake calipers', 'caliper', CALIPER_COLORS.map((c) => c.name), 'wheel', false, (i) => CALIPER_COLORS[i].c), ownWheel),
        hide(modItem('Rim size', 'rimSize', ['Stock', '+1 inch', '+2 inches', '+3 inches'], 'wheel'), ownWheel),
        hide(modItem('Tyre width', 'wheelWidth', ['Stock', 'Wide (+20 mm)', 'Extra wide (+40 mm)'], 'wheel'), ownWheel),
        hide(modItem('Tyre sidewall', 'sidewall', ['Plain', 'White letters', 'Whitewall'], 'wheel'), ownWheel),
        modItem('Wheel offset', 'wheelOffset', ['Stock', 'Flush', 'Poke'], 'stance'),
        modItem('Camber', 'camber', ['None', 'Mild', 'Track', 'Stance'], 'stance'),
      ] },
      { title: 'Body', cam: 'overview', all: [
        hide(modItem('Spoiler', 'spoiler', SPOILERS, 'rear'), noKit),
        hide(modItem('Front bumper', 'frontBumper', FRONTS, 'front'), noKit),
        hide(modItem('Rear bumper', 'rearBumper', REARS, 'rear'), noKit),
        hide(modItem('Side skirts', 'skirts', SKIRTS, 'side'), noKit),
        hide(modItem('Canards', 'canards', ['None', 'Dive planes'], 'front'), noKit),
        hide(modItem('Arches', 'flares', ['Stock', 'Bolt-on flares', 'Widebody'], 'stance'), noKit),
        hide(modItem('Aero material', 'aeroMat', AERO_MATS, 'rear'), noKit),
        valueItem('Window tint', 'tint', TINTS, 'side'),
        modItem('Headlights', 'headlights', HEADS, 'front'),
        modItem('Tail lights', 'smoked', ['Clear', 'Smoked'], 'rear', false),
        modItem('Underglow', 'underglow', UNDERGLOW.map((u) => u.name), 'stance', false, (i) => UNDERGLOW[i].c || 0x222222),
        hide(modItem('Interior', 'interior', INTERIORS.map((c) => c.name), 'interior', true, (i) => (INTERIORS[i].seat >= 0 ? INTERIORS[i].seat : 0x444444)), noKit),
        valueItem('Ride height', 'drop', DROPS, 'side'),
      ] },
      { title: 'Performance', cam: 'engine', all: [
        perfItem('Engine', 'engine'), perfItem('Turbo', 'turbo'), perfItem('Transmission', 'transmission'),
        perfItem('Brakes', 'brakes'), perfItem('Tyres', 'tyres'), perfItem('Suspension', 'suspension'),
      ] },
      { title: 'Exhaust', cam: 'exhaust', all: [
        exItem('System', 'exhaust', 'exhaust'),
        exItem('Pops & bangs', 'overrun', 'pipes'),
        exItem('Flames', 'flames', 'pipes'),
        hide(modItem('Tip layout', 'exhaust', EXHAUSTS, 'exhaust'), noKit),
        hide(modItem('Tip finish', 'tips', TIP_FINISHES, 'exhaust'), noKit),
      ] },
    ];
    this.menus = menus.map((m) => ({ ...m, get items() { return m.all.filter((it) => !it.hidden?.()); } }));
    // view chips
    this.views = document.createElement('div');
    this.views.id = 'garage-views';
    this.views.className = 'hidden';
    document.body.appendChild(this.views);
    this.views.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-view]') as HTMLElement | null;
      if (b) this.pickView(+b.dataset.view!);
    });
    // mouse: drag to orbit and tilt, wheel to zoom, double-click to reset; rows and arrows are clickable
    const onUi = (e: Event) => !!(e.target as HTMLElement).closest('#garage, #garage-views');
    addEventListener('mousedown', (e) => { if (this.garage && !onUi(e)) this.dragging = true; });
    addEventListener('mouseup', () => (this.dragging = false));
    addEventListener('mousemove', (e) => {
      if (!this.garage || !this.dragging) return;
      this.uYaw -= e.movementX * 0.006;
      this.uEl += e.movementY * 0.005;
      this.clampOrbit();
      this.renderViews();
    });
    addEventListener('wheel', (e) => {
      if (!this.garage || onUi(e)) return;
      this.uZoom = Math.max(0.45, Math.min(2.2, this.uZoom * Math.exp(e.deltaY * 0.001)));
      this.renderViews();
    });
    addEventListener('dblclick', (e) => { if (this.garage && !onUi(e)) this.resetOrbit(); });
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const row = t.closest('[data-row]') as HTMLElement | null;
      if (!row) return;
      const i = +row.dataset.row!;
      if (t.dataset.dir) { this.sel = i; this.change(+t.dataset.dir); return; }
      if (this.sel === i || !this.current) { this.sel = i; this.enter(); } else { this.sel = i; this.render(); }
    });
  }

  get active() { return this.garage; }
  private get current(): Menu | null { return this.stack.length ? this.menus[this.stack[0]] : null; }

  open(g: Garage) {
    this.garage = g;
    this.stack = [];
    this.sel = 0;
    this.view = null;
    this.resetOrbit();
    this.el.classList.remove('hidden');
    this.views.classList.remove('hidden');
    document.exitPointerLock?.();
    this.render();
  }

  close() {
    this.garage = null;
    this.el.classList.add('hidden');
    this.views.classList.add('hidden');
  }

  private clampOrbit() {
    this.uEl = Math.max(-0.5, Math.min(1.1, this.uEl));
  }

  private resetOrbit() {
    this.uYaw = 0; this.uEl = 0; this.uZoom = 1;
    this.renderViews();
  }

  /** frame one of the view chips (and open what it looks into) */
  private pickView(i: number) {
    const v = VIEWS[i];
    if (!v) return;
    this.view = v.cam;
    this.resetOrbit();
  }

  private renderViews() {
    if (!this.views) return;
    const key = this.camKey();
    this.views.innerHTML = VIEWS.map((v, i) => `<button data-view="${i}" class="${v.cam === key && !this.manual ? 'on' : ''}"><kbd>${i + 1}</kbd>${v.name}</button>`).join('') +
      (this.manual ? `<button data-view="${Math.max(0, VIEWS.findIndex((v) => v.cam === key))}" class="on g-free">Free orbit · reset</button>` : '');
  }

  /** keyboard input; returns false once the player leaves */
  keys(hit: (...c: string[]) => boolean, down: (...c: string[]) => boolean, dt: number) {
    if (!this.garage) return false;
    const rows = this.rowCount();
    if (hit('ArrowUp', 'KeyW')) { this.sel = (this.sel + rows - 1) % rows; this.view = null; this.render(); }
    if (hit('ArrowDown', 'KeyS')) { this.sel = (this.sel + 1) % rows; this.view = null; this.render(); }
    if (this.current) {
      if (hit('ArrowLeft', 'KeyA')) this.change(-1);
      if (hit('ArrowRight', 'KeyD')) this.change(1);
      if (hit('Escape', 'Backspace')) { this.sel = this.stack.pop() ?? 0; this.render(); }
    } else {
      if (hit('Enter', 'Space', 'ArrowRight', 'KeyD')) this.enter();
      if (hit('Escape', 'Backspace')) this.host.exit();
    }
    for (let i = 0; i < VIEWS.length; i++) if (hit('Digit' + (i + 1), 'Numpad' + (i + 1))) this.pickView(i);
    const turn = (down('KeyQ') ? 1 : 0) - (down('KeyE') ? 1 : 0), tilt = (down('KeyX') ? 1 : 0) - (down('KeyZ') ? 1 : 0);
    const zoom = (down('Minus', 'NumpadSubtract') ? 1 : 0) - (down('Equal', 'NumpadAdd') ? 1 : 0);
    if (turn || tilt || zoom) {
      this.uYaw += turn * dt * 1.4;
      this.uEl += tilt * dt * 0.9;
      this.uZoom = Math.max(0.45, Math.min(2.2, this.uZoom * Math.exp(zoom * dt * 1.2)));
      this.clampOrbit();
      this.renderViews();
    }
    return !!this.garage;
  }

  private rowCount() { return this.current ? this.current.items.length : this.menus.length + 2; }

  private enter() {
    if (this.current) return;
    if (this.sel === this.menus.length) { if (this.host.damage() > 0) { this.host.repair(); this.render(); } return; }
    if (this.sel === this.menus.length + 1) { this.host.exit(); return; }
    this.stack.push(this.sel);
    this.sel = 0;
    this.render();
  }

  private change(dir: number) {
    const m = this.current;
    if (!m) return;
    const it = m.items[this.sel];
    it.set((it.get() + dir + it.count) % it.count);
    this.host.apply(!!it.rebuild);
    this.render();
  }

  private camKey(): Cam {
    if (this.view) return this.view;
    const m = this.current;
    if (!m) return this.sel < this.menus.length ? this.menus[this.sel].cam : 'overview';
    return m.items[this.sel]?.cam ?? m.cam;
  }

  /** how far the camera may go from the orbited point towards `to` before leaving the workshop (0..1) */
  private reach(g: Garage, from: THREE.Vector3, to: THREE.Vector3) {
    const a = worldToPlot(g, from.x, from.z), b = worldToPlot(g, to.x, to.z);
    let t = 1;
    const slab = (p0: number, p1: number, lo: number, hi: number) => {
      const d = p1 - p0;
      if (d > 1e-6 && p1 > hi) t = Math.min(t, (hi - p0) / d);
      if (d < -1e-6 && p1 < lo) t = Math.min(t, (lo - p0) / d);
    };
    slab(a.lx, b.lx, -ROOM.x, ROOM.x);
    slab(a.lz, b.lz, ROOM.z0, ROOM.z1);
    slab(from.y, to.y, g.y + ROOM.y0, g.y + ROOM.y1);
    return Math.max(0.15, t);
  }

  /**
   * frame the car: eases to the preset for the selected item or view chip, adds the player's
   * orbit (drag, wheel, Q/E, Z/X, +/-), stays inside the workshop, and opens the hood, doors or
   * trunk the view looks into.
   */
  camera(dt: number, cam: THREE.PerspectiveCamera, car: { x: number; y: number; z: number; heading: number; track: number; length: number }, vis?: CarVisual) {
    this.t += dt;
    const key = this.camKey();
    if (key !== this.lastKey) {
      // a new part to look at: drop the free orbit so the framing shows it
      if (this.lastKey !== null && !this.view) { this.uYaw = 0; this.uEl = 0; this.uZoom = 1; }
      this.lastKey = key;
      this.renderViews();
    }
    const rearEngine = vis?.engineAt === 'rear';
    const [yaw, dist, h, look, fx, fz] = key === 'engine' && rearEngine ? ENGINE_REAR : CAMS[key];
    if (vis?.hasPanels) {
      vis.setPanel('hood', key === 'engine' && !rearEngine);
      vis.setPanel('trunk', key === 'engine' && rearEngine);
      vis.setPanel('doors', key === 'interior');
    }
    const k = 1 - Math.exp(-dt * 3);
    const drift = this.manual ? 0 : Math.sin(this.t * 0.25) * 0.1;
    const el = Math.max(0.03, Math.atan2(h - look, dist) + this.uEl), d = Math.hypot(dist, h - look) * this.uZoom;
    let dy = yaw + this.uYaw + drift - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * k;
    this.dist += (d - this.dist) * k;
    this.elev += (el - this.elev) * k;
    this.look += (look - this.look) * k;
    this.tx += (fx * car.track / 2 - this.tx) * k;
    this.tz += (fz * car.length / 2 - this.tz) * k;
    // the orbited point in world space (car forward = (sin h, cos h), left = (cos h, -sin h))
    const sh = Math.sin(car.heading), ch = Math.cos(car.heading);
    const px = car.x + sh * this.tz + ch * this.tx, pz = car.z + ch * this.tz - sh * this.tx;
    const a = car.heading + this.yaw;
    const from = new THREE.Vector3(px, car.y + this.look, pz);
    const ce = Math.cos(this.elev);
    const to = new THREE.Vector3(px + Math.sin(a) * ce * this.dist, car.y + this.look + Math.sin(this.elev) * this.dist, pz + Math.cos(a) * ce * this.dist);
    const g = this.garage;
    if (g) to.lerp(from, 1 - this.reach(g, from, to) * 0.96);
    cam.position.copy(to);
    // aim a little left of the subject so it sits to the right of the menu
    const shift = this.dist * 0.2 * Math.min(1, from.distanceTo(to) / Math.max(0.1, this.dist));
    cam.lookAt(px - Math.cos(a) * shift, car.y + this.look, pz + Math.sin(a) * shift);
  }

  private render() {
    const g = this.garage;
    if (!g) return;
    const m = this.current;
    let html = `<div class="g-head"><div class="g-shop">${g.name}</div><div class="g-crumb">${m ? 'Garage › ' + m.title : 'Free of charge · changes apply instantly'}</div></div><div class="g-list">`;
    if (!m) {
      this.menus.forEach((mm, i) => (html += `<div class="g-row${i === this.sel ? ' sel' : ''}" data-row="${i}"><span>${mm.title}</span><span class="g-val">${mm.items.length} options ›</span></div>`));
      const dmg = this.host.damage();
      html += `<div class="g-row${this.sel === this.menus.length ? ' sel' : ''}" data-row="${this.menus.length}"><span>Repair</span><span class="g-val">${dmg > 0.005 ? Math.max(1, Math.round(dmg * 100)) + '% damaged · Enter to fix' : 'No damage'}</span></div>`;
      html += `<div class="g-row g-exit${this.sel === this.menus.length + 1 ? ' sel' : ''}" data-row="${this.menus.length + 1}"><span>Leave garage</span></div>`;
    } else {
      m.items.forEach((it, i) => {
        const v = it.get();
        const sw = it.swatch ? `<i class="g-sw" style="background:${hex(it.swatch(v))}"></i>` : '';
        const dots = it.count <= 6 ? `<span class="g-dots">${Array.from({ length: it.count }, (_, j) => `<b class="${j === v ? 'on' : ''}"></b>`).join('')}</span>` : `<span class="g-dots">${v + 1} / ${it.count}</span>`;
        html += `<div class="g-row${i === this.sel ? ' sel' : ''}" data-row="${i}"><span>${it.label}</span><span class="g-val"><b data-dir="-1">‹</b>${sw}${it.value(v)}<b data-dir="1">›</b></span>${i === this.sel ? dots : ''}</div>`;
      });
    }
    html += '</div>';
    if (m?.title === 'Performance' || (!m && this.sel === 3)) {
      const now = perfStats(applyPerformance(this.host.base, this.host.perf, this.host.mods));
      const stock = perfStats(this.host.base);
      const bar = (n: string, a: number, b: number) => `<div class="g-stat"><span>${n}</span><div class="g-bar"><i style="width:${Math.round(b * 100)}%"></i><em style="width:${Math.round(Math.max(0, a - b) * 100)}%;left:${Math.round(b * 100)}%"></em></div></div>`;
      html += `<div class="g-stats">${bar('Acceleration', now.acceleration, stock.acceleration)}${bar('Top speed', now.topSpeed, stock.topSpeed)}${bar('Braking', now.braking, stock.braking)}${bar('Grip', now.grip, stock.grip)}</div>`;
    }
    html += `<div class="g-help">↑↓ select · ${m ? '←→ change · Esc back' : 'Enter open · Esc leave'} · drag, Q/E, Z/X to orbit · scroll or +/- to zoom · 1-${VIEWS.length} views · hold R to rev · B to blip</div>`;
    this.el.innerHTML = html;
  }
}
