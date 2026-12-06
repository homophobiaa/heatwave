import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';

/**
 * Procedural human body shared by the player and the pedestrian crowd.
 *
 * The body is built in a rest pose (standing, arms hanging slightly out, facing +Z, feet at y = 0,
 * character's left = +X) from shaped tubes and sculpted parts. Every vertex records the bone that
 * moves it, a colour slot (skin, top, bottom, shoes, hair, accent or fixed) and an optional part
 * bit, so one merged geometry can show many outfits and hair styles: a pedestrian's mask hides
 * the parts it isn't wearing. The crowd animates the bones in a vertex shader (CrowdMaterial);
 * the player splits the same body per bone into a posable hierarchy (PlayerRig).
 */

export enum Bone {
  Pelvis, Chest, Head,
  LThigh, LShin, LFoot, RThigh, RShin, RFoot,
  LUpper, LFore, LHand, RUpper, RFore, RHand,
}
export const BONE_COUNT = 15;
/** joint positions in the rest pose (metres, 1.76 m tall body) */
export const PIVOTS: [number, number, number][] = [
  [0, 0.95, 0], [0, 1.07, 0], [0, 1.5, 0],
  [0.092, 0.93, 0], [0.092, 0.5, 0.005], [0.092, 0.085, -0.01],
  [-0.092, 0.93, 0], [-0.092, 0.5, 0.005], [-0.092, 0.085, -0.01],
  [0.195, 1.425, -0.005], [0.215, 1.15, -0.02], [0.228, 0.895, -0.005],
  [-0.195, 1.425, -0.005], [-0.215, 1.15, -0.02], [-0.228, 0.895, -0.005],
];
export const PARENT = [-1, 0, 1, 0, 3, 4, 0, 6, 7, 1, 9, 10, 1, 12, 13];

export enum Slot { Fixed, Skin, Top, Bottom, Shoes, Hair, Accent }

/** optional parts; a pedestrian's mask has bit (part - 1) set for each part it wears */
export enum Part {
  Always = 0,
  TorsoM, TorsoF, SleeveShort, SleeveLong, Shorts, Trousers, Skirt,
  HairShort, HairLong, HairPony, HairBun, HairCurly, HairBuzz,
  Cap, Shades, Beard, Bag, Phone, OpenShirt, Brows,
  /** women's torso variants: cropped top (bare midriff), bikini; a fitted mini dress; long wavy hair */
  CropTop, Bikini, Dress, HairWavy,
}
export const bit = (p: Part) => (p === Part.Always ? 0 : 1 << (p - 1));

export interface BodyLod {
  /** segments around limbs */
  radial: number;
  /** extra rings along limbs and torso (smoother silhouettes) */
  smooth: boolean;
  fingers: boolean;
  face: boolean;
  /** build every optional part (true) or only the common ones (far LOD) */
  allParts: boolean;
}
export const LODS: BodyLod[] = [
  { radial: 12, smooth: true, fingers: true, face: true, allParts: true },
  { radial: 7, smooth: false, fingers: false, face: true, allParts: true },
  { radial: 4, smooth: false, fingers: false, face: false, allParts: false },
];

type V3 = [number, number, number];

class BodyBuilder {
  b = new GeoBuilder();
  constructor(public lod: BodyLod) {
    this.b.addAttr('aChar', 3, [0, 0, 0]);
  }
  use(bone: Bone, slot: Slot, part: Part = Part.Always, tint: number | THREE.Color = 0xffffff) {
    this.b.set('aChar', [bone, slot, part]);
    this.b.setColor(tint);
  }

