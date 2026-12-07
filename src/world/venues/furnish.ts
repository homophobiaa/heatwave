import { GeoBuilder } from '../../utils/GeoBuilder';
import { RNG } from '../../utils/math';

export type VenueKind = 'shop' | 'petrol' | 'cafe' | 'hotel' | 'house' | 'apartment' | 'club' | 'stripclub' | 'warehouse' | 'parking';

/** the inside of the room in the venue's frame: x across, z towards the street, y up from the floor */
export interface Room {
  hx: number; zb: number; zf: number; h: number;
  /** the people's door (centre x, width) in the front wall */
  dx: number; dw: number;
  /** an opening for cars, if any */
  car?: { x: number; w: number };
}

/** what a layout builds into: furniture, glowing parts, colliders, staff spots, parked cars */
export interface Fit {
  B: GeoBuilder;
  G: GeoBuilder;
  rng: RNG;
  /** a box collider in the venue frame (centre, half sizes, turn, top) */
  col: (x: number, z: number, hx: number, hz: number, a: number, y1: number) => void;
  staff: { x: number; z: number; a: number; role: string }[];
  cars: { x: number; z: number; a: number }[];
  /** the animated floor of a club */
  dance?: { x: number; z: number; w: number; d: number };
  /** a strip club's dancers: where each one works (on a stage or by a pole) and faces */
  dancers?: { x: number; y: number; z: number; a: number; pole: { x: number; z: number } | null }[];
  /** a strip club's private booth: where the guest sits, facing a, and where the dancer stands */
  booth?: { x: number; z: number; a: number };
}

/** a point of an item placed at (x, z) turned by a: (u across, w forward) */
const P = (x: number, z: number, a: number, u: number, w: number): [number, number] => [x + u * Math.cos(a) + w * Math.sin(a), z - u * Math.sin(a) + w * Math.cos(a)];

/** a box in an item's frame */
function ib(B: GeoBuilder, c: number, x: number, z: number, a: number, u: number, y: number, w: number, su: number, sy: number, sw: number, faces = [1, 1, 1, 1, 1, 0]) {
  const [px, pz] = P(x, z, a, u, w);
  B.setColor(c);
  B.box(px, y, pz, su, sy, sw, a, faces);
}

const PRODUCT = [0xe63946, 0xf4a261, 0x2a9d8f, 0x264653, 0xe9c46a, 0x8ecae6, 0xffb703, 0xfb8500, 0x9b5de5, 0xf15bb5, 0x00bbf9, 0x00f5d4, 0xffffff, 0x3a86ff];
const WOOD = 0x8a5a36, WOOD_D = 0x5b3a22, STEEL = 0x9aa0a6, DARK = 0x2a2c31;

export function shelf(f: Fit, x: number, z: number, a: number, len: number, double = true, h = 1.75) {
  const { B, rng } = f;
  const dep = double ? 0.9 : 0.45, w0 = double ? 0 : -0.2;
  ib(B, 0x3b3f46, x, z, a, 0, 0.06, w0, len, 0.12, dep);
  ib(B, 0xe9e9ec, x, z, a, 0, h / 2, double ? 0 : -0.42, len, h, 0.04);
  for (const s of [-1, 1]) ib(B, 0xd6d7db, x, z, a, s * (len / 2 - 0.02), h / 2, w0, 0.04, h, dep);
  const sides = double ? [-1, 1] : [1];
  for (let i = 0; i < 4; i++) {
    const y = 0.16 + i * 0.42;
    ib(B, 0xf1f1f3, x, z, a, 0, y, w0, len - 0.06, 0.03, dep - 0.02);
    for (const s of sides) {
      let u = -len / 2 + 0.06;
      const col = rng.pick(PRODUCT);
      while (u < len / 2 - 0.12) {
        const pw = rng.range(0.08, 0.2), ph = rng.range(0.1, 0.3);
        if (rng.chance(0.92)) ib(B, rng.chance(0.7) ? col : rng.pick(PRODUCT), x, z, a, u + pw / 2, y + 0.015 + ph / 2, double ? s * 0.22 : 0, pw - 0.015, ph, 0.3);
        u += pw;
      }
    }
  }
  f.col(...P(x, z, a, 0, w0), len / 2, dep / 2, a, h);
}

export function fridges(f: Fit, x: number, z: number, a: number, len: number) {
  const { B, G, rng } = f;
  ib(B, 0xeceef0, x, z, a, 0, 1.08, 0, len, 2.16, 0.75, [1, 1, 0, 1, 1, 0]);
  ib(B, 0xeceef0, x, z, a, 0, 0.12, 0.3, len, 0.24, 0.15);
  ib(B, 0xeceef0, x, z, a, 0, 2.06, 0.3, len, 0.2, 0.15);
  G.setColor(0xe8f4ff, 1.3);
  const [gx, gz] = P(x, z, a, 0, 0.3);
  G.box(gx, 1.08, gz, len - 0.16, 1.7, 0.02, a, [0, 0, 1, 0, 0, 0]);
  const n = Math.max(1, Math.round(len / 0.8));
  for (let i = 0; i <= n; i++) ib(B, 0x50555c, x, z, a, -len / 2 + (i * len) / n, 1.08, 0.39, 0.05, 1.9, 0.05);
  for (let k = 0; k < 4; k++) {
    const y = 0.38 + k * 0.42;
    ib(B, 0xbfc4ca, x, z, a, 0, y - 0.02, 0.2, len - 0.12, 0.02, 0.3);
    for (let u = -len / 2 + 0.12; u < len / 2 - 0.1; u += 0.11) ib(B, rng.pick(PRODUCT), x, z, a, u, y + 0.13, 0.22, 0.07, 0.24, 0.07);
  }
  f.col(...P(x, z, a, 0, 0), len / 2, 0.38, a, 2.2);
}

export function counter(f: Fit, x: number, z: number, a: number, len: number, dep: number, h: number, front: number, top: number) {
  ib(f.B, front, x, z, a, 0, (h - 0.04) / 2, 0, len, h - 0.04, dep);
  ib(f.B, top, x, z, a, 0, h - 0.02, 0.04, len + 0.06, 0.04, dep + 0.1);
  ib(f.B, DARK, x, z, a, 0, 0.05, 0.02, len - 0.04, 0.1, dep - 0.04);
  f.col(...P(x, z, a, 0, 0), len / 2, dep / 2, a, h);
}

export function register(f: Fit, x: number, z: number, a: number, y: number) {
  ib(f.B, DARK, x, z, a, 0, y + 0.06, 0, 0.36, 0.12, 0.32);
  ib(f.B, DARK, x, z, a, 0, y + 0.25, -0.06, 0.3, 0.24, 0.03);
  f.G.setColor(0x7fd7ff, 1.1);
  const [gx, gz] = P(x, z, a, 0, -0.04);
  f.G.box(gx, y + 0.27, gz, 0.26, 0.16, 0.01, a + Math.PI, [0, 0, 1, 0, 0, 0]);
}

