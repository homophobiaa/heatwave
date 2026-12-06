import * as THREE from 'three';
import { perfStats } from '../vehicles/Performance';
import { baseConfig } from '../vehicles/Vehicles';
import { specLine, type VehicleDef, type VehicleClass } from '../vehicles/VehicleDef';
import { PAINTS } from '../vehicles/CarMods';
import { DEALER_CONFIG } from '../config';
import type { Dealer } from './Dealers';
import { measure } from './measure';

/** what the showroom needs from the game */
export interface DealerHost {
  /** show this car on the turntable */
  preview(d: Dealer, id: string, color: number): void;
  /** hand the car over in a delivery bay */
  deliver(d: Dealer, id: string, color: number): void;
  exit(): void;
}

const CLASS_LABEL: Record<VehicleClass, string> = {
  economy: 'Everyday', utility: 'Work & Utility', suv: 'SUVs', executive: 'Executive', classic: 'Classics',
  muscle: 'Muscle', sports: 'Sports', electric: 'Electric', luxury: 'Luxury', super: 'Supercars', hyper: 'Hypercars',
};

/**
 * camera views round the turntable: yaw from the car's nose, distance, height, look height.
 * 'auto' drifts slowly round the car between them.
 */
const VIEWS: { name: string; v: [number, number, number, number] }[] = [
  { name: 'Showroom', v: [0.75, 7.4, 1.9, 0.6] },
  { name: 'Front', v: [0.3, 5.4, 1.0, 0.55] },
  { name: 'Rear', v: [Math.PI - 0.45, 5.6, 1.3, 0.6] },
  { name: 'Profile', v: [Math.PI / 2, 6.4, 0.9, 0.55] },
  { name: 'Low', v: [0.95, 4.6, 0.35, 0.65] },
];

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const money = (n: number) => '$' + n.toLocaleString('en-US');

/**
 * The dealership menu: browse the dealer's stock by category with the car on a turntable, pick a
 * paint, inspect it from cinematic views, compare it with a pinned car, and take delivery.
 */
export class DealerMenu {
  private el: HTMLElement;
  private dealer: Dealer | null = null;
  private cats: { label: string; cars: VehicleDef[] }[] = [];
  private cat = 0;
  private sel = 0;
  private paint = 0;
  private paints: number[] = [];
  private pinned: VehicleDef | null = null;
  private view = 0;
  /** absolute camera angle round the turntable (eased, so view changes never jump) */
  private ang = 0;
  private dist = 7.4; private height = 1.9; private look = 0.6;
  private orbit = 0;
  private t = 0;
  private dragging = false;

