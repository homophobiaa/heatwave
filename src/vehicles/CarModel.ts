import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { NIGHT_LIGHT, VAN_DOORS } from '../config';
import { carProfile } from './CarProfile';
import { addExterior, buildInterior, styleOf, type CarStyle } from './CarDetails';
import { fitCabin } from './body/cabin';
import { buildAero, TIP_TINTS, FLARE_TRACK } from './aero';
import { bodyFrame } from './body/dress';
import { STOCK_MODS, withStock, RIM_COLORS, CALIPER_COLORS, FINISHES, PAINTS, CAMBER, UNDERGLOW, INTERIORS, type CarMods } from './CarMods';
import { STOCK_PERF, type PerfMods } from './Performance';
import { buildWheelGeometry, buildCaliperGeometry, rimRadius, type WheelSpec } from './Wheel';
import { MODELS } from './body/models';
import { Kit } from './body/Kit';
import type { BodyShape } from './body/Body';
import { paintUniforms, patchPaint, addPivot, CARBON, type PaintUniforms } from './paintShader';
import { splitPanels, type Panel, type PanelName, type Layered } from './body/panels';
import { buildEngineBays, type EngineBays } from './body/engineBay';
import { collectOutlets, fallbackOutlets, type Outlet } from './exhaustOutlets';
import { takeCached, rememberBuilt } from './carCache';
import { buildExhaustHardware, ExhaustFlames } from './ExhaustFx';
import { bakedOf, type BakedCar } from './baked';
import { infotainmentTexture, INFOTAINMENT_ASPECT, INFOTAINMENT_TALL_ASPECT } from './infotainment';

/** Parametric body description. Car forward = +Z, origin at ground under centre. */
export interface CarShape {
  length: number; width: number;
  frontAxle: number; rearAxle: number; wheelR: number; track: number;
  sill: number; belt: number; hood: number; nose: number; deck: number; tail: number;
  roof: number; cabinFront: number; cabinRear: number; windshield: number; fastback: number;
  roofWidth: number; squareness: number;
  /** plan-view rounding of the nose and tail (defaults 0.22 and 0.1) */
  frontTaper?: number; rearTaper?: number;
  /** extra half-width over the wheels: flared arches (m) */
  flare?: number;
  /** pickup: length of the load bed behind the cab (m) */
  bed?: number;
  /** panel van: side and rear glass behind this z is solid bodywork */
  panel?: number;
  /** muscle-car hood scoop */
  scoop?: boolean;
  /** authored body (key into the authored models) instead of the template loft */
  model?: string;
  /** baked body (public/cars/<name>.glb, see baked.ts); the authored one is used when its files are missing */
  baked?: string;
  /** the car's stock wheels: design (index into the wheel styles), rim radius and tyre width (m) */
  wheel?: { style?: number; rimR?: number; width?: number; color?: number };
  /** design choices that override the ones guessed from the proportions */
  style?: Partial<CarStyle>;
}

export const SHAPES: Record<string, CarShape> = {
  supercar: { length: 4.6, width: 2.0, frontAxle: 1.38, rearAxle: -1.36, wheelR: 0.35, track: 1.68, sill: 0.2, belt: 0.86, hood: 0.78, nose: 0.5, deck: 0.92, tail: 0.84, roof: 1.18, cabinFront: 1.05, cabinRear: -1.75, windshield: 0.95, fastback: 1.2, roofWidth: 0.6, squareness: 0.32 },
  sedan: { length: 4.8, width: 1.86, frontAxle: 1.45, rearAxle: -1.4, wheelR: 0.34, track: 1.58, sill: 0.25, belt: 0.95, hood: 0.92, nose: 0.68, deck: 0.98, tail: 0.92, roof: 1.45, cabinFront: 0.85, cabinRear: -1.55, windshield: 0.75, fastback: 0.55, roofWidth: 0.68, squareness: 0.3 },
  suv: { length: 4.85, width: 1.95, frontAxle: 1.45, rearAxle: -1.45, wheelR: 0.39, track: 1.66, sill: 0.42, belt: 1.15, hood: 1.12, nose: 0.92, deck: 1.15, tail: 1.12, roof: 1.78, cabinFront: 0.95, cabinRear: -2.2, windshield: 0.62, fastback: 0.15, roofWidth: 0.8, squareness: 0.22 },
  compact: { length: 4.1, width: 1.78, frontAxle: 1.25, rearAxle: -1.25, wheelR: 0.31, track: 1.52, sill: 0.24, belt: 0.92, hood: 0.88, nose: 0.66, deck: 0.98, tail: 0.95, roof: 1.42, cabinFront: 0.7, cabinRear: -1.75, windshield: 0.62, fastback: 0.3, roofWidth: 0.7, squareness: 0.3 },
  coupe: { length: 4.5, width: 1.9, frontAxle: 1.4, rearAxle: -1.3, wheelR: 0.34, track: 1.6, sill: 0.22, belt: 0.88, hood: 0.84, nose: 0.6, deck: 0.92, tail: 0.88, roof: 1.3, cabinFront: 0.75, cabinRear: -1.6, windshield: 0.85, fastback: 0.95, roofWidth: 0.64, squareness: 0.3 },
};

export interface CarGeometry {
  body: THREE.BufferGeometry; // painted
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry; // dark plastic, grille, lights housing (vertex colours)
  lights: THREE.BufferGeometry; // emissive bits with vertex colour: head = white, tail = red, reverse = green, indicator = orange
  chrome: THREE.BufferGeometry; // bright metal (white vertex colour)
  wheel: THREE.BufferGeometry;
  shape: CarShape;
}

export interface CarBuildOptions {
  /** 0 = near (every detail), 1 = far (silhouette parts only); default from detail */
  lod?: number;
  mods?: Partial<CarMods>;
}

/** authored bodies are expensive to build: cache their layers per model and level of detail */
const authoredCache = new Map<string, Omit<CarGeometry, 'wheel' | 'shape'>>();
/** each authored build's tailpipes (body space), recorded when it was built */
const authoredOutlets = new Map<string, Outlet[]>();
const authoredBodies = new Map<string, BodyShape>();

