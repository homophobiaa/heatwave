import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import type { CarProfile, P3 } from './CarProfile';
import type { CarMods } from './CarMods';

/**
 * Exterior and interior detail for the procedural cars: panel seams, grilles, head and tail
 * light clusters, mirrors, handles, bumpers, skirts, exhausts, spoilers, wipers, and a cabin
 * (dashboard, seats, steering wheel, headliner) for cars with see-through windows.
 *
 * Light colours are a channel code read by the light shaders: white = headlight, red = tail
 * and brake, green = reverse, orange = indicator / side marker.
 */

export interface DetailBuilders {
  body: GeoBuilder; // painted
  trim: GeoBuilder; // vertex-coloured plastics, rubber, seams
  chrome: GeoBuilder; // bright metal
  lights: GeoBuilder; // emissive code colours
}

const C = {
  seam: 0x040405, black: 0x0b0c0e, gloss: 0x060708, rubber: 0x0a0a0b, mesh: 0x16171a, carbon: 0x141518,
  plate: 0xf2f2f2, plateText: 0x1d3b8a, mirror: 0x7a8794,
  head: 0xffffff, tail: 0xff0000, rev: 0x00ff00, amber: 0xff8000,
};

// ---------- small helpers ----------
const unitBox: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2); // axis +Z
const unitCylLo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateX(Math.PI / 2);
const unitSphere = new THREE.SphereGeometry(0.5, 14, 10);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/** box at a centre with Euler rotation (YXZ) and size */
function bx(B: GeoBuilder, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, rx = 0, rz = 0, g: THREE.BufferGeometry = unitBox) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
  B.geometry(g, _m);
}
/** cylinder along local Z (diameter d, length l) */
const cyl = (B: GeoBuilder, x: number, y: number, z: number, d: number, l: number, ry = 0, rx = 0, lo = false) => bx(B, x, y, z, d, d, l, ry, rx, 0, lo ? unitCylLo : unitCyl);

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: P3): P3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** a thin strip lying on a surface along a polyline (points with outward normals) */
function ribbon(B: GeoBuilder, pts: P3[], ns: P3[], w: number, off = 0.004) {
  let prev = -1;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], n = ns[i];
    const t = norm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]));
    const s = norm(cross(n, t));
    const cx = p[0] + n[0] * off, cy = p[1] + n[1] * off, cz = p[2] + n[2] * off;
    const a = B.vert(cx + s[0] * w / 2, cy + s[1] * w / 2, cz + s[2] * w / 2, n[0], n[1], n[2], 0, 0);
    const b = B.vert(cx - s[0] * w / 2, cy - s[1] * w / 2, cz - s[2] * w / 2, n[0], n[1], n[2], 0, 0);
    if (prev >= 0) B.quadIdx(prev, prev + 1, b, a);
    prev = a;
  }
}

/** a line on the lower body between two (z, a) parameter points, on the right (+1) or left (-1) side */
function bodyLine(B: GeoBuilder, P: CarProfile, z0: number, a0: number, z1: number, a1: number, side: number, w: number, n = 10) {
  const pts: P3[] = [], ns: P3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, z = z0 + (z1 - z0) * t, a = a0 + (a1 - a0) * t;
    const aa = side > 0 ? a : Math.PI - a;
    pts.push(P.surf(z, aa)); ns.push(P.normal(z, aa));
  }
  ribbon(B, pts, ns, w);
}

/** box sitting on the lower body at (z, a), aligned with the surface: across, out (thickness), along Z */
function onBody(B: GeoBuilder, P: CarProfile, z: number, a: number, across: number, thick: number, along: number, lift = 0, g = unitBox) {
  const p = P.surf(z, a), n = new THREE.Vector3(...P.normal(z, a));
  const q = P.surf(z + 0.02, a);
  const t = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
  t.addScaledVector(n, -t.dot(n)).normalize();
  const s = new THREE.Vector3().crossVectors(n, t);
  _m.makeBasis(s, n, t).scale(_s.set(across, thick, along));
  _m.setPosition(p[0] + n.x * (thick / 2 + lift), p[1] + n.y * (thick / 2 + lift), p[2] + n.z * (thick / 2 + lift));
  B.geometry(g, _m);
}

// ---------- style ----------
/** grille: supercar intakes, chrome slats, black mesh, twin kidneys, one big frame, blanked (electric), truck bars */
type FrontStyle = 'intake' | 'chrome' | 'mesh' | 'kidney' | 'single' | 'blank' | 'bar';
/** tail lights: full-width bar, split clusters, tall vertical (SUVs), twin round lamps */
type RearStyle = 'bar' | 'split' | 'vertical' | 'round';
/** headlights: slim projector cluster, one round lamp, twin round lamps, thin LED strip */
type HeadStyle = 'slim' | 'round' | 'quad' | 'strip';
export interface CarStyle {
  doors: 2 | 4; front: FrontStyle; rear: RearStyle; head: HeadStyle; brightTrim: boolean;
  spoiler: number; exhaust: number; skirts: boolean; diffuser: boolean; splitter: boolean; rails: boolean;
  /** slatted engine cover behind the cabin (mid-engine cars) */
  louvres: boolean;
  /** kidney grille height multiplier (1 classic, ~2 the tall modern kind) */
  kidney: number;
}
type Style = CarStyle;

