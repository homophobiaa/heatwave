import * as THREE from 'three';
import { PAINTS, FINISHES, RIM_STYLES, RIM_COLORS, CALIPER_COLORS, type CarMods } from '../vehicles/CarMods';
import { PERF_LEVELS, perfStats, applyPerformance, type PerfMods, type CarConfig } from '../vehicles/Performance';
import type { Garage } from './Garages';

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
}

type Cam = 'overview' | 'front' | 'rear' | 'side' | 'wheel' | 'engine' | 'top';
interface Item { label: string; count: number; get(): number; set(i: number): void; value(i: number): string; cam: Cam; rebuild?: boolean; swatch?: (i: number) => number }
interface Menu { title: string; cam: Cam; items: Item[] }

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
  engine: [0.25, 4.0, 2.2, 0.6, 0, 0.3],
  top: [0.6, 3.8, 3.4, 0.3, 0, 0],
};

const SPOILERS = ['Stock', 'Removed', 'Lip', 'Ducktail', 'Wing', 'GT wing'];
const FRONTS = ['Stock', 'Sport lip', 'Race splitter'];
const REARS = ['Stock', 'Sport valance', 'Race diffuser'];
const SKIRTS = ['Stock', 'Side skirts', 'Removed'];
const EXHAUSTS = ['Stock', 'Twin round', 'Quad', 'Large centre'];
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
  private yaw = 0.8; private dist = 5.6; private height = 1.8; private look = 0.55;
  private tx = 0; private tz = 0;
  private orbit = 0;
  private t = 0;
  private dragging = false;

  constructor(private host: GarageHost) {
    this.el = document.createElement('div');
    this.el.id = 'garage';
    this.el.className = 'hidden';
    document.body.appendChild(this.el);
    const H = host;
    const perfItem = (label: string, key: keyof PerfMods): Item => ({
      label, count: PERF_LEVELS[key].length, get: () => H.perf[key], set: (i) => (H.perf[key] = i), value: (i) => PERF_LEVELS[key][i], cam: key === 'brakes' || key === 'tyres' ? 'wheel' : key === 'suspension' ? 'side' : 'engine',
    });
    const modItem = (label: string, key: keyof CarMods, names: string[], cam: Cam, rebuild = true, swatch?: (i: number) => number): Item => ({
      label, count: names.length, get: () => H.mods[key], set: (i) => (H.mods[key] = i), value: (i) => names[i], cam, rebuild, swatch,
    });
    const valueItem = (label: string, key: keyof CarMods, opts: { n: string; v: number }[], cam: Cam): Item => ({
      label, count: opts.length, cam, rebuild: true,
      get: () => { const v = H.mods[key]; let b = 0; opts.forEach((o, i) => { if (Math.abs(o.v - v) < Math.abs(opts[b].v - v)) b = i; }); return b; },
      set: (i) => (H.mods[key] = opts[i].v), value: (i) => opts[i].n,
    });
    this.menus = [
      { title: 'Paint', cam: 'overview', items: [
        { label: 'Colour', count: PAINTS.length, cam: 'overview', get: () => Math.max(0, PAINTS.findIndex((p) => p.c === H.color)), set: (i) => (H.color = PAINTS[i].c), value: (i) => PAINTS[i].name, swatch: (i) => PAINTS[i].c },
        modItem('Finish', 'finish', FINISHES.map((f) => f.name), 'overview', false),
      ] },
      { title: 'Wheels', cam: 'wheel', items: [
        modItem('Rim design', 'rim', RIM_STYLES, 'wheel'),
        modItem('Rim colour', 'rimColor', RIM_COLORS.map((c) => c.name), 'wheel', true, (i) => RIM_COLORS[i].c),
        modItem('Brake calipers', 'caliper', CALIPER_COLORS.map((c) => c.name), 'wheel', false, (i) => CALIPER_COLORS[i].c),
      ] },
      { title: 'Body', cam: 'overview', items: [
        modItem('Spoiler', 'spoiler', SPOILERS, 'rear'),
        modItem('Front bumper', 'frontBumper', FRONTS, 'front'),
        modItem('Rear bumper', 'rearBumper', REARS, 'rear'),
        modItem('Side skirts', 'skirts', SKIRTS, 'side'),
        modItem('Exhaust', 'exhaust', EXHAUSTS, 'rear'),
        valueItem('Window tint', 'tint', TINTS, 'side'),
        modItem('Headlights', 'headlights', HEADS, 'front'),
        valueItem('Ride height', 'drop', DROPS, 'side'),
      ] },
      { title: 'Performance', cam: 'engine', items: [
        perfItem('Engine', 'engine'), perfItem('Turbo', 'turbo'), perfItem('Transmission', 'transmission'),
        perfItem('Brakes', 'brakes'), perfItem('Tyres', 'tyres'), perfItem('Suspension', 'suspension'),
      ] },
    ];
    // mouse: drag to orbit; rows and arrows are clickable
    addEventListener('mousedown', (e) => { if (this.garage && !(e.target as HTMLElement).closest('#garage')) this.dragging = true; });
    addEventListener('mouseup', () => (this.dragging = false));
    addEventListener('mousemove', (e) => { if (this.garage && this.dragging) this.orbit -= e.movementX * 0.006; });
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
    this.orbit = 0;
    this.el.classList.remove('hidden');
    document.exitPointerLock?.();
    this.render();
  }

  close() {
    this.garage = null;
    this.el.classList.add('hidden');
  }

  /** keyboard input; returns false once the player leaves */
  keys(hit: (...c: string[]) => boolean, down: (...c: string[]) => boolean, dt: number) {
    if (!this.garage) return false;
    const rows = this.rowCount();
    if (hit('ArrowUp', 'KeyW')) { this.sel = (this.sel + rows - 1) % rows; this.render(); }
    if (hit('ArrowDown', 'KeyS')) { this.sel = (this.sel + 1) % rows; this.render(); }
    if (this.current) {
      if (hit('ArrowLeft', 'KeyA')) this.change(-1);
      if (hit('ArrowRight', 'KeyD')) this.change(1);
      if (hit('Escape', 'Backspace')) { this.sel = this.stack.pop() ?? 0; this.render(); }
    } else {
      if (hit('Enter', 'Space', 'ArrowRight', 'KeyD')) this.enter();
      if (hit('Escape', 'Backspace')) this.host.exit();
    }
    if (down('KeyQ')) this.orbit += dt * 1.4;
    if (down('KeyE')) this.orbit -= dt * 1.4;
    return !!this.garage;
  }

  private rowCount() { return this.current ? this.current.items.length : this.menus.length + 1; }

  private enter() {
    if (this.current) return;
    if (this.sel === this.menus.length) { this.host.exit(); return; }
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
    const m = this.current;
    if (!m) return this.sel < this.menus.length ? this.menus[this.sel].cam : 'overview';
    return m.items[this.sel]?.cam ?? m.cam;
  }

  /** frame the car: eases to the preset for the selected item, with a slow drift and mouse orbit */
  camera(dt: number, cam: THREE.PerspectiveCamera, car: { x: number; y: number; z: number; heading: number; track: number; length: number }) {
    this.t += dt;
    const [yaw, dist, h, look, fx, fz] = CAMS[this.camKey()];
    const k = 1 - Math.exp(-dt * 3);
    this.yaw += (yaw + this.orbit + Math.sin(this.t * 0.25) * 0.1 - this.yaw) * k;
    this.dist += (dist - this.dist) * k;
    this.height += (h - this.height) * k;
    this.look += (look - this.look) * k;
    this.tx += (fx * car.track / 2 - this.tx) * k;
    this.tz += (fz * car.length / 2 - this.tz) * k;
    // the orbited point in world space (car forward = (sin h, cos h), left = (cos h, -sin h))
    const sh = Math.sin(car.heading), ch = Math.cos(car.heading);
    const px = car.x + sh * this.tz + ch * this.tx, pz = car.z + ch * this.tz - sh * this.tx;
    const a = car.heading + this.yaw;
    cam.position.set(px + Math.sin(a) * this.dist, car.y + this.height, pz + Math.cos(a) * this.dist);
    // aim a little left of the subject so it sits to the right of the menu
    const shift = this.dist * 0.2;
    cam.lookAt(px - Math.cos(a) * shift, car.y + this.look, pz + Math.sin(a) * shift);
  }

  private render() {
    const g = this.garage;
    if (!g) return;
    const m = this.current;
    let html = `<div class="g-head"><div class="g-shop">${g.name}</div><div class="g-crumb">${m ? 'Garage › ' + m.title : 'Free of charge · changes apply instantly'}</div></div><div class="g-list">`;
    if (!m) {
      this.menus.forEach((mm, i) => (html += `<div class="g-row${i === this.sel ? ' sel' : ''}" data-row="${i}"><span>${mm.title}</span><span class="g-val">${mm.items.length} options ›</span></div>`));
      html += `<div class="g-row g-exit${this.sel === this.menus.length ? ' sel' : ''}" data-row="${this.menus.length}"><span>Leave garage</span></div>`;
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
      const now = perfStats(applyPerformance(this.host.base, this.host.perf, this.host.mods.drop));
      const stock = perfStats(this.host.base);
      const bar = (n: string, a: number, b: number) => `<div class="g-stat"><span>${n}</span><div class="g-bar"><i style="width:${Math.round(b * 100)}%"></i><em style="width:${Math.round(Math.max(0, a - b) * 100)}%;left:${Math.round(b * 100)}%"></em></div></div>`;
      html += `<div class="g-stats">${bar('Acceleration', now.acceleration, stock.acceleration)}${bar('Top speed', now.topSpeed, stock.topSpeed)}${bar('Braking', now.braking, stock.braking)}${bar('Grip', now.grip, stock.grip)}</div>`;
    }
    html += `<div class="g-help">↑↓ select · ${m ? '←→ change · Esc back' : 'Enter open · Esc leave'} · drag or Q/E to turn the camera · hold R to rev</div>`;
    this.el.innerHTML = html;
  }
}
