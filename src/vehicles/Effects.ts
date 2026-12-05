import * as THREE from 'three';
import { createRadialTexture } from '../rendering/Atlases';

/** Tyre smoke particles (pooled points) */
export class Smoke {
  points: THREE.Points;
  private n = 500;
  private pos: Float32Array; private vel: Float32Array; private life: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private idx = 0;
  constructor() {
    const n = this.n;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: createRadialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)') }, uScale: { value: 600 }, uColor: { value: new THREE.Color(0.85, 0.83, 0.82) } },
      vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA; uniform float uScale;
        void main(){ vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uTex; uniform vec3 uColor; varying float vA;
        void main(){ float a = texture2D(uTex, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a); }`,
      transparent: true, depthWrite: false, fog: false,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
  }
  emit(x: number, y: number, z: number, vx: number, vz: number, amount: number) {
    const i = this.idx; this.idx = (this.idx + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx * 0.25 + (Math.random() - 0.5) * 1.5;
    this.vel[i * 3 + 1] = 0.6 + Math.random() * 0.8;
    this.vel[i * 3 + 2] = vz * 0.25 + (Math.random() - 0.5) * 1.5;
    this.life[i] = 1;
    this.size[i] = 0.8 + Math.random() * 0.6;
    this.alpha[i] = 0.16 * amount;
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt * 0.45;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= 1 - dt * 1.5; this.vel[i * 3 + 2] *= 1 - dt * 1.5;
      this.size[i] += dt * 2.4;
      this.alpha[i] = Math.max(0, this.alpha[i] - dt * 0.09 - this.alpha[i] * dt * 0.6);
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Skid mark ribbons (ring buffer of quads) */
export class SkidMarks {
  mesh: THREE.Mesh;
  private max = 2400;
  private pos: Float32Array; private alpha: Float32Array;
  private idx = 0;
  private last: (THREE.Vector3 | null)[] = [null, null];
  constructor() {
    this.pos = new Float32Array(this.max * 4 * 3);
    this.alpha = new Float32Array(this.max * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const idx: number[] = [];
    for (let i = 0; i < this.max; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a, a + 2, a + 3); }
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.02,0.02,0.02, vA); }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }
  add(wheel: number, p: THREE.Vector3, right: THREE.Vector3, intensity: number) {
    const prev = this.last[wheel];
    if (!prev) { this.last[wheel] = p.clone(); return; }
    if (prev.distanceToSquared(p) < 0.04) return;
    if (prev.distanceToSquared(p) > 9) { this.last[wheel] = p.clone(); return; }
    const w = 0.14;
    const i = this.idx; this.idx = (this.idx + 1) % this.max;
    const o = i * 12;
    const set = (k: number, v: THREE.Vector3, s: number) => {
      this.pos[o + k * 3] = v.x + right.x * w * s; this.pos[o + k * 3 + 1] = v.y + 0.02; this.pos[o + k * 3 + 2] = v.z + right.z * w * s;
    };
    set(0, prev, -1); set(1, prev, 1); set(2, p, 1); set(3, p, -1);
    for (let k = 0; k < 4; k++) this.alpha[i * 4 + k] = 0.55 * intensity;
    this.last[wheel]!.copy(p);
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.mesh.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }
  lift(wheel: number) { this.last[wheel] = null; }
}