  /**
   * Tube through `pts` with elliptical cross-sections (rx along the side axis, rz along the
   * second axis), rounded caps. `shape(i, a)` can bulge a ring at angle a (0 = +side axis).
   */
  tube(pts: V3[], radii: [number, number][], opts: { seg?: number; cap0?: boolean; cap1?: boolean; side?: V3; shape?: (i: number, a: number) => number } = {}) {
    const b = this.b;
    const seg = opts.seg ?? this.lod.radial;
    const side = new THREE.Vector3(...(opts.side ?? [1, 0, 0]));
    const P = pts.map((p) => new THREE.Vector3(...p));
    const rings: number[] = [];
    const T = new THREE.Vector3(), U = new THREE.Vector3(), W = new THREE.Vector3();
    const frame = (i: number) => {
      const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)];
      T.subVectors(c, a).normalize();
      U.copy(side).addScaledVector(T, -T.dot(side));
      if (U.lengthSq() < 1e-6) U.set(0, 0, 1).addScaledVector(T, -T.z);
      U.normalize();
      W.crossVectors(T, U).normalize();
    };
    const ring = (i: number, c: THREE.Vector3, rx: number, rz: number) => {
      const start = b.count;
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const m = opts.shape ? opts.shape(i, a) : 1;
        const x = ca * rx * m, z = sa * rz * m;
        const nx = ca / Math.max(rx, 1e-4), nz = sa / Math.max(rz, 1e-4);
        const nl = Math.hypot(nx, nz) || 1;
        b.vert(c.x + U.x * x + W.x * z, c.y + U.y * x + W.y * z, c.z + U.z * x + W.z * z,
          (U.x * nx + W.x * nz) / nl, (U.y * nx + W.y * nz) / nl, (U.z * nx + W.z * nz) / nl, 0, 0);
      }
      rings.push(start);
    };
    for (let i = 0; i < P.length; i++) { frame(i); ring(i, P[i], radii[i][0], radii[i][1]); }
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i], r1 = rings[i + 1];
      for (let k = 0; k < seg; k++) b.quadIdx(r0 + k, r0 + k + 1, r1 + k + 1, r1 + k);
    }
    const cap = (i: number, dir: number) => {
      frame(i);
      const t = T.clone().multiplyScalar(dir);
      const [rx, rz] = radii[i];
      const r = Math.min(rx, rz);
      // a shrunken ring and a tip make a rounded end
      const c1 = P[i].clone().addScaledVector(t, r * 0.45);
      const start = b.count;
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = ca * rx * 0.7, z = sa * rz * 0.7;
        const n = new THREE.Vector3().addScaledVector(U, ca * 0.7).addScaledVector(W, sa * 0.7).addScaledVector(t, 0.7).normalize();
        b.vert(c1.x + U.x * x + W.x * z, c1.y + U.y * x + W.y * z, c1.z + U.z * x + W.z * z, n.x, n.y, n.z, 0, 0);
      }
      const tip = P[i].clone().addScaledVector(t, r * 0.8);
      const ti = b.vert(tip.x, tip.y, tip.z, t.x, t.y, t.z, 0, 0);
      const r0 = rings[i];
      for (let k = 0; k < seg; k++) {
        if (dir > 0) { b.quadIdx(r0 + k, r0 + k + 1, start + k + 1, start + k); b.tri(start + k, start + k + 1, ti); }
        else { b.quadIdx(start + k, start + k + 1, r0 + k + 1, r0 + k); b.tri(start + k + 1, start + k, ti); }
      }
    };
    if (opts.cap0 !== false) cap(0, -1);
    if (opts.cap1 !== false) cap(P.length - 1, 1);
  }

  /** ellipsoid, optionally deformed per vertex */
  blob(c: V3, r: V3, opts: { seg?: number; rot?: THREE.Euler; deform?: (p: THREE.Vector3) => void; latMin?: number; latMax?: number } = {}) {
    const seg = opts.seg ?? Math.max(6, this.lod.radial);
    const g = new THREE.SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.7)), 0, Math.PI * 2, opts.latMin ?? 0, (opts.latMax ?? Math.PI) - (opts.latMin ?? 0));
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).multiply(new THREE.Vector3(...r));
      opts.deform?.(v);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    const m = new THREE.Matrix4().makeRotationFromEuler(opts.rot ?? new THREE.Euler()).setPosition(...c);
    this.b.geometry(g, m);
    g.dispose();
  }

  box(c: V3, s: V3, rotX = 0) {
    const g = new THREE.BoxGeometry(...s);
    this.b.geometry(g, new THREE.Matrix4().makeRotationX(rotX).setPosition(...c));
    g.dispose();
  }
}

const mirror = (p: V3, s: number): V3 => [p[0] * s, p[1], p[2]];

