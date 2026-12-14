import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarShape } from './CarModel';
import type { Layered } from './panels';
import type { Outlet } from './exhaustOutlets';

/*
 * Car bodies: made offline from real 3D models by scripts/build_vehicles.py and shipped as
 * public/cars/<id>.glb with a <id>.json manifest. A body comes as five layers (paint, glass, trim,
 * chrome, lights) at three levels of detail, so paint, lights, dents, traffic, parking and the
 * dealer treat every car alike. It also brings its own wheel, cabin, opening panels and measured
 * dimensions.
 *
 * A car names its body in `shape.baked`. There is no other kind of body: a file that is missing or
 * broken is replaced by another car's body (with a warning), so the game still runs.
 */

/** levels of detail in a baked file: 0 the player's car and close-ups, 1 traffic and parked cars nearby, 2 far away */
export const BAKED_LODS = 3;

export interface BakedManifest {
  id: string;
  local?: boolean;
  wheelCentres?: Record<string, number[]>;
  version: number;
  dims: Record<string, number>;
  lamps: { head?: number[]; tail?: number[] };
  /** steering wheel pivot and rim axis (body space), when the file has the wheel as its own mesh */
  steering: { pos: number[]; axis: number[] } | null;
  /** driver's hip point (body space), when the recipe gives it */
  seat?: number[];
  /** the driver's eye, where the recipe measured it in the cabin (otherwise it is placed from the seat) */
  eye?: number[];
  /** doors that swing up and out (the Jarl's) instead of round a vertical hinge */
  dihedral?: boolean;
  /** a van: the second pair of side doors slides back along the body instead of swinging */
  slide?: boolean;
  /** the centre display: a cols x rows grid of points (x, y, z per point, rows from the bottom) lying on the dashboard */
  screen?: { cols: number; rows: number; points: number[]; aspect: number };
  outlets?: Outlet[];
  engine?: 'front' | 'rear';
  /** 'front': the front lid is hinged at the nose and opens from the windscreen side */
  hoodHinge?: 'front';
  parts: string[];
  /** hinge point (body space) of each opening panel among the parts: hood, trunk, doorR, doorL */
  pivots?: Record<string, number[]>;
  /** parts that only show with a panel open: 'bay' under the bonnet, 'boot' under the boot lid */
  bays?: string[];
  tris: Record<string, number>[];
  trisTotal: number[];
  hasInterior: boolean;
  credit: { name?: string; author?: string; licence?: string; url?: string; notes?: string };
}

export interface BakedCar {
  manifest: BakedManifest;
  /** the five body layers at each level of detail */
  lods: Layered[];
  /** one wheel (axle along X, outer face +X, centred) at each level of detail */
  wheels: THREE.BufferGeometry[];
  interior?: THREE.BufferGeometry;
  /** opening panels (relative to their hinge) and bays, by part name then layer (the body layers and 'interior') */
  parts: Record<string, Record<string, THREE.BufferGeometry>>;
  /** steering wheel, centred on its pivot */
  swheel?: THREE.BufferGeometry;
  /** brake caliper of one wheel, centred on the wheel: it steers with the wheel but does not spin */
  caliper?: THREE.BufferGeometry;
  /** load time and size, for the inspector */
  stats: { ms: number; bytes: number };
}

const CARS = new Map<string, BakedCar>();
const LAYERS = ['body', 'glass', 'trim', 'chrome', 'lights'] as const;
/** the shape numbers a baked car overrides with its measured ones */
const DIM_KEYS = ['length', 'width', 'frontAxle', 'rearAxle', 'wheelR', 'track', 'sill', 'belt', 'hood', 'nose', 'deck', 'tail', 'roof', 'cabinFront', 'cabinRear', 'windshield', 'fastback'] as const;

/** a shape's loaded body (undefined only before loadBakedCars has finished) */
export function bakedOf(S: CarShape): BakedCar | undefined {
  return CARS.get(S.baked);
}
export function bakedCars() { return CARS; }

