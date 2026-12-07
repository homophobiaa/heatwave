import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { People } from '../characters/people';
import { CharacterVisual } from '../characters/CharacterRig';
import { Human, type Mood } from '../characters/Human';
import type { WeaponId } from '../config';
import { installAnimImport } from './animImport';
import { Fall } from '../characters/Ragdoll';

/**
 * Character inspector (dev only: http://localhost:5173/inspect.html; not part of the production
 * build). Loads the people and the animation library without the world, so one body can be looked
 * at from any side, under any light, in any clip or movement, with the debug overlays the
 * character work needs: skeleton, collision radius, foot contacts and how far a planted foot slides.
 *
 * `window.insp` exposes the state for scripted checks (insp.set({...}), insp.step(n), insp.slide()).
 */

type Mode = 'loco' | 'clip' | 'fall';
const S = {
  kind: 'player', mode: 'loco' as Mode, clip: 'Idle_Loop', loop: true, rate: 1, timeScale: 1, paused: false,
  speed: 0, dir: 0, turn: 0, weapon: 'none' as WeaponId | 'none', aim: 0, pitch: 0, crouch: 0,
  ground: 'flat' as 'flat' | 'slope' | 'kerb', light: 'noon', skeleton: false, collision: false, feet: true,
  faceOn: false, face: {} as Record<string, number>, lod: -1,
  mood: { anger: 0, fear: 0, surprise: 0 } as Record<Mood, number>, gazeCam: false,
  /** scripted movement profile: speed over time (s, m/s) pairs; empty = sliders */
  profile: [] as [number, number][], profileT: 0,
};

const canvas = document.createElement('canvas');
document.body.appendChild(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
camera.position.set(2.2, 1.6, 3.4);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1, 0);
controls.enableDamping = true;
const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

// ---- ground: flat, a 10 degree slope, or a 15 cm kerb
const groundH = (x: number, z: number) => {
  void x;
  if (S.ground === 'slope') return Math.max(0, z) * Math.tan(10 * Math.PI / 180);
  if (S.ground === 'kerb') return z > 1 ? 0.15 : 0;
  return 0;
};
const groundTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8a8378'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#6d675e'; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(20, 20); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
})();
const groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.9 });
let groundMesh: THREE.Mesh | null = null;
function buildGround() {
  if (groundMesh) { scene.remove(groundMesh); groundMesh.geometry.dispose(); }
  const g = new THREE.PlaneGeometry(40, 40, 160, 160);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundH(p.getX(i), p.getZ(i)));
  // (the floor is moved under the character in steps; slope and kerb only show near the origin)
  g.computeVertexNormals();
  groundMesh = new THREE.Mesh(g, groundMat);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);
}
buildGround();
CharacterVisual.ground = (x, z) => groundH(x, z);

// ---- lights
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x8a7a66, 1);
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 30 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
const pA = new THREE.PointLight(0xff3cac, 0, 12, 1.6), pB = new THREE.PointLight(0x3cd0ff, 0, 12, 1.6);
scene.add(hemi, sun, sun.target, pA, pB);
const LIGHTS: Record<string, () => void> = {
  noon: () => { scene.background = new THREE.Color(0x9cc8ef); hemi.color.set(0xbfd8ff); hemi.groundColor.set(0x9a8a70); hemi.intensity = 1.1; sun.color.set(0xfff6e8); sun.intensity = 3.2; sun.position.set(3, 9, 4); pA.intensity = pB.intensity = 0; renderer.toneMappingExposure = 1; },
  golden: () => { scene.background = new THREE.Color(0xf0a878); hemi.color.set(0xffc9a0); hemi.groundColor.set(0x6a4a3a); hemi.intensity = 0.8; sun.color.set(0xffa860); sun.intensity = 3; sun.position.set(-8, 2.2, 3); pA.intensity = pB.intensity = 0; renderer.toneMappingExposure = 1.05; },
  night: () => { scene.background = new THREE.Color(0x070a18); hemi.color.set(0x2a3a70); hemi.groundColor.set(0x0a0a10); hemi.intensity = 0.25; sun.color.set(0xffc27a); sun.intensity = 1.4; sun.position.set(1.5, 4.5, 1.5); pA.intensity = pB.intensity = 0; renderer.toneMappingExposure = 1.2; },
  club: () => { scene.background = new THREE.Color(0x0b0410); hemi.color.set(0x402050); hemi.groundColor.set(0x100818); hemi.intensity = 0.3; sun.intensity = 0.15; pA.intensity = 9; pB.intensity = 9; pA.position.set(1.6, 2.4, 1.2); pB.position.set(-1.6, 2.2, -0.8); renderer.toneMappingExposure = 1.2; },
  indoor: () => { scene.background = new THREE.Color(0x2a2622); hemi.color.set(0xfff0dc); hemi.groundColor.set(0x40362c); hemi.intensity = 0.7; sun.color.set(0xfff0dc); sun.intensity = 1.2; sun.position.set(0.3, 3, 0.6); pA.intensity = pB.intensity = 0; renderer.toneMappingExposure = 1; },
};

