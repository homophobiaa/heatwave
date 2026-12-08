import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EXHAUST_FX } from '../config';
import { TIP_TINTS } from './aero';
import type { Outlet } from './exhaustOutlets';

/**
 * The exhaust you can see: the hardware each exhaust system bolts on (tip sleeves, a muffler or
 * none, exposed pipes), and flames that leave the real outlets when the engine bangs. Flames are
 * lit by the worklet's own bangs (AudioSystem.onBang), so every flame matches a pop you hear and
 * a shift crack. They light nothing: an additive glow on the ground and the bloom of their HDR
 * colour do the work, so they cost nothing while out.
 */

const up = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();

/** where an outlet points, as a rotation from +y */
function aim(o: Outlet) { return tmpQ.clone().setFromUnitVectors(up, new THREE.Vector3(o.dx, o.dy, o.dz).normalize()); }

/** a tube from y=0 to y=len, open both ends, optionally with an inner wall (double-wall tip) */
function tube(r: number, len: number, seg: number, inner = 0) {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(r, r, len, seg, 1, true).translate(0, len / 2, 0)];
  if (inner > 0) parts.push(new THREE.CylinderGeometry(inner, inner, len * 0.9, seg, 1, true).translate(0, len * 0.45, 0));
  parts.push(new THREE.RingGeometry(inner || r * 0.82, r, seg).rotateX(-Math.PI / 2).translate(0, len, 0));
  return parts;
}

/** vertex colour a geometry (the hardware is one mesh with per-part colours) */
function paint(g: THREE.BufferGeometry, c: THREE.Color, tipFade?: THREE.Color) {
  const n = g.getAttribute('position').count, col = new Float32Array(n * 3);
  const p = g.getAttribute('position');
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { y0 = Math.min(y0, p.getY(i)); y1 = Math.max(y1, p.getY(i)); }
  for (let i = 0; i < n; i++) {
    const k = tipFade ? (p.getY(i) - y0) / Math.max(1e-6, y1 - y0) : 0;
    const cc = tipFade ? c.clone().lerp(tipFade, k) : c;
    col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (g.index) return g.toNonIndexed();
  return g;
}

const hwMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.3, envMapIntensity: 1.3 });

/**
 * the visible parts of an exhaust system, in body space, as one mesh (or null for factory):
 * sport and performance sleeves over the tips, a burnt-titanium race system with its pipes on
 * show, and raw straight pipes with no muffler. tipsOnly: a car that models its own system gets the sleeves alone
 */
export function buildExhaustHardware(outlets: Outlet[], level: number, tips: number, halfLength: number, hi: boolean, tipsOnly = false): THREE.Mesh | null {
  if (level <= 0 || !outlets.length) return null;
  const seg = hi ? 18 : 8;
  const geos: THREE.BufferGeometry[] = [];
  const tint = new THREE.Color(TIP_TINTS[tips] ?? 0xffffff).multiplyScalar(0.92);
  const titanium = new THREE.Color(0x8c7bd0), straw = new THREE.Color(0xc9a25a), steel = new THREE.Color(0x6d6f73), dark = new THREE.Color(0x1a1b1d);
  const S = EXHAUST_FX.hardware[level];
  for (const o of outlets) {
    const q = aim(o), m = new THREE.Matrix4().compose(new THREE.Vector3(o.x, o.y, o.z), q, new THREE.Vector3(1, 1, 1));
    const r = o.r * S.scale, len = S.stick;
    // the sleeve starts a little inside the stock tip and stands proud of it
    const start = new THREE.Matrix4().makeTranslation(0, -0.03, 0);
    const col = level === 3 ? straw : level === 4 ? steel : tint;
    const fade = level === 3 ? titanium : undefined;
    for (const g of tube(r, len + 0.03, seg, level >= 2 && level <= 3 ? r * 0.72 : 0)) geos.push(paint(g, col, fade).applyMatrix4(start).applyMatrix4(m));
    // a dark bore so the pipe reads as open
    geos.push(paint(new THREE.CircleGeometry(r * 0.7, seg).rotateX(-Math.PI / 2).translate(0, len - 0.02, 0), dark).applyMatrix4(start).applyMatrix4(m));
    // race and straight-pipe systems show their tubes running forward under the car
    if (!tipsOnly && level >= 3 && o.dz < -0.5) {
      const pr = Math.max(0.022, o.r * 0.75), run = Math.min(1.1, halfLength * 0.55);
      const g = new THREE.CylinderGeometry(pr, pr, run, seg, 1, true).rotateX(Math.PI / 2).translate(o.x * 0.8, o.y - 0.03, o.z + run / 2 + 0.03);
      geos.push(paint(g, level === 3 ? titanium : steel));
    }
  }
  // a muffler can between the pipes (sport and performance; race has a small resonator; straight pipe none)
  const rear = outlets.filter((o) => o.dz < -0.5);
  if (!tipsOnly && rear.length && level <= 3 && S.can > 0) {
    const cx = rear.reduce((a, o) => a + o.x, 0) / rear.length, cy = Math.min(...rear.map((o) => o.y)), cz = Math.max(...rear.map((o) => o.z));
    const w = Math.max(0.28, Math.min(0.9, Math.max(...rear.map((o) => Math.abs(o.x - cx))) * 2 + 0.2)) * S.can;
    const g = new THREE.CylinderGeometry(0.1, 0.1, w, seg, 1).rotateZ(Math.PI / 2).scale(1, 0.75, 1).translate(cx, cy + 0.02, cz + 0.32);
    geos.push(paint(g, level === 3 ? titanium : steel));
  }
  const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)));
  geos.forEach((g) => g.dispose());
  if (!merged) return null;
  merged.computeVertexNormals();
  const mesh = new THREE.Mesh(merged, hwMat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- flames

/** a flame: a lathed plume along +y, fat in the first third and pinched to a tongue */
function flameGeometry(hi: boolean) {
  const pts: THREE.Vector2[] = [];
  const N = hi ? 16 : 8;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const r = 0.035 + 0.5 * Math.sin(Math.PI * Math.pow(t, 0.42)) * Math.pow(1 - t, 0.85);
    pts.push(new THREE.Vector2(Math.max(0.002, r), t));
  }
  return new THREE.LatheGeometry(pts, hi ? 14 : 7);
}