/** the file's compact attributes as the plain float ones every car system expects (dents write into them) */
function plain(src: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry();
  const p = src.getAttribute('position'), n = src.getAttribute('normal'), c = src.getAttribute('color');
  const N = p.count;
  const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), col = new Float32Array(N * 3), uv = new Float32Array(N * 2);
  const k = new THREE.Color();
  for (let i = 0; i < N; i++) {
    pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i);
    const x = n.getX(i), y = n.getY(i), z = n.getZ(i), l = Math.hypot(x, y, z) || 1;
    nor[i * 3] = x / l; nor[i * 3 + 1] = y / l; nor[i * 3 + 2] = z / l;
    // stored as sRGB bytes; the game's vertex colours are linear
    if (c) { k.setRGB(c.getX(i), c.getY(i), c.getZ(i), THREE.SRGBColorSpace); col[i * 3] = k.r; col[i * 3 + 1] = k.g; col[i * 3 + 2] = k.b; } else col.fill(1, i * 3, i * 3 + 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ix = src.index!.array;
  g.setIndex(new THREE.BufferAttribute(N > 65535 ? new Uint32Array(ix) : new Uint16Array(ix), 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** a layer a car does not have: one hidden triangle, so merges and instancing need no special case */
function nothing() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setIndex([0, 1, 2]);
  g.computeBoundingSphere();
  return g;
}

async function loadOne(id: string, base: string): Promise<BakedCar | null> {
  const t0 = performance.now();
  const mr = await fetch(`${base}cars/${id}.json`);
  // the dev server answers a missing file with the page itself: only JSON counts
  if (!mr.ok || !(mr.headers.get('content-type') ?? '').includes('json')) return null;
  const manifest = (await mr.json()) as BakedManifest;
  if (manifest.id !== id || !manifest.dims || !manifest.trisTotal) return null;
  if (manifest.local && (!DIM_KEYS.every(k => Number.isFinite(manifest.dims[k])) ||
      !manifest.lamps?.head || !manifest.lamps?.tail || manifest.version !== 1)) return null;
  const gr = await fetch(`${base}cars/${id}.glb`);
  if (!gr.ok) return null;
  const buf = await gr.arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  const found = new Map<string, THREE.BufferGeometry>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) found.set(m.name, m.geometry);
  });
  // the loader strips dots from node names, so a part's mesh 'hood.body_lod0' arrives as 'hoodbody_lod0'
  const take = (name: string) => { const g = found.get(name) ?? found.get(name.replace('.', '')); return g ? plain(g) : undefined; };
  const lods: Layered[] = [];
  const wheels: THREE.BufferGeometry[] = [];
  for (let l = 0; l < BAKED_LODS; l++) {
    const L = {} as Layered;
    for (const k of LAYERS) L[k] = take(`${k}_lod${l}`) ?? nothing();
    lods.push(L);
    const w = take(`wheel_lod${l}`);
    if (!w) return null;
    wheels.push(w);
  }
  if (!found.has('body_lod0')) return null;
  const parts: BakedCar['parts'] = {};
  for (const p of manifest.parts ?? []) {
    for (const k of [...LAYERS, 'interior']) {
      const g = take(`${p}.${k}_lod0`);
      if (g) (parts[p] ??= {})[k] = g;
    }
  }
  const car: BakedCar = { manifest, lods, wheels, parts, interior: take('interior_lod0'), swheel: take('swheel_lod0'), caliper: take('caliper_lod0'), stats: { ms: 0, bytes: buf.byteLength } };
  found.forEach((g) => g.dispose());
  car.stats.ms = performance.now() - t0;
  return car;
}

/**
 * Load the bodies the roster names (in parallel) and give each car its measured dimensions.
 * Must finish before anything reads a car's shape (physics, colliders, the world's parked cars).
 * A body that is missing or fails to load gets another car's body as a stand-in; with no body at
 * all there is nothing to draw a car with, and loading fails.
 */
export async function loadBakedCars(shapes: CarShape[], base = import.meta.env.BASE_URL) {
  const ids = [...new Set(shapes.map((s) => s.baked).filter((x) => !CARS.has(x)))];
  const local = new Set<string>();
  if (import.meta.env.DEV && ids.length) {
    try {
      const r = await fetch(base + 'local/cars/index.json');
      if (r.ok && r.headers.get('content-type')?.includes('json')) {
        const index: unknown = await r.json();
        if (Array.isArray(index)) for (const id of index) if (ids.includes(id)) local.add(id);
      }
    } catch { /* optional */ }
  }
  const missing: string[] = [];
  await Promise.all(ids.map(async (id) => {
    if (local.has(id)) {
      try {
        const override = await loadOne(id, base + 'local/');
        if (override?.manifest.local) { CARS.set(id, override); return; }
      } catch (e) { console.warn('Skipping unreadable local car', id, e); }
    }
    try {
      const car = await loadOne(id, base);
      if (car) CARS.set(id, car);
      else missing.push(id);
    } catch (e) {
      console.warn('car model failed to load', id, e);
      missing.push(id);
    }
  }));
  if (missing.length) {
    const standIn = CARS.values().next().value;
    if (!standIn) throw new Error('no car models could be loaded (public/cars is missing or unreadable)');
    console.warn(`car models missing: ${missing.join(', ')}; using '${standIn.manifest.id}' in their place`);
    for (const id of missing) CARS.set(id, standIn);
  }
  for (const S of shapes) {
    const car = bakedOf(S);
    if (!car) continue;
    const d = car.manifest.dims, o = S as unknown as Record<string, number>;
    for (const k of DIM_KEYS) if (Number.isFinite(d[k])) o[k] = d[k];
  }
}
