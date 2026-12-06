import type { BodyShape, V2 } from './Body';
import { LIGHT, stroke, spline, rrect, ellipse, type Kit } from './Kit';
import { mirrors, slats } from './parts';
import { glassPlan, type GenShape } from './gen';
import { buildAero, type AeroFrame } from '../aero';
import type { CarShape } from '../CarModel';
import type { CarStyle } from '../CarDetails';
import { STOCK_MODS } from '../CarMods';

/**
 * Exterior features for generated bodies: headlamps and light signatures, grilles and intakes,
 * tail lamps, shut lines, handles, mirrors, trim, roof and deck details, and the stock aero
 * (through the shared aero builder, so garage parts replace it the same way as on every car).
 * A car's Look picks and tunes them; its `extra` hook adds what only that car has.
 */

export interface Look {
  head: 'slim' | 'round' | 'quad' | 'strip' | 'block';
  /** daytime light guide inside the headlamp */
  drl?: 'line' | 'L' | 'C' | 'dots' | 'none';
  front: CarStyle['front'];
  rear: CarStyle['rear'];
  /** light guide inside the tail lamps */
  tail?: 'line' | 'C' | 'L' | 'blocks';
  /** lamp size scale (1 = typical) */
  lampScale?: number;
  /** grille width and height scale */
  grilleW?: number; grilleH?: number;
  /** lower intake shape under the grille */
  lower?: 'wide' | 'triple' | 'slot' | 'none';
  hoodVents?: boolean; sideVent?: boolean; rails?: boolean; sunroof?: boolean; cladding?: boolean;
  /** chrome window line and handles */
  chrome?: boolean;
  /** contrast roof (black) */
  blackRoof?: boolean;
  /** body-coloured or black mirrors */
  mirrorBlack?: boolean;
  /** engine cover colour in the bay */
  cover?: number;
  /** anything only this car has */
  extra?: (k: Kit, c: Ctx, hi: boolean) => void;
}

export interface Ctx {
  S: CarShape; g: GenShape; st: CarStyle; doors: 2 | 4;
  hl: number; W: number; Wr: number; N: number; T: number; gc: number;
  plan: ReturnType<typeof glassPlan>;
}

const BLACK = 0x0b0c0e, GLOSS = 0x101114, MESH = 0x16171a, HOLE = 0x050506, SEAM = 0x050506;

/** the aero frame of an authored or generated body */
export function bodyFrame(b: BodyShape, S: CarShape): AeroFrame {
  const hl = b.hl;
  return {
    W: 2 * Math.max(b.keys(S.frontAxle)[3][0], b.keys(0)[3][0], b.keys(S.rearAxle)[3][0]), hl,
    yF0: b.keys(hl - 0.12)[0][1], yR0: b.keys(-hl + 0.12)[0][1],
    frontAxle: S.frontAxle, rearAxle: S.rearAxle, wheelR: S.wheelR, track: S.track, sill: b.keys(0)[2][1],
    endZ: (x, y, dir) => b.endZ(x, y, dir), topY: (z) => b.topY(0, z), rockerX: (z) => b.keys(z)[2][0], twin: true,
  };
}

export function dress(k: Kit, c: Ctx, L: Look, hi: boolean) {
  front(k, c, L, hi);
  sides(k, c, L, hi);
  top(k, c, L, hi);
  rear(k, c, L, hi);
  aero(k, c);
  L.extra?.(k, c, hi);
}

