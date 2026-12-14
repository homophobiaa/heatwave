// Shared by the local scanner and the three offline builders. No network access.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, getBounds, prune, simplify, textureCompress, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { Matrix4, Vector3 } from 'three';
import { bakePose } from './local_pose.mjs';
import sharp from 'sharp';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const localDir = path.join(ROOT, 'scripts/local');
export const cache = path.join(ROOT, 'scripts/.cache/local');
export const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);

export function save(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}
export function localRecipes(kind) {
  const key = kind === 'props' ? 'name' : 'id';
  const read = (suffix) => {
    const file = path.join(localDir, kind + suffix + '.json');
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : [];
  };
  const map = new Map();
  for (const r of [...read('.generated'), ...read('')]) {
    const id = r[key];
    if (!/^[a-z][a-z0-9_-]*$/.test(id ?? '')) throw new Error('Bad local asset ID: ' + id);
    map.set(id, { ...map.get(id), ...r, local: true });
  }
  return [...map.values()];
}

export async function decode(file) {
  const doc = await io.read(path.resolve(ROOT, file));
  doc.disposeExtension('EXT_meshopt_compression');
  await doc.transform(dequantize());
  const root = doc.getRoot(),
    scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error('No scene in ' + file);
  for (const s of root.listScenes()) if (s !== scene) s.dispose();
  await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }));
  return doc;
}

const axes = ['x', 'y', 'z'];
const vec = (a) => {
  if (!/^[+-][xyz]$/i.test(a)) throw new Error('Invalid axis ' + a);
  return new Vector3().setComponent(axes.indexOf(a[1].toLowerCase()), a[0] === '-' ? -1 : 1);
};
const dims = (b) => b.max.map((v, i) => v - b.min[i]);
const round = (a) => a.map((x) => +x.toFixed(5));
const point = (n) => new Vector3(...n.getWorldTranslation());
const markers = {
  grip: /^(?:socket[_ .-]?)?(?:grip|hand[_ .-]?r|hold)$/i,
  muzzle: /^(?:socket[_ .-]?)?(?:muzzle|flash|fx[_ .-]?origin)$/i,
  front: /head.?light|head.?lamp|bonnet|^front$|wheel[_ .-]?(lf|rf|fr|fl)\b/i,
  rear: /tail.?light|brake.?light|^boot$|^rear$|wheel[_ .-]?(lr|rr|rl)\b/i,
};
function marker(nodes, key) {
  return nodes.find((n) => markers[key].test(n.getName()) && !n.getMesh());
}

export function inspect(doc) {
  const root = doc.getRoot(),
    scene = root.listScenes()[0],
    nodes = [];
  scene.traverse((n) => nodes.push(n));
  const bounds = getBounds(scene),
    size = dims(bounds);
  if (!size.every(Number.isFinite) || Math.max(...size) <= 0) throw new Error('Empty or invalid bounds');
  const materials = root.listMaterials(),
    images = root.listTextures();
  return {
    bounds,
    size: round(size),
    nodes: nodes.map((n) => ({
      name: n.getName(),
      matrix: n.getMatrix(),
      parent: nodes.indexOf(n.getParentNode()),
      origin: round(n.getWorldTranslation()),
      mesh: n.getMesh()?.getName(),
      bounds: n.getMesh() ? getBounds(n) : undefined,
      materials: n
        .getMesh()
        ?.listPrimitives()
        .map((p) => materials.indexOf(p.getMaterial())),
      joints: n
        .getSkin()
        ?.listJoints()
        .map((j) => nodes.indexOf(j)),
      component: n.getExtras().component,
      attachment: /attach|socket|pivot|hinge|seat|grip|muzzle|dummy/i.test(n.getName()) || undefined,
    })),
    materials: materials.map((m) => ({
      name: m.getName(),
      classification: m.getExtras().classification,
      alpha: m.getAlphaMode(),
      shader: m.getExtras().shader_name,
      fallback: m.getExtras().texture_fallback,
      baseColor: m.getBaseColorFactor(),
      emission: m.getEmissiveFactor(),
      textures: Object.fromEntries(
        ['BaseColor', 'Normal', 'Emissive', 'Occlusion', 'MetallicRoughness'].flatMap((k) => {
          const t = m['get' + k + 'Texture']();
          return t ? [[k, images.indexOf(t)]] : [];
        }),
      ),
    })),
    images: images.map((t) => ({ name: t.getName(), uri: t.getURI(), type: t.getMimeType(), size: t.getSize() })),
  };
}

