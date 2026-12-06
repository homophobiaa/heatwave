import * as THREE from 'three';
import type { BodyDef, V2 } from '../Body';
import { LIGHT, stroke, spline, rrect, ellipse, type Kit } from '../Kit';
import { exhaustTip, mirrors, slats } from '../parts';
import type { AuthoredModel } from './index';

/*
 * AMW R3 Competition: a 2020s twin-turbo sports saloon (G80-class proportions).
 * 4.79 m long, 1.90 m wide, 1.43 m tall, 2.86 m wheelbase, 19/20 in wheels.
 * Signatures: tall vertical twin grilles reaching almost to the lip, slim angular headlamps with
 * L-shaped light guides, big outboard intakes split by a body-coloured bar, a domed hood, flared
 * arches with a gill behind the front wheel, a kinked rear window line, L-shaped tail lamps,
 * carbon roof and quad tips in a black diffuser.
 */

const FA = 1.537, RA = -1.32;

const body: BodyDef = {
  length: 4.794,
  top: [[2.397, 0.68], [2.386, 0.725], [2.36, 0.752], [2.3, 0.772], [2.1, 0.805], [1.6, 0.865], [1.1, 0.925], [0.7, 0.968], [0.55, 0.99],
    [0.3, 1.115], [0.0, 1.255], [-0.25, 1.36], [-0.45, 1.405], [-0.75, 1.418], [-1.05, 1.403], [-1.25, 1.365], [-1.5, 1.245], [-1.75, 1.105],
    [-1.88, 1.058], [-2.1, 1.045], [-2.3, 1.05], [-2.36, 1.045], [-2.385, 1.0], [-2.397, 0.95]],
  bottom: [[2.397, 0.26], [2.37, 0.18], [2.3, 0.155], [1.9, 0.14], [0, 0.13], [-1.9, 0.17], [-2.2, 0.2], [-2.36, 0.22], [-2.397, 0.25]],
  belt: [[2.397, 0.64], [2.36, 0.7], [2.25, 0.742], [2.0, 0.775], [1.5, 0.835], [1.0, 0.895], [0.55, 0.95], [0.3, 0.972], [-0.5, 0.988],
    [-1.4, 1.012], [-1.75, 1.03], [-2.1, 1.02], [-2.3, 1.012], [-2.397, 0.92]],
  shoulder: [[2.397, 0.56], [2.2, 0.66], [1.5, 0.745], [0.0, 0.79], [-0.9, 0.8], [-1.3, 0.77], [-2.2, 0.75], [-2.397, 0.71]],
  width: [[2.397, 0.62], [2.39, 0.74], [2.37, 0.82], [2.32, 0.875], [2.22, 0.91], [2.0, 0.932], [1.55, 0.946], [1.0, 0.928], [0.4, 0.915], [-0.5, 0.92],
    [-1.0, 0.94], [-1.32, 0.9515], [-1.8, 0.944], [-2.05, 0.93], [-2.22, 0.9], [-2.32, 0.85], [-2.375, 0.77], [-2.397, 0.66]],
  lower: [[2.397, 0.58], [2.3, 0.83], [2.0, 0.9], [-1.9, 0.9], [-2.2, 0.86], [-2.35, 0.76], [-2.397, 0.62]],
  roofW: [[2.397, 0.5], [2.3, 0.62], [2.0, 0.715], [1.2, 0.74], [0.6, 0.73], [0.3, 0.7], [0.0, 0.665], [-0.4, 0.625], [-1.0, 0.618],
    [-1.3, 0.625], [-1.6, 0.665], [-1.85, 0.72], [-2.2, 0.745], [-2.397, 0.62]],
  rail: [[2.4, 0.03], [0.7, 0.035], [0.35, 0.05], [-1.6, 0.05], [-1.9, 0.03], [-2.4, 0.03]],
  tuck: [[2.4, 0.03], [1.5, 0.045], [-0.9, 0.05], [-1.4, 0.075], [-2.0, 0.09], [-2.4, 0.085]],
  pillar: 0.075,
  rocker: 0.1,
  soft: { rocker: 0.45, shoulder: 0.22, belt: 0.12, rail: 0.35 },
  bow: { side: 0.014, upper: 0.004, glass: 0.016, top: 0.012 },
  arch: { front: FA, rear: RA, r: 0.39, rRear: 0.4, cy: 0.345 },
  windshield: [-0.4, 0.55],
  backlight: [-1.84, -1.22],
  sideGlass: [],
  res: 1,
};

