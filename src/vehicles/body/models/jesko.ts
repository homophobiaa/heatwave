import * as THREE from 'three';
import type { BodyDef, V2 } from '../Body';
import { LIGHT, stroke, spline, rrect, type Kit } from '../Kit';
import { exhaustTip, mirrors, slats } from '../parts';
import { dlo } from './g80';
import type { AuthoredModel } from './index';

/*
 * Kvist Jarl: a Swedish mid-engined hypercar (Jesko-class proportions).
 * 4.61 m long, 2.03 m wide, 1.21 m tall, 2.70 m wheelbase, 20/21 in wheels.
 * Signatures: a low, wide nose with a deep splitter and dive planes; slim pointed headlamps on
 * top of tall front fenders; louvred vents over the front wheels and twin hood vents; a narrow
 * teardrop canopy set well forward between broad hips; a huge side intake behind the door; a
 * long louvred engine cover; a swan-neck rear wing on two pylons; a mesh tail between slim
 * wrap-around lamps; one big central exhaust and a tall diffuser.
 */

const FA = 1.325, RA = -1.375;

const body: BodyDef = {
  length: 4.61,
  top: [[2.305, 0.38], [2.29, 0.48], [2.24, 0.55], [2.1, 0.62], [1.8, 0.7], [1.5, 0.76], [1.2, 0.82], [1.0, 0.875], [0.7, 1.0],
    [0.35, 1.12], [0.05, 1.18], [-0.3, 1.21], [-0.6, 1.2], [-0.9, 1.16], [-1.3, 1.08], [-1.8, 1.0], [-2.1, 0.96], [-2.24, 0.92],
    [-2.28, 0.86], [-2.305, 0.76]],
  bottom: [[2.305, 0.24], [2.25, 0.12], [2.0, 0.1], [-1.7, 0.1], [-2.0, 0.15], [-2.2, 0.22], [-2.305, 0.3]],
  belt: [[2.305, 0.36], [2.2, 0.56], [1.8, 0.68], [1.4, 0.75], [1.0, 0.8], [0.6, 0.83], [0.0, 0.86], [-0.5, 0.88], [-1.0, 0.9], [-1.5, 0.9],
    [-2.0, 0.88], [-2.25, 0.85], [-2.305, 0.72]],
  shoulder: [[2.305, 0.33], [2.1, 0.5], [1.5, 0.6], [0.5, 0.62], [-0.5, 0.66], [-1.4, 0.7], [-2.0, 0.68], [-2.305, 0.6]],
  width: [[2.305, 0.6], [2.29, 0.78], [2.2, 0.9], [2.0, 0.97], [1.6, 1.0], [1.3, 1.012], [0.9, 0.985], [0.3, 0.94], [-0.4, 0.955],
    [-1.0, 1.0], [-1.4, 1.015], [-1.9, 1.0], [-2.2, 0.96], [-2.305, 0.86]],
  lower: [[2.305, 0.6], [2.2, 0.9], [1.9, 0.96], [-1.9, 0.96], [-2.25, 0.9], [-2.305, 0.8]],
  roofW: [[2.305, 0.5], [2.2, 0.72], [1.8, 0.84], [1.3, 0.86], [0.9, 0.8], [0.5, 0.66], [0.0, 0.565], [-0.5, 0.55], [-1.0, 0.62],
    [-1.5, 0.78], [-2.0, 0.85], [-2.305, 0.7]],
  rail: [[2.31, 0.03], [0.9, 0.04], [0.5, 0.05], [-0.8, 0.05], [-1.2, 0.04], [-2.31, 0.03]],
  tuck: [[2.31, 0.03], [1.2, 0.04], [0.8, 0.12], [0.0, 0.3], [-0.6, 0.28], [-1.2, 0.15], [-1.6, 0.06], [-2.31, 0.04]],
  pillar: 0.06,
  rocker: 0.1,
  soft: { rocker: 0.3, shoulder: 0.28, belt: 0.45, rail: 0.6 },
  bow: { side: 0.012, upper: 0.01, glass: 0.025, top: 0.01 },
  arch: { front: FA, rear: RA, r: 0.39, rRear: 0.405, cy: 0.355 },
  windshield: [0.0, 1.0],
  backlight: [-1.0, -0.62],
  sideGlass: [],
};

const M = () => new THREE.Matrix4();