// glTF is Y-up. Override the heading sign when there is actual evidence for it.
export function orientation(report, kind) {
  const { size, bounds, nodes } = report;
  const centre = size.map((v, i) => bounds.min[i] + v / 2);
  const at = (key) =>
    nodes
      .filter((n) => markers[key].test(n.name))
      .map((n) => (n.bounds ? n.bounds.min.map((v, i) => (v + n.bounds.max[i]) / 2) : n.origin));
  let vertical = 1,
    up = '+y';
  if (kind === 'cars') {
    // A coplanar set of wheel centres also identifies tipped or upside-down exports.
    const wheels = nodes
      .filter((n) => /^(wheel|tyre|tire)[_. -]?(lf|fl|fr|rf|lr|rl|rr|[0-3])$/i.test(n.name))
      .map((n) => (n.bounds ? n.bounds.min.map((v, k) => (v + n.bounds.max[k]) / 2) : n.origin));
    if (wheels.length === 4) {
      const spans = axes.map((_, k) => Math.max(...wheels.map((p) => p[k])) - Math.min(...wheels.map((p) => p[k])));
      if (spans.filter((v, k) => v > 0.4 * size[k]).length === 2) {
        vertical = spans.indexOf(Math.min(...spans));
        up = (wheels[0][vertical] < centre[vertical] ? '+' : '-') + axes[vertical];
      }
    }
  }
  const horizontal = [0, 1, 2].filter((k) => k !== vertical);
  let i = horizontal.reduce((a, b) => (size[a] > size[b] ? a : b)),
    sign = 1,
    evidence = 'longest horizontal axis (sign uncertain)';
  const heads = at(kind === 'cars' ? 'front' : 'muzzle'),
    tails = at(kind === 'cars' ? 'rear' : 'grip');
  const mean = (a, k) => (a.length ? a.reduce((s, p) => s + p[k], 0) / a.length : centre[k]);
  const delta = [0, 1, 2].map((k) => mean(heads, k) - mean(tails, k));
  const direction = horizontal.reduce((a, b) => (Math.abs(delta[a]) > Math.abs(delta[b]) ? a : b));
  if (Math.abs(delta[direction]) > size[i] * 0.1) {
    i = direction;
    sign = Math.sign(delta[i]);
    evidence = 'named markers';
  }
  return { forward: (sign < 0 ? '-' : '+') + axes[i], up, evidence };
}

function count(doc) {
  let n = 0;
  doc
    .getRoot()
    .listScenes()[0]
    .traverse((node) => {
      for (const p of node.getMesh()?.listPrimitives() ?? [])
        n += (p.getIndices() ?? p.getAttribute('POSITION')).getCount() / 3;
    });
  return Math.round(n);
}