/** the lofted body a car was built from (after its geometry has been built once) */
export function authoredBody(S: CarShape) { return S.model && !bakedOf(S) ? bodyOf(S) : undefined; }

/** wheel track at an axle: baked cars measure the front and rear separately */
export function trackAt(S: CarShape, front: boolean) {
  const d = bakedOf(S)?.manifest.dims;
  return (d && (front ? d.trackFront : d.trackRear)) || S.track;
}

/** whether this car is drawn with its baked body's own wheel (a garage rim replaces it) */
export function bakedWheel(S: CarShape, m: CarMods) { return !!bakedOf(S) && !(m.rim > 0); }

/**
 * The lofted body of an authored car. Geometry read from the cache or built in a worker comes
 * without it: then set up just the body (its derived window outlines), with no geometry built.
 */
function bodyOf(S: CarShape) {
  let b = authoredBodies.get(S.model!);
  if (!b) {
    const M = MODELS[S.model!];
    const none = new GeoBuilder();
    const k = new Kit(M.body, { body: none, glass: none, trim: none, chrome: none, lights: none }, 1);
    k.mods = STOCK_MODS;
    M.setup?.(k);
    b = k.b;
    authoredBodies.set(S.model!, b);
  }
  return b;
}

/** the garage parts an authored car is built with, as a cache key ('' for a stock car) */
function aeroKey(m: CarMods) {
  const v = [m.spoiler, m.frontBumper, m.rearBumper, m.skirts, m.exhaust, m.canards, m.flares, m.aeroMat, m.tips];
  return v.every((x) => !x) ? '' : v.join(',');
}

function buildAuthored(S: CarShape, lod: number, mods: CarMods = STOCK_MODS): Omit<CarGeometry, 'wheel' | 'shape'> {
  const ak = aeroKey(mods);
  const key = `${S.model}:${lod}:${ak}`;
  let g = authoredCache.get(key);
  if (!g) {
    const hit = takeCached(key);
    if (hit) {
      g = hit.layers as unknown as Omit<CarGeometry, 'wheel' | 'shape'>;
      authoredCache.set(key, g);
      authoredOutlets.set(key, hit.outlets);
    } else {
      const outlets = collectOutlets(() => (g = buildAuthoredNow(S, lod, mods, key))).outlets;
      authoredOutlets.set(key, outlets);
      rememberBuilt(key, g! as unknown as Record<string, THREE.BufferGeometry>, outlets);
    }
  }
  // callers own (and dispose) what they get
  return { body: g!.body.clone(), glass: g!.glass.clone(), trim: g!.trim.clone(), chrome: g!.chrome.clone(), lights: g!.lights.clone() };
}

/** the outlets of an authored car as last built with these parts */
export function authoredOutletsOf(S: CarShape, mods: CarMods): Outlet[] | undefined {
  return authoredOutlets.get(`${S.model}:0:${aeroKey(mods)}`) ?? authoredOutlets.get(`${S.model}:1:${aeroKey(mods)}`);
}

/** build an authored car's stock layers from scratch, bypassing every cache (the car worker runs this) */
export function buildAuthoredStock(S: CarShape, lod: number) {
  let g: Omit<CarGeometry, 'wheel' | 'shape'> | undefined;
  const outlets = collectOutlets(() => (g = buildAuthoredNow(S, lod, STOCK_MODS, `${S.model}:${lod}:`))).outlets;
  authoredCache.delete(`${S.model}:${lod}:`);
  return { layers: g! as unknown as Record<string, THREE.BufferGeometry>, outlets };
}

function buildAuthoredNow(S: CarShape, lod: number, mods: CarMods, key: string) {
  const ak = aeroKey(mods);
  let g: Omit<CarGeometry, 'wheel' | 'shape'>;
  {
    const M = MODELS[S.model!];
    const L = { body: new GeoBuilder(), glass: new GeoBuilder(), trim: new GeoBuilder(), chrome: new GeoBuilder(), lights: new GeoBuilder() };
    const k = new Kit(M.body, L, lod === 0 ? 1 : 0.5);
    // garage parts replace the model's own: it leaves those out
    const rep: [keyof CarMods, string][] = [['frontBumper', 'front'], ['rearBumper', 'rear'], ['skirts', 'skirts'], ['exhaust', 'exhaust'], ['spoiler', 'spoiler']];
    for (const [m, part] of rep) if (mods[m]) k.skip.add(part);
    if (mods.tips) k.tipTint = TIP_TINTS[mods.tips];
    k.mods = mods;
    M.setup?.(k);
    k.shell();
    M.build(k, lod === 0);
    if (ak && !M.ownAero) buildAero(L, bodyFrame(k.b, S), {
      front: mods.frontBumper, rear: mods.rearBumper, skirts: mods.skirts === 1 ? 1 : 0, exhaust: mods.exhaust,
      spoiler: mods.spoiler, canards: mods.canards, flares: mods.flares, mat: mods.aeroMat - 1, tips: mods.tips,
    }, lod === 0);
    g = { body: L.body.build(), glass: L.glass.build(), trim: L.trim.build(), chrome: L.chrome.build(), lights: L.lights.build() };
    authoredCache.set(key, g);
    authoredBodies.set(S.model!, k.b);
  }
  return g;
}

/** an authored car split into its fixed body and opening panels, with the bays behind them (near detail only) */
const panelCache = new Map<string, { rest: Layered; panels: Panel[]; bays: EngineBays }>();
function authoredPanels(S: CarShape, mods: CarMods) {
  const key = `${S.model}:${aeroKey(mods)}`;
  let r = panelCache.get(key);
  if (!r) {
    const M = MODELS[S.model!];
    const L = buildAuthored(S, 0, mods) as Layered;
    const b = bodyOf(S)!;
    const sp = splitPanels(L, b, M.panels!);
    Object.values(L).forEach((g) => g.dispose());
    r = { ...sp, bays: buildEngineBays(b, M.panels!, S.frontAxle) };
    panelCache.set(key, r);
  }
  const cl = (l: Partial<Layered>) => Object.fromEntries(Object.entries(l).map(([k, g]) => [k, g!.clone()])) as Partial<Layered>;
  return {
    rest: cl(r.rest) as Layered,
    panels: r.panels.map((p) => ({ name: p.name, pivot: p.pivot.clone(), layers: cl(p.layers) })),
    bays: { front: r.bays.front?.clone(), rear: r.bays.rear?.clone() } as EngineBays,
  };
}