export function chair(f: Fit, x: number, z: number, a: number, c: number, legs = STEEL) {
  for (const [u, w] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) ib(f.B, legs, x, z, a, u, 0.22, w, 0.035, 0.44, 0.035);
  ib(f.B, c, x, z, a, 0, 0.465, 0, 0.44, 0.05, 0.44);
  ib(f.B, c, x, z, a, 0, 0.72, -0.2, 0.42, 0.42, 0.04);
}

export function roundTable(f: Fit, x: number, z: number, r: number, top: number, chairs: number, chairCol: number) {
  const { B } = f;
  B.setColor(DARK); B.cylinder(x, 0, z, 0.22, 0.03, 14);
  B.setColor(STEEL); B.cylinder(x, 0.03, z, 0.035, 0.7, 8, false);
  B.setColor(top); B.cylinder(x, 0.72, z, r, 0.035, 20);
  for (let i = 0; i < chairs; i++) {
    const ang = (i / chairs) * Math.PI * 2 + 0.4;
    chair(f, x + Math.sin(ang) * (r + 0.38), z + Math.cos(ang) * (r + 0.38), ang + Math.PI, chairCol);
  }
  f.col(x, z, r * 0.8, r * 0.8, 0, 0.76);
}

export function stool(f: Fit, x: number, z: number, h: number, seat: number) {
  f.B.setColor(DARK); f.B.cylinder(x, 0, z, 0.2, 0.03, 12);
  f.B.setColor(STEEL); f.B.cylinder(x, 0.03, z, 0.03, h - 0.06, 6, false);
  f.B.setColor(seat); f.B.cylinder(x, h - 0.07, z, 0.19, 0.07, 14);
}

export function sofa(f: Fit, x: number, z: number, a: number, len: number, c: number, cushion = c) {
  const { B } = f;
  ib(B, DARK, x, z, a, 0, 0.05, 0, len - 0.1, 0.1, 0.8);
  ib(B, c, x, z, a, 0, 0.25, 0, len, 0.3, 0.9);
  ib(B, c, x, z, a, 0, 0.62, -0.35, len, 0.6, 0.22);
  for (const s of [-1, 1]) ib(B, c, x, z, a, s * (len / 2 - 0.1), 0.5, 0.02, 0.2, 0.3, 0.86);
  const n = Math.max(1, Math.round((len - 0.4) / 0.7));
  const cw = (len - 0.44) / n;
  for (let i = 0; i < n; i++) {
    const u = -len / 2 + 0.22 + cw * (i + 0.5);
    ib(B, cushion, x, z, a, u, 0.46, 0.06, cw - 0.03, 0.12, 0.66);
    ib(B, cushion, x, z, a, u, 0.72, -0.2, cw - 0.05, 0.42, 0.12);
  }
  f.col(...P(x, z, a, 0, 0), len / 2, 0.45, a, 0.9);
}

export function lowTable(f: Fit, x: number, z: number, a: number, len: number, dep: number, top: number, h = 0.42) {
  for (const [u, w] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ib(f.B, DARK, x, z, a, u * (len / 2 - 0.06), h / 2, w * (dep / 2 - 0.06), 0.05, h, 0.05);
  ib(f.B, top, x, z, a, 0, h - 0.02, 0, len, 0.04, dep);
  f.col(...P(x, z, a, 0, 0), len / 2, dep / 2, a, h);
}

export function rug(f: Fit, x: number, z: number, a: number, w: number, d: number, c: number, border: number) {
  ib(f.B, border, x, z, a, 0, 0.008, 0, w, 0.012, d, [0, 0, 0, 0, 1, 0]);
  ib(f.B, c, x, z, a, 0, 0.016, 0, w - 0.3, 0.01, d - 0.3, [0, 0, 0, 0, 1, 0]);
}

export function bed(f: Fit, x: number, z: number, a: number, w: number, duvet: number) {
  const { B } = f, l = 2.1;
  ib(B, WOOD_D, x, z, a, 0, 0.15, 0, w + 0.08, 0.3, l);
  ib(B, 0xf6f4ef, x, z, a, 0, 0.42, 0.02, w, 0.24, l - 0.1);
  ib(B, duvet, x, z, a, 0, 0.56, 0.3, w + 0.04, 0.08, l - 0.6);
  for (const s of w > 1.2 ? [-1, 1] : [0]) ib(B, 0xffffff, x, z, a, s * w * 0.24, 0.6, -l / 2 + 0.3, w > 1.2 ? w * 0.4 : w * 0.7, 0.14, 0.38);
  ib(B, WOOD_D, x, z, a, 0, 0.6, -l / 2 - 0.02, w + 0.16, 1.2, 0.06);
  f.col(...P(x, z, a, 0, 0), w / 2 + 0.05, l / 2, a, 0.65);
}

export function cabinet(f: Fit, x: number, z: number, a: number, len: number, h: number, dep: number, c: number, doors = 2) {
  ib(f.B, c, x, z, a, 0, h / 2, 0, len, h, dep);
  for (let i = 1; i < doors; i++) ib(f.B, WOOD_D, x, z, a, -len / 2 + (i * len) / doors, h / 2, dep / 2, 0.01, h - 0.08, 0.01);
  for (let i = 0; i < doors; i++) ib(f.B, STEEL, x, z, a, -len / 2 + ((i + 0.5) * len) / doors + (i % 2 ? -0.1 : 0.1), h * 0.55, dep / 2 + 0.015, 0.02, 0.18, 0.03);
  f.col(...P(x, z, a, 0, 0), len / 2, dep / 2, a, h);
}

export function bookshelf(f: Fit, x: number, z: number, a: number, len: number) {
  const { B, rng } = f;
  ib(B, WOOD, x, z, a, 0, 1.0, -0.12, len, 2.0, 0.04);
  for (const s of [-1, 1]) ib(B, WOOD, x, z, a, s * len / 2, 1.0, 0, 0.04, 2.0, 0.3);
  for (let k = 0; k < 5; k++) {
    const y = 0.05 + k * 0.45;
    ib(B, WOOD, x, z, a, 0, y, 0, len, 0.03, 0.3);
    if (k === 4) break;
    for (let u = -len / 2 + 0.06; u < len / 2 - 0.08;) {
      const bw = rng.range(0.03, 0.07), bh = rng.range(0.22, 0.34);
      if (rng.chance(0.85)) ib(B, rng.pick([0x7b2d26, 0x1d3557, 0x2a9d8f, 0xe9c46a, 0x6d597a, 0x355070, 0xb56576, 0xeae2b7]), x, z, a, u, y + 0.02 + bh / 2, 0.01, bw, bh, 0.22);
      u += bw + 0.004;
    }
  }
  f.col(...P(x, z, a, 0, 0), len / 2, 0.16, a, 2.0);
}

export function tv(f: Fit, x: number, z: number, a: number) {
  cabinet(f, x, z, a, 1.8, 0.48, 0.42, 0x34312e, 3);
  ib(f.B, 0x0d0e10, x, z, a, 0, 0.98, -0.02, 1.4, 0.8, 0.05);
  f.G.setColor(0x4a7bd6, 0.9);
  const [gx, gz] = P(x, z, a, 0, 0.006);
  f.G.box(gx, 0.98, gz, 1.32, 0.72, 0.01, a, [0, 0, 1, 0, 0, 0]);
}

export function plant(f: Fit, x: number, z: number, s = 1, pot = 0xe9e4d8) {
  const { B } = f;
  B.setColor(pot); B.cylinder(x, 0, z, 0.26 * s, 0.45 * s, 12, true, 0.32 * s);
  B.setColor(0x3b2a1e); B.cylinder(x, 0.42 * s, z, 0.3 * s, 0.03, 12);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + i * 0.7, tilt = 0.45 + (i % 3) * 0.25, len = (0.7 + (i % 4) * 0.14) * s;
    const by = 0.45 * s, dx = Math.sin(ang), dz = Math.cos(ang);
    const tx = x + dx * Math.sin(tilt) * len, ty = by + Math.cos(tilt) * len, tz = z + dz * Math.sin(tilt) * len;
    const px = -dz * 0.11 * s, pz = dx * 0.11 * s;
    B.setColor(i % 2 ? 0x2f7d3a : 0x3f9a48);
    const q: number[][] = [[x, by, z], [x + px * 0.3, by, z + pz * 0.3], [(x + tx) / 2 + px, (by + ty) / 2 + 0.05, (z + tz) / 2 + pz], [tx, ty, tz]];
    B.quad([q[0], q[1], q[2], q[3]]); B.quad([q[3], q[2], q[1], q[0]]);
    const q2: number[][] = [[x, by, z], [tx, ty, tz], [(x + tx) / 2 - px, (by + ty) / 2 + 0.05, (z + tz) / 2 - pz], [x - px * 0.3, by, z - pz * 0.3]];
    B.quad([q2[0], q2[1], q2[2], q2[3]]); B.quad([q2[3], q2[2], q2[1], q2[0]]);
  }
  f.col(x, z, 0.3 * s, 0.3 * s, 0, 1.2 * s);
}

