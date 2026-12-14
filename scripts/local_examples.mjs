// Optional original arcade skins and street furniture. Only writes missing local source files.
// Use named scene groups, a shared painted finish and explicit animation sockets.
import { Document } from '@gltf-transform/core';
import { BoxGeometry, Color, CylinderGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import fs from 'node:fs';
import path from 'node:path';
import { cache, io, localDir, save } from './local_models.mjs';

const ink = 0x171d29,
  slate = 0x343e4c,
  steel = 0x909da8,
  brass = 0xd89a52,
  ice = 0x67faff,
  coral = 0xe55039;
const pi = Math.PI;
let groups, active;
function part(name) {
  active = [];
  groups.set(name, active);
}
function add(g, c, x, y, z, rx = 0, ry = 0, rz = 0) {
  if (g.index) g = g.toNonIndexed();
  g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  const a = g.getAttribute('normal').clone(),
    tint = new Color(c);
  for (let i = 0; i < a.count; i++) a.setXYZ(i, tint.r, tint.g, tint.b);
  g.setAttribute('color', a);
  active.push(g);
}
function box(c, x, y, z, w, h, d, r = 0, a = 0) {
  add(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new BoxGeometry(w, h, d), c, x, y, z, a);
}
function band(c, y, z, r, d, rr = r) {
  add(new CylinderGeometry(rr, r, d, 24), c, 0, y, z, pi / 2);
}
function grip() {
  part('Handle');
  box(ink, 0, -0.013, 0, 0.039, 0.127, 0.056, 0.008, 0.18);
  for (let i = 0; i < 6; i++) box(slate, 0, -0.052 + i * 0.012, -0.007 + i * 0.002, 0.041, 0.005, 0.056, 0, 0.18);
}
function smg() {
  grip();
  part('Enamel');
  box(slate, 0, 0.064, 0.06, 0.062, 0.078, 0.28, 0.009);
  box(0x356475, 0, 0.073, 0.06, 0.066, 0.049, 0.246, 0.006);
  box(ink, 0, 0.043, 0.175, 0.057, 0.068, 0.084, 0.007);
  for (let i = 0; i < 7; i++) box(ink, 0, 0.073, 0.044 + 0.014 * i, 0.068, 0.026, 0.008, 0, -0.23);
  box(brass, 0, 0.052, 0.045, 0.067, 0.004, 0.18);
  part('Crown');
  box(ink, 0, 0.101, 0.042, 0.037, 0.012, 0.22, 0.004);
  for (let i = 0; i < 13; i++) box(steel, 0, 0.11, -0.048 + i * 0.015, 0.039, 0.006, 0.009);
  for (const s of [-1, 1]) {
    box(ink, 0.02 * s, 0.111, -0.062, 0.009, 0.022, 0.023);
    box(ice, 0.02 * s, 0.117, -0.074, 0.006, 0.004, 0.002);
    box(steel, 0.021 * s, 0.066, -0.129, 0.009, 0.015, 0.1);
  }
  box(ink, 0, 0.053, -0.177, 0.054, 0.084, 0.016, 0.006);
  part('Halo');
  band(ink, 0.07, 0.27, 0.024, 0.14);
  for (const z of [0.208, 0.221, 0.234, 0.316, 0.329]) band(z === 0.316 ? brass : slate, 0.07, z, 0.026, 0.007);
  part('Reload');
  box(ink, 0, -0.057, 0.111, 0.038, 0.171, 0.049, 0.003, -0.085);
  box(brass, 0, -0.137, 0.118, 0.043, 0.012, 0.056, 0.003);
}
function shotgun() {
  grip();
  part('Walnut');
  box(0x784138, 0, 0.015, -0.189, 0.048, 0.077, 0.32, 0.014, -0.12);
  box(ink, 0, 0, -0.35, 0.052, 0.096, 0.022, 0.009, -0.12);
  box(0xab6142, 0, 0.061, -0.205, 0.052, 0.026, 0.19, 0.01, -0.12);
  part('Casing');
  box(slate, 0, 0.055, 0.05, 0.058, 0.079, 0.195, 0.009);
  box(ink, 0, 0.091, 0.042, 0.041, 0.013, 0.21, 0.004);
  for (const s of [-1, 1]) {
    box(brass, s * 0.03, 0.059, 0.022, 0.003, 0.026, 0.113);
    box(slate, s * 0.031, 0.059, 0.022, 0.003, 0.022, 0.107);
    box(ice, s * 0.013, 0.098, -0.06, 0.006, 0.006, 0.008);
  }
  part('Spine');
  band(slate, 0.078, 0.363, 0.018, 0.472);
  band(ink, 0.042, 0.321, 0.015, 0.386);
  box(ink, 0, 0.095, 0.35, 0.012, 0.007, 0.475);
  for (const z of [0.151, 0.46, 0.509, 0.579]) band(steel, 0.078, z, 0.02, 0.012);
  box(coral, 0, 0.103, 0.58, 0.007, 0.01, 0.011);
  part('Fluting');
  box(0x8d4932, 0, 0.044, 0.301, 0.055, 0.055, 0.187, 0.009);
  for (let i = 0; i < 10; i++) box(0x462a24, 0, 0.043, 0.229 + 0.016 * i, 0.057, 0.044, 0.006);
}
function rpg() {
  grip();
  const y = 0.13;
  part('Ceramic');
  band(0x506355, y, -0.021, 0.052, 1.15);
  band(ink, y, -0.594, 0.082, 0.152, 0.052);
  band(slate, y, 0.522, 0.063, 0.116);
  box(slate, 0, 0.06, 0, 0.058, 0.071, 0.091, 0.009);
  box(ink, 0, 0.024, 0.26, 0.042, 0.107, 0.05, 0.009, 0.13);
  part('Bands');
  for (const z of [-0.57, -0.41, -0.25, -0.2, 0.03, 0.18, 0.36, 0.45, 0.56])
    band(z === 0.45 ? coral : ink, y, z, 0.059, 0.022);
  for (let i = 0; i < 10; i++) band(0x85604a, y, -0.39 + i * 0.018, 0.057, 0.014);
  for (const z of [0.317, 0.33, 0.343]) band(brass, y, z, 0.054, 0.006);
  part('Optics');
  box(slate, -0.064, 0.16, 0.012, 0.048, 0.052, 0.146, 0.008);
  box(0x218885, -0.064, 0.16, -0.062, 0.035, 0.034, 0.004, 0.002);
  box(ice, -0.064, 0.16, -0.065, 0.017, 0.002, 0.001);
  part('Beacon');
  band(0x92a176, y, 0.658, 0.046, 0.164, 0.003);
  band(brass, y, 0.598, 0.045, 0.014);
}
function meter() {
  part('Post');
  add(new CylinderGeometry(0.033, 0.039, 1.15, 12), slate, 0, 0.575, 0);
  for (const y of [0.04, 0.105, 1.065, 1.103]) add(new CylinderGeometry(0.045, 0.054, 0.04, 12), steel, 0, y, 0);
  part('Housing');
  box(0x366066, 0, 1.23, 0, 0.223, 0.275, 0.143, 0.032);
  band(steel, 1.302, 0, 0.108, 0.152);
  band(ink, 1.302, 0, 0.094, 0.156);
  for (const side of [-1, 1]) {
    box(0x9ec9ad, 0, 1.319, side * 0.08, 0.137, 0.052, 0.005);
    for (let i = 0; i < 7; i++) box(ink, -0.052 + i * 0.017, 1.332, side * 0.084, 0.004, 0.014, 0.003);
    box(coral, 0.031, 1.288, side * 0.083, 0.048, 0.017, 0.004);
    box(steel, 0, 1.166, side * 0.073, 0.103, 0.048, 0.008, 0.004);
    box(ink, 0, 1.17, side * 0.079, 0.065, 0.008, 0.005);
  }
}
function lounger() {
  part('Canvas');
  for (let i = 0; i < 11; i++) {
    const c = i % 2 ? 0xb5e7ee : 0xffffff;
    box(c, (i - 5) * 0.056, 0.311, 0.217, 0.056, 0.037, 1.39);
    box(c, (i - 5) * 0.056, 0.566, -0.716, 0.056, 0.037, 0.7, 0.0, 0.82);
  }
  part('Frame');
  for (const s of [-1, 1]) {
    box(steel, 0.33 * s, 0.307, 0.214, 0.037, 0.045, 1.47);
    box(steel, 0.33 * s, 0.566, -0.716, 0.037, 0.046, 0.747, 0, 0.82);
    for (const z of [-0.41, 0.7]) box(steel, 0.33 * s, 0.16, z, 0.037, 0.34, 0.044, 0, z * 0.4);
  }
  box(0xffffff, 0, 0.727, -0.795, 0.638, 0.105, 0.214, 0.032, 0.82);
}

async function example(kind, id, draw, tip) {
  const file = path.join(cache, kind, id + '.glb');
  if (fs.existsSync(file)) {
    console.log('Keeping', file);
    return;
  }
  const doc = new Document(),
    scene = doc.createScene(),
    root = doc.createNode('Arcade_' + id);
  scene.addChild(root);
  groups = new Map();
  draw();
  const buffer = doc.createBuffer();
  const finish = doc.createMaterial('Anodized').setRoughnessFactor(0.46).setMetallicFactor(0.38);
  const fabric = doc.createMaterial('Fabric').setRoughnessFactor(0.93).setMetallicFactor(0);
  if (tip) {
    root.addChild(doc.createNode('Socket_Grip'));
    root.addChild(doc.createNode('Socket_Muzzle').setTranslation(tip));
  }
  for (const [name, geos] of groups) {
    const g = mergeGeometries(geos),
      p = doc.createPrimitive().setMaterial(name === 'Canvas' ? fabric : finish);
    for (const [key, semantic] of [
      ['position', 'POSITION'],
      ['normal', 'NORMAL'],
      ['color', 'COLOR_0'],
    ])
      p.setAttribute(semantic, doc.createAccessor().setBuffer(buffer).setType('VEC3').setArray(g.getAttribute(key).array));
    root.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await io.write(file, doc);
}
await example('weapons', 'smg', smg, [0, 0.07, 0.34]);
await example('weapons', 'shotgun', shotgun, [0, 0.078, 0.599]);
await example('weapons', 'rpg', rpg, [0, 0.13, 0.74]);
await example('props', 'meter', meter);
await example('props', 'lounger', lounger);

// Optional online example. Preserve any user-authored prop overrides.
const overrides = path.join(localDir, 'props.json');
if (
  process.argv.includes('--polyhaven') &&
  !fs.existsSync(overrides) &&
  !fs.existsSync(path.join(cache, 'props/ac.glb')) &&
  !fs.existsSync(path.join(cache, 'props/ac.gltf'))
) {
  save(overrides, [
    {
      name: 'ac',
      source: 'exterior_aircon_unit',
      keep: '^exterior_aircon_unit$',
      height: 1,
      tris: 1400,
      tex: 512,
      license: 'CC0 1.0',
    },
  ]);
}
