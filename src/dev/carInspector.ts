import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarVisual, buildCarGeometry, placedWheel, trackAt } from '../vehicles/CarModel';
import { VEHICLES, vehicle, baseConfig } from '../vehicles/Vehicles';
import { loadBakedCars, bakedOf } from '../vehicles/baked';
import { FINISHES, PAINTS } from '../vehicles/CarMods';
import { mergeGeos } from '../utils/mergeGeos';

/**
 * Vehicle inspector (dev only: http://localhost:5173/cars.html; not part of the production build).
 * Loads the cars without the world, so one can be looked at from any side and under any light:
 * paint, lights, steering, suspension, the levels of detail traffic uses, the collision box and
 * wheel contacts, the driver's seat and eye, and what each layer costs.
 *
 * `window.cars` exposes the state for scripted checks: cars.set({...}), cars.shot(), cars.stats().
 */

const S = {
  id: 'r1m', color: 0, finish: 0, light: 'sunset', view: 'player' as 'player' | 'near' | 'far',
  steer: 0, drop: 0, pitch: 0, roll: 0, spin: false, head: false, brake: false, reverse: false,
  seeThrough: true, collision: false, driver: false, wire: false, doors: false, hood: false, trunk: false,
  hide: {} as Record<string, boolean>, turntable: false, mods: {} as Record<string, number>,
};
const LAYER_NAMES = ['paint', 'glass', 'trim', 'chrome', 'lights'];

const canvas = document.createElement('canvas');
document.body.appendChild(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 300);
camera.position.set(4.6, 1.7, 5.6);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.6, 0);
controls.enableDamping = true;
const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.85 }));
ground.receiveShadow = true;
scene.add(ground);

const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 40 });
sun.shadow.bias = -0.0004;
const hemi = new THREE.HemisphereLight(0xbfd6ff, 0x4a4338, 0.6);
scene.add(sun, hemi);
const LIGHTS: Record<string, { sun: number; col: number; pos: number[]; hemi: number; sky: number; env: number; exp: number }> = {
  noon: { sun: 3.4, col: 0xfff4e0, pos: [3, 10, 4], hemi: 0.8, sky: 0x8fb8e8, env: 1, exp: 1 },
  sunset: { sun: 2.6, col: 0xffa25a, pos: [8, 2.6, -3], hemi: 0.45, sky: 0xd98a6a, env: 0.8, exp: 1 },
  overcast: { sun: 0.5, col: 0xffffff, pos: [2, 10, 2], hemi: 1.3, sky: 0xa9b0b8, env: 1.2, exp: 1 },
  night: { sun: 0.12, col: 0x8fa8ff, pos: [-4, 8, 3], hemi: 0.08, sky: 0x05060c, env: 0.12, exp: 1.1 },
  studio: { sun: 1.4, col: 0xffffff, pos: [4, 8, 6], hemi: 0.5, sky: 0x1a1b1f, env: 1.5, exp: 1 },
};

let car: CarVisual | null = null;
let lodGroup: THREE.Group | null = null;
const overlay = new THREE.Group();
scene.add(overlay);

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose();
  });
}

/** the car the way traffic and parked cars draw it: merged layers, plain materials, static wheels */
function buildLodView(id: string, far: boolean) {
  const d = vehicle(id), Sh = d.shape;
  const g = buildCarGeometry(Sh, far ? 0.55 : 0.85, { lod: far ? 1 : 0 });
  const grp = new THREE.Group();
  const paint = new THREE.Mesh(g.body, new THREE.MeshStandardMaterial({ color: PAINTS[S.color]?.c ?? d.traffic.paints[0], roughness: 0.32, metalness: 0.5 }));
  const glass = new THREE.Mesh(g.glass, new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.05, metalness: 0.2 }));
  const detail = new THREE.Mesh(mergeGeos([g.trim, g.chrome, g.lights]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.3 }));
  const wheels = new THREE.Mesh(mergeGeos([1, -1].flatMap((sx) => [Sh.frontAxle, Sh.rearAxle].map((z) => placedWheel(g.wheel, Sh, sx, z)))), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide }));
  for (const m of [paint, glass, detail, wheels]) { m.castShadow = true; m.receiveShadow = true; grp.add(m); }
  for (const k of ['trim', 'chrome', 'lights', 'wheel'] as const) g[k].dispose();
  return grp;
}