export function pendant(f: Fit, x: number, z: number, ceil: number, drop: number, shade: number, glow = 0xffd9a0) {
  f.B.setColor(DARK); f.B.box(x, ceil - drop / 2, z, 0.015, drop, 0.015);
  f.B.setColor(shade); f.B.cylinder(x, ceil - drop - 0.22, z, 0.24, 0.22, 16, false, 0.08);
  f.G.setColor(glow, 1.8); f.G.cylinder(x, ceil - drop - 0.2, z, 0.12, 0.06, 10, true);
}

/** a long light fitting flush with the ceiling */
export function tube(f: Fit, x: number, z: number, a: number, len: number, ceil: number, c = 0xfff6e8) {
  ib(f.B, 0xdedfe2, x, z, a, 0, ceil - 0.03, 0, len + 0.1, 0.05, 0.26, [1, 1, 1, 1, 0, 1]);
  f.G.setColor(c, 1.6);
  const [gx, gz] = P(x, z, a, 0, 0);
  f.G.box(gx, ceil - 0.06, gz, len, 0.012, 0.18, a, [0, 0, 0, 0, 0, 1]);
}

export function kitchen(f: Fit, x: number, z: number, a: number, len: number, top = 0xe8e4dc, front = 0xf5f3ee) {
  const { B, G } = f;
  cabinet(f, x, z, a, len, 0.88, 0.6, front, Math.max(2, Math.round(len / 0.6)));
  ib(B, top, x, z, a, 0, 0.9, 0.02, len + 0.04, 0.04, 0.64);
  ib(B, 0xb8bec4, x, z, a, -len * 0.22, 0.915, 0.04, 0.55, 0.012, 0.4);
  ib(B, 0x111214, x, z, a, len * 0.25, 0.915, 0.04, 0.6, 0.012, 0.5);
  G.setColor(0xff5a2e, 0.6);
  for (const du of [-0.14, 0.14]) for (const dw of [-0.12, 0.12]) {
    const [gx, gz] = P(x, z, a, len * 0.25 + du, 0.04 + dw);
    G.cylinder(gx, 0.922, gz, 0.08, 0.002, 12);
  }
  ib(B, STEEL, x, z, a, -len * 0.22, 1.12, -0.18, 0.03, 0.4, 0.03);
  // wall units and a splashback
  ib(B, 0xd9d2c3, x, z, a, 0, 1.2, -0.29, len, 0.6, 0.02, [0, 0, 1, 0, 0, 0]);
  ib(B, front, x, z, a, 0, 1.85, -0.12, len, 0.7, 0.35);
  for (let i = 1; i < Math.round(len / 0.6); i++) ib(B, WOOD_D, x, z, a, -len / 2 + (i * len) / Math.round(len / 0.6), 1.85, 0.056, 0.01, 0.66, 0.01);
  // tall fridge at the end
  ib(B, 0xe3e5e8, x, z, a, len / 2 + 0.36, 1.0, 0, 0.7, 2.0, 0.66);
  ib(B, STEEL, x, z, a, len / 2 + 0.06, 1.2, 0.34, 0.03, 0.5, 0.03);
  f.col(...P(x, z, a, len / 2 + 0.36, 0), 0.36, 0.34, a, 2.0);
}

export function bar(f: Fit, x: number, z: number, a: number, len: number, neon: number) {
  const { B, G, rng } = f;
  counter(f, x, z, a, len, 0.65, 1.1, 0x1b1c22, 0x3a2a24);
  G.setColor(neon, 2.2);
  const [gx, gz] = P(x, z, a, 0, 0.34);
  G.box(gx, 0.95, gz, len, 0.04, 0.02, a, [0, 0, 1, 0, 0, 0]);
  // back bar: shelves of glowing bottles before a mirror
  ib(B, 0x15161b, x, z, a, 0, 1.6, -1.45, len, 3.2, 0.1);
  ib(B, 0x30343c, x, z, a, 0, 1.75, -1.39, len - 0.4, 1.3, 0.02, [0, 0, 1, 0, 0, 0]);
  cabinet(f, x, z, a, len, 0.9, 0.5, 0x1d1e24, Math.round(len / 0.8));
  for (let k = 0; k < 3; k++) {
    const y = 1.2 + k * 0.42;
    ib(B, 0x8a8f98, x, z, a, 0, y, -1.3, len - 0.4, 0.025, 0.2);
    for (let u = -len / 2 + 0.3; u < len / 2 - 0.3; u += 0.13) {
      const c = rng.pick([0xffb347, 0x8bd450, 0x5ec8ff, 0xff6fa8, 0xfff1c1, 0xc78cff]);
      G.setColor(c, 0.75);
      const [bx, bz] = P(x, z, a, u, -1.3);
      G.cylinder(bx, y + 0.015, bz, 0.035, rng.range(0.2, 0.3), 6, true, 0.025);
    }
  }
  // the counter sits a step out from the back bar: the gap behind is where the bartender stands
  const [cx, cz] = P(x, z, a, 0, -0.95);
  f.staff.push({ x: cx, z: cz, a, role: 'bar' });
  for (let u = -len / 2 + 0.5; u < len / 2 - 0.3; u += 0.75) {
    const [sx, sz] = P(x, z, a, u, 0.75);
    stool(f, sx, sz, 0.78, 0xb0384f);
  }
}

