import * as THREE from 'three';
import { createRadialTexture } from '../rendering/Atlases';

/**
 * Pooled point particles with per-particle colour, size growth, gravity and fade.
 * One additive pool (sparks, fire, muzzle flash) and one alpha-blended pool (dust, smoke, debris)
 * keep combat effects to two draw calls.
 */
class Particles {
  points: THREE.Points;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private vel: Float32Array; private life: Float32Array; private lifeMax: Float32Array;
  private s0: Float32Array; private s1: Float32Array; private a0: Float32Array; private grav: Float32Array; private drag: Float32Array;
  private idx = 0;
  private live = 0;

  constructor(private n: number, additive: boolean) {
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.life = new Float32Array(n); this.lifeMax = new Float32Array(n).fill(1);
    this.s0 = new Float32Array(n); this.s1 = new Float32Array(n); this.a0 = new Float32Array(n);
    this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: createRadialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)') }, uScale: { value: 600 }, uBoost: { value: additive ? 2.2 : 1.0 } },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; varying float vA; varying vec3 vC; uniform float uScale;
        void main(){ vA = aAlpha; vC = aColor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      // additive glow is pushed above 1.0 so it survives tone mapping and feeds the bloom pass
      fragmentShader: `uniform sampler2D uTex; uniform float uBoost; varying float vA; varying vec3 vC;
        void main(){ float a = texture2D(uTex, gl_PointCoord).a * vA; if (a < 0.004) discard; gl_FragColor = vec4(vC * uBoost, a); }`,
      transparent: true, depthWrite: false, fog: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, o: { life: number; size: number; grow?: number; alpha: number; color: THREE.Color; grav?: number; drag?: number }) {
    const i = this.idx; this.idx = (this.idx + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = o.color.r; this.col[i * 3 + 1] = o.color.g; this.col[i * 3 + 2] = o.color.b;
    this.life[i] = this.lifeMax[i] = o.life;
    this.s0[i] = o.size; this.s1[i] = o.size + (o.grow ?? 0);
    this.a0[i] = o.alpha; this.alpha[i] = o.alpha; this.size[i] = o.size;
    this.grav[i] = o.grav ?? 0; this.drag[i] = o.drag ?? 0;
    this.live = 1.5;
  }

  update(dt: number) {
    if (this.live <= 0) return; // nothing alive: skip the buffer upload
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; any = true; } continue; }
      any = true;
      this.life[i] -= dt;
      const k = 1 - Math.max(0, this.life[i]) / this.lifeMax[i]; // 0 → 1 over the lifetime
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= dr; this.vel[i * 3 + 2] *= dr;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - (1 - k) * (1 - k));
      this.alpha[i] = this.a0[i] * (1 - k) * (1 - k * 0.3);
    }
    if (!any) this.live -= dt;
    const g = this.points.geometry;
    for (const a of ['position', 'aSize', 'aAlpha', 'aColor']) (g.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Short bright bullet streaks (line segments with per-vertex fade) */
class Tracers {
  mesh: THREE.LineSegments;
  private n = 48;
  private pos: Float32Array; private alpha: Float32Array; private life: Float32Array;
  private idx = 0;
  constructor() {
    this.pos = new Float32Array(this.n * 6);
    this.alpha = new Float32Array(this.n * 2);
    this.life = new Float32Array(this.n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(vec3(1.0, 0.86, 0.55) * 4.0, vA); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.LineSegments(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }
  add(a: THREE.Vector3, b: THREE.Vector3) {
    const i = this.idx; this.idx = (this.idx + 1) % this.n;
    // draw only the leading part of the path so it reads as a fast streak, not a laser
    const len = a.distanceTo(b);
    const from = a.clone().lerp(b, Math.min(0.6, 1.5 / Math.max(len, 0.01)));
    this.pos.set([from.x, from.y, from.z, b.x, b.y, b.z], i * 6);
    this.life[i] = 0.07;
    this.alpha[i * 2] = 0.0; this.alpha[i * 2 + 1] = 1.6;
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i * 2] = this.alpha[i * 2 + 1] = 0; continue; }
      this.life[i] -= dt;
      const f = Math.max(0, this.life[i] / 0.07);
      this.alpha[i * 2] = 0.25 * f; this.alpha[i * 2 + 1] = 1.6 * f;
    }
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.mesh.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }
}