function rebuild() {
  if (car) { scene.remove(car.root); disposeTree(car.root); car = null; }
  if (lodGroup) { scene.remove(lodGroup); disposeTree(lodGroup); lodGroup = null; }
  const d = vehicle(S.id);
  const color = PAINTS[S.color]?.c ?? d.traffic.paints[0];
  if (S.view === 'player') {
    CarVisual.seeThrough = S.seeThrough;
    car = new CarVisual(d.id, color, 1.4, { finish: S.finish, ...S.mods });
    scene.add(car.root);
  } else {
    lodGroup = buildLodView(d.id, S.view === 'far');
    scene.add(lodGroup);
  }
  apply();
  buildOverlay();
  panel();
}

function apply() {
  const L = LIGHTS[S.light];
  sun.intensity = L.sun; sun.color.setHex(L.col); sun.position.fromArray(L.pos); hemi.intensity = L.hemi;
  scene.background = new THREE.Color(L.sky);
  scene.environmentIntensity = L.env;
  renderer.toneMappingExposure = L.exp;
  overlay.visible = S.collision || S.driver;
  if (!car) {
    lodGroup?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.MeshStandardMaterial).wireframe = S.wire; });
    return;
  }
  const u = car.lightMat.uniforms;
  u.uHead.value = S.head ? 1 : 0; u.uBrake.value = S.brake ? 1 : 0; u.uRev.value = S.reverse ? 1 : 0;
  car.body.rotation.set(S.pitch, 0, -S.roll);
  car.body.position.y = -S.drop;
  if (car.steeringWheel) car.steeringWheel.rotation.z = -S.steer * 7;
  const R = car.shape.wheelR;
  for (const w of car.wheels) { w.pivot.rotation.y = w.front ? S.steer : 0; w.pivot.position.y = R; }
  car.body.children.forEach((c, i) => { if (i < 5) c.visible = !S.hide[LAYER_NAMES[i]]; });
  car.setSeeThrough(S.seeThrough);
  car.setPanel('doors', S.doors); car.setPanel('hood', S.hood); car.setPanel('trunk', S.trunk);
  car.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && 'wireframe' in (m.material as THREE.Material)) (m.material as THREE.MeshStandardMaterial).wireframe = S.wire;
  });
}

/** collision box, wheel contact patches and axles, the driver's seat and eye */
function buildOverlay() {
  disposeTree(overlay);
  overlay.clear();
  const Sh = vehicle(S.id).shape, C = baseConfig(S.id);
  const line = (col: number) => new THREE.LineBasicMaterial({ color: col, depthTest: false });
  if (S.collision) {
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(C.halfWidth * 2, 1.1, C.halfLength * 2)), line(0x35ff9a));
    box.position.y = 0.75;
    const obb = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(Sh.width, Sh.roof, Sh.length)), line(0xffc23a));
    obb.position.y = Sh.roof / 2;
    overlay.add(box, obb);
    for (const front of [true, false]) for (const sx of [1, -1]) {
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 40 }, (_, i) => new THREE.Vector3(0, Math.sin(i / 40 * 6.2832) * Sh.wheelR, Math.cos(i / 40 * 6.2832) * Sh.wheelR))), line(0x4fb8ff));
      ring.position.set(sx * trackAt(Sh, front) / 2, Sh.wheelR, front ? Sh.frontAxle : Sh.rearAxle);
      overlay.add(ring);
    }
  }
  if (S.driver && car) {
    const dot = (p: THREE.Vector3, col: number) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.035), new THREE.MeshBasicMaterial({ color: col, depthTest: false })); m.position.copy(p); overlay.add(m); };
    dot(car.seat, 0xff4fa8); dot(car.eye, 0x4fffe0);
    if (car.steeringWheel) dot(car.steeringWheel.position, 0xffe04f);
  }
}