function legs(B: BodyBuilder) {
  const L = B.lod;
  for (const s of [1, -1]) {
    const thigh = s > 0 ? Bone.LThigh : Bone.RThigh, shin = s > 0 ? Bone.LShin : Bone.RShin, foot = s > 0 ? Bone.LFoot : Bone.RFoot;
    const x = 0.092 * s;
    // bare legs (always; clothing covers them)
    B.use(thigh, Slot.Skin);
    B.tube([[x, 0.97, 0.005], [x, 0.85, 0.008], [x, 0.7, 0.008], [x * 1.0, 0.53, 0.01]], [[0.082, 0.088], [0.078, 0.084], [0.066, 0.07], [0.054, 0.058]], { cap0: false });
    B.use(shin, Slot.Skin);
    B.tube(L.smooth ? [[x, 0.53, 0.01], [x, 0.42, -0.005], [x, 0.27, -0.01], [x, 0.11, -0.01]] : [[x, 0.53, 0.01], [x, 0.36, -0.008], [x, 0.11, -0.01]],
      L.smooth ? [[0.052, 0.056], [0.05, 0.058], [0.04, 0.044], [0.032, 0.034]] : [[0.052, 0.056], [0.047, 0.052], [0.032, 0.034]]);
    // shoes: rounded toe box on a lighter sole
    B.use(foot, Slot.Shoes);
    B.tube([[x, 0.07, -0.075], [x, 0.075, 0.0], [x, 0.062, 0.1], [x, 0.045, 0.165]], [[0.042, 0.05], [0.048, 0.055], [0.05, 0.042], [0.042, 0.026]], { side: [1, 0, 0] });
    B.use(foot, Slot.Fixed, Part.Always, 0xe9e5dc);
    B.box([x, 0.012, 0.045], [0.09, 0.024, 0.25]);
    // clothing: shorts to above the knee, trousers to the ankle
    B.use(thigh, Slot.Bottom, Part.Shorts);
    B.tube([[x, 0.99, 0.005], [x, 0.85, 0.008], [x * 1.02, 0.68, 0.008]], [[0.094, 0.1], [0.092, 0.098], [0.086, 0.09]], { cap0: false, cap1: false });
    B.use(thigh, Slot.Bottom, Part.Trousers);
    B.tube([[x, 0.99, 0.005], [x, 0.85, 0.008], [x, 0.7, 0.008], [x, 0.53, 0.01]], [[0.092, 0.098], [0.088, 0.094], [0.076, 0.08], [0.066, 0.07]], { cap0: false, cap1: false });
    B.use(shin, Slot.Bottom, Part.Trousers);
    B.tube([[x, 0.535, 0.01], [x, 0.32, -0.006], [x, 0.1, -0.012]], [[0.066, 0.07], [0.058, 0.064], [0.056, 0.062]], { cap0: false, cap1: false });
    // knee caps fill the joint when the leg bends
    B.blob([x, 0.515, 0.006], [0.066, 0.062, 0.07], { seg: Math.max(6, L.radial) });
    B.use(shin, Slot.Skin);
    B.blob([x, 0.515, 0.008], [0.052, 0.056, 0.057], { seg: Math.max(6, L.radial) });
  }
}

