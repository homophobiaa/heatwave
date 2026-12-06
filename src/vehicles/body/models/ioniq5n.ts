import * as THREE from 'three';
import type { BodyDef, Proj, V2 } from '../Body';
import { LIGHT, stroke, spline, rrect, type Kit } from '../Kit';
import type { GeoBuilder } from '../../../utils/GeoBuilder';
import { mirrors, slats } from '../parts';
import { dlo } from './g80';
import type { AuthoredModel } from './index';

/*
 * Hanseo Pulse 5 N: an electric performance hatch (Ioniq 5 N-class proportions).
 * 4.72 m long, 1.94 m wide, 1.59 m tall, 3.0 m wheelbase, 21 in wheels.
 * Signatures: a boxy, upright one-box shape with a long flat roof; a clamshell hood whose
 * parting line runs along the whole flank; square "pixel" lamps front and rear in black bands;
 * a diagonal crease rising across the doors; a tall rear quarter that kicks up at the C-pillar;
 * a near-vertical tailgate under a roof wing; red pinstripes on the splitter, skirts and
 * diffuser, and a triangular brake lamp in the diffuser.
 */

const FA = 1.4675, RA = -1.5325;

const body: BodyDef = {
  length: 4.715,
  top: [[2.3575, 0.6], [2.35, 0.72], [2.33, 0.79], [2.28, 0.83], [2.1, 0.86], [1.6, 0.915], [1.1, 0.965], [0.85, 1.0], [0.55, 1.17],
    [0.2, 1.36], [-0.1, 1.5], [-0.3, 1.555], [-0.6, 1.572], [-1.2, 1.568], [-1.7, 1.555], [-1.95, 1.535], [-2.05, 1.49], [-2.15, 1.3],
    [-2.22, 1.13], [-2.28, 1.075], [-2.335, 1.03], [-2.3575, 0.94]],
  bottom: [[2.3575, 0.3], [2.33, 0.2], [2.2, 0.16], [0, 0.14], [-2.1, 0.18], [-2.3, 0.24], [-2.3575, 0.3]],
  belt: [[2.3575, 0.7], [2.3, 0.8], [2.1, 0.84], [1.5, 0.9], [1.0, 0.96], [0.8, 0.99], [0.4, 1.02], [-1.0, 1.03], [-1.9, 1.04], [-2.15, 1.05],
    [-2.3, 1.02], [-2.3575, 0.92]],
  shoulder: [[2.3575, 0.62], [2.2, 0.74], [1.5, 0.8], [0, 0.83], [-1.5, 0.85], [-2.2, 0.85], [-2.3575, 0.8]],
  width: [[2.3575, 0.7], [2.35, 0.82], [2.32, 0.9], [2.25, 0.94], [2.0, 0.962], [1.5, 0.97], [1.05, 0.955], [0, 0.945], [-1.0, 0.952],
    [-1.55, 0.97], [-2.0, 0.965], [-2.25, 0.945], [-2.33, 0.9], [-2.3575, 0.8]],
  lower: [[2.3575, 0.66], [2.3, 0.88], [2.1, 0.93], [-2.1, 0.93], [-2.3, 0.88], [-2.3575, 0.74]],
  roofW: [[2.3575, 0.6], [2.3, 0.72], [2.0, 0.8], [1.2, 0.82], [0.8, 0.8], [0.3, 0.735], [-0.3, 0.69], [-1.0, 0.682], [-1.8, 0.69],
    [-2.1, 0.725], [-2.3, 0.76], [-2.3575, 0.66]],
  rail: [[2.36, 0.03], [0.85, 0.03], [0.5, 0.04], [-1.95, 0.04], [-2.1, 0.03], [-2.36, 0.03]],
  tuck: [[2.36, 0.04], [1.0, 0.045], [0.0, 0.06], [-2.0, 0.065], [-2.36, 0.06]],
  pillar: 0.08,
  rocker: 0.1,
  soft: { rocker: 0.3, shoulder: 0.3, belt: 0.12, rail: 0.3 },
  bow: { side: 0.01, upper: 0.004, glass: 0.012, top: 0.008 },
  arch: { front: FA, rear: RA, r: 0.415, cy: 0.37 },
  windshield: [-0.28, 0.85],
  backlight: [-2.2, -1.99],
  sideGlass: [],
};

/** a grid of square lamp pixels inside a box (u0, v0)-(u1, v1) */
function pixels(k: Kit, B: GeoBuilder, proj: Proj, mir: (p: V2[]) => V2[], u0: number, v0: number, u1: number, v1: number, cols: number, rows: number, off: number) {
  const du = (u1 - u0) / cols, dv = (v1 - v0) / rows, s = Math.min(du, dv) * 0.36;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const cu = u0 + du * (i + 0.5), cv = v0 + dv * (j + 0.5);
    k.decal(B, proj, mir(rrect(cu - s, cv - s, cu + s, cv + s, s * 0.25, 1)), { off, maxEdge: 0.3 });
  }
}