function stats() {
  const d = vehicle(S.id), Sh = d.shape, B = bakedOf(Sh);
  const root = car?.root ?? lodGroup!;
  let tris = 0, verts = 0, meshes = 0;
  const per: Record<string, number> = {};
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const g = m.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += n; verts += g.attributes.position.count; meshes++;
  });
  if (car) car.body.children.forEach((c, i) => { const g = (c as THREE.Mesh).geometry; if (i < 5 && g) per[LAYER_NAMES[i]] = (g.index ? g.index.count : g.attributes.position.count) / 3; });
  return {
    id: d.id, name: `${d.make} ${d.model}`, source: B ? 'baked' : Sh.baked ? 'procedural (baked files missing)' : 'procedural',
    tris: Math.round(tris), verts, meshes, layers: per, calls: renderer.info.render.calls, frameTris: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries, bakedBytes: B?.stats.bytes ?? 0, bakedLoadMs: B ? +B.stats.ms.toFixed(1) : 0, bakedTris: B?.manifest.trisTotal,
    dims: { length: Sh.length, width: Sh.width, roof: Sh.roof, wheelbase: +(Sh.frontAxle - Sh.rearAxle).toFixed(3), track: Sh.track, wheelR: Sh.wheelR },
    credit: B?.manifest.credit,
  };
}

// ---- panel
const el = document.getElementById('panel')!, statsEl = document.getElementById('stats')!;
function panel() {
  el.innerHTML = '';
  const h = (t: string) => { const e = document.createElement('h3'); e.textContent = t; el.appendChild(e); };
  const row = (name: string, input: HTMLElement) => { const l = document.createElement('label'); const s = document.createElement('span'); s.textContent = name; l.append(s, input); el.appendChild(l); };
  const select = (name: string, opts: [string, string][], val: string, on: (v: string) => void) => {
    const s = document.createElement('select');
    for (const [v, t] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = t; s.appendChild(o); }
    s.value = val; s.onchange = () => on(s.value); row(name, s);
  };
  const range = (name: string, min: number, max: number, val: number, on: (v: number) => void) => {
    const r = document.createElement('input'); r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String((max - min) / 200); r.value = String(val);
    r.oninput = () => { on(+r.value); apply(); }; row(name, r);
  };
  const toggles = (items: [string, () => boolean, (v: boolean) => void, boolean?][]) => {
    const d = document.createElement('div');
    for (const [t, get, set, re] of items) {
      const b = document.createElement('button'); b.textContent = t; b.className = get() ? 'on' : '';
      b.onclick = () => { set(!get()); if (re) rebuild(); else { apply(); buildOverlay(); panel(); } };
      d.appendChild(b);
    }
    el.appendChild(d);
  };
  h('Car');
  select('model', VEHICLES.map((d) => [d.id, `${bakedOf(d.shape) ? '● ' : ''}${d.make} ${d.model}`]), S.id, (v) => { S.id = v; rebuild(); });
  select('view', [['player', "player's car (lod 0)"], ['near', 'traffic near'], ['far', 'traffic far']], S.view, (v) => { S.view = v as typeof S.view; rebuild(); });
  select('paint', PAINTS.map((p, i) => [String(i), p.name]), String(S.color), (v) => { S.color = +v; rebuild(); });
  select('finish', FINISHES.map((p, i) => [String(i), p.name]), String(S.finish), (v) => { S.finish = +v; rebuild(); });
  select('light', Object.keys(LIGHTS).map((k) => [k, k]), S.light, (v) => { S.light = v; apply(); });
  h('Pose');
  range('steer', -0.6, 0.6, S.steer, (v) => (S.steer = v));
  range('drop', -0.05, 0.12, S.drop, (v) => (S.drop = v));
  range('pitch', -0.08, 0.08, S.pitch, (v) => (S.pitch = v));
  range('roll', -0.1, 0.1, S.roll, (v) => (S.roll = v));
  toggles([['spin wheels', () => S.spin, (v) => (S.spin = v)], ['turntable', () => S.turntable, (v) => (S.turntable = v)]]);
  h('Lights');
  toggles([['head', () => S.head, (v) => (S.head = v)], ['brake', () => S.brake, (v) => (S.brake = v)], ['reverse', () => S.reverse, (v) => (S.reverse = v)]]);
  h('Body');
  toggles([['see-through', () => S.seeThrough, (v) => (S.seeThrough = v)], ['doors', () => S.doors, (v) => (S.doors = v)], ['hood', () => S.hood, (v) => (S.hood = v)], ['trunk', () => S.trunk, (v) => (S.trunk = v)], ['wireframe', () => S.wire, (v) => (S.wire = v)]]);
  toggles(LAYER_NAMES.map((n) => [`hide ${n}`, () => !!S.hide[n], (v: boolean) => (S.hide[n] = v)] as [string, () => boolean, (v: boolean) => void]));
  h('Overlays');
  toggles([['collision + wheels', () => S.collision, (v) => (S.collision = v)], ['seat / eye / wheel', () => S.driver, (v) => (S.driver = v)]]);
}