export function styleOf(P: CarProfile): Style {
  const S = P.S;
  const sporty = S.fastback > 0.8;
  const base = { head: 'slim' as HeadStyle, louvres: false, kidney: 1 };
  let st: Style;
  if (S.fastback > 1.0) st = { ...base, doors: 2, front: 'intake', rear: 'bar', brightTrim: false, spoiler: 4, exhaust: 2, skirts: true, diffuser: true, splitter: true, rails: false, louvres: true };
  else if (sporty) st = { ...base, doors: 2, front: 'mesh', rear: 'bar', brightTrim: false, spoiler: 2, exhaust: 1, skirts: false, diffuser: false, splitter: true, rails: false };
  else if (S.sill > 0.35) st = { ...base, doors: 4, front: 'chrome', rear: 'vertical', brightTrim: true, spoiler: 1, exhaust: 1, skirts: false, diffuser: false, splitter: false, rails: true };
  else if (S.length < 4.3) st = { ...base, doors: 4, front: 'mesh', rear: 'split', brightTrim: false, spoiler: 2, exhaust: 3, skirts: false, diffuser: false, splitter: false, rails: false };
  else st = { ...base, doors: 4, front: 'chrome', rear: 'split', brightTrim: true, spoiler: 1, exhaust: 1, skirts: false, diffuser: false, splitter: false, rails: false };
  return S.style ? { ...st, ...S.style } : st;
}

/** where the doors are cut: [front cut z, (middle cut z,) rear cut z] */
export function doorCuts(P: CarProfile) {
  const S = P.S, st = styleOf(P);
  const zf = Math.min(S.cabinFront - 0.04, S.frontAxle - S.wheelR - 0.2);
  const zr = Math.max(S.rearAxle + S.wheelR + 0.18, zf - (st.doors === 2 ? 1.2 : 2.05));
  return st.doors === 2 ? [zf, zr] : [zf, zf - (zf - zr) * 0.52, zr];
}