/**
 * Low vehicle detail: parked and traffic cars use the simple model even up close. The detailed
 * build is about three times the work and four times the memory, which matters most on weak PCs.
 * Set before the world builds; the player's car (detail >= 1) is never affected.
 */
let leanCars = false;
export function setLeanCars(on: boolean) { leanCars = on; }
export function isLeanCars() { return leanCars; }

export function buildCarGeometry(S: CarShape, detail = 1, opts: CarBuildOptions = {}): CarGeometry {
  let lod = opts.lod ?? (detail >= 0.8 ? 0 : 1);
  if (leanCars && detail < 1 && !opts.mods) lod = 1;
  const B = bakedOf(S);
  if (B) {
    // baked levels: 0 the player's car and close-ups, 1 instanced cars nearby, 2 far away
    const mods = withStock(opts.mods);
    const l = detail >= 1 ? 0 : lod === 0 ? 1 : 2, L = B.lods[l];
    const wheel = bakedWheel(S, mods) ? B.wheels[l].clone() : buildWheelGeometry(wheelSpec(S, mods, detail >= 1));
    return { body: L.body.clone(), glass: L.glass.clone(), trim: L.trim.clone(), chrome: L.chrome.clone(), lights: L.lights.clone(), wheel, shape: S };
  }
  if (S.model && MODELS[S.model]) {
    const ws = wheelSpec(S, withStock(opts.mods), detail >= 1);
    return { ...buildAuthored(S, lod, withStock(opts.mods)), wheel: buildWheelGeometry(ws), shape: S };
  }
  const L = S.length, hl = L / 2, hw = S.width / 2;
  const body = new GeoBuilder();
  const glass = new GeoBuilder();
  const trim = new GeoBuilder();
  const lights = new GeoBuilder();

  // profile functions over z in [-hl, hl] (shared with the detail placement)
  const P = carProfile(S);
  const { halfW, yBot, yTop, roofTop } = P;

  // body loft
  const nz = Math.round(44 * detail), nr = Math.round(22 * detail);
  const ring = (z: number) => {
    const w = halfW(z), y0 = yBot(z), y1 = yTop(z);
    const yc = (y0 + y1) / 2, hh = (y1 - y0) / 2;
    const pts: number[][] = [];
    for (let i = 0; i <= nr; i++) {
      const a = (i / nr) * Math.PI * 2 - Math.PI / 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const p = S.squareness;
      let x = w * Math.sign(ca) * Math.pow(Math.abs(ca), p);
      let y = yc + hh * Math.sign(sa) * Math.pow(Math.abs(sa), p);
      // tumblehome near the top
      if (sa > 0) x *= 1 - 0.08 * sa;
      // flatten bottom
      if (sa < 0) y = Math.max(y, y0);
      pts.push([x, y, ca, sa]);
    }
    return pts;
  };
  const rings: number[][][] = [];
  const zs: number[] = [];
  for (let i = 0; i <= nz; i++) {
    const t = i / nz;
    const z = -hl + L * (0.5 - 0.5 * Math.cos(t * Math.PI));
    zs.push(z);
    rings.push(ring(z));
  }
  const base = body.count;
  for (let i = 0; i <= nz; i++) {
    for (let j = 0; j <= nr; j++) {
      const p = rings[i][j];
      body.vert(p[0], p[1], zs[i], p[2], p[3] * 0.8, 0, j / nr, i / nz);
    }
  }
  for (let i = 0; i < nz; i++)
    for (let j = 0; j < nr; j++) {
      const a = base + i * (nr + 1) + j;
      const b = a + nr + 1;
      body.quadIdx(a, a + 1, b + 1, b);
    }
  // end caps
  for (const [i, sgn] of [[0, -1], [nz, 1]] as [number, number][]) {
    const c = body.vert(0, (yBot(zs[i]) + yTop(zs[i])) / 2, zs[i], 0, 0, sgn, 0, 0);
    for (let j = 0; j < nr; j++) {
      const a = base + i * (nr + 1) + j;
      if (sgn > 0) body.tri(c, a, a + 1); else body.tri(c, a + 1, a);
    }
  }

  // cabin (glass + roof)
  const cz0 = S.cabinRear, cz1 = S.cabinFront;
  const ncz = Math.round(20 * detail), ncr = 12;
  const cabBase = glass.count;
  const roofB = body;
  const cabinPts: number[][][] = [];
  for (let i = 0; i <= ncz; i++) {
    const z = cz0 + ((cz1 - cz0) * i) / ncz;
    const yb = yTop(z) - 0.02, yt = roofTop(z);
    const wb = halfW(z) * 0.9, wt = halfW(z) * S.roofWidth;
    const row: number[][] = [];
    for (let j = 0; j <= ncr; j++) {
      const t = j / ncr; // 0..1 from left base over the roof to right base
      const a = t * Math.PI;
      const x = -Math.cos(a) * (wb + (wt - wb) * Math.sin(a) ** 0.6);
      const y = yb + (yt - yb) * Math.pow(Math.sin(a), 0.35);
      row.push([x, y, -Math.cos(a), Math.sin(a)]);
    }
    cabinPts.push(row);
  }
  const zc = (i: number) => cz0 + ((cz1 - cz0) * i) / ncz;
  for (let i = 0; i < ncz; i++)
    for (let j = 0; j < ncr; j++) {
      const z0 = zc(i), z1 = zc(i + 1);
      const wsTop = cz1 - S.windshield + 0.05, fbTop = cz0 + S.fastback - 0.05;
      const isRoof = j >= 3 && j < ncr - 3 && (z0 + z1) / 2 < wsTop && (z0 + z1) / 2 > fbTop;
      const pillar = (j === 2 || j === ncr - 3) && ((z0 + z1) / 2 > wsTop - 0.12 && (z0 + z1) / 2 < wsTop + 0.15);
      // panel van: no windows behind the front doors
      const panel = S.panel !== undefined && (z0 + z1) / 2 < S.panel;
      const B = isRoof || pillar || panel ? roofB : glass;
      const p00 = cabinPts[i][j], p01 = cabinPts[i][j + 1], p10 = cabinPts[i + 1][j], p11 = cabinPts[i + 1][j + 1];
      const v = (p: number[], z: number) => B.vert(p[0], p[1], z, p[2] * 0.7, p[3], 0, 0, 0);
      const a = v(p00, z0), b = v(p01, z0), c = v(p11, z1), d = v(p10, z1);
      B.quadIdx(a, d, c, b);
    }
  void cabBase;

  // ---- exterior detail (lights, grille, mirrors, seams, bumpers, exhausts, spoiler) ----
  const chrome = new GeoBuilder();
  chrome.setColor(0xffffff);
  addExterior(P, { body, trim, chrome, lights }, withStock(opts.mods), lod === 0);
  // wheel arch liners: a short dark upper half-shell over each wheel (not one tube across the car)
  trim.setColor(0x050506);
  {
    const lw = 0.42;
    const g = new THREE.CylinderGeometry(S.wheelR + 0.07, S.wheelR + 0.07, lw, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
    // render the inside of the shell too: flip a copy
    const inner = g.clone();
    const ix = inner.index!.array as Uint16Array | Uint32Array;
    for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 2]; ix[i + 2] = t; }
    const n = inner.getAttribute('normal');
    for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
    for (const za of [S.frontAxle, S.rearAxle]) for (const sx of [-1, 1]) {
      const m = new THREE.Matrix4().makeTranslation(sx * (S.track / 2 - 0.02), S.wheelR, za);
      trim.geometry(g, m); trim.geometry(inner, m);
    }
  }

  // wheel geometry (tyre, rim, brake disc), axis along X, outer face +X
  const ws = wheelSpec(S, withStock(opts.mods), detail >= 1);
  const wheel = buildWheelGeometry(ws);

  return { body: body.build(), glass: glass.build(), trim: trim.build(), lights: lights.build(), chrome: chrome.build(), wheel, shape: S };
}

