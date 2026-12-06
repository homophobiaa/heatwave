import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';

/*
 * Wheels: a tyre with a real sidewall and grooved tread, a rim with a barrel, a flanged lip and
 * spokes that are separate solids with open space between them, so the brake disc, its hat and
 * the inside of the barrel show through. The caliper is built separately (it does not spin).
 *
 * Built for a right-hand wheel: the axle is X and the outer face points to +X. Left wheels use the
 * same geometry turned half a turn about the vertical axis (a rotation, never a mirror, so normals
 * and instancing stay valid).
 */

export interface WheelSpec {
  /** tyre outer radius (m) */
  R: number;
  /** tyre section width (m) */
  width?: number;
  /** rim radius (m); default from a typical sidewall */
  rimR?: number;
  /** rim design (index into RIM_STYLES) */
  style?: number;
  /** rim face colour */
  color?: number;
  /** full detail (near LOD) */
  hi?: boolean;
  /** sidewall: 0 plain, 1 raised white letters, 2 whitewall */
  sidewall?: number;
}

export interface RimStyle {
  name: string;
  /** polished lip radial width (m) and how far the spoke face is recessed behind it (m) */
  lip: number;
  step: number;
  /** how much deeper the hub sits than the spoke ends at the rim (concave face, m) */
  concave: number;
  /** contrasting, brighter lip */
  polishedLip?: boolean;
  /** single centre-lock nut instead of five lugs */
  centreLock?: boolean;
  spokes: (s: SpokeOut) => void;
}

/** one spoke: angle as a function of t (0 at the hub, 1 at the rim), width and thickness */
export interface Spoke {
  angle: (t: number) => number;
  /** start and end as a fraction of the hub-to-rim span */
  t0?: number; t1?: number;
  w0: number; w1: number;
  thick?: number;
  /** extra depth behind the face (for layered designs) */
  back?: number;
}
export type SpokeOut = (s: Spoke) => void;

const TAU = Math.PI * 2;
/** n spokes evenly spaced, each built by f(centre angle) */
const ring = (n: number, f: (a: number) => void, start = 0) => { for (let i = 0; i < n; i++) f(start + (i / n) * TAU); };
/** angle of a line held at a constant sideways offset `off` from the radial line at angle a */
const parallel = (a: number, off: number, r: (t: number) => number) => (t: number) => a + Math.asin(Math.max(-0.95, Math.min(0.95, off / r(t))));

export const RIM_STYLES: RimStyle[] = [
  {
    name: 'Twin five-spoke', lip: 0.012, step: 0.012, concave: 0.02,
    spokes: (s) => ring(5, (a) => { for (const k of [-1, 1]) s({ angle: (t) => a + k * (0.07 + 0.1 * t), w0: 0.022, w1: 0.03 }); }),
  },
  {
    name: 'Classic five-spoke', lip: 0.012, step: 0.01, concave: 0.025,
    spokes: (s) => ring(5, (a) => s({ angle: () => a, w0: 0.05, w1: 0.075 })),
  },
  {
    name: 'Cross mesh', lip: 0.02, step: 0.018, concave: 0.01, polishedLip: true,
    spokes: (s) => ring(10, (a) => {
      s({ angle: (t) => a + 0.32 * t, w0: 0.012, w1: 0.014, thick: 0.022 });
      s({ angle: (t) => a - 0.32 * t, w0: 0.012, w1: 0.014, thick: 0.022, back: 0.008 });
    }),
  },
  {
    name: 'Deep dish', lip: 0.05, step: 0.06, concave: 0.0, polishedLip: true,
    spokes: (s) => ring(8, (a) => s({ angle: () => a, w0: 0.026, w1: 0.03 })),
  },
  {
    name: 'Turbine', lip: 0.012, step: 0.008, concave: 0.015,
    spokes: (s) => ring(14, (a) => s({ angle: (t) => a + 0.55 * t * t, w0: 0.012, w1: 0.03, thick: 0.02 })),
  },
  {
    name: 'Split ten-spoke', lip: 0.012, step: 0.01, concave: 0.03,
    spokes: (s) => ring(5, (a) => {
      s({ angle: () => a, t1: 0.42, w0: 0.04, w1: 0.04 });
      for (const k of [-1, 1]) s({ angle: (t) => a + k * 0.24 * Math.max(0, (t - 0.38) / 0.62) ** 0.8, t0: 0.38, w0: 0.026, w1: 0.03 });
    }),
  },
  {
    name: 'Forged twenty', lip: 0.014, step: 0.012, concave: 0.045, polishedLip: true,
    spokes: (s) => ring(10, (a) => { for (const k of [-1, 1]) s({ angle: (t) => a + k * 0.055 * (0.3 + t), w0: 0.011, w1: 0.016, thick: 0.03 }); }),
  },
  {
    name: 'Aero blade', lip: 0.012, step: 0.006, concave: 0.01,
    spokes: (s) => ring(5, (a) => s({ angle: (t) => a + 0.35 * t, w0: 0.05, w1: 0.11, thick: 0.03 })),
  },
  {
    name: 'Centre-lock Y', lip: 0.012, step: 0.012, concave: 0.05, centreLock: true,
    spokes: (s) => ring(7, (a) => {
      s({ angle: (t) => a + 0.1 * t, t1: 0.5, w0: 0.026, w1: 0.022, thick: 0.03 });
      for (const k of [-1, 1]) s({ angle: (t) => a + 0.05 + k * 0.17 * Math.max(0, (t - 0.46) / 0.54), t0: 0.46, w0: 0.016, w1: 0.016, thick: 0.03 });
    }),
  },
  {
    name: 'Double-spoke Y', lip: 0.012, step: 0.012, concave: 0.035,
    spokes: (s) => ring(5, (a) => {
      for (const k of [-1, 1]) {
        s({ angle: (t) => a + k * (0.05 + 0.03 * t), t1: 0.55, w0: 0.018, w1: 0.02 });
        s({ angle: (t) => a + k * (0.08 + 0.32 * Math.max(0, (t - 0.5) / 0.5) ** 0.9), t0: 0.5, w0: 0.018, w1: 0.022 });
      }
    }),
  },
  {
    name: 'Seven-spoke monoblock', lip: 0.012, step: 0.01, concave: 0.04,
    spokes: (s) => ring(7, (a) => s({ angle: (t) => a + 0.05 * t, w0: 0.03, w1: 0.05, thick: 0.035 })),
  },
];