// ---------- front ----------
function front(k: Kit, c: Ctx, L: Look, hi: boolean) {
  const { trim: T, chrome: C, lights: Lt } = k.L;
  const W = c.W, N = c.N, gc = c.gc, s = L.lampScale ?? 1;
  const lampTop = N - 0.015, lampY = N - 0.07 * s;
  const bright = c.st.brightTrim || L.chrome;
  // ---- headlamps ----
  k.both((proj, mir) => {
    if (L.head === 'round' || L.head === 'quad') {
      const cs = L.head === 'quad' ? [[W * 0.56, 0.062 * s], [W * 0.79, 0.062 * s]] : [[W * 0.73, 0.085 * s]];
      for (const [x, r] of cs) {
        T.setColor(0x0c0d10);
        k.boss(T, proj, mir(ellipse(x, lampY, r + 0.012, r + 0.012, 20)), 0.006);
        C.setColor(0xffffff);
        k.ring(C, proj, mir(ellipse(x, lampY, r + 0.012, r + 0.012, 20)), 0.012, { off: 0.0075 });
        Lt.setColor(LIGHT.head);
        k.decal(Lt, proj, mir(ellipse(x, lampY, r * 0.55, r * 0.55, 14)), { off: 0.0085 });
      }
      Lt.setColor(LIGHT.indicator);
      k.decal(Lt, proj, mir(rrect(W * 0.66, N - 0.2, W * 0.8, N - 0.17, 0.008)), { off: 0.004 });
      return;
    }
    let lamp: V2[];
    if (L.head === 'strip') {
      // a thin light line under the hood edge; the main lamps sit low in the bumper
      Lt.setColor(LIGHT.head);
      k.decal(Lt, proj, mir(stroke([[W * 0.06, lampTop - 0.02], [W * 0.6, lampTop - 0.025], [W * 0.88, lampTop - 0.05]], 0.016)), { off: 0.005 });
      lamp = rrect(W * 0.6, N - 0.26, W * 0.86, N - 0.17, 0.02);
    } else if (L.head === 'block') {
      lamp = rrect(W * 0.48, N - 0.13 * s, W * 0.9, lampTop, 0.012);
    } else {
      lamp = [[W * 0.4, lampTop - 0.035 * s], [W * 0.5, lampTop], [W * 0.84, lampTop - 0.012], [W * 0.92, lampTop - 0.055 * s], [W * 0.82, lampTop - 0.1 * s], [W * 0.47, lampTop - 0.075 * s]];
    }
    T.setColor(0x0c0d10);
    k.boss(T, proj, mir(lamp), 0.006);
    if (bright) { C.setColor(0xffffff); k.ring(C, proj, mir(lamp), 0.006, { off: 0.0075 }); }
    // projectors and the light signature
    const y0 = L.head === 'strip' ? N - 0.215 : lampTop - 0.055 * s;
    T.setColor(0x2a2c30);
    for (const x of L.head === 'block' ? [0.6, 0.78] : [0.62, 0.76]) k.decal(T, proj, mir(ellipse(W * x, y0, 0.028 * s, 0.024 * s, 12)), { off: 0.0078 });
    Lt.setColor(LIGHT.head);
    for (const x of L.head === 'block' ? [0.6, 0.78] : [0.62, 0.76]) k.decal(Lt, proj, mir(ellipse(W * x, y0, 0.014 * s, 0.012 * s, 10)), { off: 0.0085 });
    const d = L.drl ?? 'line';
    if (L.head !== 'strip' && d !== 'none') {
      const yt = lampTop - 0.018;
      const guide: V2[] =
        d === 'L' ? [[W * 0.48, yt], [W * 0.84, yt - 0.01], [W * 0.86, yt - 0.06 * s]]
        : d === 'C' ? [[W * 0.86, yt - 0.004], [W * 0.5, yt - 0.002], [W * 0.47, yt - 0.04 * s], [W * 0.5, yt - 0.075 * s], [W * 0.66, yt - 0.08 * s]]
        : [[W * 0.47, yt - 0.006], [W * 0.86, yt - 0.014]];
      if (d === 'dots') for (let i = 0; i < 4; i++) k.decal(Lt, proj, mir(ellipse(W * (0.5 + i * 0.09), yt - 0.01, 0.012, 0.009, 8)), { off: 0.0088 });
      else k.decal(Lt, proj, mir(stroke(guide, 0.011)), { off: 0.0088 });
    }
    Lt.setColor(LIGHT.indicator);
    k.decal(Lt, proj, mir(stroke([[W * 0.8, lampTop - 0.085 * s], [W * 0.9, lampTop - 0.06 * s]], 0.01)), { off: 0.0086 });
  }, 'front');

  // ---- grille and intakes ----
  const gw = L.grilleW ?? 1, gh = L.grilleH ?? 1;
  k.both((proj, mir) => {
    switch (c.st.front) {
      case 'kidney': {
        const kh = 0.14 * gh * (c.st.kidney ?? 1);
        const kid = spline([[0.03, N - 0.06 - kh], [0.17 * gw, N - 0.06 - kh], [0.19 * gw, N - 0.05 - kh * 0.5], [0.18 * gw, N - 0.045], [0.04, N - 0.04], [0.025, N - 0.06 - kh * 0.5]], 4, true);
        T.setColor(HOLE); k.decal(T, proj, mir(kid), { off: 0.004 });
        C.setColor(0xffffff); k.ring(C, proj, mir(kid), 0.016, { off: 0.016 }); k.wall(C, proj, mir(kid), 0, 0.016);
        if (hi) { C.setColor(0xd8dade); for (let i = 1; i < 6; i++) { const x = 0.03 + (0.15 * gw * i) / 6; k.boss(C, proj, mir([[x - 0.004, N - 0.05 - kh], [x + 0.004, N - 0.05 - kh], [x + 0.004, N - 0.05], [x - 0.004, N - 0.05]] as V2[]), 0.01); } }
        break;
      }
      case 'single': {
        const g: V2[] = [[0, N - 0.05], [W * 0.3 * gw, N - 0.05], [W * 0.38 * gw, N - 0.15], [W * 0.34 * gw, gc + 0.24], [W * 0.25 * gw, gc + 0.2], [0, gc + 0.2]];
        T.setColor(HOLE); k.decal(T, proj, mir(g), { off: 0.004 });
        if (hi) { T.setColor(MESH); slats(k, T, proj, 0, W * 0.38 * gw, gc + 0.22, N - 0.07, 7, 0.012, 0.008, mir(g)); }
        (bright ? C : T).setColor(bright ? 0xffffff : GLOSS); k.ring(bright ? C : T, proj, mir(g), 0.014, { off: 0.012 });
        break;
      }
      case 'chrome': case 'mesh': case 'bar': {
        const big = c.st.front === 'bar';
        const top = N - 0.04, bot = big ? N - 0.44 * gh : N - 0.2 * gh, w = W * (big ? 0.56 : 0.4) * gw;
        const g: V2[] = [[0, top], [w, top - 0.005], [w * 0.95, bot], [0, bot - 0.01]];
        T.setColor(HOLE); k.decal(T, proj, mir(g), { off: 0.004 });
        if (c.st.front === 'mesh') { if (hi) { T.setColor(MESH); slats(k, T, proj, 0, w, bot, top, 5, 0.01, 0.007, mir(g)); } T.setColor(GLOSS); k.ring(T, proj, mir(g), 0.012, { off: 0.01 }); }
        else {
          C.setColor(0xffffff); k.ring(C, proj, mir(g), big ? 0.035 : 0.016, { off: 0.016 }); k.wall(C, proj, mir(g), 0, 0.016);
          const n = big ? 3 : 4;
          for (let i = 1; i <= n; i++) { const y = bot + ((top - bot) * i) / (n + 1); k.boss(C, proj, mir([[0, y - (big ? 0.016 : 0.007)], [w * 0.96, y - (big ? 0.016 : 0.007)], [w * 0.96, y + (big ? 0.016 : 0.007)], [0, y + (big ? 0.016 : 0.007)]] as V2[]), 0.013); }
        }
        break;
      }
      case 'blank': {
        // an electric nose: smooth, with a slim black sensor band and a low intake
        T.setColor(GLOSS);
        k.decal(T, proj, mir(rrect(0, N - 0.16, W * 0.3, N - 0.11, 0.02)), { off: 0.003 });
        break;
      }
      case 'intake': {
        const g: V2[] = [[W * 0.42, gc + 0.17], [W * 0.88, gc + 0.18], [W * 0.86, N - 0.15], [W * 0.62, N - 0.2], [W * 0.46, N - 0.24]];
        T.setColor(HOLE); k.decal(T, proj, mir(g), { off: 0.003 });
        if (hi) { T.setColor(MESH); slats(k, T, proj, W * 0.42, W * 0.88, gc + 0.18, N - 0.16, 4, 0.01, 0.006, mir(g)); }
        T.setColor(0x1b1d21); k.ring(T, proj, mir(g), 0.014, { off: 0.008 });
        // central nose opening
        k.decal(T, proj, mir([[0, gc + 0.19], [W * 0.3, gc + 0.19], [W * 0.32, gc + 0.27], [0, gc + 0.28]] as V2[]), { off: 0.003, color: HOLE });
        break;
      }
    }
    // lower intake
    const lo = L.lower ?? (c.st.front === 'intake' || c.st.front === 'single' ? 'none' : 'wide');
    if (lo === 'wide') {
      const g: V2[] = [[0, gc + 0.19], [W * 0.52, gc + 0.2], [W * 0.56, gc + 0.27], [W * 0.5, gc + 0.31], [0, gc + 0.31]];
      T.setColor(HOLE); k.decal(T, proj, mir(g), { off: 0.003 });
      if (hi) { T.setColor(MESH); slats(k, T, proj, 0, W * 0.56, gc + 0.2, gc + 0.31, 3, 0.009, 0.006, mir(g)); }
    } else if (lo === 'triple') {
      T.setColor(HOLE);
      k.decal(T, proj, mir([[0, gc + 0.19], [W * 0.22, gc + 0.19], [W * 0.24, gc + 0.29], [0, gc + 0.3]] as V2[]), { off: 0.003 });
      k.decal(T, proj, mir([[W * 0.58, gc + 0.19], [W * 0.84, gc + 0.21], [W * 0.82, gc + 0.33], [W * 0.62, gc + 0.32]] as V2[]), { off: 0.003 });
      if (c.st.brightTrim) { Lt.setColor(LIGHT.head); k.decal(Lt, proj, mir(ellipse(W * 0.72, gc + 0.27, 0.035, 0.02, 10)), { off: 0.006 }); }
    } else if (lo === 'slot') {
      T.setColor(HOLE); k.decal(T, proj, mir(rrect(0, gc + 0.2, W * 0.45, gc + 0.25, 0.015)), { off: 0.003 });
    }
  }, 'front');
  // number plate
  T.setColor(0xf1f2ee);
  k.decal(T, 'front', rrect(-0.24, gc + 0.3, 0.24, gc + 0.4, 0.01), { off: 0.012 });
}