/** a chrome dance pole, floor to ceiling, with a base plate */
export function pole(f: Fit, x: number, y: number, z: number, top: number) {
  f.B.setColor(0xe8ebef); f.B.cylinder(x, y, z, 0.022, top - y, 12, false);
  f.B.setColor(0xc9ccd2); f.B.cylinder(x, y, z, 0.12, 0.02, 16); f.B.cylinder(x, top - 0.04, z, 0.1, 0.04, 16);
  f.col(x, z, 0.06, 0.06, 0, top);
}

/**
 * A raised round stage with a runway towards the room, mirrored back wall, edge lights and two
 * poles. Returns the stage top height.
 */
export function stage(f: Fit, x: number, z: number, r: number, run: number, h: number, ceil: number, neon: number) {
  const { B, G } = f, y = 0.62;
  // tiered round platform: a dark plinth, a glossy top with an inset ring
  B.setColor(0x0f0e12); B.cylinder(x, 0, z, r + 0.08, y - 0.04, 40);
  B.setColor(0x1d1a22); B.cylinder(x, y - 0.04, z, r, 0.04, 40);
  B.setColor(0x2a2430); B.cylinder(x, y, z, r * 0.62, 0.006, 40);
  // the runway out to the room, its tip rounded
  B.setColor(0x0f0e12); B.box(x, (y - 0.04) / 2, z + r + run / 2 - 0.3, 1.5, y - 0.04, run + 0.6);
  B.setColor(0x1d1a22); B.box(x, y - 0.02, z + r + run / 2 - 0.3, 1.42, 0.04, run + 0.6);
  B.setColor(0x0f0e12); B.cylinder(x, 0, z + r + run, 1.0, y - 0.04, 28);
  B.setColor(0x1d1a22); B.cylinder(x, y - 0.04, z + r + run, 0.94, 0.04, 28);
  // light strips round the edges
  G.setColor(neon, 2.6);
  for (let i = 0; i < 48; i++) {
    const a0 = (i / 48) * Math.PI * 2, a1 = ((i + 1) / 48) * Math.PI * 2;
    if (Math.abs(Math.sin((a0 + a1) / 2)) < 0.32 && Math.cos((a0 + a1) / 2) > 0) continue; // where the runway leaves
    const cx = x + Math.sin((a0 + a1) / 2) * (r + 0.085), cz = z + Math.cos((a0 + a1) / 2) * (r + 0.085);
    G.box(cx, y - 0.1, cz, 0.04, 0.05, (r + 0.085) * (a1 - a0) + 0.01, (a0 + a1) / 2);
  }
  for (const s of [-1, 1]) G.box(x + s * 0.76, y - 0.1, z + r + run / 2 - 0.15, 0.02, 0.05, run - 0.3);
  G.setColor(0xffd9f0, 1.6);
  for (let k = 0; k < 7; k++) G.cylinder(x + Math.sin(k * 0.9) * 0.7, y - 0.035, z + r + 0.3 + (k * (run - 0.3)) / 6, 0.03, 0.02, 8);
  // a mirror panel behind the stage and a lighting truss over it
  ib(B, 0x30343c, x, z - r - 0.35, 0, 0, h * 0.5, 0, r * 2 + 1.2, h * 0.8, 0.04, [0, 0, 1, 0, 0, 0]);
  B.setColor(0x1b1b20);
  B.box(x, ceil - 0.35, z, r * 2 + 0.6, 0.08, 0.08); B.box(x, ceil - 0.35, z + r + run * 0.6, 1.6, 0.08, 0.08);
  for (let i = 0; i < 6; i++) {
    const lx = x - r + (i * r * 2) / 5;
    B.setColor(0x15151a); B.box(lx, ceil - 0.5, z + 0.12, 0.22, 0.22, 0.26);
    G.setColor([0xff2d95, 0xc04dff, 0xff6ab5][i % 3], 2.2); G.cylinder(lx, ceil - 0.65, z + 0.24, 0.08, 0.04, 10);
  }
  pole(f, x, y, z, ceil);
  pole(f, x, y, z + r + run, ceil);
  // the platform blocks walking; dancers stand on top of it
  f.col(x, z, r * 0.72, r * 0.72, 0, y);
  f.col(x, z + r + run / 2 - 0.2, 0.75, run / 2 + 0.3, 0, y);
  f.col(x, z + r + run, 0.72, 0.72, 0, y);
  return y;
}

export function column(f: Fit, x: number, z: number, s: number, h: number, c: number, cap = c) {
  f.B.setColor(c); f.B.box(x, h / 2, z, s, h, s);
  f.B.setColor(cap); f.B.box(x, h - 0.12, z, s + 0.16, 0.24, s + 0.16); f.B.box(x, 0.08, z, s + 0.12, 0.16, s + 0.12);
  f.col(x, z, s / 2 + 0.06, s / 2 + 0.06, 0, h);
}

export function crates(f: Fit, x: number, z: number, a: number, n: number) {
  const { rng } = f;
  ib(f.B, 0x9c7a4f, x, z, a, 0, 0.07, 0, 1.2, 0.14, 1.0);
  let y = 0.14;
  for (let i = 0; i < n; i++) {
    const s = rng.range(0.45, 0.6), h = rng.range(0.35, 0.55);
    for (const [u, w] of [[-0.3, -0.24], [0.3, -0.24], [-0.3, 0.24], [0.3, 0.24]]) if (rng.chance(0.85)) ib(f.B, rng.pick([0xc49a6c, 0xb68a59, 0xd2ab7a, 0xa5794b]), x, z, a, u, y + h / 2, w, s, h, s * 0.85);
    y += h;
  }
  f.col(...P(x, z, a, 0, 0), 0.62, 0.52, a, y);
}

export function rack(f: Fit, x: number, z: number, a: number, len: number, levels: number) {
  const bays = Math.round(len / 2.7), h = levels * 1.5;
  for (let i = 0; i <= bays; i++) for (const w of [-0.5, 0.5]) ib(f.B, 0x2456a6, x, z, a, -len / 2 + (i * len) / bays, h / 2, w, 0.1, h, 0.1);
  for (let k = 1; k <= levels; k++) for (const w of [-0.5, 0.5]) ib(f.B, 0xf07a1a, x, z, a, 0, k * 1.5 - 0.08, w, len, 0.12, 0.08);
  for (let k = 0; k < levels; k++) for (let i = 0; i < bays; i++) {
    if (!f.rng.chance(0.8)) continue;
    const u = -len / 2 + ((i + 0.5) * len) / bays, y = k === 0 ? 0 : k * 1.5 - 0.02;
    for (const du of [-0.62, 0.62]) {
      if (!f.rng.chance(0.85)) continue;
      ib(f.B, 0x9c7a4f, x, z, a, u + du, y + 0.07, 0, 1.1, 0.14, 1.0);
      const hh = f.rng.range(0.6, 1.1);
      ib(f.B, f.rng.pick([0xc49a6c, 0xb68a59, 0xd9c9a8, 0x6f8fa8]), x, z, a, u + du, y + 0.14 + hh / 2, 0, 1.0, hh, 0.95);
    }
  }
  f.col(...P(x, z, a, 0, 0), len / 2 + 0.05, 0.58, a, h);
}

