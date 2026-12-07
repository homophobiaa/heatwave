import * as THREE from 'three';
import { NOISE_GLSL, GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { GROUND_UNIFORMS } from '../rendering/GroundTextures';
import { GRASS_CONFIG } from '../config';

/**
 * Grass blades around the camera. Three rings of blades (dense and fine near the camera,
 * sparser and clumped further out) sit on a world-fixed grid, so they never swim as the camera
 * moves. Where they may grow comes from a small top-down map rendered around the player now and
 * then: the terrain writes its height and how grassy it is, and every road, pavement, building
 * and prop drawn over it wipes that out, so blades never come through asphalt or floors.
 * Each blade takes its colour from the grass texture under it, sways in the wind, bends away
 * from the player and their car, and shrinks into the ground texture with distance.
 */

const MAP_N = 1024; // texels across the placement map

const BLADE_VS = /* glsl */ `
  attribute vec2 aCell;
  uniform vec3 uCam; uniform float uCell; uniform float uGridN; uniform float uInner; uniform float uOuter;
  uniform sampler2D uMap; uniform vec4 uMapRect; // x0, z0, size, unused
  uniform highp sampler2DArray uGroundC;
  uniform float uGroundOn;
  uniform vec4 uPush0; uniform vec4 uPush1; // xyz position, w radius
  uniform float uBladeH; uniform float uBladeW;
  // centroid: with MSAA a blade thinner than a pixel is shaded at the pixel centre, outside the
  // triangle, where plain interpolation extrapolates the colour far past its range (white sparkles)
  centroid varying vec3 vBladeCol; centroid varying float vTip; varying float vFade;
`;

function bladeGeometry(segs = 4) {
  // a tapered strip from root (y = 0) to tip (y = 1), x across the blade; the tip is a point
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w = (1 - t) * 0.5 + 0.02 * (1 - t);
    if (i === segs) { pos.push(0, 1, 0); break; }
    pos.push(-w, t, 0, w, t, 0);
  }
  for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  const last = (segs - 1) * 2;
  idx.push(last, last + 1, last + 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

interface Ring { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform>; n: number }

export class GrassField {
  group = new THREE.Group();
  private rings: Ring[] = [];
  private map: THREE.WebGLRenderTarget;
  private mapCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1200);
  private mapCenter = new THREE.Vector2(1e9, 1e9);
  private mapRect = new THREE.Vector4();
  private terrainMat: THREE.ShaderMaterial;
  private occMat: THREE.ShaderMaterial;
  private density = -1;
  private push0 = new THREE.Vector4(0, -100, 0, 0);
  private push1 = new THREE.Vector4(0, -100, 0, 0);
  dirty = true;

  constructor(private terrain: THREE.Mesh, private occluders: THREE.Object3D[]) {
    this.map = new THREE.WebGLRenderTarget(MAP_N, MAP_N, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    this.map.texture.generateMipmaps = false;
    this.mapCam.position.set(0, 600, 0);
    this.mapCam.lookAt(0, 0, 0);
    this.mapCam.up.set(0, 0, -1);
    // terrain: height and how grassy it is (no sand, no paving, above water)
    this.terrainMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `attribute vec3 aGround; varying vec3 vG; varying float vY;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; vG = aGround; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `varying vec3 vG; varying float vY;
        void main() {
          float g = (1.0 - smoothstep(0.2, 0.55, vG.x)) * (1.0 - smoothstep(0.3, 0.6, vG.y)) * smoothstep(0.0, 0.08, vG.z) * step(-0.1, vY);
          gl_FragColor = vec4(vY, g, 0.0, 1.0);
        }`,
    });
    // anything else drawn over the ground: its height, no grass
    this.occMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `varying float vY;
        void main() {
          vec4 p = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
          #endif
          vec4 w = modelMatrix * p; vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `varying float vY; void main() { gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }`,
      side: THREE.DoubleSide,
    });
    this.group.name = 'grass';
  }

  /** blades for a quality level (0 = none .. 1 = full) */
  setDensity(d: number) {
    if (d === this.density) return;
    this.density = d;
    for (const r of this.rings) { this.group.remove(r.mesh); r.mesh.geometry.dispose(); (r.mesh.material as THREE.Material).dispose(); }
    this.rings = [];
    if (d <= 0) return;
    const C = GRASS_CONFIG;
    let inner = 0;
    for (const ring of C.rings) {
      const outer = ring.radius * (0.55 + 0.45 * d);
      if (outer <= inner) break;
      const cell = ring.cell / Math.sqrt(Math.max(0.35, d));
      const n = Math.ceil((outer * 2) / cell);
      this.rings.push(this.makeRing(cell, n, inner, outer, ring.height, ring.width));
      inner = outer;
      if (d < 0.5 && this.rings.length >= 2) break;
    }
    for (const r of this.rings) this.group.add(r.mesh);
  }

  private makeRing(cell: number, n: number, inner: number, outer: number, bladeH: number, bladeW: number): Ring {
    const g = bladeGeometry(inner === 0 ? 4 : 3);
    const cells = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { cells[(j * n + i) * 2] = i; cells[(j * n + i) * 2 + 1] = j; }
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 2));
    g.instanceCount = n * n;
    const uniforms: Record<string, THREE.IUniform> = {
      uCam: { value: new THREE.Vector3() }, uCell: { value: cell }, uGridN: { value: n }, uInner: { value: inner }, uOuter: { value: outer },
      uMap: { value: this.map.texture }, uMapRect: { value: this.mapRect },
      uPush0: { value: this.push0 }, uPush1: { value: this.push1 },
      uBladeH: { value: bladeH }, uBladeW: { value: bladeW },
      uTime: GLOBAL_UNIFORMS.uTime, uWind: GLOBAL_UNIFORMS.uWind,
      uGroundC: GROUND_UNIFORMS.uGroundC, uGroundOn: GROUND_UNIFORMS.uGroundOn,
    };
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          ${BLADE_VS}
          uniform float uTime; uniform float uWind;
          ${NOISE_GLSL}`)
        .replace('#include <beginnormal_vertex>', `
          // ---- where this blade stands (a world-fixed grid cell around the camera) ----
          vec2 base = floor(uCam.xz / uCell) - floor(uGridN * 0.5);
          vec2 cellW = base + aCell;
          float h1 = hash12(cellW), h2 = hash12(cellW + 31.7), h3 = hash12(cellW + 71.3), h4 = hash12(cellW + 5.1);
          vec2 root = (cellW + vec2(h1, h2)) * uCell;
          float d = distance(root, uCam.xz);
          vec2 muv = (root - uMapRect.xy) / uMapRect.z;
          vec4 mp = texture2D(uMap, vec2(muv.x, 1.0 - muv.y));
          float inMap = step(0.0, muv.x) * step(muv.x, 1.0) * step(0.0, muv.y) * step(muv.y, 1.0);
          // patchy: thinner where the lawn is worn, in clumps, fading out at the ring's edge
          float worn = smoothstep(0.55, 0.8, fbm(root * 0.035 + 4.0));
          float clump = smoothstep(0.25, 0.75, vnoise(root * 0.45 + 3.0));
          float grow = mp.g * inMap * (1.0 - 0.8 * worn) * (0.45 + 0.75 * clump);
          float fadeOut = 1.0 - smoothstep(uOuter * 0.72, uOuter, d);
          float fadeIn = uInner > 0.0 ? smoothstep(uInner - uCell * 2.0, uInner, d) : 1.0;
          float keep = step(h4, grow) * fadeIn;
          float hgt = uBladeH * (0.55 + 0.8 * h3) * (0.6 + 0.5 * clump) * fadeOut * keep;
          vFade = fadeOut;
          vTip = position.y;
          // ---- shape: leaning, curving, swaying in the wind, bent away from the player and car ----
          float ang = h1 * 6.2832;
          vec2 dir = vec2(cos(ang), sin(ang));
          float t = position.y;
          float lean = (0.15 + 0.35 * h2) * t * t;
          float gust = vnoise(root * 0.08 + vec2(uTime * 0.35, uTime * 0.1));
          float sway = (0.18 + 0.4 * gust) * uWind * (sin(uTime * (1.6 + h3) + root.x * 0.7 + root.y * 0.5) * 0.5 + 0.6) * t * t;
          vec2 bend = dir * lean + vec2(0.8, 0.35) * sway;
          for (int k = 0; k < 2; k++) {
            vec4 P = k == 0 ? uPush0 : uPush1;
            vec2 away = root - P.xz;
            float pd = length(away);
            float f = (1.0 - smoothstep(P.w * 0.4, P.w, pd)) * step(abs(P.y - mp.r), 1.6);
            bend += (away / max(pd, 0.05)) * f * 1.2 * t;
          }
          float bl = length(bend);
          if (bl > 0.95 * t) bend *= 0.95 * t / bl; // a blade can lie flat, not stretch
          vec3 side = vec3(-dir.y, 0.0, dir.x);
          float w = uBladeW * (0.7 + 0.6 * h2) * (uCell > 0.15 ? uCell / 0.15 : 1.0);
          vec3 wp = vec3(root.x, mp.r - 50.0 * (1.0 - keep), root.y) + side * position.x * w * keep;
          wp.y += hgt * sqrt(max(0.0, t * t - dot(bend, bend) * 0.5 * t * t));
          wp.xz += bend * hgt;
          // colour: the lawn texture under the blade, darker at the root, sunlit and yellower at the tip
          vec3 gc = uGroundOn > 0.5 ? textureLod(uGroundC, vec3(root / 3.1, 0.0), 4.0).rgb : vec3(0.2, 0.33, 0.09);
          gc *= mix(vec3(0.9, 1.1, 0.8), vec3(1.02, 1.05, 0.85), h3);
          vBladeCol = mix(gc * 0.7, gc * vec3(1.1, 1.18, 0.95), t) * (0.85 + 0.3 * h4);
          vec3 objectNormal = normalize(vec3(0.0, 1.0, 0.0) + vec3(dir.x, 0.0, dir.y) * 0.15);
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(1.0, 0.0, 0.0);
          #endif`)
        .replace('#include <begin_vertex>', `vec3 transformed = wp;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          centroid varying vec3 vBladeCol; centroid varying float vTip; varying float vFade;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb = clamp(vBladeCol, 0.0, 1.0);`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          normal = normalize(vNormal); // both faces of a blade share the mostly-up normal`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // light passing through the thin tips
          totalEmissiveRadiance += clamp(vBladeCol, 0.0, 1.0) * 0.05 * clamp(vTip, 0.0, 1.0);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          // thin blades are often under a pixel: sun glints on them flicker as sparkles, so keep them matte
          // (the sky reflection too: blade normals point up, so far away the view grazes them and
          // Fresnel pushed it to near-white on single tip pixels)
          reflectedLight.directSpecular *= 0.0;
          reflectedLight.indirectSpecular *= 0.0;`);
    };
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return { mesh, uniforms, n };
  }

  /** re-render the placement map round (x, z) */
  private renderMap(renderer: THREE.WebGLRenderer, x: number, z: number) {
    const S = GRASS_CONFIG.mapSize, half = S / 2, texel = S / MAP_N;
    const cx = Math.round(x / texel) * texel, cz = Math.round(z / texel) * texel;
    this.mapCenter.set(cx, cz);
    this.mapRect.set(cx - half, cz - half, S, 0);
    const cam = this.mapCam;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
    cam.position.set(cx, 600, cz);
    cam.lookAt(cx, 0, cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear, prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.map);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.clear(true, true, false);
    const swap = (o: THREE.Object3D, m: THREE.Material) => {
      const saved: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
      o.traverse((c) => { const mm = c as THREE.Mesh; if (mm.isMesh && mm.visible) { saved.push([mm, mm.material]); mm.material = m; } });
      return saved;
    };
    const restore = (s: [THREE.Mesh, THREE.Material | THREE.Material[]][]) => { for (const [m, mat] of s) m.material = mat; };
    let s = swap(this.terrain, this.terrainMat);
    renderer.render(this.terrain, cam);
    restore(s);
    for (const o of this.occluders) {
      s = swap(o, this.occMat);
      renderer.render(o, cam);
      restore(s);
    }
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevClear, prevA);
    renderer.autoClear = prevAuto;
    renderer.shadowMap.autoUpdate = prevShadow;
  }

  /** follow the camera; push0/push1 bend blades away (player, car); radius 0 to skip */
  update(renderer: THREE.WebGLRenderer, cam: THREE.Vector3, push0?: THREE.Vector3, r0 = 0, push1?: THREE.Vector3, r1 = 0) {
    if (!this.rings.length) return;
    const S = GRASS_CONFIG.mapSize;
    if (this.dirty || Math.abs(cam.x - this.mapCenter.x) > S * 0.18 || Math.abs(cam.z - this.mapCenter.y) > S * 0.18) {
      this.dirty = false;
      this.renderMap(renderer, cam.x, cam.z);
    }
    for (const r of this.rings) r.uniforms.uCam.value.copy(cam);
    if (push0) this.push0.set(push0.x, push0.y, push0.z, r0); else this.push0.w = 0;
    if (push1) this.push1.set(push1.x, push1.y, push1.z, r1); else this.push1.w = 0;
  }

  /** blades drawn (for stats) */
  get count() { return this.rings.reduce((a, r) => a + r.n * r.n, 0); }
}