/** tyre and rim radii for a wheel of outer radius R (a typical modern low-profile sidewall) */
export function rimRadius(R: number) { return R * 0.68; }

/** lathe around the X axis from [radius, x] points */
function lathe(pts: [number, number][], seg: number) {
  return new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, -x)), seg).rotateZ(Math.PI / 2);
}

/** a spoke as a solid swept from the hub to the rim with its own crisp faces */
function spokeGeo(sp: Spoke, rHub: number, rRim: number, xAt: (r: number) => number, segs: number) {
  const t0 = sp.t0 ?? 0, t1 = sp.t1 ?? 1, thick = sp.thick ?? 0.028, back = sp.back ?? 0;
  const N = segs;
  // section corners (in the spoke's frame: u across, d depth behind the face)
  const sec: [number, number][] = [[-1, 0.35], [-0.8, 0], [0.8, 0], [1, 0.35], [1, 1], [-1, 1]];
  const rows: THREE.Vector3[][] = [];
  for (let i = 0; i <= N; i++) {
    const tt = t0 + ((t1 - t0) * i) / N;
    const r = rHub + (rRim - rHub) * tt;
    const a = sp.angle(tt);
    const w = (sp.w0 + (sp.w1 - sp.w0) * tt) / 2;
    const er = new THREE.Vector3(0, Math.cos(a), Math.sin(a)), et = new THREE.Vector3(0, -Math.sin(a), Math.cos(a));
    const xf = xAt(r) - back;
    rows.push(sec.map(([u, d]) => new THREE.Vector3(xf - d * thick, 0, 0).addScaledVector(er, r).addScaledVector(et, u * w)));
  }
  const pos: number[] = [], idx: number[] = [];
  // each side of the section is its own strip so edges stay sharp
  for (let k = 0; k < sec.length; k++) {
    const k2 = (k + 1) % sec.length, base = pos.length / 3;
    for (let i = 0; i <= N; i++) { const p = rows[i][k], q = rows[i][k2]; pos.push(p.x, p.y, p.z, q.x, q.y, q.z); }
    for (let i = 0; i < N; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  // end caps
  for (const i of [0, N]) {
    const base = pos.length / 3;
    for (const p of rows[i]) pos.push(p.x, p.y, p.z);
    for (let k = 1; k < sec.length - 1; k++) i === 0 ? idx.push(base, base + k + 1, base + k) : idx.push(base, base + k, base + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The spinning part of a wheel: tyre, rim and brake disc. Axis X, outer face at +X, centred on
 * the origin. Vertex coloured (rubber, rim, disc).
 */
export function buildWheelGeometry(spec: WheelSpec) {
  const b = new GeoBuilder();
  const R = spec.R, tw = spec.width ?? 0.27, rimR = spec.rimR ?? rimRadius(R);
  const st = RIM_STYLES[spec.style ?? 0] ?? RIM_STYLES[0];
  const hi = spec.hi ?? true;
  const seg = hi ? 40 : 14;
  const h = tw / 2;
  const I = new THREE.Matrix4();
  const col = new THREE.Color(spec.color ?? 0xc4c9cf);
  const barrelCol = col.clone().multiplyScalar(0.55);
  const lipCol = st.polishedLip ? col.clone().lerp(new THREE.Color(0xffffff), 0.35) : col;
  const sideR = (rimR + R) / 2;

  // ---- tyre: bead, bulging sidewall, rounded shoulder, tread with two grooves ----
  b.setColor(0x141416);
  const tyre: [number, number][] = [
    [rimR + 0.004, h - 0.012], [rimR + 0.03, h + 0.004], [sideR, h + 0.01], [R - 0.035, h - 0.004], [R - 0.008, h - 0.025], [R, h - 0.05],
    [R, h * 0.42], [R - 0.009, h * 0.36], [R - 0.009, h * 0.24], [R, h * 0.18],
    [R, -h * 0.18], [R - 0.009, -h * 0.24], [R - 0.009, -h * 0.36], [R, -h * 0.42],
    [R, -h + 0.05], [R - 0.008, -h + 0.025], [R - 0.035, -h + 0.004], [sideR, -h - 0.01], [rimR + 0.03, -h - 0.004], [rimR + 0.004, -h + 0.012],
  ];
  b.geometry(lathe(hi ? tyre : tyre.filter((_, i) => i < 7 || i > 12), seg), I);
  if (hi) {
    // sidewall lettering band: a slightly darker ring
    b.setColor(0x0d0d0e);
    b.geometry(new THREE.RingGeometry(sideR - 0.012, sideR + 0.012, seg).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(h + 0.0115, 0, 0));
    const at = new THREE.Matrix4().makeTranslation(h + 0.0125, 0, 0);
    if (spec.sidewall === 2) {
      // whitewall: a broad white band with a thin black pinline
      b.setColor(0xf2efe6);
      b.geometry(new THREE.RingGeometry(rimR + 0.03, Math.min(R - 0.035, sideR + 0.012), seg).rotateY(Math.PI / 2), at);
    } else if (spec.sidewall === 1) {
      // raised white letters: two words of block glyphs set into the band
      b.setColor(0xeeeae0);
      const glyphs = 9, dt = 0.026, gap = 0.008;
      for (const start of [0.35, 0.35 + Math.PI]) {
        for (let k = 0; k < glyphs; k++) {
          const t0 = start + k * (dt + gap) / sideR * 0.62;
          const tall = k % 3 === 1 ? 0.6 : 1;
          b.geometry(new THREE.RingGeometry(sideR - 0.009 * tall, sideR + 0.009, 3, 1, t0, dt / sideR * 0.62).rotateY(Math.PI / 2), at);
        }
      }
    }
  }

  // ---- rim: outer lip flange, the lip face, the barrel inside (seen through the spokes) ----
  const xo = h - 0.006; // outer lip plane
  const xs = xo - st.step; // spoke face at the rim end
  const rIn = rimR - st.lip; // inner edge of the lip, where the spokes meet the rim
  b.setColor(lipCol);
  b.geometry(lathe([[rimR + 0.016, xo - 0.012], [rimR + 0.018, xo - 0.002], [rimR + 0.008, xo + 0.004], [rIn + 0.004, xo + 0.002], [rIn, xo - 0.004]], seg), I);
  // step down from the lip to the spoke plane (the dish wall)
  b.setColor(st.polishedLip ? col.clone().multiplyScalar(0.8) : col);
  b.geometry(lathe([[rIn, xo - 0.004], [rIn - 0.004, xs - 0.004]], seg), I);
  // barrel: the inner surface the spokes reveal, then the inner flange
  b.setColor(barrelCol);
  b.geometry(lathe([[rIn - 0.004, xs - 0.004], [rimR - 0.02, xs - 0.03], [rimR - 0.024, -h + 0.03], [rimR + 0.014, -h + 0.006]], seg), I);

  // ---- hub mounting face, brake disc and hat (seen between the spokes) ----
  const rHub = Math.max(0.055, rimR * 0.26);
  const xHub = xs - st.concave; // hub face
  const discR = rimR * 0.84, discIn = rimR * 0.46;
  const xDisc = xHub - 0.075;
  b.setColor(0x6f7276);
  // disc: two faces and the outer edge (vented: a dark slot band on the edge)
  b.geometry(new THREE.RingGeometry(discIn, discR, seg).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(xDisc + 0.016, 0, 0));
  b.geometry(new THREE.RingGeometry(discIn, discR, seg).rotateY(-Math.PI / 2), new THREE.Matrix4().makeTranslation(xDisc - 0.016, 0, 0));
  b.setColor(0x2a2b2d);
  b.geometry(new THREE.CylinderGeometry(discR, discR, 0.032, seg, 1, true).rotateZ(Math.PI / 2), new THREE.Matrix4().makeTranslation(xDisc, 0, 0));
  if (hi) {
    // cross-drilled holes in three spiral rows
    b.setColor(0x1c1d1f);
    const hole = new THREE.CircleGeometry(0.0055, 6).rotateY(Math.PI / 2);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU, r = discIn + (discR - discIn) * (0.3 + 0.2 * (i % 3));
      b.geometry(hole, new THREE.Matrix4().makeTranslation(xDisc + 0.0165, Math.cos(a) * r, Math.sin(a) * r));
    }
  }
  // hat: the raised centre of the disc up to the hub face
  b.setColor(0x55585c);
  b.geometry(new THREE.CylinderGeometry(discIn, discIn, xHub - xDisc, seg, 1, true).rotateZ(Math.PI / 2), new THREE.Matrix4().makeTranslation((xHub + xDisc) / 2, 0, 0));
  b.geometry(new THREE.CircleGeometry(discIn, seg).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(xHub - 0.006, 0, 0));

  // ---- spokes ----
  b.setColor(col);
  const xAt = (r: number) => {
    const t = Math.min(1, Math.max(0, (r - rHub) / (rIn - rHub)));
    // concave: the face falls away towards the hub along a smooth curve
    return xs - st.concave * (1 - t) ** 1.6;
  };
  st.spokes((sp) => b.geometry(spokeGeo(sp, rHub * 0.92, rIn - 0.002, xAt, hi ? 8 : 2), I));

  // ---- centre: hub boss, lug nuts or a centre-lock nut, cap ----
  b.setColor(col.clone().multiplyScalar(0.85));
  b.geometry(new THREE.CylinderGeometry(rHub, rHub * 1.04, 0.03, hi ? 24 : 10).rotateZ(-Math.PI / 2), new THREE.Matrix4().makeTranslation(xHub + 0.012, 0, 0));
  if (st.centreLock) {
    b.setColor(0xb02020);
    b.geometry(new THREE.CylinderGeometry(rHub * 0.55, rHub * 0.62, 0.035, 6).rotateZ(-Math.PI / 2), new THREE.Matrix4().makeTranslation(xHub + 0.04, 0, 0));
  } else {
    if (hi) {
      b.setColor(0x3a3c40);
      const nut = new THREE.CylinderGeometry(0.0095, 0.0095, 0.022, 6).rotateZ(-Math.PI / 2);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + Math.PI / 5;
        b.geometry(nut, new THREE.Matrix4().makeTranslation(xHub + 0.035, Math.cos(a) * rHub * 0.62, Math.sin(a) * rHub * 0.62));
      }
    }
    b.setColor(col.clone().multiplyScalar(0.4));
    b.geometry(new THREE.CylinderGeometry(rHub * 0.36, rHub * 0.4, 0.02, hi ? 18 : 8).rotateZ(-Math.PI / 2), new THREE.Matrix4().makeTranslation(xHub + 0.036, 0, 0));
  }
  return b.build();
}

/**
 * Brake caliper (does not spin): a curved block straddling the disc edge, with a smooth top
 * and a darker bridge. Axis X, right-hand wheel; place it at the wheel centre.
 */
export function buildCaliperGeometry(spec: WheelSpec) {
  const R = spec.R, tw = spec.width ?? 0.27, rimR = spec.rimR ?? rimRadius(R);
  const st = RIM_STYLES[spec.style ?? 0] ?? RIM_STYLES[0];
  const h = tw / 2;
  const xs = h - 0.006 - st.step, xHub = xs - st.concave, xDisc = xHub - 0.075;
  const discR = rimR * 0.84;
  const r0 = discR - 0.06, r1 = Math.min(discR + 0.018, rimR - 0.026);
  const span = 0.75; // radians
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r1, Math.PI / 2 - span / 2, Math.PI / 2 + span / 2, false);
  shape.absarc(0, 0, r0, Math.PI / 2 + span / 2, Math.PI / 2 - span / 2, true);
  shape.closePath();
  const depth = 0.065;
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 10 });
  // shape plane (x, y) -> wheel (z, y); extrusion (+z) -> towards the outer face (+x)
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
  g.applyMatrix4(new THREE.Matrix4().makeTranslation(xDisc - depth / 2, 0, 0));
  return g;
}
