import * as THREE from 'three';
import type { CarShape } from './CarModel';

/**
 * Liveries and carbon panels drawn in the paint shader from the car's own (rest) body space, so
 * they follow the bodywork on every car, generic or authored, without textures or UVs. Opening
 * panels carry an `aPivot` attribute (their hinge) so a stripe on an opened hood still lines up.
 */

/** livery names; index 0 is plain paint */
export const LIVERIES = ['None', 'Twin stripes', 'Offset stripe', 'Side stripe', 'Two-tone roof', 'Two-tone lower', 'Sunset fade', 'Race roundel', 'Hockey stick'];
/** carbon fibre panels: bit 1 hood, 2 roof, 4 boot or engine cover */
export const CARBON = [
  { name: 'None', m: 0 }, { name: 'Hood', m: 1 }, { name: 'Roof', m: 2 }, { name: 'Hood and roof', m: 3 }, { name: 'Hood, roof, boot', m: 7 },
];

export interface PaintUniforms {
  uSecond: { value: THREE.Color };
  uLivery: { value: number };
  uCarbon: { value: number };
  /** half length, half width, belt height, roof height */
  uDim: { value: THREE.Vector4 };
  /** hood and rear deck heights */
  uDeck: { value: THREE.Vector2 };
  /** windshield base z, windshield top z, roof rear z, cabin rear z */
  uCab: { value: THREE.Vector4 };
}

export function paintUniforms(S: CarShape): PaintUniforms {
  return {
    uSecond: { value: new THREE.Color(0xf4f4f2) },
    uLivery: { value: 0 },
    uCarbon: { value: 0 },
    uDim: { value: new THREE.Vector4(S.length / 2, S.width / 2, S.belt, S.roof) },
    uDeck: { value: new THREE.Vector2(S.hood, S.deck) },
    uCab: { value: new THREE.Vector4(S.cabinFront, S.cabinFront - S.windshield, S.cabinRear + S.fastback, S.cabinRear) },
  };
}

/** patch a MeshPhysicalMaterial to draw the livery and carbon from these uniforms */
export function patchPaint(m: THREE.MeshPhysicalMaterial, u: PaintUniforms) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aPivot;\nvarying vec3 vCarP;\nvarying vec3 vCarN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarP = position + aPivot;\nvCarN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uSecond; uniform float uLivery; uniform float uCarbon; uniform vec4 uDim; uniform vec4 uCab; uniform vec2 uDeck;
varying vec3 vCarP; varying vec3 vCarN;
float band(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
float carbonMask() {
  vec3 p = vCarP, n = normalize(vCarN);
  if (n.y < 0.3) return 0.0;
  float m = 0.0;
  if (mod(uCarbon, 2.0) >= 1.0 && p.z > uCab.x + 0.03 && p.y > uDeck.x - 0.12) m = 1.0;
  if (mod(floor(uCarbon / 2.0), 2.0) >= 1.0 && p.z < uCab.y + 0.06 && p.z > uCab.z - 0.06 && p.y > uDim.w - 0.14) m = 1.0;
  if (uCarbon >= 4.0 && p.z < uCab.w - 0.03 && p.y > uDeck.y - 0.12) m = 1.0;
  return m;
}
/** 0 = main paint, 1 = second colour, 2 = white (roundel number disc) */
vec2 livery() {
  vec3 p = vCarP, n = normalize(vCarN);
  float ax = abs(p.x), L = uLivery, k = 0.0;
  float side = smoothstep(0.45, 0.7, abs(n.x));
  if (L < 0.5) return vec2(0.0);
  if (L < 1.5) k = band(ax, 0.07, 0.25, 0.004) * (1.0 - side);
  else if (L < 2.5) k = band(p.x, 0.12, 0.42, 0.004) * (1.0 - side);
  else if (L < 3.5) { float y0 = uDim.z - 0.2 + p.z * 0.03; k = band(p.y, y0, y0 + 0.09, 0.004) * side * band(p.z, -uDim.x + 0.35, uDim.x - 0.3, 0.02); }
  else if (L < 4.5) k = smoothstep(uDim.z + 0.02, uDim.z + 0.05, p.y) * band(p.z, uCab.w - 0.2, uCab.x + 0.12, 0.01);
  else if (L < 5.5) k = 1.0 - smoothstep(uDim.z - 0.36, uDim.z - 0.33, p.y);
  else if (L < 6.5) { float t = clamp(0.5 - p.z / (2.0 * uDim.x) * 1.3, 0.0, 1.0); k = t * t * (3.0 - 2.0 * t); }
  else if (L < 7.5) {
    float d = length(vec2(p.z - (uCab.x + uCab.w) * 0.5 - 0.1, p.y - uDim.z + 0.36));
    float flank = smoothstep(0.25, 0.4, abs(n.x));
    float disc = 1.0 - smoothstep(0.235, 0.24, d), inner = 1.0 - smoothstep(0.17, 0.175, d);
    return vec2(disc * flank, inner * flank);
  } else {
    // a stripe along the flank that sweeps up the C-pillar
    float y0 = uDim.z - 0.16, zc = uCab.w + 0.45;
    float run = band(p.y, y0, y0 + 0.1, 0.004) * smoothstep(zc - 0.02, zc + 0.02, p.z) * band(p.z, 0.0, uDim.x - 0.4, 0.02);
    float up = band(p.z, zc, zc + 0.12, 0.004) * band(p.y, y0, uDim.w, 0.004);
    k = max(run, up) * side;
  }
  return vec2(k, 0.0);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec2 lv = livery();
diffuseColor.rgb = mix(diffuseColor.rgb, uSecond, lv.x);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93), lv.y);
float cfm = uCarbon > 0.5 ? carbonMask() : 0.0;
if (cfm > 0.0) {
  // 2x2 twill weave, 9 mm tows, with a sheen that shifts across the weave
  vec2 q = (abs(vCarN.y) > 0.6 ? vCarP.xz : vCarP.xy) / 0.009;
  vec2 c = floor(q);
  float dir = mod(c.x + floor((c.y + mod(c.x, 4.0)) / 2.0), 2.0);
  vec2 f = fract(q);
  float along = dir > 0.5 ? f.x : f.y;
  float tone = 0.05 + 0.05 * dir + 0.03 * sin(along * 3.14159);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(tone), cfm);
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, cfm);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.25, cfm);');
  };
  m.customProgramCacheKey = () => 'heatwave-paint';
}

/** give a panel's body geometry its hinge position, so the livery is drawn where the panel sits closed */
export function addPivot(g: THREE.BufferGeometry, pivot: THREE.Vector3) {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = pivot.x; a[i * 3 + 1] = pivot.y; a[i * 3 + 2] = pivot.z; }
  g.setAttribute('aPivot', new THREE.BufferAttribute(a, 3));
}
