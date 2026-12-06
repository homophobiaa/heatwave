import * as THREE from 'three';
import { wrapAngle } from '../utils/math';
import { World } from '../world/World';
import { Environment, TIMES, type TimeOfDay } from '../rendering/Environment';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { SKY_UNIFORMS } from '../rendering/Sky';
import { Input } from '../input/Input';
import { VehiclePhysics } from '../vehicles/VehiclePhysics';
import { CarVisual, configureHeadlight } from '../vehicles/CarModel';
import { vehicle, hasVehicle, baseConfig, carConfig, DEFAULT_VEHICLE } from '../vehicles/Vehicles';
import { GarageMenu } from '../garage/GarageMenu';
import type { Garage } from '../garage/Garages';
import { DealerMenu } from '../dealer/DealerMenu';
import type { Dealer } from '../dealer/Dealers';
import { STOCK_PERF } from '../vehicles/Performance';
import { withStock } from '../vehicles/CarMods';
import { ChaseCamera } from '../camera/ChaseCamera';
import { AudioSystem } from '../audio/AudioSystem';
import { Minimap } from '../ui/Minimap';
import { createBaseMap, Router, BigMap, routeLen, type Pt } from '../ui/WorldMap';
import { Smoke, SkidMarks } from '../vehicles/Effects';
import { districtAt, shoreEast, urbanFactor } from '../world/geo';
import { PHYSICS_HZ, QUALITY_PRESETS, RENDER_SCALES, type Quality } from '../config';
import { Traffic } from '../traffic/Traffic';
import { distanceCull, CULL_SCALE, CULL_LIST } from '../utils/chunked';
import { PerfStats, gpuLabel } from './Perf';
import { PerfOverlay, fmt } from '../ui/PerfOverlay';
import { Benchmark } from './Benchmark';
import { OnFoot } from '../player/OnFoot';
import type { ParkedCar } from '../world/World';
import type { Col } from '../physics/Colliders';
import { WeaponFX } from '../weapons/WeaponFX';
import { Weapons, WEAPON_ORDER } from '../weapons/Weapons';
import { WEAPON_CONFIG, COMBAT_CONFIG, NIGHT_LIGHT, GARAGE_CONFIG, CLEANUP_CONFIG } from '../config';
import { newCarState, damageCar, hurryFuse, updateCarState, poseWreck, charVisual, carEffects, type CarState } from '../vehicles/CarDamage';

/** a full-detail car standing in the world: left by the player, or a parked car that was shot or blasted */
interface LooseCar { visual: CarVisual; x: number; z: number; h: number; ang: number; col: Col; st: CarState; /** seconds burnt out */ wreck?: number }
type CarTarget = { kind: 'own' } | { kind: 'parked'; p: ParkedCar } | { kind: 'abandoned'; i: number } | { kind: 'traffic'; c: NonNullable<ReturnType<Traffic['nearest']>>['car'] };