  constructor(private host: DealerHost) {
    this.el = document.createElement('div');
    this.el.id = 'dealer';
    this.el.className = 'hidden';
    document.body.appendChild(this.el);
    addEventListener('mousedown', (e) => { if (this.dealer && !(e.target as HTMLElement).closest('#dealer .d-panel')) this.dragging = true; });
    addEventListener('mouseup', () => (this.dragging = false));
    addEventListener('mousemove', (e) => { if (this.dealer && this.dragging) this.orbit -= e.movementX * 0.006; });
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const act = t.closest('[data-act]') as HTMLElement | null;
      if (!act) return;
      const a = act.dataset.act!, v = +(act.dataset.v ?? 0);
      if (a === 'car') { this.sel = v; this.select(); }
      else if (a === 'cat') this.setCat(this.cat + v);
      else if (a === 'paint') { this.paint = v; this.recolor(); }
      else if (a === 'pin') this.pin();
      else if (a === 'view') this.cycleView();
      else if (a === 'buy') this.buy();
      else if (a === 'exit') this.host.exit();
    });
  }

  get active() { return this.dealer; }
  /** the turntable keeps turning in the showroom view; the other views hold the car still */
  get spinning() { return this.view === 0 && !this.dragging; }
  private get car() { return this.cats[this.cat].cars[this.sel]; }

  open(d: Dealer) {
    this.dealer = d;
    const groups = new Map<string, VehicleDef[]>();
    for (const v of d.stock) {
      const k = CLASS_LABEL[v.class];
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(v);
    }
    this.cats = [...groups].map(([label, cars]) => ({ label, cars }));
    // start on the car already on the turntable
    this.cat = Math.max(0, this.cats.findIndex((c) => c.cars.some((v) => v.id === d.heroId)));
    this.sel = Math.max(0, this.cats[this.cat].cars.findIndex((v) => v.id === d.heroId));
    this.orbit = 0;
    this.view = 0;
    this.ang = d.ang + 0.75;
    this.el.classList.remove('hidden');
    document.exitPointerLock?.();
    this.select();
  }

  close() {
    this.dealer = null;
    this.el.classList.add('hidden');
  }

  /** keyboard input; returns false once the player leaves */
  keys(hit: (...c: string[]) => boolean, down: (...c: string[]) => boolean, dt: number) {
    if (!this.dealer) return false;
    const n = this.cats[this.cat].cars.length;
    if (hit('ArrowUp', 'KeyW')) { this.sel = (this.sel + n - 1) % n; this.select(); }
    if (hit('ArrowDown', 'KeyS')) { this.sel = (this.sel + 1) % n; this.select(); }
    if (hit('ArrowLeft', 'KeyA')) this.setCat(this.cat - 1);
    if (hit('ArrowRight', 'KeyD')) this.setCat(this.cat + 1);
    if (hit('KeyZ')) { this.paint = (this.paint + this.paints.length - 1) % this.paints.length; this.recolor(); }
    if (hit('KeyX')) { this.paint = (this.paint + 1) % this.paints.length; this.recolor(); }
    if (hit('KeyC')) this.pin();
    if (hit('KeyV')) this.cycleView();
    if (hit('Enter')) this.buy();
    else if (hit('Escape', 'Backspace')) this.host.exit();
    if (down('KeyQ')) this.orbit += dt * 1.4;
    if (down('KeyE')) this.orbit -= dt * 1.4;
    return !!this.dealer;
  }

  private setCat(c: number) {
    this.cat = (c + this.cats.length) % this.cats.length;
    this.sel = 0;
    this.select();
  }

  private select() {
    const v = this.car;
    // the car's factory colours first, then the rest of the paint shop
    this.paints = [...new Set([...v.traffic.paints, ...PAINTS.map((p) => p.c)])].slice(0, 16);
    this.paint = 0;
    this.host.preview(this.dealer!, v.id, this.paints[0]);
    this.render();
  }

  private recolor() {
    this.host.preview(this.dealer!, this.car.id, this.paints[this.paint]);
    this.render();
  }

  private pin() {
    this.pinned = this.pinned?.id === this.car.id ? null : this.car;
    this.render();
  }

  private cycleView() {
    this.view = (this.view + 1) % VIEWS.length;
    this.orbit = 0;
    this.render();
  }

  private buy() {
    this.host.deliver(this.dealer!, this.car.id, this.paints[this.paint]);
  }

  /** frame the turntable: ease to the chosen view, with a slow cinematic drift and mouse orbit */
  camera(dt: number, cam: THREE.PerspectiveCamera, c: { x: number; y: number; z: number; heading: number; length: number }) {
    this.t += dt;
    const [yaw, dist, h, look] = VIEWS[this.view].v;
    const k = 1 - Math.exp(-dt * 2.4);
    const scale = Math.max(0.85, c.length / 4.6);
    // the showroom view holds still while the car turns under it; the others follow the car
    const target = (this.view === 0 ? this.dealer!.ang : c.heading) + yaw + this.orbit + Math.sin(this.t * 0.18) * 0.22;
    let diff = target - this.ang;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.ang += diff * k;
    this.dist += (dist * scale - this.dist) * k;
    this.height += (h + Math.sin(this.t * 0.13) * 0.12 - this.height) * k;
    this.look += (look - this.look) * k;
    const a = this.ang;
    cam.position.set(c.x + Math.sin(a) * this.dist, c.y + this.height, c.z + Math.cos(a) * this.dist);
    cam.lookAt(c.x, c.y + this.look, c.z);
  }

  private render() {
    const d = this.dealer;
    if (!d) return;
    const cat = this.cats[this.cat], v = this.car;
    let html = `<div class="d-panel d-left"><div class="d-head"><div class="d-shop">${d.name}</div><div class="d-tag">${d.tagline}</div></div>`;
    html += `<div class="d-cat"><b data-act="cat" data-v="-1">‹</b><span>${cat.label}</span><em>${this.cat + 1} / ${this.cats.length}</em><b data-act="cat" data-v="1">›</b></div><div class="d-list">`;
    cat.cars.forEach((c, i) => {
      html += `<div class="d-row${i === this.sel ? ' sel' : ''}" data-act="car" data-v="${i}"><span><small>${c.make}</small>${c.model}</span><span class="d-price">${DEALER_CONFIG.free ? `<s>${money(c.price)}</s> FREE` : money(c.price)}</span></div>`;
    });
    html += `</div><div class="d-paints">${this.paints.map((p, i) => `<i class="${i === this.paint ? 'on' : ''}" data-act="paint" data-v="${i}" style="background:${hex(p)}"></i>`).join('')}</div>`;
    html += `<div class="d-help">↑↓ car · ←→ category · Z/X paint · C compare · V view (${VIEWS[this.view].name}) · drag or Q/E to turn · Enter take delivery · Esc leave</div></div>`;

    // spec card
    const s = specLine(v), m = measure(v.id), st = perfStats(baseConfig(v.id));
    const P = this.pinned && this.pinned.id !== v.id ? this.pinned : null;
    const ps = P ? specLine(P) : null, pm = P ? measure(P.id) : null, pst = P ? perfStats(baseConfig(P.id)) : null;
    const delta = (a: number, b: number | undefined, unit: string, lowerBetter = false, dp = 0) => {
      if (b === undefined) return '';
      const dv = a - b;
      if (Math.abs(dv) < (dp ? 0.05 : 0.5)) return '<em class="eq">=</em>';
      const better = lowerBetter ? dv < 0 : dv > 0;
      return `<em class="${better ? 'up' : 'down'}">${dv > 0 ? '+' : '−'}${Math.abs(dv).toFixed(dp)}${unit}</em>`;
    };
    const row = (k: string, val: string, dl = '') => `<div class="d-spec"><span>${k}</span><b>${val}</b>${dl}</div>`;
    const bar = (k: string, a: number, b?: number) => `<div class="d-stat"><span>${k}</span><div class="d-bar"><i style="width:${Math.round(a * 100)}%"></i>${b !== undefined ? `<u style="left:${Math.round(b * 100)}%"></u>` : ''}</div></div>`;
    html += `<div class="d-panel d-card"><div class="d-make">${v.make}</div><div class="d-model">${v.model}</div><div class="d-blurb">${v.blurb}</div>`;
    html += `<div class="d-specs">${row('Engine', s.engine)}${row('Power', `${s.power} hp`, delta(s.power, ps?.power, ' hp'))}${row('Torque', `${s.torque} Nm`, delta(s.torque, ps?.torque, ' Nm'))}${row('Weight', `${s.mass.toLocaleString('en-US')} kg`, delta(s.mass, ps?.mass, ' kg', true))}${row('Drive', s.drive)}${row('0–100 km/h', `${m.t100.toFixed(1)} s`, delta(m.t100, pm?.t100, ' s', true, 1))}${row('Quarter mile', `${m.quarter.toFixed(1)} s`, delta(m.quarter, pm?.quarter, ' s', true, 1))}${row('Top speed', `${s.top} km/h`, delta(s.top, ps?.top, ' km/h'))}</div>`;
    html += `<div class="d-stats">${bar('Acceleration', st.acceleration, pst?.acceleration)}${bar('Top speed', st.topSpeed, pst?.topSpeed)}${bar('Braking', st.braking, pst?.braking)}${bar('Grip', st.grip, pst?.grip)}</div>`;
    html += `<div class="d-compare" data-act="pin">${P ? `Comparing with <b>${P.make} ${P.model}</b> (marker) · C to clear` : this.pinned?.id === v.id ? 'Pinned for comparison · pick another car' : 'C · pin this car to compare'}</div>`;
    html += `<div class="d-buy" data-act="buy"><span>${DEALER_CONFIG.free ? 'Take delivery · free' : 'Buy · ' + money(v.price)}</span><small>Enter · delivered to the bay out front</small></div></div>`;
    this.el.innerHTML = html;
  }
}