function torso(B: BodyBuilder) {
  const L = B.lod;
  // male: a V from the waist to broad shoulders, a chest
  const male: [number, number, number][] = L.smooth
    ? [[0.872, 0.06, 0.045], [0.88, 0.146, 0.1], [0.97, 0.158, 0.106], [1.06, 0.144, 0.098], [1.17, 0.156, 0.104], [1.3, 0.184, 0.114], [1.4, 0.198, 0.104], [1.47, 0.12, 0.08]]
    : [[0.872, 0.06, 0.045], [0.88, 0.146, 0.1], [1.06, 0.144, 0.098], [1.3, 0.184, 0.114], [1.42, 0.19, 0.1], [1.47, 0.12, 0.08]];
  // female: an hourglass: full hips, a narrow waist, a bust, slimmer shoulders
  const female: [number, number, number][] = L.smooth
    ? [[0.872, 0.06, 0.045], [0.88, 0.168, 0.112], [0.95, 0.19, 0.124], [1.06, 0.13, 0.09], [1.13, 0.12, 0.085], [1.24, 0.148, 0.106], [1.36, 0.16, 0.094], [1.46, 0.108, 0.072]]
    : [[0.872, 0.06, 0.045], [0.88, 0.168, 0.112], [1.06, 0.13, 0.09], [1.24, 0.148, 0.106], [1.4, 0.156, 0.09], [1.46, 0.108, 0.072]];
  const SPLIT = 1.06;
  const lerpRow = (rows: [number, number, number][], y: number): [number, number, number] => {
    for (let i = 0; i < rows.length - 1; i++) {
      const [y0, a0, b0] = rows[i], [y1, a1, b1] = rows[i + 1];
      if (y >= y0 && y <= y1) { const t = (y - y0) / (y1 - y0 || 1); return [y, a0 + (a1 - a0) * t, b0 + (b1 - b0) * t]; }
    }
    return rows[y < rows[0][0] ? 0 : rows.length - 1];
  };
  /**
   * The torso as bands stacked up from the hips: each band [top y, colour slot] runs from the band
   * below it, on the pelvis below the waist joint and on the chest above, so a top can end at
   * any height (crop tops, bikinis) with skin between.
   */
  const build = (rows: [number, number, number][], part: Part, bust: boolean, bands: [number, Slot][]) => {
    const shape = (y: number, a: number) => {
      let m = 1;
      // flatter sides, rounder front and back
      m *= 1 - 0.06 * Math.abs(Math.sin(2 * a));
      const front = Math.max(0, -Math.sin(a));
      if (bust && y > 1.15 && y < 1.36) m *= 1 + 0.62 * front ** 2.2 * Math.max(0, 1 - Math.abs(y - 1.255) / 0.105);
      if (!bust && y > 1.2 && y < 1.38) m *= 1 + 0.07 * front ** 2 * Math.max(0, 1 - Math.abs(y - 1.3) / 0.08); // chest
      if (y < 1.02) {
        // seat (the tube's +W axis points backwards): rounder and fuller on women, peaking a little below the hip line
        const back = Math.max(0, Math.sin(a)), k = bust ? 0.34 * Math.max(0, 1 - Math.abs(y - 0.93) / 0.09) : 0.1;
        m *= 1 + k * back ** 1.6;
      }
      return m;
    };
    let y0 = rows[0][0];
    bands.forEach(([y1, slot], k) => {
      const ys = [y0, ...rows.map((r) => r[0]).filter((y) => y > y0 + 1e-3 && y < y1 - 1e-3), y1];
      const band = ys.map((y) => lerpRow(rows, y));
      B.use(y1 <= SPLIT + 1e-3 ? Bone.Pelvis : Bone.Chest, slot, part);
      B.tube(band.map((r) => [0, r[0], 0] as V3), band.map((r) => [r[1], r[2]] as [number, number]),
        { cap0: k === 0, cap1: k === bands.length - 1, shape: (i, a) => shape(band[i][0], a), side: [1, 0, 0] });
      y0 = y1;
    });
  };
  const top = (rows: [number, number, number][]) => rows[rows.length - 1][0];
  build(male, Part.TorsoM, false, [[SPLIT, Slot.Bottom], [top(male), Slot.Top]]);
  build(female, Part.TorsoF, true, [[SPLIT, Slot.Bottom], [top(female), Slot.Top]]);
  {
    // cropped top: low-rise bottoms, a bare midriff, the top from under the bust
    build(female, Part.CropTop, true, [[0.99, Slot.Bottom], [SPLIT, Slot.Skin], [1.17, Slot.Skin], [top(female), Slot.Top]]);
    // bikini: briefs, then skin to a band over the bust, then skin to the neck
    build(female, Part.Bikini, true, [[0.985, Slot.Bottom], [SPLIT, Slot.Skin], [1.18, Slot.Skin], [1.33, Slot.Top], [top(female), Slot.Skin]]);
  }
  // waistband: the top hangs a little over the bottom
  B.use(Bone.Pelvis, Slot.Top, Part.TorsoM);
  B.tube([[0, 1.0, 0], [0, 1.08, 0]], [[0.158, 0.108], [0.155, 0.106]], { cap0: false, cap1: false });
  B.use(Bone.Pelvis, Slot.Top, Part.TorsoF);
  B.tube([[0, 1.0, 0], [0, 1.08, 0]], [[0.15, 0.1], [0.138, 0.095]], { cap0: false, cap1: false });
  // fitted mini dress: the skirt hugs the hips, in the top's colour
  B.use(Bone.Pelvis, Slot.Top, Part.Dress);
  B.tube([[0, 1.0, 0], [0, 0.88, 0.004], [0, 0.72, 0.008]], [[0.17, 0.12], [0.188, 0.135], [0.196, 0.142]], { cap0: false, cap1: false, shape: (_i, a) => 1 + 0.08 * Math.max(0, Math.sin(a)) ** 2 });
  // skirt: a flared cone from the hips
  B.use(Bone.Pelvis, Slot.Bottom, Part.Skirt);
  B.tube([[0, 1.0, 0], [0, 0.8, 0.005], [0, 0.6, 0.01]], [[0.168, 0.118], [0.205, 0.16], [0.235, 0.19]], { cap0: false, cap1: false });
  // open short-sleeve shirt worn over the top: a shell around the chest that parts down the
  // front (the open strip sinks inside the body so the shirt underneath shows)
  if (L.allParts) {
    B.use(Bone.Chest, Slot.Accent, Part.OpenShirt);
    let split = 0;
    male.forEach((r, i) => { if (r[0] <= 1.07) split = i; });
    const rows = male.slice(split).map((r) => [r[0], r[1] * 1.06 + 0.014, r[2] * 1.1 + 0.016] as [number, number, number]);
    rows[0][0] = 1.0;
    B.tube(rows.map((r) => [0, r[0], 0] as V3), rows.map((r) => [r[1], r[2]] as [number, number]), {
      cap0: false, cap1: false, seg: L.radial + 4,
      shape: (i, a) => {
        const front = -Math.sin(a), side = Math.cos(a);
        // the opening widens towards the collar
        const w = 0.32 + 0.3 * (i / (rows.length - 1));
        const y = rows[i][0], chest = y > 1.2 && y < 1.38 ? 1 + 0.07 * Math.max(0, front) ** 2 * Math.max(0, 1 - Math.abs(y - 1.3) / 0.08) : 1;
        return front > 0 && Math.abs(side) < w ? 0.8 : (1 - 0.06 * Math.abs(Math.sin(2 * a))) * chest;
      },
    });
  }
  // neck
  B.use(Bone.Head, Slot.Skin);
  B.tube([[0, 1.44, -0.005], [0, 1.53, 0.0], [0, 1.6, 0.005]], [[0.052, 0.05], [0.048, 0.048], [0.05, 0.05]], { cap0: false, cap1: false });
}