const C = (hex: number) => new THREE.Color(hex);
// additive colours may exceed 1: they are HDR and feed the bloom pass
const FIRE = [C(0xff8a2a).multiplyScalar(1.3), C(0xff5a12), C(0xe0380a), C(0xffb347)];
const SPARK = C(0xffc878).multiplyScalar(2);
const MUZZLE = C(0xffb050).multiplyScalar(2.5);
const DUST = C(0xb9ab98);
const SMOKE = C(0x1c1816);
const LIGHT_SMOKE = C(0x8d8580);
const WATER = C(0xdff4f2);
const RED = C(0x7a0d12);
const r = (a: number) => (Math.random() - 0.5) * 2 * a;

/** All combat visuals: muzzle flashes, tracers, impacts, fire, explosions and the shared flash light. */
export class WeaponFX {
  group = new THREE.Group();
  private glow = new Particles(900, true);
  private puff = new Particles(900, false);
  private tracers = new Tracers();
  /** one shared light for muzzle flashes and explosions (kept in the scene so shaders never recompile) */
  private light = new THREE.PointLight(0xffa64d, 0, 30, 2);
  private lightT = 0; private lightPeak = 0; private lightDur = 0.05;

  constructor() {
    this.group.add(this.glow.points, this.puff.points, this.tracers.mesh, this.light);
  }

  muzzle(p: THREE.Vector3, dir: THREE.Vector3, big = false) {
    const s = big ? 1.5 : 1;
    this.glow.emit(p.x, p.y, p.z, 0, 0, 0, { life: 0.05, size: 0.55 * s, alpha: 1.6, color: MUZZLE });
    for (let i = 0; i < (big ? 5 : 3); i++) {
      const v = 6 + Math.random() * 10;
      this.glow.emit(p.x, p.y, p.z, dir.x * v + r(1.5), dir.y * v + r(1.5), dir.z * v + r(1.5), { life: 0.04 + Math.random() * 0.03, size: 0.25 * s, alpha: 1.2, color: SPARK });
    }
    this.puff.emit(p.x + dir.x * 0.2, p.y, p.z + dir.z * 0.2, dir.x * 1.5, 0.5, dir.z * 1.5, { life: 0.7, size: 0.2, grow: 0.9 * s, alpha: 0.18, color: LIGHT_SMOKE, drag: 2 });
    this.flash(p, big ? 140 : 80, 0.06, 0xffb35c);
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3) { this.tracers.add(a, b); }

  /** bullet impact; n = surface normal (approx), kind decides the look */
  impact(p: THREE.Vector3, n: THREE.Vector3, kind: 'ground' | 'wall' | 'metal' | 'water' | 'flesh') {
    if (kind === 'water') {
      for (let i = 0; i < 7; i++) this.puff.emit(p.x, p.y, p.z, r(0.8), 3 + Math.random() * 3, r(0.8), { life: 0.6, size: 0.12, grow: 0.15, alpha: 0.75, color: WATER, grav: 12 });
      return;
    }
    if (kind === 'flesh') {
      for (let i = 0; i < 6; i++) this.puff.emit(p.x, p.y, p.z, n.x * 1.5 + r(1), n.y * 1.5 + r(1) + 0.5, n.z * 1.5 + r(1), { life: 0.4, size: 0.07, grow: 0.12, alpha: 0.85, color: RED, grav: 9 });
      return;
    }
    const sparks = kind === 'metal' ? 9 : 4;
    for (let i = 0; i < sparks; i++) {
      const v = 3 + Math.random() * 6;
      this.glow.emit(p.x, p.y, p.z, (n.x + r(0.7)) * v, (n.y + r(0.7) + 0.4) * v, (n.z + r(0.7)) * v, { life: 0.12 + Math.random() * 0.2, size: 0.09, alpha: 1.4, color: SPARK, grav: 14 });
    }
    if (kind !== 'metal') {
      for (let i = 0; i < 4; i++) this.puff.emit(p.x, p.y, p.z, n.x * 1.2 + r(0.5), n.y * 1.2 + r(0.5) + 0.3, n.z * 1.2 + r(0.5), { life: 0.9, size: 0.15, grow: 0.7, alpha: 0.45, color: DUST, drag: 3, grav: 0.4 });
      // chips
      for (let i = 0; i < 3; i++) this.puff.emit(p.x, p.y, p.z, (n.x + r(0.8)) * 4, (n.y + 0.6) * 4, (n.z + r(0.8)) * 4, { life: 0.5, size: 0.05, alpha: 0.9, color: SMOKE, grav: 14 });
    }
  }

