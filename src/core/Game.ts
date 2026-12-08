import * as THREE from 'three';
import { wrapAngle } from '../utils/math';
import { World } from '../world/World';
import { Environment, TIMES, type TimeOfDay } from '../rendering/Environment';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { SKY_UNIFORMS } from '../rendering/Sky';
import { Input } from '../input/Input';
import { VehiclePhysics } from '../vehicles/VehiclePhysics';
import { CarVisual, configureHeadlight, setLeanCars, type CarShape } from '../vehicles/CarModel';
import { vehicle, hasVehicle, baseConfig, carConfig, DEFAULT_VEHICLE, VEHICLES } from '../vehicles/Vehicles';
import { loadBakedCars, bakedOf } from '../vehicles/baked';
import { GarageMenu } from '../garage/GarageMenu';
import { VehicleMenu } from '../ui/VehicleMenu';
import { Cockpit, Viewmodel } from '../camera/FirstPerson';
import type { Garage } from '../garage/Garages';
import { DealerMenu } from '../dealer/DealerMenu';
import type { Venue } from '../world/venues/Venues';
import type { Dealer } from '../dealer/Dealers';
import { STOCK_PERF } from '../vehicles/Performance';
import { withStock } from '../vehicles/CarMods';
import { ChaseCamera } from '../camera/ChaseCamera';
import { AudioSystem } from '../audio/AudioSystem';
import { Minimap } from '../ui/Minimap';
import { createBaseMap, Router, BigMap, routeLen, type Pt } from '../ui/WorldMap';
import { Smoke, SkidMarks } from '../vehicles/Effects';
import { TyreTracks } from '../vehicles/TyreTracks';
import { dentFromHit, applyDents, repairDents, dentAmount } from '../vehicles/Deform';
import type { SurfaceType } from '../world/roads/RoadNetwork';
import { districtAt, shoreEast, urbanFactor } from '../world/geo';
import { PHYSICS_HZ, QUALITY_PRESETS, CAMERA_CONFIG, type Quality, type QualitySpec } from '../config';
import { settings } from './Settings';
import { keysOf, keyLabel } from '../input/Bindings';
import { PauseMenu } from '../ui/PauseMenu';
import { Traffic } from '../traffic/Traffic';
import { distanceCull, CULL_SCALE, CULL_LIST } from '../utils/chunked';
import { PerfStats, gpuLabel } from './Perf';
import { PerfOverlay, fmt } from '../ui/PerfOverlay';
import { Benchmark } from './Benchmark';
import { OnFoot, type Obb } from '../player/OnFoot';
import { People } from '../characters/people';
import { CharacterVisual } from '../characters/CharacterRig';
import type { ParkedCar } from '../world/World';
import type { Col, BoxCol } from '../physics/Colliders';
import { CarWorld, CarBody, carInertia, type Candidate } from '../physics/CarBodies';
import { WeaponFX } from '../weapons/WeaponFX';
import { Melee } from '../weapons/Melee';
import { Weapons, WEAPON_ORDER } from '../weapons/Weapons';
import { weaponIcon, SLOT_LABEL, type WeaponSlot } from '../ui/weaponIcons';
import { AUDIO_CONFIG, FOOT_CONFIG, TRACKS_CONFIG, DEFORM_CONFIG } from '../config';
import { WEAPON_CONFIG, COMBAT_CONFIG, NIGHT_LIGHT, INDICATOR_CONFIG, GARAGE_CONFIG, CLEANUP_CONFIG, CRASH_CONFIG, ROCKET_CONFIG, MELEE_CONFIG } from '../config';
import { newCarState, damageCar, hurryFuse, updateCarState, poseWreck, charVisual, carEffects, type CarState } from '../vehicles/CarDamage';
import { loadCarCache, flushCarCache, carCacheStats } from '../vehicles/carCache';
import { prebuildCars, carBuildStats } from '../vehicles/carBuilds';

/** a full-detail car standing in the world: left by the player, or a parked car that was shot or blasted */
interface LooseCar { visual: CarVisual; x: number; z: number; h: number; ang: number; col: Col; st: CarState; /** seconds burnt out */ wreck?: number }
type CarTarget = { kind: 'own' } | { kind: 'parked'; p: ParkedCar } | { kind: 'abandoned'; i: number } | { kind: 'traffic'; c: NonNullable<ReturnType<Traffic['nearest']>>['car'] };

/** the chase camera closer than this (m) to the on-foot player's axis hides the body (it would show its insides) */
const PLAYER_CAM_HIDE = 0.38;
const $ = (id: string) => document.getElementById(id)!;

/** a car as an on-foot obstacle: the hood and deck at mid height, the roof over the cabin */
function carObb(S: CarShape, x: number, z: number, ang: number, y: number, ref: unknown): Obb {
  return { x, z, hx: S.width / 2, hz: S.length / 2, ang, y0: y, y1: y + S.roof, ref,
    belt: (S.hood + S.deck) / 2, roof: S.roof, cab0: S.cabinRear + S.fastback * 0.5, cab1: S.cabinFront - S.windshield * 0.5 };
}

