import type { V2 } from '../Body';
import { LIGHT, stroke, rrect, ellipse, spline, type Kit } from '../Kit';
import { genBody, genSetup, genPanels, glassPlan, type GenShape } from '../gen';
import { dress, type Look, type Ctx } from '../dress';
import type { PanelSpec } from '../panels';
import type { CarShape } from '../../CarModel';
import { styleOf, type CarStyle } from '../../CarDetails';
import type { AuthoredModel } from './index';

/*
 * The rest of the roster on lofted bodies: each car's shaping (on top of its measured
 * proportions), its look (lamps, grille, tails, trim) and the details only it has.
 */

interface Entry {
  g?: GenShape;
  look?: Partial<Look>;
  engine?: PanelSpec['engine'];
  layout?: 'I' | 'V';
  cover?: number;
}

const HOLE = 0x050506, MESH = 0x16171a;

/** a full-width light line across the nose between the lamps */
const noseBar = (y: number, w = 0.012) => (k: Kit, c: Ctx) => {
  k.L.lights.setColor(LIGHT.head);
  k.decal(k.L.lights, 'front', stroke([[-c.W * 0.5, y], [c.W * 0.5, y]], w), { off: 0.006 });
};
/** a coloured pinstripe across the grille */
const pinstripe = (y: number, col: number) => (k: Kit, c: Ctx) => {
  k.L.trim.setColor(col);
  k.decal(k.L.trim, 'front', stroke([[-c.W * 0.86, y], [c.W * 0.86, y]], 0.012), { off: 0.009 });
};
/** a badge on the nose and tail */
const badge = (k: Kit, c: Ctx, shape: 'round' | 'oval' | 'shield' | 'bar' = 'round', col = 0xffffff) => {
  const C = k.L.chrome; C.setColor(col);
  const yF = c.N - 0.1, yR = c.T - 0.14;
  const outline = (y: number): V2[] =>
    shape === 'oval' ? ellipse(0, y, 0.07, 0.035, 16) : shape === 'bar' ? rrect(-0.09, y - 0.012, 0.09, y + 0.012, 0.008)
    : shape === 'shield' ? spline([[0, y - 0.045], [0.035, y - 0.01], [0.035, y + 0.035], [-0.035, y + 0.035], [-0.035, y - 0.01]], 3, true) : ellipse(0, y, 0.038, 0.038, 16);
  k.ring(C, 'front', outline(yF), 0.008, { off: 0.016 });
  k.ring(C, 'rear', outline(yR), 0.008, { off: 0.012 });
};
const all = (...fs: ((k: Kit, c: Ctx, hi: boolean) => void)[]) => (k: Kit, c: Ctx, hi: boolean) => fs.forEach((f) => f(k, c, hi));