/** the wheel a car is built with: its stock design unless the rim mod picks another */
export function wheelSpec(S: CarShape, m: CarMods, hi = true): WheelSpec {
  const w = S.wheel ?? {};
  const stockCol = w.color ?? 0xc4c9cf;
  const rimR = Math.min(S.wheelR - 0.045, (w.rimR ?? rimRadius(S.wheelR)) + 0.0127 * (m.rimSize ?? 0));
  return {
    R: S.wheelR, width: (w.width ?? Math.min(0.33, 0.2 + S.width * 0.04)) + 0.02 * (m.wheelWidth ?? 0), rimR, hi, sidewall: m.sidewall ?? 0,
    style: m.rim > 0 ? m.rim - 1 : (w.style ?? 0),
    color: m.rimColor > 0 || m.rim > 0 ? (RIM_COLORS[m.rimColor]?.c ?? stockCol) : stockCol,
  };
}

/** a left-hand wheel is the right-hand one turned half a turn about the vertical axis */
export const LEFT_WHEEL = new THREE.Matrix4().makeRotationY(Math.PI);

/** wheel geometry placed at one corner of a car (merged static cars) */
export function placedWheel(geo: THREE.BufferGeometry, S: CarShape, side: number, z: number) {
  const track = trackAt(S, z === S.frontAxle);
  const m = new THREE.Matrix4().makeTranslation(side * track / 2, S.wheelR, z);
  if (side < 0) m.multiply(LEFT_WHEEL);
  return geo.clone().applyMatrix4(m);
}

/** Player-quality car object with paint, glass, wheels and dynamic lights */
export class CarVisual {
  /** whether new visuals get see-through windows (set from the quality preset) */
  static seeThrough = false;
  root = new THREE.Group();
  body = new THREE.Group(); // pitch/roll applied here
  wheels: { pivot: THREE.Group; spin: THREE.Group; front: boolean; side: number }[] = [];
  lightMat: THREE.ShaderMaterial;
  paint: THREE.MeshPhysicalMaterial;
  /** livery, second colour and carbon panels drawn by the paint shader */
  readonly paintU: PaintUniforms;
  shape: CarShape;
  headlight?: THREE.SpotLight;
  glass: THREE.MeshPhysicalMaterial;
  mods: CarMods;
  /** cabin seen through the windows (only on detailed cars) */
  interior?: THREE.Mesh;
  /** steering wheel, turned with the front wheels */
  steeringWheel?: THREE.Group;
  /** driver's hip position in body space */
  seat = new THREE.Vector3();
  /** the driver's eye in body space: above the hip, kept under the roof (first person) */
  eye = new THREE.Vector3();
  /** performance upgrades fitted to this car */
  perf: PerfMods = { ...STOCK_PERF };
  /** customised in a garage: never cleaned up, saved as the player's car */
  custom = false;
  readonly shapeName: string;
  private caliperMat!: THREE.MeshStandardMaterial;
  /** opening panels (authored cars at near detail): hinge group, how open it is and where it is going */
  panels: { name: PanelName; group: THREE.Group; open: number; target: number; dihedral: boolean; slide?: THREE.Vector3 }[] = [];
  /** engine bay or boot behind the front and rear lids, shown while they are open */
  bays: { front?: THREE.Object3D; rear?: THREE.Object3D } = {};
  /** where the engine is, for cameras: under the front lid or the rear one */
  engineAt: 'front' | 'rear' = 'front';
  /** where the exhaust leaves the body (body space) */
  outlets: Outlet[] = [];
  /** the exhaust system whose hardware is fitted (-1 none built yet), and that hardware */
  exhaustLevel = -1;
  private exhaustHw: THREE.Mesh | null = null;
  /** flames from the outlets (built on first use) */
  flames: ExhaustFlames | null = null;
  private seeThroughOn = false;