export function forklift(f: Fit, x: number, z: number, a: number) {
  const B = f.B;
  ib(B, 0xf2b705, x, z, a, 0, 0.7, -0.2, 1.1, 0.9, 1.9);
  ib(B, 0x2a2b2e, x, z, a, 0, 0.75, -1.15, 1.1, 0.9, 0.3);
  for (const s of [-1, 1]) {
    ib(B, 0x1c1d20, x, z, a, s * 0.5, 1.6, -0.1, 0.06, 1.8, 0.06);
    ib(B, 0x1c1d20, x, z, a, s * 0.5, 1.6, -0.9, 0.06, 1.8, 0.06);
    ib(B, 0x333539, x, z, a, s * 0.32, 1.25, 1.05, 0.08, 2.5, 0.12);
    ib(B, 0x7d8086, x, z, a, s * 0.25, 0.08, 1.6, 0.12, 0.06, 1.1);
    for (const w of [-0.7, 0.55]) ib(B, 0x111111, x, z, a, s * 0.55, 0.28, w, 0.25, 0.56, 0.56);
  }
  ib(B, 0x1c1d20, x, z, a, 0, 2.5, -0.5, 1.1, 0.06, 0.95);
  ib(B, 0x222, x, z, a, 0, 1.25, -0.3, 0.5, 0.15, 0.5);
  f.col(...P(x, z, a, 0, 0.1), 0.6, 1.3, a, 2.5);
}

export function djBooth(f: Fit, x: number, z: number, a: number, neon: number) {
  const { B, G } = f;
  ib(B, 0x121318, x, z, a, 0, 0.2, 0, 4.4, 0.4, 2.4);
  ib(B, 0x17181e, x, z, a, 0, 0.95, 0.8, 2.4, 1.1, 0.6);
  G.setColor(neon, 1.6);
  const [gx, gz] = P(x, z, a, 0, 1.105);
  G.box(gx, 0.95, gz, 2.3, 0.9, 0.01, a, [0, 0, 1, 0, 0, 0]);
  for (const s of [-0.55, 0.55]) { ib(B, 0x2c2d33, x, z, a, s, 1.52, 0.8, 0.5, 0.04, 0.42); B.setColor(0x0b0b0c); const [px, pz] = P(x, z, a, s, 0.8); B.cylinder(px, 1.54, pz, 0.15, 0.02, 16); }
  for (const s of [-1, 1]) {
    ib(B, 0x0d0d10, x, z, a, s * 1.9, 1.3, 0.2, 0.75, 2.2, 0.7);
    for (const y of [0.7, 1.4, 2.0]) {
      B.setColor(0x222327);
      const [px, pz] = P(x, z, a, s * 1.9, 0.56);
      B.box(px, y + 0.2, pz, 0.4, 0.4, 0.02, a);
    }
  }
  f.col(...P(x, z, a, 0, 0.3), 2.3, 1.0, a, 1.6);
  const [sx, sz] = P(x, z, a, 0, 0.1);
  f.staff.push({ x: sx, z: sz, a, role: 'dj' });
}

export function elevator(f: Fit, x: number, z: number, a: number) {
  ib(f.B, 0xc8a96a, x, z, a, 0, 1.25, 0, 1.6, 2.5, 0.1);
  for (const s of [-1, 1]) ib(f.B, 0xb9bec6, x, z, a, s * 0.31, 1.08, 0.06, 0.6, 2.1, 0.03);
  ib(f.B, 0x2a2c31, x, z, a, 0, 1.08, 0.075, 0.015, 2.1, 0.01);
  f.G.setColor(0xffcf7a, 1.4);
  const [gx, gz] = P(x, z, a, 0, 0.07);
  f.G.box(gx, 2.35, gz, 0.4, 0.08, 0.01, a, [0, 0, 1, 0, 0, 0]);
}

export function pump(f: Fit, x: number, z: number, a: number, c: number) {
  ib(f.B, 0xe9e9ea, x, z, a, 0, 0.12, 0, 1.3, 0.24, 4.4);
  for (const w of [-1, 1]) {
    ib(f.B, 0xf6f6f6, x, z, a, 0, 1.0, w * 1.1, 0.7, 1.6, 0.45);
    ib(f.B, c, x, z, a, 0, 1.6, w * 1.1, 0.72, 0.3, 0.47);
    ib(f.B, 0x2b2d33, x, z, a, 0, 0.95, w * 1.1, 0.74, 0.5, 0.2);
    for (const s of [-1, 1]) {
      f.G.setColor(0x9fe6ff, 1.1);
      const [gx, gz] = P(x, z, a, s * 0.37, w * 1.1);
      f.G.box(gx, 1.25, gz, 0.01, 0.22, 0.3, a);
    }
  }
  f.col(...P(x, z, a, 0, 0), 0.66, 2.2, a, 1.8);
}

/** a painted parking bay with a wheel stop; maybe a car in it */
export function bay(f: Fit, x: number, z: number, a: number, car: boolean) {
  for (const s of [-1, 1]) ib(f.B, 0xf1f1ea, x, z, a, s * 1.3, 0.008, 0, 0.1, 0.012, 5.0, [0, 0, 0, 0, 1, 0]);
  ib(f.B, 0xc9c9c2, x, z, a, 0, 0.06, -2.2, 1.6, 0.12, 0.2);
  if (car) f.cars.push({ x, z, a: a + Math.PI });
}

export function menuBoard(f: Fit, x: number, y: number, z: number, a: number, w: number, accent: number) {
  ib(f.B, 0x15161a, x, z, a, 0, y, 0, w, 0.9, 0.05);
  f.G.setColor(accent, 1.4);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    const [gx, gz] = P(x, z, a, s * w * 0.25 - 0.1 * s, 0.03);
    f.G.box(gx, y + 0.3 - i * 0.18, gz, w * 0.34 * (0.7 + 0.3 * ((i * 7 + (s > 0 ? 3 : 0)) % 4) / 3), 0.04, 0.005, a);
  }
}