// ---- overlays
const capsule = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.8, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x00ffaa, wireframe: true, transparent: true, opacity: 0.35 }));
const camRing = new THREE.Mesh(new THREE.RingGeometry(0.41, 0.42, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffff00 }));
const footDots = [0, 1].map(() => new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3030, depthTest: false })));
footDots.forEach((d) => { d.renderOrder = 9; scene.add(d); });
scene.add(capsule, camRing);
let skel: THREE.SkeletonHelper | null = null;
const trail = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 0.03, vertexColors: true, depthTest: false }));
trail.renderOrder = 8;
scene.add(trail);
const TRAIL = 600, trailPos = new Float32Array(TRAIL * 3), trailCol = new Float32Array(TRAIL * 3);
trail.geometry.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
trail.geometry.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
let trailN = 0;

// ---- the character
let people: People | null = null;
let vis: CharacterVisual | null = null;
let human: Human | null = null;
const root = new THREE.Group();
scene.add(root);
let heading = 0, clipT = 0, reloadT = -1;
let fall: Fall | null = null, lyingT = 0;
/** start a fall: a push of `speed` m/s from direction `from` (deg, 0 = from in front), at height `at` (m, -1 whole body) */
function knock(from: number, speed: number, at: number, up = 0) {
  if (!vis || !human) return;
  if (!fall) fall = new Fall(human, (x, z) => groundH(x, z), vis.root);
  const a = heading + (from * Math.PI) / 180 + Math.PI; // pushed away from where the blow comes from
  const travel = heading + (S.dir * Math.PI) / 180;
  fall.knock(Math.sin(a) * speed, up, Math.cos(a) * speed, at, Math.sin(travel) * S.speed, Math.cos(travel) * S.speed);
  S.speed = 0; S.profile = [];
  lyingT = 0;
}
const pos = new THREE.Vector3();

function spawn() {
  if (vis) { root.remove(vis.root); }
  vis = new CharacterVisual(undefined, S.kind);
  human = vis.human;
  root.add(vis.root);
  pos.set(0, 0, 0); heading = 0; fall = null;
  vis.setWeapon(S.weapon === 'none' ? null : S.weapon);
  if (skel) { scene.remove(skel); skel = null; }
  if (S.skeleton && human) { skel = new THREE.SkeletonHelper(human.inst.root); scene.add(skel); }
  footHist.length = 0; trailN = 0;
  buildPanel();
}

// ---- foot sliding: a planted foot's horizontal speed (ftest's method: the ball of the foot within
// 2.5 cm of its lowest point over the window; mean speed while it stays down)
const footHist: { x: number[]; y: number[]; z: number[]; dt: number }[] = [];
const WINDOW = 120;
const _v = new THREE.Vector3();
function recordFeet(dt: number) {
  if (!human || dt <= 0) return;
  const e = { x: [0, 0], y: [0, 0], z: [0, 0], dt };
  ['ball_l', 'ball_r'].forEach((n, i) => {
    const b = human!.bone(n) ?? human!.bone(n.replace('ball', 'foot'));
    b.getWorldPosition(_v);
    e.x[i] = _v.x; e.y[i] = _v.y - groundH(_v.x, _v.z); e.z[i] = _v.z;
  });
  footHist.push(e);
  if (footHist.length > WINDOW) footHist.shift();
}
function slide() {
  const out: (number | null)[] = [];
  for (let i = 0; i < 2; i++) {
    let minY = Infinity;
    for (const e of footHist) minY = Math.min(minY, e.y[i]);
    let s = 0, c = 0;
    for (let k = 1; k < footHist.length; k++) {
      const a = footHist[k - 1], b = footHist[k];
      if (a.y[i] < minY + 0.025 && b.y[i] < minY + 0.025) { s += Math.hypot(b.x[i] - a.x[i], b.z[i] - a.z[i]) / b.dt; c++; }
    }
    out.push(c ? +(s / c).toFixed(3) : null);
  }
  return out;
}

