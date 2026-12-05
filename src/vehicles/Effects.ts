import * as THREE from 'three';
import { TYRE_SMOKE } from '../config';

const NIGHT_GLOW = new THREE.Color(0xc9ced8); // mixed street/shop light, kept neutral

/** four billowy smoke puff variants in a 2x2 atlas (alpha = density) */
function createPuffAtlas(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const h = size / 2;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * h, oy = Math.floor(v / 2) * h;
    g.save();
    g.beginPath(); g.rect(ox, oy, h, h); g.clip();
    // overlapping soft lobes give a cauliflower edge instead of a perfect disc
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.7) * h * 0.24;
      const x = ox + h / 2 + Math.cos(a) * d, y = oy + h / 2 + Math.sin(a) * d;
      const r = h * (0.08 + rnd() * 0.17);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const k = 0.16 + rnd() * 0.2;
      gr.addColorStop(0, `rgba(255,255,255,${k})`);
      gr.addColorStop(0.6, `rgba(255,255,255,${k * 0.45})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(ox, oy, h, h);
    }
    // wispy holes
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 14; i++) {
      const x = ox + h * (0.2 + rnd() * 0.6), y = oy + h * (0.2 + rnd() * 0.6), r = h * (0.03 + rnd() * 0.07);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(ox, oy, h, h);
    }
    // keep everything inside a soft circle so quads never show corners
    g.globalCompositeOperation = 'destination-in';
    const m = g.createRadialGradient(ox + h / 2, oy + h / 2, h * 0.12, ox + h / 2, oy + h / 2, h * 0.5);
    m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = m; g.fillRect(ox, oy, h, h);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

const SMOKE_VERT = /* glsl */ `
  attribute vec3 iPos; attribute vec4 iData; attribute vec2 iExtra; // data: size, alpha, rot, variant; extra: groundY, tint
  uniform vec3 uRight; uniform vec3 uUp;
  varying vec2 vUv; varying vec2 vAtlas; varying float vA; varying float vWy; varying float vGround; varying float vDepth; varying float vTint; varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    float c = cos(iData.z), s = sin(iData.z);
    vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * iData.x;
    vec3 wp = iPos + uRight * q.x + uUp * q.y;
    vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    vUv = uv;
    float v = iData.w;
    vAtlas = vec2(mod(v, 2.0), floor(v / 2.0)) * 0.5;
    vA = iData.y; vWy = wp.y; vGround = iExtra.x; vTint = iExtra.y; vDepth = -mvPosition.z; vWorld = wp;
    #include <fog_vertex>
  }`;

const SMOKE_FRAG = /* glsl */ `
  uniform sampler2D uTex; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uBack; uniform vec3 uCam;
  uniform vec3 uSunDir; uniform vec3 uSun; uniform vec3 uSky; uniform vec3 uGroundCol; uniform vec3 uAlbedo; uniform vec3 uDust;
  uniform vec3 uPtPos; uniform vec3 uPt; uniform float uSat;
  varying vec2 vUv; varying vec2 vAtlas; varying float vA; varying float vWy; varying float vGround; varying float vDepth; varying float vTint; varying vec3 vWorld;
  #include <fog_pars_fragment>
  void main() {
    float dens = texture2D(uTex, vAtlas + vUv * 0.5).a;
    float a = dens * vA;
    a *= smoothstep(vGround - 0.05, vGround + 0.5, vWy); // soft where the puff meets the road
    a *= smoothstep(1.0, 4.5, vDepth);                    // never a flat sheet over the lens
    if (a < 0.004) discard;
    // treat each puff as a soft sphere for lighting
    vec2 p = vUv * 2.0 - 1.0;
    vec3 n = normalize(uRight * p.x + uUp * p.y + uBack * sqrt(max(0.0, 1.0 - dot(p, p))));
    vec3 albedo = mix(uAlbedo, uDust, vTint);
    float wrap = clamp(dot(n, uSunDir) * 0.6 + 0.4, 0.0, 1.0);
    vec3 ambient = mix(uGroundCol, uSky, n.y * 0.5 + 0.5);
    // thin edges glow when looking towards the sun (forward scattering)
    vec3 viewDir = normalize(vWorld - uCam);
    float scatter = pow(max(0.0, dot(viewDir, uSunDir)), 8.0) * (1.0 - dens) * 2.5;
    // thick cores shade themselves, more so underneath
    float self = mix(1.0, 0.62, clamp(dens * 1.6, 0.0, 1.0) * (0.6 - 0.4 * n.y));
    vec3 toPt = uPtPos - vWorld;
    vec3 pt = uPt / (1.0 + dot(toPt, toPt));
    vec3 light = ambient + uSun * (wrap * self + scatter);
    // smoke keeps the time of day's mood but not its full colour cast (white smoke, not beige)
    light = mix(vec3(dot(light, vec3(0.2126, 0.7152, 0.0722))), light, uSat);
    vec3 col = albedo * 0.3183 * (light + pt);
    gl_FragColor = vec4(col, a);
    #include <fog_fragment>
  }`;

/**
 * Tyre smoke: lit, billowing puffs (one instanced draw, sorted back to front).
 * Each rear tyre has a heat level; scrubbing the tread heats it and the hotter it is the
 * thicker and longer-lived its smoke, so a burnout builds from wisps into a lingering cloud.
 */
export class Smoke {
  mesh: THREE.Mesh;
  amount = TYRE_SMOKE.amount;
  heat = [0, 0];
  private n = TYRE_SMOKE.maxParticles;
  private P: Float32Array; private V: Float32Array;
  private age: Float32Array; private life: Float32Array; private s0: Float32Array; private grow: Float32Array;
  private rot: Float32Array; private rotV: Float32Array; private a0: Float32Array; private gy: Float32Array; private tint: Float32Array; private variant: Float32Array;
  private iPos: Float32Array; private iData: Float32Array; private iExtra: Float32Array;
  private geo: THREE.InstancedBufferGeometry;
  private mat: THREE.ShaderMaterial;
  private idx = 0;
  private carry = [0, 0];
  private order: number[] = [];
  private depth: Float32Array;

  constructor() {
    const n = this.n;
    this.P = new Float32Array(n * 3); this.V = new Float32Array(n * 3);
    this.age = new Float32Array(n); this.life = new Float32Array(n); this.s0 = new Float32Array(n); this.grow = new Float32Array(n);
    this.rot = new Float32Array(n); this.rotV = new Float32Array(n); this.a0 = new Float32Array(n); this.gy = new Float32Array(n);
    this.tint = new Float32Array(n); this.variant = new Float32Array(n); this.depth = new Float32Array(n);
    this.iPos = new Float32Array(n * 3); this.iData = new Float32Array(n * 4); this.iExtra = new Float32Array(n * 2);
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.iPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iData', new THREE.InstancedBufferAttribute(this.iData, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iExtra', new THREE.InstancedBufferAttribute(this.iExtra, 2).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.geo = g;
    const v3 = () => ({ value: new THREE.Vector3() });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...THREE.UniformsLib.fog,
        uTex: { value: createPuffAtlas() },
        uRight: v3(), uUp: v3(), uBack: v3(), uCam: v3(), uSunDir: v3(), uPtPos: v3(),
        uSun: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uGroundCol: { value: new THREE.Color() }, uPt: { value: new THREE.Color() },
        uAlbedo: { value: new THREE.Color(TYRE_SMOKE.albedo) }, uDust: { value: new THREE.Color(TYRE_SMOKE.dust) },
        uSat: { value: TYRE_SMOKE.lightTint },
      },
      vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG,
      transparent: true, depthWrite: false, fog: true,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /**
   * Advance one rear tyre's heat and emit its smoke.
   * slip: m/s the tread scrubs; (bx, bz): direction a spinning wheel throws smoke; dust: off-road surface
   */
  tyre(w: number, x: number, y: number, z: number, vx: number, vz: number, bx: number, bz: number, slip: number, spin: number, dust: boolean, dt: number) {
    const T = TYRE_SMOKE;
    const scrub = THREE.MathUtils.clamp((slip - T.minSlip) / (T.fullSlip - T.minSlip), 0, 1.4);
    if (!dust && scrub > 0) this.heat[w] = Math.min(1, this.heat[w] + T.heatUp * Math.min(1, scrub) * dt);
    else this.heat[w] = Math.max(0, this.heat[w] - T.coolDown * dt);
    if (scrub <= 0 || this.amount <= 0) { this.carry[w] = 0; return; }
    // a cold tyre only wisps; a hot one pours smoke. Dirt and sand just throw dust.
    const burn = dust ? 0.7 * Math.min(1, scrub) : Math.min(1, scrub) * (T.coldBurn + (1 - T.coldBurn) * this.heat[w]);
    this.carry[w] += T.rate * burn * this.amount * dt;
    while (this.carry[w] >= 1) {
      this.carry[w] -= 1;
      const k = Math.random();
      // spread puffs along the distance travelled this frame
      this.emit(x - vx * dt * k, y, z - vz * dt * k, vx, vz, bx, bz, burn, spin, dust);
    }
  }

  private emit(x: number, y: number, z: number, vx: number, vz: number, bx: number, bz: number, burn: number, spin: number, dust: boolean) {
    const T = TYRE_SMOKE;
    const i = this.idx; this.idx = (this.idx + 1) % this.n;
    const r = (s: number) => (Math.random() - 0.5) * 2 * s;
    this.P[i * 3] = x + r(0.15); this.P[i * 3 + 1] = y + 0.2 + Math.random() * 0.15; this.P[i * 3 + 2] = z + r(0.15);
    const throwV = T.throwBack * spin;
    this.V[i * 3] = vx * T.inherit + bx * throwV + r(1.1);
    this.V[i * 3 + 1] = 0.25 + Math.random() * 0.5;
    this.V[i * 3 + 2] = vz * T.inherit + bz * throwV + r(1.1);
    this.age[i] = 0;
    this.life[i] = T.life[0] + (T.life[1] - T.life[0]) * (dust ? 0.2 : burn) * (0.75 + Math.random() * 0.25);
    this.s0[i] = T.startSize * (0.8 + Math.random() * 0.5);
    this.grow[i] = T.growSize * (0.55 + 0.45 * burn) * (0.7 + Math.random() * 0.6);
    this.rot[i] = Math.random() * Math.PI * 2;
    this.rotV[i] = r(0.35);
    this.a0[i] = T.opacity * (0.35 + 0.65 * burn) * (0.75 + Math.random() * 0.4);
    this.gy[i] = y;
    this.tint[i] = dust ? 1 : 0;
    this.variant[i] = Math.floor(Math.random() * 4);
  }

  /** puffs alive right now (for the performance overlay) */
  get live() { let k = 0; for (let i = 0; i < this.n; i++) if (this.age[i] < this.life[i]) k++; return k; }

  update(dt: number) {
    const T = TYRE_SMOKE;
    const drag = Math.exp(-T.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      const o = i * 3;
      this.V[o] = this.V[o] * drag + T.wind[0] * (1 - drag);
      this.V[o + 2] = this.V[o + 2] * drag + T.wind[2] * (1 - drag);
      this.V[o + 1] += (T.rise - this.V[o + 1]) * Math.min(1, dt * 0.8);
      this.P[o] += this.V[o] * dt; this.P[o + 1] += this.V[o + 1] * dt; this.P[o + 2] += this.V[o + 2] * dt;
      this.rot[i] += this.rotV[i] * dt;
    }
  }

  /** light, sort and upload the live puffs for this frame's camera */
  prepare(cam: THREE.Camera, sunDir: THREE.Vector3, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, pt?: THREE.PointLight) {
    const u = this.mat.uniforms;
    const e = cam.matrixWorld.elements;
    (u.uRight.value as THREE.Vector3).set(e[0], e[1], e[2]).normalize();
    (u.uUp.value as THREE.Vector3).set(e[4], e[5], e[6]).normalize();
    (u.uBack.value as THREE.Vector3).set(e[8], e[9], e[10]).normalize();
    (u.uCam.value as THREE.Vector3).setFromMatrixPosition(cam.matrixWorld);
    (u.uSunDir.value as THREE.Vector3).copy(sunDir).normalize();
    (u.uSun.value as THREE.Color).copy(sun.color).multiplyScalar(sun.intensity);
    (u.uSky.value as THREE.Color).copy(hemi.color).multiplyScalar(hemi.intensity);
    // after dark, street and shop lights keep the smoke readable
    const dark = 1 - THREE.MathUtils.clamp(sun.intensity / 1.5, 0, 1);
    (u.uSky.value as THREE.Color).add(NIGHT_GLOW.clone().multiplyScalar(TYRE_SMOKE.nightGlow * dark));
    (u.uGroundCol.value as THREE.Color).copy(hemi.groundColor).multiplyScalar(hemi.intensity);
    if (pt && pt.intensity > 0) { pt.getWorldPosition(u.uPtPos.value); (u.uPt.value as THREE.Color).copy(pt.color).multiplyScalar(pt.intensity * 0.12); }
    else (u.uPt.value as THREE.Color).setRGB(0, 0, 0);
    const back = u.uBack.value as THREE.Vector3, cp = u.uCam.value as THREE.Vector3;
    const ord = this.order; ord.length = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= this.life[i]) continue;
      const o = i * 3;
      // distance along the view direction (larger = further)
      this.depth[i] = -((this.P[o] - cp.x) * back.x + (this.P[o + 1] - cp.y) * back.y + (this.P[o + 2] - cp.z) * back.z);
      ord.push(i);
    }
    ord.sort((a, b) => this.depth[b] - this.depth[a]);
    for (let j = 0; j < ord.length; j++) {
      const i = ord[j];
      const t = this.age[i] / this.life[i];
      // fast early expansion that slows down, like a real plume
      const size = this.s0[i] + this.grow[i] * (1 - Math.exp(-this.age[i] * 0.9)) ;
      const fadeIn = Math.min(1, this.age[i] / 0.18);
      const alpha = this.a0[i] * fadeIn * Math.pow(1 - t, 1.6) / (1 + size * 0.12);
      this.iPos[j * 3] = this.P[i * 3]; this.iPos[j * 3 + 1] = this.P[i * 3 + 1]; this.iPos[j * 3 + 2] = this.P[i * 3 + 2];
      this.iData[j * 4] = size; this.iData[j * 4 + 1] = alpha; this.iData[j * 4 + 2] = this.rot[i]; this.iData[j * 4 + 3] = this.variant[i];
      this.iExtra[j * 2] = this.gy[i]; this.iExtra[j * 2 + 1] = this.tint[i];
    }
    this.geo.instanceCount = ord.length;
    (this.geo.getAttribute('iPos') as THREE.InstancedBufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('iData') as THREE.InstancedBufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('iExtra') as THREE.InstancedBufferAttribute).needsUpdate = true;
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