export const FLEET: Record<string, Entry> = {
  // ---------- everyday ----------
  solace: { g: { bow: 0.4 }, look: { drl: 'L', tail: 'C', lower: 'wide', grilleW: 0.9, extra: (k, c) => badge(k, c, 'oval') } },
  vireo: { g: { bow: 0.6, wedge: 0.04, crease: 0.6 }, look: { drl: 'line', tail: 'line', lower: 'triple', grilleH: 0.6, extra: (k, c) => badge(k, c, 'bar') } },
  meridian: { g: { bow: 0.5 }, look: { drl: 'C', tail: 'L', lower: 'wide', chrome: true, grilleW: 1.05, extra: (k, c) => badge(k, c, 'oval') } },
  civetta: {
    g: { bow: 0.35, crease: 0.7, glassBack: 0.1 },
    look: { head: 'slim', drl: 'line', tail: 'L', lower: 'wide', grilleH: 0.45, extra: all(pinstripe(0, 0xd01818), (k, c) => noseBar(c.N - 0.04, 0.008)(k, c), (k, c) => badge(k, c, 'round')) },
  },
  // ---------- muscle ----------
  stallion: {
    g: { dome: 0.03, crease: 0.7, wedge: 0.03, bow: 0.4 }, layout: 'V', cover: 0x1a1a1c,
    look: { drl: 'line', tail: 'blocks', lower: 'slot', hoodVents: true, grilleW: 1.25, grilleH: 1.4, extra: (k, c) => badge(k, c, 'bar', 0xc0c4c8) },
  },
  vindicator: {
    g: { dome: 0.04, crease: 0.8, bow: 0.2, tuck: 0.04 }, layout: 'V', cover: 0xb3261e,
    look: { head: 'quad', front: 'mesh', tail: 'line', lower: 'slot', grilleW: 1.8, grilleH: 0.9, hoodVents: true, extra: (k, c) => badge(k, c, 'bar', 0xc0c4c8) },
  },
  prowler: {
    g: { crease: 0.85, wedge: 0.05, bow: 0.5, tuck: 0.08 }, layout: 'V', cover: 0x1d1e21,
    look: { drl: 'L', tail: 'blocks', lampScale: 0.7, lower: 'wide', hoodVents: true, sideVent: true, extra: (k, c) => badge(k, c, 'bar', 0xd4a82a) },
  },
  // ---------- classic / executive ----------
  r3classic: {
    g: { bow: 0.25, crease: 0.55 }, cover: 0x8a8d92,
    look: { head: 'quad', lampScale: 0.9, tail: 'line', lower: 'wide', chrome: false, extra: (k, c) => badge(k, c, 'round', 0x9fb8e8) },
  },
  r5: {
    g: { bow: 0.35, crease: 0.4 }, cover: 0x8a8d92,
    look: { head: 'quad', lampScale: 0.95, tail: 'L', lower: 'wide', chrome: true, sunroof: true, extra: (k, c) => badge(k, c, 'round', 0x9fb8e8) },
  },
  a340: {
    g: { bow: 0.45, crease: 0.65 }, cover: 0x1d1e21,
    look: { head: 'slim', drl: 'C', tail: 'L', lower: 'triple', extra: (k, c) => badge(k, c, 'round', 0x9fb8e8) },
  },
  xr5: {
    g: { bow: 0.35, glassBack: 0.25, crease: 0.6 }, cover: 0x1d1e21,
    look: { drl: 'C', tail: 'L', lower: 'triple', cladding: true, sunroof: true, extra: (k, c) => badge(k, c, 'round', 0x9fb8e8) },
  },
  imperator: {
    g: { bow: 0.5, crease: 0.35, tuck: 0.07 }, layout: 'V', cover: 0x2a2b2e,
    look: { drl: 'L', tail: 'L', lower: 'wide', chrome: true, sunroof: true, grilleW: 1.1, extra: (k, c) => badge(k, c, 'round', 0xe8e8e8) },
  },
  rsavant: {
    g: { bow: 0.45, glassBack: 0.32, crease: 0.75 }, layout: 'V', cover: 0x8a1c1c,
    look: { drl: 'line', tail: 'line', lower: 'triple', rails: true, grilleW: 1.2, grilleH: 1.5, extra: (k, c) => badge(k, c, 'bar', 0xe8e8e8) },
  },
  sierra: {
    g: { bow: 0.4, glassBack: 0.12, crease: 0.55 }, layout: 'V', cover: 0x1d1e21,
    look: { drl: 'dots', tail: 'line', lower: 'triple', extra: (k, c) => badge(k, c, 'shield', 0xd4a82a) },
  },
  sovereign: {
    g: { bow: 0.15, glassBack: 0.28, crease: 0.35, tuck: 0.03 }, layout: 'V', cover: 0x1d1e21,
    look: { drl: 'line', tail: 'blocks', lower: 'slot', chrome: true, blackRoof: true, mirrorBlack: true, grilleW: 1.35, extra: (k, c) => badge(k, c, 'bar', 0xe8e8e8) },
  },
  regent: {
    g: { bow: 0.12, glassBack: 0.3, crease: 0.8, tuck: 0.03 }, layout: 'V', cover: 0x1d1e21,
    look: { head: 'block', drl: 'L', tail: 'line', lower: 'slot', chrome: true, grilleW: 1.05, grilleH: 0.95, extra: (k, c) => badge(k, c, 'shield', 0xd4a82a) },
  },
  // ---------- sports / super / hyper ----------
  gtrs: {
    g: { bow: 0.6, crown: 0.01, crease: 0.3, tuck: 0.09 }, engine: 'mid', layout: 'I', cover: 0x1d1e21,
    look: { head: 'round', lampScale: 1.15, tail: 'line', hoodVents: true, sideVent: false, extra: (k, c) => badge(k, c, 'shield', 0xd4a82a) },
  },
  vela: {
    g: { bow: 0.7, crease: 0.9, wedge: 0.06, tuck: 0.1 }, engine: 'mid', layout: 'V', cover: 0xb3261e,
    look: { drl: 'L', tail: 'blocks', lampScale: 0.75, sideVent: true, hoodVents: true, extra: (k, c) => badge(k, c, 'bar', 0xd4a82a) },
  },
  raiden: {
    g: { bow: 0.45, crease: 0.8, tuck: 0.07 }, layout: 'V', cover: 0xb3261e,
    look: { drl: 'L', lower: 'wide', grilleW: 1.25, grilleH: 1.2, hoodVents: true, sideVent: true, extra: (k, c) => badge(k, c, 'oval') },
  },
  saetta: {
    g: { bow: 0.75, crease: 0.9, wedge: 0.04, tuck: 0.12 }, engine: 'mid', layout: 'V', cover: 0x1d1e21,
    look: { drl: 'L', tail: 'line', lampScale: 0.7, sideVent: true, extra: (k, c) => badge(k, c, 'shield', 0xd4a82a) },
  },
  furia: {
    g: { bow: 0.7, crease: 0.6, tuck: 0.11 }, engine: 'mid', layout: 'V', cover: 0xb3261e,
    look: { drl: 'L', lampScale: 0.8, sideVent: true, extra: (k, c) => badge(k, c, 'shield', 0xffd23f) },
  },
  spectre: {
    g: { bow: 0.8, crease: 0.5, tuck: 0.13 }, engine: 'mid', layout: 'V', cover: 0x1d1e21,
    look: { drl: 'C', tail: 'line', lampScale: 0.85, sideVent: true, extra: (k, c) => badge(k, c, 'bar') },
  },
  ager: {
    g: { bow: 0.75, crease: 0.7, tuck: 0.13 }, engine: 'mid', layout: 'V', cover: 0x1d1e21,
    look: { drl: 'line', lampScale: 0.75, sideVent: true, extra: (k, c) => badge(k, c, 'shield') },
  },
  cirrus: {
    g: { bow: 0.65, crease: 0.4, tuck: 0.11 }, engine: 'mid', layout: 'V', cover: 0x1d1e21,
    look: { head: 'quad', lampScale: 0.85, tail: 'line', chrome: true, sideVent: true, grilleW: 0.85, grilleH: 1.1, extra: (k, c) => badge(k, c, 'oval', 0xb31b1b) },
  },
  // ---------- utility / electric ----------
  bison: {
    g: { bow: 0.1, crease: 0.9, tuck: 0.02 }, layout: 'V', cover: 0x1d1e21,
    look: { head: 'block', drl: 'C', tail: 'line', lower: 'slot', chrome: true, grilleW: 1.05, grilleH: 1.0, extra: (k, c) => badge(k, c, 'oval', 0x1d3f8f) },
  },
  porter: {
    g: { bow: 0.25, crease: 0.6, tuck: 0.02, doors: 2, bpillar: 0.9 }, cover: 0x1d1e21,
    look: { head: 'block', drl: 'line', tail: 'line', lower: 'wide', grilleW: 1.2, extra: (k, c) => badge(k, c, 'oval', 0x1d3f8f) },
  },
  sigma: {
    g: { bow: 0.8, crease: 0.25, tuck: 0.08 }, engine: 'ev',
    look: { drl: 'line', tail: 'line', lower: 'slot', lampScale: 0.85, extra: (k, c) => badge(k, c, 'shield', 0xc0c4c8) },
  },
};

