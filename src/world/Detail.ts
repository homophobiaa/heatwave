import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { RNG } from '../utils/math';
import { RoadNetwork } from './roads/RoadNetwork';
import { KINDS } from './roads/roadTypes';
import { StaticColliders } from '../physics/Colliders';
import { landSD, outerD, mainEast } from './geo';
import { chunkedInstances } from '../utils/chunked';
import { inClearZone, type Spots } from './Buildings';

const FLOWERS = [0xd94f9a, 0xe0457b, 0xff6fae, 0xc2185b, 0xffb703, 0xf25c54, 0x9b5de5];

/** Extra environmental detail: planters with flowering shrubs, broadleaf trees, construction cranes */
export class Detail {
  group = new THREE.Group();
  private rng = new RNG(4242);
  constructor(private net: RoadNetwork, private col: StaticColliders, private spots: Spots) {}

  private hits: any[] = [];
  /** a sidewalk planter may not stand across a doorway, driveway or reserved entrance, or on a road */
  private blocked(x: number, z: number) {
    if (inClearZone(this.spots.clear, x, z, 1.2) || this.net.surfaceAt(x, z).type === 'road') return true;
    this.hits.length = 0;
    this.col.collideBox(x, z, 1.2, 1.2, 0, 0, 3, this.hits);
    return this.hits.some((h: { tag?: string }) => h.tag === 'reserved');
  }

  private free(x: number, z: number, r: number) {
    if (landSD(x, z) < 3 || inClearZone(this.spots.clear, x, z, r)) return false;
    const s = this.net.surfaceAt(x, z);
    if (s.type === 'road' || s.type === 'sidewalk') return false;
    const out: any[] = [];
    this.col.collideBox(x, z, r, r, 0, 0, 5, out);
    return out.length === 0;
  }

  build() {
    this.planters();
    this.trees();
    this.cranes();
    this.beachwalk();
    this.shorePalms();
    return this;
  }