// ---------- exterior ----------
export function addExterior(P: CarProfile, B: DetailBuilders, mods: CarMods, full: boolean) {
  const S = P.S, hl = P.hl, W = S.width, st = styleOf(P);
  const { body, trim, chrome, lights } = B;
  const bright = st.brightTrim ? chrome : trim;

  // front fascia: a flat face at z = hl between yF0 and yF1
  const wF = P.halfW(hl), yF0 = P.yBot(hl), yF1 = P.yTop(hl);
  const zF = hl;
  // rear face
  const wR = P.halfW(-hl), yR0 = P.yBot(-hl), yR1 = P.yTop(-hl);
  const zR = -hl;

  // ---- panel seams, handles, fuel flap ----
  if (full) {
    trim.setColor(C.seam);
    const cuts = doorCuts(P);
    const aLow = -0.5, aTop = 1.02, sw = 0.007;
    for (const side of [1, -1]) {
      for (const zc of cuts) bodyLine(trim, P, zc, aLow, zc + 0.02, aTop, side, sw, 8);
      bodyLine(trim, P, cuts[0], aLow, cuts[cuts.length - 1], aLow, side, sw, 12);
      // hood edges and boot lid edges
      bodyLine(trim, P, S.cabinFront + 0.12, 1.1, hl - 0.22, 1.02, side, sw, 12);
      bodyLine(trim, P, S.cabinRear + 0.24, 1.1, -hl + 0.2, 1.0, side, sw, 10);
    }
    // cowl and front of the hood, boot lid ends (across the top)
    for (const z of [S.cabinFront + 0.12, hl - 0.22, S.cabinRear + 0.24]) bodyLine(trim, P, z, 1.1, z, Math.PI - 1.1, 1, sw, 12);
    // front bumper shut line low on the corners
    for (const side of [1, -1]) bodyLine(trim, P, hl - 0.5, -0.3, hl - 0.42, 0.8, side, sw, 6);
    // door handles: just below the shoulder at the rear of each door
    for (const side of [1, -1]) for (let i = 0; i < cuts.length - 1; i++) {
      const z = cuts[i] - 0.17, a = side > 0 ? 0.62 : Math.PI - 0.62;
      trim.setColor(C.seam);
      onBody(trim, P, z, a, 0.035, 0.004, 0.2);
      if (st.brightTrim) onBody(chrome, P, z, a, 0.026, 0.014, 0.17, 0.002);
      else { trim.setColor(C.gloss); onBody(trim, P, z, a, 0.022, 0.01, 0.16, 0.002); }
    }
    // fuel flap on the right rear quarter
    trim.setColor(C.seam);
    const fz = S.rearAxle + S.wheelR + 0.33;
    if (fz < cuts[cuts.length - 1] - 0.05) {
      bodyLine(trim, P, fz - 0.08, 0.35, fz + 0.08, 0.35, -1, 0.006, 3);
      bodyLine(trim, P, fz - 0.08, 0.6, fz + 0.08, 0.6, -1, 0.006, 3);
      bodyLine(trim, P, fz - 0.08, 0.35, fz - 0.08, 0.6, -1, 0.006, 3);
      bodyLine(trim, P, fz + 0.08, 0.35, fz + 0.08, 0.6, -1, 0.006, 3);
    }
    // supercar: hood vents and side intakes ahead of the rear wheels
    if (st.front === 'intake') {
      trim.setColor(C.mesh);
      for (const side of [1, -1]) {
        onBody(trim, P, hl - 0.75, Math.PI / 2 - side * 0.38, 0.16, 0.008, 0.36);
        const zi = S.rearAxle + S.wheelR + 0.45;
        onBody(trim, P, zi, side > 0 ? 0.1 : Math.PI - 0.1, 0.17, 0.01, 0.5);
      }
    }
  }

  // ---- front: grille, headlights, intakes, splitter ----
  const faceH = yF1 - yF0;
  const hlW = Math.min(0.42, wF * 0.5), hlH = st.front === 'intake' ? 0.075 : Math.min(0.15, faceH * 0.3);
  const hy = yF1 - hlH / 2 - 0.035;
  const hx = wF - hlW / 2 - 0.05;
  for (const sx of [1, -1]) {
    const ry = -sx * 0.18;
    if (st.head === 'round' || st.head === 'quad') {
      // round lamps in chrome bezels (classic sports cars and older saloons)
      const n = st.head === 'quad' ? 2 : 1;
      const d = st.head === 'quad' ? Math.min(0.15, hlW * 0.42) : Math.min(0.2, faceH * 0.5);
      const ly = yF1 - d / 2 - 0.04;
      trim.setColor(C.gloss);
      bx(trim, sx * hx, ly, zF - 0.02, n === 2 ? hlW + 0.02 : d + 0.05, d + 0.04, 0.08, ry);
      for (let i = 0; i < n; i++) {
        const px = sx * (n === 2 ? hx + (i === 0 ? 0.25 : -0.25) * hlW : hx);
        cyl(chrome, px, ly, zF + 0.01, d, 0.03, ry, 0, !full);
        lights.setColor(C.head);
        cyl(lights, px, ly, zF + 0.022, d * 0.78, 0.02, ry, 0, !full);
        if (full) { trim.setColor(0xd8dade); cyl(trim, px, ly, zF + 0.034, d * 0.3, 0.012, ry); }
      }
      if (full) { lights.setColor(C.amber); bx(lights, sx * (wF - 0.06), ly - d / 2 - 0.035, zF - 0.01, 0.1, 0.03, 0.02, ry); }
    } else if (st.head === 'strip') {
      // thin LED light line across the nose
      trim.setColor(C.gloss);
      bx(trim, sx * (wF * 0.5), yF1 - 0.05, zF - 0.015, wF * 0.98, 0.05, 0.06, ry * 0.4);
      lights.setColor(C.head);
      if (full) for (let i = 0; i < 6; i++) bx(lights, sx * (wF * (0.12 + i * 0.15)), yF1 - 0.05, zF + 0.016, wF * 0.11, 0.022, 0.012, ry * 0.4);
      else bx(lights, sx * (wF * 0.5), yF1 - 0.05, zF + 0.012, wF * 0.9, 0.025, 0.02, ry * 0.4);
    } else {
      // dark housing, then a chrome reflector, two projectors and a daytime-running strip
      trim.setColor(C.gloss);
      bx(trim, sx * hx, hy, zF - 0.02, hlW + 0.03, hlH + 0.025, 0.08, ry);
      if (full) {
        bx(chrome, sx * hx, hy, zF + 0.013, hlW - 0.02, hlH - 0.012, 0.02, ry);
        lights.setColor(C.head);
        for (const k of [0.22, -0.12]) {
          const px = sx * (hx + k * hlW);
          cyl(lights, px, hy + 0.004, zF + 0.022, hlH * 0.62, 0.02, ry);
        }
        bx(lights, sx * hx, hy - hlH / 2 + 0.008, zF + 0.025, hlW * 0.92, 0.011, 0.012, ry);
        lights.setColor(C.amber);
        bx(lights, sx * (hx + hlW * 0.44), hy, zF + 0.012, 0.035, hlH * 0.6, 0.02, ry);
      } else {
        lights.setColor(C.head);
        bx(lights, sx * hx, hy, zF + 0.005, hlW - 0.02, hlH - 0.015, 0.03, ry);
      }
    }
    // side marker on the front corner
    if (full) { lights.setColor(C.amber); onBody(lights, P, hl - 0.32, sx > 0 ? 0.25 : Math.PI - 0.25, 0.03, 0.006, 0.08); }
  }
  // grille between the headlights
  const gW = Math.max(0.3, 2 * (hx - hlW / 2) - 0.08), gH = Math.min(0.2, faceH * 0.42);
  const gy = yF1 - gH / 2 - 0.04;
  if (st.front === 'chrome') {
    trim.setColor(C.mesh);
    bx(trim, 0, gy, zF, gW, gH, 0.05);
    bx(chrome, 0, gy + gH / 2, zF + 0.022, gW + 0.02, 0.022, 0.02);
    bx(chrome, 0, gy - gH / 2, zF + 0.022, gW + 0.02, 0.022, 0.02);
    for (const sx of [1, -1]) bx(chrome, sx * (gW / 2 + 0.005), gy, zF + 0.022, 0.022, gH, 0.02);
    if (full) for (let i = 1; i < 4; i++) bx(chrome, 0, gy - gH / 2 + (gH * i) / 4, zF + 0.016, gW - 0.02, 0.01, 0.014);
    if (full) cyl(chrome, 0, gy, zF + 0.035, 0.07, 0.015);
  } else if (st.front === 'mesh') {
    trim.setColor(C.gloss);
    bx(trim, 0, gy, zF + 0.005, gW, gH * 0.7, 0.05);
    if (full) { trim.setColor(C.mesh); for (let i = 0; i < 3; i++) bx(trim, 0, gy - gH * 0.25 + i * gH * 0.25, zF + 0.03, gW - 0.04, 0.012, 0.012); cyl(chrome, 0, gy + gH * 0.36 + 0.02, zF + 0.01, 0.06, 0.015); }
  } else if (st.front === 'kidney') {
    // twin kidneys: chrome surrounds with vertical slats
    const kh = Math.min(faceH * 0.75, 0.12 * st.kidney + 0.02), kw = Math.min(0.2, 0.1 + 0.03 * st.kidney);
    const ky = yF1 - kh / 2 - 0.03;
    for (const sx of [1, -1]) {
      const kx = sx * (kw / 2 + 0.025);
      bx(chrome, kx, ky, zF + 0.01, kw + 0.025, kh + 0.025, 0.03);
      trim.setColor(C.gloss);
      bx(trim, kx, ky, zF + 0.022, kw, kh, 0.02);
      if (full) { for (let i = -2; i <= 2; i++) bx(chrome, kx + (i * kw) / 6, ky, zF + 0.03, 0.008, kh - 0.02, 0.012); }
    }
    if (full) cyl(chrome, 0, yF1 + 0.01, zF - 0.05, 0.075, 0.015, 0, -1.0);
  } else if (st.front === 'single') {
    // one large frame from the headlights down to the bumper, honeycomb inside
    const fh = faceH * 0.62, fw = gW + 0.08, fy = yF1 - fh / 2 - 0.05;
    trim.setColor(C.black);
    bx(trim, 0, fy, zF + 0.005, fw + 0.04, fh + 0.03, 0.05);
    trim.setColor(C.mesh);
    bx(trim, 0, fy, zF + 0.02, fw, fh, 0.03);
    if (full) {
      trim.setColor(C.gloss);
      for (let i = 0; i < 5; i++) bx(trim, 0, fy - fh * 0.4 + (i * fh * 0.8) / 4, zF + 0.036, fw - 0.03, 0.01, 0.01);
      for (let i = -4; i <= 4; i++) bx(trim, (i * fw) / 10, fy, zF + 0.036, 0.01, fh - 0.03, 0.01);
      for (let i = 0; i < 4; i++) cyl(chrome, (i - 1.5) * 0.06, fy + fh / 2 - 0.05, zF + 0.04, 0.05, 0.008);
    }
  } else if (st.front === 'bar') {
    // big truck grille: a tall chrome frame with heavy horizontal bars
    const fh = Math.min(faceH * 0.55, 0.45), fw = gW + 0.06, fy = yF1 - fh / 2 - 0.04;
    bx(chrome, 0, fy, zF + 0.01, fw + 0.05, fh + 0.05, 0.035);
    trim.setColor(C.mesh);
    bx(trim, 0, fy, zF + 0.022, fw, fh, 0.02);
    for (let i = 0; i < 3; i++) bx(chrome, 0, fy - fh / 3 + (i * fh) / 3, zF + 0.035, fw - 0.02, fh * 0.1, 0.03);
    if (full) cyl(chrome, 0, fy, zF + 0.055, 0.14, 0.02);
  } else if (st.front === 'blank') {
    // electric: smooth painted nose, a slim badge and a sensor
    if (full) { cyl(chrome, 0, yF1 - 0.06, zF + 0.005, 0.07, 0.012, 0, -0.4); trim.setColor(C.gloss); bx(trim, 0, yF0 + faceH * 0.45, zF + 0.004, 0.09, 0.05, 0.012); }
  } else if (full) {
    cyl(chrome, 0, yF1 - 0.04, zF + 0.005, 0.06, 0.015, 0, -0.5);
  }
  // hood scoop
  if (S.scoop) {
    const zs0 = S.cabinFront + (hl - S.cabinFront) * 0.42;
    onBody(body, P, zs0, Math.PI / 2, 0.52, 0.05, 0.62);
    trim.setColor(C.mesh);
    onBody(trim, P, zs0 + 0.3, Math.PI / 2, 0.42, 0.05, 0.03, 0.005);
  }
  // lower intake, with side intakes on sporty fronts
  const lowW = W * (st.front === 'intake' ? 0.5 : 0.56), lowH = st.front === 'intake' ? Math.min(0.15, (yF1 - yF0) * 0.42) : 0.1;
  const ly = yF0 + lowH / 2 + 0.03;
  trim.setColor(C.mesh);
  bx(trim, 0, ly, zF, lowW, lowH, 0.06);
  if (full) { trim.setColor(C.gloss); for (let i = 0; i < 2; i++) bx(trim, 0, ly - lowH * 0.18 + i * lowH * 0.36, zF + 0.028, lowW - 0.03, 0.012, 0.014); }
  if (st.front !== 'chrome' && st.front !== 'bar') {
    trim.setColor(C.mesh);
    for (const sx of [1, -1]) bx(trim, sx * (lowW / 2 + 0.17), ly + 0.01, zF - 0.01, 0.22, lowH * 0.85, 0.06, -sx * 0.3);
  } else if (full) {
    // fog lamps in chrome bezels
    for (const sx of [1, -1]) { cyl(chrome, sx * (lowW / 2 + 0.13), ly, zF - 0.012, 0.09, 0.03); trim.setColor(0xd8dade); cyl(trim, sx * (lowW / 2 + 0.13), ly, zF + 0.005, 0.07, 0.012); }
  }
  // splitter / lip
  const fb = mods.frontBumper || (st.splitter ? 1 : 0);
  if (fb > 0) {
    trim.setColor(fb === 2 ? C.carbon : C.black);
    const d = fb === 2 ? 0.16 : 0.09;
    bx(trim, 0, yF0 + 0.005, zF - 0.05 + d / 2, W * (fb === 2 ? 0.86 : 0.74), 0.022, d + 0.1);
    if (fb === 2) for (const sx of [1, -1]) bx(trim, sx * W * 0.42, yF0 + 0.04, zF + 0.02, 0.015, 0.07, 0.16);
  }

  // ---- mirrors ----
  const zm = S.cabinFront - 0.2;
  for (const side of [1, -1]) {
    const base = P.surf(zm, side > 0 ? 1.0 : Math.PI - 1.0);
    const mx = base[0] + side * 0.12, my = S.belt + 0.075;
    trim.setColor(C.black);
    bx(trim, base[0] + side * 0.05, S.belt + 0.03, zm + 0.02, 0.1, 0.035, 0.07, 0, 0, side * 0.4);
    bx(body, mx, my, zm, 0.2, 0.105, 0.13, side * 0.12, 0, 0, full ? unitSphere : unitBox);
    if (full) {
      trim.setColor(C.mirror);
      bx(trim, mx - side * 0.005, my, zm - 0.06, 0.16, 0.075, 0.012, side * 0.12, 0, 0, unitCyl);
      lights.setColor(C.amber);
      bx(lights, mx + side * 0.07, my - 0.02, zm + 0.04, 0.05, 0.015, 0.04, side * 0.5);
    }
  }

  // ---- window trim, B-pillar, wipers, antenna, roof rails ----
  if (full) {
    const cz0 = S.cabinRear, cz1 = S.cabinFront;
    const zA = Math.max(cz0 + 0.3, P.fbTop - 0.1), zB = Math.min(cz1 - 0.1, P.wsTop + 0.15);
    for (const side of [1, -1]) {
      const pts: P3[] = [], ns: P3[] = [];
      for (let i = 0; i <= 10; i++) {
        const z = zA + ((zB - zA) * i) / 10, p = P.cabin(z, side > 0 ? 1 : 0);
        pts.push([p[0], p[1] + 0.012, p[2]]); ns.push(norm([side, 0.25, 0]));
      }
      trim.setColor(C.gloss);
      ribbon(bright, pts, ns, 0.024, 0.008);
      // B-pillar / quarter divider
      const cuts = doorCuts(P);
      const zp = st.doors === 4 ? cuts[1] + 0.02 : Math.max(zA + 0.05, cuts[1] + 0.12);
      if (zp > zA && zp < zB) {
        const pp: P3[] = [], pn: P3[] = [];
        for (let i = 0; i <= 6; i++) {
          const t = side > 0 ? 1 - (i / 6) * 0.3 : (i / 6) * 0.3;
          pp.push(P.cabin(zp, t)); pn.push(norm([side, 0.15, 0]));
        }
        trim.setColor(C.gloss);
        ribbon(trim, pp, pn, 0.07, 0.006);
      }
    }
    // A- and C-pillars and the roof drip rails frame the glass
    trim.setColor(C.gloss);
    const cabLine = (z0: number, t0: number, z1: number, t1: number, w: number) => {
      for (const side of [1, -1]) {
        const pts: P3[] = [], ns: P3[] = [];
        for (let i = 0; i <= 8; i++) {
          const u = i / 8, z = z0 + (z1 - z0) * u, t = t0 + (t1 - t0) * u;
          const tt = side > 0 ? 1 - t : t;
          const p = P.cabin(z, tt), q = P.cabin(z, Math.min(1, tt + 0.01)), r = P.cabin(z + 0.01, tt);
          // surface normal from the tangents, turned to face away from the cabin's centre line
          let n = norm(cross(sub(r, p), sub(q, p)));
          if (n[0] * p[0] + n[1] * (p[1] - S.belt) < 0) n = [-n[0], -n[1], -n[2]];
          pts.push(p); ns.push(n);
        }
        ribbon(trim, pts, ns, w, 0.006);
      }
    };
    cabLine(P.wsTop, 0.24, cz1 - 0.04, 0.02, 0.07);
    cabLine(P.fbTop, 0.24, cz0 + 0.3, 0.03, 0.09);
    cabLine(P.fbTop, 0.24, P.wsTop, 0.24, 0.03);
    // wipers resting at the base of the windshield
    const wz = cz1 - 0.06, wy = P.yTop(cz1) + 0.03;
    trim.setColor(C.black);
    bx(trim, -0.22 * W / 1.9, wy, wz, W * 0.32, 0.014, 0.02, 0.1);
    bx(trim, 0.26 * W / 1.9, wy, wz - 0.02, W * 0.34, 0.014, 0.02, 0.06);
    // shark-fin antenna and roof rails
    if (st.front !== 'intake') {
      trim.setColor(C.gloss);
      const az = P.fbTop + 0.12;
      bx(trim, 0, P.roofTop(az) + 0.03, az, 0.05, 0.06, 0.17, 0, -0.25);
    }
    if (st.rails) {
      const rz0 = P.fbTop + 0.05, rz1 = P.wsTop - 0.05;
      for (const sx of [1, -1]) {
        const rx = sx * P.halfW((rz0 + rz1) / 2) * S.roofWidth * 0.82;
        const ry = P.roofTop((rz0 + rz1) / 2) + 0.07;
        bx(chrome, rx, ry, (rz0 + rz1) / 2, 0.035, 0.03, rz1 - rz0);
        trim.setColor(C.black);
        for (const z of [rz0 + 0.05, rz1 - 0.05]) bx(trim, rx, ry - 0.035, z, 0.04, 0.06, 0.1);
      }
    }
  }

  // ---- side skirts ----
  if (mods.skirts === 1 || (mods.skirts === 0 && st.skirts)) {
    const z0 = S.rearAxle + S.wheelR + 0.16, z1 = S.frontAxle - S.wheelR - 0.16;
    trim.setColor(C.black);
    for (const side of [1, -1]) {
      const p = P.surf((z0 + z1) / 2, side > 0 ? -0.55 : Math.PI + 0.55);
      bx(trim, p[0] + side * 0.015, S.sill + 0.035, (z0 + z1) / 2, 0.06, 0.07, z1 - z0);
    }
  }

  // ---- rear: tail lights, plate, bumper, diffuser, exhausts ----
  const ty = yR1 - 0.085;
  trim.setColor(C.gloss);
  if (st.rear === 'bar') {
    bx(trim, 0, ty, zR + 0.01, wR * 1.9, 0.09, 0.05);
    lights.setColor(C.tail);
    bx(lights, 0, ty + 0.005, zR - 0.02, wR * 1.82, full ? 0.03 : 0.05, 0.02);
    for (const sx of [1, -1]) {
      bx(lights, sx * (wR - 0.16), ty - 0.005, zR - 0.022, 0.26, 0.07, 0.02);
      if (full) { lights.setColor(C.tail); bx(lights, sx * (wR - 0.03), ty, zR + 0.06, 0.03, 0.06, 0.14, sx * 0.5); }
      lights.setColor(C.tail);
    }
  } else if (st.rear === 'split') {
    for (const sx of [1, -1]) {
      trim.setColor(C.gloss);
      bx(trim, sx * (wR - 0.19), ty - 0.02, zR + 0.01, 0.4, 0.15, 0.05);
      lights.setColor(C.tail);
      bx(lights, sx * (wR - 0.22), ty - 0.005, zR - 0.02, 0.32, full ? 0.06 : 0.11, 0.02);
      if (full) {
        bx(lights, sx * (wR - 0.22), ty - 0.06, zR - 0.018, 0.32, 0.025, 0.02);
        lights.setColor(C.rev); bx(lights, sx * (wR - 0.33), ty - 0.035, zR - 0.016, 0.09, 0.025, 0.02);
        lights.setColor(C.amber); bx(lights, sx * (wR - 0.12), ty - 0.035, zR - 0.016, 0.1, 0.025, 0.02);
        // wrap-around piece on the corner
        lights.setColor(C.tail);
        const c = P.surf(-hl + 0.12, sx > 0 ? 0.55 : Math.PI - 0.55);
        bx(lights, c[0] + sx * 0.003, ty - 0.015, c[2], 0.025, 0.09, 0.17, sx * 0.35);
      }
    }
    if (full) bx(chrome, 0, ty - 0.03, zR - 0.01, 2 * (wR - 0.42), 0.03, 0.02);
  } else if (st.rear === 'round') {
    // twin round lamps each side
    for (const sx of [1, -1]) for (const k of [0, 1]) {
      const px = sx * (wR - 0.13 - k * 0.2);
      trim.setColor(C.gloss);
      cyl(trim, px, ty - 0.02, zR + 0.01, 0.15, 0.05, 0, 0, !full);
      lights.setColor(C.tail);
      cyl(lights, px, ty - 0.02, zR - 0.02, full ? 0.12 : 0.13, 0.02, 0, 0, !full);
      if (full) { trim.setColor(C.gloss); cyl(trim, px, ty - 0.02, zR - 0.032, 0.05, 0.006); }
    }
  } else {
    for (const sx of [1, -1]) {
      trim.setColor(C.gloss);
      bx(trim, sx * (wR - 0.09), ty - 0.16, zR + 0.01, 0.17, 0.38, 0.05);
      lights.setColor(C.tail);
      bx(lights, sx * (wR - 0.09), ty - 0.1, zR - 0.02, 0.13, full ? 0.2 : 0.3, 0.02);
      if (full) { lights.setColor(C.rev); bx(lights, sx * (wR - 0.09), ty - 0.25, zR - 0.02, 0.12, 0.06, 0.02); }
    }
    // tailgate handle bar in chrome
    if (full) bx(chrome, 0, ty - 0.12, zR - 0.01, 0.5, 0.035, 0.03);
  }
  // high brake light
  if (full && st.rear !== 'bar') { lights.setColor(C.tail); const z = P.fbTop - 0.02; bx(lights, 0, P.roofTop(z) - 0.03, z - 0.01, 0.28, 0.025, 0.02, 0, -0.6); }
  // badge
  if (full) bx(chrome, 0, ty + (st.rear === 'bar' ? -0.07 : 0.03), zR - 0.012, 0.12, 0.022, 0.012);
  // licence plate in a recess, with a small lamp above
  const py = st.rear === 'vertical' ? yR0 + (yR1 - yR0) * 0.45 : yR0 + 0.14;
  trim.setColor(C.black);
  bx(trim, 0, py, zR + 0.005, 0.56, 0.16, 0.03);
  trim.setColor(C.plate);
  bx(trim, 0, py, zR - 0.012, 0.5, 0.115, 0.012);
  if (full) { trim.setColor(C.plateText); bx(trim, 0, py, zR - 0.019, 0.36, 0.035, 0.004); }
  // reverse lights in the bumper for styles without them in the clusters
  if (st.rear === 'bar' || st.rear === 'round') { lights.setColor(C.rev); for (const sx of [1, -1]) bx(lights, sx * 0.5, yR0 + 0.1, zR - 0.01, 0.14, 0.04, 0.03); }
  // lower valance / diffuser
  const rb = mods.rearBumper || (st.diffuser ? 2 : 0);
  trim.setColor(rb === 2 ? C.carbon : C.black);
  bx(trim, 0, yR0 + 0.035, zR + 0.04, W * 0.78, 0.08, 0.18);
  if (rb === 2) for (let i = -3; i <= 3; i++) bx(trim, i * W * 0.1, yR0 - 0.01, zR + 0.06, 0.016, 0.09, 0.3);
  if (rb === 1) bx(trim, 0, yR0 - 0.005, zR + 0.03, W * 0.6, 0.02, 0.2);
  // exhausts
  const ex = mods.exhaust || st.exhaust;
  const ey = yR0 + 0.015;
  const tip = (x: number, d: number) => {
    cyl(chrome, x, ey, zR + 0.02, d, 0.18, 0, 0, !full);
    trim.setColor(0x050505);
    cyl(trim, x, ey, zR - 0.071, d * 0.78, 0.004, 0, 0, !full);
  };
  if (ex === 1) { tip(-W * 0.3, 0.085); if (st.doors === 2 || st.rails) tip(W * 0.3, 0.085); }
  else if (ex === 2) for (const x of [-0.27, -0.13, 0.13, 0.27]) tip(x * W / 1.9, 0.075);
  else if (ex === 3) tip(0, 0.13);
  // 0: no exhaust (electric)

  // ---- mid-engine cover louvres ----
  if (st.louvres && full) {
    trim.setColor(C.mesh);
    const z0 = S.cabinRear + 0.12, z1 = -hl + 0.42;
    if (z0 > z1 + 0.2) for (let i = 0; i < 6; i++) {
      const z = z0 + ((z1 - z0) * i) / 5;
      onBody(trim, P, z, Math.PI / 2, P.halfW(z) * 0.8, 0.012, 0.035, 0.003);
    }
  }
  // ---- pickup load bed: a hard tonneau cover between body-coloured bed rails ----
  if (S.bed) {
    const z0 = -hl + 0.08, z1 = S.cabinRear - 0.04, zc = (z0 + z1) / 2;
    const bw = P.halfW(zc) * 2 - 0.12, by = P.yTop(zc);
    trim.setColor(C.black);
    bx(trim, 0, by + 0.012, zc, bw, 0.02, z1 - z0);
    if (full) {
      trim.setColor(C.gloss);
      for (let i = 1; i < 4; i++) bx(trim, 0, by + 0.024, z0 + ((z1 - z0) * i) / 4, bw - 0.04, 0.006, 0.012);
      for (const sx of [1, -1]) bx(body, sx * (bw / 2 + 0.03), by + 0.03, zc, 0.07, 0.05, z1 - z0);
      // tailgate shut line and handle
      trim.setColor(C.seam);
      bx(trim, 0, by - 0.03, zR - 0.004, bw, 0.006, 0.01);
      bx(chrome, 0, by - 0.09, zR - 0.01, 0.3, 0.04, 0.02);
    }
  }

  // ---- spoiler ----
  const sp = mods.spoiler || st.spoiler;
  const zs = -hl + 0.2, ys = P.yTop(zs);
  if (sp === 2) bx(body, 0, ys + 0.015, -hl + 0.08, W * 0.72, 0.03, 0.12, 0, -0.18);
  else if (sp === 3) bx(body, 0, ys + 0.03, -hl + 0.12, W * 0.8, 0.06, 0.24, 0, -0.32);
  else if (sp === 4 || sp === 5) {
    const gt = sp === 5;
    const wy = ys + (gt ? 0.34 : 0.22), wz = -hl + (gt ? 0.18 : 0.25);
    const wing = gt ? trim : body;
    if (gt) trim.setColor(C.carbon);
    bx(wing, 0, wy, wz, W * (gt ? 0.94 : 0.86), gt ? 0.03 : 0.04, gt ? 0.36 : 0.32, 0, gt ? -0.12 : -0.06);
    trim.setColor(gt ? C.carbon : 0x111214);
    for (const sx of [-1, 1]) bx(trim, sx * W * (gt ? 0.3 : 0.29), (ys + wy) / 2, wz + 0.03, 0.04, wy - ys, 0.12, 0, gt ? 0.25 : 0);
    if (gt || full) for (const sx of [-1, 1]) bx(trim, sx * W * (gt ? 0.47 : 0.43), wy + 0.02, wz, 0.015, gt ? 0.16 : 0.08, gt ? 0.4 : 0.3);
  }
}