/** the generated model for a roster car (bodies are only knots until built) */
export function fleetModel(id: string, S: CarShape): AuthoredModel {
  const e = FLEET[id] ?? {};
  const st: CarStyle = styleOf({ S } as never);
  const g: GenShape = { ...e.g };
  if (S.bed) g.bedFrom = S.cabinRear - 0.05;
  if (S.panel !== undefined) g.panelFrom = S.cabinFront - S.windshield - 0.9;
  const doors = g.doors ?? st.doors;
  const engine = e.engine ?? (st.front === 'blank' ? 'ev' : st.louvres ? 'mid' : 'front');
  const look: Look = { head: st.head, front: st.front, rear: st.rear, ...e.look };
  const body = genBody(S, g);
  return {
    body,
    ownAero: true,
    dashZ: glassPlan(S, g, doors).zWB + 0.05,
    panels: genPanels(S, g, doors, engine, e.layout ?? 'I', e.cover ?? 0x1d1e21),
    setup: (k) => genSetup(k, S, g, doors),
    build(k, hi) {
      const hl = S.length / 2, b = k.b;
      const W = Math.min(b.keys(hl - 0.2)[3][0], S.width / 2), Wr = Math.min(b.keys(-hl + 0.2)[3][0], S.width / 2);
      const c: Ctx = { S, g, st, doors, hl, W, Wr, N: S.nose, T: S.tail, gc: b.keys(0)[0][1], plan: glassPlan(S, g, doors) };
      dress(k, c, look, hi);
      k.L.trim.setColor(HOLE); void MESH;
    },
  };
}