/** what the camera follows: the pelvis (it leaves the root behind in falls and root-motion clips) */
const _f = new THREE.Vector3();
function focus() {
  if (!human) return _f.set(0, 0.9, 0);
  human.bone('pelvis').getWorldPosition(_f);
  return _f;
}

// ---- stepping
function step(dt: number) {
  if (!vis || !human) return;
  if (S.profile.length) {
    S.profileT += dt;
    const P = S.profile;
    let v = P[P.length - 1][1];
    for (let i = 1; i < P.length; i++) if (S.profileT <= P[i][0]) { const a = P[i - 1], b = P[i]; v = a[1] + (b[1] - a[1]) * ((S.profileT - a[0]) / Math.max(1e-6, b[0] - a[0])); break; }
    S.speed = v;
  }
  if (fall?.active) {
    const ph = fall.update(dt, lyingT > 1.2);
    if (ph === 'lying') lyingT += dt;
    if (!fall.active) { pos.copy(vis.root.position); heading = vis.root.rotation.y; }
  } else if (S.mode === 'loco' || S.mode === 'fall') {
    heading += S.turn * dt;
    const travel = heading + (S.dir * Math.PI) / 180;
    pos.x += Math.sin(travel) * S.speed * dt; pos.z += Math.cos(travel) * S.speed * dt;
    // wrap around the floor
    if (Math.abs(pos.x) > 400 || Math.abs(pos.z) > 400) { pos.set(0, 0, 0); human.resetFeet(); footHist.length = 0; }
    pos.y = groundH(pos.x, pos.z);
    vis.root.position.copy(pos);
    vis.root.rotation.y = heading;
    vis.aim = S.aim; vis.aimPitch = S.pitch; vis.crouch = S.crouch;
    if (reloadT >= 0) { reloadT += dt / 1.6; if (reloadT >= 1) reloadT = -1; }
    vis.reload = reloadT;
    vis.animate(dt, S.speed, false, 0, 0, -1, (S.dir * Math.PI) / 180);
  } else {
    vis.root.position.set(0, 0, 0); vis.root.rotation.y = 0;
    const m = human.motion(S.clip);
    if (m) {
      clipT += dt * S.rate;
      if (S.loop) clipT %= m.duration; else clipT = Math.min(m.duration, clipT);
      human.play(S.clip, { rate: 0, fade: 0, loop: S.loop });
      human.scrub(clipT / m.duration);
    }
    human.footLock = false; human.ground = null;
    human.update(dt);
  }
  human.faceOverride = S.faceOn ? new Map(Object.entries(S.face)) : null;
  Object.assign(human.mood, S.mood);
  human.gaze = S.gazeCam ? camera.position : null;
  vis.root.updateMatrixWorld(true);
  recordFeet(dt);
}

