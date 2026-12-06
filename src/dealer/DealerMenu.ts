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
  /** how far the camera can go from a point along a direction before meeting the room or a prop */
  reach(d: Dealer, from: THREE.Vector3, dir: THREE.Vector3, far: number): number;
}

const CLASS_LABEL: Record<VehicleClass, string> = {
  economy: 'Everyday', utility: 'Work & Utility', suv: 'SUVs', executive: 'Executive', classic: 'Classics',
  muscle: 'Muscle', sports: 'Sports', electric: 'Electric', luxury: 'Luxury', super: 'Supercars', hyper: 'Hypercars',
};

/** camera views round the turntable: yaw from the car's nose, distance, height, look height */
const VIEWS: { name: string; v: [number, number, number, number] }[] = [
  { name: 'Showroom', v: [0.75, 7.4, 1.9, 0.6] },
  { name: 'Front', v: [0.3, 5.4, 1.0, 0.55] },
  { name: 'Rear', v: [Math.PI - 0.45, 5.6, 1.3, 0.6] },
  { name: 'Profile', v: [Math.PI / 2, 6.4, 0.9, 0.55] },
  { name: 'Low', v: [0.95, 4.6, 0.35, 0.65] },
];

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const money = (n: number) => '$' + n.toLocaleString('en-US');
/** a paint's display name; factory colours outside the paint shop are named from their hue */
function paintName(c: number) {
  const shop = PAINTS.find((p) => p.c === c);
  if (shop) return shop.name;
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(c).getHSL(hsl);
  if (hsl.s < 0.15) return 'Factory ' + (hsl.l > 0.8 ? 'white' : hsl.l > 0.55 ? 'silver' : hsl.l > 0.22 ? 'grey' : 'black');
  const h = hsl.h * 360;
  const hue = h < 15 ? 'red' : h < 40 ? 'orange' : h < 65 ? 'yellow' : h < 160 ? 'green' : h < 195 ? 'teal' : h < 255 ? 'blue' : h < 290 ? 'purple' : h < 340 ? 'pink' : 'red';
  return `Factory ${hsl.l < 0.3 ? 'dark ' : hsl.l > 0.72 ? 'pale ' : ''}${hue}`;
}