let last = performance.now(), acc = 0, frames = 0, fps = 0;
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (car) {
    if (S.spin) for (const w of car.wheels) w.spin.rotation.x += dt * 6;
    car.animatePanels(dt);
    if (S.turntable) car.root.rotation.y += dt * 0.4;
  } else if (lodGroup && S.turntable) lodGroup.rotation.y += dt * 0.4;
  controls.update();
  renderer.render(scene, camera);
  acc += dt; frames++;
  if (acc > 0.5) {
    fps = frames / acc; acc = 0; frames = 0;
    const s = stats();
    statsEl.textContent = `${s.name}  [${s.source}]\n${s.tris.toLocaleString()} tris · ${s.verts.toLocaleString()} verts · ${s.meshes} meshes\ndraw calls ${s.calls} · frame tris ${s.frameTris.toLocaleString()} · ${fps.toFixed(0)} fps\n` +
      Object.entries(s.layers).map(([k, v]) => `${k} ${v.toLocaleString()}`).join(' · ') +
      `\n${s.dims.length} x ${s.dims.width} x ${s.dims.roof} m · wb ${s.dims.wheelbase} · track ${s.dims.track} · wheel r ${s.dims.wheelR}` +
      (s.bakedBytes ? `\nfile ${(s.bakedBytes / 1e6).toFixed(2)} MB · loaded in ${s.bakedLoadMs} ms · lods ${s.bakedTris?.join(' / ')}\n${s.credit?.name ?? ''} · ${s.credit?.licence ?? ''}` : '');
  }
  requestAnimationFrame(frame);
}

(async () => {
  await loadBakedCars(VEHICLES.map((d) => d.shape));
  const q = new URLSearchParams(location.search).get('car');
  if (q) S.id = vehicle(q).id;
  rebuild();
  frame();
  (window as unknown as { cars: unknown }).cars = {
    S, scene, camera, controls, renderer,
    get car() { return car; },
    set(o: Partial<typeof S>) { const re = 'id' in o || 'view' in o || 'color' in o || 'finish' in o || 'mods' in o; Object.assign(S, o); if (re) rebuild(); else { apply(); buildOverlay(); panel(); } },
    view(yaw: number, dist = 7.2, height = 1.5, ty = 0.6) { camera.position.set(Math.sin(yaw) * dist, height, Math.cos(yaw) * dist); controls.target.set(0, ty, 0); controls.update(); },
    shot() { controls.update(); car?.animatePanels(1); renderer.render(scene, camera); return canvas.toDataURL('image/jpeg', 0.9); },
    stats,
    baked: () => VEHICLES.filter((d) => bakedOf(d.shape)).map((d) => d.id),
  };
})();
