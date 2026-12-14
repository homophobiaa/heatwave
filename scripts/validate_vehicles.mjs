// Checks every baked car in public/cars (see scripts/build_vehicles.py): node scripts/validate_vehicles.mjs [id ...]
// Exits non-zero when a car breaks a rule the game relies on (scale, origin, wheels, layers, budgets).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const DIR = args[0] === '--staged' ? join(root, 'scripts/.cache/local/staging/built')
  : join(root, args[0] === '--local' ? 'public/local/cars' : 'public/cars');
if (['--staged','--local'].includes(args[0])) args.shift();
const LAYERS = ['body', 'glass', 'trim', 'chrome', 'lights'];
const MAX_TRIS = [300000, 45000, 9000];
const MAX_BYTES = 9e6;

function readGlb(path) {
  const b = readFileSync(path);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const jl = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
  const bin = b.subarray(20 + jl + 8);
  const acc = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], off = v.byteOffset + (a.byteOffset ?? 0);
    const T = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
    const stride = v.byteStride ?? n * T.BYTES_PER_ELEMENT;
    const out = new Float64Array(a.count * n);
    const dv = new DataView(bin.buffer, bin.byteOffset + off);
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    for (let i2 = 0; i2 < a.count; i2++) for (let k = 0; k < n; k++) out[i2 * n + k] = dv[get](i2 * stride + k * T.BYTES_PER_ELEMENT, true);
    return { data: out, n, count: a.count };
  };
  const meshes = {};
  for (const m of json.meshes) {
    const p = m.primitives[0];
    meshes[m.name] = { pos: acc(p.attributes.POSITION), nor: acc(p.attributes.NORMAL), col: acc(p.attributes.COLOR_0), idx: acc(p.indices) };
  }
  return meshes;
}

function bbox(pos) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.data.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos.data[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  return { lo, hi };
}

