import * as THREE from 'three';
import type { GeoBuilder } from '../utils/GeoBuilder';
import { addOutlet } from './exhaustOutlets';

/**
 * Bolt-on aero and exhaust parts shared by every body: the generic analytic cars build their
 * stock parts through here, and authored cars get the garage's parts through here (their own
 * stock parts are skipped when a mod replaces them). Parts are placed from an AeroFrame, a few
 * measurements of the body, so the same code fits a hatchback and a hypercar.
 */

export interface AeroBuilders { body: GeoBuilder; trim: GeoBuilder; chrome: GeoBuilder }

export interface AeroFrame {
  /** overall width and half length */
  W: number; hl: number;
  /** bottom of the front and rear faces */
  yF0: number; yR0: number;
  frontAxle: number; rearAxle: number; wheelR: number; track: number;
  /** sill height */
  sill: number;
  /** z of the front (dir 1) or rear (dir -1) surface at (x, y) */
  endZ(x: number, y: number, dir: 1 | -1): number;
  /** top surface height on the centreline at z */
  topY(z: number): number;
  /** x of the side surface (right) at z, near the rocker */
  rockerX(z: number): number;
  /** two-door car (twin exhaust on both sides) */
  twin: boolean;
}

/** what to build: each 0 = nothing (the body's own part stays) */
export interface AeroParts {
  /** 1 sport lip, 2 race splitter */
  front: number;
  /** 1 sport valance, 2 race diffuser */
  rear: number;
  /** 1 side skirts */
  skirts: number;
  /** 1 twin, 2 quad, 3 large centre, 4 side exit */
  exhaust: number;
  /** 2 lip, 3 ducktail, 4 wing, 5 GT wing, 6 swan-neck */
  spoiler: number;
  /** dive planes on the front corners */
  canards: number;
  /** 1 bolt-on arch flares, 2 widebody */
  flares: number;
  /** add-on material: -1 each part's stock look, 0 carbon, 1 gloss black, 2 body colour */
  mat: number;
  /** tip finish: 0 polished, 1 black, 2 burnt titanium, 3 carbon */
  tips: number;
}

export const NO_AERO: AeroParts = { front: 0, rear: 0, skirts: 0, exhaust: 0, spoiler: 0, canards: 0, flares: 0, mat: 0, tips: 0 };

/** garage choices; the mod index minus one is AeroParts.mat */
export const AERO_MATS = ['Stock', 'Carbon', 'Gloss black', 'Body colour'];
export const TIP_FINISHES = ['Polished', 'Black', 'Burnt titanium', 'Carbon'];
export const TIP_TINTS = [0xffffff, 0x2a2b2e, 0x8a78c8, 0x3a3c40];

const CARBON = 0x141518, BLACK = 0x0b0c0e, GLOSS = 0x060708;

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2);
const unitCylLo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateX(Math.PI / 2);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function bx(B: GeoBuilder, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, rx = 0, rz = 0, g: THREE.BufferGeometry = unitBox) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
  B.geometry(g, _m);
}
const cyl = (B: GeoBuilder, x: number, y: number, z: number, d: number, l: number, ry = 0, rx = 0, lo = false) => bx(B, x, y, z, d, d, l, ry, rx, 0, lo ? unitCylLo : unitCyl);

const arches = new Map<string, THREE.BufferGeometry>();
/** a half torus over the top of a wheel, in the car's y-z plane */
function arch(r: number, tube: number, full: boolean) {
  const key = `${r.toFixed(3)}:${tube}:${full}`;
  let g = arches.get(key);
  if (!g) arches.set(key, (g = new THREE.TorusGeometry(r, tube, full ? 8 : 4, full ? 24 : 10, Math.PI).rotateY(Math.PI / 2)));
  return g;
}

/** extra half-track of the wheels under flares or a widebody (m) */
export const FLARE_TRACK = [0, 0.025, 0.05];

