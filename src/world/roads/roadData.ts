/**
 * Hand-authored road layout of Leonida.
 */
import type { RoadKind } from './roadTypes';

export interface NodeDef { x: number; z: number; h: number }
export interface EdgeDef { a: number; b: number; kind: RoadKind; name: string; ctrl?: [number, number][]; arch?: number }

export function buildRoadData() {
  const nodes: NodeDef[] = [];
  const edges: EdgeDef[] = [];
  const keyMap = new Map<string, number>();
  const N = (x: number, z: number, h = 0, key?: string) => {
    const id = nodes.length;
    nodes.push({ x, z, h });
    if (key) keyMap.set(key, id);
    return id;
  };
  const K = (key: string) => {
    const v = keyMap.get(key);
    if (v === undefined) throw new Error('missing node ' + key);
    return v;
  };
  const E = (a: number, b: number, kind: RoadKind, name: string, ctrl?: [number, number][], arch = 0) => {
    edges.push({ a, b, kind, name, ctrl, arch });
  };
  // wiggle: one mid control point offset perpendicular
  const wig = (a: number, b: number, amt: number): [number, number][] => {
    const A = nodes[a], B = nodes[b];
    const dx = B.x - A.x, dz = B.z - A.z;
    const l = Math.hypot(dx, dz);
    return [[(A.x + B.x) / 2 + (-dz / l) * amt, (A.z + B.z) / 2 + (dx / l) * amt]];
  };

  // ───────────────────────── VICE BEACH ISLAND ─────────────────────────
  const crossZ = [-1150, -900, -620, -400, -200, 0, 200, 450, 700, 950, 1150];
  const odX = (z: number) => 642 + 9 * Math.sin(z * 0.004);
  const coX = (z: number) => 505 + 4 * Math.sin(z * 0.006);
  const alX = (z: number) => 398 + 5 * Math.sin(z * 0.005 + 0.6);
  for (const z of crossZ) {
    N(alX(z), z, 0, `al${z}`);
    N(coX(z), z, 0, `co${z}`);
    N(odX(z), z, 0, `od${z}`);
  }
  for (let i = 0; i < crossZ.length; i++) {
    const z = crossZ[i];
    E(K(`al${z}`), K(`co${z}`), 'local', crossName(z));
    E(K(`co${z}`), K(`od${z}`), 'local', crossName(z));
    if (i > 0) {
      const p = crossZ[i - 1];
      E(K(`al${p}`), K(`al${z}`), 'street', 'Alton Road', [[alX((p + z) / 2), (p + z) / 2]]);
      E(K(`co${p}`), K(`co${z}`), 'avenue', 'Collins Avenue', [[coX((p + z) / 2), (p + z) / 2]]);
      E(K(`od${p}`), K(`od${z}`), 'oceandrive', 'Ocean Drive', [[odX((p + z) / 2), (p + z) / 2]]);
    }
  }
  // island tips
  const nl = N(545, -1298, 0);
  E(K('od-1150'), nl, 'street', 'North Pointe Dr', [[625, -1250]]);
  E(nl, K('al-1150'), 'street', 'North Pointe Dr', [[445, -1270]]);
  const sl = N(545, 1298, 0);
  E(K('od1150'), sl, 'street', 'South Pointe Dr', [[625, 1250]]);
  E(sl, K('al1150'), 'street', 'South Pointe Dr', [[445, 1270]]);

  // ───────────────────────── MAINLAND: BISCAYNE ─────────────────────────
  const bx = (z: number) => -175 + 6 * Math.sin(z * 0.003);
  const bZ = [-620, -560, -440, -320, -200, -80, 40, 160, 280, 450, 600, 790, 950, 1100, 1240];
  for (const z of bZ) N(bx(z), z, 0, `b${z}`);
  for (let i = 1; i < bZ.length; i++) E(K(`b${bZ[i - 1]}`), K(`b${bZ[i]}`), 'boulevard', 'Biscayne Boulevard');

  // Downtown grid
  const dX = [-305, -435, -565, -695];
  const dZ = [-620, -560, -440, -320, -200, -80, 40, 160, 280];
  for (const x of dX) for (const z of dZ) N(x + (z === -620 ? 0 : 0), z, 0, `d${x},${z}`);
  const wZ = [-880, -620, -440, -200, -80, 160, 450, 600, 800, 950, 1100, 1240];
  for (const z of wZ) N(-865 + 5 * Math.sin(z * 0.004), z, 0, `w${z}`);
  // horizontal streets
  for (const z of dZ) {
    const left = z === -620 ? K('b-620') : K(`b${z}`);
    E(left, K(`d-305,${z}`), z === -620 ? 'avenue' : 'avenue', z === -620 ? 'Causeway Boulevard' : dtName(z));
    for (let i = 1; i < dX.length; i++) E(K(`d${dX[i - 1]},${z}`), K(`d${dX[i]},${z}`), 'avenue', z === -620 ? 'Causeway Boulevard' : dtName(z));
    if (wZ.includes(z)) E(K(`d-695,${z}`), K(`w${z}`), 'avenue', z === -620 ? 'Causeway Boulevard' : dtName(z));
  }
  // vertical streets
  for (const x of dX) for (let i = 1; i < dZ.length; i++) E(K(`d${x},${dZ[i - 1]}`), K(`d${x},${dZ[i]}`), 'avenue', `${['1st', '2nd', '3rd', '4th'][dX.indexOf(x)]} Avenue`);
  // West Avenue
  for (let i = 1; i < wZ.length; i++) E(K(`w${wZ[i - 1]}`), K(`w${wZ[i]}`), 'avenue', 'West Avenue');

  // Little Havana: SW 8th street (z=450) & extensions
  N(-435, 450, 0, 'lh-435'); N(-695, 450, 0, 'lh-695');
  E(K('d-435,280'), K('lh-435'), 'street', '2nd Avenue');
  E(K('d-695,280'), K('lh-695'), 'street', '4th Avenue');
  E(K('b450'), K('lh-435'), 'street', 'Calle Ocho', [[-305, 446]]);
  E(K('lh-435'), K('lh-695'), 'street', 'Calle Ocho');
  E(K('lh-695'), K('w450'), 'street', 'Calle Ocho');

  // Coral Heights residential grid (curvy)
  const rX = [-305, -435, -565, -695];
  const rZ = [600, 790, 950, 1100, 1240];
  for (const x of rX) for (const z of rZ) N(x + 10 * Math.sin(z * 0.02 + x), z + 8 * Math.sin(x * 0.03), 0, `r${x},${z}`);
  for (const z of rZ) {
    const kind: RoadKind = z === 600 ? 'avenue' : 'local';
    const name = z === 600 ? 'Coral Way' : z === 950 ? 'Sunset Drive' : resName(z);
    E(K(`b${z}`), K(`r-305,${z}`), kind, name);
    for (let i = 1; i < rX.length; i++) {
      const a = K(`r${rX[i - 1]},${z}`), b = K(`r${rX[i]},${z}`);
      E(a, b, kind, name, kind === 'local' ? wig(a, b, 14 * Math.sin(i * 2.1 + z)) : undefined);
    }
    E(K(`r-695,${z}`), K(`w${z === 790 ? 800 : z}`), kind, name);
  }
  for (const x of rX) {
    for (let i = 1; i < rZ.length; i++) {
      const a = K(`r${x},${rZ[i - 1]}`), b = K(`r${x},${rZ[i]}`);
      E(a, b, 'local', resAve(x), wig(a, b, 16 * Math.sin(x * 0.7 + i * 1.7)));
    }
  }
  E(K('lh-435'), K('r-435,600'), 'street', '2nd Avenue');
  E(K('lh-695'), K('r-695,600'), 'street', '4th Avenue');

  // Edgewater + Marina
  N(-150, -765, 0, 'bs1');
  N(-128, -872, 0, 'm1');
  N(-400, -880, 0, 'm2');
  N(-565, -880, 0, 'e565'); N(-695, -880, 0, 'e695');
  E(K('b-620'), K('bs1'), 'street', 'Bayshore Drive', [[-158, -690]]);
  E(K('bs1'), K('m1'), 'street', 'Bayshore Drive');
  E(K('m1'), K('m2'), 'street', 'Marina Drive', [[-260, -872]]);
  E(K('m2'), K('e565'), 'street', 'Edgewater Street');
  E(K('e565'), K('e695'), 'street', 'Edgewater Street');
  E(K('e695'), K('w-880'), 'street', 'Edgewater Street');
  E(K('e565'), K('d-565,-620'), 'street', '3rd Avenue');
  E(K('e695'), K('d-695,-620'), 'street', '4th Avenue');
  // north: Biscayne continues around the marina
  const bn1 = N(-405, -1185, 0, 'bn1');
  E(K('m2'), bn1, 'boulevard', 'Biscayne Boulevard', [[-412, -1030]]);
  // luxury loop north of marina
  const l1 = N(-115, -1225, 0, 'l1');
  const l2 = N(-160, -1372, 0, 'l2');
  E(bn1, l1, 'local', 'Palm Island Drive', [[-250, -1196]]);
  // Edgewater North: fills the northern mainland
  for (const x of [-865, -695, -565]) { N(x, -1030, 0, `en${x},-1030`); N(x + (x === -865 ? 5 : 0), -1170, 0, `en${x},-1170`); }
  E(K('w-880'), K('en-865,-1030'), 'avenue', 'West Avenue');
  E(K('en-865,-1030'), K('en-865,-1170'), 'avenue', 'West Avenue');
  E(K('e695'), K('en-695,-1030'), 'street', '4th Avenue');
  E(K('en-695,-1030'), K('en-695,-1170'), 'street', '4th Avenue');
  E(K('e565'), K('en-565,-1030'), 'street', '3rd Avenue');
  E(K('en-565,-1030'), K('en-565,-1170'), 'street', '3rd Avenue');
  for (const z of [-1030, -1170]) {
    E(K(`en-865,${z}`), K(`en-695,${z}`), 'street', z === -1030 ? 'NE 36th Street' : 'NE 54th Street');
    E(K(`en-695,${z}`), K(`en-565,${z}`), 'street', z === -1030 ? 'NE 36th Street' : 'NE 54th Street');
  }
  E(K('en-565,-1170'), bn1, 'street', 'NE 54th Street', [[-480, -1182]]);
  E(l1, l2, 'local', 'Palm Island Drive', [[-95, -1310]]);

  // ───────────────────────── LEONIDA TURNPIKE (elevated) ─────────────────────────
  const HH = 9;
  const hN2 = N(-560, -1392, 0, 'hn2');
  E(bn1, hN2, 'boulevard', 'Biscayne Boulevard', [[-445, -1340]]);
  E(l2, hN2, 'local', 'Palm Island Drive', [[-360, -1395]]);
  E(K('en-695,-1170'), hN2, 'street', 'Edgewater Drive', [[-660, -1300]]);
  E(K('en-865,-1170'), hN2, 'street', 'North Bay Road', [[-800, -1290]]);
  const hN1 = N(-790, -1385, 5.5, 'hn1');
  E(hN2, hN1, 'ramp', 'Turnpike Ramp');
  const hw = [
    N(-1000, -1160, HH, 'h0'),
    N(-1014, -880, HH),
    N(-1005, -620, HH, 'h620'),
    N(-994, -360, HH),
    N(-1000, -80, HH, 'h80'),
    N(-1018, 200, HH),
    N(-1026, 450, HH),
    N(-1005, 800, HH, 'h800'),
    N(-990, 1150, HH, 'h1150'),
  ];
  E(hN1, hw[0], 'highway', 'Leonida Turnpike', [[-955, -1345]]);
  for (let i = 1; i < hw.length; i++) E(hw[i - 1], hw[i], 'highway', 'Leonida Turnpike');
  const hS1 = N(-785, 1388, 5.5, 'hs1');
  E(hw[hw.length - 1], hS1, 'highway', 'Leonida Turnpike', [[-950, 1345]]);
  const hS2 = N(-560, 1396, 0, 'hs2');
  E(hS1, hS2, 'ramp', 'Turnpike Ramp');
  E(hS2, K('b1240'), 'boulevard', 'Biscayne Boulevard', [[-300, 1380]]);
  E(K('r-305,1240'), hS2, 'local', resName(1240), [[-420, 1330]]);
  // on/off ramps
  E(K('w-620'), K('h620'), 'ramp', 'Causeway Ramp');
  E(K('w-80'), K('h80'), 'ramp', 'Downtown Ramp');
  E(K('w800'), K('h800'), 'ramp', 'Coral Heights Ramp');

  // ───────────────────────── BRIDGES ─────────────────────────
  E(K('b-620'), K('al-620'), 'bridge', 'MacArthur Causeway', undefined, 10);
  E(K('b450'), K('al450'), 'bridge1', 'Venetian Causeway', [[110, 452]], 6.5);

  return { nodes, edges };
}

