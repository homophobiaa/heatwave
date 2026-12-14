/*
 * Hand-held weapons from real 3D models (docs/ASSET_LIBRARY_PLAN.md, stage 5).
 *
 * Takes any .glb/.gltf and writes a game-ready weapon in HAND SPACE: grip at the origin, barrel
 * along +Z, up = +Y, metres. Unlike props, the parts are NOT joined: every named component (body,
 * slide, trigger, magazine...) stays its own node with `extras.component`, so later work can
 * animate, hide or build levels of detail per component. A node called `mag` is what the left hand
 * carries during a reload.
 *
 *     node scripts/build_weapons.mjs                # build every recipe (committed + local)
 *     node scripts/build_weapons.mjs pistol         # build one
 *     node scripts/build_weapons.mjs --inspect path/to/model.glb   # list nodes, bounds, materials
 *
 * Committed recipes (RECIPES below) write public/weapons/. Recipes in scripts/local/weapons.json
 * (gitignored) write public/local/weapons/ (gitignored) and override the committed model of the
 * same id at run time. Use that file for anything that must not be published. See
 * docs/LOCAL_ASSETS.md.
 *
 * Recipe fields:
 *   id        pistol | smg | shotgun | rpg (the game's weapon id)
 *   source    Poly Haven id, or  file: path to a local .glb/.gltf (relative to the repo root)
 *   forward   the source axis the barrel points along: +x -x +y -y +z -z   (default +z)
 *   up        the source axis that is up                                   (default +y)
 *   parts     { component: regex } matched against node, mesh and material names; nodes matching
 *             none are dropped. Omitted: every mesh is kept, named after its node.
 *   mag       regex of the node to use as the reload prop (optional)
 *   length    size along the barrel in metres (omitted: source scale is kept)
 *   grip      [f, u]: where the hand holds it, as fractions of the gun's bounds along the barrel
 *             (0 rear .. 1 muzzle) and up (0 bottom .. 1 top). Becomes the origin.
 *   muzzle    u: height of the bore as a fraction of the bounds (the muzzle is at the front)
 *   tris, tex triangle budget for the whole gun, texture size
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { io, localRecipes, buildLocal } from './local_models.mjs';
import { flatten, weld, simplify, prune, textureCompress, transformMesh, getBounds, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CACHE = path.join(HERE, '.cache', 'props');
const UA = { 'User-Agent': 'heatwave-weapon-builder' };

const RECIPES = [
  {
    id: 'pistol', source: 'service_pistol', forward: '+x',
    parts: { body: 'pistol_a$', slide: 'slide_a$', hammer: 'hammer_a$', trigger: 'trigger_a$' },
    mag: 'magazine_loaded$', length: 0.21, grip: [0.14, 0.26], muzzle: 0.87, tris: 5000, tex: 1024,
  },
];

const AXES = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

async function fetchPolyHaven(id) {
  const dir = path.join(CACHE, id);
  const marker = path.join(dir, `${id}_1k.gltf`);
  if (fs.existsSync(marker)) return marker;
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA })).json();
  const g = files.gltf['1k'].gltf;
  for (const [rel, f] of Object.entries(g.include)) await download(f.url, path.join(dir, rel));
  await download(g.url, marker);
  return marker;
}

function tris(doc) {
  let n = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  return Math.round(n);
}

function namesOf(n) {
  const m = n.getMesh();
  return [n.getName(), m.getName(), ...m.listPrimitives().map((p) => p.getMaterial()?.getName() ?? '')];
}

/** bounds of a set of nodes */
function boundsOf(nodes) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const n of nodes) { const b = getBounds(n); for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], b.min[i]); max[i] = Math.max(max[i], b.max[i]); } }
  return { min, max };
}