/**
 * The dealership menu: browse the dealer's stock by category with the car on a turntable, pick a
 * paint, inspect it from cinematic views or a free orbit, compare it with a pinned car, and take
 * delivery. Everything works by mouse and by keyboard.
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
  /** eased camera state: angle round the car, distance, elevation angle, look height */
  private ang = 0;
  private dist = 7.4; private elev = 0.2; private look = 0.6;
  /** the player's own orbit on top of the view: yaw, pitch, zoom factor */
  private orbit = 0; private pitch = 0; private zoom = 1;
  /** set once the player moves the camera: the drift and the turntable stop until the view changes */
  private manual = false;
  private t = 0;
  private dragging = false;

  constructor(private host: DealerHost) {
    this.el = document.createElement('div');
    this.el.id = 'dealer';
    this.el.className = 'hidden';
    document.body.appendChild(this.el);
    const onUi = (e: Event) => !!(e.target as HTMLElement).closest?.('#dealer .d-ui');
    addEventListener('mousedown', (e) => {
      if (!this.dealer || e.button !== 0 || onUi(e)) return;
      this.dragging = true;
      document.body.classList.add('d-grab');
    });
    addEventListener('mouseup', () => { this.dragging = false; document.body.classList.remove('d-grab'); });
    addEventListener('mousemove', (e) => {
      if (!this.dealer || !this.dragging) return;
      this.orbit -= e.movementX * 0.006;
      this.pitch += e.movementY * 0.004;
      this.takeOver();
    });
    // the game blocks page scrolling on the wheel: scroll the car list by hand, zoom elsewhere
    addEventListener('wheel', (e) => {
      if (!this.dealer) return;
      const list = (e.target as HTMLElement).closest?.('#dealer .d-list') as HTMLElement | null;
      if (list) { list.scrollTop += e.deltaY; return; }
      if (onUi(e)) return;
      this.zoomBy(e.deltaY > 0 ? 1.1 : 1 / 1.1);
    }, { passive: true });
    addEventListener('dblclick', (e) => { if (this.dealer && !onUi(e)) this.setView(this.view); });
    this.el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!act) return;
      const a = act.dataset.act!, v = +(act.dataset.v ?? 0);
      if (a === 'car') { this.sel = v; this.select(); }
      else if (a === 'cat') { this.cat = v; this.sel = 0; this.select(); }
      else if (a === 'paint') { this.paint = v; this.recolor(); }
      else if (a === 'pin') this.pin();
      else if (a === 'view') this.setView(v);
      else if (a === 'buy') this.buy();
      else if (a === 'exit') this.host.exit();
    });
  }

  get active() { return this.dealer; }
  /** the turntable turns in the showroom view until the player takes the camera */
  get spinning() { return this.view === 0 && !this.dragging && !this.manual; }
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
    this.view = 0;
    this.resetOrbit();
    this.ang = d.ang + 0.75;
    this.el.classList.remove('hidden');
    document.exitPointerLock?.();
    this.select();
  }

  close() {
    this.dealer = null;
    this.dragging = false;
    document.body.classList.remove('d-grab');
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
    if (hit('KeyV')) this.setView((this.view + 1) % VIEWS.length);
    for (let i = 0; i < VIEWS.length; i++) if (hit(`Digit${i + 1}`)) this.setView(i);
    if (hit('Enter')) this.buy();
    else if (hit('Escape', 'Backspace')) this.host.exit();
    // free camera from the keyboard
    const turn = (down('KeyQ') ? 1 : 0) - (down('KeyE') ? 1 : 0);
    const tilt = (down('KeyR') ? 1 : 0) - (down('KeyF') ? 1 : 0);
    const zin = (down('Equal', 'NumpadAdd') ? 1 : 0) - (down('Minus', 'NumpadSubtract') ? 1 : 0);
    if (turn || tilt) {
      this.orbit += turn * dt * 1.4;
      this.pitch += tilt * dt * 0.9;
      this.takeOver();
    }
    if (zin) this.zoomBy(Math.exp(-zin * dt * 1.2));
    return !!this.dealer;
  }

  private takeOver() {
    this.pitch = Math.max(-0.5, Math.min(1.25, this.pitch));
    if (!this.manual) { this.manual = true; this.render(); }
  }

  private zoomBy(f: number) {
    this.zoom = Math.max(0.45, Math.min(2.2, this.zoom * f));
    this.takeOver();
  }

  private resetOrbit() {
    this.orbit = 0; this.pitch = 0; this.zoom = 1; this.manual = false;
  }

  private setView(i: number) {
    this.view = i;
    this.resetOrbit();
    this.render();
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

  private buy() {
    this.host.deliver(this.dealer!, this.car.id, this.paints[this.paint]);
  }

  /** frame the turntable: ease to the chosen view plus the player's orbit, drifting slowly when idle */
  camera(dt: number, cam: THREE.PerspectiveCamera, c: { x: number; y: number; z: number; heading: number; length: number }) {
    this.t += dt;
    const [yaw, dist, h, look] = VIEWS[this.view].v;
    const k = 1 - Math.exp(-dt * 3.2);
    const scale = Math.max(0.85, c.length / 4.6);
    const drift = this.manual ? 0 : 1;
    // the showroom view holds still while the car turns under it; the others follow the car
    const target = (this.view === 0 ? this.dealer!.ang : c.heading) + yaw + this.orbit + Math.sin(this.t * 0.18) * 0.22 * drift;
    let diff = target - this.ang;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.ang += diff * k;
    const baseElev = Math.atan2(h - look + Math.sin(this.t * 0.13) * 0.12 * drift, dist);
    this.elev += (Math.max(-0.02, Math.min(1.35, baseElev + this.pitch)) - this.elev) * k;
    this.dist += (dist * scale * this.zoom - this.dist) * k;
    this.look += (look - this.look) * k;
    const a = this.ang, ce = Math.cos(this.elev);
    const dir = new THREE.Vector3(Math.sin(a) * ce, Math.sin(this.elev), Math.cos(a) * ce);
    const from = new THREE.Vector3(c.x, c.y + this.look, c.z);
    // keep the camera inside the room and out of the props: pull it in front of whatever is in the way
    const d = Math.min(this.dist, this.host.reach(this.dealer!, from, dir, this.dist + 0.4) - 0.35);
    const pos = from.addScaledVector(dir, Math.max(1.2, d));
    pos.y = Math.max(c.y + 0.12, pos.y);
    cam.position.copy(pos);
    cam.lookAt(c.x, c.y + this.look, c.z);
  }

  private render() {
    const d = this.dealer;
    if (!d) return;
    const prevScroll = (this.el.querySelector('.d-list') as HTMLElement | null)?.scrollTop ?? 0;
    const cat = this.cats[this.cat], v = this.car;
    let html = `<div class="d-ui d-panel d-left"><div class="d-head"><div class="d-shop">${d.name}</div><div class="d-tag">${d.tagline}</div></div>`;
    html += `<div class="d-tabs">${this.cats.map((c, i) => `<b class="${i === this.cat ? 'on' : ''}" data-act="cat" data-v="${i}">${c.label}<em>${c.cars.length}</em></b>`).join('')}</div><div class="d-list">`;
    cat.cars.forEach((c, i) => {
      const pin = this.pinned?.id === c.id ? '<i class="d-pin" title="Pinned for comparison"></i>' : '';
      html += `<div class="d-row${i === this.sel ? ' sel' : ''}" data-act="car" data-v="${i}"><span><small>${c.make}</small>${c.model}${pin}</span><span class="d-price">${DEALER_CONFIG.free ? `<s>${money(c.price)}</s> FREE` : money(c.price)}</span></div>`;
    });
    html += `</div><div class="d-paints"><div class="d-label">Paint · <b>${paintName(this.paints[this.paint])}</b></div>${this.paints.map((p, i) => `<i class="${i === this.paint ? 'on' : ''}" title="${paintName(p)}" data-act="paint" data-v="${i}" style="background:${hex(p)}"></i>`).join('')}</div></div>`;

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
    html += `<div class="d-ui d-panel d-card"><div class="d-make">${v.make}</div><div class="d-model">${v.model}</div><div class="d-blurb">${v.blurb}</div>`;
    html += `<div class="d-specs">${row('Engine', s.engine)}${row('Power', `${s.power} hp`, delta(s.power, ps?.power, ' hp'))}${row('Torque', `${s.torque} Nm`, delta(s.torque, ps?.torque, ' Nm'))}${row('Weight', `${s.mass.toLocaleString('en-US')} kg`, delta(s.mass, ps?.mass, ' kg', true))}${row('Drive', s.drive)}${row('0–100 km/h', `${m.t100.toFixed(1)} s`, delta(m.t100, pm?.t100, ' s', true, 1))}${row('Quarter mile', `${m.quarter.toFixed(1)} s`, delta(m.quarter, pm?.quarter, ' s', true, 1))}${row('Top speed', `${s.top} km/h`, delta(s.top, ps?.top, ' km/h'))}</div>`;
    html += `<div class="d-stats">${bar('Acceleration', st.acceleration, pst?.acceleration)}${bar('Top speed', st.topSpeed, pst?.topSpeed)}${bar('Braking', st.braking, pst?.braking)}${bar('Grip', st.grip, pst?.grip)}</div>`;
    const cmp = P ? `Comparing with <b>${P.make} ${P.model}</b> · yellow markers · click to clear`
      : this.pinned?.id === v.id ? 'Pinned · pick another car to compare · click to unpin'
      : '<b>+</b> Pin this car to compare <kbd>C</kbd>';
    html += `<div class="d-compare${this.pinned ? ' on' : ''}" data-act="pin">${cmp}</div>`;
    html += `<div class="d-buy" data-act="buy"><span>${DEALER_CONFIG.free ? 'Take delivery · free' : 'Buy · ' + money(v.price)}</span><small><kbd>Enter</kbd> delivered to the bay out front, ready to drive</small></div></div>`;

    // camera views and key hints along the bottom
    const views = VIEWS.map((w, i) => `<b class="${i === this.view && !this.manual ? 'on' : ''}" data-act="view" data-v="${i}"><kbd>${i + 1}</kbd>${w.name}</b>`).join('');
    const free = this.manual ? `<b class="on free" data-act="view" data-v="${this.view}">Free orbit · reset</b>` : '';
    html += `<div class="d-ui d-views">${views}${free}</div>`;
    const k = (keys: string, what: string) => `<span>${keys.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}${what}</span>`;
    html += `<div class="d-ui d-hints">${k('Drag', 'orbit')}${k('Wheel', 'zoom')}${k('↑ ↓', 'car')}${k('← →', 'category')}${k('Z X', 'paint')}${k('Q E R F', 'turn · tilt')}${k('C', 'compare')}${k('Enter', 'take delivery')}<span data-act="exit" class="d-exit"><kbd>Esc</kbd>leave</span></div>`;
    this.el.innerHTML = html;
    const list = this.el.querySelector('.d-list') as HTMLElement | null;
    if (list) {
      list.scrollTop = prevScroll;
      (list.querySelector('.d-row.sel') as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    }
  }
}
