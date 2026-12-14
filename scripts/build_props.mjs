/*
 * Street props from real 3D models (docs/ASSET_LIBRARY_PLAN.md, stage 1).
 *
 * Each recipe names a Poly Haven model (CC0). The script downloads its glTF and textures into
 * scripts/.cache/props/, keeps the wanted meshes, bakes their transforms, joins them into ONE mesh
 * with ONE material (so the game can instance it), simplifies it to a triangle budget, scales it to
 * a real size with its origin at the centre of its base, shrinks the textures to WebP and writes
 * public/props/<name>.glb plus public/props/props.json.
 *
 *     node scripts/build_props.mjs            # build everything
 *     node scripts/build_props.mjs hydrant    # build one
 *     node scripts/build_props.mjs --inspect fire_hydrant   # list a source's meshes and materials
 *
 * A recipe with `file` instead of `source` reads any local .glb/.gltf (keep files that are not
 * cleared for redistribution in scripts/.cache/ and out of Git).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { io, localRecipes, buildLocal } from './local_models.mjs';
import { dedup, flatten, join, weld, simplify, prune, textureCompress, transformMesh, getBounds, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '.cache', 'props');
const OUT = path.join(HERE, '..', 'public', 'props');
const UA = { 'User-Agent': 'heatwave-prop-builder' };
// recipes for models that must not be published: scripts/local/props.json (gitignored), built
// into public/local/props/ (gitignored), which the game reads after public/props/
const LOCAL_OUT = path.join(HERE, '..', 'public', 'local', 'props');

/**
 * name: what the game asks for. source: Poly Haven id. keep: only meshes/materials whose name
 * matches (drop: then leave out nodes matching this). rx: tip it over first (deg about X). height | length: target size (m). yaw: turn (deg) so +Z is the prop's front, as the
 * drawn version had it. tris, tex: budgets.
 */
const RECIPES = [
  { name: 'hydrant', source: 'fire_hydrant', keep: '^fire_hydrant$', height: 0.78, tris: 1400, tex: 512 },
  { name: 'bin', source: 'metal_trash_can', keep: '^metal_trash_can$', drop: 'lid', height: 0.95, tris: 1500, tex: 512 },
  { name: 'bench', source: 'painted_wooden_bench', height: 0.92, tris: 2600, tex: 512 },
  // stage 2: street clutter
  { name: 'trashbag', source: 'trashbag', height: 0.55, tris: 500, tex: 256 },
  { name: 'box', source: 'cardboard_box_01', height: 0.42, tris: 300, tex: 256 },
  { name: 'woodcrate', source: 'wooden_crate_02', length: 1.05, tris: 500, tex: 512 },
  { name: 'tyre', source: 'old_tyre', rx: 90, length: 0.68, tris: 600, tex: 256 },
  { name: 'barrel', source: 'Barrel_01', height: 0.9, tris: 600, tex: 512 },
  // stage 3: beach and cafe. `asIs` keeps the source's size and origin, so the parts of one
  // model (a table and its chairs have different materials) line up when placed at the same spot
  { name: 'cafetable', source: 'outdoor_table_chair_set_01', keep: '_table$', asIs: true, tris: 900, tex: 512 },
  { name: 'cafechairs', source: 'outdoor_table_chair_set_01', keepMat: '_chair$', asIs: true, tris: 3800, tex: 512 },
  { name: 'picnictop', source: 'wooden_picnic_table', keepMat: '_table$', asIs: true, tris: 1200, tex: 512 },
  { name: 'picnicbase', source: 'wooden_picnic_table', keepMat: '_bottom$', asIs: true, tris: 700, tex: 512 },
  { name: 'plasticchair', source: 'plastic_monobloc_chair_01', height: 0.8, tris: 700, tex: 256 },
  { name: 'lifebuoy', source: 'lifebuoy', length: 0.75, tris: 500, tex: 256 },
  { name: 'rocks', source: 'rock_09', length: 2.4, tris: 500, tex: 512 },
  { name: 'buoy', source: 'ocean_buoy', asIs: true, tris: 1900, tex: 512 },
  { name: 'utilitybox', source: 'utility_box_01', height: 1.35, tris: 700, tex: 512 },
];

async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

/** fetch a Poly Haven model's 1k glTF with its buffers and textures; returns the .gltf path */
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