function arms(B: BodyBuilder) {
  const L = B.lod;
  for (const s of [1, -1]) {
    const up = s > 0 ? Bone.LUpper : Bone.RUpper, fore = s > 0 ? Bone.LFore : Bone.RFore, hand = s > 0 ? Bone.LHand : Bone.RHand;
    const sh: V3 = mirror([0.19, 1.405, -0.005], s), el: V3 = mirror([0.215, 1.15, -0.02], s), wr: V3 = mirror([0.228, 0.895, -0.005], s);
    const mid = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    // the upper arm starts inside the shoulder so the deltoid blends into the torso
    const in0: V3 = mirror([0.15, 1.385, -0.005], s);
    B.use(up, Slot.Skin);
    B.tube([in0, sh, mid(sh, el, 0.45), el], [[0.05, 0.056], [0.056, 0.058], [0.049, 0.053], [0.041, 0.044]], { cap0: false, cap1: false });
    B.use(fore, Slot.Skin);
    B.tube([el, mid(el, wr, 0.3), wr], [[0.041, 0.044], [0.04, 0.043], [0.028, 0.034]], { cap0: true });
    // deltoid: a rounded shoulder over the joint instead of a corner
    const dl: V3 = mirror([0.168, 1.39, -0.006], s);
    B.use(up, Slot.Skin);
    B.blob(dl, [0.058, 0.05, 0.056], { seg: Math.max(6, L.radial) });
    B.use(up, Slot.Top, Part.SleeveShort);
    B.blob(dl, [0.064, 0.056, 0.062], { seg: Math.max(6, L.radial) });
    B.use(up, Slot.Top, Part.SleeveLong);
    B.blob(dl, [0.064, 0.056, 0.062], { seg: Math.max(6, L.radial) });
    // sleeves hug the arm, open at the end
    B.use(up, Slot.Top, Part.SleeveShort);
    B.tube([in0, sh, mid(sh, el, 0.5)], [[0.056, 0.062], [0.06, 0.063], [0.057, 0.06]], { cap0: false, cap1: false });
    B.use(up, Slot.Top, Part.SleeveLong);
    B.tube([in0, sh, mid(sh, el, 0.5), el], [[0.057, 0.063], [0.062, 0.064], [0.055, 0.058], [0.048, 0.051]], { cap0: false, cap1: false });
    B.use(fore, Slot.Top, Part.SleeveLong);
    B.tube([el, mid(el, wr, 0.45), mid(wr, el, 0.06)], [[0.048, 0.051], [0.045, 0.048], [0.037, 0.041]], { cap0: false, cap1: false });
    B.blob(el, [0.05, 0.05, 0.052], { seg: Math.max(6, L.radial) });
    // elbow fills the joint when the arm bends
    B.use(fore, Slot.Skin);
    B.blob(el, [0.042, 0.044, 0.045], { seg: Math.max(6, L.radial) });
    if (L.allParts) {
      B.use(up, Slot.Accent, Part.OpenShirt);
      B.tube([in0, sh, mid(sh, el, 0.55)], [[0.068, 0.074], [0.074, 0.076], [0.068, 0.071]], { cap0: false, cap1: false });
      B.blob(dl, [0.07, 0.062, 0.068], { seg: Math.max(6, L.radial) });
    }
    // hands: palm and fingers (near), a mitten (mid), a knob (far)
    B.use(hand, Slot.Skin);
    const hx = wr[0], hy = wr[1];
    if (L.fingers) {
      B.tube([[hx, hy - 0.005, -0.004], [hx + 0.004 * s, hy - 0.05, 0.0], [hx + 0.004 * s, hy - 0.09, 0.004]], [[0.018, 0.04], [0.02, 0.046], [0.018, 0.044]], { side: [1, 0, 0], cap0: false });
      for (let f = 0; f < 4; f++) {
        const fz = -0.028 + f * 0.019, len = [0.068, 0.078, 0.074, 0.06][f];
        const y0 = hy - 0.09;
        B.tube([[hx + 0.004 * s, y0, fz], [hx + 0.006 * s, y0 - len * 0.55, fz + 0.004], [hx + 0.01 * s, y0 - len, fz + 0.012]], [[0.0085, 0.0085], [0.0078, 0.0078], [0.0068, 0.0068]], { seg: 5 });
      }
      B.tube([[hx - 0.006 * s, hy - 0.035, 0.03], [hx - 0.004 * s, hy - 0.07, 0.055], [hx + 0.0 * s, hy - 0.095, 0.064]], [[0.011, 0.011], [0.0095, 0.0095], [0.008, 0.008]], { seg: 5 });
    } else if (L.face) {
      B.tube([[hx, hy - 0.005, 0], [hx + 0.004 * s, hy - 0.08, 0.004], [hx + 0.008 * s, hy - 0.16, 0.012]], [[0.018, 0.042], [0.02, 0.046], [0.014, 0.034]], { cap0: false });
    } else {
      B.tube([[hx, hy - 0.01, 0], [hx + 0.006 * s, hy - 0.13, 0.008]], [[0.024, 0.036], [0.018, 0.03]], { cap0: false });
    }
    // phone held in the right hand
    if (s < 0 && L.allParts) {
      B.use(hand, Slot.Fixed, Part.Phone, 0x141518);
      B.box([hx - 0.01, hy - 0.1, 0.035], [0.012, 0.14, 0.07]);
    }
  }
}

