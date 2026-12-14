// Optional round-trip fixture: reassemble the shipped CC0 BMW27 into a source scene.
// Four shared wheels, a rotated parent, a single skinned lamp mesh and compressed geometry.
import { TorusGeometry, Color } from 'three';
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer';
import { meshopt, prune } from '@gltf-transform/functions';
import { decode, io, cache, ROOT } from './local_models.mjs';

const file = path.join(cache, 'cars/m1.glb');
if (fs.existsSync(file)) throw new Error('Already exists: ' + file);
const doc = await decode('public/cars/m1.glb');
const root = doc.getRoot(),
  scene = root.listScenes()[0],
  buffer = root.listBuffers()[0];
const dims = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/cars/m1.json'))).dims;
const frame = doc.createNode('Frame').setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
for (const n of scene.listChildren()) {
  if (!n.getName().endsWith('_lod0')) {
    n.dispose();
    continue;
  }
  const mesh = n.getMesh(),
    p = mesh.listPrimitives()[0],
    role = n.getName().split('_')[0];
  // The baked file stores sRGB bytes, whereas glTF vertex colors are linear.
  const rgb = p.getAttribute('COLOR_0');
  for (let i = 0; i < rgb.getCount(); i++) {
    const [r, g, b] = rgb.getElement(i, []);
    const c = new Color(r, g, b).convertSRGBToLinear();
    rgb.setElement(i, [c.r, c.g, c.b, 1]);
  }
  const material = doc.createMaterial(role === 'body' ? 'paint' : role);
  p.setMaterial(material);
  if (role === 'wheel') {
    for (const z of [dims.frontAxle, dims.rearAxle])
      for (const side of [1, -1]) {
        const w = doc.createNode('wheel_' + (side > 0 ? 'r' : 'l') + (z > 0 ? 'f' : 'r')).setMesh(mesh);
        w.setTranslation([(side * dims.track) / 2, dims.wheelR, z]).setScale([side, 1, 1]);
        frame.addChild(w);
      }
    n.dispose();
  } else if (role === 'lights') {
    // Joints are siblings of the mesh. Identity bind pose before the frame rotation.
    const skin = doc.createSkin('Lamp joints');
    const ibm = [];
    for (const [name, z] of [
      ['headlight', 1.9],
      ['brakelight', -1.9],
    ]) {
      const joint = doc.createNode(name).setTranslation([0, 0, z]);
      frame.addChild(joint);
      skin.addJoint(joint);
      ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -z, 1);
    }
    const acc = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
    skin.setInverseBindMatrices(acc('MAT4', new Float32Array(ibm)));
    const pos = p.getAttribute('POSITION'),
      count = pos.getCount();
    const joints = new Uint8Array(count * 4),
      weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      joints[4 * i] = pos.getElement(i, [])[2] < 0 ? 1 : 0;
      weights[4 * i] = 1;
    }
    p.setAttribute('JOINTS_0', acc('VEC4', joints)).setAttribute('WEIGHTS_0', acc('VEC4', weights));
    n.setSkin(skin).setName('Batch');
    frame.addChild(n);
  } else frame.addChild(n);
}
// The benchmark shell has no separately turning rim. Add a named test ring for the cockpit.
const ring = new TorusGeometry(0.174, 0.017, 10, 48).rotateX(0.45);
const rim = doc.createPrimitive().setMaterial(doc.createMaterial('Leather').setBaseColorFactor([0.024, 0.018, 0.014, 1]));
for (const key of ['position', 'normal'])
  rim.setAttribute(
    key.toUpperCase(),
    doc.createAccessor().setBuffer(buffer).setType('VEC3').setArray(ring.attributes[key].array),
  );
rim.setIndices(doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(ring.index.array));
frame.addChild(
  doc.createNode('steeringwheel').setTranslation([0.362, 0.96, 0.39]).setMesh(doc.createMesh('rim').addPrimitive(rim)),
);
scene.addChild(frame);
await MeshoptEncoder.ready;
io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
fs.mkdirSync(path.dirname(file), { recursive: true });
await io.write(file, doc);
console.log(file);
