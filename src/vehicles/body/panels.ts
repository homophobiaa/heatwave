import * as THREE from 'three';
import type { BodyShape } from './Body';
import { mergeGeos } from '../../utils/mergeGeos';

/**
 * Opening panels for authored bodies. A built car is split after the fact: every triangle of
 * every layer is assigned to the hood, trunk (or tailgate, or engine cover) or a door by where it
 * sits on the body, so seams, vents, badges and mirrors move with the panel they belong to. Each
 * panel is re-centred on its hinge and gets a dark inner skin so an open panel has a back.
 */

export interface PanelSpec {
  /** front lid from its hinge z0 (rear edge) to its front edge z1; sides = a clamshell that wraps down to the belt */
  hood?: { z0: number; z1: number; sides?: boolean };
  /** rear lid from its hinge z0 (front edge) back to z1; hatch = a tailgate down to yMin across the rear face */
  trunk?: { z0: number; z1: number; hatch?: { yMin: number } };
  /** front doors from the hinge z0 back to z1; dihedral doors swing forward and up */
  door?: { z0: number; z1: number; dihedral?: boolean };
  /** where the engine is: under the hood, under the rear cover, or an electric front axle */
  engine: 'front' | 'mid' | 'ev';
  /** engine layout for the modelled engine, and its cam-cover colour */
  layout?: 'I' | 'V';
  cover?: number;
}

/** the panels an authored body is cut into */
export type CorePanel = 'hood' | 'trunk' | 'doorR' | 'doorL';
/** every panel a car can have: a baked body with four doors adds the rear pair (R = driver's side),
 * a van the two halves of its cargo doors */
export type PanelName = CorePanel | 'doorR2' | 'doorL2' | 'trunkR' | 'trunkL';
export const LAYERS = ['body', 'glass', 'trim', 'chrome', 'lights'] as const;
export type LayerName = (typeof LAYERS)[number];
export type Layered = Record<LayerName, THREE.BufferGeometry>;

export interface Panel {
  name: PanelName;
  /** hinge point in car space; the panel's geometry is relative to it */
  pivot: THREE.Vector3;
  layers: Partial<Layered>;
}

/** which panel (if any) a point on the body belongs to */
function classifier(b: BodyShape, P: PanelSpec) {
  return (x: number, y: number, z: number): CorePanel | null => {
    const K = b.keys(z), ax = Math.abs(x);
    const onTop = ax <= K[6][0] + 0.004 && y >= K[6][1] - 0.03;
    const h = P.hood;
    if (h && z >= h.z0 && z <= h.z1 && (h.sides ? y >= K[4][1] - 0.015 : onTop)) return 'hood';
    const t = P.trunk;
    if (t) {
      if (t.hatch) { if (z <= t.z0 && y >= t.hatch.yMin && ax <= K[3][0] - 0.02) return 'trunk'; }
      else if (z <= t.z0 && z >= t.z1 && onTop) return 'trunk';
    }
    const d = P.door;
    if (d && z <= d.z0 && z >= d.z1 && y >= K[2][1] && y <= K[6][1] - 0.003 && ax >= K[6][0] + 0.003) return x > 0 ? 'doorR' : 'doorL';
    return null;
  };
}

/** the triangles of g listed in tris, as a compact geometry moved by -off */
function subset(g: THREE.BufferGeometry, tris: number[], off: THREE.Vector3) {
  const idx = g.index!, names = Object.keys(g.attributes);
  const remap = new Map<number, number>();
  const data: Record<string, number[]> = {};
  for (const n of names) data[n] = [];
  const out: number[] = [];
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const v = idx.getX(t * 3 + k);
    let w = remap.get(v);
    if (w === undefined) {
      w = remap.size;
      remap.set(v, w);
      for (const n of names) {
        const a = g.getAttribute(n);
        for (let c = 0; c < a.itemSize; c++) data[n].push(a.array[v * a.itemSize + c]);
      }
    }
    out.push(w);
  }
  const r = new THREE.BufferGeometry();
  for (const n of names) r.setAttribute(n, new THREE.Float32BufferAttribute(data[n], g.getAttribute(n).itemSize));
  r.setIndex(remap.size > 65535 ? new THREE.Uint32BufferAttribute(out, 1) : new THREE.Uint16BufferAttribute(out, 1));
  r.translate(-off.x, -off.y, -off.z);
  r.computeBoundingSphere();
  return r;
}