  constructor(shapeName = 'supercar', color = 0xff2d7a, detail = 1.4, mods?: Partial<CarMods>) {
    const S = (this.shape = SHAPES[shapeName]);
    this.shapeName = shapeName;
    this.mods = withStock(mods);
    const built = collectOutlets(() => buildCarGeometry(S, detail, { mods: this.mods }));
    const g = built.result;
    const B = bakedOf(S);
    const own = B ? B.manifest.outlets : S.model ? authoredOutletsOf(S, this.mods) : built.outlets;
    // a baked car's recipe lists its real tips; an empty list means it has none (electric)
    this.outlets = own && (own.length || B) ? own : fallbackOutlets(S.length / 2, S.track);
    this.paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.25 });
    this.paintU = paintUniforms(S);
    patchPaint(this.paint, this.paintU);
    this.setFinish(this.mods.finish);
    this.setLivery(this.mods);
    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1118, metalness: 0.2, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6 });
    const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, vertexColors: true, roughness: 0.16, metalness: 1, envMapIntensity: 1.4 });
    this.lightMat = new THREE.ShaderMaterial({
      uniforms: { uHead: { value: 1 }, uBrake: { value: 0 }, uRev: { value: 0 }, uInd: { value: new THREE.Vector2() }, uSmoke: { value: this.mods.smoked ? 1 : 0 }, uHeadCol: { value: new THREE.Color(1.0, 0.97, 0.9) } },
      vertexShader: `varying vec3 vC; varying float vX; void main(){ vC = color; vX = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uHead; uniform float uBrake; uniform float uRev; uniform float uSmoke; uniform vec3 uHeadCol; uniform vec2 uInd; varying vec3 vC; varying float vX;
        void main(){
          vec3 c;
          if (vC.r > 0.9 && vC.g > 0.9) c = uHeadCol * (0.9 + uHead * 4.0);
          else if (vC.r > 0.9 && vC.g > 0.15) c = vec3(1.0, 0.45, 0.05) * (0.7 + uHead * 0.6 + (vX > 0.0 ? uInd.x : uInd.y) * 5.0);
          else if (vC.r > 0.5) c = vec3(1.0, 0.04, 0.03) * ((0.9 + uHead * 0.8) * (1.0 - 0.72 * uSmoke) + uBrake * (5.0 - 1.5 * uSmoke));
          else c = vec3(1.0) * (0.25 + uRev * 5.0);
          gl_FragColor = vec4(c, 1.0);
        }`,
      vertexColors: true,
    });
    this.lightMat.uniforms.uHeadCol.value.setHex([0xfff6e6, 0xdce8ff, 0xffe08a][this.mods.headlights] ?? 0xfff6e6);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.body.add(mesh);
      return mesh;
    };
    const spec = S.model && !B ? MODELS[S.model]?.panels : undefined;
    const split = spec && detail >= 1 ? authoredPanels(S, this.mods) : null;
    const lay = split ? split.rest : g;
    if (split) for (const k of ['body', 'glass', 'trim', 'chrome', 'lights'] as const) g[k].dispose();
    addPivot(lay.body, new THREE.Vector3());
    // a baked body up close is far too dense to draw again into the shadow map: its mid level casts instead
    const proxy = B && detail >= 1 ? new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }) : null;
    add(lay.body, this.paint, !proxy);
    add(lay.glass, this.glass, false);
    add(lay.trim, trimMat, !proxy);
    add(lay.chrome, chromeMat, !proxy);
    add(lay.lights, this.lightMat, false);
    if (B && proxy) for (const k of ['body', 'trim'] as const) {
      const sh = add(B.lods[1][k].clone(), proxy);
      sh.receiveShadow = false;
      sh.userData.shadowProxy = true;
    }
    if (split && spec) {
      const mats = { body: this.paint, glass: this.glass, trim: trimMat, chrome: chromeMat, lights: this.lightMat };
      for (const p of split.panels) {
        const group = new THREE.Group();
        group.position.copy(p.pivot);
        if (p.layers.body) addPivot(p.layers.body, p.pivot);
        for (const [k, geo] of Object.entries(p.layers)) {
          const m = new THREE.Mesh(geo!, mats[k as keyof typeof mats]);
          m.castShadow = k !== 'glass' && k !== 'lights';
          m.receiveShadow = true;
          group.add(m);
        }
        this.body.add(group);
        this.panels.push({ name: p.name, group, open: 0, target: 0, dihedral: !!spec.door?.dihedral });
      }
      const bayMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
      for (const k of ['front', 'rear'] as const) {
        const geo = split.bays[k];
        if (!geo) continue;
        const m = new THREE.Mesh(geo, bayMat);
        m.visible = false;
        m.receiveShadow = true;
        this.body.add(m);
        this.bays[k] = m;
      }
      this.engineAt = spec.engine === 'mid' ? 'rear' : 'front';
    }
    if (B && detail >= 1) this.bakedPanels(B, { body: this.paint, glass: this.glass, trim: trimMat, chrome: chromeMat, lights: this.lightMat });
    this.root.add(this.body);
    // cabin and steering wheel for detailed cars; shown when the glass is see-through
    if (detail >= 1 && B) {
      this.bakedCabin(B);
      if (B.manifest.engine) this.engineAt = B.manifest.engine;
      this.setSeeThrough(CarVisual.seeThrough);
    } else if (detail >= 1) {
      // a lofted body gets a cabin fitted to its own surfaces; the analytic profile keeps its own
      const ab = S.model ? bodyOf(S) : undefined;
      const ic = INTERIORS[this.mods.interior];
      const cols = ic && ic.seat >= 0 ? { seat: ic.seat, dash: ic.dash } : undefined;
      const st = styleOf({ S } as never);
      const it = ab ? fitCabin(ab, S, st.doors, !!st.brightTrim, cols) : buildInterior(carProfile(S), undefined, cols);
      const im = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
      this.interior = new THREE.Mesh(it.geo, im);
      this.interior.receiveShadow = true;
      this.body.add(this.interior);
      this.steeringWheel = new THREE.Group();
      this.steeringWheel.position.copy(it.wheelPos);
      this.steeringWheel.rotation.x = it.wheelTilt;
      this.steeringWheel.add(new THREE.Mesh(it.wheel, im));
      this.body.add(this.steeringWheel);
      this.seat.copy(it.seat);
      // eye: seated height above the hip, an arm's length behind the rim, at least 9 cm under the headliner
      const ez = Math.min(it.seat.z - 0.06, Math.max(it.wheelPos.z - 0.6, it.seat.z - 0.14)), roof = ab ? ab.topY(it.seat.x, ez) : S.roof;
      this.eye.set(it.seat.x, Math.min(it.seat.y + 0.7, roof - 0.09), ez);
      this.setSeeThrough(CarVisual.seeThrough);
    }
    const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide });
    const caliperMat = (this.caliperMat = new THREE.MeshStandardMaterial({ color: CALIPER_COLORS[this.mods.caliper]?.c ?? 0xffcc00, roughness: 0.35, metalness: 0.2 }));
    const caliperGeo = buildCaliperGeometry(wheelSpec(S, this.mods));
    // a baked wheel brings its own brakes
    const ownBrakes = bakedWheel(S, this.mods);
    for (const [z, front] of [[S.frontAxle, true], [S.rearAxle, false]] as [number, boolean][]) {
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * (trackAt(S, front) / 2 + 0.015 * this.mods.wheelOffset + (FLARE_TRACK[this.mods.flares] ?? 0)), S.wheelR, z);
        // negative camber: the top of the wheel leans in (steering yaw is applied outside it)
        pivot.rotation.z = side * (CAMBER[this.mods.camber] ?? 0);
        const spin = new THREE.Group();
        const wm = new THREE.Mesh(g.wheel, wheelMat);
        wm.castShadow = !(proxy && ownBrakes);
        if (B && proxy && ownBrakes) {
          const sh = new THREE.Mesh(B.wheels[1].clone(), proxy);
          sh.castShadow = true;
          spin.add(sh);
        }
        if (side < 0) wm.rotation.y = Math.PI;
        spin.add(wm);
        pivot.add(spin);
        // caliper: gripping the disc behind the axle (towards the car's centre), behind the spokes
        const cal = new THREE.Mesh(caliperGeo, caliperMat);
        if (side < 0) cal.rotation.y = Math.PI;
        const holder = new THREE.Group();
        holder.rotation.x = front ? -1.15 : 1.15;
        holder.add(cal);
        if (!ownBrakes) pivot.add(holder);
        else if (B?.caliper) {
          const own = new THREE.Mesh(B.caliper, wheelMat);
          if (side < 0) own.rotation.y = Math.PI;
          pivot.add(own);
        }
        this.root.add(pivot);
        this.wheels.push({ pivot, spin, front, side });
      }
    }
    // blob contact shadow
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const cg = c.getContext('2d')!;
    const gr = cg.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    cg.fillStyle = gr; cg.fillRect(0, 0, 64, 64);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(S.width * 1.35, S.length * 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    blob.position.y = 0.02;
    blob.renderOrder = 2;
    this.root.add(blob);
    this.setUnderglow(this.mods.underglow);
  }

  /** fit the visible parts of an exhaust system (0 factory .. 4 straight pipe) */
  /** a baked body's own doors, bonnet and boot lid on their hinges, and what is behind them */
  private bakedPanels(B: BakedCar, mats: Record<string, THREE.Material>) {
    const piv = B.manifest.pivots ?? {};
    const inner = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
    const fill = (group: THREE.Object3D, layers: Record<string, THREE.BufferGeometry>, pivot?: THREE.Vector3) => {
      for (const [k, geo] of Object.entries(layers)) {
        const g = geo.clone();
        if (k === 'body' && pivot) addPivot(g, pivot);
        else if (k === 'body') addPivot(g, new THREE.Vector3());
        const m = new THREE.Mesh(g, mats[k] ?? inner);
        // the mid level already casts the whole closed car's shadow
        m.castShadow = false;
        m.receiveShadow = true;
        group.add(m);
      }
    };
    for (const name of ['hood', 'trunk', 'trunkR', 'trunkL', 'doorR', 'doorL', 'doorR2', 'doorL2'] as const) {
      const layers = B.parts[name], at = piv[name];
      if (!layers || !at) continue;
      const group = new THREE.Group();
      group.position.fromArray(at);
      group.userData.baked = true;
      fill(group, layers, group.position);
      this.body.add(group);
      this.panels.push({ name, group, open: 0, target: 0, dihedral: !!B.manifest.dihedral && name.startsWith('door'), slide: B.manifest.slide && name.endsWith('2') && name.startsWith('door') ? group.position.clone() : undefined });
    }
    for (const [part, k] of [['bay', 'front'], ['boot', 'rear']] as const) {
      const layers = B.parts[part];
      if (!layers) continue;
      const group = new THREE.Group();
      fill(group, layers);
      group.visible = false;
      this.body.add(group);
      // a rear-engined car keeps its engine under the rear lid
      this.bays[B.manifest.engine === 'rear' ? (k === 'front' ? 'rear' : 'front') : k] = group;
    }
  }

  /** cabin, steering wheel, seat and eye of a baked body */
  private bakedCabin(B: BakedCar) {
    const S = this.shape, man = B.manifest;
    const im = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
    const fallback = B.interior && B.swheel ? undefined : buildInterior(carProfile(S));
    this.interior = new THREE.Mesh(B.interior ? B.interior.clone() : fallback!.geo, im);
    this.interior.receiveShadow = true;
    this.body.add(this.interior);
    // driver's hip: from the recipe, or a seated position under the front of the roof
    const drvX = Math.min(0.39, Math.max(0.25, S.width * 0.2));
    if (man.seat) this.seat.fromArray(man.seat);
    else this.seat.set(drvX, Math.max(S.sill + 0.2, S.belt - 0.42), S.cabinFront - S.windshield - 0.35);
    this.steeringWheel = new THREE.Group();
    let tilt = -0.45;
    if (B.swheel && man.steering) {
      const a = man.steering.axis;
      // the rim's axis in the file points at the driver; the group is tilted to it and spun about its own z
      tilt = Math.atan2(a[1], -a[2]);
      this.steeringWheel.position.fromArray(man.steering.pos);
      this.steeringWheel.add(new THREE.Mesh(B.swheel.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(-tilt)), im));
    } else {
      this.steeringWheel.position.set(this.seat.x, S.belt + 0.02, this.seat.z + 0.42);
      // a cabin that has its wheel modelled in keeps it (it does not turn); otherwise the generic one
      const w = new THREE.Mesh(fallback!.wheel, im);
      w.visible = !B.interior;
      this.steeringWheel.add(w);
    }
    this.steeringWheel.rotation.x = tilt;
    this.body.add(this.steeringWheel);
    const ez = Math.min(this.seat.z - 0.06, Math.max(this.steeringWheel.position.z - 0.6, this.seat.z - 0.14));
    this.eye.set(this.seat.x, Math.min(this.seat.y + 0.7, S.roof - 0.12), ez);
    if (man.eye) this.eye.fromArray(man.eye);
    if (B.interior) this.centreScreen(B);
  }

  /** the lit centre display: the image laid on the grid of points the builder dropped onto the modelled dashboard */
  private centreScreen(B: BakedCar) {
    const sc = B.manifest.screen;
    if (!sc) return;
    const upright = sc.aspect < 1, ta = upright ? INFOTAINMENT_TALL_ASPECT : INFOTAINMENT_ASPECT;
    // the image covers the display: whichever way it is too long, the middle of it is shown
    const ku = Math.min(1, sc.aspect / ta), kv = Math.min(1, ta / sc.aspect);
    const uv = new Float32Array(sc.cols * sc.rows * 2), idx: number[] = [];
    for (let j = 0; j < sc.rows; j++) {
      for (let i = 0; i < sc.cols; i++) {
        const k = j * sc.cols + i;
        uv[k * 2] = 0.5 + (i / (sc.cols - 1) - 0.5) * ku;
        uv[k * 2 + 1] = 0.5 + (j / (sc.rows - 1) - 0.5) * kv;
        if (i < sc.cols - 1 && j < sc.rows - 1) idx.push(k, k + 1, k + sc.cols, k + 1, k + sc.cols + 1, k + sc.cols);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sc.points), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: infotainmentTexture(upright), toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.body.add(m);
  }

  setExhaustSystem(level: number) {
    if (this.exhaustHw) { this.exhaustHw.removeFromParent(); this.exhaustHw.geometry.dispose(); this.exhaustHw = null; }
    this.exhaustHw = buildExhaustHardware(this.outlets, level, this.mods.tips, this.shape.length / 2, true, !!bakedOf(this.shape));
    if (this.exhaustHw) this.body.add(this.exhaustHw);
    this.exhaustLevel = level;
  }

  /** this car's flames, built the first time they are wanted (hi = full detail) */
  ensureFlames(hi: boolean) {
    return (this.flames ??= new ExhaustFlames(this.body, this.root, this.outlets, hi));
  }

  private glow?: THREE.Mesh;
  /** neon underglow: an additive pool of light on the ground under the car (no real light, so it costs nothing) */
  setUnderglow(i: number) {
    const col = UNDERGLOW[i]?.c ?? 0;
    if (!col) { if (this.glow) this.glow.visible = false; return; }
    if (!this.glow) {
      const S = this.shape, c = document.createElement('canvas');
      c.width = 64; c.height = 128;
      const g = c.getContext('2d')!;
      // brightest in a ring just inside the sills, fading out past the body
      for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
        const u = Math.abs(x - 31.5) / 32, v = Math.abs(y - 63.5) / 64;
        const d = Math.max(u, v * 1.05);
        const a = Math.max(0, 1 - Math.abs(d - 0.62) / 0.38) ** 1.6 * 0.95;
        g.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        g.fillRect(x, y, 1, 1);
      }
      const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5 });
      this.glow = new THREE.Mesh(new THREE.PlaneGeometry(S.width * 1.45, S.length * 1.18).rotateX(-Math.PI / 2), m);
      this.glow.position.y = 0.025;
      this.glow.renderOrder = 3;
      this.root.add(this.glow);
    }
    (this.glow.material as THREE.MeshBasicMaterial).color.setHex(col);
    this.glow.visible = true;
  }

  /** brighter at night, a faint tint by day */
  glowLevel(night: number) {
    if (this.glow?.visible) (this.glow.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * night;
  }

  setSmoked(on: boolean) { this.lightMat.uniforms.uSmoke.value = on ? 1 : 0; }

  /** open or close a panel ('doors' = both front doors); the hinges swing over the next half second */
  setPanel(name: PanelName | 'doors', open: boolean) {
    for (const p of this.panels) if (p.name === name || (name === 'doors' && p.name.startsWith('door')) || (name === 'trunk' && p.name.startsWith('trunk'))) p.target = open ? 1 : 0;
  }

  get hasPanels() { return this.panels.length > 0; }
  private get doorsOpen() { return this.panels.some((p) => p.name.startsWith('door') && p.open > 0.01); }

  /** swing the panels toward their targets, and show what is behind them while they are open */
  animatePanels(dt: number) {
    if (!this.panels.length) return;
    let changed = false;
    for (const p of this.panels) {
      if (p.open === p.target) continue;
      const d = p.target - p.open, step = dt * 2.2;
      p.open = Math.abs(d) < step ? p.target : p.open + Math.sign(d) * step;
      const e = p.open * p.open * (3 - 2 * p.open);
      const g = p.group;
      if (p.name === 'hood') g.rotation.set(-e * 0.95, 0, 0);
      else if (p.name === 'trunk') g.rotation.set(e * 1.05, 0, 0);
      else if (p.name.startsWith('trunk')) g.rotation.set(0, (p.name === 'trunkR' ? -1 : 1) * e * VAN_DOORS.swing, 0); // a van's cargo doors, hinged at the corners
      else {
        const s = p.name.startsWith('doorR') ? 1 : -1;
        // a sliding door pops out of its opening first, then runs back along the body
        if (p.slide) g.position.set(p.slide.x + s * VAN_DOORS.out * Math.min(1, e * 4), p.slide.y, p.slide.z - VAN_DOORS.travel * Math.max(0, e * 1.1 - 0.1));
        else if (p.dihedral) g.rotation.set(e * 1.25, -s * e * 0.3, 0, 'YXZ');
        else g.rotation.set(0, -s * e * 1.05, 0);
      }
      changed = true;
    }
    if (!changed) return;
    const open = (n: PanelName) => this.panels.some((p) => p.name.startsWith(n) && p.open > 0.01);
    if (this.bays.front) this.bays.front.visible = open('hood');
    if (this.bays.rear) this.bays.rear.visible = open('trunk');
    this.setSeeThrough(this.seeThroughOn);
  }

  /** the paint colour */
  get color() { return this.paint.color.getHex(); }

  /** paint finish (index into FINISHES) */
  setFinish(i: number) {
    const f = FINISHES[i] ?? FINISHES[0], p = this.paint;
    p.metalness = f.metalness; p.roughness = f.roughness; p.clearcoat = f.clearcoat;
    p.iridescence = f.iridescence ?? 0;
    p.iridescenceIOR = 1.6;
    p.envMapIntensity = f.chrome ? 2.2 : 1.25;
    p.needsUpdate = true;
  }

  /** second colour, livery and carbon panels */
  setLivery(m: Pick<CarMods, 'second' | 'livery' | 'carbon'>) {
    this.paintU.uSecond.value.setHex(PAINTS[m.second]?.c ?? 0xf4f4f2);
    this.paintU.uLivery.value = m.livery;
    this.paintU.uCarbon.value = CARBON[m.carbon]?.m ?? 0;
  }

  setCaliper(i: number) { this.caliperMat.color.setHex(CALIPER_COLORS[i]?.c ?? 0xffcc00); }

  /**
   * Tinted, see-through windows with the cabin visible (High/Ultra), or opaque dark glass.
   * The tint mod sets how dark the windows are.
   */
  setSeeThrough(on: boolean) {
    this.seeThroughOn = on;
    const see = (on || this.doorsOpen) && !!this.interior;
    const g = this.glass;
    g.transparent = see;
    g.opacity = see ? 0.8 + 0.18 * this.mods.tint : 1;
    g.envMapIntensity = see ? 2.4 : 1.6;
    g.depthWrite = !see;
    g.needsUpdate = true;
    if (this.interior) this.interior.visible = see;
    if (this.steeringWheel) this.steeringWheel.visible = see;
  }

  /**
   * Move the head/tail lights from another visual onto this one, so taking a new car
   * never adds lights to the scene (a changing light count recompiles every shader).
   */
  takeLightsFrom(other: CarVisual) {
    const spot = other.headlight, tail = (other as any).tailLight as THREE.PointLight | undefined;
    if (!spot) { this.addHeadlights(); return; }
    const S = this.shape;
    spot.position.set(0, S.nose + 0.1, S.length / 2 - 0.2);
    this.body.add(spot, spot.target);
    this.headlight = spot;
    other.headlight = undefined;
    configureHeadlight(spot, S, spot.castShadow);
    if (tail) {
      tail.position.set(0, S.tail, -S.length / 2 - 0.5);
      this.body.add(tail);
      (this as any).tailLight = tail;
      (other as any).tailLight = undefined;
    }
  }

  addHeadlights() {
    const S = this.shape;
    const N = NIGHT_LIGHT;
    // physically based falloff (decay 2); beam shape set by configureHeadlight
    const spot = new THREE.SpotLight(0xfff1dd, 0, N.headlightRange, N.headlightAngle, N.headlightPenumbra, 2);
    spot.position.set(0, S.nose + 0.1, S.length / 2 - 0.2);
    this.body.add(spot, spot.target);
    this.headlight = spot;
    configureHeadlight(spot, S, false);
    const tail = new THREE.PointLight(0xff1010, 0, 7, 2);
    tail.position.set(0, S.tail, -S.length / 2 - 0.5);
    this.body.add(tail);
    (this as any).tailLight = tail;
  }
}