const FLAME_VS = /* glsl */ `
  uniform float uTime; uniform float uSeed; uniform float uAmt;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv;
    vec3 p = position;
    // turbulence: the plume wobbles and ripples as it leaves
    float w = sin(p.y * 13.0 - uTime * 46.0 + uSeed * 7.0) * 0.18 + sin(p.y * 7.0 + uTime * 31.0 + uSeed * 3.0) * 0.12;
    p.xz *= 1.0 + w * p.y;
    p.x += sin(uTime * 23.0 + uSeed * 5.0) * 0.08 * p.y * p.y;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const FLAME_FS = /* glsl */ `
  uniform float uTime; uniform float uSeed; uniform float uAmt; uniform float uHeat;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float t = vUv.y;
    float n = vnoise(vec2(vUv.x * 7.0 + uSeed * 11.0, t * 5.0 - uTime * 26.0)) * 0.6 + vnoise(vec2(vUv.x * 15.0, t * 11.0 - uTime * 41.0)) * 0.4;
    // the tongue burns back from its tip as the flame dies
    float reach = 0.3 + 0.7 * uAmt;
    float body = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(reach * (0.55 + 0.45 * n), reach, t));
    // soft edges: a plume of gas, not a solid
    float rim = pow(abs(dot(normalize(vN), normalize(vV))), 1.3);
    // blue at the nozzle where it burns hottest, a yellow core, orange, and a red fringe that frays
    vec3 blue = vec3(0.22, 0.38, 1.5), yellow = vec3(1.35, 0.85, 0.3), orange = vec3(1.25, 0.36, 0.05), red = vec3(0.5, 0.06, 0.012);
    vec3 c = mix(blue, yellow, smoothstep(0.01, 0.12, t));
    c = mix(c, orange, smoothstep(0.08, 0.38, t + (n - 0.5) * 0.3));
    c = mix(c, red, smoothstep(0.5, 0.9, t + (n - 0.5) * 0.2));
    c = mix(c, c * vec3(0.9, 1.1, 1.7), uHeat * (1.0 - t) * 0.6);
    // licks of flame: the noise eats the plume from its tip back
    float a = body * rim * smoothstep(0.25, 0.7, n + 0.4 * (1.0 - t) - 0.1 * t) * uAmt;
    gl_FragColor = vec4(c * (0.75 + 0.35 * uHeat), clamp(a * 0.8, 0.0, 1.0));
  }`;

interface Flame { mesh: THREE.Mesh; u: { uTime: { value: number }; uSeed: { value: number }; uAmt: { value: number }; uHeat: { value: number } }; age: number; life: number; len: number; rad: number }

/** a car's flames: one plume per outlet, and a glow on the ground under the tail */
export class ExhaustFlames {
  private flames: Flame[] = [];
  private glow: THREE.Mesh;
  private glowMat: THREE.MeshBasicMaterial;
  private time = Math.random() * 10;
  private energy = 0;
  /** how far the flame setting and the graphics settings let the flames go (0..1) */
  amount = 1;

  constructor(body: THREE.Object3D, root: THREE.Object3D, outlets: Outlet[], private hi: boolean) {
    const geo = flameGeometry(hi);
    for (const o of outlets) {
      const u = { uTime: { value: 0 }, uSeed: { value: Math.random() * 10 }, uAmt: { value: 0 }, uHeat: { value: 0 } };
      const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: FLAME_VS, fragmentShader: FLAME_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(o.x + o.dx * 0.005, o.y + o.dy * 0.005, o.z + o.dz * 0.005);
      mesh.quaternion.copy(aim(o));
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      body.add(mesh);
      this.flames.push({ mesh, u, age: 1, life: 0, len: 0, rad: o.r });
    }
    // warm light thrown on the road behind the car (no real light)
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.glowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0xff7a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5 });
    const rear = outlets.length ? outlets.reduce((a, o) => a + o.z, 0) / outlets.length : -2;
    const cx = outlets.length ? outlets.reduce((a, o) => a + o.x, 0) / outlets.length : 0;
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.9).rotateX(-Math.PI / 2), this.glowMat);
    this.glow.position.set(cx, 0.03, rear - 0.55);
    this.glow.visible = false;
    this.glow.renderOrder = 3;
    root.add(this.glow);
  }

  /**
   * a bang of this strength (0..~2): lights each outlet's plume, sized by the flame setting and
   * how open the exhaust is; small bangs only make flames at the higher settings
   */
  fire(strength: number, level: number, exhaust: number) {
    if (level <= 0 || this.amount <= 0) return;
    const L = EXHAUST_FX.flames[level];
    const s = strength * (1 + 0.12 * exhaust);
    if (s < L.threshold) return;
    const k = Math.min(2, (s - L.threshold) / (1 - L.threshold) * 0.6 + 0.5) * this.amount;
    // pipes rarely flame in perfect unison, but every bang lights at least one
    const sure = Math.floor(Math.random() * this.flames.length);
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      if (i !== sure && f.age < f.life * 0.5 && Math.random() < 0.35) continue;
      f.age = -Math.random() * 0.012;
      f.life = L.life * (0.75 + 0.5 * Math.random()) * (0.7 + 0.3 * k);
      f.len = L.length * k * (0.75 + 0.5 * Math.random()) * (1 + 0.08 * exhaust);
      f.rad = L.width * (0.8 + 0.4 * Math.random());
      f.u.uHeat.value = Math.min(1, 0.25 + 0.2 * exhaust * Math.random());
      f.u.uSeed.value = Math.random() * 10;
    }
    this.energy = Math.min(2, this.energy + k);
  }

  update(dt: number, night: number) {
    this.time += dt;
    let any = false;
    for (const f of this.flames) {
      f.age += dt;
      const on = f.age >= 0 && f.age < f.life;
      f.mesh.visible = on;
      if (!on) continue;
      any = true;
      const x = f.age / f.life;
      // flashes up in a few ms, gutters out
      const amt = Math.min(1, f.age / 0.012) * Math.pow(1 - x, 1.4);
      f.u.uAmt.value = amt;
      f.u.uTime.value = this.time;
      const L = f.len * (0.55 + 0.45 * Math.min(1, f.age / 0.03)), R = f.rad * (0.8 + 0.3 * amt);
      f.mesh.scale.set(R, L, R);
    }
    this.energy *= Math.exp(-dt / 0.06);
    const glow = any ? Math.min(1, this.energy) * (0.25 + 0.75 * night) : 0;
    this.glow.visible = this.hi && glow > 0.01;
    this.glowMat.opacity = glow * 0.5;
  }

  dispose() {
    for (const f of this.flames) { f.mesh.removeFromParent(); (f.mesh.material as THREE.Material).dispose(); }
    this.flames[0]?.mesh.geometry.dispose();
    this.glow.removeFromParent(); this.glow.geometry.dispose(); this.glowMat.map?.dispose(); this.glowMat.dispose();
  }
}
