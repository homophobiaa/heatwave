import * as THREE from 'three';
import { GROUND_UNIFORMS, loadGroundTextures } from './GroundTextures';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createSky, SKY_UNIFORMS } from './Sky';
import { WATER_UNIFORMS } from '../world/Terrain';
import { GLOBAL_UNIFORMS } from './shaderChunks';
import { QUALITY_PRESETS, type Quality, type QualitySpec } from '../config';

export type TimeOfDay = 'afternoon' | 'golden' | 'sunset' | 'night';
export const TIMES: TimeOfDay[] = ['golden', 'sunset', 'night', 'afternoon'];

interface Look {
  sunEl: number; sunAz: number; sunColor: number; sunI: number;
  top: number; horizon: number; bottom: number; glow: number;
  hemiSky: number; hemiGround: number; hemiI: number;
  fog: number; fogD: number; exposure: number; night: number;
  cloudLit: number; cloudShade: number; cover: number; envI: number;
  shallow: number; deep: number; waterLight: number;
}

const LOOKS: Record<TimeOfDay, Look> = {
  afternoon: { sunEl: 42, sunAz: 150, sunColor: 0xfff0dc, sunI: 4.0, top: 0x1d5fd0, horizon: 0xbfdcf0, bottom: 0x9bb0c0, glow: 0.5, hemiSky: 0x9cc8ff, hemiGround: 0x8a7a60, hemiI: 0.9, fog: 0xc4dced, fogD: 0.0003, exposure: 1.0, night: 0, cloudLit: 0xffffff, cloudShade: 0xb8c6d8, cover: 0.42, envI: 1.0, shallow: 0x1fd6c6, deep: 0x0a4f8f, waterLight: 1 },
  golden: { sunEl: 13, sunAz: 62, sunColor: 0xffb070, sunI: 4.8, top: 0x1f56c4, horizon: 0xffb48a, bottom: 0xa48a8a, glow: 1.0, hemiSky: 0x88a8f0, hemiGround: 0x9a6f55, hemiI: 0.72, fog: 0xe9b9a6, fogD: 0.00036, exposure: 1.0, night: 0, cloudLit: 0xffd2b0, cloudShade: 0x9a8aa8, cover: 0.46, envI: 0.7, shallow: 0x22d2c0, deep: 0x0b4c88, waterLight: 1 },
  sunset: { sunEl: 2.5, sunAz: 80, sunColor: 0xff7a3d, sunI: 3.4, top: 0x2b3a8a, horizon: 0xff8a6a, bottom: 0x6a4a6a, glow: 1.4, hemiSky: 0x8a80c8, hemiGround: 0x7a4a50, hemiI: 0.75, fog: 0xe2948a, fogD: 0.00045, exposure: 1.05, night: 0.35, cloudLit: 0xff9a78, cloudShade: 0x6a5088, cover: 0.5, envI: 0.75, shallow: 0x1aa8a8, deep: 0x123a70, waterLight: 0.75 },
  night: { sunEl: -12, sunAz: 112, sunColor: 0x8ea8ff, sunI: 0.0, top: 0x030817, horizon: 0x1c2450, bottom: 0x090a14, glow: 0.0, hemiSky: 0x4a5c9a, hemiGround: 0x2a2030, hemiI: 1.0, fog: 0x232646, fogD: 0.00055, exposure: 1.35, night: 1, cloudLit: 0x2a2f55, cloudShade: 0x10132a, cover: 0.35, envI: 0.35, shallow: 0x0d4f58, deep: 0x041528, waterLight: 0.25 },
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.32 },
    uSat: { value: 1.18 },
    uTime: { value: 0 },
    uAberration: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uSat; uniform float uTime; uniform float uAberration;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      float ab = uAberration * dot(d, d);
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + d * ab).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - d * ab).b;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      // split tone: teal shadows, warm highlights
      float lt = l / (l + 1.0);
      c *= mix(vec3(0.94, 1.0, 1.04), vec3(1.05, 1.0, 0.94), smoothstep(0.1, 0.6, lt));
      float v = 1.0 - uVignette * smoothstep(0.25, 0.85, length(d * vec2(1.25, 1.0)));
      c *= v;
      c += (h(vUv * 1000.0 + uTime) - 0.5) * 0.012 * (1.0 - lt);
      gl_FragColor = vec4(c, 1.0);
      // the last pass: tone mapping and the output colour space here save a separate full-screen pass
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