const M = () => new THREE.Matrix4();

export const IONIQ5N: AuthoredModel = {
  body,
  panels: { hood: { z0: 0.8, z1: 2.3, sides: true }, trunk: { z0: -1.98, z1: -2.36, hatch: { yMin: 0.62 } }, door: { z0: 0.68, z1: -0.32 }, engine: 'ev' },
  setup(k) {
    const K = (z: number) => k.b.keys(z);
    const front = dlo(k, 0.66, -0.28);
    const rear = dlo(k, -0.36, -1.24);
    // fixed quarter glass: its rear edge kicks up toward the roof wing
    const quarter = dlo(k, -1.31, -1.78, [[-1.9, K(-1.86)[6][1] - 0.06]], -1.84);
    k.b.def.sideGlass = [front, rear, quarter];
  },
  build(k, hi) {
    const { body: Bd, trim: T, lights: Lt } = k.L;
    const black = 0x0b0c0e, gloss = 0x0e0f12, red = 0xc0161c;

    // ---------- front ----------
    k.both((proj, mir) => {
      // gloss black band under the clamshell lip, carrying the pixel lamps at its ends
      T.setColor(gloss);
      k.boss(T, proj, mir(rrect(0.0, 0.705, 0.87, 0.79, 0.012)), 0.004, undefined, { maxEdge: 0.1 });
      T.setColor(0x1d2024);
      k.boss(T, proj, mir(rrect(0.53, 0.698, 0.875, 0.797, 0.01)), 0.008);
      Lt.setColor(LIGHT.head);
      if (hi) pixels(k, Lt, proj, mir, 0.56, 0.712, 0.85, 0.783, 9, 2, 0.0095);
      else k.decal(Lt, proj, mir(rrect(0.57, 0.72, 0.84, 0.775, 0.004)), { off: 0.0095 });
      // lower grille: a wide trapezoid with a pixel mesh, flanked by air curtains
      const grille: V2[] = [[0.0, 0.25], [0.58, 0.25], [0.64, 0.3], [0.6, 0.5], [0.0, 0.5]];
      T.setColor(0x050506);
      k.decal(T, proj, mir(grille), { off: 0.003 });
      if (hi) { T.setColor(0x1a1c20); slats(k, T, proj, 0, 0.6, 0.27, 0.49, 5, 0.012, 0.006, mir(grille)); }
      k.decal(T, proj, mir([[0.72, 0.3], [0.84, 0.3], [0.86, 0.56], [0.75, 0.56]] as V2[]), { off: 0.003, color: 0x050506 });
      // bumper lamps: small pixel groups by the curtains
      Lt.setColor(LIGHT.head);
      if (hi) pixels(k, Lt, proj, mir, 0.66, 0.53, 0.78, 0.585, 4, 1, 0.006);
      // carbon splitter with the red pinstripe
      if (!k.skip.has('front')) {
        k.boss(T, proj, mir([[0.0, 0.17], [0.8, 0.17], [0.84, 0.21], [0.0, 0.215]] as V2[]), 0.03, 0x1c1e22);
        T.setColor(red);
        k.decal(T, proj, mir(stroke([[0.0, 0.222], [0.82, 0.222]], 0.008)), { off: 0.031 });
      }
    }, 'front');

    // ---------- sides ----------
    k.both((proj) => {
      T.setColor(0x050506);
      // clamshell parting line along the flank, from the nose to the A-pillar
      k.decal(T, proj, stroke(spline([[2.24, 0.8], [1.6, 0.875], [1.0, 0.94], [0.72, 0.975]], 3), 0.007), { off: 0.002 });
      // door shut lines
      k.decal(T, proj, stroke([[0.68, 0.99], [0.62, 0.6], [0.66, 0.26]], 0.007), { off: 0.002 });
      k.decal(T, proj, stroke([[-0.32, 1.04], [-0.33, 0.6], [-0.31, 0.26]], 0.007), { off: 0.002 });
      k.decal(T, proj, stroke(spline([[-1.27, 1.04], [-1.3, 0.75], [-1.12, 0.5], [-0.98, 0.26]], 3), 0.007), { off: 0.002 });
      // the diagonal crease rising across both doors toward the rear arch
      k.boss(Bd, proj, stroke([[0.55, 0.42], [-0.3, 0.55], [-1.05, 0.66]], 0.035), 0.005);
      // flush pop-out handles
      for (const z of [0.15, -0.85]) k.boss(T, proj, rrect(z - 0.11, 0.955, z + 0.09, 0.975, 0.008), 0.004, 0x2a2c30);
      // black skirt with a red stripe
      if (!k.skip.has('skirts')) {
        k.boss(T, proj, [[1.0, 0.17], [-1.05, 0.17], [-1.07, 0.27], [1.02, 0.27]], 0.014, black, { maxEdge: 0.12 });
        T.setColor(red);
        k.decal(T, proj, stroke([[0.95, 0.2], [-1.0, 0.2]], 0.008), { off: 0.015 });
      }
    }, 'side');
    mirrors(k, 1.04, 1.09, 0.63, { len: 0.2, h: 0.11, w: 0.085 });

    // ---------- top ----------
    // gloss black roof panel
    const roof: V2[] = [];
    for (let z = -0.3; z >= -1.95; z -= 0.08) roof.push([k.b.keys(z)[6][0] - 0.025, z]);
    T.setColor(gloss);
    k.decal(T, 'top', [...roof, ...roof.map(([x, z]) => [-x, z] as V2).reverse()], { off: 0.003, maxEdge: 0.16 });
    // hood shut line where the clamshell meets the cowl
    T.setColor(0x050506);
    k.decal(T, 'top', stroke([[0.78, 0.8], [-0.78, 0.8]], 0.007), { off: 0.002 });
    // roof wing: a flat blade with end plates, overhanging the tailgate
    if (!k.skip.has('spoiler')) {
      const z0 = -1.92, len = 0.27, y = k.b.topY(0, -1.95) + 0.015;
      T.setColor(gloss);
      T.geometry(new THREE.BoxGeometry(1.42, 0.022, len), M().makeTranslation(0, y, z0 - len / 2).multiply(M().makeRotationX(-0.12)));
      T.setColor(red);
      T.geometry(new THREE.BoxGeometry(1.2, 0.006, 0.012), M().makeTranslation(0, y - 0.03, z0 - len + 0.006).multiply(M().makeRotationX(-0.12)));
    }

    // ---------- rear ----------
    k.both((proj, mir) => {
      // full-width black band under the rear glass, pixel tail lamps at its ends
      T.setColor(gloss);
      k.boss(T, proj, mir(rrect(0.0, 0.88, 0.83, 1.02, 0.012)), 0.006, undefined, { maxEdge: 0.1 });
      T.setColor(0x2a0507);
      k.boss(T, proj, mir(rrect(0.5, 0.875, 0.845, 1.025, 0.01)), 0.009);
      Lt.setColor(LIGHT.tail);
      if (hi) pixels(k, Lt, proj, mir, 0.53, 0.895, 0.82, 1.01, 8, 3, 0.0105);
      else k.decal(Lt, proj, mir(rrect(0.54, 0.9, 0.81, 1.0, 0.004)), { off: 0.0105 });
      // lower bumper: black diffuser with strakes and a red stripe, reflectors at the corners
      T.setColor(black);
      if (!k.skip.has('rear')) {
        k.boss(T, proj, mir([[0.0, 0.19], [0.78, 0.19], [0.84, 0.24], [0.82, 0.4], [0.0, 0.4]] as V2[]), 0.012);
        if (hi) for (const x of [0.18, 0.36, 0.54]) k.boss(T, proj, mir(rrect(x - 0.007, 0.2, x + 0.007, 0.34, 0.003, 1)), 0.05, 0x16171a);
        T.setColor(red);
        k.decal(T, proj, mir(stroke([[0.0, 0.405], [0.8, 0.405]], 0.008)), { off: 0.013 });
      }
      Lt.setColor(LIGHT.tail);
      k.decal(Lt, proj, mir(rrect(0.66, 0.45, 0.8, 0.475, 0.006)), { off: 0.004 });
      // tailgate: the V crease from the lamp band down to the plate
      T.setColor(0x0c0d0f);
      k.decal(T, proj, mir(stroke([[0.0, 0.62], [0.5, 0.75], [0.86, 0.76]], 0.006)), { off: 0.002 });
    }, 'rear');
    // triangular brake lamp in the diffuser
    Lt.setColor(LIGHT.tail);
    if (!k.skip.has('rear')) k.decal(Lt, 'rear', [[-0.06, 0.33], [0.06, 0.33], [0, 0.25]], { off: 0.014 });
    // number plate on the tailgate
    T.setColor(0x0a0a0b);
    k.boss(T, 'rear', rrect(-0.18, 0.47, 0.18, 0.61, 0.012), -0.004);
    T.setColor(0xf1f2ee);
    k.decal(T, 'rear', rrect(-0.155, 0.48, 0.155, 0.6, 0.01), { off: 0.004 });
    T.setColor(0xf08a24);
    k.decal(T, 'rear', [[-0.02, 0.52], [0.02, 0.52], [0.02, 0.56], [-0.02, 0.56]], { off: 0.0048 });
    T.setColor(0x13613f);
    for (const [x0, x1] of [[-0.13, -0.04], [0.04, 0.13]]) k.decal(T, 'rear', rrect(x0, 0.518, x1, 0.562, 0.004), { off: 0.0048 });
  },
};