  /** concrete planters with bougainvillea/hibiscus along busy sidewalks */
  private planters() {
    const r = this.rng;
    const boxes: { matrix: THREE.Matrix4 }[] = [];
    const flowers: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
    for (const e of this.net.edges) {
      if (e.elevated) continue;
      const k = KINDS[e.kind];
      if (k.sidewalk < 4.4) continue;
      const tA = this.net.nodes[e.a].trim + 7, tB = this.net.nodes[e.b].trim + 7;
      for (let s = tA + r.range(3, 9); s < e.length - tB; s += r.range(14, 24)) {
        const p = this.net.pointAt(e, s);
        const sd = r.pick([-1, 1]);
        const off = e.halfW + k.sidewalk - 0.9;
        const x = p.x - p.tz * off * sd, z = p.z + p.tx * off * sd;
        if (landSD(x, z) < 2 || this.blocked(x, z)) continue;
        const ang = Math.atan2(p.tx, p.tz);
        boxes.push({ matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, p.h + 0.16, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang), new THREE.Vector3(1, 1, 1)) });
        for (let i = 0; i < 3; i++) {
          const lz = (i - 1) * 0.75;
          const fx = x + p.tx * lz, fz = z + p.tz * lz;
          const sc = r.range(0.45, 0.65);
          flowers.push({ matrix: new THREE.Matrix4().compose(new THREE.Vector3(fx, p.h + 0.75, fz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r.range(0, 6), 0)), new THREE.Vector3(sc, sc * 0.85, sc)), color: new THREE.Color(i === 1 ? r.pick(FLOWERS) : r.pick([0x2f6b25, 0x3f7a2a, r.pick(FLOWERS)])) });
        }
      }
    }
    const pg = new GeoBuilder();
    pg.setColor(0xe9e2d4);
    pg.box(0, 0.3, 0, 0.9, 0.6, 2.4, 0, [1, 1, 1, 1, 0, 0]);
    pg.setColor(0x4a3626);
    pg.box(0, 0.55, 0, 0.75, 0.05, 2.25);
    this.group.add(chunkedInstances(pg.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), boxes, { maxDist: 380 }));
    const fg = new THREE.IcosahedronGeometry(1, 1);
    const fp = fg.getAttribute('position');
    for (let i = 0; i < fp.count; i++) fp.setXYZ(i, fp.getX(i) * (0.85 + Math.random() * 0.3), fp.getY(i), fp.getZ(i) * (0.85 + Math.random() * 0.3));
    fg.computeVertexNormals();
    this.group.add(chunkedInstances(fg, new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), flowers, { maxDist: 380 }));
  }

  /** broadleaf shade trees (live oak / sea grape style) in parks, yards and empty land */
  private trees() {
    const r = this.rng;
    const pts: { x: number; z: number; s: number }[] = [];
    const tryAt = (x: number, z: number, s: number) => { if (this.free(x, z, 2.5)) { pts.push({ x, z, s }); this.col.addCircle(x, z, 0.45 * s, -1, 6, 'tree'); } };
    // Palmetto Flats & west mainland
    for (let i = 0; i < 900; i++) tryAt(r.range(-1750, -1060), r.range(-1700, 1700), r.range(0.8, 1.5));
    // along the turnpike corridor and north mainland
    for (let i = 0; i < 500; i++) tryAt(r.range(-1060, -200), r.range(-1700, -900), r.range(0.8, 1.4));
    for (let i = 0; i < 400; i++) tryAt(r.range(-1060, -150), r.range(1250, 1700), r.range(0.8, 1.4));
    // strip between the turnpike and West Avenue
    for (let i = 0; i < 700; i++) tryAt(r.range(-990, -880), r.range(-1300, 1350), r.range(0.8, 1.4));
    // residential yards and downtown pocket parks
    for (let i = 0; i < 700; i++) tryAt(r.range(-880, -180), r.range(520, 1260), r.range(0.6, 1.1));
    // beach park between Ocean Drive and the sand
    for (let i = 0; i < 520; i++) { const z = r.range(-1150, 1150); const x = r.range(674, 752); if (Math.abs(x - this.walkX(z)) > 5) tryAt(x, z, r.range(0.55, 0.95)); }
    const trunk = new GeoBuilder();
    trunk.setColor(0x5b4636);
    trunk.cylinder(0, 0, 0, 0.28, 3.0, 7, false, 0.18);
    const canopy = new GeoBuilder();
    const blob = new THREE.IcosahedronGeometry(1, 1);
    canopy.setColor(0xffffff);
    for (const [x, y, z, s] of [[0, 3.6, 0, 2.2], [1.3, 3.2, 0.4, 1.5], [-1.2, 3.3, -0.3, 1.6], [0.2, 4.4, -0.9, 1.4], [-0.3, 3.1, 1.2, 1.4]]) {
      canopy.geometry(blob, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(s, s * 0.75, s)));
    }
    const list = pts.map((p) => ({ matrix: new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.range(0, 6.28)), new THREE.Vector3(p.s, p.s, p.s)) }));
    const colored = list.map((l) => ({ ...l, color: new THREE.Color(r.pick([0x3d6b2a, 0x4d7a2f, 0x2f5e27, 0x5a8a35, 0x6b8f3a])) }));
    this.group.add(chunkedInstances(trunk.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), list, { maxDist: 900 }));
    this.group.add(chunkedInstances(canopy.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), colored, { maxDist: 1500 }));
  }

  /** palms and sea grapes lining the outer mainland beaches */
  private shorePalms() {
    const r = this.rng;
    for (let i = 0; i < 4000; i++) {
      const x = r.range(-1250, 0), z = r.range(-1560, 1560);
      const od = outerD(x, z);
      if (od < 30 || od > 75 || mainEast(z) - x < 80) continue;
      if (!this.free(x, z, 1.5)) continue;
      if (r.chance(0.7)) { this.spots.palms.push({ x, z, s: r.range(0.9, 1.4), lean: r.range(0.05, 0.4) }); this.col.addCircle(x, z, 0.35, -1, 8, 'palm'); }
      else this.spots.bushes.push({ x, z, s: r.range(1.0, 1.8) });
    }
  }

  walkX(z: number) { return 716 + Math.sin(z * 0.018) * 9 + Math.sin(z * 0.005) * 6; }

  /** winding paved beachwalk with lamps and benches through the beach park */
  private beachwalk() {
    const b = new GeoBuilder();
    const lamps: { matrix: THREE.Matrix4 }[] = [];
    const W = 3.2;
    let prev: number[] | null = null;
    let k = 0;
    for (let z = -1150; z <= 1150; z += 4) {
      const x = this.walkX(z);
      const dx = this.walkX(z + 1) - x;
      const l = Math.hypot(dx, 1);
      const nx = 1 / l, nz = -dx / l;
      const cur = [x - nx * W, z - nz * W, x + nx * W, z + nz * W];
      if (prev) {
        b.setColor((k++ % 2) ? 0xf3d9c4 : 0xeacbb4);
        b.quad([[prev[0], 0.04, prev[1]], [cur[0], 0.04, cur[1]], [cur[2], 0.04, cur[3]], [prev[2], 0.04, prev[3]]]);
      }
      prev = cur;
      if (Math.abs(z % 48) < 2) {
        const side = (Math.floor(z / 48) % 2) ? 1 : -1;
        const lx = x + nx * (W + 0.6) * side, lz = z + nz * (W + 0.6) * side;
        lamps.push({ matrix: new THREE.Matrix4().makeTranslation(lx, 0, lz) });
        this.col.addCircle(lx, lz, 0.15, -1, 4, 'pole');
      }
    }
    const walk = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide }));
    walk.receiveShadow = true;
    this.group.add(walk);
    const lg = new GeoBuilder();
    lg.setColor(0x2f3438);
    lg.cylinder(0, 0, 0, 0.07, 3.6, 6, false);
    lg.setColor(0xfff1d6);
    lg.geometry(new THREE.SphereGeometry(0.22, 10, 8), new THREE.Matrix4().makeTranslation(0, 3.75, 0));
    this.group.add(chunkedInstances(lg.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0x332a18 }), lamps, { maxDist: 500 }));
  }

  /** tower cranes on downtown construction sites: instant skyline identity */
  private cranes() {
    const r = this.rng;
    const b = new GeoBuilder();
    const red = new GeoBuilder();
    let placed = 0;
    for (let i = 0; i < 400 && placed < 5; i++) {
      const x = r.range(-720, -200), z = r.range(-560, 280);
      if (!this.free(x, z, 9)) continue;
      placed++;
      const H = r.range(70, 130), jib = r.range(40, 55), ang = r.range(0, 6.28);
      const c = Math.cos(ang), s = Math.sin(ang);
      b.setColor(0xf2b21b);
      // lattice mast: 4 corner chords + horizontal ties
      for (const [ox, oz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) b.box(x + ox, H / 2, z + oz, 0.22, H, 0.22);
      for (let y = 2; y < H; y += 2.6) { b.box(x, y, z - 0.9, 1.9, 0.12, 0.12); b.box(x, y, z + 0.9, 1.9, 0.12, 0.12); b.box(x - 0.9, y, z, 0.12, 0.12, 1.9); b.box(x + 0.9, y, z, 0.12, 0.12, 1.9); }
      // jib and counter jib
      b.box(x + s * jib / 2, H + 1, z + c * jib / 2, 1.4, 1.4, jib, ang);
      b.box(x - s * 9, H + 1, z - c * 9, 1.6, 1.2, 18, ang);
      b.setColor(0x9aa0a6);
      b.box(x - s * 15, H + 0.2, z - c * 15, 3, 2.6, 4, ang); // counterweight
      b.setColor(0xffffff);
      b.box(x + s * 1.8, H - 1.2, z + c * 1.8, 2.2, 2.2, 2.2, ang); // cab
      b.setColor(0xf2b21b);
      b.cylinder(x, H + 1.7, z, 0.4, 8, 6, true, 0.15);
      // hook cable
      const hd = jib * r.range(0.4, 0.9);
      b.setColor(0x222222);
      b.box(x + s * hd, H - 12, z + c * hd, 0.06, 24, 0.06);
      b.box(x + s * hd, H - 24.5, z + c * hd, 0.6, 0.8, 0.6);
      red.setColor(0xff1a1a);
      red.box(x, H + 10, z, 0.5, 0.5, 0.5);
      red.box(x + s * jib, H + 1.8, z + c * jib, 0.5, 0.5, 0.5);
      // the unfinished building next to it: concrete frame
      const fx = x + c * 14, fz = z - s * 14;
      const fh = H * r.range(0.4, 0.6);
      b.setColor(0xb9b3a8);
      for (let y = 0; y < fh; y += 3.6) b.box(fx, y + 0.15, fz, 20, 0.3, 18, ang, [1, 1, 1, 1, 1, 1]);
      for (const [ox, oz] of [[-9, -8], [9, -8], [-9, 8], [9, 8], [0, 0], [0, -8], [0, 8], [-9, 0], [9, 0]]) {
        b.box(fx + ox * c + oz * s, fh / 2, fz - ox * s + oz * c, 0.6, fh, 0.6);
      }
      this.col.addBox(fx, fz, 10, 9, ang, -1, fh, 'building');
      this.col.addBox(x, z, 1.1, 1.1, 0, -1, H, 'pole');
    }
    const m = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 }));
    m.castShadow = true; m.receiveShadow = true;
    this.group.add(m);
    this.group.add(new THREE.Mesh(red.build(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
  }
}