// ---------- sides ----------
function sides(k: Kit, c: Ctx, L: Look, hi: boolean) {
  const { body: Bd, trim: T, chrome: C, lights: Lt } = k.L;
  const P = c.plan, b = k.b;
  const yBelt = (z: number) => b.keys(z)[5][1];
  const yLow = (z: number) => b.keys(z)[2][1] + 0.04;
  const bright = c.st.brightTrim || L.chrome;
  const d0 = P.zWB + 0.07, d1 = c.doors === 4 ? P.zB - 0.03 : Math.max(P.zB - 0.05, P.zWB - 1.35);
  const r1 = c.doors === 4 ? Math.max(c.S.rearAxle + c.S.wheelR + 0.08, P.zb - 0.05) : d1;
  k.both((proj) => {
    // door shut lines from the sill to the window
    T.setColor(SEAM);
    for (const z of c.doors === 4 ? [d0, d1, r1] : [d0, d1]) {
      k.decal(T, proj, stroke([[z, yLow(z)], [z + 0.01, (yLow(z) + yBelt(z)) / 2], [z - 0.02, yBelt(z) - 0.01]], 0.007), { off: 0.002 });
    }
    k.decal(T, proj, stroke([[d0, yLow(d0)], [r1, yLow(r1)]], 0.006), { off: 0.002 });
    // handles: flush on modern cars, chrome on the luxurious ones
    for (const z of c.doors === 4 ? [d1 + 0.22, r1 + 0.2] : [d1 + 0.22]) {
      const y = yBelt(z) - 0.085;
      if (bright) { C.setColor(0xffffff); k.boss(C, proj, rrect(z - 0.09, y - 0.012, z + 0.09, y + 0.012, 0.01), 0.012); }
      else k.boss(Bd, proj, rrect(z - 0.09, y - 0.011, z + 0.09, y + 0.011, 0.01), 0.008);
      T.setColor(0x050506);
      k.decal(T, proj, rrect(z - 0.1, y - 0.02, z + 0.1, y - 0.014, 0.003), { off: 0.002 });
    }
    // chrome window line along the sill
    if (bright) {
      C.setColor(0xffffff);
      const pts: V2[] = [];
      for (let z = P.zf; z >= P.zb; z -= 0.1) pts.push([z, yBelt(z) - 0.018]);
      k.decal(C, proj, stroke(pts, 0.012), { off: 0.004 });
    }
    // front fender repeater
    Lt.setColor(LIGHT.indicator);
    const zr = c.S.frontAxle - c.S.wheelR - 0.18;
    k.decal(Lt, proj, rrect(zr - 0.035, yBelt(zr) - 0.16, zr + 0.035, yBelt(zr) - 0.145, 0.006), { off: 0.003 });
    // side vent behind the front wheel
    if (L.sideVent) {
      const zv = c.S.frontAxle - c.S.wheelR - 0.12, yv = yBelt(zv) - 0.25;
      T.setColor(HOLE); k.decal(T, proj, rrect(zv - 0.09, yv - 0.04, zv + 0.05, yv + 0.04, 0.015), { off: 0.003 });
      if (hi) { T.setColor(MESH); for (let i = 0; i < 3; i++) k.decal(T, proj, stroke([[zv - 0.08, yv - 0.025 + i * 0.025], [zv + 0.04, yv - 0.025 + i * 0.025]], 0.006), { off: 0.005 }); }
    }
    // SUV cladding along the sills
    if (L.cladding) {
      T.setColor(0x1a1b1e);
      const za = c.S.frontAxle - c.S.wheelR - 0.06, zb = c.S.rearAxle + c.S.wheelR + 0.06;
      k.boss(T, proj, [[za, yLow(za) - 0.05], [zb, yLow(zb) - 0.05], [zb, yLow(zb) + 0.08], [za, yLow(za) + 0.08]], 0.008);
    }
  }, 'side');
  // fuel flap on the right rear quarter
  T.setColor(SEAM);
  const zfu = c.S.rearAxle + c.S.wheelR + 0.22, yfu = yBelt(zfu) - 0.12;
  if (c.g.bedFrom === undefined) k.decal(T, 'side', stroke(ellipse(zfu, yfu, 0.07, 0.065, 16).concat([[zfu + 0.07, yfu]]), 0.005), { off: 0.002 });
  // mirrors on the door, just behind the A-pillar
  const zm = P.zWB - 0.1, ym = yBelt(zm) + 0.07;
  mirrors(k, b.keys(zm)[5][0] + 0.11, ym, zm, { len: 0.19, h: 0.1, w: 0.08, painted: !L.mirrorBlack });
}

