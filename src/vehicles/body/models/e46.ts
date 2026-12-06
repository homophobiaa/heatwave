import type { BodyDef, V2 } from '../Body';
import { LIGHT, stroke, spline, rrect, ellipse, type Kit } from '../Kit';
import { exhaustTip, mirrors, slats } from '../parts';
import { dlo } from './g80';
import type { AuthoredModel } from './index';

/*
 * AMW R3 Coupé '03: an early-2000s lightweight sports coupé (E46 CSL-class proportions).
 * 4.49 m long, 1.78 m wide, 1.37 m tall, 2.73 m wheelbase, 18 in wheels.
 * Signatures: soft, rounded surfacing; a pointed nose with small chrome-framed twin grilles at its
 * tip; twin round lamps with light rings under one clear cover; a power-dome hood; flared arches
 * front and rear with a chrome gill; a pillarless side glass with a kinked rear quarter; a carbon
 * roof; an upswept ducktail boot lid; L tail lamps; one off-centre round intake in the bumper.
 */

const FA = 1.456, RA = -1.275;

const body: BodyDef = {
  length: 4.492,
  top: [[2.246, 0.55], [2.236, 0.615], [2.2, 0.668], [2.1, 0.7], [1.6, 0.77], [1.0, 0.85], [0.6, 0.905], [0.5, 0.93], [0.2, 1.07], [0.0, 1.16],
    [-0.25, 1.27], [-0.45, 1.335], [-0.7, 1.362], [-0.95, 1.35], [-1.15, 1.3], [-1.4, 1.18], [-1.62, 1.045], [-1.75, 1.008], [-2.0, 1.0],
    [-2.17, 1.02], [-2.215, 1.03], [-2.236, 0.985], [-2.246, 0.9]],
  bottom: [[2.246, 0.3], [2.22, 0.2], [2.1, 0.17], [0, 0.15], [-1.9, 0.18], [-2.15, 0.22], [-2.246, 0.29]],
  belt: [[2.246, 0.52], [2.2, 0.635], [2.0, 0.69], [1.5, 0.76], [1.0, 0.83], [0.5, 0.885], [0.2, 0.902], [-0.6, 0.92], [-1.3, 0.95], [-1.65, 0.97],
    [-2.0, 0.975], [-2.17, 0.99], [-2.246, 0.86]],
  shoulder: [[2.246, 0.47], [2.1, 0.6], [1.5, 0.675], [0.0, 0.725], [-1.0, 0.735], [-1.8, 0.74], [-2.246, 0.68]],
  width: [[2.246, 0.42], [2.238, 0.58], [2.21, 0.7], [2.14, 0.79], [2.0, 0.85], [1.75, 0.885], [1.45, 0.892], [1.1, 0.866], [0.3, 0.85],
    [-0.7, 0.856], [-1.0, 0.884], [-1.3, 0.892], [-1.65, 0.884], [-1.85, 0.865], [-2.0, 0.84], [-2.14, 0.79], [-2.215, 0.71], [-2.246, 0.56]],
  lower: [[2.246, 0.4], [2.15, 0.72], [1.9, 0.83], [-1.9, 0.83], [-2.15, 0.74], [-2.246, 0.52]],
  roofW: [[2.246, 0.3], [2.2, 0.5], [2.0, 0.65], [1.2, 0.695], [0.55, 0.68], [0.2, 0.638], [-0.3, 0.585], [-0.9, 0.575], [-1.3, 0.6],
    [-1.65, 0.665], [-2.0, 0.705], [-2.246, 0.52]],
  rail: [[2.25, 0.03], [0.6, 0.032], [0.3, 0.055], [-1.55, 0.055], [-1.8, 0.03], [-2.25, 0.03]],
  tuck: [[2.25, 0.035], [1.5, 0.04], [-0.8, 0.045], [-1.6, 0.065], [-2.25, 0.07]],
  pillar: 0.07,
  rocker: 0.1,
  soft: { rocker: 0.45, shoulder: 0.22, belt: 0.18, rail: 0.55 },
  bow: { side: 0.018, upper: 0.006, glass: 0.02, top: 0.014 },
  arch: { front: FA, rear: RA, r: 0.385, cy: 0.33 },
  windshield: [-0.4, 0.5],
  backlight: [-1.72, -1.1],
  sideGlass: [],
};

