import * as THREE from 'three';
import { NIGHT_LIGHT, VAN_DOORS } from '../config';
import { withStock, RIM_COLORS, CALIPER_COLORS, FINISHES, PAINTS, CAMBER, UNDERGLOW, type CarMods } from './CarMods';
import { STOCK_PERF, type PerfMods } from './Performance';
import { buildWheelGeometry, buildCaliperGeometry, rimRadius, type WheelSpec } from './Wheel';
import { paintUniforms, patchPaint, addPivot, CARBON, type PaintUniforms } from './paintShader';
import type { PanelName } from './panels';
import { fallbackOutlets, type Outlet } from './exhaustOutlets';
import { buildExhaustHardware, ExhaustFlames } from './ExhaustFx';
import { bakedOf, type BakedCar } from './baked';
import { infotainmentTexture, INFOTAINMENT_ASPECT, INFOTAINMENT_TALL_ASPECT } from './infotainment';

/**
 * A car's body: the name of its model (public/cars/<baked>.glb, see baked.ts) and the dimensions
 * the rest of the game works from. Car forward = +Z, origin at ground under centre. The numbers
 * written in the roster are replaced by the ones measured from the model when it loads.
 */
export interface CarShape {
  /** the body model (public/cars/<name>.glb and .json) */
  baked: string;
  length: number; width: number;
  frontAxle: number; rearAxle: number; wheelR: number; track: number;
  sill: number; belt: number; hood: number; nose: number; deck: number; tail: number;
  roof: number; cabinFront: number; cabinRear: number; windshield: number; fastback: number;
  /** garage rims: design (index into the wheel styles), rim radius and tyre width (m), when not the defaults */
  wheel?: { style?: number; rimR?: number; width?: number; color?: number };
}

/** every car's body by its roster id (filled by Vehicles.ts) */
export const SHAPES: Record<string, CarShape> = {};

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

/** wheel track at an axle: the models measure the front and rear separately */
export function trackAt(S: CarShape, front: boolean) {
  const d = bakedOf(S)?.manifest.dims;
  return (d && (front ? d.trackFront : d.trackRear)) || S.track;
}

/** whether a car is drawn with its model's own wheel (a garage rim replaces it) */
export function ownWheel(m: CarMods) { return !(m.rim > 0); }

/** a car's loaded model: every roster car has one once loadBakedCars has run (a missing file gets a stand-in) */
function modelOf(S: CarShape): BakedCar {
  const B = bakedOf(S);
  if (!B) throw new Error(`car model '${S.baked}' is not loaded`);
  return B;
}

/**
 * Low vehicle detail: parked and traffic cars use the mid level even up close, which is far
 * lighter to draw and to hold in memory. Set before the world builds; the player's car
 * (detail >= 1) is never affected.
 */
let leanCars = false;
export function setLeanCars(on: boolean) { leanCars = on; }
export function isLeanCars() { return leanCars; }

