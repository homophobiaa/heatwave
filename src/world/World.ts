import * as THREE from 'three';
import { RoadNetwork } from './roads/RoadNetwork';
import { buildRoadMeshes } from './roads/RoadMesh';
import { StaticColliders } from '../physics/Colliders';
import { createTerrain, createWater } from './Terrain';
import { BuildingSystem, type Spots } from './Buildings';
import { Props } from './Props';
import { createPalms, createBushes } from './Vegetation';
import { buildCarGeometry, placedWheel, isLeanCars } from '../vehicles/CarModel';
import { allCarsReady, carReady } from '../vehicles/carBuilds';
import { vehicle, VEHICLES } from '../vehicles/Vehicles';
import { pickVehicle, pickPaint, isCustom, trafficDistrict } from '../vehicles/Spawner';
import { RNG } from '../utils/math';
import { PALETTE } from '../config';
import { KINDS } from './roads/roadTypes';
import { chunkedInstances, type InstSpec, type CullEntry } from '../utils/chunked';
import type { Col } from '../physics/Colliders';
import { Detail } from './Detail';
import { GrassField } from './Grass';
import { Venues } from './venues/Venues';
import { Life } from './Life';
import { Garages } from '../garage/Garages';
import { registerPois } from './pois';
import { Dealers } from '../dealer/Dealers';
import { mergeGeos } from '../utils/mergeGeos';

export interface ParkedCar { x: number; z: number; h: number; ang: number; shape: string; color: number; parts: InstSpec[]; col: Col; taken: boolean }

/**
 * Let the loading screen repaint before the next long synchronous step: wait for a frame (or 50 ms
 * if the tab is in the background, where frames do not come) and then a macrotask.
 */
let lastPaint = 0;
const tick = () => new Promise<void>((r) => {
  // a hidden tab shows nothing and throttles timers to ~1 s: do not wait there at all; and repaint
  // at most ~10 times a second (each repaint costs a frame)
  if (document.hidden || performance.now() - lastPaint < 100) { r(); return; }
  let done = false;
  const go = () => { if (!done) { done = true; lastPaint = performance.now(); setTimeout(r, 0); } };
  requestAnimationFrame(go);
  setTimeout(go, 50);
});

export class World {
  group = new THREE.Group();
  net!: RoadNetwork;
  colliders = new StaticColliders();
  props!: Props;
  palms!: THREE.Group;
  grass!: GrassField;
  venues!: Venues;
  buildingCount = 0;
  life!: Life;
  garages!: Garages;
  dealers!: Dealers;
  parked: ParkedCar[] = [];
  /** distance bands of the parked cars' detailed (near) and simple (far) chunks */
  private parkedNear: CullEntry[] = [];
  private parkedFar: CullEntry[] = [];

  /** parked cars within this distance use the detailed model */
  setCarNear(d: number) {
    for (const e of this.parkedNear) e.max = d;
    for (const e of this.parkedFar) e.min = d;
  }

