// npm run assets:local [-- --scan]   (see docs/LOCAL_ASSETS.md)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { unpartition } from '@gltf-transform/functions';
import sharp from 'sharp';
import { ROOT, localDir, cache, save, io, decode, inspect, orientation, localRecipes } from './local_models.mjs';

const scanOnly = process.argv.includes('--scan');
const sizes = {
  pistol: [0.21, 0.14, 0.26, 0.87],
  smg: [0.525, 0.35, 0.55, 0.83],
  shotgun: [0.96, 0.385, 0.44, 0.87],
  rpg: [1.41, 0.475, 0.27, 0.71],
};
const props = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/props/props.json')));
const heights = { meter: 1.41, ac: 1, umbrella: 2.55, lounger: 0.85 };
const readCar = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/cars', id + '.json')));
const run = (exe, args) => {
  const result = spawnSync(exe, args, { cwd: ROOT, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(args.join(' ') + ' failed');
};
const axis = { '+y': '+Z', '-y': '-Z', '+z': '-Y', '-z': '+Y', '+x': '+X', '-x': '-X' };

function recipe(kind, id, file, report) {
  const { forward, up, evidence } = orientation(report, kind);
  console.log(kind, id, report.size, kind === 'props' ? 'Y up' : forward + ' ' + evidence);
  if (kind === 'cars') {
    const { dims } = readCar(id);
    return {
      id,
      file,
      front: axis[forward],
      up: axis[up],
      length: dims.length,
      credit: { name: path.basename(file), licence: 'local only' },
    };
  }
  if (kind === 'props') {
    const original = props[id];
    if (!original && !heights[id]) throw new Error('Unknown prop slot ' + id);
    const sizing = /^(cafe|picnic|buoy)/.test(id) ? { asIs: true } : { height: heights[id] ?? original.size[1] };
    return { name: id, file, ...sizing, tris: Math.max(original?.tris ?? 0, 1500), tex: 512 };
  }
  if (!Object.hasOwn(sizes, id)) throw new Error('Unknown weapon slot ' + id);
  const [length, gf, gu, muzzle] = sizes[id];
  const has = (re) => report.nodes.some((n) => !n.mesh && re.test(n.name));
  return {
    id,
    file,
    forward,
    up,
    length,
    tris: 10000,
    tex: 1024,
    ...(!has(/^(socket[_ .-]?)?(grip|hand[_ .-]?r|hold)$/i) ? { grip: [gf, gu] } : {}),
    ...(!has(/^(socket[_ .-]?)?(muzzle|flash|fx[_ .-]?origin)$/i) ? { muzzle } : {}),
  };
}

async function scan(kind) {
  const dir = path.join(cache, kind);
  const list = [];
  if (fs.existsSync(dir))
    for (const entry of fs.readdirSync(dir).sort()) {
      if (!/\.(gltf|glb)$/i.test(entry)) continue;
      const id = path.parse(entry).name.toLowerCase();
      if (!/^[a-z][a-z0-9_-]*$/.test(id) || list.some((r) => (r.id ?? r.name) === id))
        throw new Error('Invalid or duplicate slot ' + id);
      const file = path.relative(ROOT, path.join(dir, entry)).replaceAll('\\', '/');
      try {
        const doc = await decode(file),
          report = inspect(doc);
        report.orientation =
          kind === 'props' ? { up: '+y', forward: '+z', evidence: 'glTF convention' } : orientation(report, kind);
        save(path.join(localDir, 'reports', kind, id + '.json'), report);
        list.push(recipe(kind, id, file, report));
      } catch (e) {
        console.error(file, e.message);
        process.exitCode = 1;
      }
    }
  save(path.join(localDir, kind + '.generated.json'), list);
}

async function car(r) {
  const id = r.id;
  readCar(id); // only existing roster slots
  const doc = await decode(r.file);
  const root = doc.getRoot();
  // Blender reads an ordinary binary glTF even when the input uses Meshopt and WebP.
  for (const t of root.listTextures())
    if (t.getMimeType() === 'image/webp') {
      t.setImage(await sharp(t.getImage()).png().toBuffer())
        .setMimeType('image/png')
        .setURI('');
    }
  doc.disposeExtension('EXT_texture_webp');
  for (const m of root.listMaterials()) {
    const c = m.getExtras().classification;
    if (c) m.setExtras({ family: c.family ?? '', stand_in: c.stand_in ?? '', shader: c.shader ?? '' });
  }
  await doc.transform(unpartition());
  const stage = path.join(cache, 'staging');
  fs.mkdirSync(stage, { recursive: true });
  const source = path.join(stage, id + '.glb');
  await io.write(source, doc);
  save(path.join(stage, id + '.json'), { ...r, source });
  const blender = process.env.BLENDER;
  run(
    blender || process.env.PYTHON || 'python',
    blender
      ? [
          '--background',
          '--factory-startup',
          '--python-exit-code',
          '1',
          '--python',
          'scripts/build_vehicles.py',
          '--',
          '--local',
          id,
        ]
      : ['scripts/build_vehicles.py', '--local', id],
  );
  run(process.execPath, ['scripts/validate_vehicles.mjs', '--staged', id]);
  const out = path.join(ROOT, 'public/local/cars');
  fs.mkdirSync(out, { recursive: true });
  for (const ext of ['.glb', '.json']) fs.copyFileSync(path.join(stage, 'built', id + ext), path.join(out, id + ext));
}

for (const kind of ['weapons', 'props', 'cars']) {
  try {
    await scan(kind);
    if (scanOnly) continue;
    const entries = localRecipes(kind);
    if (kind === 'cars') {
      for (const r of entries) {
        try {
          await car(r);
        } catch (e) {
          console.error(r.id, e.message);
          process.exitCode = 1;
        }
      }
      save(
        path.join(ROOT, 'public/local/cars/index.json'),
        entries.map((r) => r.id).filter((id) => fs.existsSync(path.join(ROOT, 'public/local/cars', id + '.glb'))),
      );
    } else {
      if (entries.length) run(process.execPath, ['scripts/build_' + kind + '.mjs', '--local']);
      else save(path.join(ROOT, 'public/local', kind, kind + '.json'), {});
    }
  } catch (e) {
    console.error(kind, e.message);
    process.exitCode = 1;
  }
}
