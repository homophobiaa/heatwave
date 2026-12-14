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
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, weld, simplify, prune, textureCompress, transformMesh, getBounds, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '.cache', 'props');
const OUT = path.join(HERE, '..', 'public', 'props');
const UA = { 'User-Agent': 'heatwave-prop-builder' };

/**
 * name: what the game asks for. source: Poly Haven id. keep: only meshes/materials whose name
 * matches (drop: then leave out nodes matching this). height | length: target size (m). yaw: turn (deg) so +Z is the prop's front, as the
 * drawn version had it. tris, tex: budgets.
 */
const RECIPES = [
  { name: 'hydrant', source: 'fire_hydrant', keep: '^fire_hydrant$', height: 0.78, tris: 1400, tex: 512 },
  { name: 'bin', source: 'metal_trash_can', keep: '^metal_trash_can$', drop: 'lid', height: 0.95, tris: 1500, tex: 512 },
  { name: 'bench', source: 'painted_wooden_bench', height: 0.92, tris: 2600, tex: 512 },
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
  await doc.transform(prune(), join({ keepNamed: false }), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, r.tris / Math.max(1, before)), error: 0.02, lockBorder: false }), prune());
  const meshes = root.listMeshes();
  const prims = meshes.flatMap((m) => m.listPrimitives());
  if (prims.length !== 1) console.warn(`  ! ${r.name}: ${prims.length} primitives (${[...new Set(prims.map((p) => p.getMaterial()?.getName()))].join(', ')}); the game uses the first. Narrow it with "keep".`);
  // real size, front along +Z, origin at the centre of the base
  const b = getBounds(scene);
  const size = [0, 1, 2].map((i) => b.max[i] - b.min[i]);
  const yaw = ((r.yaw ?? 0) * Math.PI) / 180, c = Math.cos(yaw), s = Math.sin(yaw);
  const k = r.height ? r.height / size[1] : r.length / Math.max(size[0], size[2]);
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  // column-major: scale, yaw about Y, after moving the base centre to the origin
  const M = [k * c, 0, -k * s, 0, 0, k, 0, 0, k * s, 0, k * c, 0, 0, 0, 0, 1];
  M[12] = -(M[0] * cx + M[8] * cz); M[13] = -k * b.min[1]; M[14] = -(M[2] * cx + M[10] * cz);
  for (const m of meshes) transformMesh(m, M);
  for (const n of root.listNodes()) if (n.getMesh()) n.setName(r.name);
  for (const m of meshes) m.setName(r.name);
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [r.tex, r.tex], quality: 82 }), unpartition(), prune());
  const dest = path.join(OUT, r.name + '.glb');
  await io.write(dest, doc);
  const nb = getBounds(scene);
  const dims = [0, 1, 2].map((i) => +(nb.max[i] - nb.min[i]).toFixed(3));
  const info = { file: r.name + '.glb', tris: tris(doc), size: dims, bytes: fs.statSync(dest).size, source: r.file ? path.basename(r.file) : `polyhaven:${r.source}`, license: r.license ?? (r.file ? 'see ASSET_CREDITS' : 'CC0 1.0') };
  console.log(`${r.name.padEnd(10)} ${String(before).padStart(7)} -> ${String(info.tris).padStart(5)} tris  ${dims.join(' x ')} m  ${(info.bytes / 1024).toFixed(0)} KB`);
  return info;
}

async function main() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  await MeshoptSimplifier.ready;
  const args = process.argv.slice(2);
  if (args[0] === '--inspect') {
    const doc = await io.read(await fetchPolyHaven(args[1]));
    for (const n of doc.getRoot().listNodes()) {
      const m = n.getMesh();
      if (m) console.log(n.getName(), '|', m.listPrimitives().map((p) => `${p.getMaterial()?.getName()}:${(p.getIndices()?.getCount() ?? 0) / 3}`).join(', '), '| t', n.getTranslation().map((v) => v.toFixed(2)).join(','));
    }
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const manifestPath = path.join(OUT, 'props.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  for (const r of RECIPES) {
    if (args.length && !args.includes(r.name)) continue;
    try { manifest[r.name] = await build(io, r); } catch (e) { console.error(`  x ${r.name}: ${e.message}`); }
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
}

main();