export const JESKO: AuthoredModel = {
  body,
  panels: { hood: { z0: 1.0, z1: 2.15 }, trunk: { z0: -1.1, z1: -1.85 }, door: { z0: 0.9, z1: -0.56, dihedral: true }, engine: 'mid', layout: 'V' },
  setup(k) {
    const K = (z: number) => k.b.keys(z);
    // teardrop door glass tapering into the hip
    k.b.def.sideGlass = [dlo(k, 0.86, -0.5, [[-0.62, K(-0.6)[6][1] - 0.05]], -0.52)];
  },
  build(k, hi) {
    const { trim: T, lights: Lt } = k.L;
    const black = 0x0a0b0d, carbon = 0x1b1d21;

    // ---------- front ----------
    const lamp: V2[] = spline([[0.56, 0.56], [0.62, 0.61], [0.8, 0.645], [0.93, 0.62], [0.95, 0.57], [0.86, 0.545], [0.66, 0.535]], 4, true);
    k.both((proj, mir) => {
      T.setColor(0x15171a);
      k.boss(T, proj, mir(lamp), 0.006);
      Lt.setColor(LIGHT.head);
      k.decal(Lt, proj, mir(stroke([[0.6, 0.565], [0.8, 0.6], [0.92, 0.585]], 0.012)), { off: 0.0085 });
      k.decal(Lt, proj, mir(stroke([[0.885, 0.555], [0.9, 0.625]], 0.01)), { off: 0.0085 });
      // the nose: a wide black intake between the fenders, a carbon splitter and dive planes
      const mouth: V2[] = spline([[0.0, 0.2], [0.5, 0.2], [0.66, 0.24], [0.7, 0.36], [0.52, 0.46], [0.0, 0.47]], 4);
      T.setColor(0x040405);
      k.decal(T, proj, mir(mouth), { off: 0.003 });
      if (hi) { T.setColor(0x15171a); slats(k, T, proj, 0, 0.66, 0.22, 0.45, 4, 0.01, 0.006, mir(mouth)); }
      if (!k.skip.has('front')) k.boss(T, proj, mir([[0.0, 0.11], [0.92, 0.11], [0.96, 0.16], [0.0, 0.17]] as V2[]), 0.04, carbon);
      // corner intakes under the lamps
      k.decal(T, proj, mir(spline([[0.74, 0.28], [0.9, 0.3], [0.94, 0.44], [0.82, 0.48], [0.73, 0.4]], 3, true)), { off: 0.003, color: 0x040405 });
    }, 'front');
    // dive planes on the front corners
    T.setColor(carbon);
    if (!k.skip.has('front')) for (const s of [1, -1]) for (const [y, w] of [[0.3, 0.12], [0.4, 0.1]]) {
      const p = k.at('side', 2.08, y).p;
      T.geometry(new THREE.BoxGeometry(w, 0.008, 0.2), M().makeTranslation(s * (p.x + w / 2 - 0.02), y, 2.08).multiply(M().makeRotationZ(s * -0.12)));
    }
    // hood: twin vents and fender louvres over the front wheels
    T.setColor(0x050506);
    for (const s of [1, -1]) {
      k.decal(T, 'top', [[s * 0.1, 1.85], [s * 0.4, 1.8], [s * 0.42, 1.45], [s * 0.12, 1.4]], { off: 0.003 });
      if (hi) for (let i = 0; i < 6; i++) {
        const z = 1.15 + i * 0.075;
        k.boss(T, 'top', [[s * 0.66, z], [s * 0.88, z], [s * 0.88, z + 0.035], [s * 0.66, z + 0.035]], -0.002, 0x050506);
      }
      else k.decal(T, 'top', [[s * 0.66, 1.15], [s * 0.88, 1.15], [s * 0.88, 1.56], [s * 0.66, 1.56]], { off: 0.003 });
    }

    // ---------- sides ----------
    k.both((proj) => {
      // the big intake behind the door, scooping into the hip
      const scoop: V2[] = spline([[-0.58, 0.42], [-0.62, 0.78], [-0.9, 0.86], [-1.18, 0.82], [-1.0, 0.56], [-0.8, 0.44]], 4, true);
      T.setColor(0x030304);
      k.decal(T, proj, scoop, { off: 0.003 });
      T.setColor(carbon);
      k.ring(T, proj, scoop, 0.02, { off: 0.006 });
      // door shut line
      T.setColor(0x050506);
      k.decal(T, proj, stroke(spline([[0.92, 0.82], [0.9, 0.5], [0.8, 0.22], [-0.55, 0.22], [-0.56, 0.6], [-0.5, 0.9]], 3), 0.007), { off: 0.002 });
      // carbon skirt
      if (!k.skip.has('skirts')) k.boss(T, proj, [[0.9, 0.11], [-0.95, 0.11], [-0.98, 0.2], [0.93, 0.2]], 0.02, carbon);
    }, 'side');
    mirrors(k, 1.02, 0.9, 0.62, { len: 0.17, h: 0.08, w: 0.07, stalk: 0.02 });

    // ---------- top ----------
    // engine cover louvres behind the rear glass
    T.setColor(0x050506);
    for (let i = 0; i < (hi ? 7 : 1); i++) {
      if (!hi) { k.decal(T, 'top', rrect(-0.32, -1.85, 0.32, -1.15, 0.03), { off: 0.003 }); break; }
      const z = -1.18 - i * 0.095;
      k.boss(T, 'top', rrect(-0.34, z - 0.04, 0.34, z, 0.01, 1), -0.002);
    }
    // swan-neck rear wing: two pylons rising from the deck and hooking over the blade
    if (!k.skip.has('spoiler')) {
      const zw = -2.08, yw = 1.33, span = 1.74, chord = 0.3;
      T.setColor(carbon);
      T.geometry(new THREE.BoxGeometry(span, 0.026, chord), M().makeTranslation(0, yw, zw).multiply(M().makeRotationX(-0.14)));
      for (const s of [1, -1]) {
        T.geometry(new THREE.BoxGeometry(0.02, 0.1, chord + 0.04), M().makeTranslation(s * span / 2, yw - 0.03, zw));
        const x = s * 0.36, yd = k.b.topY(0.36, -1.88);
        const pts = [new THREE.Vector3(x, yd, -1.88), new THREE.Vector3(x, yd + 0.2, -1.92), new THREE.Vector3(x, yw + 0.09, -2.0), new THREE.Vector3(x, yw + 0.05, -2.12), new THREE.Vector3(x, yw + 0.012, -2.14)];
        const path = new THREE.CatmullRomCurve3(pts);
        for (let i = 0; i < 6; i++) {
          const a = path.getPoint(i / 6), b = path.getPoint((i + 1) / 6), d = b.clone().sub(a);
          const m = M().lookAt(new THREE.Vector3(), d, new THREE.Vector3(1, 0, 0)).setPosition(a.clone().add(b).multiplyScalar(0.5));
          T.geometry(new THREE.BoxGeometry(0.016, 0.07, d.length() + 0.01), m);
        }
      }
    }

    // ---------- rear ----------
    k.both((proj, mir) => {
      // slim lamps wrapping the upper corners, black mesh tail between them
      Lt.setColor(LIGHT.tail);
      T.setColor(0x2a0507);
      k.boss(T, proj, mir(stroke([[0.42, 0.795], [0.82, 0.785], [0.93, 0.72], [0.935, 0.56]], 0.06)), 0.005);
      Lt.setColor(LIGHT.tail);
      k.decal(Lt, proj, mir(stroke([[0.44, 0.795], [0.82, 0.785], [0.925, 0.72], [0.93, 0.57]], 0.03)), { off: 0.008 });
      const tail: V2[] = [[0.0, 0.42], [0.82, 0.42], [0.86, 0.56], [0.84, 0.72], [0.0, 0.74]];
      T.setColor(0x060607);
      k.decal(T, proj, mir(tail), { off: 0.003 });
      if (hi) { T.setColor(0x1a1c20); slats(k, T, proj, 0, 0.84, 0.44, 0.72, 7, 0.008, 0.006, mir(tail)); }
      // tall diffuser with strakes
      T.setColor(carbon);
      if (!k.skip.has('rear')) k.boss(T, proj, mir([[0.0, 0.22], [0.86, 0.22], [0.9, 0.3], [0.88, 0.4], [0.0, 0.4]] as V2[]), 0.01);
      if (hi && !k.skip.has('rear')) for (const x of [0.2, 0.42, 0.64]) k.boss(T, proj, mir(rrect(x - 0.007, 0.23, x + 0.007, 0.39, 0.003, 1)), 0.05, carbon);
    }, 'rear');
    if (!k.skip.has('exhaust')) exhaustTip(k, 0, 0.6, 0.085, 0.08, 'oval', 0.06, 0xb8c0c8);
    // plate below the mesh
    T.setColor(0xf1f2ee);
    k.decal(T, 'rear', rrect(-0.15, 0.27, 0.15, 0.37, 0.008), { off: 0.016 });
    T.setColor(0x13613f);
    for (const [x0, x1] of [[-0.12, -0.035], [0.035, 0.12]]) k.decal(T, 'rear', rrect(x0, 0.3, x1, 0.34, 0.004), { off: 0.017 });
  },
};
