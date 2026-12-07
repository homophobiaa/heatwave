import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { RNG } from '../utils/math';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { chunkedInstances, type InstSpec } from '../utils/chunked';

/** Canvas texture of a single palm frond (rib + leaflets) */
function frondTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 512;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 512);
  for (let i = 0; i < 70; i++) {
    const t = i / 70;
    const y = 10 + t * 490;
    const len = 58 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.05)) + 6;
    const shade = 90 + Math.floor(Math.random() * 50);
    g.strokeStyle = `rgb(${40 + Math.random() * 30},${shade + 30},${30 + Math.random() * 20})`;
    g.lineWidth = 3.2;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(64, y);
      g.quadraticCurveTo(64 + s * len * 0.5, y + 10, 64 + s * len, y + 26 + t * 10);
      g.stroke();
    }
  }
  g.strokeStyle = '#7a8a3a';
  g.lineWidth = 4;
  g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 512); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** builds a palm variant: trunk geometry & crown geometry, unit height ~ h */
function buildPalm(h: number, lean: number, nFronds: number, seed: number) {
  const rng = new RNG(seed);
  const trunk = new GeoBuilder();
  const crown = new GeoBuilder();
  const rings = 14, seg = 7;
  const curve = (t: number) => new THREE.Vector3(lean * h * t * t, h * t, 0);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const c = curve(t);
    const r = 0.26 * (1 - t * 0.35) + (i === 0 ? 0.08 : 0);
    const band = i % 2 === 0 ? 1 : 0.82;
    trunk.setColor(new THREE.Color(0.55 * band, 0.47 * band, 0.36 * band));
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      trunk.vert(c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r, Math.cos(a), 0, Math.sin(a), j / seg, t);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      trunk.quadIdx(a, a + seg + 1, a + seg + 2, a + 1);
    }
  const top = curve(1);
  // fronds: arched strips
  for (let f = 0; f < nFronds; f++) {
    const az = (f / nFronds) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const up = rng.range(0.15, 0.75);
    const len = rng.range(3.4, 4.6) * (h / 9 + 0.4);
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const segs = 4;
    const base = crown.count;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const horiz = len * t;
      const y = top.y + up * len * t - (t * t) * len * 0.75;
      const p = top.clone().addScaledVector(dir, horiz).setY(y);
      const w = 0.95 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08)) + 0.15;
      const droop = 0.25 * t;
      const n = new THREE.Vector3(0, 1, 0);
      crown.setColor(new THREE.Color(1, 1, 1));
      crown.vert(p.x - side.x * w, p.y - droop, p.z - side.z * w, n.x, n.y, n.z, 0, 1 - t);
      crown.vert(p.x, p.y + 0.05, p.z, n.x, n.y, n.z, 0.5, 1 - t);
      crown.vert(p.x + side.x * w, p.y - droop, p.z + side.z * w, n.x, n.y, n.z, 1, 1 - t);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 3;
      crown.quadIdx(a, a + 3, a + 4, a + 1);
      crown.quadIdx(a + 1, a + 4, a + 5, a + 2);
    }
  }
  // coconuts
  crown.setColor(new THREE.Color(0.35, 0.3, 0.12));
  const nut = new THREE.IcosahedronGeometry(0.16, 0);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    crown.geometry(nut, new THREE.Matrix4().makeTranslation(top.x + Math.cos(a) * 0.25, top.y - 0.25, top.z + Math.sin(a) * 0.25));
  }
  return { trunk: trunk.build(), crown: crown.build() };
}

function swayMaterial(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBAL_UNIFORMS.uTime;
    sh.uniforms.uWind = GLOBAL_UNIFORMS.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          float ph = ip.x * 0.13 + ip.z * 0.07;
          float k = max(transformed.y - 1.0, 0.0) / 10.0;
          float sw = sin(uTime * 1.3 + ph) * 0.5 + sin(uTime * 2.7 + ph * 1.7) * 0.25;
          transformed.x += sw * k * k * 0.6 * uWind;
          transformed.z += cos(uTime * 1.1 + ph) * k * k * 0.3 * uWind;
          float tip = max(length(transformed.xz) - 1.0, 0.0);
          transformed.y += sin(uTime * 3.0 + ph + tip) * tip * 0.04 * uWind;
        }`);
  };
  mat.customProgramCacheKey = () => 'sway';
}

export interface PalmSpot { x: number; z: number; s: number; lean?: number; y?: number }

export function createPalms(spots: PalmSpot[], density: number) {
  const group = new THREE.Group();
  const variants = [
    buildPalm(9, 0.08, 11, 1), buildPalm(11.5, 0.15, 12, 2), buildPalm(7.5, 0.35, 10, 3), buildPalm(13, 0.05, 13, 4),
  ];
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  swayMaterial(trunkMat);
  const crownMat = new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7, color: 0xd8ffb0 });
  swayMaterial(crownMat);
  const crownDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: crownMat.map, alphaTest: 0.45 });
  const rng = new RNG(77);
  const chosen = spots.filter(() => rng.next() < density);
  const byV: PalmSpot[][] = [[], [], [], []];
  chosen.forEach((s, i) => {
    let v = rng.int(0, 3);
    if ((s.lean ?? 0) > 0.2) v = 2;
    byV[v].push(s);
  });
  const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  byV.forEach((list, vi) => {
    if (!list.length) return;
    const specs = list.map((s) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, Math.PI * 2));
      const k = s.s * rng.range(0.85, 1.15);
      sc.set(k, k, k);
      p.set(s.x, s.y ?? 0, s.z);
      return { matrix: new THREE.Matrix4().compose(p, q, sc) };
    });
    group.add(chunkedInstances(variants[vi].trunk, trunkMat, specs, { maxDist: 1500 }));
    group.add(chunkedInstances(variants[vi].crown, crownMat, specs, { depthMat: crownDepth, maxDist: 1500 }));
  });
  return group;
}

export function createBushes(spots: { x: number; z: number; s: number }[], hedges: { x: number; z: number; ang: number; len: number }[]) {
  const group = new THREE.Group();
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute('position');
  const rng = new RNG(5);
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * rng.range(0.85, 1.1), Math.max(pos.getY(i) * 0.8, -0.3), pos.getZ(i) * rng.range(0.85, 1.1));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3f7a2a, roughness: 0.9, flatShading: true });
  // chunked and distance-culled (scaled by the preset's props distance): one mesh over the whole
  // map drew every bush and hedge, and cast every shadow, each frame
  const m = new THREE.Matrix4();
  const colors = [0x3f7a2a, 0x2f6b25, 0x5a8a2e, 0x8a3a6a, 0x2e5f2a];
  const bushes: InstSpec[] = spots.map((s) => ({
    matrix: new THREE.Matrix4().makeScale(s.s, s.s * 0.8, s.s).setPosition(s.x, s.s * 0.45, s.z),
    color: new THREE.Color(rng.pick(colors)),
  }));
  if (bushes.length) group.add(chunkedInstances(geo, mat, bushes, { chunk: 130, maxDist: 450 }));
  const hg = new THREE.BoxGeometry(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const hs: InstSpec[] = hedges.map((h) => ({
    matrix: m.clone().compose(new THREE.Vector3(h.x, 0.7, h.z), new THREE.Quaternion().setFromAxisAngle(up, h.ang), new THREE.Vector3(0.9, 1.4, h.len)),
  }));
  if (hs.length) group.add(chunkedInstances(hg, new THREE.MeshStandardMaterial({ color: 0x2f5f22, roughness: 0.95 }), hs, { chunk: 130, maxDist: 500 }));
  return group;
}