export const E46: AuthoredModel = {
  body,
  panels: { hood: { z0: 0.55, z1: 2.17 }, trunk: { z0: -1.75, z1: -2.25 }, door: { z0: 0.62, z1: -0.8 }, engine: 'front', layout: 'I', cover: 0x8a1c1c },
  setup(k) {
    const K = (z: number) => k.b.keys(z);
    // frameless door glass, a slim black divider, then the kinked rear quarter
    const door = dlo(k, 0.4, -0.72);
    const quarter = dlo(k, -0.79, -1.33, [[-1.43, K(-1.38)[5][1] + 0.06]], -1.12);
    k.b.def.sideGlass = [door, quarter];
  },
  build(k, hi) {
    const { body: Bd, trim: T, chrome: C, lights: Lt } = k.L;
    const black = 0x0b0c0e, carbon = 0x1c1e22;

    // ---------- front ----------
    // twin grilles at the tip of the nose: chrome frames, black vertical slats
    const kid: V2[] = spline([[0.03, 0.52], [0.15, 0.515], [0.19, 0.54], [0.2, 0.6], [0.18, 0.645], [0.06, 0.655], [0.03, 0.63], [0.025, 0.55]], 5, true);
    k.both((proj, mir) => {
      T.setColor(0x060607);
      k.decal(T, proj, mir(kid), { off: 0.004 });
      if (hi) for (let i = 0; i < 6; i++) {
        const x = 0.045 + i * 0.026;
        k.boss(T, proj, mir([[x, 0.52], [x + 0.008, 0.52], [x + 0.008, 0.65], [x, 0.65]] as V2[]), 0.008, 0x1a1b1e);
      }
      C.setColor(0xffffff);
      k.ring(C, proj, mir(kid), 0.016, { off: 0.016 });
      k.wall(C, proj, mir(kid), 0.0, 0.016);
    }, 'front');
    // headlamps: one clear cover over two round lamps, each with a light ring
    const lamp: V2[] = spline([[0.23, 0.6], [0.25, 0.66], [0.45, 0.685], [0.66, 0.68], [0.75, 0.655], [0.76, 0.6], [0.7, 0.57], [0.45, 0.565], [0.26, 0.57]], 4, true);
    k.both((proj, mir) => {
      T.setColor(0x2b2e33);
      k.boss(T, proj, mir(lamp), 0.006);
      C.setColor(0xffffff);
      k.ring(C, proj, mir(lamp), 0.008, { off: 0.0075 });
      for (const [cx, r] of [[0.345, 0.05], [0.54, 0.054]] as [number, number][]) {
        T.setColor(0x9aa0a8);
        k.decal(T, proj, mir(ellipse(cx, 0.623, r, r * 0.95, 24)), { off: 0.0078 });
        Lt.setColor(LIGHT.head);
        k.ring(Lt, proj, mir(ellipse(cx, 0.623, r * 0.9, r * 0.86, 24)), 0.008, { off: 0.0085 });
        T.setColor(0x15171a);
        k.decal(T, proj, mir(ellipse(cx, 0.623, r * 0.5, r * 0.48, 16)), { off: 0.0088 });
      }
      // clear indicator lens at the outer end
      Lt.setColor(LIGHT.indicator);
      k.decal(Lt, proj, mir(rrect(0.65, 0.585, 0.73, 0.605, 0.008)), { off: 0.0082 });
    }, 'front');
    // bumper: a wide central intake with mesh, a carbon splitter, and the CSL's single round
    // "nostril" intake on the driver's side
    const mouth: V2[] = spline([[0.0, 0.235], [0.33, 0.235], [0.39, 0.27], [0.36, 0.41], [0.26, 0.44], [0.0, 0.44]], 4);
    k.both((proj, mir) => {
      T.setColor(0x050506);
      k.decal(T, proj, mir(mouth), { off: 0.003 });
      if (hi) { T.setColor(0x16171a); slats(k, T, proj, 0.0, 0.38, 0.25, 0.43, 6, 0.009, 0.005, mir(mouth)); }
      if (!k.skip.has('front')) k.boss(T, proj, mir([[0.0, 0.17], [0.72, 0.17], [0.76, 0.2], [0.0, 0.21]] as V2[]), 0.025, carbon);
      // outer brake ducts
      k.decal(T, proj, mir(spline([[0.56, 0.27], [0.7, 0.26], [0.74, 0.3], [0.72, 0.36], [0.58, 0.37], [0.54, 0.32]], 3, true)), { off: 0.003, color: 0x050506 });
    }, 'front');
    T.setColor(0x050506);
    k.decal(T, 'front', ellipse(-0.6, 0.41, 0.07, 0.07, 22), { off: 0.003 });
    T.setColor(0x16171a);
    k.ring(T, 'front', ellipse(-0.6, 0.41, 0.07, 0.07, 22), 0.012, { off: 0.008 });
    // hood: the power dome
    k.boss(Bd, 'top', spline([[0.17, 0.62], [0.22, 1.2], [0.2, 1.75], [0.12, 2.05], [-0.12, 2.05], [-0.2, 1.75], [-0.22, 1.2], [-0.17, 0.62]], 4), 0.016);
    T.setColor(0x050506);
    for (const s of [1, -1]) {
      const line: V2[] = [];
      for (let z = 0.55; z <= 2.15; z += 0.08) line.push([s * (k.b.keys(z)[6][0] - 0.01), z]);
      k.decal(T, 'top', stroke(line, 0.007), { off: 0.002 });
    }

    // ---------- sides ----------
    k.both((proj) => {
      // chrome gill behind the front wheel
      T.setColor(0x0a0a0b);
      const gill: V2[] = rrect(0.93, 0.585, 1.11, 0.665, 0.02);
      k.boss(T, proj, gill, -0.002);
      C.setColor(0xffffff);
      k.ring(C, proj, gill, 0.008, { off: 0.006 });
      if (hi) for (const y of [0.607, 0.625, 0.643]) k.decal(C, proj, stroke([[0.95, y], [1.09, y]], 0.006), { off: 0.006 });
      // door shut lines and the flush handle
      T.setColor(0x050506);
      k.decal(T, proj, stroke([[0.62, 0.27], [0.64, 0.6], [0.58, 0.82], [0.47, 0.89]], 0.007), { off: 0.002 });
      k.decal(T, proj, stroke(spline([[-0.8, 0.93], [-0.8, 0.6], [-0.78, 0.27]], 3), 0.007), { off: 0.002 });
      k.boss(Bd, proj, rrect(-0.6, 0.865, -0.43, 0.895, 0.012), 0.01);
      // the black divider between door glass and rear quarter
      T.setColor(0x0a0a0b);
      k.decal(T, proj, [[-0.715, 0.915], [-0.795, 0.92], [-0.795, k.b.keys(-0.795)[6][1] - 0.004], [-0.715, k.b.keys(-0.715)[6][1] - 0.004]], { off: 0.0045 });
      // side skirt with a black lower edge
      T.setColor(black);
      if (!k.skip.has('skirts')) k.boss(T, proj, [[1.03, 0.19], [-0.84, 0.19], [-0.86, 0.225], [1.05, 0.225]], 0.01);
    }, 'side');
    mirrors(k, 0.97, 0.98, 0.33, { len: 0.19, h: 0.095, w: 0.08, painted: true, twin: true });

    // ---------- top ----------
    // carbon roof panel
    const roof: V2[] = [];
    for (let z = -0.42; z >= -1.08; z -= 0.06) roof.push([k.b.keys(z)[6][0] - 0.03, z]);
    T.setColor(carbon);
    k.decal(T, 'top', [...roof, ...roof.map(([x, z]) => [-x, z] as V2).reverse()], { off: 0.003, maxEdge: 0.12 });
    // boot lid shut line; the ducktail is in the body's top line
    T.setColor(0x050506);
    k.decal(T, 'top', stroke([[0.66, -1.75], [-0.66, -1.75]], 0.007), { off: 0.002 });

    // ---------- rear ----------
    const tail: V2[] = spline([[0.27, 0.885], [0.28, 0.968], [0.55, 0.988], [0.78, 0.982], [0.875, 0.95], [0.885, 0.85], [0.8, 0.82], [0.62, 0.845], [0.29, 0.855]], 4, true);
    k.both((proj, mir) => {
      T.setColor(0x3a0508);
      k.boss(T, proj, mir(tail), 0.008);
      Lt.setColor(LIGHT.tail);
      k.decal(Lt, proj, mir(stroke([[0.33, 0.948], [0.77, 0.958], [0.84, 0.935], [0.85, 0.85]], 0.024)), { off: 0.0095 });
      k.decal(Lt, proj, mir(stroke([[0.62, 0.9], [0.79, 0.9]], 0.014)), { off: 0.0095 });
      Lt.setColor(LIGHT.reverse);
      k.decal(Lt, proj, mir(rrect(0.36, 0.875, 0.55, 0.905, 0.008)), { off: 0.0095 });
      // lower valance in black, reflectors at the corners
      T.setColor(black);
      if (!k.skip.has('rear')) k.boss(T, proj, mir([[0.0, 0.2], [0.7, 0.2], [0.76, 0.25], [0.74, 0.37], [0.0, 0.37]] as V2[]), 0.01);
      Lt.setColor(LIGHT.tail);
      k.decal(Lt, proj, mir(rrect(0.68, 0.43, 0.8, 0.45, 0.006)), { off: 0.004 });
      // bumper crease
      T.setColor(0x0c0d0f);
      k.decal(T, proj, mir(stroke([[0.0, 0.6], [0.7, 0.6], [0.8, 0.58]], 0.005)), { off: 0.002 });
    }, 'rear');
    // number plate on the boot lid with a chrome handle strip above
    T.setColor(0x0a0a0b);
    k.boss(T, 'rear', rrect(-0.18, 0.7, 0.18, 0.86, 0.012), -0.004);
    T.setColor(0xf1f2ee);
    k.decal(T, 'rear', rrect(-0.155, 0.71, 0.155, 0.85, 0.01), { off: 0.004 });
    T.setColor(0xf08a24);
    k.decal(T, 'rear', ellipse(0, 0.78, 0.022, 0.022, 12), { off: 0.0048 });
    T.setColor(0x13613f);
    for (const [x0, x1] of [[-0.13, -0.04], [0.04, 0.13]]) k.decal(T, 'rear', rrect(x0, 0.758, x1, 0.802, 0.004), { off: 0.0048 });
    C.setColor(0xffffff);
    k.decal(C, 'rear', rrect(-0.2, 0.875, 0.2, 0.89, 0.006), { off: 0.006 });
    if (!k.skip.has('exhaust')) for (const sx of [1, -1]) for (const dx of [0.5, 0.6]) exhaustTip(k, sx * dx, 0.29, 0.043, 0.07);
  },
};