async function build(io, r) {
  const src = r.file ? path.resolve(ROOT, r.file) : await fetchPolyHaven(r.source);
  if (r.local) return buildLocal({ ...r, file: src }, 'weapons');
  if (!fs.existsSync(src)) throw new Error(`source file not found: ${src}`);
  const doc = await io.read(src);
  const root = doc.getRoot();
  await doc.transform(flatten());
  // name the components, drop the rest
  const gun = [];
  let mag = null;
  const magRe = r.mag ? new RegExp(r.mag, 'i') : null;
  const parts = r.parts ? Object.entries(r.parts).map(([k, v]) => [k, new RegExp(v, 'i')]) : null;
  for (const n of root.listNodes()) {
    if (!n.getMesh()) continue;
    const names = namesOf(n);
    if (magRe && !mag && names.some((s) => magRe.test(s))) { mag = n; continue; }
    const hit = parts ? parts.find(([, re]) => names.some((s) => re.test(s))) : [n.getName() || 'body'];
    if (!hit) { n.setMesh(null); continue; }
    n.setExtras({ ...n.getExtras(), component: hit[0], sourceName: n.getName() });
    n.setName(hit[0]);
    gun.push(n);
  }
  if (!gun.length) throw new Error('no mesh matched "parts"; run --inspect on the source');
  if (mag) { mag.setExtras({ component: 'mag', sourceName: mag.getName() }); mag.setName('mag'); }
  const all = mag ? [...gun, mag] : gun;
  // bake world transforms into the vertices (each node gets its own mesh copy)
  for (const n of all) {
    const m = n.getMesh().clone();
    n.setMesh(m);
    transformMesh(m, n.getWorldMatrix());
    n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    m.setName(n.getName());
  }
  await doc.transform(prune());
  const before = tris(doc);
  await doc.transform(weld());
  for (const error of [0.005, 0.02, 0.06]) {
    const now = tris(doc);
    if (now <= r.tris * 1.1) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, r.tris / now), error, lockBorder: false }));
  }
  // source axes -> hand space (+Z barrel, +Y up, +X = up x forward)
  const f = AXES[r.forward ?? '+z'], u = AXES[r.up ?? '+y'];
  if (!f || !u || Math.abs(f[0] * u[0] + f[1] * u[1] + f[2] * u[2]) > 0) throw new Error('forward/up must be two different axes like "+x", "-z"');
  const rt = cross(u, f);
  const R = [rt[0], u[0], f[0], 0, rt[1], u[1], f[1], 0, rt[2], u[2], f[2], 0, 0, 0, 0, 1];
  for (const n of all) transformMesh(n.getMesh(), R);
  // size, then the grip to the origin
  let b = boundsOf(gun);
  const k = r.length ? r.length / (b.max[2] - b.min[2]) : 1;
  const [gf, gu] = r.grip ?? [0.15, 0.3];
  const ox = (b.min[0] + b.max[0]) / 2, oy = b.min[1] + (b.max[1] - b.min[1]) * gu, oz = b.min[2] + (b.max[2] - b.min[2]) * gf;
  for (const n of gun) transformMesh(n.getMesh(), [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -k * ox, -k * oy, -k * oz, 1]);
  if (mag) {
    // the magazine sits on its own centre: the hand that carries it is its origin
    const mb = getBounds(mag), c = [0, 1, 2].map((i) => (mb.min[i] + mb.max[i]) / 2);
    transformMesh(mag.getMesh(), [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -k * c[0], -k * c[1], -k * c[2], 1]);
  }
  b = boundsOf(gun);
  const muzzle = [0, +(b.min[1] + (b.max[1] - b.min[1]) * (r.muzzle ?? 0.8)).toFixed(4), +b.max[2].toFixed(4)];
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [r.tex ?? 1024, r.tex ?? 1024], quality: 85 }), unpartition(), prune());
  const outDir = path.join(ROOT, 'public', r.local ? 'local' : '', 'weapons');
  fs.mkdirSync(outDir, { recursive: true });
  const dest = path.join(outDir, r.id + '.glb');
  await io.write(dest, doc);
  const size = [0, 1, 2].map((i) => +(b.max[i] - b.min[i]).toFixed(3));
  const info = {
    file: r.id + '.glb', tris: tris(doc), size, muzzle, parts: gun.map((n) => n.getName()), mag: !!mag, bytes: fs.statSync(dest).size,
    source: r.file ? path.basename(r.file) : `polyhaven:${r.source}`, license: r.license ?? (r.file ? 'local, not for redistribution' : 'CC0 1.0'),
  };
  console.log(`${r.id.padEnd(8)} ${String(before).padStart(7)} -> ${String(info.tris).padStart(6)} tris  ${size.join(' x ')} m  muzzle ${muzzle.join(', ')}  parts ${info.parts.join(',')}${mag ? ' +mag' : ''}  ${(info.bytes / 1024).toFixed(0)} KB${r.local ? '  (local)' : ''}`);
  return info;
}

async function inspect(io, file) {
  const doc = await io.read(fs.existsSync(file) ? file : await fetchPolyHaven(file));
  await doc.transform(flatten());
  for (const n of doc.getRoot().listNodes()) {
    const m = n.getMesh();
    if (!m) continue;
    const b = getBounds(n);
    console.log(`${(n.getName() || '(unnamed)').padEnd(36)} ${m.listPrimitives().map((p) => `${p.getMaterial()?.getName()}:${(p.getIndices()?.getCount() ?? 0) / 3}`).join(', ')}`);
    console.log(`${''.padEnd(36)} x ${b.min[0].toFixed(3)}..${b.max[0].toFixed(3)}  y ${b.min[1].toFixed(3)}..${b.max[1].toFixed(3)}  z ${b.min[2].toFixed(3)}..${b.max[2].toFixed(3)}`);
  }
}

async function main() {
  await MeshoptSimplifier.ready;
  const args = process.argv.slice(2).filter(a => a !== '--local');
  if (args[0] === '--inspect') return inspect(io, args[1]);
  const local = localRecipes('weapons');
  for (const [set, dir] of [[RECIPES, 'weapons'], [local, path.join('local', 'weapons')]]) {
    if (!set.length || (set === RECIPES && process.argv.includes('--local'))) continue;
    const manifestPath = path.join(ROOT, 'public', dir, 'weapons.json');
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
    if (set === local && !args.length) {
      for (const key of Object.keys(manifest)) if (!local.some(r => (r.id ?? r.name) === key)) delete manifest[key];
    }
    for (const r of set) {
      if (args.length && !args.includes(r.id)) continue;
      try { manifest[r.id] = await build(io, r); } catch (e) { process.exitCode = 1; console.error(`  x ${r.id}: ${e.message}`); }
    }
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
  }
}

main();