const $ = (id: string) => document.getElementById(id)!;

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 4500);
  env: Environment;
  world = new World();
  input: Input;
  car!: VehiclePhysics;
  visual!: CarVisual;
  chase!: ChaseCamera;
  audio = new AudioSystem();
  minimap!: Minimap;
  smoke = new Smoke();
  skids = new SkidMarks();
  traffic!: Traffic;
  started = false;
  paused = false;
  private acc = 0;
  private last = performance.now();
  private district = '';
  private districtTimer = 0;
  private headlights = false;
  private introT = 0;
  private hintTimer = 0;
  private fpsAcc = 0; private fpsFrames = 0;
  private units: 'mph' | 'kmh' = 'mph';
  quality: Quality = 'high';
  private signalClock = 0;
  bigmap!: BigMap;
  private router!: Router;
  private waypoint: Pt | null = null;
  private route: Pt[] | null = null;
  private routeTimer = 0;
  private backWas = false;
  onFoot = false;
  foot!: OnFoot;
  private engineOffTimer = 0;
  private ybWas = false;
  fx = new WeaponFX();
  weapons!: Weapons;
  private padWas: boolean[] = [];
  private hudWeapon = '';
  /** cars the player has left behind or that were damaged (full visuals kept in the scene) */
  private abandoned: LooseCar[] = [];
  /** health/fire/wreck state of the car the player owns right now */
  ownSt: CarState = newCarState();
  /** explosions of non-traffic cars this frame */
  private booms: { x: number; y: number; z: number }[] = [];
  private parkedByCol = new Map<Col, ParkedCar>();

  perf!: PerfStats;
  perfOverlay!: PerfOverlay;
  bench: Benchmark | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.perf = new PerfStats(this.renderer);
    this.perfOverlay = new PerfOverlay(this.perf);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.env = new Environment(this.renderer, this.scene, this.camera);
    this.input = new Input(canvas);
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.env.resize();
    });
  }

  async load(progress: (p: number, m: string) => void) {
    const saved = ((localStorage.getItem('heatwave.quality') ?? localStorage.getItem('leonida.quality')) as Quality) || 'high';
    this.quality = Benchmark.preset ?? (QUALITY_PRESETS[saved] ? saved : 'high');
    const rs = +(localStorage.getItem('heatwave.renderScale') ?? 0);
    // a benchmark run measures the preset as defined, without the player's override
    this.env.renderScale = !Benchmark.preset && RENDER_SCALES.includes(rs) ? rs : 0;
    const smokeSaved = localStorage.getItem('heatwave.smoke');
    if (smokeSaved !== null && isFinite(+smokeSaved)) this.smoke.amount = +smokeSaved;
    await this.world.build(progress, QUALITY_PRESETS[this.quality].vegetation);
    this.scene.add(this.world.group);
    this.car = new VehiclePhysics(this.world.net, this.world.colliders);
    this.visual = this.loadSavedCar();
    this.visual.addHeadlights();
    this.setupGarage();
    this.setupDealer();
    this.scene.add(this.visual.root);
    this.scene.add(this.smoke.mesh, this.skids.mesh);
    this.chase = new ChaseCamera(this.camera, this.world.colliders);
    const base = createBaseMap(this.world.net, this.world.colliders);
    this.minimap = new Minimap($('minimap') as HTMLCanvasElement, base);
    this.router = new Router(this.world.net);
    this.bigmap = new BigMap(base, this.world.net, districtAt);
    this.bigmap.units = () => this.units;
    this.bigmap.roadDistance = (to) => {
      const P = this.focus();
      return this.router.route({ x: P.x, z: P.z }, to)?.length ?? null;
    };
    this.bigmap.onWaypoint = (p, poi) => {
      this.waypoint = p;
      this.routeTimer = 0;
      this.route = null;
      if (p) this.updateRoute();
      this.minimap.waypoint = p;
      this.minimap.waypointPoi = poi;
      this.minimap.route = this.route;
      this.bigmap.route = this.route;
      this.toast(p ? (poi ? `WAYPOINT · ${poi.name.toUpperCase()}` : 'WAYPOINT SET') : 'WAYPOINT CLEARED');
    };
    this.traffic = new Traffic(this.world.net, this.scene);
    this.foot = new OnFoot(this.world.net, this.world.colliders);
    this.foot.visual.root.visible = false;
    this.scene.add(this.foot.visual.root);
    this.scene.add(this.fx.group);
    this.weapons = new Weapons(this.world.colliders, this.world.net, this.world.life, this.traffic, this.fx, this.audio);
    this.weapons.onCarHit = (t, dmg) => this.hitCar(t, dmg);
    for (const p of this.world.parked) this.parkedByCol.set(p.col, p);
    this.spawn();
    this.applyQuality(false);
    this.env.setTime('golden', true);
    progress(1, 'Welcome to Leonida');
    this.setupMenu();
    this.setupPerfOverlay();
    // warm up shaders
    this.renderer.compile(this.scene, this.camera);
  }

  spawn() {
    const z = 260;
    const x = 642 + 9 * Math.sin(z * 0.004) + 1.9;
    this.car.place(x, z, Math.PI);
    this.syncVisual(0);
    this.chase.snap(this.car);
  }

  resetToRoad() {
    if (this.onFoot) {
      const f = this.foot;
      const nf = this.world.net.nearest(f.x, f.z, 600, true);
      if (nf) f.place(nf.x, nf.z, f.heading, 50);
      return;
    }
    const n = this.world.net.nearest(this.car.x, this.car.z, 600, false);
    if (!n) return this.spawn();
    const p = this.world.net.pointAt(n.e, n.s);
    // choose direction closest to current heading
    const h1 = Math.atan2(p.tx, p.tz);
    const d1 = Math.abs(Math.atan2(Math.sin(h1 - this.car.heading), Math.cos(h1 - this.car.heading)));
    const dir = d1 < Math.PI / 2 ? 1 : -1;
    const lane = this.world.net.lanePos(n.e, dir as 1 | -1, 0, dir === 1 ? n.s : n.e.length - n.s);
    this.car.place(lane.x, lane.z, Math.atan2(lane.tx, lane.tz));
    this.car.y = lane.h;
    this.chase.snap(this.car);
    this.toast('VEHICLE RESET');
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.audio.start();
    $('hud').classList.remove('hidden');
    this.hintTimer = 0;
    this.chase.snap(this.car);
  }

  private toastTimer = 0;
  toast(msg: string) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    this.toastTimer = 1.8;
  }

  /** apply the current graphics preset to every system that scales with it */
  applyQuality(live: boolean) {
    const q = QUALITY_PRESETS[this.quality];
    this.env.setQuality(this.quality);
    CULL_SCALE.v = q.propsDistance / 650;
    this.traffic.setDensity(q.traffic);
    this.world.life.crowd.setDetail(q.crowd.near, q.crowd.nearMax, q.crowd.mid);
    if (live) this.world.palms.traverse((m) => { if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).count = Math.floor(m.userData.full * q.vegetation); });
    if (this.visual.headlight) configureHeadlight(this.visual.headlight, this.visual.shape, q.headlightShadows);
    CarVisual.seeThrough = q.carInterior;
    this.visual.setSeeThrough(q.carInterior);
    for (const a of this.abandoned) a.visual.setSeeThrough(q.carInterior);
    this.traffic.nearDist = q.carNear;
    this.world.setCarNear(q.carNear);
  }

  setupMenu() {
    const pause = $('pause');
    const mark = () => {
      document.querySelectorAll('#opt-quality button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.q === this.quality));
      document.querySelectorAll('#opt-scale button').forEach((b) => b.classList.toggle('on', +((b as HTMLElement).dataset.rs ?? -1) === this.env.renderScale));
      document.querySelectorAll('#opt-time button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.t === this.env.time));
      document.querySelectorAll('#opt-units button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.u === this.units));
      document.querySelectorAll('#opt-smoke button').forEach((b) => b.classList.toggle('on', +((b as HTMLElement).dataset.s ?? -1) === this.smoke.amount));
      $('opt-mute').textContent = this.audio.muted ? 'Unmute' : 'Mute';
      $('opt-perf').classList.toggle('on', this.perfOverlay.visible);
    };
    pause.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLElement | null;
      if (!b) return;
      if (b.dataset.act === 'resume') this.setPaused(false);
      if (b.dataset.q) {
        this.quality = b.dataset.q as Quality;
        localStorage.setItem('heatwave.quality', this.quality);
        this.applyQuality(true);
      }
      if (b.dataset.rs) {
        this.env.renderScale = +b.dataset.rs;
        localStorage.setItem('heatwave.renderScale', b.dataset.rs);
        this.env.setQuality(this.quality);
      }
      if (b.dataset.t) this.env.setTime(b.dataset.t as TimeOfDay);
      if (b.dataset.u) this.units = b.dataset.u as 'mph' | 'kmh';
      if (b.dataset.s) { this.smoke.amount = +b.dataset.s; localStorage.setItem('heatwave.smoke', b.dataset.s); }
      if (b.id === 'opt-mute') { this.audio.muted = !this.audio.muted; this.audio.applyVolume(); }
      if (b.id === 'opt-perf') this.perfOverlay.toggle();
      if (b.id === 'opt-bench') Benchmark.launch();
      mark();
    });
    ($('opt-volume') as HTMLInputElement).addEventListener('input', (e) => {
      this.audio.volume = +(e.target as HTMLInputElement).value / 100;
      this.audio.applyVolume();
    });
    (this as any).markMenu = mark;
    mark();
  }

  setPaused(p: boolean) {
    this.paused = p;
    $('pause').classList.toggle('hidden', !p);
    if (p) { document.exitPointerLock?.(); (this as any).markMenu?.(); this.audio.ctx?.suspend(); }
    else this.audio.ctx?.resume();
  }

  private updateRoute() {
    if (!this.waypoint) return;
    const P = this.focus();
    const r = this.router.route({ x: P.x, z: P.z }, this.waypoint);
    this.route = r ? r.pts : null;
    this.minimap.route = this.route;
    this.bigmap.route = this.route;
  }

  private gps(dt: number) {
    const el = $('gps');
    if (!this.waypoint) { el.classList.remove('show'); return; }
    const P = this.focus();
    const straight = Math.hypot(this.waypoint.x - P.x, this.waypoint.z - P.z);
    if (straight < 20) {
      const arrived = this.bigmap.waypointPoi;
      this.waypoint = null; this.route = null;
      this.minimap.waypoint = null; this.minimap.waypointPoi = null; this.minimap.route = null;
      this.bigmap.waypoint = null; this.bigmap.waypointPoi = null; this.bigmap.route = null;
      this.toast(arrived ? `ARRIVED · ${arrived.name.toUpperCase()}` : 'DESTINATION REACHED');
      el.classList.remove('show');
      return;
    }
    this.routeTimer -= dt;
    if (this.routeTimer <= 0) { this.routeTimer = 0.75; this.updateRoute(); }
    const d = this.route ? routeLen(this.route) : straight;
    el.textContent = this.units === 'mph' ? `${(d / 1609).toFixed(d < 1609 ? 2 : 1)} mi` : `${(d / 1000).toFixed(2)} km`;
    el.classList.add('show');
  }

  /** position the world should be centred on (player on foot or the car) */
  focus() {
    return this.onFoot ? { x: this.foot.x, y: this.foot.y, z: this.foot.z } : { x: this.car.ix, y: this.car.iy, z: this.car.iz };
  }

  /** nearest enterable car to the player on foot: own, left behind, parked or traffic (carjack) */
  private nearestCar(): CarTarget | null {
    const f = this.foot;
    let best: CarTarget | null = null;
    let bd = 3.6;
    const dOwn = Math.hypot(this.car.x - f.x, this.car.z - f.z);
    if (dOwn < bd && !this.ownSt.burnt) { bd = dOwn; best = { kind: 'own' }; }
    this.abandoned.forEach((a, i) => {
      if (a.st.burnt) return;
      const d = Math.hypot(a.x - f.x, a.z - f.z);
      if (d < bd) { bd = d; best = { kind: 'abandoned', i }; }
    });
    const p = this.world.nearestParked(f.x, f.z, bd);
    if (p) { bd = Math.hypot(p.x - f.x, p.z - f.z); best = { kind: 'parked', p }; }
    const t = this.traffic.nearest(f.x, f.z, bd);
    if (t) best = { kind: 'traffic', c: t.car };
    return best;
  }

  // ---------- tuning garage ----------
  garageMenu!: GarageMenu;
  private garageAt: Garage | null = null;

  /** the player's saved customised car, or the stock pink supercar */
  private loadSavedCar() {
    try {
      const s = JSON.parse(localStorage.getItem(GARAGE_CONFIG.storageKey) ?? 'null');
      if (s && hasVehicle(s.shape)) {
        const id = vehicle(s.shape).id; // older saves name a generic body
        const v = new CarVisual(id, s.color, 1.4, s.mods);
        v.perf = { ...STOCK_PERF, ...(s.perf ?? {}) };
        v.custom = true;
        this.savedVisual = v;
        this.car.C = carConfig(id, v.perf, v.mods.drop);
        return v;
      }
    } catch { /* a broken save just means a stock car */ }
    const v = new CarVisual(DEFAULT_VEHICLE, 0xff2d7a);
    this.car.C = carConfig(DEFAULT_VEHICLE);
    return v;
  }

  /** the car stored as the player's car (never cleaned up while it is the saved one) */
  private savedVisual: CarVisual | null = null;

  private saveCar() {
    const v = this.visual;
    this.savedVisual = v;
    try { localStorage.setItem(GARAGE_CONFIG.storageKey, JSON.stringify({ shape: v.shapeName, color: v.color, mods: v.mods, perf: v.perf })); } catch { /* storage full or blocked */ }
  }

  /** physics for the car the player is in: its upgrades applied to its base configuration */
  private applyCarPhysics() {
    this.car.C = carConfig(this.visual.shapeName, this.visual.perf, this.visual.mods.drop);
  }

  /** swap the player's car model (keeps the lights; disposes the old model) */
  private replaceVisual(v: CarVisual) {
    const old = this.visual;
    v.takeLightsFrom(old);
    v.root.position.copy(old.root.position);
    v.root.rotation.copy(old.root.rotation);
    this.scene.remove(old.root);
    old.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); }
    });
    this.scene.add(v.root);
    this.visual = v;
  }

  private setupGarage() {
    const game = this;
    const host = {
      color: 0, mods: withStock(), perf: { ...STOCK_PERF }, base: baseConfig(DEFAULT_VEHICLE),
      apply(rebuild: boolean) {
        const v = game.visual;
        if (rebuild) {
          const nv = new CarVisual(v.shapeName, host.color, 1.4, { ...host.mods });
          game.replaceVisual(nv);
        } else {
          v.paint.color.setHex(host.color);
          v.setFinish(host.mods.finish);
          v.setCaliper(host.mods.caliper);
          v.mods = { ...host.mods };
        }
        game.visual.perf = { ...host.perf };
        game.visual.custom = true;
        game.applyCarPhysics();
        game.saveCar();
      },
      exit() { game.leaveGarage(); },
    };
    this.garageMenu = new GarageMenu(host);
    (this as any).garageHost = host;
  }

  private enterGarage(g: Garage) {
    const host = (this as any).garageHost;
    const v = this.visual;
    host.color = v.color; host.mods = { ...v.mods }; host.perf = { ...v.perf };
    host.base = baseConfig(v.shapeName);
    this.garageAt = g;
    // immobilise the car and glide it onto the lift: no drive, brake or slope forces while tuning
    this.holdCar(this.world.garages.servicePose(g), g.y);
    this.world.garages.serve(g, this.car.x, this.car.z, true);
    this.garageMenu.open(g);
    document.body.classList.add('in-garage');
  }

  private leaveGarage() {
    const g = this.garageAt;
    if (!g) return;
    this.garageMenu.close();
    this.visual.setPanel('hood', false); this.visual.setPanel('trunk', false); this.visual.setPanel('doors', false);
    document.body.classList.remove('in-garage');
    // the mechanic turns the car round while the door is down; drive out forwards
    const p = this.world.garages.exitPose(g);
    this.releaseCar();
    this.car.place(p.x, p.z, p.heading);
    this.car.y = g.y;
    this.car.savePrev(); this.car.interp(1);
    this.syncVisual(0);
    this.chase.snap(this.car);
    g.exitLock = true;
    this.world.garages.serve(g, 0, 0, false);
    this.garageAt = null;
    this.toast(this.visual.custom ? 'CAR SAVED' : 'SEE YOU AGAIN');
  }

  // ---------- holding the car still (tuning bay, showroom) ----------
  private hold: { fx: number; fz: number; fh: number; tx: number; tz: number; th: number; y: number; t: number } | null = null;
  /** seconds since the last rev preview; the engine is off while held otherwise */
  private revIdle = 99;

  /** immobilise the player's car and ease it into a pose (the physics stops acting on it) */
  private holdCar(to: { x: number; z: number; heading: number }, y: number) {
    const c = this.car;
    c.held = true; c.rev = 0;
    this.hold = { fx: c.x, fz: c.z, fh: c.heading, tx: to.x, tz: to.z, th: to.heading, y, t: 0 };
    this.revIdle = 99;
  }

  private releaseCar() {
    this.car.held = false; this.car.rev = 0;
    this.hold = null;
  }

  private updateHold(dt: number) {
    const h = this.hold, c = this.car;
    if (!h) return;
    h.t = Math.min(1, h.t + dt / 0.9);
    const k = h.t * h.t * (3 - 2 * h.t);
    c.x = h.fx + (h.tx - h.fx) * k;
    c.z = h.fz + (h.tz - h.fz) * k;
    c.heading = h.fh + wrapAngle(h.th - h.fh) * k;
    c.y = h.y;
    c.savePrev(); c.interp(1);
  }

  // ---------- dealerships ----------
  dealerMenu!: DealerMenu;
  private dealerAt: Dealer | null = null;
  /** the dealer whose showroom or forecourt the player is in (can press E to browse) */
  private dealerHere: Dealer | null = null;

  private setupDealer() {
    const game = this;
    this.dealerMenu = new DealerMenu({
      preview(d, id, color) { game.world.dealers.setHero(d, id, color); },
      deliver(d, id, color) { game.deliver(d, id, color); },
      exit() { game.leaveDealer(); },
      reach(d, from, dir, far) { return game.world.dealers.cameraReach(d, from, dir, far); },
    });
  }

  private enterDealer(d: Dealer) {
    this.dealerAt = d;
    // browsing from the forecourt: the car stays exactly where it stopped
    if (!this.onFoot) this.holdCar({ x: this.car.x, z: this.car.z, heading: this.car.heading }, this.car.y);
    this.world.dealers.serve(d, true);
    if (this.onFoot) this.foot.visual.root.visible = false;
    this.dealerMenu.open(d);
    document.body.classList.add('in-dealer');
  }

  private leaveDealer() {
    const d = this.dealerAt;
    if (!d) return;
    this.dealerMenu.close();
    document.body.classList.remove('in-dealer');
    this.world.dealers.serve(d, false);
    if (this.onFoot) this.foot.visual.root.visible = true;
    this.dealerAt = null;
    this.releaseCar();
    this.chase.snap(this.car);
  }

  /** hand over a new car in the dealer's delivery bay; the old one stays parked where it was */
  private deliver(d: Dealer, id: string, color: number) {
    this.leaveDealer();
    const prev = this.visual;
    this.leaveCurrentCar();
    const v = new CarVisual(id, color, 1.4);
    v.setSeeThrough(QUALITY_PRESETS[this.quality].carInterior);
    this.scene.add(v.root);
    v.takeLightsFrom(prev);
    this.visual = v;
    this.ownSt = newCarState();
    this.applyCarPhysics();
    const bay = this.world.dealers.bayPose(d, (x, z) => this.abandoned.some((a) => Math.hypot(a.x - x, a.z - z) < 2.5));
    this.car.place(bay.x, bay.z, bay.heading);
    this.car.y = bay.y;
    this.car.savePrev(); this.car.interp(1);
    this.syncVisual(0);
    this.seatPlayer();
    this.saveCar();
    const def = vehicle(id);
    this.toast(`DELIVERED · ${def.make} ${def.model}`.toUpperCase());
  }

  /** park the current car where it is as a loose car (keeps its damage state) */
  private leaveCurrentCar() {
    const c = this.car, S = this.visual.shape;
    const col = this.world.colliders.addBox(c.x, c.z, S.width / 2, S.length / 2, c.heading, c.y - 0.5, c.y + 1.6, 'car');
    this.visual.lightMat.uniforms.uHead.value = 0;
    this.visual.lightMat.uniforms.uBrake.value = 0;
    this.visual.lightMat.uniforms.uRev.value = 0;
    this.abandoned.push({ visual: this.visual, x: c.x, z: c.z, h: c.y, ang: c.heading, col, st: this.ownSt });
  }

  private cleanupTimer = 0;
  /**
   * Tow away left-behind cars so they never pile up: burnt-out wrecks after a while, ordinary cars
   * far away, and the farthest ordinary cars once there are more than `maxLoose`. Never the car the
   * player is using (it is not a loose car), a garage-customised car, the saved car, or anything near
   * the player.
   */
  private cleanupLoose(dt: number) {
    const C = CLEANUP_CONFIG;
    for (const a of this.abandoned) if (a.st.burnt) a.wreck = (a.wreck ?? 0) + dt;
    this.cleanupTimer += dt;
    if (this.cleanupTimer < C.interval) return;
    this.cleanupTimer = 0;
    const P = this.focus();
    const dist = (a: LooseCar) => Math.hypot(a.x - P.x, a.z - P.z);
    const removable = (a: LooseCar) => !a.visual.custom && a.visual !== this.savedVisual && dist(a) > C.minDistance && a.st.fuse <= 0;
    const gone = new Set<LooseCar>();
    for (const a of this.abandoned) {
      if (!removable(a)) continue;
      if ((a.st.burnt && (a.wreck ?? 0) > C.wreckTime) || dist(a) > C.farDistance) gone.add(a);
    }
    const left = this.abandoned.filter((a) => !gone.has(a));
    if (left.length > C.maxLoose) {
      const extra = left.filter(removable).sort((a, b) => dist(b) - dist(a));
      for (const a of extra.slice(0, left.length - C.maxLoose)) gone.add(a);
    }
    if (!gone.size) return;
    for (const a of gone) {
      this.world.colliders.disable(a.col);
      this.scene.remove(a.visual.root);
      a.visual.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); }
      });
    }
    this.abandoned = this.abandoned.filter((a) => !gone.has(a));
  }

  /** turn a parked (instanced) car into a full loose car so it can burn and explode */
  private promoteParked(p: ParkedCar) {
    this.world.takeParked(p);
    const S = new CarVisual(p.shape, p.color, 1.0);
    const col = this.world.colliders.addBox(p.x, p.z, S.shape.width / 2, S.shape.length / 2, p.ang, p.h - 0.5, p.h + 1.6, 'car');
    S.lightMat.uniforms.uHead.value = 0;
    S.root.position.set(p.x, p.h, p.z);
    S.root.rotation.y = p.ang;
    this.scene.add(S.root);
    this.parkedByCol.delete(p.col);
    const loose: LooseCar = { visual: S, x: p.x, z: p.z, h: p.h, ang: p.ang, col, st: newCarState() };
    this.abandoned.push(loose);
    return loose;
  }

  /** a bullet hit a non-traffic car */
  private hitCar(target: unknown, dmg: number) {
    let st: CarState | null = null;
    if (target === 'own') st = this.ownSt;
    else if (this.abandoned.includes(target as LooseCar)) st = (target as LooseCar).st;
    else {
      const loose = this.abandoned.find((a) => a.col === target);
      if (loose) st = loose.st;
      else {
        const p = this.parkedByCol.get(target as Col);
        if (p && !p.taken) st = this.promoteParked(p).st;
      }
    }
    if (st) damageCar(st, dmg);
  }

  toggleVehicle(force = false) {
    if (!this.onFoot) {
      if (this.car.speed > 7 && !force) { this.toast('SLOW DOWN TO EXIT'); return; }
      // step out on the driver's (left) side, or the right if blocked
      const c = this.car;
      const lx = Math.cos(c.heading), lz = -Math.sin(c.heading);
      const tmp: any[] = [];
      let side = 1;
      for (const sd of [1, -1]) {
        const x = c.x + lx * sd * 1.75, z = c.z + lz * sd * 1.75;
        this.world.colliders.collideBox(x, z, 0.3, 0.3, 0, c.y + 0.3, c.y + 1.7, tmp);
        if (!tmp.length) { side = sd; break; }
      }
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      this.foot.place(c.x + lx * side * 1.75 + fx * 0.4, c.z + lz * side * 1.75 + fz * 0.4, c.heading + side * Math.PI / 2, c.y);
      this.onFoot = true;
      this.foot.visual.root.visible = true;
      this.chase.startFoot(c.heading);
      $('speedo').classList.add('hidden');
      $('weapon').classList.remove('hidden');
      this.setHint(true);
      return;
    }
    const target = this.nearestCar();
    if (!target) return;
    if (target.kind !== 'own') {
      const prev = this.visual;
      this.leaveCurrentCar();
      let pose: { x: number; z: number; h: number; ang: number };
      if (target.kind === 'parked') {
        const p = target.p;
        this.world.takeParked(p);
        this.parkedByCol.delete(p.col);
        this.visual = new CarVisual(p.shape, p.color, 1.0);
        this.scene.add(this.visual.root);
        this.ownSt = newCarState();
        pose = p;
      } else if (target.kind === 'abandoned') {
        const a = this.abandoned.splice(target.i, 1)[0];
        this.world.colliders.disable(a.col);
        this.visual = a.visual;
        this.ownSt = a.st;
        pose = a;
      } else {
        // carjack: the traffic car becomes a full physics car
        const info = this.traffic.take(target.c);
        this.visual = new CarVisual(info.shape, info.color, 1.0, info.custom ? { drop: 0.03, tint: 0.85 } : undefined);
        this.scene.add(this.visual.root);
        this.ownSt = newCarState(info.hp);
        pose = { x: info.x, z: info.z, h: info.y, ang: info.heading };
        this.world.life.panic(info.x, info.z, 20);
      }
      this.visual.takeLightsFrom(prev);
      this.applyCarPhysics();
      this.car.place(pose.x, pose.z, pose.ang);
      this.car.y = pose.h;
      this.car.savePrev(); this.car.interp(1);
      const def = vehicle(this.visual.shapeName);
      this.toast(`${target.kind === 'traffic' ? 'CARJACKED' : 'NEW RIDE'} · ${def.make} ${def.model}`.toUpperCase());
    }
    this.seatPlayer();
  }

  /** the player sits in their car: HUD, camera and weapons switch to driving */
  private seatPlayer() {
    this.onFoot = false;
    this.foot.visual.root.visible = false;
    this.weapons.holster();
    this.chase.snap(this.car);
    $('speedo').classList.remove('hidden');
    $('weapon').classList.add('hidden');
    $('xhair').classList.add('hidden');
    this.setHint(false);
    $('prompt').classList.remove('show');
  }

  loop = () => {
    requestAnimationFrame(this.loop);
    const now = performance.now();
    // the benchmark advances the simulation in fixed steps so every run sees the same world
    const dt = this.bench ? 1 / 60 : Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.frame(dt);
  };

  /** advance the game by dt seconds (also used by automated tests) */
  frame(dt: number) {
    const perf = this.perf;
    perf.beginFrame();
    if (this.bench) this.bench.beforeFrame();
    this.frameInner(dt);
    perf.endFrame();
    if (this.bench) this.bench.afterFrame();
    this.perfOverlay.update(dt);
  }

  private frameInner(dt: number) {
    const perf = this.perf;
    if (this.input.hit('F3')) this.perfOverlay.toggle();
    if (this.input.hit('F4') && this.started && !this.bench) Benchmark.launch();
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc > 0.5) { $('fps').textContent = `${Math.round(this.fpsFrames / this.fpsAcc)} fps`; this.fpsAcc = 0; this.fpsFrames = 0; }
    this.input.poll();
    const inp = this.input;
    const back = !!inp.gamepad?.buttons[8]?.pressed;
    if (this.bigmap) {
      const P0 = this.focus();
      this.bigmap.player = { x: P0.x, z: P0.z, heading: this.onFoot ? this.foot.heading : this.car.ih };
    }
    if (this.started && !this.paused && (inp.hit('KeyM') || inp.hit('Tab') || (back && !this.backWas))) this.bigmap.toggle();
    this.backWas = back;
    if (this.bigmap?.open) {
      if (this.bigmap.keys((...c: string[]) => inp.down(...c), (c: string) => inp.hit(c), dt, inp.gamepad)) this.bigmap.toggle(false);
      this.bigmap.draw(performance.now() / 1000);
      this.last = performance.now();
      inp.endFrame();
      return;
    }
    const inGarage = !!this.garageAt || !!this.dealerAt;
    if (this.garageAt) this.garageMenu.keys((...c: string[]) => c.some((k) => inp.hit(k)), (...c: string[]) => inp.down(...c), dt);
    else if (this.dealerAt) this.dealerMenu.keys((...c: string[]) => c.some((k) => inp.hit(k)), (...c: string[]) => inp.down(...c), dt);
    else if (this.started && inp.hit('Escape')) this.setPaused(!this.paused);
    if (this.paused) { inp.endFrame(); return; }
    GLOBAL_UNIFORMS.uTime.value += dt;
    SKY_UNIFORMS.uTime.value = GLOBAL_UNIFORMS.uTime.value;

    if (this.started && !inGarage) {
      if (inp.hit('KeyC')) { this.chase.cycle(); this.toast(['STANDARD', 'FAR', 'CLOSE', 'BUMPER'][this.chase.mode] + ' CAMERA'); }
      if (inp.hit('KeyL')) { this.headlights = !this.headlights; this.toast(this.headlights ? 'HEADLIGHTS ON' : 'HEADLIGHTS OFF'); }
      if (inp.hit('KeyR')) { if (this.onFoot && this.weapons.current) this.weapons.reload(); else this.resetToRoad(); }
      if (inp.hit('KeyT')) {
        const i = TIMES.indexOf(this.env.time);
        const t = TIMES[(i + 1) % TIMES.length];
        this.env.setTime(t);
        this.toast(({ golden: 'GOLDEN HOUR', sunset: 'SUNSET', night: 'NIGHT', afternoon: 'AFTERNOON' } as any)[t]);
      }
      this.chase.lookBack = inp.down('KeyV');
      const gl = inp.gamepadLook();
      if (this.onFoot) this.chase.footLook(inp.mouseDX + gl.x * 14, inp.mouseDY + gl.y * 10);
      else this.chase.addLook(inp.mouseDX + gl.x * 14, inp.mouseDY + gl.y * 10);
      const yb = !!inp.gamepad?.buttons[3]?.pressed;
      if (this.dealerHere && inp.hit('KeyE')) this.enterDealer(this.dealerHere);
      else if (inp.hit('KeyF') || inp.hit('Enter') || (yb && !this.ybWas)) this.toggleVehicle();
      this.ybWas = yb;
    }

    perf.mark('input');
    // fixed-step physics
    const drive = this.started && !this.onFoot && !this.ownSt.burnt && !inGarage ? inp.drive() : { throttle: 0, brake: 0, steer: 0, handbrake: true };
    const step = 1 / PHYSICS_HZ;
    this.acc += dt;
    let n = 0;
    while (this.acc >= step && n < 12) {
      this.car.savePrev();
      this.car.step(step, drive);
      this.acc -= step;
      n++;
    }
    if (n >= 12) this.acc = 0;
    this.car.interp(Math.min(1, this.acc / step));
    this.updateHold(dt);
    if (this.car.inWater > 2.2 && !this.onFoot) this.resetToRoad();
    perf.mark('physics');
    if (this.onFoot && !this.dealerAt) {
      const gp = inp.gamepad;
      let fwd = (inp.down('KeyW', 'ArrowUp') ? 1 : 0) - (inp.down('KeyS', 'ArrowDown') ? 1 : 0);
      let right = (inp.down('KeyD', 'ArrowRight') ? 1 : 0) - (inp.down('KeyA', 'ArrowLeft') ? 1 : 0);
      if (gp) {
        if (Math.abs(gp.axes[1] ?? 0) > 0.15) fwd = -(gp.axes[1] ?? 0);
        if (Math.abs(gp.axes[0] ?? 0) > 0.15) right = gp.axes[0] ?? 0;
      }
      const c = this.car;
      const OS = this.visual.shape;
      const obstacles = [{ x: c.x, z: c.z, hx: OS.width / 2, hz: OS.length / 2, ang: c.heading, y0: c.y, y1: c.y + 1.3, ref: 'own' as unknown },
        ...this.abandoned.map((a) => ({ x: a.x, z: a.z, hx: a.visual.shape.width / 2, hz: a.visual.shape.length / 2, ang: a.ang, y0: a.h, y1: a.h + 1.4, ref: a as unknown }))];
      const sprint = inp.down('ShiftLeft', 'ShiftRight') || !!gp?.buttons[0]?.pressed;
      const jump = inp.hit('Space') || !!gp?.buttons[2]?.pressed;
      this.updateWeapons(dt, obstacles, Math.hypot(fwd, right) > 0.1);
      const aiming = this.weapons.aiming;
      this.foot.update(Math.min(dt, 0.05), { fwd, right, sprint: sprint && !aiming, jump, aim: aiming }, this.chase.footYaw, obstacles);
    }

    perf.mark('player');
    // traffic + signals
    this.signalClock += dt;
    this.traffic.setEye(this.camera.position);
    this.traffic.update(dt, this.car, this.signalPhase, this.onFoot ? this.foot : undefined);
    this.updateCarDamage(dt);
    this.explosions();
    this.cleanupLoose(dt);
    {
      const F = this.focus();
      const g = this.world.garages.update(dt, F, this.started && !this.onFoot && !this.ownSt.burnt ? this.car : null, this.garageAt);
      if (g && !this.garageAt) this.enterGarage(g);
      this.dealerHere = this.world.dealers.update(dt, F, this.onFoot, this.car.speed, this.dealerAt, this.dealerMenu.spinning);
      $('dealer-prompt').classList.toggle('show', this.started && !!this.dealerHere && !this.dealerAt && !this.ownSt.burnt);
    }
    perf.mark('traffic');
    this.traffic.effects(this.fx, dt);
    this.fx.update(dt);
    this.world.props.updateSignals(this.signalPhase);
    perf.mark('effects');
    const P = this.focus();
    this.world.life.update(dt, P.x, P.z, this.onFoot ? 0 : this.car.speed, GLOBAL_UNIFORMS.uTime.value);
    perf.mark('pedestrians');

    // impacts
    if (this.car.impact > 2.5) {
      this.audio.impact(this.car.impact);
      this.chase.trauma = Math.min(1, this.chase.trauma + this.car.impact / 18);
    }
    this.car.impact = 0;

    this.syncVisual(dt);
    this.effects(dt);
    perf.mark('effects');
    if (this.started && this.onFoot) this.chase.updateFoot(dt, { x: this.foot.x, y: this.foot.y, z: this.foot.z, heading: this.foot.heading, speed: this.foot.speed }, this.weapons.aim);
    else if (this.started) this.chase.update(dt, this.car);
    if (this.garageAt) this.garageMenu.camera(dt, this.camera, { x: this.car.ix, y: this.car.iy, z: this.car.iz, heading: this.car.ih, track: this.visual.shape.track, length: this.visual.shape.length }, this.visual);
    else if (this.dealerAt) {
      const d = this.dealerAt, c = this.world.dealers.turntableWorld(d);
      this.dealerMenu.camera(dt, this.camera, { ...c, heading: d.ang + d.turntable.rotation.y, length: d.hero?.shape.length ?? 4.6 });
    } else if (!this.started) this.intro(dt);
    if (this.bench) this.bench.camera();
    perf.mark('camera');
    distanceCull(this.camera.position.x, this.camera.position.z);
    perf.mark('culling');
    this.env.update(dt, new THREE.Vector3(P.x, P.y, P.z), this.onFoot ? 0 : this.car.speed);
    perf.mark('environment');
    this.hud(dt, drive);
    perf.mark('hud');
    // audio
    const oceanD = Math.max(0, shoreEast(P.z) - P.x);
    if (this.garageAt) {
      // engine off while tuning; R blips the throttle (and starts the engine) for a rev preview
      const rev = inp.down('KeyR');
      this.car.rev = rev ? 1 : 0;
      this.revIdle = rev ? 0 : this.revIdle + dt;
    }
    if (this.onFoot || (this.garageAt && this.revIdle > 2.5)) this.engineOffTimer += dt; else this.engineOffTimer = 0;
    this.audio.update({
      rpm: this.car.rpm, throttle: this.car.throttle, speed: this.car.speed,
      slip: Math.max(Math.abs(this.car.rearSlip) * (this.car.airborne ? 0 : 1), this.car.wheelspinAmt * 0.8, drive.handbrake && this.car.speed > 3 ? 0.5 : 0),
      gearShift: false, oceanAmt: Math.max(0, 1 - oceanD / 400), cityAmt: urbanFactor(P.x, P.z), horn: this.started && !this.onFoot && inp.down('KeyH'), engineOn: this.engineOffTimer < 1.2, inAir: this.car.airborne, dt, engine: vehicle(this.visual.shapeName).audio,
    });
    perf.mark('audio');
    this.camera.updateMatrixWorld();
    this.smoke.prepare(this.camera, this.env.lightDir, this.env.sun, this.env.hemi, (this.visual as any).tailLight as THREE.PointLight | undefined);
    perf.mark('effects');
    perf.gpuBegin();
    this.env.render();
    perf.gpuEnd();
    perf.mark('render');
    inp.endFrame();
  }

  /** stat groups shown by the F3 overlay (all measured from live state) */
  private setupPerfOverlay() {
    const o = this.perfOverlay, r = this.renderer;
    const gl = r.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const frustum = new THREE.Frustum(), mat = new THREE.Matrix4(), sph = new THREE.Sphere();
    o.addGroup({ title: 'Rendering', lines: () => {
      const p = this.perf, m = r.info.memory;
      return [
        ['Draw calls', fmt.n(p.calls)],
        ['Triangles', fmt.n(p.triangles) + (p.points ? ` <i>+${fmt.n(p.points)} pts</i>` : '')],
        ['Geometries / textures', `${m.geometries} / ${m.textures}`],
        ['Shader programs', String(r.info.programs?.length ?? 0)],
      ];
    } });
    o.addGroup({ title: 'World', lines: () => {
      let inRange = 0, inView = 0;
      mat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(mat);
      for (const c of CULL_LIST) {
        if (!c.obj.visible) continue;
        inRange++;
        sph.center.set(c.x, 0, c.z); sph.radius = c.r + 40;
        if (frustum.intersectsSphere(sph)) inView++;
      }
      const life = this.world.life;
      return [
        ['Traffic cars', `${this.traffic.cars.length} <i>/ ${this.traffic.targetCount} target</i>`],
        ['Pedestrians', `${life.nearCount} near <i>/ ${life.total} simulated</i>`],
        ['Loose / parked cars', `${this.abandoned.length} / ${this.world.parked.length}`],
        ['Tyre smoke puffs', String(this.smoke.live)],
        ['Instanced chunks', `${inRange} in range <i>/ ${CULL_LIST.length}</i> · ${inView} in view`],
        ['Traffic LOD', `${this.traffic.lodCounts[0]} detailed · ${this.traffic.lodCounts[1]} simple <i>(switch at ${fmt.n(this.traffic.nearDist)} m)</i>`],
        ['Pedestrian LOD', `${life.crowd.stats[0]} full · ${life.crowd.stats[1]} medium · ${life.crowd.stats[2]} far <i>(${life.crowd.trianglesPerLod.map((t) => fmt.n(t)).join(' / ')} tris)</i>`],
        ['Streaming', fmt.na('world fully resident')],
      ];
    } });
    o.addGroup({ title: 'Memory', lines: () => {
      const pm = (performance as any).memory;
      return [
        ['JS heap', pm ? `${(pm.usedJSHeapSize / 1048576).toFixed(0)} / ${(pm.jsHeapSizeLimit / 1048576).toFixed(0)} MB` : fmt.na('browser does not expose')],
        ['GPU memory', fmt.na('not exposed to WebGL')],
      ];
    } });
    o.addGroup({ title: 'Renderer', lines: () => {
      const q = QUALITY_PRESETS[this.quality];
      const db = r.getDrawingBufferSize(new THREE.Vector2());
      return [
        ['API', `WebGL ${r.capabilities.isWebGL2 ? '2' : '1'} · three r${THREE.REVISION}`],
        ['GPU', gpuName ? gpuLabel(gpuName) : fmt.na('masked')],
        ['Resolution', `${db.x}×${db.y} <i>(${innerWidth}×${innerHeight} css, scale ${r.getPixelRatio().toFixed(2)})</i>`],
        ['Preset', `${this.quality}${this.env.renderScale ? ` · render scale ${Math.round(this.env.renderScale * 100)}%` : ''} <i>MSAA ${q.msaa} · shadows ${q.shadows ? q.shadowSize : 'off'} · bloom ${q.bloom ? 'on' : 'off'}</i>`],
      ];
    } });
  }

  /** weapon switching, aiming and firing on foot */
  private updateWeapons(dt: number, obstacles: { x: number; z: number; hx: number; hz: number; ang: number; y0: number; y1: number }[], moving: boolean) {
    const inp = this.input, gp = inp.gamepad, W = this.weapons;
    const pad = (i: number) => { const now = !!gp?.buttons[i]?.pressed; const was = this.padWas[i]; this.padWas[i] = now; return now && !was; };
    if (this.started) {
      if (inp.hit('Digit1')) W.select(null);
      WEAPON_ORDER.forEach((id, i) => { if (inp.hit(`Digit${i + 2}`)) W.select(id); });
      if (inp.wheel) W.cycle(inp.wheel > 0 ? 1 : -1);
      if (pad(5)) W.cycle(1);
      if (pad(4)) W.cycle(-1);
    }
    const rt = (gp?.buttons[7]?.value ?? 0) > 0.4, lt = (gp?.buttons[6]?.value ?? 0) > 0.4;
    const rtHit = pad(7);
    W.setMoving(moving);
    W.update(dt, {
      trigger: this.started && (inp.down('Mouse0') || rt),
      triggerHit: this.started && (inp.hit('Mouse0') || rtHit),
      aim: this.started && (inp.down('Mouse2') || lt),
    }, this.camera, this.foot, this.foot.visual, obstacles);
    if (W.kick || W.shake) this.chase.recoil(W.kick, W.shake);
    const v = this.foot.visual;
    v.setWeapon(W.current);
    v.aim = W.aim;
    const d = this.camera.getWorldDirection(new THREE.Vector3());
    v.aimPitch = Math.asin(Math.max(-1, Math.min(1, d.y))) + 0.04;
  }

  /** fire, flips and explosions of the player's car and loose cars */
  private updateCarDamage(dt: number) {
    const c = this.car;
    if (updateCarState(this.ownSt, dt)) {
      charVisual(this.visual);
      this.booms.push({ x: c.x, y: c.y, z: c.z });
      if (!this.onFoot) { this.toggleVehicle(true); this.toast('WASTED RIDE'); }
    }
    if (this.ownSt.fuse > 0 || this.ownSt.burnt || this.ownSt.hp < 45) carEffects(this.fx, this.ownSt, this.visual, c.ix, c.iy, c.iz, c.ih, dt);
    for (const a of this.abandoned) {
      const st = a.st;
      if (updateCarState(st, dt)) { charVisual(a.visual); this.booms.push({ x: a.x, y: a.h, z: a.z }); }
      if (st.burnt || st.lift > 0 || st.roll !== 0) poseWreck(a.visual, st, a.x, a.h, a.z, a.ang);
      if (st.fuse > 0 || st.burnt || st.hp < 45) carEffects(this.fx, st, a.visual, a.x, a.h, a.z, a.ang, dt);
    }
  }

  /** every explosion this frame (traffic and loose cars): effects, sound, shockwave, chain reactions */
  private explosions() {
    const P = this.focus();
    const all = [...this.traffic.explosions, ...this.booms];
    this.traffic.explosions.length = 0;
    this.booms.length = 0;
    const R = COMBAT_CONFIG.explosionRadius;
    for (const e of all) {
      this.fx.explosion(new THREE.Vector3(e.x, e.y, e.z));
      const d = Math.hypot(e.x - P.x, e.z - P.z);
      this.audio.explosion(d);
      this.world.life.blast(e.x, e.z, R);
      this.traffic.blast(e.x, e.z, R);
      this.chase.trauma = Math.min(1, this.chase.trauma + Math.max(0, 1 - d / 60) * 0.9);
      const hurt = (st: CarState, x: number, z: number) => {
        const dd = Math.hypot(x - e.x, z - e.z);
        if (dd < 0.5 || dd > R) return; // 0.5: the exploding car itself
        damageCar(st, COMBAT_CONFIG.explosionDamage * (1 - dd / R));
        hurryFuse(st);
      };
      // the player's car: damage, and a shove while driving
      hurt(this.ownSt, this.car.x, this.car.z);
      const dc = Math.hypot(this.car.x - e.x, this.car.z - e.z);
      if (!this.onFoot && dc < R && dc > 0.5) {
        const f = (1 - dc / R) * 8;
        this.car.vx += ((this.car.x - e.x) / dc) * f;
        this.car.vz += ((this.car.z - e.z) / dc) * f;
      }
      for (const a of [...this.abandoned]) hurt(a.st, a.x, a.z);
      for (const p of this.world.parked) {
        if (p.taken || Math.abs(p.x - e.x) > R || Math.abs(p.z - e.z) > R) continue;
        if (Math.hypot(p.x - e.x, p.z - e.z) < R) hurt(this.promoteParked(p).st, p.x, p.z);
      }
    }
  }

  private setHint(foot: boolean) {
    $('hud').classList.toggle('foot', foot);
    $('hint').innerHTML = foot
      ? '<b>WASD</b> move &nbsp; <b>SHIFT</b> sprint &nbsp; <b>SPACE</b> jump &nbsp; <b>1–4</b> / <b>WHEEL</b> weapons &nbsp; <b>RMB</b> aim &nbsp; <b>LMB</b> shoot &nbsp; <b>R</b> reload &nbsp; <b>F</b> enter car &nbsp; <b>ESC</b> menu'
      : '<b>W/S</b> drive &nbsp; <b>A/D</b> steer &nbsp; <b>SPACE</b> handbrake &nbsp; <b>C</b> camera &nbsp; <b>V</b> look back &nbsp; <b>F</b> exit car &nbsp; <b>M</b> map &nbsp; <b>H</b> horn &nbsp; <b>L</b> lights &nbsp; <b>T</b> time of day &nbsp; <b>R</b> reset &nbsp; <b>ESC</b> menu';
    $('hint').classList.remove('gone');
    this.hintTimer = 0;
  }

  private weaponHud() {
    const W = this.weapons;
    const id = W.current;
    const key = `${id}|${id ? W.ammo[id] : 0}|${W.reloading > 0}`;
    if (key !== this.hudWeapon) {
      this.hudWeapon = key;
      document.querySelectorAll('#weapon-slots span').forEach((s) => s.classList.toggle('on', (s as HTMLElement).dataset.w === (id ?? 'fists')));
      $('weapon-name').textContent = id ? WEAPON_CONFIG[id].name : 'Unarmed';
      $('weapon-ammo').style.visibility = id ? 'visible' : 'hidden';
      if (id) {
        const mag = W.ammo[id], max = WEAPON_CONFIG[id].mag;
        $('ammo-mag').textContent = String(mag);
        $('ammo-mag').classList.toggle('low', mag <= Math.ceil(max / 4));
        $('ammo-max').textContent = `/ ${max}`;
      }
    }
    const rl = $('weapon-reload');
    rl.classList.toggle('show', W.reloading > 0);
    if (id && W.reloading > 0) (rl.firstElementChild as HTMLElement).style.width = `${(1 - W.reloading / WEAPON_CONFIG[id].reload) * 100}%`;
    // crosshair: gap shows the current spread
    const x = $('xhair');
    x.classList.toggle('hidden', !id);
    if (id) {
      const focal = innerHeight / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
      x.style.setProperty('--g', `${Math.round(4 + Math.tan(W.spread(this.foot.speed > 0.5)) * focal)}px`);
      x.classList.toggle('relaxed', W.aim < 0.5);
      x.classList.toggle('hit', W.hitMarker > 0);
    }
  }

  /** global signal phase per node */
  signalPhase = (node: number) => {
    const t = (this.signalClock + node * 3.7) % 32;
    if (t < 13) return 0;
    if (t < 16) return 1;
    if (t < 29) return 2;
    return 3;
  };

  private intro(dt: number) {
    this.introT += dt;
    const a = this.introT * 0.12 + 2.2;
    const r = 9.5 + Math.sin(this.introT * 0.3) * 1.5;
    const c = this.car;
    this.camera.position.set(c.x + Math.sin(a) * r, c.y + 2.2 + Math.sin(this.introT * 0.2) * 0.6, c.z + Math.cos(a) * r);
    this.camera.lookAt(c.x, c.y + 0.9, c.z);
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
  }

  private syncVisual(dt: number) {
    const c = this.car, v = this.visual;
    v.animatePanels(dt);
    v.root.position.set(c.ix, c.iy, c.iz);
    v.root.rotation.set(0, c.ih, 0);
    v.body.rotation.set(c.pitch - c.groundPitch, 0, -c.roll + c.groundRoll, 'YXZ');
    v.body.rotation.order = 'YXZ';
    // squat / dive bounce
    v.body.position.y = -Math.abs(c.pitch) * 0.6 + (c.landed > 0 ? -c.landed * 0.08 : 0) - v.mods.drop;
    c.landed = Math.max(0, c.landed - dt * 3);
    if (v.steeringWheel) v.steeringWheel.rotation.z = -c.steerVisual * 7;
    v.wheels.forEach((w, i) => {
      w.pivot.rotation.y = w.front ? c.steerVisual : 0;
      const idx = w.front ? (w.side < 0 ? 0 : 1) : (w.side < 0 ? 2 : 3);
      w.spin.rotation.x = c.wheelRot[idx];
      // follow body roll a little
      w.pivot.position.y = c.C.wheelRadius + (c.airborne ? -0.06 : 0);
      void i;
    });
    if (this.ownSt.burnt) {
      poseWreck(v, this.ownSt, c.ix, c.iy, c.iz, c.ih);
      return;
    }
    const night = GLOBAL_UNIFORMS.uNight.value;
    const lightsOn = this.headlights || night > 0.5;
    v.lightMat.uniforms.uHead.value = lightsOn ? 1 : 0;
    v.lightMat.uniforms.uBrake.value = c.braking || (c.gear === 0 && c.brake > 0) ? 1 : 0;
    v.lightMat.uniforms.uRev.value = c.reversing ? 1 : 0;
    if (v.headlight) {
      v.headlight.intensity = lightsOn ? (v.headlight.userData.intensity ?? NIGHT_LIGHT.headlightIntensity) : 0;
      // a dark beam needs no shadow pass (the map stays allocated, so no shader recompile)
      v.headlight.shadow.autoUpdate = lightsOn;
      if (lightsOn) v.headlight.shadow.needsUpdate = true;
    }
    const tl = (v as any).tailLight as THREE.PointLight;
    if (tl) tl.intensity = (c.braking ? 6 : 0) + (lightsOn ? 1.5 : 0);
  }

  private effects(dt: number) {
    const c = this.car;
    const slip = Math.abs(c.rearSlip);
    const sliding = !c.airborne && c.speed > 4 && slip > 0.22;
    const spin = !c.airborne && c.wheelspinAmt > 0.3;
    // front-drive burnouts smoke from the front tyres
    const front = c.C.driveFront > 0.5 && c.frontSlipSpeed > c.rearSlipSpeed;
    const hl = c.C.halfLength * 0.6 * (front ? -1 : 1);
    const right = new THREE.Vector3(-Math.cos(c.heading), 0, Math.sin(c.heading));
    for (const side of [0, 1]) {
      const sx = side ? 1 : -1;
      const lw = front ? 1.05 : 0.82; // front puffs start outside the wheel arches
      const lx = Math.cos(c.heading) * sx * lw, lz = -Math.sin(c.heading) * sx * lw;
      const p = new THREE.Vector3(c.x - Math.sin(c.heading) * hl + lx, c.y, c.z - Math.cos(c.heading) * hl + lz);
      const paved = c.surface.type === 'road' || c.surface.type === 'paved' || c.surface.type === 'sidewalk';
      if (sliding || spin || (c.brake > 0.8 && c.speed > 12 && c.surface.type === 'road')) {
        const amt = Math.min(1, (slip - 0.15) * 2 + c.wheelspinAmt);
        if (paved) this.skids.add(side, p, right, Math.max(0.4, amt));
      } else this.skids.lift(side);
      // smoke follows how hard the tread scrubs and how hot the tyre has got
      const water = c.surface.type === 'water' || c.inWater > 0;
      this.smoke.tyre(side, p.x, p.y, p.z, c.vx, c.vz, (front ? 0.6 : -1) * Math.sin(c.heading), (front ? 0.6 : -1) * Math.cos(c.heading),
        this.onFoot || water || c.airborne ? 0 : front ? c.frontSlipSpeed : c.rearSlipSpeed, c.wheelspinAmt, !paved, dt);
    }
    this.smoke.update(dt);
  }

  private hud(dt: number, drive: { throttle: number }) {
    if (!this.started) return;
    const c = this.car;
    const sp = this.units === 'mph' ? c.speed * 2.23694 : c.speed * 3.6;
    $('speed').textContent = String(Math.round(sp));
    $('unit').textContent = this.units === 'mph' ? 'MPH' : 'KM/H';
    $('gear').textContent = c.gear === 0 ? 'R' : String(c.gear);
    ($('rpmfill') as HTMLElement).style.width = `${Math.min(100, (c.rpm / c.C.revLimiter) * 100)}%`;
    if (this.onFoot) {
      this.weaponHud();
      this.minimap.draw(this.foot.x, this.foot.z, this.foot.heading, this.chase.footYaw, 0.9);
      $('prompt').classList.toggle('show', !!this.nearestCar());
    } else this.minimap.draw(c.ix, c.iz, c.ih, this.chase.yaw, 0.62 - Math.min(c.speed, 60) * 0.004);
    const fp = this.focus();
    const d = districtAt(fp.x, fp.z);
    if (d.name !== this.district) {
      this.district = d.name;
      $('district-name').textContent = d.name;
      $('district-sub').textContent = d.sub.toUpperCase();
      $('district').classList.add('show');
      this.districtTimer = 4.5;
    }
    if (this.districtTimer > 0) { this.districtTimer -= dt; if (this.districtTimer <= 0) $('district').classList.remove('show'); }
    this.hintTimer += dt;
    if (this.hintTimer > 4 && ((!this.onFoot && drive.throttle > 0) || this.hintTimer > (this.onFoot ? 12 : 25))) $('hint').classList.add('gone');
    this.gps(dt);
    if (this.toastTimer > 0) { this.toastTimer -= dt; if (this.toastTimer <= 0) $('toast').classList.remove('show'); }
  }
}
