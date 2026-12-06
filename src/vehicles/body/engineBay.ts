import * as THREE from 'three';
import { GeoBuilder } from '../../utils/GeoBuilder';
import type { BodyShape } from './Body';
import type { PanelSpec } from './panels';

/**
 * The modelled space under an opening lid: a dark bay with inner wings and a firewall, and the
 * car's own engine in it (inline six, V8 or electric drive unit), or a luggage tub for a frunk.
 * One vertex-coloured mesh; shown only while the lid is open.
 */

const M = () => new THREE.Matrix4();

interface Bay { z0: number; z1: number; w: number; y0: number; yT: number }

/** the box under a lid: between hinge and front edge, inside the lid's width, below its skin */
function bayUnder(b: BodyShape, za: number, zb: number): Bay {
  const z0 = Math.min(za, zb) + 0.06, z1 = Math.max(za, zb) - 0.1;
  let w = 9, yT = 9;
  for (let z = z0; z <= z1; z += 0.05) {
    const K = b.keys(z);
    w = Math.min(w, K[6][0] - 0.05);
    yT = Math.min(yT, b.topY(0, z) - 0.06, b.topY(K[6][0] * 0.7, z) - 0.05);
  }
  return { z0, z1, w: Math.max(0.3, w), y0: 0.3, yT };
}

function tub(B: GeoBuilder, bay: Bay, floor: number, wall: number) {
  const { z0, z1, w, y0, yT } = bay, zc = (z0 + z1) / 2, len = z1 - z0, h = yT - y0;
  B.setColor(floor);
  B.box(0, y0, zc, w * 2, 0.02, len, 0, [1, 1, 1, 1, 1, 1]);
  B.setColor(wall);
  for (const s of [-1, 1]) B.box(s * (w + 0.01), y0 + h / 2, zc, 0.02, h, len, 0, [1, 1, 1, 1, 1, 1]);
  B.box(0, y0 + h / 2, z0 - 0.01, w * 2, h, 0.02, 0, [1, 1, 1, 1, 1, 1]);
  B.box(0, y0 + h / 2, z1 + 0.01, w * 2, h, 0.02, 0, [1, 1, 1, 1, 1, 1]);
}

const cyl = (B: GeoBuilder, r: number, len: number, m: THREE.Matrix4, seg = 12) => B.geometry(new THREE.CylinderGeometry(r, r, len, seg), m);
const boxAt = (B: GeoBuilder, sx: number, sy: number, sz: number, m: THREE.Matrix4) => B.geometry(new THREE.BoxGeometry(sx, sy, sz), m);

/** an inline six along the car: block, ribbed cam cover, intake runners, coolant and oil filler */
function inlineSix(B: GeoBuilder, bay: Bay, cover: number, accent: number) {
  const { z0, z1, y0, yT } = bay, zc = (z0 + z1) / 2 - 0.05, len = Math.min(0.72, (z1 - z0) * 0.7);
  const top = yT - 0.04, blockTop = top - 0.11;
  B.setColor(0x3a3d42);
  boxAt(B, 0.4, blockTop - (y0 + 0.08), len, M().makeTranslation(0, (blockTop + y0 + 0.08) / 2, zc));
  B.setColor(cover);
  boxAt(B, 0.3, 0.09, len * 0.96, M().makeTranslation(0, blockTop + 0.045, zc));
  B.setColor(accent);
  for (let i = 0; i < 6; i++) boxAt(B, 0.26, 0.012, 0.018, M().makeTranslation(0, blockTop + 0.095, zc - len * 0.42 + (i * len * 0.84) / 5));
  // intake: six runners into a plenum on the right
  B.setColor(0x24262a);
  boxAt(B, 0.1, 0.1, len * 0.9, M().makeTranslation(0.28, blockTop - 0.02, zc));
  B.setColor(0x9aa1a8);
  for (let i = 0; i < 6; i++) cyl(B, 0.022, 0.14, M().makeTranslation(0.19, blockTop + 0.02, zc - len * 0.42 + (i * len * 0.84) / 5).multiply(M().makeRotationZ(Math.PI / 2 - 0.4)), 8);
  // oil filler cap
  B.setColor(0xf2c230);
  cyl(B, 0.028, 0.03, M().makeTranslation(-0.07, blockTop + 0.1, zc + len * 0.3), 12);
}

/** a V8 in the back: two cam covers in a V, a carbon plenum between them, turbos and headers */
function vee8(B: GeoBuilder, bay: Bay, cover: number, accent: number) {
  const { z0, z1, y0, yT } = bay, zc = (z0 + z1) / 2, len = Math.min(0.6, (z1 - z0) * 0.7);
  const top = yT - 0.04;
  B.setColor(0x3a3d42);
  boxAt(B, 0.5, top - 0.18 - y0, len, M().makeTranslation(0, (top - 0.18 + y0) / 2, zc));
  for (const s of [-1, 1]) {
    B.setColor(cover);
    boxAt(B, 0.17, 0.08, len * 0.95, M().makeTranslation(s * 0.19, top - 0.12, zc).multiply(M().makeRotationZ(-s * 0.55)));
    B.setColor(accent);
    boxAt(B, 0.12, 0.01, len * 0.7, M().makeTranslation(s * 0.2, top - 0.08, zc).multiply(M().makeRotationZ(-s * 0.55)));
    // turbo and its heat shield
    B.setColor(0xb8bec6);
    cyl(B, 0.075, 0.12, M().makeTranslation(s * 0.42, top - 0.2, zc - len * 0.45).multiply(M().makeRotationZ(Math.PI / 2)), 14);
    // exhaust headers
    B.setColor(0x8c6a4e);
    for (let i = 0; i < 4; i++) cyl(B, 0.018, 0.2, M().makeTranslation(s * 0.33, top - 0.25, zc - len * 0.35 + (i * len * 0.7) / 3).multiply(M().makeRotationZ(s * 0.9)), 6);
  }
  B.setColor(0x1c1e22);
  boxAt(B, 0.22, 0.07, len * 0.85, M().makeTranslation(0, top - 0.06, zc));
}