// ---------- interior ----------
export interface Interior { geo: THREE.BufferGeometry; wheel: THREE.BufferGeometry; wheelPos: THREE.Vector3; wheelTilt: number; seat: THREE.Vector3 }

/** dashboard, seats, console, door tops, floor and headliner seen through the windows */
/** fit = an authored body with opening doors: a floor at sill height and the dash placed from the door hinge */
export function buildInterior(P: CarProfile, fit?: { floorY: number; dashZ: number }, cols?: { seat: number; dash: number }): Interior {
  const floorY = fit?.floorY;
  const S = P.S, st = styleOf(P);
  const B = new GeoBuilder();
  const cz0 = S.cabinRear, cz1 = S.cabinFront, belt = S.belt;
  const dark = cols?.dash ?? 0x1b1c1f, seatC = cols?.seat ?? (st.brightTrim ? 0x6b5643 : 0x222226), liner = 0x8c887f, floor = 0x141416;
  const inW = (z: number) => P.halfW(z) * 0.86;
  // floor over the body top inside the cabin (hides the painted belt surface); a car whose doors
  // open gets a real floor at sill height instead, seen through the open door
  B.setColor(floor);
  const fy = floorY ?? belt + 0.004;
  const fz0 = cz0 + (floorY !== undefined ? 0.1 : 0.32), fz1 = cz1 - 0.02, steps = 8;
  const fw = (z: number) => inW(z) * (floorY !== undefined ? 1.12 : 1);
  for (let i = 0; i < steps; i++) {
    const z0 = fz0 + ((fz1 - fz0) * i) / steps, z1 = fz0 + ((fz1 - fz0) * (i + 1)) / steps;
    B.quad([[-fw(z0), fy, z0], [fw(z0), fy, z0], [fw(z1), fy, z1], [-fw(z1), fy, z1]].reverse());
  }
  // headliner: the roof panel seen from inside
  B.setColor(liner);
  {
    const nz = 10, nt = 6, za = P.fbTop - 0.05, zb = P.wsTop + 0.05;
    const idx: number[][] = [];
    for (let i = 0; i <= nz; i++) {
      const row: number[] = [];
      const z = za + ((zb - za) * i) / nz;
      for (let j = 0; j <= nt; j++) {
        const t = 0.22 + (0.56 * j) / nt, p = P.cabin(z, t);
        row.push(B.vert(p[0] * 0.98, p[1] - 0.018, z, -Math.cos(t * Math.PI) * 0.3, -1, 0, 0, 0));
      }
      idx.push(row);
    }
    for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) B.quadIdx(idx[i][j], idx[i][j + 1], idx[i + 1][j + 1], idx[i + 1][j]);
  }
  // dashboard under the windshield, instrument binnacle on the driver's side (+X)
  // pulled back until the windshield clears the dash top, so it never pokes through the glass
  let dzf = cz1 - 0.02;
  if (fit) dzf = fit.dashZ;
  else while (dzf > cz1 - 0.8 && P.roofTop(dzf) - P.yTop(dzf) < 0.16) dzf -= 0.02;
  const dz = dzf - 0.28, drvX = Math.min(0.38, inW(dz) * 0.48);
  B.setColor(dark);
  bx(B, 0, belt + 0.03, dz + 0.08, inW(dz) * 2, 0.12, 0.42);
  bx(B, drvX, belt + 0.1, dz - 0.08, 0.36, 0.06, 0.16, 0, 0.3);
  B.setColor(0x2c3a46);
  bx(B, 0, belt + 0.11, dz - 0.02, 0.2, 0.09, 0.02, 0, -0.3); // centre screen
  // door tops
  B.setColor(dark);
  for (const sx of [1, -1]) bx(B, sx * (inW((cz0 + cz1) / 2) - 0.02), belt + 0.02, (cz0 + 0.3 + cz1) / 2, 0.06, 0.05, cz1 - cz0 - 0.5);
  // seats: back, bolsters, headrest
  const room = P.roofTop(dz - 0.9) - belt;
  const seat = (x: number, z: number, w: number) => {
    B.setColor(seatC);
    const top = belt + room * 0.5;
    bx(B, x, (belt - 0.3 + top) / 2, z, w, top - belt + 0.3, 0.13, 0, -0.22);
    B.setColor(dark);
    for (const s of [1, -1]) bx(B, x + s * (w / 2 - 0.03), (belt - 0.3 + top) / 2 - 0.04, z + 0.05, 0.06, top - belt + 0.2, 0.16, 0, -0.22);
    B.setColor(seatC);
    bx(B, x, top + room * 0.14, z - 0.06, 0.24, Math.min(0.17, room * 0.24), 0.1, 0, -0.15);
  };
  const seatZ = dz - 0.9;
  seat(drvX, seatZ, 0.48);
  seat(-drvX, seatZ, 0.48);
  if (st.doors === 4 && seatZ - 0.85 > cz0 + 0.25) {
    B.setColor(seatC);
    const rz = seatZ - 0.85, top = belt + room * 0.45;
    bx(B, 0, (belt - 0.3 + top) / 2, rz, inW(rz) * 1.8, top - belt + 0.3, 0.14, 0, -0.2);
    for (const sx of [1, -1]) bx(B, sx * drvX, top + room * 0.1, rz - 0.05, 0.22, Math.min(0.14, room * 0.2), 0.09, 0, -0.15);
  }
  // centre console
  B.setColor(dark);
  bx(B, 0, belt - 0.05, (seatZ + dz) / 2, 0.2, 0.16, dz - seatZ);
  if (floorY !== undefined) {
    // the lower cabin for open doors: cushions on pedestals, console and footwell down to the floor, carpet
    const cush = belt - 0.4;
    for (const sx of [1, -1]) {
      B.setColor(seatC);
      bx(B, sx * drvX, cush, seatZ + 0.24, 0.48, 0.12, 0.46, 0, 0.08);
      for (const s of [1, -1]) { B.setColor(dark); bx(B, sx * drvX + s * 0.21, cush + 0.05, seatZ + 0.24, 0.06, 0.12, 0.46, 0, 0.08); }
      B.setColor(dark);
      bx(B, sx * drvX, (fy + cush - 0.06) / 2, seatZ + 0.22, 0.34, Math.max(0.02, cush - 0.06 - fy), 0.36);
    }
    if (st.doors === 4 && seatZ - 0.85 > cz0 + 0.25) {
      B.setColor(seatC);
      const rz = seatZ - 0.85;
      bx(B, 0, cush, rz + 0.24, inW(rz) * 1.8, 0.14, 0.46, 0, 0.06);
      B.setColor(dark);
      bx(B, 0, (fy + cush) / 2, rz + 0.24, inW(rz) * 1.7, Math.max(0.02, cush - fy), 0.4);
    }
    B.setColor(dark);
    bx(B, 0, (fy + belt - 0.13) / 2, (seatZ + dz) / 2, 0.24, Math.max(0.02, belt - 0.13 - fy), dz - seatZ + 0.3);
    // footwell: the dash's lower face and a toe board sloping to the floor
    bx(B, 0, (fy + belt - 0.03) / 2 + 0.05, dz + 0.32, inW(dz) * 2, Math.max(0.02, belt - fy - 0.1), 0.04, 0, -0.5);
    B.setColor(0x26272b);
    for (const sx of [1, -1]) bx(B, sx * drvX, fy + 0.01, seatZ + 0.7, 0.4, 0.02, 0.5);
  }
  // steering wheel: rim, hub, three spokes (built facing +Z, tilted towards the driver by the caller)
  const wb = new GeoBuilder();
  wb.setColor(0x0e0e10);
  wb.geometry(new THREE.TorusGeometry(0.165, 0.018, 6, 24), new THREE.Matrix4());
  wb.setColor(0x2a2b2e);
  bx(wb, 0, 0, 0, 0.09, 0.07, 0.04);
  for (const a of [0, Math.PI, -Math.PI / 2]) bx(wb, Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0, a === -Math.PI / 2 ? 0.035 : 0.15, a === -Math.PI / 2 ? 0.15 : 0.03, 0.015);
  const wheelPos = new THREE.Vector3(drvX, belt + 0.1, dz - 0.32);
  // the driver sits behind the wheel, hips low in the seat
  const seatPos = new THREE.Vector3(drvX, Math.max(S.sill + 0.2, belt - 0.42), seatZ + 0.1);
  return { geo: B.build(), wheel: wb.build(), wheelPos, wheelTilt: -0.45, seat: seatPos };
}