  /** one tick of a burning car: called every frame while it burns */
  burn(x: number, y: number, z: number, dt: number, amount = 1) {
    // flames: many short-lived tongues that shrink as they rise
    let n = dt * 150 * amount;
    while (n > 0) {
      if (n >= 1 || Math.random() < n) {
        const big = Math.random() < 0.3;
        this.glow.emit(x + r(0.7), y + Math.random() * 0.25, z + r(0.7), r(0.35), 1.6 + Math.random() * 2, r(0.35), { life: 0.35 + Math.random() * 0.4, size: big ? 1.3 : 0.8, grow: -0.6, alpha: 0.9, color: FIRE[(Math.random() * 4) | 0] });
      }
      n -= 1;
    }
    // thick black smoke column
    if (Math.random() < dt * 14 * Math.max(0.5, amount)) this.puff.emit(x + r(0.5), y + 1.2, z + r(0.5), r(0.4) + 0.3, 2.2 + Math.random(), r(0.4), { life: 3.5, size: 1, grow: 5, alpha: 0.65, color: SMOKE, drag: 0.5 });
  }

  /** a burst hydrant: a column of water that falls back as spray */
  spray(x: number, y: number, z: number, dt: number) {
    let n = dt * 65;
    while (n > 0) {
      if (n >= 1 || Math.random() < n) this.puff.emit(x + r(0.08), y, z + r(0.08), r(0.8), 7.5 + Math.random() * 3, r(0.8), { life: 1.4, size: 0.24, grow: 0.9, alpha: 0.85, color: WATER, grav: 9.8, drag: 0.3 });
      n -= 1;
    }
  }

  /** light grey smoke from a damaged engine */
  smoulder(x: number, y: number, z: number, dt: number) {
    if (Math.random() < dt * 8) this.puff.emit(x + r(0.4), y, z + r(0.4), r(0.3), 1.2 + Math.random() * 0.6, r(0.3), { life: 2.2, size: 0.4, grow: 2.2, alpha: 0.3, color: LIGHT_SMOKE, drag: 0.6 });
  }