export class Environment {
  sun = new THREE.DirectionalLight(0xffffff, 3);
  hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  sky = createSky();
  fog = new THREE.FogExp2(0xffffff, 0.0005);
  composer!: EffectComposer;
  bloom!: UnrealBloomPass;
  grade = new ShaderPass(GradeShader);
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envRT: THREE.WebGLRenderTarget | null = null;
  time: TimeOfDay = 'golden';
  private cur!: Look;
  private target!: Look;
  private envDirty = true;
  private envTimer = 0;
  quality: Quality = 'high';
  shadowRange = 110;

  constructor(readonly renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    scene.add(this.sun, this.sun.target, this.hemi, this.sky);
    scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const envSky = createSky();
    envSky.material = (this.sky.material as THREE.ShaderMaterial).clone();
    (envSky.material as THREE.ShaderMaterial).uniforms = SKY_UNIFORMS as any;
    envSky.scale.setScalar(0.01);
    this.envScene.add(envSky);
    // fake ground in env so reflections aren't all sky
    const g = new THREE.Mesh(new THREE.CircleGeometry(40, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a4038 }));
    g.position.y = -2;
    this.envScene.add(g);
    this.cur = { ...LOOKS.golden };
    this.target = LOOKS.golden;
    this.setupComposer();
    this.applyLook(this.cur);
  }

  setupComposer() {
    const q = this.spec;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const samples = Math.min(q.msaa, this.renderer.capabilities.maxSamples ?? 4);
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32 * (q.bloomStrength ?? 1), 0.55, 0.92);
    this.bloom.enabled = q.bloom;
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
  }

  /** player's render-scale override (0 = the preset's pixel ratio); shown by the perf overlay */
  renderScale = 0;
  /** the resolved graphics settings in use (a preset, or a preset with the player's overrides) */
  spec: QualitySpec = { ...QUALITY_PRESETS.high };
  /** exposure multiplier from the brightness setting */
  brightness = 1;
  /** chromatic aberration at speed */
  speedFx = true;

  /** apply a graphics preset; `spec` carries the player's individual overrides (default: the pure preset) */
  setQuality(q: Quality, spec: QualitySpec = { ...QUALITY_PRESETS[q] }) {
    this.quality = q;
    const p = (this.spec = spec);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * p.pixelRatio);
    this.sun.castShadow = p.shadows;
    this.renderer.shadowMap.enabled = p.shadows;
    this.sun.shadow.mapSize.set(p.shadowSize, p.shadowSize);
    this.sun.shadow.map?.dispose();
    (this.sun.shadow as any).map = null;
    this.shadowRange = p.shadowRange;
    const cam = this.sun.shadow.camera;
    cam.left = -p.shadowRange; cam.right = p.shadowRange; cam.top = p.shadowRange; cam.bottom = -p.shadowRange;
    cam.near = 1; cam.far = 1400;
    cam.updateProjectionMatrix();
    GROUND_UNIFORMS.uGroundDetail.value = p.groundDetail;
    loadGroundTextures(p.groundTex, Math.min(16, this.renderer.capabilities.getMaxAnisotropy()));
    this.camera.far = p.drawDistance + 1000;
    this.camera.updateProjectionMatrix();
    this.composer?.dispose();
    this.setupComposer();
    this.resize();
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  /** re-apply the current look (after a brightness change) */
  refreshLook() { this.applyLook(this.cur); }

  /** live bloom strength without rebuilding the composer */
  setBloom(on: boolean, strength: number) {
    this.spec.bloom = on; this.spec.bloomStrength = strength;
    this.bloom.enabled = on;
    this.bloom.strength = 0.32 * strength;
  }

  setTime(t: TimeOfDay, instant = false) {
    this.time = t;
    this.target = LOOKS[t];
    if (instant) { this.cur = { ...LOOKS[t] }; this.applyLook(this.cur); this.envDirty = true; }
  }

  private applyLook(L: Look) {
    const el = THREE.MathUtils.degToRad(L.sunEl), az = THREE.MathUtils.degToRad(L.sunAz);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    // sun direction: az measured from +z towards +x
    SKY_UNIFORMS.uSunDir.value.copy(dir);
    GLOBAL_UNIFORMS.uSunDir.value.copy(dir);
    SKY_UNIFORMS.uSunColor.value.set(L.sunColor);
    SKY_UNIFORMS.uSkyTop.value.set(L.top);
    SKY_UNIFORMS.uSkyHorizon.value.set(L.horizon);
    SKY_UNIFORMS.uSkyBottom.value.set(L.bottom);
    SKY_UNIFORMS.uSunGlow.value = L.glow;
    SKY_UNIFORMS.uCloudLit.value.set(L.cloudLit);
    SKY_UNIFORMS.uCloudShade.value.set(L.cloudShade);
    SKY_UNIFORMS.uCloudCover.value = L.cover;
    SKY_UNIFORMS.uStars.value = L.night;
    GLOBAL_UNIFORMS.uNight.value = L.night;
    this.sun.color.set(L.sunColor);
    this.sun.intensity = Math.max(0, L.sunI) * THREE.MathUtils.smoothstep(L.sunEl, -2, 4) + (L.night > 0.9 ? 0.25 : 0);
    if (L.night > 0.9) this.sun.color.set(0x7088cc);
    this.hemi.color.set(L.hemiSky);
    this.hemi.groundColor.set(L.hemiGround);
    this.hemi.intensity = L.hemiI;
    this.fog.color.set(L.fog);
    this.fog.density = L.fogD;
    WATER_UNIFORMS.uFogColor.value.set(L.fog);
    WATER_UNIFORMS.uFogDensity.value = L.fogD;
    WATER_UNIFORMS.uShallow.value.set(L.shallow);
    WATER_UNIFORMS.uDeep.value.set(L.deep);
    WATER_UNIFORMS.uWaterLight.value = L.waterLight;
    this.renderer.toneMappingExposure = L.exposure * this.brightness;
    this.scene.environmentIntensity = L.envI;
    this.lightDir.copy(L.sunEl > 0 ? dir : new THREE.Vector3(-0.4, 0.6, -0.5).normalize());
  }
  lightDir = new THREE.Vector3();

  update(dt: number, focus: THREE.Vector3, speed: number) {
    // blend looks
    const k = 1 - Math.exp(-dt * 1.2);
    let changed = false;
    const c = this.cur as any, t = this.target as any;
    const tmpA = new THREE.Color(), tmpB = new THREE.Color();
    for (const key in t) {
      const tv = t[key];
      const isColor = typeof tv === 'number' && ['sunColor', 'top', 'horizon', 'bottom', 'hemiSky', 'hemiGround', 'fog', 'cloudLit', 'cloudShade', 'shallow', 'deep'].includes(key);
      if (isColor) {
        if (c[key] !== tv) {
          tmpA.set(c[key]); tmpB.set(tv);
          tmpA.lerp(tmpB, Math.max(k, 0.02));
          const hx = tmpA.getHex();
          c[key] = hx === c[key] ? tv : hx;
          changed = true;
        }
      } else if (Math.abs(c[key] - tv) > 1e-4) {
        c[key] += (tv - c[key]) * k;
        if (Math.abs(c[key] - tv) < 1e-3) c[key] = tv;
        changed = true;
      }
    }
    if (changed) { this.applyLook(this.cur); this.envDirty = true; }
    // shadow follows focus, texel snapped
    const range = this.shadowRange;
    const center = focus.clone();
    const ld = this.lightDir;
    this.sun.position.copy(center).addScaledVector(ld, 600);
    this.sun.target.position.copy(center);
    if (this.sun.castShadow) {
      const texel = (range * 2) / this.sun.shadow.mapSize.x;
      const m = new THREE.Matrix4().lookAt(this.sun.position, this.sun.target.position, new THREE.Vector3(0, 1, 0));
      const inv = m.clone().invert();
      const p = center.clone().applyMatrix4(inv);
      p.x = Math.round(p.x / texel) * texel; p.y = Math.round(p.y / texel) * texel;
      const snapped = p.applyMatrix4(m);
      this.sun.target.position.copy(snapped);
      this.sun.position.copy(snapped).addScaledVector(ld, 600);
    }
    this.sky.position.copy(this.camera.position);
    // env map refresh (throttled)
    this.envTimer -= dt;
    if (this.spec.reflections === false) { if (this.scene.environment) { this.scene.environment = null; this.envRT?.dispose(); this.envRT = null; } this.envDirty = true; }
    else if (this.envDirty && this.envTimer <= 0) {
      this.envTimer = 0.5;
      this.envDirty = false;
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
      this.scene.environment = rt.texture;
      this.envRT?.dispose();
      this.envRT = rt;
    }
    (this.grade.uniforms as any).uTime.value += dt;
    (this.grade.uniforms as any).uAberration.value = this.speedFx ? Math.min(1, Math.max(0, (speed - 45) / 40)) * 0.06 : 0;
  }

  render() {
    this.composer.render();
  }
}