function crossName(z: number) {
  const names: Record<number, string> = {
    [-1150]: '87th Street', [-900]: '71st Street', [-620]: '41st Street', [-400]: '23rd Street', [-200]: '15th Street',
    0: '10th Street', 200: 'Española Way', 450: 'Lincoln Road', 700: '5th Street', 950: 'Biscayne Street', 1150: '1st Street',
  };
  return names[z] ?? 'Street';
}
function dtName(z: number) {
  const names: Record<number, string> = {
    [-560]: 'NE 20th Street', [-440]: 'NE 14th Street', [-320]: 'NE 8th Street', [-200]: 'Flagler Street', [-80]: 'SE 2nd Street',
    40: 'Brickell Avenue', 160: 'SE 10th Street', 280: 'SE 15th Road',
  };
  return names[z] ?? 'Street';
}
function resName(z: number) {
  const names: Record<number, string> = { 790: 'Hibiscus Lane', 1100: 'Mango Terrace', 1240: 'Orchid Way' };
  return names[z] ?? 'Lane';
}
function resAve(x: number) {
  const names: Record<number, string> = { [-305]: 'Banyan Drive', [-435]: 'Poinciana Avenue', [-565]: 'Royal Palm Way', [-695]: 'Cocoplum Road' };
  return names[x] ?? 'Drive';
}