  /** nearest untaken parked car within range */
  nearestParked(x: number, z: number, range: number) {
    let best: ParkedCar | null = null, bd = range;
    for (const p of this.parked) {
      if (p.taken) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** remove a parked car from the world (player is taking it) */
  takeParked(p: ParkedCar) {
    p.taken = true;
    this.colliders.disable(p.col);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const part of p.parts) {
      if (!part.ref) continue;
      part.ref.mesh.setMatrixAt(part.ref.index, zero);
      part.ref.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  async build(progress: (p: number, msg: string) => void, vegetation: number) {
    progress(0.02, 'Surveying Leonida');
    await tick();
    this.net = new RoadNetwork();
    progress(0.06, 'Paving roads');
    await tick();
    const roads = buildRoadMeshes(this.net, this.colliders);
    this.group.add(roads.roadMesh, roads.walkMesh, roads.concreteMesh);
    progress(0.12, 'Shaping coastline');
    await tick();
    const terrain = createTerrain();
    this.group.add(terrain);
    this.group.add(createWater());
    // world edge walls
    for (const [x, z, hx, hz] of [[0, -1790, 1800, 5], [0, 1790, 1800, 5], [-1790, 0, 5, 1800], [1790, 0, 5, 1800]]) this.colliders.addBox(x, z, hx, hz, 0, -50, 200, 'wall');
    const spots: Spots = { palms: [], bushes: [], seating: [], parked: [], ac: [], hedges: [], clear: [] };
    progress(0.18, 'Opening garages, dealerships and clubs');
    await tick();
    // props first (lamps/palms colliders keep lots clear of furniture)
    this.props = new Props(this.net, this.colliders, spots);
    // tuning garages claim their plots before the buildings fill the lots
    this.garages = new Garages(this.net, this.colliders).build();
    this.group.add(this.garages.group);
    this.dealers = new Dealers(this.net, this.colliders).build();
    this.group.add(this.dealers.group);
    this.venues = new Venues(this.net, this.colliders).build(spots.parked);
    this.group.add(this.venues.group);
    registerPois(this.net, this.garages.list, this.dealers.list, this.venues.list);
    progress(0.24, 'Raising Art Deco hotels');
    await tick();
    const bs = new BuildingSystem(this.net, this.colliders, spots);
    await bs.generate(tick);
    this.buildingCount = bs.count;
    this.group.add(bs.group);
    progress(0.38, 'Lighting neon');
    await tick();
    await this.props.build(tick);
    this.group.add(this.props.group);
    progress(0.44, 'Planting palms and trees');
    await tick();
    const detail = new Detail(this.net, this.colliders, spots).build().group;
    this.group.add(detail);
    progress(0.5, 'Growing grass');
    await tick();
    // grass grows only where nothing is drawn over the terrain
    this.grass = new GrassField(terrain, [roads.roadMesh, roads.walkMesh, roads.concreteMesh, this.garages.group, this.dealers.group, bs.group, this.props.group, detail, this.venues.group]);
    this.group.add(this.grass.group);
    progress(0.54, 'Filling the sidewalks');
    await tick();
    this.life = new Life(this.net).build();
    this.group.add(this.life.group);
    this.addStreetParking(spots);
    this.garages.releaseDriveways();
    this.dealers.releaseDriveways();
    this.venues.releaseReserved();
    // keep garage driveways and dealer forecourts clear of parked cars
    spots.parked = spots.parked.filter((p) => this.garages.list.every((g) => Math.hypot(p.x - g.front.x, p.z - g.front.z) > 11)
      && this.dealers.list.every((d) => Math.hypot(p.x - d.x, p.z - d.z) > 22) && this.venues.keepsClear(p.x, p.z));
    this.palms = createPalms(spots.palms, vegetation);
    this.group.add(this.palms);
    this.group.add(createBushes(spots.bushes, spots.hedges));
    progress(0.56, 'Parking supercars');
    await tick();
    this.group.add(await this.createParkedCars(spots.parked, (f, name) => progress(0.56 + 0.1 * f, `Parking supercars · ${name}`)));
    progress(0.66, 'Hiring the staff');
    await tick();
    this.venues.prebuildStaff();
    progress(0.67, 'Polishing chrome');
    await tick();
    // authored car bodies take a moment to build: have them all now rather than when one first
    // drives by (the workers started on them at the beginning of the load; see carBuilds.ts)
    // (low vehicle detail never shows the near model on parked or traffic cars: it is left to
    // finish in the background and is only used when one of those cars is knocked loose)
    const lods = isLeanCars() ? [1] : [0, 1];
    await allCarsReady((f) => progress(0.67 + 0.04 * f, 'Polishing chrome'), lods);
    const models = VEHICLES.filter((d) => d.shape.model);
    for (let i = 0; i < models.length; i++) {
      for (const lod of lods) buildCarGeometry(models[i].shape, lod ? 0.55 : 0.85, { lod }).wheel.dispose();
      await tick();
    }
  }

  private addStreetParking(spots: Spots) {
    const r = new RNG(42);
    for (const e of this.net.edges) {
      if (e.kind !== 'oceandrive' && e.kind !== 'street') continue;
      const k = KINDS[e.kind];
      const tA = this.net.nodes[e.a].trim + 8, tB = this.net.nodes[e.b].trim + 8;
      for (let s = tA; s < e.length - tB; s += 7.8) {
        if (!r.chance(e.kind === 'oceandrive' ? 0.55 : 0.25)) continue;
        const p = this.net.pointAt(e, s);
        const sd = r.pick([-1, 1]);
        const off = k.median / 2 + k.lanes * k.laneW + k.shoulder * 0.5 + 0.2;
        const x = p.x - p.tz * off * sd, z = p.z + p.tx * off * sd;
        const ang = Math.atan2(p.tx * sd, p.tz * sd);
        spots.parked.push({ x, z, ang, h: p.h + 0.05 });
      }
    }
  }

  /** parked cars, instanced per model; reports each model as it is built (the slowest load step) */
  private async createParkedCars(list: { x: number; z: number; ang: number; h: number }[], report: (f: number, name: string) => void = () => {}) {
    const g = new THREE.Group();
    const r = new RNG(7);
    // roster cars chosen per district (everyday cars mostly; luxury ones by the beach and marina)
    const byId = new Map<string, { x: number; z: number; ang: number; h: number; color: number }[]>();
    // each 90 m block draws from a short list of models, so one block never holds more than a
    // handful of distinct cars (every distinct model in a block costs its own draw calls)
    const blocks = new Map<string, ReturnType<typeof pickVehicle>[]>();
    for (const p of list) {
      const key = `${Math.floor(p.x / 90)},${Math.floor(p.z / 90)}`;
      let pal = blocks.get(key);
      if (!pal) {
        const dist = trafficDistrict(p.x, p.z);
        blocks.set(key, (pal = Array.from({ length: 4 }, () => pickVehicle(r, dist, true))));
      }
      const d = pal[r.int(0, pal.length - 1)];
      const color = pickPaint(r, d, isCustom(r, d));
      let arr = byId.get(d.id);
      if (!arr) byId.set(d.id, (arr = []));
      arr.push({ ...p, color });
    }
    const shapes = [...byId.keys()];
    const groups = shapes.map((id) => byId.get(id)!);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.5 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0c1218, roughness: 0.05, metalness: 0.6 });
    const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    const wheelM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide });
    for (let si = 0; si < shapes.length; si++) {
      const name = shapes[si];
      const list2 = groups[si];
      if (!list2.length) continue;
      const def = vehicle(name);
      report(si / shapes.length, `${def.make} ${def.model}`);
      if (def.shape.model) await carReady(def.id, isLeanCars() ? [1] : [0, 1]);
      await tick();
      const S = def.shape;
      const cols: Col[] = [];
      const specs = list2.map((p) => {
        q.setFromAxisAngle(up, p.ang);
        cols.push(this.colliders.addBox(p.x, p.z, S.width / 2, S.length / 2, p.ang, p.h - 0.5, p.h + 1.6, 'car'));
        return { matrix: new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.h, p.z), q.clone(), new THREE.Vector3(1, 1, 1)), color: new THREE.Color(p.color) } as InstSpec;
      });
      // two levels of detail in matching 90 m chunks: detailed close up, simple further out
      const parts: InstSpec[][] = specs.map(() => []);
      for (const lod of [0, 1]) {
        const cg = buildCarGeometry(S, lod === 0 ? 0.85 : 0.6, { lod });
        const wheels: THREE.BufferGeometry[] = [];
        for (const z of [S.frontAxle, S.rearAxle]) for (const sx of [-1, 1]) wheels.push(placedWheel(cg.wheel, S, sx, z));
        const chromeG = cg.chrome.clone();
        chromeG.setAttribute('color', new THREE.BufferAttribute(new Float32Array(chromeG.getAttribute('position').count * 3).fill(0.78), 3));
        const bodyS = lod === 0 ? specs : specs.map((sp) => ({ matrix: sp.matrix, color: sp.color }));
        const glassS: InstSpec[] = specs.map((sp) => ({ matrix: sp.matrix }));
        const trimS: InstSpec[] = specs.map((sp) => ({ matrix: sp.matrix }));
        const wheelS: InstSpec[] = specs.map((sp) => ({ matrix: sp.matrix }));
        const band = lod === 0 ? { chunk: 90, maxDist: 70, fixed: true, entries: this.parkedNear } : { chunk: 90, minDist: 70, entries: this.parkedFar };
        const far = (d: number) => (lod === 0 ? band : { ...band, maxDist: d });
        g.add(chunkedInstances(cg.body, paint, bodyS, far(650)));
        g.add(chunkedInstances(cg.glass, glass, glassS, { cast: false, ...far(650) }));
        g.add(chunkedInstances(mergeGeos([cg.trim, chromeG, cg.lights]), trim, trimS, { cast: false, ...far(400) }));
        g.add(chunkedInstances(mergeGeos(wheels), wheelM, wheelS, { cast: false, ...far(400) }));
        specs.forEach((_, i) => parts[i].push(bodyS[i], glassS[i], trimS[i], wheelS[i]));
      }
      list2.forEach((p, i) => {
        this.parked.push({ x: p.x, z: p.z, h: p.h, ang: p.ang, shape: name, color: specs[i].color!.getHex(), parts: parts[i], col: cols[i], taken: false });
      });
    }
    report(1, 'done');
    return g;
  }
}