// ---------- top ----------
function top(k: Kit, c: Ctx, L: Look, hi: boolean) {
  const { body: Bd, trim: T, glass: G, chrome: C } = k.L;
  const P = c.plan, b = k.b, hl = c.hl;
  const edge = (z: number) => b.keys(z)[6][0];
  // hood shut lines along the fender tops and across the nose
  T.setColor(SEAM);
  const h0 = P.zWB + 0.07, h1 = hl - 0.14;
  for (const s of [1, -1]) {
    const line: V2[] = [];
    for (let z = h0; z <= h1; z += 0.08) line.push([s * (edge(z) - 0.012), z]);
    k.decal(T, 'top', stroke(line, 0.006), { off: 0.002 });
  }
  k.decal(T, 'top', stroke([[-(edge(h0) - 0.012), h0], [edge(h0) - 0.012, h0]], 0.006), { off: 0.002 });
  // boot lid
  if (P.zBB > -hl + 0.25 && c.g.bedFrom === undefined && !c.st.louvres) {
    const z = P.zBB - 0.03;
    k.decal(T, 'top', stroke([[-(edge(z) - 0.02), z], [edge(z) - 0.02, z]], 0.006), { off: 0.002 });
  }
  // hood scoop
  if (c.S.scoop) {
    const z0 = (h0 + h1) / 2 - 0.25, z1 = z0 + 0.5;
    k.boss(Bd, 'top', spline([[0.2, z0], [0.22, z1 - 0.1], [0.16, z1], [-0.16, z1], [-0.22, z1 - 0.1], [-0.2, z0]], 3, true), 0.04);
    T.setColor(HOLE); k.decal(T, 'top', rrect(-0.16, z1 - 0.06, 0.16, z1 - 0.01, 0.01), { off: 0.043 });
  }
  if (L.hoodVents) {
    T.setColor(HOLE);
    for (const s of [1, -1]) k.decal(T, 'top', [[s * 0.18, h1 - 0.35], [s * 0.45, h1 - 0.42], [s * 0.46, h1 - 0.62], [s * 0.2, h1 - 0.58]], { off: 0.003 });
  }
  // engine cover louvres behind a mid-engined cabin
  if (c.st.louvres) {
    T.setColor(HOLE);
    const z0 = P.zBB - 0.06, z1 = -hl + 0.35;
    for (let i = 0; i < (hi ? 6 : 1); i++) {
      if (!hi) { k.decal(T, 'top', rrect(-0.3, z1, 0.3, z0, 0.02), { off: 0.003 }); break; }
      const z = z0 - ((z0 - z1) * i) / 6;
      k.boss(T, 'top', rrect(-0.32, z - 0.035, 0.32, z, 0.008, 1), -0.002);
    }
  }
  // roof: rails, sunroof, contrast colour
  const r0 = P.zWT - 0.06, r1 = P.zBT + 0.06;
  if (L.blackRoof) { T.setColor(GLOSS); const pts: V2[] = []; for (let z = r0; z >= r1; z -= 0.08) pts.push([edge(z) - 0.02, z]); k.decal(T, 'top', [...pts, ...pts.map(([x, z]) => [-x, z] as V2).reverse()], { off: 0.003, maxEdge: 0.14 }); }
  if (L.sunroof) {
    const poly = rrect(-0.42, r0 - 0.85, 0.42, r0 - 0.12, 0.05);
    T.setColor(0x060607); k.decal(T, 'top', poly, { off: 0.004 });
    G.setColor(0xffffff); k.decal(G, 'top', rrect(-0.39, r0 - 0.82, 0.39, r0 - 0.15, 0.04), { off: 0.005 });
  }
  if (c.st.rails || L.rails) {
    const col = c.st.brightTrim ? C : T;
    if (!c.st.brightTrim) T.setColor(0x1b1c1f); else C.setColor(0xffffff);
    for (const s of [1, -1]) {
      const pts: V2[] = []; for (let z = r0 - 0.05; z >= r1 + 0.05; z -= 0.1) pts.push([s * (edge(z) - 0.06), z]);
      k.boss(col, 'top', stroke(pts, 0.035), 0.035);
    }
  }
  // pickup: a hard tonneau cover over the bed between the rails
  if (c.g.bedFrom !== undefined) {
    const z0 = c.g.bedFrom - 0.08, z1 = -hl + 0.06;
    T.setColor(BLACK);
    k.decal(T, 'top', rrect(-(edge(z0) - 0.08), z1, edge(z0) - 0.08, z0, 0.02), { off: 0.004 });
    if (hi) { T.setColor(GLOSS); for (let i = 1; i < 4; i++) { const z = z0 + ((z1 - z0) * i) / 4; k.decal(T, 'top', stroke([[-(edge(z) - 0.1), z], [edge(z) - 0.1, z]], 0.01), { off: 0.006 }); } }
  }
}