// ---- overlays and stats per frame
let last = performance.now(), cpuMs = 0, fps = 0;
function overlays() {
  if (!human) return;
  const p = vis!.root.position;
  capsule.visible = camRing.visible = S.collision;
  capsule.position.set(p.x, p.y + 0.9, p.z); camRing.position.set(p.x, p.y + 0.01, p.z);
  const sl = slide();
  const H = footHist[footHist.length - 1];
  footDots.forEach((d, i) => {
    d.visible = S.feet && !!H;
    if (!H) return;
    d.position.set(H.x[i], H.y[i] + groundH(H.x[i], H.z[i]), H.z[i]);
    let minY = Infinity; for (const e of footHist) minY = Math.min(minY, e.y[i]);
    const down = H.y[i] < minY + 0.025;
    (d.material as THREE.MeshBasicMaterial).color.set(down ? 0x30ff60 : 0xff3030);
    if (S.feet && down) {
      const k = (trailN++ % TRAIL) * 3;
      trailPos[k] = d.position.x; trailPos[k + 1] = d.position.y; trailPos[k + 2] = d.position.z;
      trailCol[k] = i ? 0.3 : 1; trailCol[k + 1] = 1; trailCol[k + 2] = i ? 1 : 0.3;
    }
  });
  trail.visible = S.feet;
  trail.geometry.setDrawRange(0, Math.min(trailN, TRAIL));
  trail.geometry.attributes.position.needsUpdate = true; trail.geometry.attributes.color.needsUpdate = true;
  const info = renderer.info.render, g = human.inst.mesh.geometry;
  (document.getElementById('stats') as HTMLElement).textContent =
    `${S.kind}  ${S.mode === 'loco' ? (human.playing ?? 'locomotion') : S.clip}\n` +
    `fps ${fps.toFixed(0)}  cpu (pose) ${cpuMs.toFixed(2)} ms\n` +
    `draws ${info.calls}  tris ${(info.triangles / 1000).toFixed(1)}k\n` +
    `body verts ${g.attributes.position.count}  tris ${((g.index?.count ?? 0) / 3) | 0}  bones ${human.inst.bones.length}\n` +
    `morphs ${Object.keys(human.inst.mesh.morphTargetDictionary ?? {}).length}  lod ${S.lod < 0 ? 'auto' : S.lod}\n` +
    `slide planted L ${sl[0] ?? '-'}  R ${sl[1] ?? '-'} m/s\n` +
    `speed ${S.speed.toFixed(2)} dir ${S.dir} turn ${S.turn.toFixed(1)}`;
}

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fps += (1 / Math.max(1e-3, dt) - fps) * 0.05;
  if (!S.paused) { const t0 = performance.now(); step(dt * S.timeScale); cpuMs += (performance.now() - t0 - cpuMs) * 0.1; }
  if (vis && groundMesh) { const p = focus(); groundMesh.position.set(Math.round(p.x / 8) * 8, 0, Math.round(p.z / 8) * 8); }
  if (vis) { const f = focus(); controls.target.lerp(_v.set(f.x, f.y + 0.1, f.z), 0.2); sun.target.position.copy(f); }
  controls.update();
  renderer.render(scene, camera);
  overlays();
}

