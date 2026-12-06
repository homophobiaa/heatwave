import * as THREE from 'three';
import { TRACKS_CONFIG as T } from '../config';

/**
 * Tyre tracks pressed into soft ground: one ring buffer of quads for every wheel, drawn in one call.
 * Each quad multiplies the ground it lies on: a darker, compacted groove with a tread pattern, walls
 * shaded by the sun as if the sand were really displaced and a raised berm along each side. Passes
 * over the same spot multiply again, so a well-used line becomes a rut. Prints fill back in with age.
 */
export class TyreTracks {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private uv: Float32Array;
  private meta: Float32Array;
  private across: Float32Array;
  private idx = 0;
  private last: ({ x: number; y: number; z: number; v: number } | null)[] = [];
  private mat: THREE.ShaderMaterial;
  time = 0;

  constructor() {
    const n = T.max;
    this.pos = new Float32Array(n * 12);
    this.uv = new Float32Array(n * 8);
    this.meta = new Float32Array(n * 12).fill(-1e6);
    this.across = new Float32Array(n * 8);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aUV', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aMeta', new THREE.BufferAttribute(this.meta, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAcross', new THREE.BufferAttribute(this.across, 2).setUsage(THREE.DynamicDrawUsage));
    const idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) { const a = i * 4, o = i * 6; idx[o] = a; idx[o + 1] = a + 1; idx[o + 2] = a + 2; idx[o + 3] = a; idx[o + 4] = a + 2; idx[o + 5] = a + 3; }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFade: { value: T.fade }, uSun: { value: new THREE.Vector3(0, 1, 0) } },
      vertexShader: /* glsl */ `
        attribute vec2 aUV; attribute vec3 aMeta; attribute vec2 aAcross;
        varying vec2 vUV; varying vec3 vMeta; varying vec2 vAcross;
        void main() {
          vUV = aUV; vMeta = aMeta; vAcross = aAcross;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uFade; uniform vec3 uSun;
        varying vec2 vUV; varying vec3 vMeta; varying vec2 vAcross;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float age = uTime - vMeta.x;
          float life = 1.0 - smoothstep(uFade * 0.35, uFade, age);
          float d = vMeta.y * life;
          if (d < 0.004) discard;
          float a = abs(vUV.x), s = sign(vUV.x);
          // cross-section: a flat groove, walls rising to a berm, the berm falling back to the ground
          float groove = 1.0 - smoothstep(0.58, 0.8, a);
          float wall = smoothstep(0.5, 0.68, a) * (1.0 - smoothstep(0.68, 0.84, a));
          float outer = smoothstep(0.86, 0.92, a) * (1.0 - smoothstep(0.92, 1.0, a));
          vec3 acr = vec3(vAcross.x, 0.0, vAcross.y);
          // walls face the groove's centre, the berm's outside faces away from it
          vec3 nrm = normalize(vec3(0.0, 1.0, 0.0) + acr * s * (outer * 1.0 - wall * 1.8) * d);
          float lit = clamp(dot(nrm, uSun) - uSun.y, -0.6, 0.6) * smoothstep(0.0, 0.2, uSun.y);
          // tread: chevron blocks along the print
          float tread = step(0.5, fract(vUV.y * 5.5 + a * 1.3));
          vec3 press = vMeta.z < 0.5 ? vec3(0.6, 0.54, 0.46) : vec3(0.55, 0.5, 0.38);
          // loose grains: the print is broken up, and its edges crumble rather than run ruler-straight
          float grain = noise(vec2(vUV.y * 9.0, vUV.x * 3.0)) * 0.6 + noise(vec2(vUV.y * 31.0, vUV.x * 9.0)) * 0.4;
          groove *= smoothstep(0.0, 0.35, grain + 0.25 - smoothstep(0.4, 0.8, a) * 0.3);
          vec3 f = mix(vec3(1.0), press * (0.9 + 0.07 * tread + 0.08 * grain), groove * d);
          f *= 1.0 + lit * 1.7;
          gl_FragColor = vec4(f, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /**
   * Press wheel `w` into the ground at (x, y, z). `depth` 0..1 scales how far it sinks,
   * `kind` 0 sand / 1 grass, `width` widens the print when the tyre slides sideways.
   */
  add(w: number, x: number, y: number, z: number, speed: number, depth: number, kind: number, width = 1) {
    const prev = this.last[w];
    if (!prev) { this.last[w] = { x, y, z, v: 0 }; return; }
    const dx = x - prev.x, dz = z - prev.z, d2 = dx * dx + dz * dz;
    const step = Math.max(T.step, speed * T.stepTime);
    if (d2 < step * step) return;
    if (d2 > 16) { prev.x = x; prev.y = y; prev.z = z; return; }
    const len = Math.sqrt(d2), ax = -dz / len, az = dx / len, hw = T.halfWidth * width;
    const i = this.idx; this.idx = (this.idx + 1) % T.max;
    const p = this.pos, o = i * 12;
    const put = (k: number, px: number, py: number, pz: number, side: number) => {
      p[o + k * 3] = px + ax * hw * side; p[o + k * 3 + 1] = py + 0.025; p[o + k * 3 + 2] = pz + az * hw * side;
    };
    put(0, prev.x, prev.y, prev.z, -1); put(1, prev.x, prev.y, prev.z, 1); put(2, x, y, z, 1); put(3, x, y, z, -1);
    // v runs along the ground in metres, carried on from the previous segment so the tread is continuous
    const v0 = prev.v, v1 = v0 + len;
    prev.v = v1 % 1000;
    const uv = this.uv, u = i * 8;
    uv[u] = -1; uv[u + 1] = v0; uv[u + 2] = 1; uv[u + 3] = v0; uv[u + 4] = 1; uv[u + 5] = v1; uv[u + 6] = -1; uv[u + 7] = v1;
    const m = this.meta, mo = i * 12;
    for (let k = 0; k < 4; k++) { m[mo + k * 3] = this.time; m[mo + k * 3 + 1] = depth; m[mo + k * 3 + 2] = kind; }
    const c = this.across, co = i * 8;
    for (let k = 0; k < 4; k++) { c[co + k * 2] = ax; c[co + k * 2 + 1] = az; }
    prev.x = x; prev.y = y; prev.z = z;
    const g = this.mesh.geometry;
    for (const [name, size] of [['position', 12], ['aUV', 8], ['aMeta', 12], ['aAcross', 8]] as const) {
      const at = g.getAttribute(name) as THREE.BufferAttribute;
      at.addUpdateRange(i * size, size);
      at.needsUpdate = true;
    }
  }

  lift(w: number) { this.last[w] = null; }

  update(dt: number, sun: THREE.Vector3) {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    (this.mat.uniforms.uSun.value as THREE.Vector3).copy(sun).normalize();
  }

  clear() {
    this.meta.fill(-1e6);
    const at = this.mesh.geometry.getAttribute('aMeta') as THREE.BufferAttribute;
    at.needsUpdate = true;
    this.last.length = 0;
  }
}