/** electric front axle: a motor housing across the car, inverter, orange high-voltage cables */
function electric(B: GeoBuilder, bay: Bay) {
  const { z0, z1, y0, yT, w } = bay, zc = (z0 + z1) / 2;
  // a carpeted frunk tray over most of the bay, with the drive unit visible in front of it
  B.setColor(0x16171a);
  boxAt(B, w * 1.5, 0.22, (z1 - z0) * 0.5, M().makeTranslation(0, yT - 0.18, z0 + (z1 - z0) * 0.27));
  B.setColor(0xaab0b7);
  cyl(B, 0.13, w * 1.1, M().makeTranslation(0, y0 + 0.2, zc + (z1 - z0) * 0.2).multiply(M().makeRotationZ(Math.PI / 2)), 18);
  B.setColor(0x2b2e33);
  boxAt(B, 0.36, 0.12, 0.24, M().makeTranslation(0.05, y0 + 0.38, zc + (z1 - z0) * 0.22));
  B.setColor(0xff7a1a);
  for (const s of [-1, 1]) cyl(B, 0.016, 0.42, M().makeTranslation(s * 0.12, y0 + 0.34, zc + (z1 - z0) * 0.02).multiply(M().makeRotationX(Math.PI / 2)), 8);
  B.setColor(0xff7a1a);
  boxAt(B, 0.14, 0.004, 0.06, M().makeTranslation(0.05, y0 + 0.443, zc + (z1 - z0) * 0.22));
}

/** strut towers, a strut brace, radiator, battery and fluid reservoirs round a front-engined bay */
function bayKit(B: GeoBuilder, bay: Bay, axle: number, brace: number) {
  const { z0, z1, w, y0, yT } = bay;
  const zs = Math.min(z1 - 0.1, Math.max(z0 + 0.1, axle));
  B.setColor(0x2a2c30);
  for (const s of [-1, 1]) cyl(B, 0.08, yT - 0.08 - y0, M().makeTranslation(s * (w - 0.1), (yT - 0.08 + y0) / 2, zs), 14);
  B.setColor(brace);
  cyl(B, 0.022, (w - 0.1) * 2, M().makeTranslation(0, yT - 0.06, zs).multiply(M().makeRotationZ(Math.PI / 2)), 10);
  B.setColor(0x1a1c20);
  boxAt(B, w * 1.6, yT - y0 - 0.12, 0.04, M().makeTranslation(0, (yT + y0) / 2 - 0.04, z1 - 0.05));
  B.setColor(0x15161a);
  boxAt(B, 0.2, 0.17, 0.16, M().makeTranslation(-(w - 0.2), y0 + 0.1, z0 + 0.14));
  for (const [x, cap] of [[w - 0.18, 0x3a7bd5], [-(w - 0.22), 0xf2c230]] as [number, number][]) {
    B.setColor(0xd9d6cc);
    cyl(B, 0.05, 0.12, M().makeTranslation(x, yT - 0.18, z1 - 0.22), 12);
    B.setColor(cap);
    cyl(B, 0.03, 0.025, M().makeTranslation(x, yT - 0.11, z1 - 0.22), 12);
  }
}

export interface EngineBays { front?: THREE.BufferGeometry; rear?: THREE.BufferGeometry }

/** build the bays behind the car's lids for its engine type */
export function buildEngineBays(b: BodyShape, P: PanelSpec, frontAxle: number, accent = 0xc0161c): EngineBays {
  const out: EngineBays = {};
  if (P.hood) {
    const bay = bayUnder(b, P.hood.z0, P.hood.z1);
    const B = new GeoBuilder();
    tub(B, bay, 0x141518, 0x1e2024);
    if (P.engine === 'front') {
      if (P.layout === 'V') vee8(B, bay, 0x2b2d31, accent);
      else inlineSix(B, bay, P.cover ?? 0x2b2d31, accent);
      bayKit(B, bay, frontAxle, 0x2a6cff);
    } else if (P.engine === 'ev') {
      electric(B, bay);
      bayKit(B, bay, frontAxle, 0x2b2e33);
    }
    // mid-engined: the front lid is a luggage tub, which tub() already is
    out.front = B.build();
  }
  if (P.trunk && P.engine === 'mid') {
    const bay = bayUnder(b, P.trunk.z0, P.trunk.z1);
    const B = new GeoBuilder();
    tub(B, bay, 0x141518, 0x1e2024);
    vee8(B, bay, 0x1c1e22, accent);
    out.rear = B.build();
  } else if (P.trunk) {
    // an ordinary boot: a carpeted tub
    const bay = bayUnder(b, P.trunk.z0, P.trunk.z1);
    const B = new GeoBuilder();
    tub(B, { ...bay, y0: Math.max(bay.y0, bay.yT - 0.45) }, 0x101113, 0x17181b);
    out.rear = B.build();
  }
  return out;
}