function head(B: BodyBuilder) {
  const L = B.lod;
  const cy = 1.645;
  B.use(Bone.Head, Slot.Skin);
  // skull and face: an ellipsoid with a narrower jaw, a chin and a flatter face
  B.blob([0, cy, 0.008], [0.088, 0.112, 0.1], {
    seg: L.radial + (L.smooth ? 4 : 0),
    deform: (p) => {
      const ny = p.y / 0.112;
      if (ny < 0) { const t = -ny; p.x *= 1 - 0.28 * t * t; p.z *= 1 - 0.05 * t; if (p.z > 0) p.z += 0.012 * t; }
      if (p.z > 0) p.z *= 0.94 + 0.06 * Math.abs(p.x / 0.088);
      if (p.z < -0.03 && ny > -0.3) p.z *= 1.06; // back of the skull
    },
  });
  if (L.face) {
    // ears
    for (const s of [1, -1]) B.blob([0.087 * s, cy - 0.005, -0.005], [0.014, 0.03, 0.022], { seg: 6 });
    // nose
    B.tube([[0, cy + 0.02, 0.095], [0, cy - 0.012, 0.112], [0, cy - 0.028, 0.108]], [[0.011, 0.008], [0.015, 0.012], [0.017, 0.012]], { seg: 6, side: [1, 0, 0] });
    // lips
    B.use(Bone.Head, Slot.Skin, Part.Always, new THREE.Color(0.8, 0.5, 0.5));
    B.blob([0, cy - 0.056, 0.092], [0.025, 0.0075, 0.012], { seg: 8 });
    B.blob([0, cy - 0.068, 0.09], [0.022, 0.009, 0.012], { seg: 8 });
    // eyes: white, dark iris, a little set in under the brow
    for (const s of [1, -1]) {
      B.use(Bone.Head, Slot.Fixed, Part.Always, 0xe9e6df);
      B.blob([0.033 * s, cy + 0.012, 0.089], [0.014, 0.009, 0.008], { seg: 6 });
      B.use(Bone.Head, Slot.Fixed, Part.Always, 0x2a1d14);
      B.blob([0.033 * s, cy + 0.012, 0.0968], [0.0065, 0.0065, 0.003], { seg: 6 });
      B.use(Bone.Head, Slot.Hair, Part.Brows, 0xbbbbbb);
      B.tube([[0.048 * s, cy + 0.03, 0.088], [0.032 * s, cy + 0.036, 0.096], [0.014 * s, cy + 0.032, 0.098]], [[0.005, 0.004], [0.006, 0.005], [0.005, 0.004]], { seg: 4, side: [0, 1, 0] });
    }
    // sunglasses
    if (L.allParts) {
      B.use(Bone.Head, Slot.Fixed, Part.Shades, 0x0b0b0d);
      for (const s of [1, -1]) B.blob([0.034 * s, cy + 0.012, 0.1], [0.026, 0.017, 0.007], { seg: 8 });
      B.box([0, cy + 0.02, 0.103], [0.03, 0.006, 0.006]);
      for (const s of [1, -1]) B.box([0.083 * s, cy + 0.018, 0.045], [0.005, 0.006, 0.1]);
    }
  }
  hair(B, cy);
}