export function buildAero(B: AeroBuilders, F: AeroFrame, o: AeroParts, full: boolean) {
  const { trim, chrome } = B;
  const W = F.W, hl = F.hl;
  // add-on parts in the chosen material: carbon and black are trim colours, body colour is painted
  const part = (stockColor = CARBON): GeoBuilder => {
    if (o.mat === 2) return B.body;
    trim.setColor(o.mat === 1 ? GLOSS : o.mat === 0 ? CARBON : stockColor);
    return trim;
  };

  // ---- front: lip or splitter, canards ----
  const zF = (y: number) => F.endZ(0, y, 1);
  if (o.front > 0) {
    const race = o.front === 2, d = race ? 0.16 : 0.09;
    const y = F.yF0 + 0.005, z = zF(F.yF0 + 0.04);
    const g = part(race ? CARBON : BLACK);
    bx(g, 0, y, z - 0.05 + d / 2, W * (race ? 0.86 : 0.74), 0.022, d + 0.1);
    if (race) for (const sx of [1, -1]) bx(part(), sx * W * 0.42, F.yF0 + 0.04, z + 0.02, 0.015, 0.07, 0.16);
  }
  if (o.canards) {
    for (const sx of [1, -1]) for (const [dy, w] of [[0.1, 0.13], [0.2, 0.1]]) {
      const y = F.yF0 + dy, x = W / 2 - 0.08, z = F.endZ(x - 0.05, y, 1) - 0.12;
      bx(part(), sx * (x + w / 2 - 0.03), y, z, w, 0.008, 0.18, 0, 0, sx * -0.14);
    }
  }

  // ---- arch flares / widebody: a rolled lip round each arch, standing out from the body ----
  if (o.flares) {
    const wide = o.flares === 2, out = FLARE_TRACK[o.flares];
    const r = F.wheelR + (wide ? 0.075 : 0.06), tube = wide ? 0.05 : 0.03;
    const lip = arch(r, tube, full);
    const g = wide ? B.body : part(BLACK);
    for (const za of [F.frontAxle, F.rearAxle]) for (const sx of [1, -1]) {
      const x = F.rockerX(za) + out * 0.5;
      // flattened across: deep where it meets the body, thin at its outer edge
      g.geometry(lip, new THREE.Matrix4().makeTranslation(sx * x, F.wheelR - 0.01, za).multiply(new THREE.Matrix4().makeScale((0.5 * out + 0.03) / tube, 1, 1)));
    }
  }

  // ---- side skirts ----
  if (o.skirts === 1) {
    const z0 = F.rearAxle + F.wheelR + 0.16, z1 = F.frontAxle - F.wheelR - 0.16, zc = (z0 + z1) / 2;
    const g = part(BLACK);
    for (const sx of [1, -1]) bx(g, sx * (F.rockerX(zc) + 0.015 + FLARE_TRACK[o.flares] * 0.4), F.sill + 0.035, zc, 0.06, 0.07, z1 - z0);
  }

  // ---- rear: valance or diffuser ----
  const zR = F.endZ(0, F.yR0 + 0.06, -1);
  if (o.rear > 0) {
    const g = part(o.rear === 2 ? CARBON : BLACK);
    bx(g, 0, F.yR0 + 0.035, zR + 0.04, W * 0.78, 0.08, 0.18);
    if (o.rear === 2) for (let i = -3; i <= 3; i++) bx(part(), i * W * 0.1, F.yR0 - 0.01, zR + 0.06, 0.016, 0.09, 0.3);
    if (o.rear === 1) bx(part(BLACK), 0, F.yR0 - 0.005, zR + 0.03, W * 0.6, 0.02, 0.2);
  }

  // ---- exhausts ----
  if (o.exhaust > 0) {
    const ey = F.yR0 + 0.015;
    const tint = TIP_TINTS[o.tips] ?? 0xffffff;
    const tip = (x: number, d: number) => {
      const z = F.endZ(x, ey, -1);
      chrome.setColor(tint);
      cyl(chrome, x, ey, z + 0.02, d, 0.18, 0, 0, !full);
      trim.setColor(0x050505);
      cyl(trim, x, ey, z - 0.071, d * 0.78, 0.004, 0, 0, !full);
      addOutlet({ x, y: ey, z: z - 0.072, dx: 0, dy: 0, dz: -1, r: d * 0.42 });
    };
    if (o.exhaust === 1) { tip(-W * 0.3, 0.085); if (F.twin) tip(W * 0.3, 0.085); }
    else if (o.exhaust === 2) for (const x of [-0.27, -0.13, 0.13, 0.27]) tip(x * W / 1.9, 0.075);
    else if (o.exhaust === 3) tip(0, 0.13);
    else if (o.exhaust === 4) {
      // side exit: twin pipes poking out of the sills just ahead of the rear wheels
      const z = F.rearAxle + F.wheelR + 0.22;
      for (const sx of [1, -1]) for (const dz of [0, 0.1]) {
        const x = F.rockerX(z) + 0.02;
        chrome.setColor(tint);
        cyl(chrome, sx * x, F.sill + 0.05, z + dz, 0.07, 0.14, Math.PI / 2, 0, !full);
        trim.setColor(0x050505);
        cyl(trim, sx * (x + 0.071), F.sill + 0.05, z + dz, 0.055, 0.004, Math.PI / 2, 0, !full);
        addOutlet({ x: sx * (x + 0.072), y: F.sill + 0.05, z: z + dz, dx: sx, dy: 0, dz: 0, r: 0.03 });
      }
    }
    chrome.setColor(0xffffff);
  }

  // ---- spoilers and wings ----
  const sp = o.spoiler;
  if (sp >= 2) {
    const zs = -hl + 0.2, ys = F.topY(zs);
    if (sp === 2) bx(o.mat < 0 ? B.body : part(), 0, ys + 0.015, -hl + 0.08, W * 0.72, 0.03, 0.12, 0, -0.18);
    else if (sp === 3) bx(o.mat < 0 ? B.body : part(), 0, ys + 0.03, -hl + 0.12, W * 0.8, 0.06, 0.24, 0, -0.32);
    else if (sp === 4 || sp === 5) {
      const gt = sp === 5;
      const wy = ys + (gt ? 0.34 : 0.22), wz = -hl + (gt ? 0.18 : 0.25);
      const wing = gt || o.mat >= 0 ? part() : B.body;
      bx(wing, 0, wy, wz, W * (gt ? 0.94 : 0.86), gt ? 0.03 : 0.04, gt ? 0.36 : 0.32, 0, gt ? -0.12 : -0.06);
      const up = gt ? part() : (trim.setColor(0x111214), trim);
      for (const sx of [-1, 1]) bx(up, sx * W * (gt ? 0.3 : 0.29), (ys + wy) / 2, wz + 0.03, 0.04, wy - ys, 0.12, 0, gt ? 0.25 : 0);
      if (gt || full) for (const sx of [-1, 1]) bx(gt ? part() : (trim.setColor(0x111214), trim), sx * W * (gt ? 0.47 : 0.43), wy + 0.02, wz, 0.015, gt ? 0.16 : 0.08, gt ? 0.4 : 0.3);
    } else if (sp === 6) {
      // swan-neck: the blade hangs from two pylons that rise from the deck and hook over it
      const zd = -hl + 0.42, yd = F.topY(zd), wy = yd + 0.36, wz = -hl + 0.16, span = W * 0.92;
      const g = part();
      bx(g, 0, wy, wz, span, 0.026, 0.32, 0, -0.14);
      for (const sx of [-1, 1]) {
        bx(part(), sx * span / 2, wy - 0.03, wz, 0.02, 0.11, 0.36);
        const x = sx * W * 0.2;
        const pts = [new THREE.Vector3(x, yd, zd), new THREE.Vector3(x, yd + 0.2, zd - 0.05), new THREE.Vector3(x, wy + 0.09, wz + 0.1), new THREE.Vector3(x, wy + 0.05, wz - 0.02), new THREE.Vector3(x, wy + 0.012, wz - 0.05)];
        const path = new THREE.CatmullRomCurve3(pts), n = full ? 6 : 3;
        for (let i = 0; i < n; i++) {
          const a = path.getPoint(i / n), b = path.getPoint((i + 1) / n), d = b.clone().sub(a);
          const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), d, new THREE.Vector3(1, 0, 0)).setPosition(a.clone().add(b).multiplyScalar(0.5));
          part().geometry(new THREE.BoxGeometry(0.016, 0.07, d.length() + 0.01), m);
        }
      }
    }
  }
}

/** extra downforce (N per (m/s)^2) and drag the parts add */
export function aeroEffect(o: Partial<AeroParts>) {
  const df = [0, 0, 0.08, 0.15, 0.35, 0.6, 0.7][o.spoiler ?? 0] + [0, 0.1, 0.25][o.front ?? 0] + [0, 0.05, 0.25][o.rear ?? 0] + (o.canards ? 0.15 : 0);
  const drag = [0, -0.01, 0, 0.004, 0.012, 0.025, 0.022][o.spoiler ?? 0] + (o.canards ? 0.006 : 0) + [0, 0.006, 0.014][o.flares ?? 0];
  return { df, drag };
}