/** a car's layers at a level of detail: 0 the player's car and close-ups, 1 instanced cars nearby, 2 far away */
export function buildCarGeometry(S: CarShape, detail = 1, opts: CarBuildOptions = {}): CarGeometry {
  let lod = opts.lod ?? (detail >= 0.8 ? 0 : 1);
  if (leanCars && detail < 1 && !opts.mods) lod = 1;
  const B = modelOf(S);
  const mods = withStock(opts.mods);
  const l = detail >= 1 ? 0 : lod === 0 ? 1 : 2, L = B.lods[l];
  const wheel = ownWheel(mods) ? B.wheels[l].clone() : buildWheelGeometry(wheelSpec(S, mods, detail >= 1));
  return { body: L.body.clone(), glass: L.glass.clone(), trim: L.trim.clone(), chrome: L.chrome.clone(), lights: L.lights.clone(), wheel, shape: S };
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
  /** opening panels (near detail): hinge group, how open it is and where it is going */
  panels: { name: PanelName; group: THREE.Group; open: number; target: number; dihedral: boolean; slide?: THREE.Vector3 }[] = [];
  /** engine bay or boot behind the front and rear lids, shown while they are open */
  bays: { front?: THREE.Object3D; rear?: THREE.Object3D } = {};
  /** where the engine is, for cameras: under the front lid or the rear one */
  engineAt: 'front' | 'rear' = 'front';
  /** a front lid hinged at the nose */
  private hoodFwd = false;
  /** where the exhaust leaves the body (body space) */
  outlets: Outlet[] = [];
  /** the exhaust system whose hardware is fitted (-1 none built yet), and that hardware */
  exhaustLevel = -1;
  private exhaustHw: THREE.Mesh | null = null;
  /** flames from the outlets (built on first use) */
  flames: ExhaustFlames | null = null;
  private seeThroughOn = false;

  constructor(shapeName: string, color = 0xff2d7a, detail = 1.4, mods?: Partial<CarMods>) {
    const S = (this.shape = SHAPES[shapeName]);
    this.shapeName = shapeName;
    this.mods = withStock(mods);
    const g = buildCarGeometry(S, detail, { mods: this.mods });
    const B = modelOf(S);
    // the model's recipe lists its real tips; an empty list means it has none (electric)
    this.outlets = B.manifest.outlets ?? fallbackOutlets(S.length / 2, S.track);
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
    const lay = g;
    addPivot(lay.body, new THREE.Vector3());
    // a body up close is far too dense to draw again into the shadow map: its mid level casts instead
    const proxy = detail >= 1 ? new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }) : null;
    add(lay.body, this.paint, !proxy);
    add(lay.glass, this.glass, false);
    add(lay.trim, trimMat, !proxy);
    add(lay.chrome, chromeMat, !proxy);
    add(lay.lights, this.lightMat, false);
    if (proxy) for (const k of ['body', 'trim'] as const) {
      const sh = add(B.lods[1][k].clone(), proxy);
      sh.receiveShadow = false;
      sh.userData.shadowProxy = true;
    }
    if (detail >= 1) this.bakedPanels(B, { body: this.paint, glass: this.glass, trim: trimMat, chrome: chromeMat, lights: this.lightMat });
    this.root.add(this.body);
    // cabin and steering wheel for detailed cars; shown when the glass is see-through
    if (detail >= 1) {
      this.bakedCabin(B);
      if (B.manifest.engine) this.engineAt = B.manifest.engine;
      this.setSeeThrough(CarVisual.seeThrough);
    }
    const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide });
    const caliperMat = (this.caliperMat = new THREE.MeshStandardMaterial({ color: CALIPER_COLORS[this.mods.caliper]?.c ?? 0xffcc00, roughness: 0.35, metalness: 0.2 }));
    const caliperGeo = buildCaliperGeometry(wheelSpec(S, this.mods));
    // the model's own wheel brings its own brakes
    const ownBrakes = ownWheel(this.mods);
    for (const [z, front] of [[S.frontAxle, true], [S.rearAxle, false]] as [number, boolean][]) {
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * (trackAt(S, front) / 2 + 0.015 * this.mods.wheelOffset), S.wheelR, z);
        // negative camber: the top of the wheel leans in (steering yaw is applied outside it)
        pivot.rotation.z = side * (CAMBER[this.mods.camber] ?? 0);
        const spin = new THREE.Group();
        const wm = new THREE.Mesh(g.wheel, wheelMat);
        wm.castShadow = !(proxy && ownBrakes);
        if (proxy && ownBrakes) {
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
        else if (B.caliper) {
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

  /** the model's own doors, bonnet and boot lid on their hinges, and what is behind them */
  private bakedPanels(B: BakedCar, mats: Record<string, THREE.Material>) {
    const piv = B.manifest.pivots ?? {};
    this.hoodFwd = B.manifest.hoodHinge === 'front';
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
    if (B.interior) {
      this.interior = new THREE.Mesh(B.interior.clone(), im);
      this.interior.receiveShadow = true;
      this.body.add(this.interior);
    }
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
      // a cabin that has its wheel modelled in keeps it there (it does not turn)
      this.steeringWheel.position.set(this.seat.x, S.belt + 0.02, this.seat.z + 0.42);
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

  /** fit the visible parts of an exhaust system (0 factory .. 4 straight pipe) */
  setExhaustSystem(level: number) {
    if (this.exhaustHw) { this.exhaustHw.removeFromParent(); this.exhaustHw.geometry.dispose(); this.exhaustHw = null; }
    this.exhaustHw = buildExhaustHardware(this.outlets, level, true);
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
      if (p.name === 'hood') g.rotation.set(this.hoodFwd ? e * 0.8 : -e * 0.95, 0, 0);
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