function hair(B: BodyBuilder, cy: number) {
  const L = B.lod;
  const cap = (part: Part, scale: number, latMax: number, front = 0.55) => {
    B.use(Bone.Head, Slot.Hair, part);
    B.blob([0, cy + 0.008, 0.004], [0.094 * scale, 0.118 * scale, 0.106 * scale], {
      seg: L.radial + (L.smooth ? 2 : 0), latMax,
      deform: (p) => {
        // hairline: higher over the forehead, lower behind the ears
        const fwd = p.z / (0.106 * scale);
        if (fwd > front && p.y < 0.045) p.y = 0.045 + (p.y - 0.045) * 0.2;
      },
    });
  };
  cap(Part.HairShort, 1.06, Math.PI * 0.62);
  cap(Part.HairBuzz, 1.015, Math.PI * 0.58);
  cap(Part.HairLong, 1.07, Math.PI * 0.62, 0.7);
  B.use(Bone.Head, Slot.Hair, Part.HairLong);
  // long hair falls to the shoulders behind the head
  B.tube([[0, cy + 0.06, -0.04], [0, cy - 0.06, -0.075], [0, cy - 0.17, -0.07]], [[0.09, 0.06], [0.1, 0.045], [0.095, 0.03]], { side: [1, 0, 0], cap0: false });
  // long wavy hair: fuller over the crown, falling in waves past the shoulders
  cap(Part.HairWavy, 1.1, Math.PI * 0.64, 0.7);
  B.use(Bone.Head, Slot.Hair, Part.HairWavy);
  B.tube([[0, cy + 0.07, -0.03], [0, cy - 0.04, -0.085], [0, cy - 0.16, -0.095], [0, cy - 0.3, -0.085]], [[0.105, 0.07], [0.122, 0.06], [0.13, 0.05], [0.11, 0.035]], {
    side: [1, 0, 0], cap0: false, seg: L.radial + 2,
    shape: (i, a) => 1 + (i > 0 ? 0.07 * Math.sin(a * 5 + i * 1.7) : 0),
  });
  if (!L.allParts) return;
  cap(Part.HairPony, 1.06, Math.PI * 0.62, 0.7);
  B.use(Bone.Head, Slot.Hair, Part.HairPony);
  B.tube([[0, cy + 0.03, -0.11], [0, cy - 0.04, -0.135], [0, cy - 0.16, -0.12]], [[0.025, 0.025], [0.03, 0.028], [0.018, 0.016]], { seg: 6 });
  cap(Part.HairBun, 1.06, Math.PI * 0.62, 0.7);
  B.use(Bone.Head, Slot.Hair, Part.HairBun);
  B.blob([0, cy + 0.09, -0.07], [0.045, 0.04, 0.045], { seg: 8 });
  B.use(Bone.Head, Slot.Hair, Part.HairCurly);
  B.blob([0, cy + 0.03, -0.008], [0.118, 0.13, 0.125], {
    seg: L.radial + 4, latMax: Math.PI * 0.64,
    deform: (p) => { const k = 1 + 0.06 * Math.sin(p.x * 120) * Math.sin(p.y * 110) * Math.sin(p.z * 130); p.multiplyScalar(k); if (p.z > 0.06 && p.y < 0.03) p.y = 0.03; },
  });
  // beard
  if (L.face) {
    B.use(Bone.Head, Slot.Hair, Part.Beard);
    B.blob([0, cy - 0.06, 0.03], [0.083, 0.06, 0.08], { seg: L.radial, latMin: Math.PI * 0.45, deform: (p) => { if (p.z < 0) p.z *= 0.4; } });
  }
  // baseball cap in the accent colour
  B.use(Bone.Head, Slot.Accent, Part.Cap);
  B.blob([0, cy + 0.03, 0.0], [0.1, 0.1, 0.11], { seg: L.radial + 2, latMax: Math.PI * 0.5 });
  B.box([0, cy + 0.03, 0.13], [0.15, 0.012, 0.09], -0.12);
  // shoulder bag: strap across the chest and a small bag at the hip
  B.use(Bone.Chest, Slot.Accent, Part.Bag);
  B.tube([[0.15, 1.44, 0.0], [0.05, 1.32, 0.115], [-0.1, 1.12, 0.1], [-0.17, 1.0, 0.02]], [[0.012, 0.004], [0.012, 0.004], [0.012, 0.004], [0.012, 0.004]], { seg: 4, cap0: false, cap1: false, side: [0, 0, 1] });
  B.use(Bone.Pelvis, Slot.Accent, Part.Bag);
  B.box([-0.19, 0.96, 0.0], [0.07, 0.2, 0.26]);
}