// ---- panel
const panel = document.getElementById('panel')!;
function buildPanel() {
  panel.innerHTML = '';
  const h3 = (t: string) => { const e = document.createElement('h3'); e.textContent = t; panel.appendChild(e); };
  const row = (label: string, el: HTMLElement) => { const l = document.createElement('label'); const s = document.createElement('span'); s.textContent = label; l.append(s, el); panel.appendChild(l); return el; };
  const select = (label: string, opts: string[], val: string, on: (v: string) => void) => {
    const s = document.createElement('select');
    for (const o of opts) { const e = document.createElement('option'); e.value = e.textContent = o; s.appendChild(e); }
    s.value = val; s.onchange = () => on(s.value);
    return row(label, s);
  };
  const range = (label: string, min: number, max: number, stepv: number, val: number, on: (v: number) => void) => {
    const r = document.createElement('input'); r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String(stepv); r.value = String(val);
    const out = document.createElement('span'); out.style.width = '36px'; out.textContent = String(val);
    r.oninput = () => { out.textContent = r.value; on(+r.value); };
    const l = row(label, r); l.parentElement!.appendChild(out);
    return r;
  };
  const button = (label: string, on: () => void, active = false) => { const b = document.createElement('button'); b.textContent = label; b.onclick = on; if (active) b.className = 'on'; panel.appendChild(b); return b; };
  const toggle = (label: string, key: 'skeleton' | 'collision' | 'feet' | 'faceOn' | 'gazeCam' | 'loop' | 'paused', after?: () => void) => button(label, () => { (S as any)[key] = !S[key]; after?.(); buildPanel(); }, !!S[key]);

  h3('Character');
  const kinds = people ? [...(people.player ? ['player'] : []), ...people.kinds.map((k) => k.id)] : [];
  select('person', kinds, S.kind, (v) => { S.kind = v; spawn(); });
  select('light', Object.keys(LIGHTS), S.light, (v) => { S.light = v; LIGHTS[v](); });
  select('ground', ['flat', 'slope', 'kerb'], S.ground, (v) => { S.ground = v as typeof S.ground; buildGround(); human?.resetFeet(); });
  h3('Mode');
  for (const m of ['loco', 'clip', 'fall'] as Mode[]) button(m, () => { S.mode = m; human?.setLoco(0); clipT = 0; buildPanel(); }, S.mode === m);
  if (S.mode === 'loco') {
    h3('Movement');
    range('speed m/s', 0, 8, 0.05, S.speed, (v) => { S.speed = v; S.profile = []; });
    range('direction', -180, 180, 5, S.dir, (v) => (S.dir = v));
    range('turn rad/s', -4, 4, 0.1, S.turn, (v) => (S.turn = v));
    range('crouch', 0, 1, 0.05, S.crouch, (v) => (S.crouch = v));
    panel.appendChild(document.createElement('br'));
    const prof = (p: [number, number][]) => () => { S.profile = p; S.profileT = 0; };
    button('start/stop walk', prof([[0, 0], [1, 0], [1.4, 1.5], [4, 1.5], [4.3, 0], [6, 0]]));
    button('sprint stop', prof([[0, 0], [0.5, 0], [1.5, 6.5], [4, 6.5], [4.6, 0], [6.5, 0]]));
    button('walk-run ramp', prof([[0, 0], [8, 7]]));
    h3('Weapon');
    select('weapon', ['none', 'pistol', 'smg', 'shotgun', 'rpg'], S.weapon, (v) => { S.weapon = v as typeof S.weapon; vis?.setWeapon(v === 'none' ? null : (v as WeaponId)); });
    range('aim', 0, 1, 0.05, S.aim, (v) => (S.aim = v));
    range('pitch', -1.2, 1.2, 0.05, S.pitch, (v) => (S.pitch = v));
    button('fire', () => vis?.recoil(0.25));
    button('reload', () => (reloadT = 0));
  } else if (S.mode === 'clip' && people) {
    h3('Clip');
    select('clip', people.lib.clips.map((c) => c.name).sort(), S.clip, (v) => { S.clip = v; clipT = 0; });
    range('rate', 0, 2, 0.05, S.rate, (v) => (S.rate = v));
    toggle('loop', 'loop');
  } else if (S.mode === 'fall') {
    h3('Falls');
    range('speed m/s', 0, 8, 0.05, S.speed, (v) => { S.speed = v; S.profile = []; });
    range('direction', -180, 180, 5, S.dir, (v) => (S.dir = v));
    panel.appendChild(document.createElement('br'));
    button('shove front', () => knock(0, 3.5, 1.3));
    button('shove back', () => knock(180, 3.5, 1.3));
    button('shove left', () => knock(90, 3.5, 1.3));
    button('shove right', () => knock(-90, 3.5, 1.3));
    button('car hit', () => knock(0, 9, 0.5, 2));
    button('car from side', () => knock(90, 9, 0.5, 2));
    button('trip', () => knock(0, 2.5, 0.15));
    button('drop 4 m', () => { if (vis) { vis.root.position.y += 4; vis.root.updateMatrixWorld(true); } knock(0, 0.3, -1); });
  }
  h3('Playback');
  range('time scale', 0.05, 2, 0.05, S.timeScale, (v) => (S.timeScale = v));
  toggle('pause', 'paused');
  button('step', () => step(1 / 60));
  h3('Overlays');
  toggle('skeleton', 'skeleton', () => { if (skel) { scene.remove(skel); skel = null; } if (!S.skeleton && human) { skel = new THREE.SkeletonHelper(human.inst.root); scene.add(skel); } });
  toggle('collision', 'collision');
  toggle('feet', 'feet', () => { trailN = 0; });
  button('clear trail', () => { trailN = 0; footHist.length = 0; });
  if (human) {
    h3('Face');
    for (const k of ['anger', 'fear', 'surprise'] as Mood[]) range(k, 0, 1, 0.05, S.mood[k], (v) => (S.mood[k] = v));
    toggle('eyes on camera', 'gazeCam');
    toggle('override', 'faceOn');
    for (const k of Object.keys(human.inst.mesh.morphTargetDictionary ?? {})) range(k, 0, 1, 0.05, S.face[k] ?? 0, (v) => (S.face[k] = v));
  }
}