  explosion(p: THREE.Vector3) {
    // fireball
    for (let i = 0; i < 46; i++) {
      const v = 3 + Math.random() * 9;
      const dx = r(1), dy = Math.random() * 0.9 + 0.2, dz = r(1);
      const l = Math.hypot(dx, dy, dz);
      this.glow.emit(p.x + r(0.8), p.y + 0.6 + Math.random(), p.z + r(0.8), dx / l * v, dy / l * v, dz / l * v, { life: 0.5 + Math.random() * 0.7, size: 1.4 + Math.random() * 1.6, grow: 1.2, alpha: 0.9, color: FIRE[(Math.random() * 4) | 0], drag: 3.5, grav: -2 });
    }
    // flying sparks and debris
    for (let i = 0; i < 40; i++) {
      const v = 8 + Math.random() * 14;
      this.glow.emit(p.x, p.y + 1, p.z, r(1) * v, (0.4 + Math.random()) * v, r(1) * v, { life: 0.5 + Math.random() * 0.7, size: 0.1, alpha: 1.2, color: SPARK, grav: 16, drag: 0.6 });
    }
    for (let i = 0; i < 16; i++) {
      const v = 5 + Math.random() * 9;
      this.puff.emit(p.x, p.y + 1, p.z, r(1) * v, (0.5 + Math.random()) * v, r(1) * v, { life: 1.4, size: 0.12, alpha: 1, color: SMOKE, grav: 14 });
    }
    // rolling black smoke column
    for (let i = 0; i < 34; i++) {
      this.puff.emit(p.x + r(1.5), p.y + 1 + Math.random() * 2, p.z + r(1.5), r(2.5), 2.5 + Math.random() * 3.5, r(2.5), { life: 4 + Math.random() * 2.5, size: 1.8, grow: 8, alpha: 0.8, color: SMOKE, drag: 0.8 });
    }
    this.flash(new THREE.Vector3(p.x, p.y + 2.5, p.z), 800, 0.7, 0xff8a30);
  }

  /** a rocket's exhaust this frame: a bright core at the nozzle and a grey trail that lingers */
  rocketTrail(p: THREE.Vector3, back: THREE.Vector3, dt: number) {
    this.glow.emit(p.x + back.x * 0.45, p.y + back.y * 0.45, p.z + back.z * 0.45, back.x * 4, back.y * 4, back.z * 4, { life: 0.06, size: 0.35, alpha: 1.4, color: MUZZLE });
    let n = dt * 70;
    while (n > 0) {
      if (n >= 1 || Math.random() < n) {
        const t = Math.random() * 0.5;
        this.puff.emit(p.x + back.x * (0.5 + t), p.y + back.y * (0.5 + t), p.z + back.z * (0.5 + t), r(0.4), r(0.4) + 0.2, r(0.4), { life: 1.6 + Math.random(), size: 0.25, grow: 1.6, alpha: 0.42, color: LIGHT_SMOKE, drag: 1.5 });
      }
      n -= 1;
    }
  }

  /** the launch: a back-blast of smoke behind the shooter and a flash */
  backblast(p: THREE.Vector3, back: THREE.Vector3) {
    for (let i = 0; i < 18; i++) {
      const v = 4 + Math.random() * 6;
      this.puff.emit(p.x, p.y, p.z, back.x * v + r(1.5), back.y * v + r(1) + 0.3, back.z * v + r(1.5), { life: 1.2 + Math.random(), size: 0.3, grow: 2.2, alpha: 0.22, color: LIGHT_SMOKE, drag: 2.5 });
    }
    // a short, small flash: the blast goes back towards the camera, so keep it from washing out the view
    for (let i = 0; i < 4; i++) this.glow.emit(p.x, p.y, p.z, back.x * 3 + r(1), back.y * 3 + r(1), back.z * 3 + r(1), { life: 0.05, size: 0.22, alpha: 0.8, color: SPARK });
    this.flash(p, 60, 0.08, 0xffb35c);
  }

  private flash(p: THREE.Vector3, intensity: number, dur: number, color: number) {
    // an explosion owns the light until it fades; muzzle flashes do not override it
    if (this.lightT > 0 && this.lightPeak > intensity) return;
    this.light.position.copy(p);
    this.light.color.setHex(color);
    this.light.distance = intensity > 500 ? 55 : 16;
    this.lightPeak = intensity; this.lightT = dur; this.lightDur = dur;
  }

  update(dt: number) {
    this.glow.update(dt); this.puff.update(dt); this.tracers.update(dt);
    if (this.lightT > 0) {
      this.lightT -= dt;
      const k = Math.max(0, this.lightT / this.lightDur);
      this.light.intensity = this.lightPeak * k * k;
    } else this.light.intensity = 0;
  }
}
