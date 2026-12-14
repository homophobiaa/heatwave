// node --test scripts/test_local.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Document } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import { inspect, orientation } from './local_models.mjs';
import { bakePose } from './local_pose.mjs';

test('front markers, rotation and wheel plane disambiguate axes', () => {
  const report = {
    size: [5, 2, 1.4],
    bounds: { min: [-2.5, -1, 0] },
    nodes: [
      { name: 'headlight', origin: [-2, 0, 0.8] },
      { name: 'brakelight', origin: [2, 0, 0.8] },
      ...['lf', 'rf', 'lr', 'rr'].map((id, i) => ({
        name: 'wheel_' + id,
        origin: [i < 2 ? -1.4 : 1.4, i % 2 ? -0.8 : 0.8, 0.33],
      })),
    ],
  };
  assert.deepEqual(orientation(report, 'cars'), { forward: '-x', up: '+z', evidence: 'named markers' });
  report.nodes = [];
  assert.match(orientation(report, 'cars').evidence, /uncertain/);
});

test('static skin bake respects inverse binds, parent transforms and shared mesh data', () => {
  const doc = new Document(),
    scene = doc.createScene(),
    buf = doc.createBuffer();
  const attr = (type, arr) => doc.createAccessor().setBuffer(buf).setType(type).setArray(arr);
  const p = doc
    .createPrimitive()
    .setAttribute('POSITION', attr('VEC3', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])))
    .setAttribute('JOINTS_0', attr('VEC4', new Uint8Array(12)))
    .setAttribute('WEIGHTS_0', attr('VEC4', new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])));
  const mesh = doc.createMesh('Shell').addPrimitive(p);
  const joint = doc.createNode('Socket_Grip').setTranslation([4, 0, 0]);
  const skin = doc
    .createSkin()
    .addJoint(joint)
    .setInverseBindMatrices(attr('MAT4', new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 1])));
  const n = doc.createNode('Part').setMesh(mesh).setTranslation([9, 0, 0]).setSkin(skin);
  const other = doc.createNode('Other').setMesh(mesh);
  scene.addChild(doc.createNode('Parent').setTranslation([2, 0, 0]).addChild(n).addChild(joint)).addChild(other);
  const report = inspect(doc);
  assert.equal(report.nodes[1].parent, 0);
  assert.deepEqual(report.nodes[1].joints, [2]);
  assert.ok(report.nodes[2].attachment);
  bakePose(doc);
  assert.equal(n.getSkin(), null);
  assert.deepEqual(getBounds(n), { min: [5, 0, 0], max: [6, 1, 0] });
  assert.deepEqual(getBounds(other), { min: [0, 0, 0], max: [1, 1, 0] });
  assert.equal(n.getMesh().listPrimitives()[0].getAttribute('JOINTS_0'), null);
});