let cookie: THREE.Texture | null = null;
/**
 * Low-beam pattern projected by the headlight: brightest in a band just below the horizon,
 * fading towards the bumper (so the road right in front is not a blown-out disc despite the
 * inverse-square falloff) and a cut-off above the horizon, slightly darker at the sides.
 */
function lowBeamCookie() {
  if (cookie) return cookie;
  const n = 128, c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d')!;
  const img = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n) * 2 - 1;
    const up = 1 - (j + 0.5) / n; // 0 = bottom of the beam, 1 = top
    const below = Math.max(0, 0.5 - up) / 0.5;
    let b = up > 0.53 ? 0.05 + 0.3 * Math.max(0, 0.56 - up) / 0.03 : Math.pow(1 - below, 2.6);
    b *= 1 - 0.4 * u * u;
    const o = (j * n + i) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(255 * Math.min(1, Math.max(0, b)));
    img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  cookie = new THREE.CanvasTexture(c);
  return cookie;
}

/**
 * Shape the player's headlight. shaped = projected low-beam pattern with shadows (High/Ultra);
 * otherwise a narrow soft cone aimed down the road (projected patterns need a shadow map).
 */
export function configureHeadlight(spot: THREE.SpotLight, S: CarShape, shaped: boolean) {
  const N = NIGHT_LIGHT;
  spot.castShadow = shaped;
  spot.map = shaped ? lowBeamCookie() : null;
  if (shaped) {
    spot.angle = N.beamAngle; spot.penumbra = 0.5;
    spot.shadow.mapSize.set(N.beamShadowSize, N.beamShadowSize);
    spot.shadow.bias = -0.0006;
    spot.shadow.camera.near = 0.4;
    spot.target.position.set(0, S.nose + 0.1, S.length / 2 + 45); // level: the pattern does the aiming
  } else {
    spot.angle = N.headlightAngle; spot.penumbra = N.headlightPenumbra;
    spot.target.position.set(0, 0.15, S.length / 2 + N.headlightAim);
  }
  spot.distance = N.headlightRange;
  spot.userData.intensity = shaped ? N.beamIntensity : N.headlightIntensity;
}