addEventListener('keydown', (e) => {
  if (e.code === 'Space') { S.paused = !S.paused; buildPanel(); e.preventDefault(); }
  if (e.key === '.') step(1 / 60);
});

LIGHTS.noon();
installAnimImport();
(async () => {
  const st = document.getElementById('stats')!;
  st.textContent = 'loading people…';
  people = await People.load({ atlas: 2048, normal: 1024, mask: 1024, player: 4096, anisotropy: 8 });
  if (!people) { st.textContent = 'people failed to load'; return; }
  CharacterVisual.adopt(people);
  spawn();
  frame();
})();

(window as any).insp = {
  S, THREE, scene, camera, renderer, controls, Human,
  get vis() { return vis; }, get human() { return human; }, get people() { return people; }, get fall() { return fall; }, knock,
  set(o: Partial<typeof S>) { Object.assign(S, o); if ('kind' in o) spawn(); else buildPanel(); if ('ground' in o) buildGround(); if ('light' in o) LIGHTS[S.light](); },
  /** step n frames of 1/60 s (paused or not) */
  step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) step(dt); renderer.render(scene, camera); overlays(); },
  slide,
  clearFeet() { footHist.length = 0; trailN = 0; },
  /** render now and return the canvas as a JPEG data URL (or post it to the shot receiver) */
  async shot(name?: string) {
    renderer.render(scene, camera);
    const url = canvas.toDataURL('image/jpeg', 0.9);
    if (!name) return url;
    try { return await (await fetch('http://127.0.0.1:5199/' + name, { method: 'POST', body: url })).text(); } catch { return 'no receiver'; }
  },
  /**
   * A strip of n frames of a clip (or the current mode when clip is null) rendered from yaw degrees,
   * drawn side by side and posted to the shot receiver as `name`
   */
  async strip(name: string, clip: string | null, n = 8, o: { yaw?: number; dist?: number; h?: number; w?: number; secs?: number } = {}) {
    const W = o.w ?? 220, H = Math.round(W * 1.6);
    const cv = document.createElement('canvas'); cv.width = W * n; cv.height = H;
    const cx = cv.getContext('2d')!;
    const keep = renderer.getSize(new THREE.Vector2()), asp = camera.aspect, pr = renderer.getPixelRatio();
    renderer.setPixelRatio(1); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    const m = clip ? human!.motion(clip) : null;
    if (clip) { S.mode = 'clip'; S.clip = clip; S.loop = false; }
    for (let i = 0; i < n; i++) {
      if (m) { clipT = (m.duration * i) / Math.max(1, n - 1); step(0); }
      else step((o.secs ?? 1) / n);
      (window as any).insp.view(o.yaw ?? 90, o.dist ?? 3.6, o.h ?? 0.9);
      renderer.render(scene, camera);
      cx.drawImage(canvas, i * W, 0, W, H);
      cx.fillStyle = '#fff'; cx.font = '14px sans-serif'; cx.fillText(`${clip ?? S.mode} ${i}`, i * W + 4, 16);
    }
    renderer.setPixelRatio(pr); renderer.setSize(keep.x, keep.y, false); camera.aspect = asp; camera.updateProjectionMatrix();
    const url = cv.toDataURL('image/jpeg', 0.85);
    try { return await (await fetch('http://127.0.0.1:5199/' + name, { method: 'POST', body: url })).text(); } catch { return 'no receiver'; }
  },
  /** look at the character from yaw degrees (0 = in front), distance and height */
  view(yaw = 30, dist = 3.4, h = 1.0) {
    const f = focus(), gy = groundH(f.x, f.z), a = heading + (yaw * Math.PI) / 180;
    camera.position.set(f.x + Math.sin(a) * dist, gy + h + 0.3, f.z + Math.cos(a) * dist);
    controls.target.set(f.x, gy + h * 0.6, f.z); controls.update();
  },
};