/** a dark skin a few centimetres behind a painted panel, facing the other way (its inside) */
function innerSkin(g: THREE.BufferGeometry, depth: number, color: number) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), idx = g.index!;
  const pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3), col = new Float32Array(p.count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    pos[i * 3] = p.getX(i) - n.getX(i) * depth; pos[i * 3 + 1] = p.getY(i) - n.getY(i) * depth; pos[i * 3 + 2] = p.getZ(i) - n.getZ(i) * depth;
    nor[i * 3] = -n.getX(i); nor[i * 3 + 1] = -n.getY(i); nor[i * 3 + 2] = -n.getZ(i);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const ix: number[] = [];
  for (let t = 0; t < idx.count; t += 3) ix.push(idx.getX(t), idx.getX(t + 2), idx.getX(t + 1));
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  r.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  r.setAttribute('color', new THREE.BufferAttribute(col, 3));
  r.setIndex(ix);
  return r;
}

/** split a built authored car into the fixed body and its opening panels */
export function splitPanels(L: Layered, b: BodyShape, P: PanelSpec): { rest: Layered; panels: Panel[] } {
  const which = classifier(b, P);
  const pivots: Record<CorePanel, THREE.Vector3> = {
    hood: new THREE.Vector3(0, P.hood ? b.topY(0, P.hood.z0) : 0, P.hood?.z0 ?? 0),
    trunk: new THREE.Vector3(0, P.trunk ? b.topY(0, P.trunk.z0) : 0, P.trunk?.z0 ?? 0),
    doorR: new THREE.Vector3(P.door ? b.keys(P.door.z0)[3][0] : 0, 0.6, P.door?.z0 ?? 0),
    doorL: new THREE.Vector3(P.door ? -b.keys(P.door.z0)[3][0] : 0, 0.6, P.door?.z0 ?? 0),
  };
  const names: CorePanel[] = ['hood', 'trunk', 'doorR', 'doorL'];
  const panels = new Map<PanelName, Panel>();
  const rest = {} as Layered;
  for (const ln of LAYERS) {
    const g = L[ln], pos = g.getAttribute('position'), idx = g.index!;
    const keep: number[] = [];
    const picked: Record<string, number[]> = {};
    for (let t = 0; t < idx.count / 3; t++) {
      const a = idx.getX(t * 3), bb = idx.getX(t * 3 + 1), c = idx.getX(t * 3 + 2);
      const x = (pos.getX(a) + pos.getX(bb) + pos.getX(c)) / 3, y = (pos.getY(a) + pos.getY(bb) + pos.getY(c)) / 3, z = (pos.getZ(a) + pos.getZ(bb) + pos.getZ(c)) / 3;
      const w = which(x, y, z);
      if (w) (picked[w] ??= []).push(t); else keep.push(t);
    }
    rest[ln] = subset(g, keep, new THREE.Vector3());
    for (const n of names) {
      if (!picked[n]?.length) continue;
      let p = panels.get(n);
      if (!p) { p = { name: n, pivot: pivots[n], layers: {} }; panels.set(n, p); }
      p.layers[ln] = subset(g, picked[n], pivots[n]);
    }
  }
  // inner skins: door cards and the undersides of the lids
  for (const p of panels.values()) {
    if (!p.layers.body) continue;
    const door = p.name.startsWith('door');
    const skin = innerSkin(p.layers.body, door ? 0.05 : 0.025, door ? 0x4a4641 : 0x3a3c41);
    p.layers.trim = p.layers.trim ? mergeGeos([p.layers.trim, skin]) : mergeGeos([skin]);
  }
  return { rest, panels: [...panels.values()] };
}