/**
 * A window outline (z, y): the sill follows the belt from zf back to zb, then the given rear
 * corner points, then the top follows the roof edge from zt forward to zf.
 */
export function dlo(k: Kit, zf: number, zb: number, corner: V2[] = [], zt = zb): V2[] {
  const n = 14, top: V2[] = [], bot: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const z = zf + ((zb - zf) * i) / n;
    bot.push([z, k.b.keys(z)[5][1] - 0.02]);
    const z2 = zf + ((zt - zf) * i) / n;
    top.push([z2, k.b.keys(z2)[6][1] - 0.012]);
  }
  return [...bot, ...corner, ...top.reverse()];
}

export const G80: AuthoredModel = {
  body,
  panels: { hood: { z0: 0.62, z1: 2.27 }, trunk: { z0: -1.87, z1: -2.4 }, door: { z0: 0.64, z1: -0.34 }, engine: 'front', layout: 'I', cover: 0x2b2d31 },
  setup(k) {
    // front door glass, from the mirror sail back to the B-pillar
    const front = dlo(k, 0.42, -0.3);
    // rear door and the kinked quarter window: the rearmost corner points back and up
    const K = (z: number) => k.b.keys(z);
    const rear = dlo(k, -0.39, -1.37, [[-1.475, K(-1.42)[5][1] + 0.065]], -1.17);
    k.b.def.sideGlass = [front, rear];
  },
  build(k, hi) {
    const { body: Bd, trim: T, chrome: C, lights: Lt } = k.L;
    const black = 0x0b0c0e, gloss = 0x101114, carbon = 0x1d1f23;

    // ---------- front ----------
    // kidney grilles: tall rounded frames standing slightly proud, black slats inside
    const kid: V2[] = spline([[0.04, 0.27], [0.215, 0.27], [0.245, 0.33], [0.25, 0.6], [0.235, 0.7], [0.18, 0.722], [0.06, 0.735], [0.035, 0.7], [0.03, 0.33]], 5, true);
    k.both((proj, mir) => {
      T.setColor(0x050506);
      k.decal(T, proj, mir(kid), { off: 0.004 });
      T.setColor(gloss);
      k.ring(T, proj, mir(kid), 0.022, { off: 0.018 });
      k.wall(T, proj, mir(kid), 0.0, 0.018);
      if (hi) {
        T.setColor(0x16171a);
        for (let i = 0; i < 9; i++) {
          const y = 0.31 + i * 0.045;
          const xs = mir([[0.05, y], [0.235, y], [0.235, y + 0.012], [0.05, y + 0.012]] as V2[]);
          k.boss(T, proj, xs, 0.012);
        }
      }
    }, 'front');
    // headlamps: slim, angular, wrapping into the fender; two L-shaped light guides in each
    const lamp: V2[] = [[0.3, 0.665], [0.33, 0.705], [0.66, 0.748], [0.77, 0.735], [0.8, 0.7], [0.72, 0.66], [0.42, 0.64], [0.31, 0.64]];
    k.both((proj, mir) => {
      T.setColor(0x0c0d10);
      k.boss(T, proj, mir(lamp), 0.006);
      C.setColor(0xffffff);
      k.ring(C, proj, mir(lamp), 0.006, { off: 0.0075 });
      Lt.setColor(LIGHT.head);
      for (const [x0, x1] of [[0.37, 0.5], [0.55, 0.69]]) {
        k.decal(Lt, proj, mir(stroke([[x0, 0.705 + (x0 - 0.33) * 0.1], [x1, 0.712 + (x1 - 0.33) * 0.1], [x1 - 0.01, 0.668]], 0.012)), { off: 0.0085 });
        // projector lens under each guide
        T.setColor(0x2a2c30);
        k.decal(T, proj, mir(rrect(x0 + 0.02, 0.655, x1 - 0.035, 0.69, 0.012)), { off: 0.0078 });
      }
    }, 'front');
    // lower bumper: outboard intakes split by a body-coloured bar, an air curtain at each corner, the splitter lip
    const intake: V2[] = [[0.34, 0.23], [0.66, 0.215], [0.71, 0.26], [0.705, 0.45], [0.64, 0.5], [0.4, 0.505], [0.33, 0.44]];
    const curtain: V2[] = [[0.735, 0.28], [0.77, 0.3], [0.775, 0.46], [0.75, 0.49], [0.73, 0.45]];
    k.both((proj, mir) => {
      T.setColor(0x060607);
      k.decal(T, proj, mir(intake), { off: 0.003 });
      k.decal(T, proj, mir(curtain), { off: 0.003 });
      T.setColor(gloss);
      k.ring(T, proj, mir(intake), 0.016, { off: 0.008 });
      if (hi) { T.setColor(0x141518); slats(k, T, proj, 0.33, 0.71, 0.23, 0.5, 5, 0.012, 0.006, mir(intake)); }
      // a gloss-black fin standing in each intake
      k.boss(T, proj, mir([[0.5, 0.22], [0.52, 0.22], [0.55, 0.5], [0.53, 0.5]] as V2[]), 0.012, gloss);
      // a central lower opening under the grilles and the splitter lip
      k.decal(T, proj, mir([[0.0, 0.19], [0.28, 0.19], [0.3, 0.25], [0.0, 0.25]] as V2[]), { off: 0.003, color: 0x060607 });
      if (!k.skip.has('front')) k.boss(T, proj, mir([[0.0, 0.155], [0.8, 0.155], [0.82, 0.19], [0.0, 0.19]] as V2[]), 0.022, black);
    }, 'front');
    // hood: a raised power dome between two creases
    k.boss(Bd, 'top', spline([[0.27, 0.75], [0.3, 1.4], [0.27, 2.0], [0.2, 2.27], [-0.2, 2.27], [-0.27, 2.0], [-0.3, 1.4], [-0.27, 0.75]], 4), 0.012);
    // hood shut lines along the fender tops
    T.setColor(0x050506);
    for (const s of [1, -1]) {
      const line: V2[] = [];
      for (let z = 0.62; z <= 2.3; z += 0.08) line.push([s * (k.b.keys(z)[6][0] - 0.012), z]);
      k.decal(T, 'top', stroke(line, 0.005), { off: 0.002 });
    }

    // ---------- sides ----------
    k.both((proj) => {
      // gill behind the front wheel
      T.setColor(gloss);
      k.boss(T, proj, spline([[1.08, 0.64], [0.9, 0.645], [0.86, 0.69], [0.9, 0.73], [1.12, 0.72]], 3, true), 0.006);
      C.setColor(0xffffff);
      k.decal(C, proj, stroke([[1.06, 0.69], [0.92, 0.69]], 0.01), { off: 0.009 });
      // door shut lines: front edge, the B-pillar cut, the rear door round the arch
      T.setColor(0x050506);
      k.decal(T, proj, stroke([[0.64, 0.28], [0.66, 0.6], [0.6, 0.86], [0.5, 0.95]], 0.005), { off: 0.002 });
      k.decal(T, proj, stroke([[-0.34, 0.27], [-0.34, 0.99]], 0.005), { off: 0.002 });
      k.decal(T, proj, stroke(spline([[-1.33, 1.01], [-1.12, 0.84], [-0.96, 0.68], [-0.9, 0.5], [-0.9, 0.28]], 4), 0.005), { off: 0.002 });
      // flush handles
      for (const z of [0.05, -0.86]) k.boss(Bd, proj, rrect(z - 0.11, 0.905, z + 0.1, 0.94, 0.012), 0.01);
      // the black B-pillar and window surrounds
      T.setColor(gloss);
      k.decal(T, proj, [[-0.285, 0.98], [-0.4, 0.985], [-0.4, k.b.keys(-0.4)[6][1] - 0.004], [-0.285, k.b.keys(-0.285)[6][1] - 0.004]], { off: 0.0045 });
      // side skirt: a black blade along the rocker
      T.setColor(black);
      if (!k.skip.has('skirts')) k.boss(T, proj, [[1.05, 0.2], [-0.86, 0.2], [-0.88, 0.25], [1.08, 0.25]], 0.012);
    }, 'side');
    mirrors(k, 1.02, 1.04, 0.34, { len: 0.2, h: 0.1, w: 0.085, twin: true });

    // ---------- top ----------
    // carbon roof panel and a shark-fin aerial
    const roof: V2[] = [];
    for (let z = -0.42; z >= -1.2; z -= 0.06) roof.push([k.b.keys(z)[6][0] - 0.03, z]);
    T.setColor(carbon);
    k.decal(T, 'top', [...roof, ...roof.map(([x, z]) => [-x, z] as V2).reverse()], { off: 0.003, maxEdge: 0.12 });
    k.boss(T, 'top', spline([[0.03, -1.0], [0.035, -1.12], [0, -1.2], [-0.035, -1.12], [-0.03, -1.0]], 3, true), 0.05, black);
    // boot lid shut line and the lip spoiler
    T.setColor(0x050506);
    k.decal(T, 'top', stroke([[0.7, -1.87], [-0.7, -1.87]], 0.005), { off: 0.002 });
    if (!k.skip.has('spoiler')) k.boss(T, 'top', [[0.7, -2.29], [0.72, -2.385], [-0.72, -2.385], [-0.7, -2.29]], 0.022, carbon);

    // ---------- rear ----------
    // tail lamps: long smoked wedges, thin on the boot lid and deeper at the corner, wrapping onto
    // the fenders, each with two L-shaped light guides
    const tail: V2[] = spline([[0.3, 0.965], [0.32, 0.995], [0.62, 1.0], [0.8, 0.99], [0.88, 0.96], [0.89, 0.86], [0.8, 0.84], [0.6, 0.9], [0.34, 0.945]], 4, true);
    k.both((proj, mir) => {
      T.setColor(0x16050a);
      k.boss(T, proj, mir(tail), 0.008);
      Lt.setColor(LIGHT.tail);
      k.decal(Lt, proj, mir(stroke([[0.36, 0.975], [0.62, 0.983], [0.8, 0.975], [0.84, 0.95], [0.845, 0.875]], 0.013)), { off: 0.0095 });
      k.decal(Lt, proj, mir(stroke([[0.5, 0.945], [0.72, 0.945], [0.76, 0.93], [0.765, 0.89]], 0.009)), { off: 0.0095 });
      Lt.setColor(LIGHT.reverse);
      k.decal(Lt, proj, mir(rrect(0.6, 0.905, 0.68, 0.925, 0.006)), { off: 0.0095 });
      // bumper crease below the lamps
      T.setColor(0x0c0d0f);
      k.decal(T, proj, mir(stroke([[0.0, 0.745], [0.6, 0.75], [0.8, 0.735]], 0.006)), { off: 0.002 });
      // diffuser: a black lower third with strakes between the tip pairs and reflector slits at the corners
      T.setColor(black);
      const diff: V2[] = [[0.0, 0.22], [0.74, 0.22], [0.8, 0.27], [0.82, 0.46], [0.76, 0.49], [0.0, 0.47]];
      if (!k.skip.has('rear')) k.boss(T, proj, mir(diff), 0.012);
      if (hi && !k.skip.has('rear')) for (const x of [0.12, 0.24, 0.36]) k.boss(T, proj, mir([[x - 0.006, 0.22], [x + 0.006, 0.22], [x + 0.006, 0.4], [x - 0.006, 0.4]] as V2[]), 0.04, 0x151619);
      T.setColor(0x2a0508);
      k.boss(T, proj, mir([[0.79, 0.3], [0.805, 0.3], [0.81, 0.44], [0.795, 0.44]] as V2[]), 0.016);
    }, 'rear');
    // the lamps wrap round the corner onto each rear fender
    k.both((proj) => {
      T.setColor(0x16050a);
      const wrap: V2[] = spline([[-2.39, 0.99], [-2.3, 0.995], [-2.17, 0.975], [-2.14, 0.93], [-2.2, 0.885], [-2.39, 0.86]], 4, true);
      k.boss(T, proj, wrap, 0.008);
      Lt.setColor(LIGHT.tail);
      k.decal(Lt, proj, stroke([[-2.39, 0.965], [-2.2, 0.96], [-2.17, 0.93]], 0.012), { off: 0.0095 });
    }, 'side');
    // Leonida number plate in a recess between the lamps and the crease
    T.setColor(0x0a0a0b);
    k.boss(T, 'rear', rrect(-0.18, 0.555, 0.18, 0.725, 0.012), -0.004);
    T.setColor(0xf1f2ee);
    k.decal(T, 'rear', rrect(-0.155, 0.565, 0.155, 0.715, 0.01), { off: 0.004 });
    T.setColor(0xf08a24);
    k.decal(T, 'rear', ellipse(0, 0.64, 0.025, 0.025, 12), { off: 0.0048 });
    T.setColor(0x13613f);
    for (const [x0, x1] of [[-0.13, -0.04], [0.04, 0.13]]) k.decal(T, 'rear', rrect(x0, 0.615, x1, 0.665, 0.004), { off: 0.0048 });
    if (!k.skip.has('exhaust')) for (const sx of [1, -1]) for (const dx of [0.52, 0.66]) exhaustTip(k, sx * dx, 0.335, 0.048, 0.07, 'round', 0.048, 0x6a6d72);
    void THREE;
  },
};
