// Static props and hand-held objects use rigid nodes at runtime. Evaluate the default
// pose offline, leaving the skeleton, named sockets and original local frames intact.
import { Matrix3, Matrix4, Vector3 } from 'three';

export function bakePose(doc) {
  const root = doc.getRoot();
  for (const node of root.listNodes()) {
    const skin = node.getSkin(),
      mesh = node.getMesh();
    if (!mesh || !skin) continue;
    const inverse = new Matrix4().fromArray(node.getWorldMatrix()).invert();
    const bind = skin.getInverseBindMatrices();
    const matrices = skin.listJoints().map((joint, i) => {
      const m = inverse.clone().multiply(new Matrix4().fromArray(joint.getWorldMatrix()));
      if (bind) m.multiply(new Matrix4().fromArray(bind.getElement(i, [])));
      return m;
    });
    const copy = doc.createMesh(mesh.getName()).setExtras(mesh.getExtras());
    for (const source of mesh.listPrimitives()) {
      if (source.listTargets().length) throw new Error('Bake morph targets before skinning a static object');
      const p = source.clone();
      copy.addPrimitive(p);
      const attrs = ['POSITION', 'NORMAL', 'TANGENT'].filter((k) => p.getAttribute(k));
      for (const k of attrs) {
        const a = p.getAttribute(k);
        p.setAttribute(k, a.clone().setArray(a.getArray().slice()));
      }
      const sets = [];
      for (let j = 0; p.getAttribute('JOINTS_' + j); j++) {
        sets.push([p.getAttribute('JOINTS_' + j), p.getAttribute('WEIGHTS_' + j)]);
        p.setAttribute('JOINTS_' + j, null).setAttribute('WEIGHTS_' + j, null);
      }
      if (!sets.length) throw new Error('Skinned primitive missing joint indices');
      const blend = new Matrix4(),
        normal = new Matrix3(),
        v = new Vector3(),
        values = [],
        ids = [],
        weights = [];
      for (let i = 0; i < p.getAttribute('POSITION').getCount(); i++) {
        blend.elements.fill(0);
        let sum = 0;
        for (const [j, w] of sets) {
          j.getElement(i, ids);
          w.getElement(i, weights);
          for (let k = 0; k < 4; k++) {
            if (!weights[k]) continue;
            const m = matrices[ids[k]];
            if (!m) throw new Error('Invalid skin joint');
            sum += weights[k];
            for (let c = 0; c < 16; c++) blend.elements[c] += weights[k] * m.elements[c];
          }
        }
        if (!sum) continue;
        blend.multiplyScalar(1 / sum);
        normal.getNormalMatrix(blend);
        for (const k of attrs) {
          const a = p.getAttribute(k);
          a.getElement(i, values);
          v.fromArray(values);
          if (k === 'POSITION') v.applyMatrix4(blend);
          else if (k === 'NORMAL') v.applyNormalMatrix(normal);
          else v.transformDirection(blend);
          a.setElement(i, v.toArray(values));
        }
      }
    }
    node.setMesh(copy).setSkin(null);
  }
}
