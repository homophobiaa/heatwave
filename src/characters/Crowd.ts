import * as THREE from 'three';
import { buildBody, LODS, PIVOTS, PARENT, Part, bit, type Look } from './Body';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import type { RNG } from '../utils/math';

/**
 * Instanced pedestrian crowd with three levels of detail.
 *
 * Every LOD is one InstancedMesh of the full body (all outfits and hair styles); per instance the
 * vertex shader hides the parts that person isn't wearing, colours the slots (skin, clothes,
 * hair) and poses the skeleton procedurally from a gait phase, a gait speed and a pose id, so
 * walking, running, idling, phoning, texting, falling and lying people are all one draw call
 * per LOD (plus shadows). Detailed bodies are kept for the nearest people only.
 */

/** Fight: fists up; pass Fight + 0.9 * punch progress (0..1) to throw a right cross */
export enum Pose { None, PhoneCall, Texting, HandsOnHips, ArmsCrossed, Limp, Sunbathe, Fight }

const piv = PIVOTS.map((p) => `vec3(${p.map((v) => v.toFixed(4)).join(',')})`).join(',');
const par = PARENT.join(',');

const POSE_GLSL = /* glsl */ `
attribute vec3 aChar;
attribute vec4 iAnim;
attribute vec4 iColA;
attribute vec4 iColB;
uniform float uTime;
const vec3 PIV[15] = vec3[15](${piv});
const int PAR[15] = int[15](${par});
float cPh, cWalk, cRun, cLook, cSeed, cPunch; int cPose;
vec3 unpackRGB(float f) {
  float r = floor(f / 65536.0); float g = floor((f - r * 65536.0) / 256.0); float b = f - r * 65536.0 - g * 256.0;
  return vec3(r, g, b) / 255.0;
}
void charSetup() {
  cPh = iAnim.x; float g = iAnim.y; cWalk = clamp(g, 0.0, 1.0); cRun = clamp(g - 1.0, 0.0, 1.0);
  cPose = iAnim.z > 6.5 ? 7 : int(iAnim.z + 0.5); cPunch = clamp((iAnim.z - 7.0) / 0.9, 0.0, 1.0); cLook = iAnim.w; cSeed = fract(iColA.y * 0.000137 + iColB.x * 0.000291);
}
mat3 eul(vec3 e) {
  float cx = cos(e.x), sx = sin(e.x), cy = cos(e.y), sy = sin(e.y), cz = cos(e.z), sz = sin(e.z);
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
  mat3 ry = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  mat3 rz = mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
  return ry * rx * rz;
}
// arm/head pose for the held poses; w = 1 when the pose overrides that bone
vec4 poseEuler(int b) {
  float L = (b == 9 || b == 10 || b == 11) ? 1.0 : -1.0;
  if (cPose == 1) { // phone call, right hand at the ear
    if (b == 12) return vec4(-0.35, 0.25, -0.62, 1.0);
    if (b == 13) return vec4(-2.35, 0.0, 0.25, 1.0);
    if (b == 14) return vec4(0.0, -0.5, 0.0, 1.0);
    if (b == 2) return vec4(0.05, 0.0, -0.12, 1.0);
  } else if (cPose == 2) { // texting: both hands in front, head down
    if (b == 9 || b == 12) return vec4(-0.22, 0.0, -0.06 * L, 1.0);
    if (b == 10 || b == 13) return vec4(-1.25, 0.35 * L, 0.0, 1.0);
    if (b == 11 || b == 14) return vec4(-0.2, 0.0, 0.3 * L, 1.0);
    if (b == 2) return vec4(0.42, 0.0, 0.0, 1.0);
  } else if (cPose == 3) { // hands on hips
    if (b == 9 || b == 12) return vec4(0.25, 0.0, 0.62 * L, 1.0);
    if (b == 10 || b == 13) return vec4(-1.2, -0.9 * L, 0.0, 1.0);
    if (b == 11 || b == 14) return vec4(0.0, 0.0, -0.3 * L, 1.0);
  } else if (cPose == 4) { // arms crossed
    if (b == 9 || b == 12) return vec4(-0.18, 0.0, -0.08 * L, 1.0);
    if (b == 10 || b == 13) return vec4(-1.62, 1.05 * L, 0.0, 1.0);
  } else if (cPose == 5) { // knocked down: limbs go limp (cPh 0..1) and fling with the topple (cLook = spin)
    float lw = clamp(cPh, 0.0, 1.0), fl = cLook, af = abs(fl);
    if (b == 9 || b == 12) return vec4(0.4 * lw - 1.5 * fl, 0.0, (0.07 + 1.08 * lw + 0.35 * af) * L, 1.0);
    if (b == 10 || b == 13) return vec4(-0.2 - 0.15 * lw - 0.6 * af, 0.0, 0.0, 1.0);
    if (b == 3 || b == 6) return vec4(-0.08 * lw - 0.55 * fl, 0.0, (0.02 + 0.12 * lw) * L, 1.0);
    if (b == 4 || b == 7) return vec4(0.05 + 0.2 * lw + 0.8 * af, 0.0, 0.0, 1.0);
    if (b == 5 || b == 8) return vec4(0.25 * lw, 0.0, 0.0, 1.0);
    if (b == 1) return vec4(-0.1 * fl, 0.0, 0.0, 1.0);
    if (b == 2) return vec4(0.45 * fl, 0.5 * lw, 0.15 * lw, 1.0);
  } else if (cPose == 7) { // fighting: fists up, a right cross thrown through cPunch 0..1
    float k = smoothstep(0.15, 0.5, cPunch) * (1.0 - smoothstep(0.55, 0.95, cPunch));
    if (b == 1) return vec4(0.08 + 0.06 * k, -0.2 + 0.62 * k, 0.0, 1.0);
    if (b == 2) return vec4(0.06, 0.2 - 0.55 * k, 0.0, 1.0);
    if (b == 9) return vec4(-0.55, -0.45, 0.0, 1.0);
    if (b == 10) return vec4(-2.0, 0.0, 0.0, 1.0);
    if (b == 12) return vec4(mix(-0.45, -1.55, k), mix(0.5, -0.12, k), 0.0, 1.0);
    if (b == 13) return vec4(mix(-2.15, -0.08, k), 0.0, 0.0, 1.0);
    if (b == 11 || b == 14) return vec4(0.0, 0.0, 0.0, 1.0);
  } else if (cPose == 6) { // sunbathing on the back
    if (b == 9 || b == 12) return vec4(0.0, 0.0, 0.28 * L, 1.0);
    if (b == 10 || b == 13) return vec4(-0.1, 0.0, 0.0, 1.0);
    if (b == 3 || b == 6) return vec4(0.0, 0.0, 0.05 * L, 1.0);
    if (b == 2) return vec4(-0.15, 0.0, 0.0, 1.0);
  }
  return vec4(0.0);
}
vec3 boneEuler(int b) {
  float s = sin(cPh), c = cos(cPh);
  float idle = 1.0 - cWalk;
  float br = sin(uTime * 1.7 + cSeed * 40.0);
  float legA = 0.4 * cWalk + 0.42 * cRun;
  vec3 e = vec3(0.0);
  if (b == 0) e = vec3(0.05 * cRun, -s * 0.07 * cWalk, idle * 0.025 * sin(uTime * 0.3 + cSeed * 30.0));
  else if (b == 1) e = vec3(0.025 * cWalk + 0.17 * cRun + 0.01 * br * idle, s * 0.1 * cWalk, -idle * 0.02 * sin(uTime * 0.3 + cSeed * 30.0));
  else if (b == 2) e = vec3(-0.04 * cRun, -s * 0.07 * cWalk + cLook, 0.0);
  else if (b == 3 || b == 6) {
    float k = b == 3 ? -1.0 : 1.0;
    e = vec3(k * s * legA - 0.06 * cWalk - 0.22 * cRun, 0.0, (b == 3 ? 1.0 : -1.0) * (0.02 + idle * 0.02));
  } else if (b == 4 || b == 7) {
    float cc = b == 4 ? c : -c;
    e = vec3(0.04 + (0.6 * cWalk + 0.8 * cRun) * pow(max(cc, 0.0), 1.4) + 0.03 * cWalk + 0.2 * cRun, 0.0, 0.0);
  } else if (b == 5 || b == 8) {
    float k = b == 5 ? -1.0 : 1.0; float cc = b == 5 ? c : -c;
    float th = k * s * legA - 0.06 * cWalk - 0.22 * cRun, kn = 0.04 + (0.6 * cWalk + 0.8 * cRun) * pow(max(cc, 0.0), 1.4) + 0.03 * cWalk + 0.2 * cRun;
    e = vec3(-(th + kn) * 0.75 + 0.2 * max(0.0, k * s) * cWalk, 0.0, 0.0);
  } else if (b == 9 || b == 12) {
    float k = b == 9 ? 1.0 : -1.0;
    e = vec3(k * s * (0.32 * cWalk + 0.5 * cRun) + 0.03 * br * idle, 0.0, k * (0.07 + 0.12 * cRun));
  } else if (b == 10 || b == 13) {
    float k = b == 10 ? 1.0 : -1.0;
    e = vec3(-(0.16 + 0.1 * cWalk + 1.05 * cRun) - 0.2 * max(0.0, -k * s) * cWalk, 0.0, 0.0);
  } else if (b == 11 || b == 14) e = vec3(-0.1 * cWalk, 0.0, 0.0);
  vec4 p = poseEuler(b);
  return mix(e, p.xyz, p.w);
}
void charPose(inout vec3 p, inout vec3 n) {
  int part = int(aChar.z + 0.5);
  if (part > 0) {
    int m = int(iColB.z + 0.5);
    if (((m >> (part - 1)) & 1) == 0) { p = vec3(0.0, -50.0, 0.0); return; }
  }
  int j = int(aChar.x + 0.5);
  // fighting: fingers folded in towards the knuckles, so the hands read as fists
  if (cPose == 7 && (j == 11 || j == 14)) {
    vec3 q = p - PIV[j];
    if (q.y < -0.075) q.y = -0.075 + (q.y + 0.075) * 0.3;
    p = PIV[j] + q;
  }
  for (int k = 0; k < 4; k++) {
    if (j < 0) break;
    mat3 R = eul(boneEuler(j));
    p = PIV[j] + R * (p - PIV[j]);
    n = R * n;
    j = PAR[j];
  }
  p.y += (abs(sin(cPh)) - 0.6) * (0.035 * cWalk + 0.05 * cRun);
  float bld = iColB.w;
  p.x *= bld; p.z *= mix(1.0, bld, 0.8);
}
`;

function crowdMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBAL_UNIFORMS.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + POSE_GLSL)
      .replace('#include <beginnormal_vertex>', 'charSetup();\nvec3 charP = position; vec3 objectNormal = normal; charPose(charP, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = charP;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        { int slot = int(aChar.y + 0.5);
          vec3 sc = vec3(1.0);
          if (slot == 1) sc = unpackRGB(iColA.x); else if (slot == 2) sc = unpackRGB(iColA.y);
          else if (slot == 3) sc = unpackRGB(iColA.z); else if (slot == 4) sc = unpackRGB(iColA.w);
          else if (slot == 5) sc = unpackRGB(iColB.x); else if (slot == 6) sc = unpackRGB(iColB.y);
          vColor.rgb *= sc; }`);
  };
  mat.customProgramCacheKey = () => 'crowd';
  return mat;
}

function crowdDepthMaterial() {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBAL_UNIFORMS.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + POSE_GLSL)
      .replace('#include <begin_vertex>', 'charSetup();\nvec3 charP = position; vec3 charN = vec3(0.0, 0.0, 1.0); charPose(charP, charN);\nvec3 transformed = charP;');
  };
  mat.customProgramCacheKey = () => 'crowd-depth';
  return mat;
}

const packRGB = (hex: number) => {
  const c = new THREE.Color(hex); // linear
  return Math.round(c.r * 255) * 65536 + Math.round(c.g * 255) * 256 + Math.round(c.b * 255);
};

class LodMesh {
  mesh: THREE.InstancedMesh;
  anim: THREE.InstancedBufferAttribute; colA: THREE.InstancedBufferAttribute; colB: THREE.InstancedBufferAttribute;
  n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, depth: THREE.Material, public cap: number, shadow: boolean) {
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.colA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.colB = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    for (const a of [this.anim, this.colA, this.colB]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iAnim', this.anim); geo.setAttribute('iColA', this.colA); geo.setAttribute('iColB', this.colB);
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
}

export interface CrowdLook { a: [number, number, number, number]; b: [number, number, number, number]; height: number }

export class Crowd {
  group = new THREE.Group();
  lods: LodMesh[] = [];
  /** detail distances (m) and how many people may use the detailed body */
  nearDist = 22; midDist = 80; nearMax = 24;
  stats = [0, 0, 0];
  private tmp = new Float32Array(16);

  constructor(capacity: number) {
    const mat = crowdMaterial(), depth = crowdDepthMaterial();
    const caps = [64, 400, capacity];
    LODS.forEach((L, i) => {
      const lm = new LodMesh(buildBody(L), mat, depth, caps[i], i < 2);
      this.lods.push(lm);
      this.group.add(lm.mesh);
    });
  }

  setDetail(nearDist: number, nearMax: number, midDist: number) {
    this.nearDist = nearDist; this.nearMax = Math.min(nearMax, this.lods[0].cap); this.midDist = midDist;
  }

  /** triangles of one person at each LOD (all parts built, before masking) */
  get trianglesPerLod() { return this.lods.map((l) => (l.mesh.geometry.index!.count / 3) | 0); }

  begin() { for (const l of this.lods) l.n = 0; }

  /**
   * Add one person this frame. dist picks the LOD. ang = heading, tilt = backwards fall angle.
   */
  add(look: CrowdLook, dist: number, x: number, y: number, z: number, ang: number, tilt: number, phase: number, gait: number, pose: Pose, lookYaw = 0) {
    let li = dist < this.nearDist ? 0 : dist < this.midDist ? 1 : 2;
    if (li === 0 && this.lods[0].n >= this.nearMax) li = 1;
    if (li === 1 && this.lods[1].n >= this.lods[1].cap) li = 2;
    const L = this.lods[li];
    if (L.n >= L.cap) return;
    const i = L.n++;
    // matrix = T * Ry(ang) * Rx(-tilt) * S(height)
    const s = look.height, cy = Math.cos(ang), sy = Math.sin(ang), cx = Math.cos(-tilt), sx = Math.sin(-tilt);
    const m = this.tmp;
    m[0] = cy * s; m[1] = 0; m[2] = -sy * s; m[3] = 0;
    m[4] = sy * sx * s; m[5] = cx * s; m[6] = cy * sx * s; m[7] = 0;
    m[8] = sy * cx * s; m[9] = -sx * s; m[10] = cy * cx * s; m[11] = 0;
    m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
    (L.mesh.instanceMatrix.array as Float32Array).set(m, i * 16);
    const an = L.anim.array as Float32Array, ca = L.colA.array as Float32Array, cb = L.colB.array as Float32Array;
    an[i * 4] = phase; an[i * 4 + 1] = gait; an[i * 4 + 2] = pose; an[i * 4 + 3] = lookYaw;
    ca.set(look.a, i * 4); cb.set(look.b, i * 4);
  }

  end() {
    this.lods.forEach((L, i) => {
      L.mesh.count = L.n;
      this.stats[i] = L.n;
      if (L.n) {
        L.mesh.instanceMatrix.clearUpdateRanges(); L.mesh.instanceMatrix.addUpdateRange(0, L.n * 16); L.mesh.instanceMatrix.needsUpdate = true;
        for (const a of [L.anim, L.colA, L.colB]) { a.clearUpdateRanges(); a.addUpdateRange(0, L.n * 4); a.needsUpdate = true; }
      }
    });
  }
}

/** pack a Look for the crowd buffers */
export function packLook(l: Look): CrowdLook {
  return { a: [packRGB(l.skin), packRGB(l.top), packRGB(l.bottom), packRGB(l.shoes)], b: [packRGB(l.hair), packRGB(l.accent), l.mask, l.build], height: l.height };
}

export const SKIN_TONES = [0xf3d2b3, 0xe8b894, 0xd9a07a, 0xc68642, 0xa86b3c, 0x8d5524, 0x6b4226, 0x4a2c1d];
const HAIR = [0x1b120c, 0x2a1b10, 0x3b2616, 0x5a3a20, 0x8a5a2c, 0xc8a165, 0xe0c890, 0x2b2b2b, 0x9a9a9a];
const TOPS = [0xffffff, 0xff5c8a, 0x2ec4b6, 0xffbe3d, 0x6a5cff, 0xff7f50, 0x1d3557, 0xe9c46a, 0xf4a261, 0x90be6d, 0x151515, 0xf1faee, 0x7ad3ff, 0xc77dff, 0xe63946];
const BOTTOMS = [0x2b2f3a, 0x3d5a80, 0xe8e2d0, 0x151515, 0x8d99ae, 0xf5f0e6, 0x4a6fa5, 0x6b705c, 0xb08968, 0x22223b];
const SHOES = [0xf2f2f2, 0x151515, 0x8b5e3c, 0xd62828, 0x3a86ff, 0xe9c46a, 0x6c757d];
const SWIM = [0xff3d7f, 0x00b4d8, 0xffbe0b, 0x06d6a0, 0xff6b35, 0x8338ec, 0x111111, 0xffffff];

/** a random street or beach outfit: Vice City dresses for the heat and to be seen */
export function randomLook(r: RNG, beach = false): Look & { female: boolean } {
  const female = r.chance(0.5);
  const skin = r.pick(SKIN_TONES);
  let mask = bit(Part.Brows);
  let top = r.pick(TOPS), bottom = r.pick(BOTTOMS), accent = r.pick(TOPS);
  const hairC = r.chance(0.08) ? r.pick([0x9a9a9a, 0xd0d0d0]) : r.chance(0.18) ? r.pick([0xe8c98a, 0xf0dca8, 0xd9a35b]) : r.pick(HAIR);
  if (female) {
    mask |= bit(r.pick([Part.HairWavy, Part.HairWavy, Part.HairWavy, Part.HairLong, Part.HairPony, Part.HairPony, Part.HairBun, Part.HairCurly]));
  } else {
    const h = r.next();
    if (h < 0.42) mask |= bit(Part.HairShort); else if (h < 0.7) mask |= bit(Part.HairBuzz); else if (h < 0.85) mask |= bit(Part.HairCurly);
    if (r.chance(0.2)) mask |= bit(Part.Beard);
  }
  if (beach) {
    // swimwear: bikinis (sometimes mismatched), trunks, shirtless men
    const sw = r.pick(SWIM);
    if (female) {
      if (r.chance(0.8)) { mask |= bit(Part.Bikini); top = sw; bottom = r.chance(0.7) ? sw : r.pick(SWIM); }
      else { mask |= bit(Part.TorsoF); top = sw; bottom = sw; }
    } else { mask |= bit(Part.TorsoM) | bit(Part.Shorts); top = skin; bottom = sw; }
    if (r.chance(0.6)) mask |= bit(Part.Shades);
    if (r.chance(0.1)) mask |= bit(Part.Cap);
  } else if (female) {
    // Miami: plenty of skin. Swimsuits straight from the beach, bikini tops over cut-offs, crop tops, mini dresses
    const o = r.next();
    if (o < 0.22) {
      mask |= bit(Part.Bikini);
      top = r.pick(SWIM); bottom = r.chance(0.7) ? top : r.pick(SWIM);
      if (r.chance(0.3)) mask |= bit(Part.Skirt); // a sarong-style wrap
    } else if (o < 0.42) {
      mask |= bit(Part.Bikini) | bit(r.chance(0.65) ? Part.Shorts : Part.Skirt);
      top = r.pick(SWIM); bottom = r.chance(0.6) ? r.pick([0x4a6fa5, 0x3d5a80, 0xf5f0e6]) : r.pick(TOPS);
    } else if (o < 0.67) {
      mask |= bit(Part.CropTop) | bit(r.chance(0.6) ? Part.Shorts : Part.Skirt);
      top = r.pick([0xffffff, 0xff5c8a, 0xffbe3d, 0x151515, 0x7ad3ff, 0xc77dff, 0xe63946, 0x2ec4b6]);
      bottom = r.pick([0x4a6fa5, 0x3d5a80, 0xf5f0e6, 0x151515, 0xe8e2d0]);
    } else if (o < 0.87) {
      mask |= bit(Part.TorsoF) | bit(Part.Dress);
      top = r.pick([0xe63946, 0x151515, 0xffffff, 0xff5c8a, 0x2ec4b6, 0xffbe3d, 0xc77dff, 0x1d3557]);
      bottom = top;
    } else {
      mask |= bit(Part.TorsoF) | bit(r.chance(0.6) ? Part.Shorts : Part.Skirt);
    }
    if (r.chance(0.5)) mask |= bit(Part.Shades);
    if (r.chance(0.25)) mask |= bit(Part.Bag);
  } else {
    mask |= bit(Part.TorsoM);
    const t = r.next();
    if (t < 0.5) mask |= bit(Part.SleeveShort); else if (t < 0.6) mask |= bit(Part.SleeveLong);
    mask |= bit(r.next() < 0.5 ? Part.Shorts : Part.Trousers);
    // the Vice City look: a loud shirt open over a tee or a bare chest
    if (r.chance(0.28)) {
      mask |= bit(Part.OpenShirt);
      accent = r.pick([0xff5c8a, 0x2ec4b6, 0xffbe3d, 0x7ad3ff, 0xf1faee, 0xe9c46a, 0xc77dff]);
      if (r.chance(0.35)) top = skin;
    }
    if (r.chance(0.4)) mask |= bit(Part.Shades);
    if (r.chance(0.12)) mask |= bit(Part.Cap);
    if (r.chance(0.12)) mask |= bit(Part.Bag);
  }
  return {
    female, mask, skin, top, bottom, accent, hair: hairC,
    shoes: r.pick(SHOES),
    // mostly fit, some broader
    build: female ? r.range(0.95, 1.03) + (r.chance(0.1) ? 0.08 : 0) : r.range(0.97, 1.08) + (r.chance(0.12) ? 0.1 : 0),
    height: female ? r.range(0.94, 1.02) : r.range(0.99, 1.08),
  };
}