function check(id) {
  const errs = [], warns = [];
  const must = (ok, msg) => { if (!ok) errs.push(msg); };
  const should = (ok, msg) => { if (!ok) warns.push(msg); };
  const man = JSON.parse(readFileSync(join(DIR, id + '.json'), 'utf8'));
  const glbPath = join(DIR, id + '.glb');
  const M = readGlb(glbPath);
  const d = man.dims, bytes = statSync(glbPath).size;
  const near = (a, b, tol) => Math.abs(a - b) <= tol;

  // scale and proportions of a road car
  must(d.length > 3 && d.length < 7.2, `length ${d.length} m`);
  must(d.width > 1.5 && d.width < 2.6, `width ${d.width} m`);
  must(d.roof > 1.0 && d.roof < 3.0, `height ${d.roof} m`);
  must(d.wheelR > 0.26 && d.wheelR < 0.46, `wheel radius ${d.wheelR} m`);
  must(d.frontAxle > 0.8 && d.rearAxle < -0.8, `axles ${d.frontAxle} / ${d.rearAxle}`);
  must(d.frontAxle < d.length / 2 - d.wheelR * 0.6 && -d.rearAxle < d.length / 2 - d.wheelR * 0.6, 'a wheel sticks out past a bumper');
  should(Math.max(d.trackFront, d.trackRear) + Math.min(d.tyreWidth, d.tyreWidthRear) <= d.width + 0.08, `wheels wider than the body (track ${d.trackFront}/${d.trackRear}, width ${d.width})`);
  must(d.cabinFront > d.cabinRear && d.belt < d.roof && d.sill < d.belt, 'cabin outline is inconsistent');

  for (let l = 0; l < 3; l++) {
    for (const k of l === 2 ? ['body', 'wheel'] : [...LAYERS.filter((x) => x !== 'chrome'), 'wheel']) must(!!M[`${k}_lod${l}`], `missing ${k}_lod${l}`);
    must(man.trisTotal[l] <= MAX_TRIS[l], `lod ${l} has ${man.trisTotal[l]} triangles (limit ${MAX_TRIS[l]})`);
  }
  must(man.trisTotal[0] > man.trisTotal[1] && man.trisTotal[1] > man.trisTotal[2], 'levels of detail do not get lighter');
  should(bytes <= MAX_BYTES, `file is ${(bytes / 1e6).toFixed(1)} MB`);

  if (man.local) {
    for (const axle of ['front','rear']) {
      const centres = ['L','R'].map(side => man.wheelCentres?.[axle + side]);
      must(centres.every(c => c?.length === 3 && c.every(Number.isFinite)), 'missing wheel centres');
      if (centres.every(Boolean)) {
        const [left,right] = centres;
        must(near(left[2], right[2], 0.06) && near(left[1], right[1], 0.03), axle + ' wheel pair misaligned');
      }
    }
    must(man.id === id && !!man.lamps?.head && !!man.lamps?.tail, 'invalid local id or missing lamp positions');
  }

  // origin: on the ground, under the body centre
  // (the mid level is the whole closed car: up close, opening panels are meshes of their own)
  if (M.body_lod1) {
    const b = bbox(M.body_lod1.pos);
    // the length may include an unpainted lip, so the paint can stop a little short of either end
    must(b.hi[2] <= d.length / 2 + 0.01 && b.lo[2] >= -d.length / 2 - 0.01 && b.hi[2] - b.lo[2] > d.length - 0.2, `body is not centred along z (${b.lo[2].toFixed(3)}..${b.hi[2].toFixed(3)})`);
    must(Math.abs(b.lo[0] + b.hi[0]) < 0.2, `body is off centre in x by ${((b.lo[0] + b.hi[0]) / 2).toFixed(3)}`);
    // (the lowest paint: a lifted pickup on plastic bumpers and arches starts over half a metre up)
    must(b.lo[1] > 0.04 && b.lo[1] < 0.6, `ground clearance ${b.lo[1].toFixed(3)} m`);
  }
  // wheel: centred, axle along x, its radius the manifest's (so it sits on the ground)
  for (let l = 0; l < 3; l++) {
    const w = M[`wheel_lod${l}`];
    if (!w) continue;
    const b = bbox(w.pos), ext = b.hi.map((v, k) => v - b.lo[k]);
    must(ext[0] < ext[1] * 0.8 && near(ext[1], ext[2], 0.03), `wheel lod ${l} is not a wheel about the x axis (${ext.map((v) => v.toFixed(2))})`);
    must(near(ext[1] / 2, l === 2 ? d.wheelR : d.wheelRFront, 0.03) || near(ext[1] / 2, d.wheelRRear, 0.03), `wheel lod ${l} radius ${(ext[1] / 2).toFixed(3)} vs ${d.wheelR}`);
    must(Math.abs(b.lo[1] + b.hi[1]) < 0.02 && Math.abs(b.lo[2] + b.hi[2]) < 0.02, `wheel lod ${l} is not centred`);
  }
  // data sanity and lamps
  for (const [name, m] of Object.entries(M)) {
    let bad = 0;
    for (const v of m.pos.data) if (!Number.isFinite(v)) bad++;
    must(bad === 0, `${name}: ${bad} non-finite positions`);
    let zero = 0;
    for (let i = 0; i < m.nor.data.length; i += 3) if (Math.hypot(m.nor.data[i], m.nor.data[i + 1], m.nor.data[i + 2]) < 40) zero++;
    should(zero < m.nor.count * 0.01, `${name}: ${zero} degenerate normals`);
    let max = 0;
    for (const v of m.idx.data) if (v > max) max = v;
    must(max < m.pos.count, `${name}: index out of range`);
  }
  // lamps may sit on an opening panel (a clamshell bonnet carries the headlamps): count those too
  // a panel's mesh is stored about its hinge, so its pivot is added back before judging which end a lamp is at
  const lamps = Object.keys(M).filter((k) => k === 'lights_lod0' || k.endsWith('.lights_lod0')).map((k) => ({ lights: M[k], z0: man.pivots?.[k.split('.')[0]]?.[2] ?? 0 }));
  if (lamps.length) {
    let head = 0, tail = 0, wrong = 0;
    for (const { lights, z0 } of lamps) for (let i = 0; i < lights.pos.count; i++) {
      const r = lights.col.data[i * 4], g = lights.col.data[i * 4 + 1], z = lights.pos.data[i * 3 + 2] + z0;
      if (r > 240 && g > 240) { head++; if (z < -d.length * 0.1) wrong++; } else if (r > 240 && g < 30) { tail++; if (z > d.length * 0.1) wrong++; }
    }
    must(head > 0, 'no headlamps (white lamp vertices)');
    must(tail > 0, 'no tail lamps (red lamp vertices)');
    should(wrong < (head + tail) * 0.02, `${wrong} lamp vertices at the wrong end of the car`);
  }
  must(!!man.credit?.licence && !!man.credit?.name, 'no source credit and licence in the manifest');
  return { id, errs, warns, tris: man.trisTotal, mb: +(bytes / 1e6).toFixed(2), licence: man.credit?.licence };
}

const ids = args.length ? args : readdirSync(DIR).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.slice(0, -5));
let failed = 0;
for (const id of ids) {
  let r;
  try { r = check(id); } catch (e) { r = { id, errs: [String(e.message ?? e)], warns: [], tris: [], mb: 0 }; }
  const tag = r.errs.length ? 'FAIL' : r.warns.length ? 'warn' : 'ok  ';
  console.log(`${tag} ${r.id.padEnd(10)} tris ${r.tris.join(' / ')} · ${r.mb} MB · ${r.licence ?? ''}`);
  for (const e of r.errs) console.log(`       error: ${e}`);
  for (const w of r.warns) console.log(`       warning: ${w}`);
  if (r.errs.length) failed++;
}
process.exit(failed ? 1 : 0);