/** the whole body, every part, as one geometry with bone/slot/part attributes */
export function buildBody(lod: BodyLod) {
  const B = new BodyBuilder(lod);
  legs(B);
  torso(B);
  arms(B);
  head(B);
  const g = B.b.build();
  g.deleteAttribute('uv');
  return g;
}

export interface Look {
  mask: number; build: number; height: number;
  skin: number; top: number; bottom: number; shoes: number; hair: number; accent: number;
}

/**
 * The body split per bone with colours and parts resolved for one look, each piece relative to
 * its joint, for a posable hierarchy.
 */
export function buildBodyParts(lod: BodyLod, look: Look) {
  const g = buildBody(lod);
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), col = g.getAttribute('color'), ch = g.getAttribute('aChar');
  const idx = g.getIndex()!;
  const slotCol = [0xffffff, look.skin, look.top, look.bottom, look.shoes, look.hair, look.accent].map((c) => new THREE.Color(c));
  const keep = (v: number) => { const p = ch.getZ(v); return p === 0 || (look.mask & (1 << (p - 1))) !== 0; };
  const parts: THREE.BufferGeometry[] = [];
  for (let bone = 0; bone < BONE_COUNT; bone++) {
    const map = new Map<number, number>();
    const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = [];
    const piv = PIVOTS[bone];
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      if (ch.getX(a) !== bone || !keep(a)) continue;
      for (const v of [a, b, c]) {
        let k = map.get(v);
        if (k === undefined) {
          k = P.length / 3; map.set(v, k);
          P.push(pos.getX(v) - piv[0], pos.getY(v) - piv[1], pos.getZ(v) - piv[2]);
          N.push(nor.getX(v), nor.getY(v), nor.getZ(v));
          const sc = slotCol[ch.getY(v)];
          C.push(col.getX(v) * sc.r, col.getY(v) * sc.g, col.getZ(v) * sc.b);
        }
        I.push(k);
      }
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    pg.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    pg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    pg.setIndex(I);
    pg.computeBoundingSphere();
    parts.push(pg);
  }
  g.dispose();
  return parts;
}