/** furnish a room for its kind; colours vary with the rng */
export function furnish(kind: VenueKind, r: Room, f: Fit, accent: number) {
  const { rng } = f;
  const hx = r.hx, zb = r.zb, zf = r.zf, h = r.h, zc = (zb + zf) / 2, D = zf - zb;
  const ceilRows = (xs: number[], a = 0, len = 3) => { for (const x of xs) for (let z = zb + 2; z < zf - 1; z += 3.2) tube(f, x, z, a, len, h); };
  switch (kind) {
    case 'shop':
    case 'petrol': {
      fridges(f, -0.6, zb + 0.42, 0, hx * 2 - 2.6);
      const aisles = kind === 'shop' ? [-hx + 1.6, -hx + 3.8, -hx + 6.0].filter((x) => x < r.dx - 2.4 || x < hx - 4.5) : [-hx + 1.6, -hx + 3.8];
      const len = Math.max(2, D - 5.2);
      for (const x of aisles) shelf(f, x, zb + 2 + len / 2, Math.PI / 2, len);
      // till by the door: the clerk faces the room
      const cx = hx - 1.1, cz = zf - 2.6;
      counter(f, cx, cz, -Math.PI / 2, 2.6, 0.7, 1.0, accent, 0xf3f3f0);
      register(f, cx - 0.1, cz - 0.6, -Math.PI / 2, 1.0);
      f.staff.push({ x: cx + 0.75, z: cz, a: -Math.PI / 2, role: 'clerk' });
      shelf(f, hx - 0.55, cz - 0.4, -Math.PI / 2, 1.6, false, 1.6);
      // ATM and a chest freezer
      ib(f.B, 0x30333a, -hx + 0.35, zf - 1.2, Math.PI / 2, 0, 0.8, 0, 0.7, 1.6, 0.55);
      f.G.setColor(0x6fd6ff, 1.1); f.G.box(-hx + 0.64, 1.2, zf - 1.2, 0.01, 0.3, 0.4, 0);
      f.col(-hx + 0.35, zf - 1.2, 0.3, 0.38, 0, 1.6);
      cabinet(f, -hx + 2.4, zf - 1.0, 0, 1.8, 0.85, 0.8, 0xe8eef2, 1);
      f.G.setColor(0xdff2ff, 1.0); f.G.box(-hx + 2.4, 0.86, zf - 1.0, 1.6, 0.01, 0.6);
      ceilRows([-hx + 2.7, -hx + 4.9, hx - 3]);
      break;
    }
    case 'cafe': {
      counter(f, -hx + 3.4, zb + 2.0, 0, 5.4, 0.75, 1.05, accent, 0x2d2a27);
      ib(f.B, 0x9ea3a8, -hx + 2.2, zb + 2.0, 0, 0, 1.25, -0.1, 0.7, 0.42, 0.45);
      ib(f.B, 0x222, -hx + 2.2, zb + 2.0, 0, 0, 1.47, -0.1, 0.72, 0.04, 0.47);
      f.G.setColor(0xfff0d8, 1.4); f.G.box(-hx + 4.6, 1.3, zb + 2.0, 1.6, 0.42, 0.55);
      ib(f.B, 0xd8c7a8, -hx + 4.6, zb + 2.0, 0, 0, 1.3, 0, 1.5, 0.06, 0.45);
      f.staff.push({ x: -hx + 3.4, z: zb + 1.05, a: 0, role: 'barista' });
      cabinet(f, -hx + 3.4, zb + 0.35, 0, 5.4, 0.9, 0.5, 0x3a2f27, 6);
      for (let i = 0; i < 3; i++) ib(f.B, 0x7a5a3e, -hx + 3.4, zb + 0.25, 0, 0, 1.5 + i * 0.4, 0, 5.2, 0.03, 0.3);
      menuBoard(f, -hx + 3.4, 2.4, zb + 0.08, 0, 3.6, accent);
      const top = rng.pick([0xf2ede4, 0x2b2b2b, 0xc9a77c]), seat = rng.pick([0x2a9d8f, 0xe76f51, 0x1d3557, 0x8d5b4c]);
      for (const x of [-hx + 2.0, -hx + 4.6, hx - 2.0]) for (const z of [zc + 0.2, zf - 1.7]) {
        if (Math.abs(x - r.dx) < 1.6 && z > zf - 2.5) continue;
        roundTable(f, x, z, 0.38, top, 3, seat);
        pendant(f, x, z, h, 0.9, accent);
      }
      plant(f, hx - 0.6, zb + 0.7, 1.2);
      plant(f, -hx + 0.6, zf - 0.7, 0.9);
      sofa(f, hx - 0.55, zc - 1.3, -Math.PI / 2, 2.6, seat);
      ceilRows([0], 0, 2);
      break;
    }
    case 'hotel': {
      const desk = zb + 3.2;
      counter(f, 0, desk, 0, 6.0, 0.9, 1.1, 0xf2ead8, 0xe8dcc0);
      ib(f.B, accent, 0, desk, 0, 0, 0.55, 0.47, 6.0, 0.06, 0.02, [0, 0, 1, 0, 0, 0]);
      f.staff.push({ x: -1.4, z: desk - 1.0, a: 0, role: 'reception' }, { x: 1.4, z: desk - 1.0, a: 0, role: 'reception' });
      register(f, -1.4, desk - 0.2, 0, 1.1); register(f, 1.4, desk - 0.2, 0, 1.1);
      // the back wall: a gold-trimmed panel and the hotel's crest in light
      ib(f.B, 0x2c2a33, 0, zb + 0.06, 0, 0, 2.6, 0, 7.0, 3.4, 0.06);
      f.G.setColor(0xffd48a, 1.5);
      f.G.box(0, 4.35, zb + 0.1, 7.0, 0.05, 0.02); f.G.box(0, 0.88, zb + 0.1, 7.0, 0.05, 0.02);
      f.G.box(0, 2.7, zb + 0.1, 0.06, 1.4, 0.02); f.G.box(0, 2.7, zb + 0.1, 1.4, 0.06, 0.02);
      for (const z of [zb + 2.0, zb + 4.2]) elevator(f, -hx + 0.06, z, Math.PI / 2);
      for (const x of [-4.5, 4.5]) for (const z of [zc - 1.2, zf - 2.6]) column(f, x, z, 0.6, h, 0xf3ece0, 0xd4af37);
      for (const sx of [-1, 1]) {
        const gx = sx * (hx - 3.0), gz = zf - 3.4;
        rug(f, gx, gz, 0, 3.6, 3.0, 0x7a2e3b, 0xd4af37);
        sofa(f, gx, gz - 1.2, 0, 2.4, 0x1f4e5f, 0x2a6478);
        sofa(f, gx, gz + 1.2, Math.PI, 2.4, 0x1f4e5f, 0x2a6478);
        lowTable(f, gx, gz, 0, 1.2, 0.6, 0x2c2a33);
        plant(f, sx * (hx - 0.6), zb + 0.7, 1.5);
      }
      // chandelier
      f.B.setColor(0xd4af37); f.B.cylinder(0, h - 0.6, zc, 0.03, 0.6, 6, false);
      for (let i = 0; i < 3; i++) { f.G.setColor(0xfff1d0, 1.8); f.G.cylinder(0, h - 1.5 + i * 0.3, zc, 0.9 - i * 0.25, 0.08, 20, false); }
      f.G.setColor(0xfff6e0, 2.0); f.G.cylinder(0, h - 1.55, zc, 0.3, 0.9, 12, true, 0.1);
      for (const x of [-hx + 3, hx - 3]) tube(f, x, zc, Math.PI / 2, D - 3, h);
      break;
    }
    case 'house': {
      // a partition with a doorway splits the living room from the bedroom
      const px = 1.6, gap = zb + 2.2;
      ib(f.B, 0xf0ebe2, px, zb + (gap - 0.5 - zb) / 2, 0, 0, h / 2, 0, 0.12, h, gap - 0.5 - zb);
      ib(f.B, 0xf0ebe2, px, (gap + 0.5 + zf) / 2, 0, 0, h / 2, 0, 0.12, h, zf - gap - 0.5);
      ib(f.B, 0xf0ebe2, px, gap, 0, 0, h - 0.3, 0, 0.12, 0.6, 1.0);
      f.col(px, zb + (gap - 0.5 - zb) / 2, 0.06, (gap - 0.5 - zb) / 2, 0, h);
      f.col(px, (gap + 0.5 + zf) / 2, 0.06, (zf - gap - 0.5) / 2, 0, h);
      kitchen(f, -hx + 2.4, zb + 0.32, 0, 3.0);
      roundTable(f, -hx + 1.6, zb + 2.8, 0.5, 0xc9a77c, 4, 0x6b4a33);
      pendant(f, -hx + 1.6, zb + 2.8, h, 0.7, 0x2b2b2b);
      const sofaC = rng.pick([0x5c7a8a, 0x8c6d5a, 0x3f5e4a, 0xb7a58a]);
      rug(f, -hx + 2.8, zf - 2.6, 0, 3.2, 2.4, rng.pick([0xc2b49a, 0x8f5e4b, 0x4f6d7a]), 0xe9dfcc);
      sofa(f, -hx + 2.8, zf - 1.45, Math.PI, 2.4, sofaC);
      lowTable(f, -hx + 2.8, zf - 2.7, 0, 1.1, 0.55, 0x6b4a33);
      tv(f, -hx + 2.8, zf - 4.1 > gap + 0.8 ? zf - 4.3 : gap + 0.9, 0);
      bookshelf(f, -hx + 0.2, zf - 3.2, Math.PI / 2, 1.2);
      plant(f, px - 0.5, zf - 0.6, 0.9);
      bed(f, hx - 1.6, zb + 1.2, 0, 1.6, rng.pick([0xdfe7ef, 0x9bb7d4, 0xe8c9c1, 0x8fb39a]));
      for (const s of [-1, 1]) cabinet(f, hx - 1.6 + s * 1.15, zb + 0.3, 0, 0.45, 0.5, 0.4, 0x8a6a4a, 1);
      for (const s of [-1, 1]) { f.G.setColor(0xffd9a0, 1.2); f.G.cylinder(hx - 1.6 + s * 1.15, 0.5, zb + 0.3, 0.1, 0.25, 10, true, 0.06); }
      cabinet(f, hx - 0.35, zf - 2.0, -Math.PI / 2, 1.8, 2.0, 0.6, 0x8a6a4a, 2);
      rug(f, hx - 1.6, zb + 2.9, 0, 2.0, 1.2, 0xd8cfc0, 0xb8ae9c);
      tube(f, -hx + 2.8, zc, 0, 1.2, h, 0xffe4bf); tube(f, hx - 1.6, zc, 0, 1.0, h, 0xffe4bf);
      break;
    }
    case 'apartment': {
      kitchen(f, -hx + 2.0, zb + 0.32, 0, 2.4);
      lowTable(f, -hx + 1.8, zb + 2.4, 0, 1.2, 0.8, 0xe8e2d6, 0.75);
      for (const s of [-1, 1]) chair(f, -hx + 1.8 + s * 0.4, zb + 2.4 + 0.65, Math.PI, 0x2b2b2b);
      for (const s of [-1, 1]) chair(f, -hx + 1.8 + s * 0.4, zb + 2.4 - 0.65, 0, 0x2b2b2b);
      pendant(f, -hx + 1.8, zb + 2.4, h, 0.7, accent);
      bed(f, hx - 1.3, zb + 1.2, 0, 1.4, rng.pick([0xf0d8d0, 0xd0e0f0, 0xe8e0b0]));
      bookshelf(f, hx - 0.2, zc + 0.8, -Math.PI / 2, 1.4);
      const sofaC = rng.pick([0xd17a4a, 0x2f4858, 0x6d597a]);
      rug(f, -0.6, zf - 2.2, 0, 2.8, 2.0, 0xe7dcc7, accent);
      sofa(f, -0.6, zf - 1.3, Math.PI, 2.2, sofaC);
      lowTable(f, -0.6, zf - 2.3, 0, 0.9, 0.5, 0x2b2b2b);
      tv(f, -0.6, zf - 3.6, 0);
      plant(f, hx - 0.6, zf - 0.6, 1.0);
      f.staff.push({ x: -hx + 2.6, z: zb + 1.2, a: 0, role: 'resident' });
      tube(f, 0, zc, 0, 1.4, h, 0xffe4bf);
      break;
    }
    case 'club': {
      const dw = Math.min(8, hx * 2 - 7), dd = Math.min(7, D - 6);
      f.dance = { x: -0.5, z: zc - 0.2, w: dw, d: dd };
      bar(f, hx - 1.75, zc, -Math.PI / 2, D - 5, accent);
      djBooth(f, -0.5, zb + 1.3, 0, accent);
      for (let z = zb + 2.2; z < zf - 2; z += 2.6) {
        sofa(f, -hx + 0.5, z, Math.PI / 2, 2.0, 0x5a1f3a, 0x7a2a4e);
        lowTable(f, -hx + 1.4, z, Math.PI / 2, 0.8, 0.6, 0x111111, 0.5);
      }
      // neon strips along the walls and lights over the dance floor
      for (const y of [0.9, h - 0.4]) {
        f.G.setColor(accent, 2.4);
        f.G.box(-hx + 0.04, y, zc, 0.02, 0.05, D - 0.4);
        f.G.setColor(0x2ee6d6, 2.4);
        f.G.box(0, y, zb + 0.04, hx * 2 - 0.4, 0.05, 0.02);
      }
      for (let i = 0; i < 6; i++) {
        const x = -0.5 + ((i % 3) - 1) * dw * 0.32, z = zc - 0.2 + (i < 3 ? -1 : 1) * dd * 0.25;
        f.B.setColor(0x18181c); f.B.box(x, h - 0.15, z, 0.3, 0.3, 0.3);
        f.G.setColor([0xff2d95, 0x2ee6d6, 0xffd36e, 0x8a5cff][i % 4], 2.2); f.G.cylinder(x, h - 0.42, z, 0.1, 0.12, 10, true);
      }
      f.B.setColor(0x9aa0a6); f.B.cylinder(-0.5, h - 0.5, zc - 0.2, 0.02, 0.5, 6, false);
      f.G.setColor(0xe8eef8, 1.4); f.G.cylinder(-0.5, h - 1.0, zc - 0.2, 0.3, 0.5, 14, true, 0.3);
      break;
    }
    case 'stripclub': {
      const r0 = 2.3, run = 3.2, sz = zb + 3.6;
      const top = stage(f, 0, sz, r0, run, h, h, 0xff3fa4);
      f.dancers = [
        { x: 0, y: top, z: sz + 0.4, a: 0, pole: { x: 0, z: sz } },
        { x: 0, y: top, z: sz + r0 + run + 0.4, a: 0, pole: { x: 0, z: sz + r0 + run } },
        { x: -1.3, y: top, z: sz - 0.5, a: 0.45, pole: null },
      ];
      // chairs and little tables round the stage rail
      for (const s of [-1, 1]) {
        for (let k = 0; k < 3; k++) chair(f, s * 1.45, sz + r0 + 0.7 + k * 1.0, -s * Math.PI / 2, 0x6a1438, DARK);
        for (let k = 0; k < 4; k++) {
          const ang = -s * (0.5 + k * 0.42);
          chair(f, Math.sin(ang) * (r0 + 0.75), sz + Math.cos(ang) * (r0 + 0.75) * 0.95, ang + Math.PI, 0x6a1438, DARK);
        }
        roundTable(f, s * (hx - 4.0), zf - 3.0, 0.42, 0x111114, 3, 0x6a1438);
      }
      bar(f, hx - 1.75, zc + 1.2, -Math.PI / 2, D - 7.5, accent);
      // the private booth in the back corner: a velvet sofa behind a curtain
      const bx = -hx + 0.5, bz = zb + 2.4;
      sofa(f, bx, bz, Math.PI / 2, 2.2, 0x4a0f2a, 0x6e1a3e);
      rug(f, bx + 1.6, bz, Math.PI / 2, 2.4, 3.0, 0x3a0a20, 0xb8860b);
      // the curtain hangs from a brass rail, drawn back to leave the way in on the room side
      for (let w = -2.3; w <= -0.2; w += 0.14) ib(f.B, (Math.round(w / 0.14) & 1) ? 0x5a0f30 : 0x4a0a26, bx + 2.9 + (Math.round(w / 0.14) & 1) * 0.05, bz, 0, 0, h / 2 - 0.25, w, 0.06, h - 0.6, 0.15);
      ib(f.B, 0x4a0a26, bx + 2.9, bz, 0, 0, h / 2 - 0.25, 1.45, 0.22, h - 0.6, 0.3);
      ib(f.B, 0xb8860b, bx + 2.9, bz, 0, 0, h - 0.52, -0.4, 0.05, 0.05, 4.0);
      f.col(bx + 2.9, bz - 1.25, 0.06, 1.1, 0, h);
      f.col(bx + 2.9, bz + 1.45, 0.12, 0.16, 0, h);
      f.G.setColor(0xff3fa4, 2.2); f.G.box(-hx + 0.04, 2.2, bz, 0.02, 0.05, 3.0);
      f.booth = { x: bx + 0.12, z: bz, a: Math.PI / 2 };
      // a second sofa row along the left wall
      for (let z = bz + 4.0; z < zf - 2.5; z += 2.7) {
        sofa(f, -hx + 0.5, z, Math.PI / 2, 2.0, 0x4a0f2a, 0x6e1a3e);
        lowTable(f, -hx + 1.4, z, Math.PI / 2, 0.8, 0.6, 0x111111, 0.5);
      }
      // pink and violet neon round the walls, and a glitter ball over the runway
      for (const y of [0.9, h - 0.4]) {
        f.G.setColor(0xff3fa4, 2.4); f.G.box(-hx + 0.04, y, zc + 1.5, 0.02, 0.05, D - 3.4);
        f.G.setColor(0xa64dff, 2.4); f.G.box(0, y, zb + 0.04, hx * 2 - 0.4, 0.05, 0.02);
      }
      f.B.setColor(0x9aa0a6); f.B.cylinder(0, h - 0.5, sz + r0 + run * 0.5, 0.02, 0.5, 6, false);
      f.G.setColor(0xf2e8ff, 1.4); f.G.cylinder(0, h - 1.0, sz + r0 + run * 0.5, 0.26, 0.5, 14, true, 0.26);
      break;
    }
    case 'warehouse': {
      for (let i = 0; i < 3; i++) rack(f, -hx + 7.2, zb + 1.2 + i * 3.4, 0, 12, 3);
      for (let i = 0; i < 5; i++) crates(f, hx - 1.4 - (i % 2) * 1.5, zb + 1.2 + Math.floor(i / 2) * 1.4, 0, 2 + (i % 3));
      forklift(f, 2.5, zc + 1.2, 2.4);
      // site office: a block with a lit window
      const ox = hx - 2.2, oz = zf - 2.6;
      ib(f.B, 0xe6e2d8, ox, oz, 0, 0, 1.4, 0, 3.6, 2.8, 3.0);
      f.G.setColor(0xfff1d6, 1.2); f.G.box(ox - 1.81, 1.6, oz, 0.01, 0.9, 1.8);
      ib(f.B, 0x7c5a3c, ox, oz, 0, 0, 1.0, -1.51, 0.9, 2.0, 0.02, [0, 0, 0, 1, 0, 0]);
      f.col(ox, oz, 1.8, 1.5, 0, 2.8);
      f.staff.push({ x: ox - 2.3, z: oz - 0.4, a: -Math.PI / 2, role: 'worker' });
      // painted walkways
      for (const x of [-hx + 0.8, hx - 4.4]) { f.B.setColor(0xf2c230); f.B.box(x, 0.008, zc, 0.12, 0.012, D - 1.2, 0, [0, 0, 0, 0, 1, 0]); }
      for (let x = -hx + 3; x < hx - 2; x += 5) for (let z = zb + 2.5; z < zf - 1; z += 4.5) tube(f, x, z, 0, 2.4, h, 0xf4f8ff);
      break;
    }
    case 'parking': {
      for (let x = -hx + 1.6; x < hx - 1.4; x += 2.8) bay(f, x, zb + 2.6, 0, rng.chance(0.65));
      for (const x of [-hx + 8.0, hx - 6.0]) for (let z = zb + 6.5; z < zf - 2; z += 7) column(f, x, z, 0.5, h, 0xb8b8b2, 0xb8b8b2);
      // driving aisle arrows and a pay machine by the people's door
      for (let x = -hx + 3; x < hx - 3; x += 6) { f.B.setColor(0xf1f1ea); f.B.box(x, 0.01, zc + 1, 2.0, 0.01, 0.18, 0, [0, 0, 0, 0, 1, 0]); f.B.box(x + 0.9, 0.01, zc + 1, 0.5, 0.01, 0.5, Math.PI / 4, [0, 0, 0, 0, 1, 0]); }
      ib(f.B, 0x2d6cdf, r.dx - 1.6, zf - 0.7, Math.PI, 0, 0.8, 0, 0.6, 1.6, 0.4);
      f.G.setColor(0xbfe8ff, 1.2); f.G.box(r.dx - 1.6, 1.2, zf - 0.91, 0.36, 0.3, 0.01);
      f.col(r.dx - 1.6, zf - 0.7, 0.3, 0.2, 0, 1.6);
      // exit sign over the stair door in the back corner
      ib(f.B, 0x6a6e74, hx - 0.6, zb + 0.05, 0, 0, 1.05, 0, 1.0, 2.1, 0.04);
      f.G.setColor(0x38ff7a, 1.8); f.G.box(hx - 0.6, 2.35, zb + 0.1, 0.5, 0.18, 0.02);
      for (let x = -hx + 3; x < hx - 2; x += 6) for (let z = zb + 2.5; z < zf - 1; z += 5) tube(f, x, z, 0, 1.4, h, 0xeef6ff);
      break;
    }
  }
}