/** let the loading screen repaint before the next long step (frame, or 50 ms in a background tab) */
let lastPaint = 0;
const paint = () => new Promise<void>((r) => {
  // a hidden tab shows nothing and throttles timers to ~1 s: do not wait there at all; and repaint
  // at most ~10 times a second (each repaint costs a frame)
  if (document.hidden || performance.now() - lastPaint < 100) { r(); return; }
  let done = false;
  const go = () => { if (!done) { done = true; lastPaint = performance.now(); setTimeout(r, 0); } };
  requestAnimationFrame(go);
  setTimeout(go, 50);
});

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
  tracks = new TyreTracks();
  private trackSurf = { h: 0, type: 'grass' as SurfaceType, edge: -1 };
  traffic!: Traffic;
  started = false;
  paused = false;
  private acc = 0;
  private indSide = 0; private indWant = 0; private indHold = 0; private indRelease = 0; private indClock = 0;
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
  private startWas = false;
  fx = new WeaponFX();
  weapons!: Weapons;
  melee!: Melee;
  private padWas: boolean[] = [];
  private hudWeapon = '';
  /** cars the player has left behind or that were damaged (full visuals kept in the scene) */
  private abandoned: LooseCar[] = [];
  /** cars knocked into motion by collisions */
  crashes!: CarWorld;
  /** health/fire/wreck state of the car the player owns right now */
  ownSt: CarState = newCarState();
  /** explosions of non-traffic cars this frame */
  private booms: { x: number; y: number; z: number }[] = [];
  private parkedByCol = new Map<Col, ParkedCar>();
  private lifeFrustum = new THREE.Frustum();
  private lifeView = new THREE.Matrix4();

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
    this.syncPreset();
    // the realistic people stream in while the world builds; without them the procedural bodies stay
    const pq = this.qualitySpec().people;
    const people = People.load({ ...pq, anisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()) });
    // car bodies built on an earlier visit (the slowest part of loading otherwise)
    progress(0.01, 'Opening the garage');
    setLeanCars(settings.get('gfx.vehicles') === 'low');
    // baked car bodies bring their measured dimensions: before anything reads a car's shape
    await loadBakedCars(VEHICLES.map((d) => d.shape));
    await loadCarCache();
    // authored car bodies build in workers while the main thread lays out the world
    prebuildCars();
    await this.world.build(progress, this.qualitySpec().vegetation);
    this.scene.add(this.world.group);
    progress(0.72, 'Fuelling up');
    await paint();
    this.car = new VehiclePhysics(this.world.net, this.world.colliders);
    this.crashes = new CarWorld(this.world.net, this.world.colliders);
    this.visual = this.loadSavedCar();
    this.visual.addHeadlights();
    this.setupGarage();
    this.setupDealer();
    this.scene.add(this.visual.root);
    this.scene.add(this.smoke.mesh, this.skids.mesh, this.tracks.mesh);
    this.chase = new ChaseCamera(this.camera, this.world.colliders);
    progress(0.76, 'Drawing the map');
    await paint();
    const base = await createBaseMap(this.world.net, this.world.colliders, paint);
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
    progress(0.8, 'Starting the traffic');
    await paint();
    this.traffic = new Traffic(this.world.net, this.scene);
    this.foot = new OnFoot(this.world.net, this.world.colliders);
    this.foot.floorAt = (x, z) => this.world.venues.inside(x, z)?.y ?? -Infinity;
    this.foot.visual.root.visible = false;
    this.scene.add(this.foot.visual.root);
    this.scene.add(this.fx.group);
    // the first-person hands ride on the camera, so the camera joins the scene
    this.camera.add(this.viewmodel.group);
    this.scene.add(this.camera);
    this.weapons = new Weapons(this.world.colliders, this.world.net, this.world.life, this.traffic, this.fx, this.audio);
    this.weapons.onCarHit = (t, dmg) => this.hitCar(t, dmg);
    this.melee = new Melee(this.world.life, this.audio, this.weapons);
    // every bang the engine fires can light the exhaust
    this.audio.onBang = (s) => { const v = this.visual; if (v.flames) v.flames.fire(s, v.perf.flames ?? 0, v.perf.exhaust ?? 0); };
    this.world.life.onPlayerHit = (dx, dz, f) => {
      if (!this.onFoot) return;
      this.foot.stagger(dx, dz, f);
      this.chase.recoil(0.04, 0.45);
      this.audio.punch('flesh', 1.1);
      this.input.rumble(0.6, 0.8, 140);
      const el = $('hurt');
      el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    };
    progress(0.84, 'Meeting the locals');
    await paint();
    const folk = await people;
    if (folk) {
      CharacterVisual.ground = (x, z, y) => Math.max(this.world.net.surfaceAt(x, z, y).h, this.world.venues.inside(x, z)?.y ?? -Infinity);
      CharacterVisual.adopt(folk);
      this.world.life.adoptPeople(folk);
    }
    for (const p of this.world.parked) this.parkedByCol.set(p.col, p);
    this.spawn();
    this.applyQuality(false);
    this.env.setTime(settings.get('gp.time') as TimeOfDay, true);
    progress(0.88, 'Setting up');
    await paint();
    this.setupMenu();
    this.applySettings();
    this.setupPerfOverlay();
    progress(0.9, 'Compiling shaders');
    await paint();
    await this.warmShaders((f) => progress(0.9 + 0.09 * f, f < 1 ? 'Compiling shaders' : 'Uploading to the GPU'));
    progress(1, 'Welcome to Leonida');
    (window as any).__carCache = carCacheStats;
    (window as any).__carBuilds = carBuildStats;
    // save freshly built car bodies for the next visit once the world is up
    setTimeout(() => void flushCarCache(), 1500);
  }

  /**
   * During loading, compile every shader and upload every mesh and texture, including things
   * hidden right now (room interiors, distant chunks, detailed car models). three.js otherwise does
   * both lazily the first time something appears, which stalled that frame: walking up to the club
   * took 4.9 to 6.5 s to compile its dance floor (in Chrome on Direct3D) and over 100 ms to upload
   * the new area. One offscreen render of the whole scene without culling does it all up front.
   */
  private async warmShaders(report: (f: number) => void = () => {}) {
    // settings applied at load may have queued a quality change, which would rebuild every program
    if (this.qualityDirty) { this.qualityDirty = false; this.applyQuality(true); }
    const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    });
    // render into the buffer the scene really uses (post-processing, linear colour): programs
    // built for the canvas would be sRGB variants that are never used
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.env.composer.renderTarget1);
    try {
      // compileAsync lets the GPU driver build the programs in parallel (KHR_parallel_shader_compile)
      // while the page keeps painting the loading screen; without the extension it behaves like compile
      const job = this.renderer.compileAsync(this.scene, this.camera);
      let done = false;
      job.finally(() => (done = true));
      // nudge the bar while waiting so it never sits still
      for (let f = 0; !done; f = Math.min(0.9, f + 0.06)) { report(f); await Promise.race([job, new Promise((r) => setTimeout(r, 120))]); }
      await job;
      report(1);
      await paint();
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(prev);
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
    }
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

  /** the preset name shown and benchmarked: a Custom setup reports the preset it started from */
  private syncPreset() {
    const p = settings.get<string>('gfx.preset');
    this.quality = Benchmark.preset ?? (QUALITY_PRESETS[p as Quality] ? (p as Quality) : this.quality);
    // a benchmark run measures the preset as defined, without the player's overrides
    this.env.renderScale = Benchmark.preset ? 0 : settings.num('gfx.scale');
  }

  /** graphics in effect: the player's settings, or the pure preset during a benchmark */
  qualitySpec(): QualitySpec {
    return Benchmark.preset ? { ...QUALITY_PRESETS[Benchmark.preset] } : settings.quality();
  }

  /** apply the current graphics settings to every system that scales with them */
  applyQuality(live: boolean) {
    this.syncPreset();
    const q = this.qualitySpec();
    this.env.setQuality(this.quality, q);
    CULL_SCALE.v = q.propsDistance / 650;
    this.traffic.setDensity(q.traffic);
    this.env.setBloom(q.bloom, q.bloomStrength ?? 1);
    this.world.life.crowd.setDetail(q.crowd.near, q.crowd.nearMax, q.crowd.mid);
    this.world.life.farDist = q.crowd.far;
    this.world.grass.setDensity(q.grass ?? 0);
    if (live) this.world.palms.traverse((m) => { if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).count = Math.floor(m.userData.full * q.vegetation); });
    if (this.visual.headlight) configureHeadlight(this.visual.headlight, this.visual.shape, q.headlightShadows);
    CarVisual.seeThrough = q.carInterior;
    this.visual.setSeeThrough(q.carInterior);
    for (const a of this.abandoned) a.visual.setSeeThrough(q.carInterior);
    this.traffic.nearDist = q.carNear;
    this.world.setCarNear(q.carNear);
  }

  pauseMenu!: PauseMenu;
  /** graphics settings changed: rebuild once at the start of the next frame */
  private qualityDirty = false;
  /** frame-rate cap (0 = none) and time-of-day cycle state */
  private fpsLimit = 0;
  private nextFrame = 0;
  private cycleT = 0;

  setupMenu() {
    this.pauseMenu = new PauseMenu(this.input, {
      resume: () => this.setPaused(false),
      map: () => { this.setPaused(false); this.bigmap.toggle(true); },
      resetCar: () => { this.setPaused(false); this.resetToRoad(); },
      perf: () => this.perfOverlay.toggle(),
      perfOn: () => this.perfOverlay.visible,
      bench: () => Benchmark.launch(),
      internalRes: () => {
        const db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
        return `${db.x}×${db.y}`;
      },
    });
    settings.onChange((id) => this.applySetting(id));
    document.addEventListener('fullscreenchange', () => settings.set('disp.fullscreen', !!document.fullscreenElement, false));
    document.addEventListener('visibilitychange', () => {
      if (!this.audio.ctx || this.paused) return;
      if (document.hidden && !settings.bool('aud.unfocused')) this.audio.ctx.suspend();
      else if (!document.hidden) this.audio.ctx.resume();
    });
  }

  /** push every saved setting into the game (startup) */
  private applySettings() {
    for (const id of ['gfx.motion', 'gfx.particles', 'gfx.flames', 'gfx.mirrors', 'disp.fpsLimit', 'disp.fpsCounter', 'disp.brightness', 'disp.fov', 'disp.minimap', 'disp.speedo', 'disp.hints',
      'aud.master', 'gp.peds', 'gp.units', 'gp.shake', 'gp.recenter', 'ast.traction']) this.applySetting(id);
  }

  /** one setting changed: apply it where it lives */
  private applySetting(id: string) {
    const S = settings;
    if (id.startsWith('key.')) { this.input.rebound(); this.hudWeapon = ''; if (this.started) this.setHint(this.onFoot); return; }
    if (id.startsWith('gfx.')) {
      if (id === 'gfx.bloom' || id === 'gfx.bloomStrength') this.env.setBloom(S.bool('gfx.bloom'), S.num('gfx.bloomStrength'));
      else if (id === 'gfx.motion') this.env.speedFx = S.bool('gfx.motion');
      else if (id === 'gfx.particles') this.smoke.amount = S.num('gfx.particles');
      else if (id === 'gfx.mirrors') this.mirrorQ = S.num('gfx.mirrors');
      else if (id === 'gfx.flames') { this.flameDetail = S.num('gfx.flames'); this.visual.flames?.dispose(); this.visual.flames = null; }
      else this.qualityDirty = true;
      return;
    }
    if (id.startsWith('aud.')) {
      const a = this.audio;
      a.volume = S.num('aud.master'); a.muted = S.bool('aud.mute');
      a.levels = { engine: S.num('aud.engine'), effects: S.num('aud.effects'), ambience: S.num('aud.ambience'), music: S.num('aud.music') };
      a.applyVolume();
      return;
    }
    if (id.startsWith('ast.')) { this.applyCarPhysics(); return; }
    switch (id) {
      case 'disp.fullscreen': {
        const on = S.bool(id);
        if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => S.set(id, false, false));
        else if (!on && document.fullscreenElement) document.exitFullscreen?.();
        break;
      }
      case 'disp.fpsLimit': this.fpsLimit = S.num(id); break;
      case 'disp.fpsCounter': document.body.classList.toggle('hud-no-fps', !S.bool(id)); break;
      case 'disp.brightness': this.env.brightness = S.num(id); this.env.refreshLook(); break;
      case 'disp.fov': this.chase.baseFov = S.num(id); break;
      case 'disp.minimap': document.body.classList.toggle('hud-no-minimap', !S.bool(id)); break;
      case 'disp.speedo': document.body.classList.toggle('hud-no-speedo', !S.bool(id)); break;
      case 'disp.hints': document.body.classList.toggle('hud-no-hints', !S.bool(id)); break;
      case 'gp.traffic': if (!Benchmark.preset) this.traffic.setDensity(S.num(id)); break;
      case 'gp.peds': this.world.life.density = Benchmark.preset ? 1 : S.num(id); break;
      case 'gp.units': this.units = S.get(id) as 'mph' | 'kmh'; break;
      case 'gp.time': if (this.env.time !== S.get(id)) this.env.setTime(S.get(id) as TimeOfDay); this.cycleT = 0; break;
      case 'gp.shake': this.chase.shakeScale = S.num(id); break;
      case 'gp.recenter': this.chase.recenter = S.num(id); break;
    }
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.pauseMenu.show(p);
    if (p) { document.exitPointerLock?.(); this.audio.ctx?.suspend(); }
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
  /** doors, bonnet, boot and lights of the driven car, from the driver's seat */
  carMenu!: VehicleMenu;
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
        this.car.C = this.withAssists(carConfig(id, v.perf, v.mods));
        return v;
      }
    } catch { /* a broken save just means a stock car */ }
    const v = new CarVisual(DEFAULT_VEHICLE, 0xff2d7a);
    this.car.C = this.withAssists(carConfig(DEFAULT_VEHICLE));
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
    this.car.C = this.withAssists(carConfig(this.visual.shapeName, this.visual.perf, this.visual.mods));
  }

  /** the player's driving-assist levels applied to a car's tuned values (1 = as tuned) */
  private withAssists<C extends ReturnType<typeof carConfig>>(C: C): C {
    const tc = settings.num('ast.traction'), sa = settings.num('ast.stability'), cs = settings.num('ast.countersteer');
    return { ...C,
      tractionControl: C.tractionControl * tc,
      stabilityAssist: C.stabilityAssist * sa,
      highSpeedYawDamp: C.highSpeedYawDamp * (0.4 + 0.6 * sa),
      counterSteerAssist: C.counterSteerAssist * cs,
    };
  }

  /** swap the player's car model (keeps the lights; disposes the old model) */
  private replaceVisual(v: CarVisual) {
    const old = this.visual;
    v.takeLightsFrom(old);
    v.root.position.copy(old.root.position);
    v.root.rotation.copy(old.root.rotation);
    this.scene.remove(old.root);
    old.flames?.dispose(); old.flames = null;
    if (this.cockpitOf === old) { this.cockpit?.dispose(); this.cockpit = null; this.cockpitOf = null; this.fpCar = false; }
    old.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); }
    });
    this.scene.add(v.root);
    this.visual = v;
    // a rebuilt body (garage parts, quality change) keeps its dents
    applyDents(v, this.ownSt.dents);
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
          v.setLivery(host.mods);
          v.setUnderglow(host.mods.underglow);
          v.setSmoked(!!host.mods.smoked);
          v.mods = { ...host.mods };
        }
        game.visual.perf = { ...host.perf };
        game.visual.custom = true;
        game.applyCarPhysics();
        game.saveCar();
      },
      exit() { game.leaveGarage(); },
      baked() { return !!bakedOf(game.visual.shape); },
      electric() { return !!vehicle(game.visual.shapeName).audio.electric; },
      damage() { const st = game.ownSt; return Math.max(dentAmount(st.dents), 1 - st.hp / st.maxHp); },
      repair() { game.repairOwn(); },
    };
    this.garageMenu = new GarageMenu(host);
    this.carMenu = new VehicleMenu({
      carName() { const d = vehicle(game.visual.shapeName); return `${d.make} ${d.model}`; },
      panels() { return game.visual.panels.map((p) => ({ name: p.name, open: p.target > 0 })); },
      setPanel(name, open) { game.visual.setPanel(name, open); },
      lights() { return game.headlights; },
      setLights(on) { game.headlights = on; },
    });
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

  // ---------- first person ----------
  /** who is in first person this frame (cockpit camera in the car, or toggled on foot), and the switches between */
  private firstPerson(_dt: number) {
    const shop = !!this.garageAt || !!this.dealerAt;
    const car = this.started && !this.onFoot && this.chase.cockpit && !shop && !this.ownSt.burnt;
    const foot = this.started && this.onFoot && this.chase.footFP && !shop && !this.world.venues.lap;
    const v = this.visual;
    if (car && this.cockpitOf !== v) { this.cockpit?.dispose(); this.cockpit = new Cockpit(v); this.cockpitOf = v; this.fpCar = false; }
    if (car !== this.fpCar) {
      // from the seat the cabin and the wheel are always drawn and the glass is see-through
      v.setSeeThrough(car ? true : this.qualitySpec().carInterior);
      if (this.cockpit) this.cockpit.visible = car;
      this.fpCar = car;
    }
    if (foot !== this.fpFoot) {
      this.fpFoot = foot;
      this.viewmodel.group.visible = foot;
      // the player's own body is not drawn from inside its head
      this.foot.visual.root.visible = !foot && this.onFoot;
      this.weapons.muzzleFrom = foot ? (id, out) => this.viewmodel.muzzle(id, out) : undefined;
    }
  }

  // ---------- private dance ----------
  /** sit down in a strip club booth: first person from the seat while the booth's dancer dances */
  private startLap(v: Venue) {
    const V = this.world.venues, seat = V.boothSeat(v);
    this.melee.reset();
    this.weapons.select(null);
    this.foot.place(seat.x, seat.z, seat.a, seat.y);
    this.foot.visual.root.visible = false;
    this.lapYaw = 0; this.lapPitch = 0.1;
    V.lap = { v, t: -1 };
    this.toast('PRIVATE DANCE');
  }

  private endLap() {
    const V = this.world.venues, L = V.lap;
    if (!L) return;
    V.lap = null;
    // stand up in front of the sofa, facing the room
    const seat = V.boothSeat(L.v);
    this.foot.place(seat.x + Math.sin(seat.a) * 1.0, seat.z + Math.cos(seat.a) * 1.0, seat.a, seat.y);
    this.chase.footYaw = seat.a;
    this.foot.visual.root.visible = !this.fpFoot;
  }

  /** the seated view: eye height on the sofa, looking at the dancer, free to look round a little */
  private lapCamera(_dt: number) {
    const seat = this.world.venues.boothSeat(this.world.venues.lap!.v);
    const cam = this.camera;
    cam.position.set(seat.x + Math.sin(seat.a) * 0.05, seat.y + 1.13, seat.z + Math.cos(seat.a) * 0.05);
    cam.rotation.set(this.lapPitch, seat.a + Math.PI + this.lapYaw, 0, 'YXZ');
    if (cam.fov !== 62) { cam.fov = 62; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    this.foot.visual.root.visible = false;
  }

  // ---------- holding the car still (tuning bay, showroom) ----------
  private hold: { fx: number; fz: number; fh: number; tx: number; tz: number; th: number; y: number; t: number } | null = null;
  /** seconds since the last rev preview; the engine is off while held otherwise */
  private revIdle = 99;
  /** what is left of a garage throttle blip (s), and a blip waiting for the engine to start */
  private blipT = 0;
  private blipQueued = false;
  /** seconds the player's engine has been running */
  private engineRunT = 0;
  /** exhaust flame detail from the graphics settings: 0 off, 1 simple, 2 full */
  private flameDetail = 2;
  // ---------- first person ----------
  /** the cockpit extras of the player's car (built the first time the cockpit view is used) */
  private cockpit: Cockpit | null = null;
  private cockpitOf: CarVisual | null = null;
  /** hands and gun in front of the camera on foot */
  private viewmodel = new Viewmodel();
  /** the first-person state last frame, to undo what it changed when it ends */
  private fpCar = false;
  private fpFoot = false;
  private shotsFired = 0;
  private lookD = { x: 0, y: 0 };
  /** rear-view mirror quality: 0 off, 1 low, 2 high */
  private mirrorQ = 1;

  /** immobilise the player's car and ease it into a pose (the physics stops acting on it) */
  private holdCar(to: { x: number; z: number; heading: number }, y: number) {
    const c = this.car;
    c.held = true; c.rev = 0; this.blipT = 0; this.blipQueued = false;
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
  /** a strip club booth within reach, and the private dance in progress (seconds, and the look) */
  private boothHere: Venue | null = null;
  private lapYaw = 0; private lapPitch = 0;
  /** the enterable building the player is in (indoor acoustics, lights) */
  indoor: Venue | null = null;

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
      this.crashes.remove(a);
      this.world.colliders.disable(a.col);
      this.scene.remove(a.visual.root);
      a.visual.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); }
      });
    }
    this.abandoned = this.abandoned.filter((a) => !gone.has(a));
  }

  /** cars that could be hit this frame: near the player's car or near a car already moving */
  private crashCandidates(driving: boolean): Candidate[] {
    const R = 10, near: { x: number; z: number }[] = [];
    if (driving) near.push(this.car);
    for (const b of this.crashes.bodies) if (!b.asleep) near.push(b);
    const out: Candidate[] = [];
    if (!near.length) return out;
    const close = (x: number, z: number) => near.some((p) => Math.abs(p.x - x) < R && Math.abs(p.z - z) < R);
    for (const p of this.world.parked) {
      if (p.taken || !close(p.x, p.z)) continue;
      const S = vehicle(p.shape).shape;
      out.push({ kind: 'parked', ref: p, x: p.x, y: p.h, z: p.z, h: p.ang, vx: 0, vz: 0, m: vehicle(p.shape).spec.mass, hx: S.width / 2, hz: S.length / 2 });
    }
    for (const a of this.abandoned) {
      if (!close(a.x, a.z) || this.crashes.find(a)) continue;
      const S = a.visual.shape;
      out.push({ kind: 'loose', ref: a, x: a.x, y: a.h, z: a.z, h: a.ang, vx: 0, vz: 0, m: vehicle(a.visual.shapeName).spec.mass, hx: S.width / 2, hz: S.length / 2 });
    }
    for (const c of this.traffic.cars) {
      if (!c.active || c.body || !close(c.x, c.z)) continue;
      const S = this.traffic.shapes[c.variant];
      const moving = c.crashed > 0;
      out.push({ kind: 'traffic', ref: c, x: c.x, y: c.y, z: c.z, h: c.heading,
        vx: moving ? c.vx : Math.sin(c.heading) * c.speed, vz: moving ? c.vz : Math.cos(c.heading) * c.speed,
        m: this.traffic.masses[c.variant], hx: S.width / 2, hz: S.length / 2 });
    }
    return out;
  }

  /** a car something touched: simulate it as a rigid body until it comes to rest */
  private wakeCar(cd: Candidate): CarBody | null {
    const K = CRASH_CONFIG, I = carInertia(cd.m, cd.hx, cd.hz);
    if (cd.kind === 'traffic') {
      const c = cd.ref as Traffic['cars'][number];
      if (c.vy !== 0 || c.body || !c.active) return null; // airborne after an explosion (Traffic flies it), or already simulated
      c.body = true; c.crashed = 1e9; c.turn = null; c.groundY = c.y; c.speed = 0;
      return new CarBody('traffic', c, c.x, c.y, c.z, c.heading, cd.m, I, cd.hx, cd.hz, K.trafficBrake);
    }
    // never promote a parked car twice (that would leave a second copy behind) or wake a car twice
    if (cd.kind === 'parked' && (cd.ref as ParkedCar).taken) return null;
    if (cd.kind === 'loose' && (this.crashes.find(cd.ref) || !this.abandoned.includes(cd.ref as LooseCar))) return null;
    const a = cd.kind === 'parked' ? this.promoteParked(cd.ref as ParkedCar) : (cd.ref as LooseCar);
    return new CarBody('loose', a, a.x, a.h, a.z, a.ang, cd.m, I, cd.hx, cd.hz, K.parkedBrake);
  }

  /** copy knocked cars' poses to their owners; damage, sound and sleep */
  private syncCrashes() {
    const W = this.crashes;
    W.bodies = W.bodies.filter((b) => b.kind === 'traffic' ? (b.ref as Traffic['cars'][number]).active && !!(b.ref as Traffic['cars'][number]).body : this.abandoned.includes(b.ref as LooseCar));
    const put = (b: CarBody) => {
      if (b.kind === 'traffic') {
        const c = b.ref as Traffic['cars'][number];
        c.x = b.x; c.z = b.z; c.y = b.y; c.heading = b.h; c.vx = b.vx; c.vz = b.vz; c.groundY = b.y;
      } else {
        const a = b.ref as LooseCar;
        a.x = b.x; a.z = b.z; a.h = b.y; a.ang = b.h;
        if (!a.st.burnt && a.st.lift <= 0 && a.st.roll === 0) { a.visual.root.position.set(b.x, b.y, b.z); a.visual.root.rotation.set(0, b.h, 0); }
        this.world.colliders.move(a.col as BoxCol, b.x, b.z, b.h, b.y - 0.5, b.y + 1.6);
      }
    };
    for (const b of W.bodies) put(b);
    for (const b of W.sleepers()) {
      put(b);
      // a traffic car that stopped stays where it is until it can despawn unseen
      if (b.kind === 'traffic') { const c = b.ref as Traffic['cars'][number]; c.body = false; c.crashed = 0.5; c.vx = c.vz = 0; c.spin = 0; }
    }
    // damage from hard hits, shared by mass: the lighter car takes more
    const P = this.focus();
    for (const h of W.hits) {
      const over = h.speed - CRASH_CONFIG.damageSpeed;
      const mA = h.a === 'player' ? this.car.C.mass : h.a.m, mB = h.b.m;
      if (h.b.kind !== 'traffic' && settings.bool('gp.deform')) {
        const a = h.b.ref as LooseCar, dx = a.x - h.x, dz = a.z - h.z, l = Math.hypot(dx, dz) || 1;
        this.dent(a.visual, a.st, h.x, h.z, dx / l, dz / l, h.speed, a.ang);
      }
      if (over > 0) {
        const dmg = over * CRASH_CONFIG.damagePerMs;
        this.crashDamage(h.a, dmg * (2 * mB) / (mA + mB), h.x, h.z);
        this.crashDamage(h.b, dmg * (2 * mA) / (mA + mB), h.x, h.z);
      }
      // other cars' crashes are heard from where they happen
      if (h.a !== 'player') {
        const d = Math.hypot(h.x - P.x, h.z - P.z);
        if (h.speed > 3 && d < 90) this.audio.impact(h.speed, 'car', h.x, this.car.y, h.z);
      }
    }
    W.hits.length = 0;
  }

  /** bend a full-detail car's bodywork where it was hit (n: the way the hit pushed it) */
  private dent(v: CarVisual, st: CarState, x: number, z: number, nx: number, nz: number, speed: number, heading: number) {
    if (st.burnt || st.dents.length >= DEFORM_CONFIG.maxDents) return;
    const d = dentFromHit(v, x, z, nx, nz, speed, heading);
    if (!d) return;
    st.dents.push(d);
    applyDents(v, st.dents);
  }

  /** the garage straightens the body and fixes everything, free */
  repairOwn() {
    repairDents(this.visual);
    const st = this.ownSt;
    st.dents = []; st.hp = st.maxHp; st.fuse = 0;
  }

  private crashDamage(who: CarBody | 'player', amount: number, x: number, z: number) {
    if (who === 'player') { if (settings.bool('gp.damage')) damageCar(this.ownSt, amount); return; }
    if (who.kind === 'traffic') { const c = who.ref as Traffic['cars'][number]; this.traffic.damage(c, amount, c.x - x, c.z - z); }
    else damageCar((who.ref as LooseCar).st, amount);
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
    if (st && !(st === this.ownSt && !settings.bool('gp.damage'))) damageCar(st, dmg);
  }

  toggleVehicle(force = false) {
    if (this.onFoot && this.foot.down) return; // get up first
    if (!this.onFoot) {
      if (this.car.speed > 7 && !force) { this.toast('SLOW DOWN TO EXIT'); return; }
      // step out on the driver's (left) side, or the right if blocked
      const c = this.car;
      const lx = Math.cos(c.heading), lz = -Math.sin(c.heading);
      const tmp: any[] = [];
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      // beside the driver's door; with both sides blocked, further out, then behind or ahead of the car
      let side = 1, out = 1.75, along = 0.4;
      search: for (const [off, al] of [[1.75, 0.4], [2.6, 0.4], [2.6, -1.8], [2.6, 2.6]]) {
        for (const sd of [1, -1]) {
          tmp.length = 0;
          this.world.colliders.collideBox(c.x + lx * sd * off + fx * al, c.z + lz * sd * off + fz * al, 0.3, 0.3, 0, c.y + 0.3, c.y + 1.7, tmp);
          if (!tmp.length) { side = sd; out = off; along = al; break search; }
        }
      }
      this.foot.place(c.x + lx * side * out + fx * along, c.z + lz * side * out + fz * along, c.heading + side * Math.PI / 2, c.y);
      this.onFoot = true;
      this.foot.visual.root.visible = true;
      this.doorSound();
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
        this.crashes.remove(a);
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
    this.doorSound();
    this.seatPlayer();
  }

  /** a car door opening, then shutting behind the player */
  private doorSound() {
    this.audio.door(true);
    setTimeout(() => this.audio.door(false), 650);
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
    // frame-rate cap: skip display refreshes until the next slot (1 ms slack absorbs vsync jitter)
    if (this.fpsLimit && !this.bench) {
      if (now < this.nextFrame - 1) return;
      const iv = 1000 / this.fpsLimit;
      this.nextFrame = Math.max(this.nextFrame + iv, now);
      if (this.nextFrame > now + iv) this.nextFrame = now + iv;
    }
    // the benchmark advances the simulation in fixed steps so every run sees the same world
    const dt = this.bench ? 1 / 60 : Math.max(0, Math.min(0.1, (now - this.last) / 1000));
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
    if (this.qualityDirty) { this.qualityDirty = false; this.applyQuality(true); }
    const back = !!inp.gamepad?.buttons[8]?.pressed;
    if (this.bigmap) {
      const P0 = this.focus();
      this.bigmap.player = { x: P0.x, z: P0.z, heading: this.onFoot ? this.foot.heading : this.car.ih };
    }
    if (this.started && !this.paused && (inp.actHit('map') || (back && !this.backWas))) this.bigmap.toggle();
    this.backWas = back;
    if (this.bigmap?.open) {
      if (this.bigmap.keys((...c: string[]) => inp.down(...c), (c: string) => inp.hit(c), dt, inp.gamepad)) this.bigmap.toggle(false);
      this.bigmap.draw(performance.now() / 1000);
      this.last = performance.now();
      inp.endFrame();
      return;
    }
    const inGarage = !!this.garageAt || !!this.dealerAt;
    // the vehicle menu: only from the driver's seat, and it never stops the game
    {
      const can = this.started && !this.paused && !this.onFoot && !inGarage;
      if (this.carMenu.open && (!can || inp.hit('Escape'))) { this.carMenu.toggle(false); inp.pressed.delete('Escape'); }
      else if (can && inp.actHit('carMenu')) this.carMenu.toggle();
      this.carMenu.keys((...c: string[]) => c.some((k) => inp.hit(k)));
      inp.muted.clear();
      if (this.carMenu.open) for (const k of VehicleMenu.KEYS) inp.muted.add(k);
      this.carMenu.refresh();
    }
    if (this.garageAt) this.garageMenu.keys((...c: string[]) => c.some((k) => inp.hit(k)), (...c: string[]) => inp.down(...c), dt);
    else if (this.dealerAt) this.dealerMenu.keys((...c: string[]) => c.some((k) => inp.hit(k)), (...c: string[]) => inp.down(...c), dt);
    else if (this.started && !this.paused && (inp.hit('Escape') || (!!inp.gamepad?.buttons[9]?.pressed && !this.startWas))) this.setPaused(true);
    else if (this.paused && this.pauseMenu.keys(dt)) this.setPaused(false);
    this.startWas = !!inp.gamepad?.buttons[9]?.pressed;
    if (this.paused) { inp.endFrame(); return; }
    GLOBAL_UNIFORMS.uTime.value += dt;
    // time passes on its own when the player chose a cycle length
    const cyc = settings.num('gp.cycle');
    if (cyc > 0 && this.started && !this.bench) {
      this.cycleT += dt;
      if (this.cycleT > cyc) settings.set('gp.time', TIMES[(TIMES.indexOf(this.env.time) + 1) % TIMES.length]);
    }
    SKY_UNIFORMS.uTime.value = GLOBAL_UNIFORMS.uTime.value;

    if (this.started && !inGarage) {
      if (!this.onFoot && inp.actHit('camera')) { this.chase.cycle(); this.toast(CAMERA_CONFIG.modes[this.chase.mode].name.toUpperCase() + ' CAMERA'); }
      else if (this.onFoot && inp.actHit('camera')) { this.chase.footFP = !this.chase.footFP; this.toast(this.chase.footFP ? 'FIRST PERSON' : 'THIRD PERSON'); }
      if (inp.actHit('lights')) { this.headlights = !this.headlights; this.toast(this.headlights ? 'HEADLIGHTS ON' : 'HEADLIGHTS OFF'); }
      if (this.onFoot && this.weapons.current && inp.actHit('reload')) this.weapons.reload();
      else if (inp.actHit('reset')) this.resetToRoad();
      if (inp.actHit('timeOfDay')) {
        const i = TIMES.indexOf(this.env.time);
        const t = TIMES[(i + 1) % TIMES.length];
        settings.set('gp.time', t);
        this.toast(({ golden: 'GOLDEN HOUR', sunset: 'SUNSET', night: 'NIGHT', afternoon: 'AFTERNOON' } as any)[t]);
      }
      this.chase.lookBack = inp.act('lookBack');
      const lk = inp.look();
      this.lookD.x = lk.x; this.lookD.y = lk.y;
      if (this.world.venues.lap) {
        this.lapYaw = THREE.MathUtils.clamp(this.lapYaw - lk.x * CAMERA_CONFIG.mouseSensitivity, -1.1, 1.1);
        this.lapPitch = THREE.MathUtils.clamp(this.lapPitch - lk.y * CAMERA_CONFIG.mouseSensitivity, -0.7, 0.4);
      } else if (this.onFoot) this.chase.footLook(lk.x, lk.y);
      else this.chase.addLook(lk.x, lk.y);
      const yb = !!inp.gamepad?.buttons[3]?.pressed;
      const lap = this.world.venues.lap;
      if (lap) {
        // any of these gets up from the booth
        if (inp.actHit('interact') || inp.actHit('enterExit') || inp.actHit('forward') || inp.actHit('back') || inp.actHit('jump') || (yb && !this.ybWas)) this.endLap();
      } else if (this.boothHere && inp.actHit('interact')) this.startLap(this.boothHere);
      else if (this.dealerHere && inp.actHit('interact')) this.enterDealer(this.dealerHere);
      else if (inp.actHit('enterExit') || (yb && !this.ybWas)) this.toggleVehicle();
      this.ybWas = yb;
    }

    perf.mark('input');
    // fixed-step physics
    const drive = this.started && !this.onFoot && !this.ownSt.burnt && !inGarage ? inp.drive() : { throttle: 0, brake: 0, steer: 0, handbrake: true };
    const step = 1 / PHYSICS_HZ;
    this.acc += dt;
    let n = 0;
    const driving = this.started && !this.onFoot && !inGarage && !this.dealerAt;
    const cands = this.crashCandidates(driving);
    const wake = (cd: Candidate) => this.wakeCar(cd);
    // street furniture in the car's way goes over before the physics would bounce off it
    if (driving) {
      const c = this.car, slow = this.world.props.breakables.sweep(c.x, c.z, c.heading, c.C.halfWidth, c.C.halfLength, c.vx, c.vz, dt);
      if (slow > 0) { c.vx *= 1 - slow; c.vz *= 1 - slow; }
    }
    while (this.acc >= step && n < 12) {
      this.car.savePrev();
      this.car.step(step, drive);
      this.crashes.step(step, driving ? this.car : null, cands, wake);
      this.acc -= step;
      n++;
    }
    if (n >= 12) this.acc = 0;
    this.car.interp(Math.min(1, this.acc / step));
    this.syncCrashes();
    this.updateHold(dt);
    if (this.car.inWater > 2.2 && !this.onFoot) this.resetToRoad();
    perf.mark('physics');
    if (this.onFoot && !this.dealerAt && !this.world.venues.lap) {
      const gp = inp.gamepad;
      let fwd = (inp.act('forward') ? 1 : 0) - (inp.act('back') ? 1 : 0);
      let right = (inp.act('right') ? 1 : 0) - (inp.act('left') ? 1 : 0);
      if (gp) {
        const dz = Math.max(0.1, settings.num('ctl.deadzone'));
        if (Math.abs(gp.axes[1] ?? 0) > dz) fwd = -(gp.axes[1] ?? 0);
        if (Math.abs(gp.axes[0] ?? 0) > dz) right = gp.axes[0] ?? 0;
      }
      const c = this.car;
      const OS = this.visual.shape;
      const obstacles: Obb[] = [carObb(OS, c.x, c.z, c.heading, c.y, 'own'), ...this.abandoned.map((a) => carObb(a.visual.shape, a.x, a.z, a.ang, a.h, a))];
      // parked and traffic cars close by: walls to walk around, tops to climb onto
      const f = this.foot, near = (x: number, z: number) => Math.abs(x - f.x) < 9 && Math.abs(z - f.z) < 9;
      for (const p of this.world.parked) if (!p.taken && near(p.x, p.z)) obstacles.push(carObb(vehicle(p.shape).shape, p.x, p.z, p.ang, p.h, p.col));
      for (const t of this.traffic.cars) if (t.active && near(t.x, t.z)) obstacles.push(carObb(this.traffic.shapes[t.variant], t.x, t.z, t.heading, t.y, t));
      const sprint = inp.act('sprint') || !!gp?.buttons[0]?.pressed;
      const jump = inp.actHit('jump') || !!gp?.buttons[2]?.pressed;
      const crouch = inp.act('crouch') || !!gp?.buttons[10]?.pressed;
      // knocked down: no shooting or fighting until back on the feet
      if (this.foot.down) { this.foot.update(Math.min(dt, 0.05), { fwd: 0, right: 0, sprint: false, jump: false }, this.chase.footYaw, obstacles); this.melee.reset(); this.weapons.lower(); }
      else {
      this.updateWeapons(dt, obstacles, Math.hypot(fwd, right) > 0.1);
      const aiming = this.weapons.aiming, M = this.melee;
      const fighting = M.move !== null;
      this.foot.update(Math.min(dt, 0.05), { fwd, right, sprint: sprint && !aiming && !fighting, jump: jump && !fighting, aim: aiming, crouch, face: M.face ?? M.lockYaw ?? (this.chase.footFP || (M.guard > 0.5 && !M.move && this.input.act('guard')) ? this.chase.footYaw : null) }, this.chase.footYaw, obstacles);
      }
      // the player's face: scared on the ground, set hard while fighting or taking aim
      const pf = this.foot.visual.human;
      if (pf) { pf.mood.fear = this.foot.down ? 1 : 0; pf.mood.anger = !this.foot.down && (this.weapons.aiming || this.melee.move !== null || this.melee.guard > 0.5) ? 0.8 : 0; }
    }

    perf.mark('player');
    // traffic + signals
    this.signalClock += dt;
    this.traffic.setEye(this.camera.position);
    this.traffic.update(dt, this.car, this.signalPhase, this.onFoot ? this.foot : undefined);
    this.updateCarDamage(dt);
    {
      // rockets fly on whether the player is on foot or not; they can hit the player's car and loose cars
      const c = this.car;
      this.weapons.updateRockets(dt, [carObb(this.visual.shape, c.x, c.z, c.heading, c.y, 'own'), ...this.abandoned.map((a) => carObb(a.visual.shape, a.x, a.z, a.ang, a.h, a))]);
    }
    this.explosions();
    this.cleanupLoose(dt);
    {
      const F = this.focus();
      const g = this.world.garages.update(dt, F, this.started && !this.onFoot && !this.ownSt.burnt ? this.car : null, this.garageAt);
      if (g && !this.garageAt) this.enterGarage(g);
      this.dealerHere = this.world.dealers.update(dt, F, this.onFoot, this.car.speed, this.dealerAt, this.dealerMenu.spinning);
      this.indoor = this.world.venues.update(dt, F, this.onFoot, this.camera.position);
      $('dealer-prompt').classList.toggle('show', this.started && !!this.dealerHere && !this.dealerAt && !this.ownSt.burnt);
      const L = this.world.venues.lap;
      this.boothHere = this.started && this.onFoot && !L ? this.world.venues.boothNear(this.foot.x, this.foot.z) : null;
      if (L) { if (L.t >= 0) L.t += dt; if (L.t > 48) this.endLap(); }
      const bp = $('booth-prompt');
      bp.classList.toggle('show', !!this.boothHere || !!L);
      bp.innerHTML = L ? 'Press <b>E</b> to get up' : 'Press <b>E</b> for a private dance';
    }
    perf.mark('traffic');
    this.traffic.effects(this.fx, dt);
    this.fx.update(dt);
    this.world.props.updateSignals(this.signalPhase);
    perf.mark('effects');
    const P = this.focus();
    const c = this.car;
    const carBox = this.onFoot ? null : { x: c.x, y: c.y, z: c.z, h: c.heading, hx: c.C.halfWidth, hz: c.C.halfLength, vx: c.vx, vz: c.vz, speed: Math.hypot(c.vx, c.vz) };
    this.world.life.playerArmed = this.onFoot && !!this.weapons.current;
    // pose only the skinned people the camera can see (Life pads the test so shadows still fall in)
    this.camera.updateMatrixWorld();
    this.lifeView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.lifeFrustum.setFromProjectionMatrix(this.lifeView);
    this.world.life.frustum = this.lifeFrustum;
    this.world.life.cam = this.camera.position;
    // the chase camera pulled in against a wall can end up inside the player: hide the body then
    const ph = this.foot.visual.human;
    if (ph) {
      const cp = this.camera.position, f = this.foot;
      ph.inst.mesh.visible = !(this.onFoot && Math.hypot(cp.x - f.x, cp.z - f.z) < PLAYER_CAM_HIDE && cp.y > f.y - 0.1 && cp.y < f.y + 1.95);
    }
    this.world.life.playerHead = this.onFoot ? this.foot.y + 1.6 : this.car.y + 1.1;
    this.world.life.update(dt, P.x, P.z, carBox, GLOBAL_UNIFORMS.uTime.value);
    perf.mark('pedestrians');

    // impacts
    if (this.car.impact > 2.5) {
      this.audio.impact(this.car.impact, this.car.impactTag);
      if (!this.onFoot) inp.rumble(this.car.impact / 14, this.car.impact / 9, 120 + this.car.impact * 12);
      this.chase.trauma = Math.min(1, this.chase.trauma + this.car.impact / 18);
    }
    if (this.car.impact > DEFORM_CONFIG.minSpeed && !this.onFoot && settings.bool('gp.deform')) {
      const c = this.car;
      this.dent(this.visual, this.ownSt, c.impactPx, c.impactPz, c.impactNx, c.impactNz, c.impact, c.heading);
    }
    this.car.impact = 0;

    this.syncVisual(dt);
    this.effects(dt);
    perf.mark('effects');
    this.firstPerson(dt);
    if (this.started && this.onFoot && this.fpFoot) this.chase.updateFootFP(dt, { x: this.foot.x, y: this.foot.y - 0.5 * this.foot.crouchW, z: this.foot.z, speed: this.foot.speed, grounded: !this.foot.airborne }, this.weapons.aim);
    else if (this.started && this.onFoot) this.chase.updateFoot(dt, { x: this.foot.x, y: this.foot.y - 0.38 * this.foot.crouchW, z: this.foot.z, heading: this.foot.heading, speed: this.foot.speed }, Math.max(this.weapons.aim, this.melee.lockAmt * MELEE_CONFIG.holdZoom));
    else if (this.started && this.fpCar) this.chase.updateCockpit(dt, this.car, this.visual.body, this.visual.eye);
    else if (this.started) { this.chase.nose = this.visual.shape.length / 2; this.chase.tall = this.visual.shape.roof; this.chase.update(dt, this.car); }
    if (!this.fpCar && !this.fpFoot) this.chase.thirdPerson();
    if (this.world.venues.lap) this.lapCamera(dt);
    if (this.fpCar && this.cockpit) {
      const c = this.car;
      this.cockpit.update(dt, { speed: c.speed, rpm: c.rpm, redline: c.C.redline, gear: c.gear, kmh: this.units === 'kmh', night: GLOBAL_UNIFORMS.uNight.value }, this.renderer, this.scene, this.mirrorQ);
    }
    if (this.fpFoot) {
      const W = this.weapons, M = this.melee;
      if (W.kick > 0) this.shotsFired++;
      this.viewmodel.update(dt, {
        weapon: W.current, aim: W.aim, shots: this.shotsFired, reload: W.current && W.reloading > 0 ? 1 - W.reloading / WEAPON_CONFIG[W.current].reload : -1,
        melee: M.move, meleeP: M.progress, guard: M.guard, bob: this.chase.bobPhase, bobAmt: Math.min(1, this.foot.speed / 2.4) * (this.foot.airborne ? 0 : 1),
        lookDX: this.lookD.x, lookDY: this.lookD.y, sprint: this.foot.speed > 5,
      });
    }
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
      // engine off while tuning; R holds the throttle open (and starts the engine), B blips it -
      // a stab and a lift, to hear and see the overrun. Only while a key acts does it rev.
      // A key pressed with the engine off starts it first; the throttle only acts once it runs.
      if (inp.hit('KeyB')) this.blipQueued = true;
      const running = this.engineRunT > GARAGE_CONFIG.startTime;
      if (this.blipQueued && running) { this.blipT = GARAGE_CONFIG.blipTime; this.blipQueued = false; }
      this.blipT = Math.max(0, this.blipT - dt);
      const held = inp.down('KeyR');
      this.car.rev = (held && running) || this.blipT > 0 ? 1 : 0;
      this.revIdle = held || this.blipQueued || this.blipT > 0 ? 0 : this.revIdle + dt;
    }
    if (this.onFoot || (this.garageAt && this.revIdle > 2.5)) this.engineOffTimer += dt; else this.engineOffTimer = 0;
    this.engineRunT = this.engineOffTimer < 1.2 ? this.engineRunT + dt : 0;
    this.audio.update({
      rpm: this.car.rpm, throttle: this.car.throttle, speed: this.car.speed,
      slip: Math.max(Math.abs(this.car.rearSlip) * (this.car.airborne ? 0 : 1), this.car.wheelspinAmt * 0.8, drive.handbrake && this.car.speed > 3 ? 0.5 : 0),
      gearShift: false, oceanAmt: Math.max(0, 1 - oceanD / 400), cityAmt: urbanFactor(P.x, P.z), horn: this.started && !this.onFoot && inp.act('horn'), engineOn: this.engineOffTimer < 1.2, inAir: this.car.airborne, dt, engine: vehicle(this.visual.shapeName).audio,
      gear: this.car.gear, surface: this.car.surface.type, tune: { engine: this.visual.perf.engine, turbo: this.visual.perf.turbo, exhaust: this.visual.perf.exhaust ?? 0, overrun: this.visual.perf.overrun ?? 1 },
      night: GLOBAL_UNIFORMS.uNight.value, room: this.garageAt ? 'garage' : this.indoor?.kind ?? null, inCar: this.started && !this.onFoot && this.chase.mode >= 3,
      clubDist: this.clubDistance(P.x, P.z), scrape: this.onFoot ? 0 : this.car.scrape,
      camDist: this.camera.position.distanceTo(this.visual.root.position),
    });
    this.car.scrape = 0;
    this.footsteps(dt);
    {
      const cp = this.camera.position, fw = this.camera.getWorldDirection(this.tmpDir);
      this.audio.listen(cp.x, cp.y, cp.z, fw.x, fw.y, fw.z);
      this.audio.updateTraffic(this.traffic.cars, cp.x, cp.z, dt);
    }
    perf.mark('audio');
    this.camera.updateMatrixWorld();
    this.smoke.prepare(this.camera, this.env.lightDir, this.env.sun, this.env.hemi, (this.visual as any).tailLight as THREE.PointLight | undefined);
    perf.mark('effects');
    // grass bends away from whoever is walking or driving through it
    const pushP = this.onFoot ? this.foot.visual.root.position : undefined;
    this.world.grass.update(this.env.renderer, this.camera.position, pushP, 0.9, this.visual.root.position, 2.2);
    perf.gpuBegin();
    this.env.render();
    perf.gpuEnd();
    perf.mark('render');
    inp.endFrame();
  }

  private tmpDir = new THREE.Vector3();
  private stepDist = 0;
  private wasAirborne = false;

  /** nearest nightclub, for its music through the walls */
  private clubDistance(x: number, z: number) {
    let best = 1e9;
    for (const v of this.world.venues.list) if (v.kind === 'club' || v.kind === 'stripclub') best = Math.min(best, Math.hypot(v.door.x - x, v.door.z - z));
    return best;
  }

  /** footsteps by surface: one per stride while walking or running, and a landing thump */
  private footsteps(dt: number) {
    const f = this.foot;
    if (!this.onFoot || !this.started) { this.stepDist = 0; this.wasAirborne = false; return; }
    const ground = this.indoor ? this.indoor.kind : f.surf.type;
    if (this.wasAirborne && !f.airborne) this.audio.land(ground, 2 + f.land * 8);
    this.wasAirborne = f.airborne;
    if (f.airborne) return;
    const sp = f.speed;
    if (sp < 0.4) { this.stepDist = Math.min(this.stepDist, 0.3); return; }
    const run = sp > FOOT_CONFIG.walkSpeed * 1.2;
    this.stepDist += sp * dt;
    const stride = run ? AUDIO_CONFIG.strideRun : AUDIO_CONFIG.strideWalk;
    if (this.stepDist >= stride) { this.stepDist -= stride; this.audio.footstep(ground, run, f.crouched); }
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
      if (inp.actHit('unarmed')) W.select(null);
      WEAPON_ORDER.forEach((id, i) => { if (inp.actHit(`weapon${i + 1}`)) W.select(id); });
      if (inp.wheel) W.cycle(inp.wheel > 0 ? 1 : -1);
      if (pad(5)) W.cycle(1);
      if (pad(4)) W.cycle(-1);
    }
    const rt = (gp?.buttons[7]?.value ?? 0) > 0.4, lt = (gp?.buttons[6]?.value ?? 0) > 0.4;
    const rtHit = pad(7);
    W.setMoving(moving);
    W.update(dt, {
      trigger: this.started && (inp.act('shoot') || rt),
      triggerHit: this.started && (inp.actHit('shoot') || rtHit),
      aim: this.started && (inp.act('aim') || lt),
    }, this.camera, this.foot, this.foot.visual, obstacles);
    if (W.kick || W.shake) { this.chase.recoil(W.kick, W.shake); inp.rumble(W.shake * 0.6, W.shake, 70); }
    // fists and feet when unarmed
    const M = this.melee;
    if (!W.current && this.started) {
      // right mouse / LT locks on to a person (and zooms a little); the fists go up on their own key
      const lock = inp.act('aim') || lt;
      const guard = inp.act('guard') || !!gp?.buttons[11]?.pressed;
      const lunge = M.update(dt, { punch: inp.actHit('shoot') || rtHit, kick: inp.actHit('kick') || pad(1), guard, lock }, this.foot, guard || lock ? this.chase.footYaw : this.foot.heading, obstacles);
      if (M.lockYaw !== null) {
        // swing the camera round behind the shoulder onto the locked person
        let d = M.lockYaw - this.chase.footYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.chase.footYaw += d * Math.min(1, dt * 7);
      }
      if (lunge && M.face !== null) this.foot.nudge(Math.sin(M.face) * lunge, Math.cos(M.face) * lunge);
      if (M.kick || M.shake) { this.chase.recoil(M.kick, M.shake); inp.rumble(M.shake * 0.8, M.shake, 90); }
    } else if (M.guard > 0 || M.move) M.reset();
    const v = this.foot.visual;
    v.setWeapon(W.current);
    v.aim = W.aim;
    v.fight = M.move; v.fightP = M.progress; v.guard = M.guard;
    v.reload = W.current && W.reloading > 0 ? 1 - W.reloading / WEAPON_CONFIG[W.current].reload : -1;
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
    const all: { x: number; y: number; z: number; rocket?: boolean }[] = [...this.traffic.explosions, ...this.booms, ...this.weapons.blasts.map((b) => ({ ...b, rocket: true }))];
    this.traffic.explosions.length = 0;
    this.booms.length = 0;
    this.weapons.blasts.length = 0;
    for (const e of all) {
      const R = e.rocket ? ROCKET_CONFIG.radius : COMBAT_CONFIG.explosionRadius;
      // a car's own explosion skips the car itself; a rocket hurts whatever it lands on
      const self = e.rocket ? -1 : 0.5;
      this.fx.explosion(new THREE.Vector3(e.x, e.y, e.z));
      const d = Math.hypot(e.x - P.x, e.z - P.z);
      this.audio.explosion(d, e.x, e.y, e.z);
      this.world.life.blast(e.x, e.z, R);
      // close to the blast on foot: thrown off the feet, away from it
      const df = Math.hypot(this.foot.x - e.x, this.foot.z - e.z);
      if (this.onFoot && df < R * FOOT_CONFIG.blastDown) {
        const f = 3 + 7 * (1 - df / (R * FOOT_CONFIG.blastDown)), ux = (this.foot.x - e.x) / (df || 1), uz = (this.foot.z - e.z) / (df || 1);
        this.foot.knockDown(ux * f, f * 0.45, uz * f, -1);
      }
      this.world.props.breakables.blast(e.x, e.y, e.z, R);
      this.traffic.blast(e.x, e.z, R);
      this.chase.trauma = Math.min(1, this.chase.trauma + Math.max(0, 1 - d / 60) * 0.9);
      const hurt = (st: CarState, x: number, z: number) => {
        const dd = Math.hypot(x - e.x, z - e.z);
        if (dd < self || dd > R) return;
        damageCar(st, COMBAT_CONFIG.explosionDamage * (1 - dd / R));
        hurryFuse(st);
      };
      // the player's car: damage, and a shove while driving
      if (settings.bool('gp.damage')) hurt(this.ownSt, this.car.x, this.car.z);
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
      // a rocket's shockwave shoves the cars around it (traffic is thrown by Traffic.blast)
      if (e.rocket) for (const a of this.abandoned) {
        const dx = a.x - e.x, dz = a.z - e.z, dd = Math.hypot(dx, dz);
        if (dd > R) continue;
        const S = a.visual.shape, m = vehicle(a.visual.shapeName).spec.mass;
        let b = this.crashes.find(a);
        if (!b) {
          const w = this.wakeCar({ kind: 'loose', ref: a, x: a.x, y: a.h, z: a.z, h: a.ang, vx: 0, vz: 0, m, hx: S.width / 2, hz: S.length / 2 });
          if (!w) continue;
          this.crashes.bodies.push(w);
          b = w;
        }
        const f = ROCKET_CONFIG.carPush * (1 - dd / R) * Math.min(1.6, 1400 / m), n = dd || 1;
        this.crashes.push(b, (dx / n) * f, (dz / n) * f, (Math.random() - 0.5) * f * 0.25);
      }
    }
  }

  private setHint(foot: boolean) {
    $('hud').classList.toggle('foot', foot);
    const k = (...ids: string[]) => ids.map((id) => keyLabel(keysOf(id).find(Boolean) ?? '').toUpperCase()).join('/');
    const h = (keys: string, what: string) => `<b>${keys}</b> ${what}`;
    $('hint').innerHTML = (foot
      ? [h(k('forward', 'left', 'back', 'right'), 'move'), h(k('sprint'), 'sprint'), h(k('jump'), 'jump/climb'), h(k('crouch'), 'crouch'), h(`${k('unarmed')}–${k('weapon4')}</b> / <b>WHEEL`, 'weapons'), h(k('aim'), 'aim/lock on'), h(k('guard'), 'guard'), h(k('shoot'), 'shoot/punch'), h(k('kick'), 'kick'), h(k('reload'), 'reload'), h(k('enterExit'), 'enter car'), h('ESC', 'menu')]
      : [h(k('accelerate', 'brake'), 'drive'), h(k('steerLeft', 'steerRight'), 'steer'), h(k('handbrake'), 'handbrake'), h(k('camera'), 'camera'), h(k('carMenu'), 'car menu'), h(k('lookBack'), 'look back'), h(k('enterExit'), 'exit car'), h(k('map'), 'map'), h(k('horn'), 'horn'), h(k('lights'), 'lights'), h(k('timeOfDay'), 'time of day'), h(k('reset'), 'reset'), h('ESC', 'menu')]
    ).join(' &nbsp; ');
    $('hint').classList.remove('gone');
    this.hintTimer = 0;
  }

  private weaponHud() {
    const W = this.weapons;
    const id = W.current;
    const key = `${id}|${id ? W.ammo[id] : 0}|${W.reloading > 0}`;
    if (key !== this.hudWeapon) {
      const slot: WeaponSlot = id ?? 'fists';
      if (!this.hudWeapon) {
        // build the slot row once, from the weapon order and the current key bindings
        const slots: WeaponSlot[] = ['fists', ...WEAPON_ORDER];
        $('weapon-slots').innerHTML = slots.map((w, i) => {
          const key = keyLabel(keysOf(i === 0 ? 'unarmed' : `weapon${i}`).find(Boolean) ?? '').toUpperCase();
          return `<div class="slot" data-w="${w}"><kbd>${key}</kbd>${weaponIcon(w)}<small>${SLOT_LABEL[w]}</small></div>`;
        }).join('');
      }
      const icon = $('weapon-icon');
      if (icon.dataset.w !== slot) { icon.dataset.w = slot; icon.innerHTML = weaponIcon(slot); }
      this.hudWeapon = key;
      document.querySelectorAll('#weapon-slots .slot').forEach((s) => s.classList.toggle('on', (s as HTMLElement).dataset.w === slot));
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
    // unarmed lock-on marker over the locked person's head
    const lm = $('lockmark'), L = this.melee.locked;
    let shown = false;
    if (L && !id && this.onFoot) {
      const v = this._lockV.set(L.x, this.foot.y + 2.05, L.z).project(this.camera);
      if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) {
        shown = true;
        lm.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
        lm.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
      }
    }
    lm.classList.toggle('hidden', !shown);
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

  private _lockV = new THREE.Vector3();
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
    // doors, bonnet and boot swing shut once the car is properly under way (not in the garage, which poses them)
    if (!this.garageAt && c.speed > INDICATOR_CONFIG.panelShutSpeed && v.panels.some((p) => p.target > 0)) {
      for (const p of v.panels) p.target = 0;
    }
    v.animatePanels(dt);
    v.root.position.set(c.ix, c.iy, c.iz);
    v.root.rotation.set(0, c.ih, 0);
    // the body rides on its springs (pitch nose-down, roll left-down); the wheels follow the ground under each corner
    v.body.rotation.set(c.pitch, 0, -c.roll, 'YXZ');
    v.body.position.y = -v.mods.drop;
    c.landed = Math.max(0, c.landed - dt * 3);
    if (v.steeringWheel) v.steeringWheel.rotation.z = -c.steerVisual * 7;
    v.wheels.forEach((w, i) => {
      w.pivot.rotation.y = w.front ? c.steerVisual : 0;
      const idx = w.front ? (w.side < 0 ? 0 : 1) : (w.side < 0 ? 2 : 3);
      w.spin.rotation.x = c.wheelRot[idx];
      w.pivot.position.y = c.C.wheelRadius + c.wheelY[idx] - c.y;
      void i;
    });
    if (this.ownSt.burnt) {
      poseWreck(v, this.ownSt, c.ix, c.iy, c.iz, c.ih);
      return;
    }
    const night = GLOBAL_UNIFORMS.uNight.value;
    v.glowLevel(night);
    // the exhaust: its hardware follows the garage setting; flames are built once they are wanted
    {
      const elec = !!vehicle(v.shapeName).audio.electric;
      const lvl = elec ? 0 : v.perf.exhaust ?? 0;
      if (v.exhaustLevel !== lvl) v.setExhaustSystem(lvl);
      if (!elec && (v.perf.flames ?? 0) > 0 && this.flameDetail > 0) v.ensureFlames(this.flameDetail >= 2).amount = 1;
      v.flames?.update(dt, night);
    }
    const lightsOn = this.headlights || night > 0.5;
    v.lightMat.uniforms.uHead.value = lightsOn ? 1 : 0;
    v.lightMat.uniforms.uBrake.value = c.braking || (c.gear === 0 && c.brake > 0) ? 1 : 0;
    v.lightMat.uniforms.uRev.value = c.reversing ? 1 : 0;
    {
      // turn signals: a held turn at low speed latches one side; it cancels once the wheel is straight again
      const I = INDICATOR_CONFIG, side = Math.abs(c.steer) > I.steer && c.speed < I.maxSpeed ? Math.sign(c.steer) : 0;
      this.indHold = side !== 0 && side === this.indWant ? this.indHold + dt : 0;
      this.indWant = side;
      if (this.indHold > I.hold) this.indSide = side;
      this.indRelease = Math.abs(c.steer) < I.release ? this.indRelease + dt : 0;
      if (this.indRelease > I.releaseTime || this.onFoot) this.indSide = 0;
      this.indClock = this.indSide ? this.indClock + dt : 0;
      const on = this.indSide && (this.indClock * I.rate) % 1 < 0.5 ? 1 : 0;
      (v.lightMat.uniforms.uInd.value as THREE.Vector2).set(this.indSide > 0 ? on : 0, this.indSide < 0 ? on : 0);
    }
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
    this.pressTracks(dt);
    this.knockedProps(dt);
  }

  /** knocked-down street furniture: tumble it, and make each hit heard and seen */
  private knockedProps(dt: number) {
    const br = this.world.props.breakables, net = this.world.net;
    br.update(dt, (x, z) => net.surfaceAt(x, z, 50, this.trackSurf).h, this.camera.position);
    for (const e of br.events) {
      const metal = e.kind !== 'bench';
      this.audio.impact(Math.min(8, e.speed * 0.45), metal ? 'pole' : 'tree', e.x, e.y, e.z);
      this.fx.impact(new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(0, 1, 0), metal ? 'metal' : 'wall');
      if (e.kind === 'lamp') this.chase.trauma = Math.min(1, this.chase.trauma + 0.25);
    }
    // water shares the effects' particles with smoke and fire: only the nearest few hydrants spray
    const cam = this.camera.position;
    const near = br.sprays.map((s) => ({ s, d: Math.hypot(s.x - cam.x, s.z - cam.z) })).filter((o) => o.d < 150).sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(3, near.length); i++) this.fx.spray(near[i].s.x, near[i].s.y, near[i].s.z, dt);
  }

  /** each wheel rolling over sand or grass presses a print into it (TyreTracks) */
  private pressTracks(dt: number) {
    const c = this.car, tr = this.tracks;
    tr.update(dt, this.env.lightDir);
    const live = !this.onFoot && !c.airborne && c.speed > 0.4 && !this.ownSt.burnt;
    const sh = Math.sin(c.heading), ch = Math.cos(c.heading), t = c.C.track / 2;
    // sliding sideways smears a wider print; spinning or locked wheels dig in
    const slide = Math.min(1, Math.abs(c.rearSlip) * 1.5);
    for (let i = 0; i < 4; i++) {
      if (!live) { tr.lift(i); continue; }
      const az = i < 2 ? c.C.axleF : c.C.axleR, sx = i & 1 ? 1 : -1;
      const x = c.x + sh * az + ch * sx * t, z = c.z + ch * az - sh * sx * t;
      const s = this.world.net.surfaceAt(x, z, c.y + 0.3, this.trackSurf);
      const k = TRACKS_CONFIG.depth[s.type];
      if (!k) { tr.lift(i); continue; }
      const rear = i >= 2;
      const dig = 0.45 + Math.min(0.25, c.speed * 0.012) + (rear ? c.wheelspinAmt * 0.5 + slide * 0.2 : 0) + (c.brake > 0.5 ? 0.15 : 0);
      tr.add(i, x, s.h, z, c.speed, Math.min(1, dig * k), s.type === 'sand' ? 0 : 1, 1 + (rear ? slide * 0.6 : 0));
    }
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