export async function buildLocal(r, kind) {
  const weapon = kind === 'weapons',
    id = weapon ? r.id : r.name;
  const doc = await decode(r.file),
    root = doc.getRoot(),
    scene = root.listScenes()[0];
  if (root.listSkins().length) bakePose(doc);
  const nodes = root.listNodes(),
    mag = r.mag ? new RegExp(r.mag, 'i') : null;
  const parts = Object.entries(r.parts ?? {}).map(([k, v]) => [k, new RegExp(v, 'i')]);
  let reload;
  for (const n of nodes) {
    const m = n.getMesh();
    if (!m) continue;
    const names = [n.getName(), m.getName(), ...m.listPrimitives().map((p) => p.getMaterial()?.getName() ?? '')];
    const hit = (rx) => names.some((s) => rx.test(s));
    const component = parts.find(([, rx]) => hit(rx))?.[0] ?? n.getExtras().component ?? n.getName();
    const isReload = weapon && !reload && (mag ? hit(mag) : /^(mag|reload|magazine)([_. -]loaded)?$/i.test(n.getName()));
    if (isReload) reload = n;
    else if (
      (parts.length && !parts.some(([, rx]) => hit(rx))) ||
      (r.keep && !hit(new RegExp(r.keep, 'i'))) ||
      (r.drop && new RegExp(r.drop, 'i').test(n.getName()))
    ) {
      n.setMesh(null);
      continue;
    }
    n.setExtras({
      ...n.getExtras(),
      sourceName: n.getName(),
      component: component || m.getName() || id,
      ...(isReload ? { reload: true } : {}),
    });
  }
  if (r.keepMat)
    for (const m of root.listMeshes())
      for (const p of m.listPrimitives())
        if (!new RegExp(r.keepMat, 'i').test(p.getMaterial()?.getName() ?? '')) m.removePrimitive(p);
  const budget = r.tris ?? (weapon ? 10000 : 1800),
    tex = r.tex ?? (weapon ? 1024 : 512);
  await doc.transform(prune({ keepLeaves: true }), weld());
  for (const error of [0.005, 0.02, 0.06, 0.15]) {
    const tris = count(doc);
    if (tris <= budget * 1.1) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: budget / tris, error }));
  }
  const tris = count(doc);
  if (!tris || tris > budget * 2) throw new Error('Invalid triangle count ' + tris + ' for budget ' + budget);
  const f = vec(r.forward ?? '+z'),
    u = vec(r.up ?? '+y');
  if (f.dot(u)) throw new Error('Forward and up axes must be perpendicular');
  const orient = new Matrix4().makeBasis(new Vector3().crossVectors(u, f), u, f).transpose();
  orient
    .premultiply(new Matrix4().makeRotationX(((r.rx ?? 0) * Math.PI) / 180))
    .premultiply(new Matrix4().makeRotationY(((r.yaw ?? 0) * Math.PI) / 180));
  const wrapper = doc.createNode('Heatwave_' + id).setMatrix(orient.toArray());
  for (const child of scene.listChildren()) wrapper.addChild(child);
  scene.addChild(wrapper);
  const b = getBounds(scene),
    d = dims(b);
  const scale = r.asIs ? 1 : r.height ? r.height / d[1] : r.length ? r.length / (weapon ? d[2] : Math.max(d[0], d[2])) : 1;
  if (!Number.isFinite(scale) || scale <= 0 || !d.every(Number.isFinite)) throw new Error('Invalid size or target scale');
  const grip = marker(nodes, 'grip'),
    fx = marker(nodes, 'muzzle');
  const [gf, gu] = r.grip ?? [0.15, 0.3];
  const origin = new Vector3(
    b.min[0] + d[0] / 2,
    b.min[1] + (weapon ? gu : 0) * d[1],
    b.min[2] + (weapon ? gf : 0.5) * d[2],
  );
  if (weapon && grip && !r.grip) origin.copy(point(grip));
  if (r.asIs) origin.set(0, 0, 0);
  wrapper.setScale([scale, scale, scale]).setTranslation(origin.multiplyScalar(-scale).toArray());
  const bounds = getBounds(scene),
    size = round(dims(bounds));
  const muzzle =
    weapon && fx && r.muzzle == null
      ? round(fx.getWorldTranslation())
      : round([0, bounds.min[1] + size[1] * (r.muzzle ?? 0.8), bounds.max[2]]);
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [tex, tex], quality: 85 }),
    unpartition(),
  );
  const file = id + '.glb',
    dest = path.join(ROOT, 'public/local', kind, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await io.write(dest, doc);
  console.log(id, tris, 'tris', size, 'm (local)');
  return {
    file,
    tris,
    size,
    bounds,
    bytes: fs.statSync(dest).size,
    source: path.basename(r.file),
    license: r.license ?? 'local only',
    ...(weapon
      ? { muzzle, mag: !!reload, parts: nodes.filter((n) => n.getMesh()).map((n) => n.getExtras().component) }
      : {}),
  };
}