async function build(io, r) {
  const src = r.file ? path.resolve(HERE, '..', r.file) : await fetchPolyHaven(r.source);
  if (r.local) return buildLocal({ ...r, file: src }, 'props');
  const doc = await io.read(src);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  // keep only the wanted meshes
  if (r.keep) {
    const re = new RegExp(r.keep, 'i');
    for (const n of root.listNodes()) {
      const m = n.getMesh();
      if (!m) continue;
      const names = [n.getName(), m.getName(), ...m.listPrimitives().map((p) => p.getMaterial()?.getName() ?? '')];
      if (!names.some((s) => re.test(s))) n.setMesh(null);
    }
  }
  if (r.keepMat) {
    const re = new RegExp(r.keepMat, 'i');
    for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (!re.test(p.getMaterial()?.getName() ?? '')) m.removePrimitive(p);
  }
  if (r.drop) {
    const re = new RegExp(r.drop, 'i');
    for (const n of root.listNodes()) if (n.getMesh() && re.test(n.getName())) n.setMesh(null);
  }
  await doc.transform(prune());
  const before = tris(doc);
  // bake every node's world transform into its vertices, then join into one mesh
  await doc.transform(dedup(), flatten());
  for (const n of root.listNodes()) {
    const m = n.getMesh();
    if (!m) continue;
    transformMesh(m, n.getWorldMatrix());
    n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  await doc.transform(prune(), join({ keepNamed: false }), weld());
  // simplify to the budget, allowing more error only if the gentle pass cannot get there
  for (const error of [0.02, 0.06, 0.15, 0.4]) {
    const now = tris(doc);
    if (now <= r.tris * 1.15) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, r.tris / now), error, lockBorder: false }), prune());
  }
  if (tris(doc) > r.tris * 2) throw new Error(`still ${tris(doc)} triangles for a budget of ${r.tris}: pick a simpler source`);
  // lay it down first if the recipe says so (rx: degrees about X)
  if (r.rx) {
    const a = (r.rx * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    for (const m of root.listMeshes()) transformMesh(m, [1, 0, 0, 0, 0, ca, sa, 0, 0, -sa, ca, 0, 0, 0, 0, 1]);
  }
  const meshes = root.listMeshes();
  const prims = meshes.flatMap((m) => m.listPrimitives());
  if (prims.length !== 1) console.warn(`  ! ${r.name}: ${prims.length} primitives (${[...new Set(prims.map((p) => p.getMaterial()?.getName()))].join(', ')}); the game uses the first. Narrow it with "keep".`);
  // real size, front along +Z, origin at the centre of the base
  const b = getBounds(scene);
  const size = [0, 1, 2].map((i) => b.max[i] - b.min[i]);
  const yaw = ((r.yaw ?? 0) * Math.PI) / 180, c = Math.cos(yaw), s = Math.sin(yaw);
  const k = r.asIs ? 1 : r.height ? r.height / size[1] : r.length / Math.max(size[0], size[2]);
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  // column-major: scale, yaw about Y, after moving the base centre to the origin
  const M = [k * c, 0, -k * s, 0, 0, k, 0, 0, k * s, 0, k * c, 0, 0, 0, 0, 1];
  if (!r.asIs) { M[12] = -(M[0] * cx + M[8] * cz); M[13] = -k * b.min[1]; M[14] = -(M[2] * cx + M[10] * cz); }
  for (const m of meshes) transformMesh(m, M);
  for (const n of root.listNodes()) if (n.getMesh()) n.setName(r.name);
  for (const m of meshes) m.setName(r.name);
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [r.tex, r.tex], quality: 82 }), unpartition(), prune());
  const dest = path.join(r.local ? LOCAL_OUT : OUT, r.name + '.glb');
  await io.write(dest, doc);
  const nb = getBounds(scene);
  const dims = [0, 1, 2].map((i) => +(nb.max[i] - nb.min[i]).toFixed(3));
  if (r.asIs) console.log(`           bounds x ${nb.min[0].toFixed(2)}..${nb.max[0].toFixed(2)}  y ${nb.min[1].toFixed(2)}..${nb.max[1].toFixed(2)}  z ${nb.min[2].toFixed(2)}..${nb.max[2].toFixed(2)}`);
  const info = { file: r.name + '.glb', tris: tris(doc), size: dims, bytes: fs.statSync(dest).size, source: r.file ? path.basename(r.file) : `polyhaven:${r.source}`, license: r.license ?? (r.local ? 'local, not for redistribution' : r.file ? 'see ASSET_CREDITS' : 'CC0 1.0') };
  console.log(`${r.name.padEnd(10)} ${String(before).padStart(7)} -> ${String(info.tris).padStart(5)} tris  ${dims.join(' x ')} m  ${(info.bytes / 1024).toFixed(0)} KB`);
  return info;
}

async function main() {
  await MeshoptSimplifier.ready;
  const args = process.argv.slice(2).filter(a => a !== '--local');
  if (args[0] === '--inspect') {
    const doc = await io.read(fs.existsSync(args[1]) ? args[1] : await fetchPolyHaven(args[1]));
    for (const n of doc.getRoot().listNodes()) {
      const m = n.getMesh();
      if (m) console.log(n.getName(), '|', m.listPrimitives().map((p) => `${p.getMaterial()?.getName()}:${(p.getIndices()?.getCount() ?? 0) / 3}`).join(', '), '| t', n.getTranslation().map((v) => v.toFixed(2)).join(','));
    }
    return;
  }
  const local = localRecipes('props');
  for (const [set, out] of [[RECIPES, OUT], [local, LOCAL_OUT]]) {
    if (!set.length || (set === RECIPES && process.argv.includes('--local'))) continue;
    fs.mkdirSync(out, { recursive: true });
    const manifestPath = path.join(out, 'props.json');
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
    if (set === local && !args.length) {
      for (const key of Object.keys(manifest)) if (!local.some(r => (r.id ?? r.name) === key)) delete manifest[key];
    }
    for (const r of set) {
      if (args.length && !args.includes(r.name)) continue;
      try { manifest[r.name] = await build(io, r); } catch (e) { process.exitCode = 1; console.error(`  x ${r.name}: ${e.message}`); }
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
  }
}

main();