// ---------- rear ----------
function rear(k: Kit, c: Ctx, L: Look, hi: boolean) {
  const { trim: T, chrome: C, lights: Lt } = k.L;
  const W = c.Wr, Tl = c.T, gc = c.gc, s = L.lampScale ?? 1;
  const hasDeck = c.plan.zBB > -c.hl + 0.25;
  const top = c.st.rear === 'vertical' && !hasDeck ? Tl + 0.14 : Tl - 0.03;
  k.both((proj, mir) => {
    let lamp: V2[];
    switch (c.st.rear) {
      case 'bar': lamp = [[W * 0.42, top], [W * 0.9, top - 0.01], [W * 0.94, top - 0.09 * s], [W * 0.5, top - 0.1 * s]]; break;
      case 'vertical': lamp = [[W * 0.78, top], [W * 0.93, top - 0.02], [W * 0.95, Tl - 0.33], [W * 0.82, Tl - 0.35]]; break;
      case 'round': lamp = []; break;
      default: lamp = [[W * 0.48, top], [W * 0.9, top - 0.008], [W * 0.95, top - 0.13 * s], [W * 0.56, top - 0.12 * s]];
    }
    if (c.st.rear === 'round') {
      for (const x of [0.6, 0.82]) {
        T.setColor(0x2a0507); k.boss(T, proj, mir(ellipse(W * x, Tl - 0.1, 0.075 * s, 0.075 * s, 18)), 0.008);
        C.setColor(0xffffff); k.ring(C, proj, mir(ellipse(W * x, Tl - 0.1, 0.075 * s, 0.075 * s, 18)), 0.01, { off: 0.009 });
        Lt.setColor(LIGHT.tail); k.decal(Lt, proj, mir(ellipse(W * x, Tl - 0.1, 0.045 * s, 0.045 * s, 14)), { off: 0.0095 });
      }
    } else {
      T.setColor(0x2a0507);
      k.boss(T, proj, mir(lamp), 0.008);
      Lt.setColor(LIGHT.tail);
      const yt = lamp[0][1] - 0.025, yb = lamp[3][1] + 0.025, x0 = lamp[0][0] + 0.02, x1 = lamp[1][0] - 0.02;
      const g = L.tail ?? 'line';
      if (g === 'C') k.decal(Lt, proj, mir(stroke([[x1, yt], [x0, yt], [x0 - 0.01, (yt + yb) / 2], [x0, yb], [x1 - 0.05, yb]], 0.014)), { off: 0.0095 });
      else if (g === 'L') k.decal(Lt, proj, mir(stroke([[x0, yt], [x1, yt], [x1, yb]], 0.016)), { off: 0.0095 });
      else if (g === 'blocks') for (let i = 0; i < 3; i++) { const xa = x0 + ((x1 - x0) * i) / 3; k.decal(Lt, proj, mir(rrect(xa + 0.01, yb, xa + (x1 - x0) / 3 - 0.01, yt, 0.006)), { off: 0.0095 }); }
      else k.decal(Lt, proj, mir(stroke([[x0, (yt + yb) / 2 + 0.01], [x1, (yt + yb) / 2]], 0.02)), { off: 0.0095 });
      Lt.setColor(LIGHT.reverse);
      k.decal(Lt, proj, mir(rrect(x0, yb - 0.005, x0 + 0.07, yb + 0.015, 0.005)), { off: 0.0096 });
    }
    // reflector low on the bumper corner
    Lt.setColor(LIGHT.tail);
    k.decal(Lt, proj, mir(rrect(W * 0.7, gc + 0.27, W * 0.84, gc + 0.29, 0.005)), { off: 0.004 });
  }, 'rear');
  // full-width light bar between the lamps
  if (c.st.rear === 'bar') { Lt.setColor(LIGHT.tail); k.decal(Lt, 'rear', stroke([[-W * 0.45, top - 0.035], [W * 0.45, top - 0.035]], 0.016), { off: 0.006 }); }
  // number plate in a recess
  const py = hasDeck ? Math.max(gc + 0.38, Tl - 0.33) : gc + 0.45;
  T.setColor(0x0a0a0b); k.boss(T, 'rear', rrect(-0.27, py - 0.08, 0.27, py + 0.08, 0.012), -0.004);
  T.setColor(0xf1f2ee); k.decal(T, 'rear', rrect(-0.25, py - 0.065, 0.25, py + 0.065, 0.01), { off: 0.004 });
  if (hi) { T.setColor(0x13613f); for (const [x0, x1] of [[-0.2, -0.04], [0.04, 0.2]]) k.decal(T, 'rear', rrect(x0, py - 0.025, x1, py + 0.025, 0.004), { off: 0.0048 }); }
  // black lower valance
  T.setColor(BLACK);
  k.decal(T, 'rear', [[-W * 0.78, gc + 0.14], [W * 0.78, gc + 0.14], [W * 0.82, gc + 0.22], [-W * 0.82, gc + 0.22]], { off: 0.003 });
  void hi;
}

// ---------- stock aero, through the shared builder ----------
function aero(k: Kit, c: Ctx) {
  const m = k.mods ?? STOCK_MODS, st = c.st;
  buildAero(k.L, bodyFrame(k.b, c.S), {
    front: m.frontBumper || (st.splitter ? 1 : 0), rear: m.rearBumper || (st.diffuser ? 2 : 0),
    skirts: m.skirts === 1 || (m.skirts === 0 && st.skirts) ? 1 : 0,
    exhaust: m.exhaust || st.exhaust, spoiler: m.spoiler || st.spoiler,
    canards: m.canards, flares: m.flares, mat: m.aeroMat - 1, tips: m.tips,
  }, k.hi);
}
