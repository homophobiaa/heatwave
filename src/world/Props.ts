import * as THREE from 'three';
import { bakedProp } from './propLibrary';
import { GeoBuilder } from '../utils/GeoBuilder';
import { RNG } from '../utils/math';
import { RoadNetwork } from './roads/RoadNetwork';
import { KINDS } from './roads/roadTypes';
import { StaticColliders, type Contact, type Col } from '../physics/Colliders';
import { shoreEast, MARINA, landSD, terrainHeight } from './geo';
import { inClearZone, type Spots } from './Buildings';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { createBillboardAtlas } from '../rendering/Atlases';
import { chunkedInstances, type InstSpec } from '../utils/chunked';
import { Breakables, type BreakKind } from './Breakables';
import { BEACH_CONFIG, CLUTTER_CONFIG, NIGHT_LIGHT } from '../config';

/** an overhead lamp's ground illuminance (cos^3 law), normalised to reach exactly zero at the edge */
function lampFalloffTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const h = NIGHT_LIGHT.lampHeight / (NIGHT_LIGHT.lampPoolSize / 2); // lamp height in pool radii
  const edge = Math.pow(1 + 1 / (h * h), -1.5);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
    const r = Math.hypot(dx, dy);
    const f = r >= 1 ? 0 : Math.max(0, (Math.pow(1 + (r * r) / (h * h), -1.5) - edge) / (1 - edge));
    const v = Math.round(255 * f);
    const o = (y * size + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

type Ref = { mesh: THREE.InstancedMesh; index: number };
type Inst = { x: number; y: number; z: number; ang: number; s?: number; color?: number; ref?: Ref; extra?: Ref[]; col?: Col };

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: Inst[], shadow = true): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  im.count = list.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  list.forEach((p, i) => {
    q.setFromAxisAngle(up, p.ang);
    const s = p.s ?? 1;
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(s, s, s));
    im.setMatrixAt(i, m);
    if (p.color !== undefined) im.setColorAt(i, new THREE.Color(p.color));
  });
  im.castShadow = shadow;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

function chunked(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: Inst[], shadow = true, far?: number) {
  const up = new THREE.Vector3(0, 1, 0);
  const specs = list.map((p) => ({
    matrix: new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion().setFromAxisAngle(up, p.ang), new THREE.Vector3(p.s ?? 1, p.s ?? 1, p.s ?? 1)),
    color: p.color !== undefined ? new THREE.Color(p.color) : undefined,
  }) as InstSpec);
  const g = chunkedInstances(geo, mat, specs, { cast: shadow, maxDist: far ?? (shadow ? 520 : 320) });
  // each instance learns its batch and slot, so a knocked-down prop can be hidden
  specs.forEach((s, i) => (list[i].ref = s.ref));
  return g;
}

/** a batch of props that can be knocked over: drawn instanced, and registered with Breakables */
function breakable(br: Breakables, kind: BreakKind, geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: Inst[], far?: number) {
  const g = chunked(geo, mat, list, true, far);
  br.add(kind, geo, mat, list);
  return g;
}

const vc = (color = 0xffffff) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, color });

/** offsets along the kerb (m) tried, in order, when a lamp or palm's spot must stay clear */
const SLIDE = [0, 3.5, -3.5, 7, -7];

export interface SignalHead { node: number; axis: 0 | 1; idx: number }

export class Props {
  /** props drawn from real models: name -> how many stand in the world (0 = the drawn fallback is in use) */
  baked: Record<string, number> = {};
  group = new THREE.Group();
  signals: SignalHead[] = [];
  signalLamps!: THREE.InstancedMesh;
  lampHeads!: THREE.InstancedMesh;
  lightPools!: THREE.InstancedMesh;
  nodeAxis = new Map<number, number[]>(); // node -> per-edge axis
  private rng = new RNG(99);

  /** street furniture cars can knock over */
  readonly breakables: Breakables;

  constructor(private net: RoadNetwork, private col: StaticColliders, private spots: Spots) {
    this.breakables = new Breakables(col);
    this.group.add(this.breakables.group);
  }

  private hits: Contact[] = [];
  /**
   * A street prop of radius r may not stand at (x, z): across a doorway or driveway, in a garage,
   * dealer or venue entrance (their reserved colliders), or (unless it belongs there) on a road.
   */
  private blocked(x: number, z: number, r: number, roadOk = false) {
    if (inClearZone(this.spots.clear, x, z, r)) return true;
    if (!roadOk && this.net.surfaceAt(x, z).type === 'road') return true;
    this.hits.length = 0;
    this.col.collideBox(x, z, r, r, 0, 0, 3, this.hits);
    return this.hits.some((h) => h.tag === 'reserved');
  }

  /** `pause` lets the loading screen repaint between streets */
  async build(pause: () => Promise<void> = async () => {}) {
    const net = this.net, r = this.rng;
    const lamps: Inst[] = [], palmsStreet: { x: number; z: number; s: number }[] = [];
    const benches: Inst[] = [], bins: Inst[] = [], hydrants: Inst[] = [], meters: Inst[] = [];
    // street clutter (real models only: without their files these lists are simply not drawn).
    // Its own random stream, so adding clutter never moves anything else in the world
    const clutter: Record<string, Inst[]> = { trashbag: [], box: [], woodcrate: [], tyre: [], barrel: [], utilitybox: [] };
    const cr = new RNG(9917);
    const hwLamps: Inst[] = [];
    for (const e of net.edges) {
      await pause();
      const k = KINDS[e.kind];
      const tA = net.nodes[e.a].trim + 6, tB = net.nodes[e.b].trim + 6;
      if (e.length - tA - tB < 4) continue;
      // street lamps
      let side = 1;
      for (let s0 = tA + r.range(0, 10); s0 < e.length - tB; s0 += k.lampSpacing) {
        // a lamp that would stand across a doorway or driveway moves along the kerb to the nearest free spot
        let s = s0;
        if (!k.barrier) {
          const off = e.halfW + 0.7;
          const at = (t: number) => { const q = net.pointAt(e, t); return this.blocked(q.x - q.tz * off * side, q.z + q.tx * off * side, 0.4, true); };
          s = SLIDE.map((d) => s0 + d).find((t) => t > tA && t < e.length - tB && !at(t)) ?? -1;
          if (s < 0) { side = -side; continue; }
        }
        const p = net.pointAt(e, s);
        const rx = -p.tz, rz = p.tx;
        if (k.barrier) {
          // median-style double lamp on highways/bridges
          const off = e.halfW + (k.sidewalk > 0 ? k.sidewalk : 0) - 0.6;
          for (const sd of e.kind === 'highway' ? [0] : [-1, 1]) {
            const ox = sd === 0 ? 0 : sd * off;
            hwLamps.push({ x: p.x + rx * ox, y: p.h + 0.15, z: p.z + rz * ox, ang: Math.atan2(p.tx, p.tz) + (sd >= 0 ? 0 : Math.PI), s: sd === 0 ? 1.1 : 1 });
          }
          continue;
        }
        const off = e.halfW + 0.7;
        const y = p.h + 0.16;
        const x = p.x + rx * off * side, z = p.z + rz * off * side;
        lamps.push({ x, y, z, ang: Math.atan2(-rx * side, -rz * side), col: this.col.addCircle(x, z, 0.22, y - 1, y + 9, 'pole') });
        side = -side;
      }
      if (e.elevated || k.sidewalk === 0) continue;
      // street palms
      const isl = e.kind === 'oceandrive' || e.kind === 'boulevard' || (e.kind === 'avenue' && (net.nodes[e.a].x > 300 || net.nodes[e.a].z < -560));
      if (isl || e.kind === 'street') {
        const sp = e.kind === 'oceandrive' ? 13 : e.kind === 'street' ? 22 : 17;
        for (let s = tA + 4; s < e.length - tB; s += sp) {
          const p = net.pointAt(e, s);
          const rx = -p.tz, rz = p.tx;
          for (const sd of [-1, 1]) {
            if (e.kind === 'oceandrive' && sd * rx < 0) continue; // only on the promenade side handled below
            const off = e.halfW + k.sidewalk - 1.2;
            const sc = r.range(0.95, 1.3);
            // slide along the sidewalk out of a doorway or driveway
            for (const d of SLIDE) {
              const t = s + d;
              if (t <= tA || t >= e.length - tB) continue;
              const q = d ? net.pointAt(e, t) : p;
              const x = q.x - q.tz * off * sd, z = q.z + q.tx * off * sd;
              if (landSD(x, z) < 2 || this.blocked(x, z, 0.8)) continue;
              palmsStreet.push({ x, z, s: sc });
              break;
            }
          }
          if (k.medianPalms && !this.blocked(p.x, p.z, 0.8, true)) palmsStreet.push({ x: p.x, z: p.z, s: r.range(1.0, 1.35) });
        }
      }
      // furniture
      for (let s = tA + 8; s < e.length - tB; s += r.range(20, 45)) {
        const p = net.pointAt(e, s);
        const rx = -p.tz, rz = p.tx;
        const sd = r.pick([-1, 1]);
        const off = e.halfW + 1.2;
        const x = p.x + rx * off * sd, z = p.z + rz * off * sd;
        const ang = Math.atan2(-rx * sd, -rz * sd);
        const t = r.next();
        const it = { x, y: p.h + 0.16, z, ang };
        const bx = p.x + rx * (off + 1.2) * sd, bz = p.z + rz * (off + 1.2) * sd;
        if (t < 0.3 ? this.blocked(bx, bz, 1.1) : this.blocked(x, z, 0.5)) continue;
        // a spot set back from the kerb, d metres along it and b metres further from the road
        const back = e.kind === 'local' || e.kind === 'street';
        const put = (name: string, d: number, b: number, turn = cr.range(0, Math.PI * 2), sc = cr.range(0.9, 1.1)) => {
          const cx = x + p.tx * d + rx * b * sd, cz = z + p.tz * d + rz * b * sd;
          if (this.blocked(cx, cz, 0.4)) return;
          clutter[name].push({ x: cx, y: it.y, z: cz, ang: turn, s: sc });
        };
        const roll = cr.next();
        if (back && roll < CLUTTER_CONFIG.stash) {
          // a stash by the wall: a barrel or two, a wooden crate, a couple of tyres
          put('barrel', 0, 1.3);
          if (cr.next() < 0.5) put('barrel', 0.75, 1.4);
          if (cr.next() < 0.7) put('woodcrate', -0.9, 1.35);
          if (cr.next() < 0.6) put('tyre', 1.6, 1.2);
          if (cr.next() < 0.3) put('tyre', 2.2, 1.35);
          continue;
        }
        if (roll > 1 - CLUTTER_CONFIG.utility) { put('utilitybox', 0, 0.5, ang, 1); continue; }
        if (t < 0.3) benches.push({ ...it, x: bx, z: bz, ang: ang + Math.PI });
        else if (t < 0.55) {
          bins.push(it);
          // rubbish that missed the bin
          if (back && cr.next() < CLUTTER_CONFIG.rubbish) {
            const n = 1 + Math.floor(cr.next() * 3);
            for (let i = 0; i < n; i++) put('trashbag', cr.range(0.55, 1.5) * (i % 2 ? -1 : 1), cr.range(0.1, 0.8));
            if (cr.next() < 0.6) put('box', cr.range(-1.8, 1.8), cr.range(0.5, 1.1));
          }
        } else if (t < 0.75) hydrants.push(it);
        else if (e.kind === 'oceandrive' || e.kind === 'avenue') meters.push(it);
      }
    }
    for (const p of palmsStreet) this.col.addCircle(p.x, p.z, 0.35, -1, 8, 'palm');
    this.spots.palms.push(...palmsStreet);

    const lampGeo = this.lampGeo(), lampMat = vc();
    this.group.add(chunked(lampGeo, lampMat, lamps));
    this.group.add(chunked(this.highwayLampGeo(), vc(), hwLamps));
    // lamp heads (emissive) & night light pools
    const heads: Inst[] = [];
    const pools: Inst[] = [];
    for (const l of lamps) {
      const hx = l.x + Math.sin(l.ang) * 2.3, hz = l.z + Math.cos(l.ang) * 2.3;
      heads.push({ x: hx, y: l.y + 8.05, z: hz, ang: l.ang });
      pools.push({ x: hx, y: l.y + 0.08, z: hz, ang: 0, s: 1 });
    }
    for (const l of hwLamps) {
      for (const sd of l.s === 1.1 ? [-1, 1] : [1]) {
        const hx = l.x + Math.sin(l.ang) * 2.6 * sd, hz = l.z + Math.cos(l.ang) * 2.6 * sd;
        heads.push({ x: hx, y: l.y + 10.9, z: hz, ang: l.ang });
        pools.push({ x: hx, y: l.y + 0.1, z: hz, ang: 0, s: 1.3 });
      }
    }
    const headMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    headMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(vec3(0.75,0.74,0.7), vec3(4.0,2.9,1.8), uNight);');
    };
    this.lampHeads = instanced(new THREE.BoxGeometry(0.5, 0.12, 0.9), headMat, heads, false);
    this.group.add(this.lampHeads);
    // Light pools are real light, not a glowing sheet: the blend multiplies what is already on
    // the ground (result = ground * (1 + light)), so bright paint and dark asphalt respond like
    // lit surfaces, and the falloff (an overhead lamp's cos^3 / r^2) reaches zero at the edge.
    const poolMat = new THREE.MeshBasicMaterial({
      map: lampFalloffTexture(), transparent: true, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    });
    poolMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
      sh.uniforms.uPool = { value: NIGHT_LIGHT.lampPool };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uPool;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = vec3(1.0, 0.78, 0.55) * diffuseColor.r * uNight * uPool;');
    };
    const poolGeo = new THREE.PlaneGeometry(NIGHT_LIGHT.lampPoolSize, NIGHT_LIGHT.lampPoolSize).rotateX(-Math.PI / 2);
    this.lightPools = instanced(poolGeo, poolMat, pools, false);
    this.lightPools.renderOrder = 3;
    this.group.add(this.lightPools);
    // a street lamp's head and pool go down with it (heads and pools start with the street lamps, in order)
    lamps.forEach((l, i) => (l.extra = [{ mesh: this.lampHeads, index: i }, { mesh: this.lightPools, index: i }]));
    this.breakables.add('lamp', lampGeo, lampMat, lamps);

    const br = this.breakables;
    // real models where they have been built (scripts/build_props.mjs), the drawn ones otherwise
    const real = (name: string, list: Inst[], drawn: () => THREE.BufferGeometry) => {
      const b = bakedProp(name);
      // a textured model keeps its own colours
      if (b) for (const it of list) it.color = undefined;
      this.baked[name] = b ? list.length : 0;
      return breakable(br, name as BreakKind, b ? b.geometry : drawn(), b ? b.material : vc(), list);
    };
    this.group.add(real('bench', benches, () => this.benchGeo()));
    this.group.add(real('bin', bins, () => this.binGeo()));
    this.group.add(real('hydrant', hydrants, () => this.hydrantGeo()));
    for (const [name, list] of Object.entries(clutter)) {
      const b = bakedProp(name);
      this.baked[name] = b ? list.length : 0;
      if (b && list.length) this.group.add(breakable(br, name, b.geometry, b.material, list, CLUTTER_CONFIG.far));
    }
    this.group.add(real('meter', meters, () => this.meterGeo()));

    this.buildSignals();
    this.buildBeach();
    this.buildSeating();
    this.buildMarina();
    this.buildBillboards();
    // AC units
    const acG = new GeoBuilder();
    acG.setColor(0xc8cacc); acG.box(0, 0.5, 0, 1.6, 1.0, 1.2);
    acG.setColor(0x555a60); acG.cylinder(0, 1.0, 0, 0.5, 0.02, 10, true);
    const ac = bakedProp('ac');
    this.baked.ac = ac ? this.spots.ac.length : 0;
    this.group.add(chunked(ac?.geometry ?? acG.build(), ac?.material ?? vc(), this.spots.ac.map((a) => ({ ...a })), true, ac ? CLUTTER_CONFIG.far : undefined));
    return this;
  }

  private lampGeo() {
    const b = new GeoBuilder();
    b.setColor(0x5d6166);
    b.cylinder(0, 0, 0, 0.16, 8.2, 8, true, 0.09);
    b.box(0, 8.1, 1.15, 0.12, 0.12, 2.4);
    b.setColor(0x9aa0a6);
    b.box(0, 8.05, 2.3, 0.55, 0.2, 1.0);
    b.setColor(0x3d4146);
    b.cylinder(0, 0, 0, 0.28, 0.6, 8, true);
    return b.build();
  }
  private highwayLampGeo() {
    const b = new GeoBuilder();
    b.setColor(0x8d9297);
    b.cylinder(0, 0, 0, 0.2, 11, 8, true, 0.12);
    b.box(0, 10.95, 1.3, 0.14, 0.14, 2.7);
    b.box(0, 10.95, -1.3, 0.14, 0.14, 2.7);
    b.box(0, 10.9, 2.6, 0.6, 0.22, 1.1);
    b.box(0, 10.9, -2.6, 0.6, 0.22, 1.1);
    return b.build();
  }
  private benchGeo() {
    const b = new GeoBuilder();
    b.setColor(0x7a4b2a); b.box(0, 0.45, 0, 1.8, 0.08, 0.5); b.box(0, 0.8, -0.24, 1.8, 0.4, 0.06);
    b.setColor(0x2c2f33); b.box(-0.8, 0.22, 0, 0.08, 0.45, 0.5); b.box(0.8, 0.22, 0, 0.08, 0.45, 0.5);
    return b.build();
  }
  private binGeo() {
    const b = new GeoBuilder();
    b.setColor(0x2b5e4a); b.cylinder(0, 0, 0, 0.32, 1.0, 10, true);
    b.setColor(0x1d1f22); b.cylinder(0, 1.0, 0, 0.35, 0.08, 10, true);
    return b.build();
  }
  private hydrantGeo() {
    const b = new GeoBuilder();
    b.setColor(0xd9c11e); b.cylinder(0, 0, 0, 0.16, 0.7, 8, true); b.box(0, 0.5, 0, 0.5, 0.12, 0.12);
    b.cylinder(0, 0.7, 0, 0.12, 0.12, 8, true, 0.04);
    return b.build();
  }
  private meterGeo() {
    const b = new GeoBuilder();
    b.setColor(0x34383d); b.cylinder(0, 0, 0, 0.05, 1.1, 6, true);
    b.setColor(0x8a9096); b.box(0, 1.25, 0, 0.2, 0.32, 0.14);
    return b.build();
  }

  private buildSignals() {
    const net = this.net;
    const poles: Inst[] = [];
    const heads: Inst[] = [];
    for (const n of net.nodes) {
      if (!n.signal) continue;
      // axis per edge
      const axes: number[] = [];
      let refAng = 0;
      n.edges.forEach((ei, i) => {
        const e = net.edges[ei];
        const p = net.endInfo(e, n.id, n.trim);
        const a = Math.atan2(p.tx, p.tz);
        if (i === 0) refAng = a;
        let d = Math.abs(((a - refAng) % Math.PI + Math.PI) % Math.PI);
        d = Math.min(d, Math.PI - d);
        axes.push(d < Math.PI / 4 ? 0 : 1);
        // pole on the right corner for traffic approaching along this edge
        const rx = -p.tz, rz = p.tx;
        const off = e.halfW + 1.0;
        // approaching traffic drives on the side with negative offset relative to tangent away from node
        const x = p.x - rx * off + p.tx * 1.5, z = p.z - rz * off + p.tz * 1.5;
        const ang = Math.atan2(rx, rz); // arm points across the road
        poles.push({ x, y: n.h, z, ang, s: 1 });
        this.col.addCircle(x, z, 0.25, -1, 7, 'pole');
        const armLen = Math.min(e.halfW + 0.5, 9);
        for (let h = 0; h < 3; h++) {
          // 3 lamps: red, yellow, green stacked
          const hx = x + rx * (armLen * 0.8), hz = z + rz * (armLen * 0.8);
          heads.push({ x: hx, y: n.h + 6.3 - h * 0.36, z: hz, ang: Math.atan2(p.tx, p.tz) });
          this.signals.push({ node: n.id, axis: axes[i] as 0 | 1, idx: h });
        }
      });
      this.nodeAxis.set(n.id, axes);
    }
    const pg = new GeoBuilder();
    pg.setColor(0x3a3e42);
    pg.cylinder(0, 0, 0, 0.18, 7, 8, true, 0.13);
    pg.box(0, 6.8, 3.5, 0.14, 0.14, 7);
    // signal housing (offset to match head positions roughly)
    this.group.add(chunked(pg.build(), vc(), poles));
    const housing = new GeoBuilder();
    housing.setColor(0x222326);
    housing.box(0, 0, 0, 0.42, 1.25, 0.32);
    const hInst = heads.filter((_, i) => i % 3 === 1).map((h) => ({ ...h }));
    this.group.add(chunked(housing.build(), vc(), hInst));
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.signalLamps = instanced(new THREE.SphereGeometry(0.13, 8, 6), lampMat, heads.map((h) => ({ ...h, x: h.x + Math.sin(h.ang) * 0.17, z: h.z + Math.cos(h.ang) * 0.17 })), false);
    for (let i = 0; i < heads.length; i++) this.signalLamps.setColorAt(i, new THREE.Color(0x111111));
    this.group.add(this.signalLamps);
  }

  /** phase: 0 = axis0 green, 1 = axis0 yellow, 2 = axis1 green, 3 = axis1 yellow */
  updateSignals(phaseOf: (node: number) => number) {
    if (!this.signalLamps) return;
    const c = new THREE.Color();
    const night = GLOBAL_UNIFORMS.uNight.value;
    const boost = 2.2 + night * 3;
    this.signals.forEach((s, i) => {
      const ph = phaseOf(s.node);
      let state: 0 | 1 | 2 = 0; // 0 red 1 yellow 2 green
      if (s.axis === 0) state = ph === 0 ? 2 : ph === 1 ? 1 : 0;
      else state = ph === 2 ? 2 : ph === 3 ? 1 : 0;
      const on = (s.idx === 0 && state === 0) || (s.idx === 1 && state === 1) || (s.idx === 2 && state === 2);
      const base = s.idx === 0 ? [1, 0.08, 0.05] : s.idx === 1 ? [1, 0.55, 0.05] : [0.1, 1, 0.45];
      const k = on ? boost : 0.06;
      c.setRGB(base[0] * k, base[1] * k, base[2] * k);
      this.signalLamps.setColorAt(i, c);
    });
    if (this.signalLamps.instanceColor) this.signalLamps.instanceColor.needsUpdate = true;
  }

  private buildBeach() {
    const r = this.rng;
    const umbrellas: Inst[] = [], towers: Inst[] = [], chairs: Inst[] = [];
    const colors = [0xff5c8a, 0x2ec4b6, 0xffbe3d, 0x6a5cff, 0xff7f50, 0xffffff];
    for (let z = -1200; z < 1200; z += 6) {
      const sx = shoreEast(z);
      if (r.chance(0.55)) {
        const x = sx - r.range(30, 110);
        const ang = r.range(0, Math.PI * 2);
        umbrellas.push({ x, y: terrainHeight(x, z), z, ang, color: r.pick(colors) });
        if (r.chance(0.7)) chairs.push({ x: x + 1.2, y: terrainHeight(x, z), z: z + r.range(-1, 1), ang: Math.PI / 2 + r.range(-0.3, 0.3), color: r.pick(colors) });
      }
      if (Math.abs(((z + 1200) % 220)) < 6) {
        const x = sx - 60;
        towers.push({ x, y: 0, z, ang: -Math.PI / 2, color: r.pick([0xff6fa8, 0x34d1bf, 0xffd23f, 0x8a7bff, 0xff8c42]) });
        this.col.addBox(x, z, 2.2, 2.2, 0, -1, 5, 'building');
      }
    }
    this.dressBeach(umbrellas, towers);
    // umbrella
    const u = new GeoBuilder();
    u.setColor(0xffffff);
    u.cylinder(0, 0, 0, 0.04, 2.4, 6, false);
    u.cylinder(0, 2.0, 0, 1.5, 0.55, 12, false, 0.05);
    const canopy = bakedProp('umbrella');
    this.baked.umbrella = canopy ? umbrellas.length : 0;
    this.group.add(chunked(canopy?.geometry ?? u.build(), canopy?.material ?? new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, vertexColors: true }), umbrellas));
    const ch = new GeoBuilder();
    ch.setColor(0xffffff);
    ch.box(0, 0.3, 0, 0.7, 0.08, 1.4); ch.box(0, 0.55, -0.75, 0.7, 0.08, 0.6);
    const lounger = bakedProp('lounger');
    this.baked.lounger = lounger ? chairs.length : 0;
    this.group.add(chunked(lounger?.geometry ?? ch.build(), lounger?.material ?? vc(), chairs));
    // Miami-style lifeguard tower
    const t = new GeoBuilder();
    t.setColor(0xdddddd);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) t.box(x * 1.1, 1.2, z * 1.1, 0.15, 2.4, 0.15);
    t.setColor(0xffffff);
    t.box(0, 2.4, 0, 3.2, 0.2, 3.2);
    t.box(0, 2.45, 2.2, 1.0, 0.1, 2.5);
    t.setColor(0xffffff); // tinted by instance colour
    t.box(0, 3.5, -0.2, 2.6, 2.0, 2.4);
    t.box(0, 4.65, -0.2, 3.0, 0.3, 2.9);
    t.setColor(0x7fd6ff);
    t.box(0, 3.7, 1.0, 2.0, 0.9, 0.05);
    this.group.add(chunked(t.build(), vc(), towers));
    // volleyball nets
    const net = new GeoBuilder();
    net.setColor(0xeeeeee);
    net.box(-4.5, 1.2, 0, 0.1, 2.4, 0.1); net.box(4.5, 1.2, 0, 0.1, 2.4, 0.1); net.box(0, 2.1, 0, 9, 0.7, 0.03);
    const nets: Inst[] = [];
    for (const z of [-500, -80, 320, 760]) nets.push({ x: shoreEast(z) - 95, y: 0, z, ang: Math.PI / 2 });
    this.group.add(chunked(net.build(), vc(), nets));
    // beach palms / promenade palms
    for (let z = -1150; z < 1150; z += 11) {
      const x = 700 + Math.sin(z * 0.05) * 6 + r.range(-3, 3);
      if (landSD(x, z) > 5) { this.spots.palms.push({ x, z, s: r.range(1.0, 1.45), lean: r.range(0, 0.25) }); this.col.addCircle(x, z, 0.35, -1, 8, 'palm'); }
      if (r.chance(0.3)) {
        const x2 = shoreEast(z) - r.range(140, 165);
        this.spots.palms.push({ x: x2, z: z + r.range(-4, 4), s: r.range(0.9, 1.3), lean: r.range(0.1, 0.4) });
      }
    }
  }

  /**
   * Beach dressing from real models (docs/ASSET_LIBRARY_PLAN.md, stage 3): plastic chairs by the
   * umbrellas, a lifebuoy on every lifeguard tower, rocks near the waterline, picnic tables at the
   * back of the sand and marker buoys offshore. Each kind is skipped when its file is missing.
   */
  private dressBeach(umbrellas: Inst[], towers: Inst[]) {
    const C = BEACH_CONFIG, r = new RNG(5521);
    const add = (name: string, list: Inst[], far?: number, shadow = true) => {
      const b = bakedProp(name);
      this.baked[name] = b ? list.length : 0;
      if (b && list.length) this.group.add(chunked(b.geometry, b.material, list, shadow, far));
      return !!b;
    };
    const chairs: Inst[] = [];
    for (const u of umbrellas) {
      if (!r.chance(C.chairs)) continue;
      const n = r.chance(0.4) ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const a = r.range(0, Math.PI * 2), d = r.range(1.1, 1.9);
        const x = u.x + Math.sin(a) * d, z = u.z + Math.cos(a) * d;
        // facing the sea, more or less
        chairs.push({ x, y: terrainHeight(x, z), z, ang: Math.PI / 2 + r.range(-0.7, 0.7) });
      }
    }
    add('plasticchair', chairs, C.far);
    // the ring hangs on the side wall of the tower's cabin
    add('lifebuoy', towers.map((t) => {
      const c = Math.cos(t.ang), sn = Math.sin(t.ang), lx = 1.38, lz = -0.2;
      return { x: t.x + lx * c + lz * sn, y: 3.0, z: t.z - lx * sn + lz * c, ang: t.ang + Math.PI / 2 };
    }), C.far, false);
    const rocks: Inst[] = [], tables: Inst[] = [], buoys: Inst[] = [];
    for (let z = -1180; z < 1180; z += 14) {
      const sx = shoreEast(z);
      if (r.chance(C.rocks)) {
        const x = sx - r.range(6, 26), s = r.range(0.7, 2.1);
        if (landSD(x, z) > 2) { rocks.push({ x, y: terrainHeight(x, z) - 0.08 * s, z, ang: r.range(0, Math.PI * 2), s }); this.col.addCircle(x, z, 0.55 * s, -1, 0.5 * s, 'wall'); }
      }
      if (r.chance(C.picnic)) {
        const x = sx - r.range(116, 132), ang = r.range(-0.3, 0.3);
        if (landSD(x, z) > 5 && !this.blocked(x, z, 1.8)) { tables.push({ x, y: terrainHeight(x, z), z, ang }); this.col.addBox(x, z, 1.1, 1.5, ang, -1, 0.8, 'wall'); }
      }
      if (r.chance(C.buoys)) buoys.push({ x: sx + r.range(70, 160), y: -0.1, z: z + r.range(-5, 5), ang: r.range(0, Math.PI * 2) });
    }
    add('rocks', rocks);
    if (bakedProp('picnictop') && bakedProp('picnicbase')) { add('picnictop', tables, 260); add('picnicbase', tables.map((t) => ({ ...t })), 260); }
    add('buoy', buoys, 420, false);
  }

  private buildSeating() {
    const tables: Inst[] = [], umb: Inst[] = [];
    const r = this.rng;
    const colors = [0xffffff, 0xff6f91, 0x2ec4b6, 0xffc93c, 0x1b998b];
    for (const s of this.spots.seating) {
      tables.push({ x: s.x, y: 0.16, z: s.z, ang: s.ang });
      umb.push({ x: s.x, y: 0.16, z: s.z, ang: s.ang, color: r.pick(colors) });
    }
    // a real bistro table with its two chairs where the models are there, the drawn set otherwise
    const table = bakedProp('cafetable'), seats = bakedProp('cafechairs');
    this.baked.cafetable = this.baked.cafechairs = table && seats ? tables.length : 0;
    if (table && seats) {
      this.group.add(chunked(table.geometry, table.material, tables, true, BEACH_CONFIG.cafeFar));
      this.group.add(chunked(seats.geometry, seats.material, tables.map((t) => ({ ...t })), true, BEACH_CONFIG.cafeFar));
    } else {
      const t = new GeoBuilder();
      t.setColor(0xf2f2f2); t.cylinder(0, 0, 0, 0.45, 0.75, 10, true);
      t.setColor(0x333333);
      for (const a of [0, 1.57, 3.14, 4.71]) t.box(Math.cos(a) * 0.9, 0.25, Math.sin(a) * 0.9, 0.4, 0.5, 0.4);
      this.group.add(chunked(t.build(), vc(), tables));
    }
    const u = new GeoBuilder();
    u.setColor(0xffffff);
    u.cylinder(0, 0, 0, 0.04, 2.5, 6, false);
    u.cylinder(0, 2.1, 0, 1.7, 0.45, 4, false, 0.05, Math.PI / 4);
    this.group.add(chunked(u.build(), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }), umb));
  }

  private buildMarina() {
    const r = this.rng;
    const dock = new GeoBuilder();
    dock.setColor(0xb08a62);
    const boats: Inst[] = [];
    // main boardwalk along south edge + finger piers
    const z0 = MARINA.z1 - 4;
    dock.box((MARINA.x0 + MARINA.x1) / 2 + 30, 0.4, z0, MARINA.x1 - MARINA.x0 + 60, 0.3, 6);
    for (let x = MARINA.x0 + 20; x < MARINA.x1 + 60; x += 28) {
      dock.box(x, 0.35, z0 - 45, 2.5, 0.25, 84);
      for (const sd of [-1, 1]) for (let k = 0; k < 4; k++) {
        if (r.chance(0.8)) boats.push({ x: x + sd * 8, y: -0.25, z: z0 - 15 - k * 20, ang: Math.PI / 2 * sd + Math.PI / 2, s: r.range(0.8, 1.4), color: r.pick([0xffffff, 0xf4f4f4, 0x1d2c4a, 0xffffff]) });
      }
    }
    const dm = new THREE.Mesh(dock.build(), vc());
    dm.receiveShadow = true; dm.castShadow = true;
    this.group.add(dm);
    // decorative boats in the bay
    for (let i = 0; i < 26; i++) {
      const x = r.range(-40, 330), z = r.range(-1300, 1300);
      if (landSD(x, z) < -25 && Math.abs(z + 620) > 40 && Math.abs(z - 450) > 40) boats.push({ x, y: -0.25, z, ang: r.range(0, 6.28), s: r.range(1, 2.2), color: 0xffffff });
    }
    for (let i = 0; i < 14; i++) {
      const z = r.range(-1300, 1300), x = shoreEast(z) + r.range(120, 600);
      boats.push({ x, y: -0.25, z, ang: r.range(0, 6.28), s: r.range(1.4, 2.6), color: 0xffffff });
    }
    this.group.add(chunked(this.yachtGeo(), vc(), boats));
  }

  private yachtGeo() {
    const b = new GeoBuilder();
    // hull: tapered lofted box
    const L = 14, W = 4.2;
    const shape = new THREE.Shape();
    shape.moveTo(-W / 2, -L / 2);
    shape.lineTo(W / 2, -L / 2);
    shape.lineTo(W / 2, L * 0.15);
    shape.quadraticCurveTo(W / 2, L * 0.42, 0, L / 2);
    shape.quadraticCurveTo(-W / 2, L * 0.42, -W / 2, L * 0.15);
    shape.closePath();
    const hull = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: false });
    hull.rotateX(Math.PI / 2);
    hull.translate(0, 1.6, 0);
    b.setColor(0xffffff);
    b.geometry(hull, new THREE.Matrix4());
    b.setColor(0x1b2a3c);
    b.box(0, 0.25, 0, W * 0.98, 0.5, L * 0.85);
    b.setColor(0xf6f6f6);
    b.box(0, 2.3, -1.5, W * 0.75, 1.4, L * 0.45);
    b.setColor(0x26313d);
    b.box(0, 2.4, -1.0, W * 0.77, 0.5, L * 0.38);
    b.setColor(0xf6f6f6);
    b.box(0, 3.3, -2.2, W * 0.55, 0.8, L * 0.25);
    b.setColor(0xa0815a);
    b.box(0, 1.62, -L * 0.42, W * 0.9, 0.05, 1.6);
    return b.build();
  }

  private buildBillboards() {
    const atlas = createBillboardAtlas();
    const r = this.rng;
    const frame = new GeoBuilder();
    const face = new GeoBuilder();
    const net = this.net;
    let idx = 0;
    const add = (x: number, z: number, y: number, ang: number, ad: number, w: number, h: number, pole: boolean) => {
      frame.setColor(0x4a4e54);
      if (pole) {
        frame.cylinder(x, 0, z, 0.5, y, 10, false);
        this.col.addCircle(x, z, 0.6, -1, y, 'pole');
      }
      const c = Math.cos(ang), s = Math.sin(ang);
      frame.box(x, y + h / 2, z, w + 0.6, h + 0.6, 0.5, ang);
      const uv = atlas.uvOf(ad);
      const P = (lx: number, ly: number) => [x + lx * c + 0.27 * s, y + h / 2 + ly, z - lx * s + 0.27 * c];
      const i0 = face.vert(...(P(-w / 2, -h / 2) as [number, number, number]), s, 0, c, uv.u0, uv.v0);
      face.vert(...(P(w / 2, -h / 2) as [number, number, number]), s, 0, c, uv.u1, uv.v0);
      face.vert(...(P(w / 2, h / 2) as [number, number, number]), s, 0, c, uv.u1, uv.v1);
      face.vert(...(P(-w / 2, h / 2) as [number, number, number]), s, 0, c, uv.u0, uv.v1);
      face.quadIdx(i0, i0 + 1, i0 + 2, i0 + 3);
    };
    // big billboards along the turnpike and avenues
    for (const e of net.edges) {
      if (e.kind === 'highway') {
        for (let s = 120; s < e.length - 60; s += 260) {
          const p = net.pointAt(e, s);
          const sd = r.pick([-1, 1]);
          const off = e.halfW + 18;
          const x = p.x - p.tz * off * sd, z = p.z + p.tx * off * sd;
          if (this.col.raycast(x - 1, 2, z - 1, x + 1, 2, z + 1) < 1) continue;
          const ang = Math.atan2(p.tx, p.tz) + (r.chance(0.5) ? 0 : Math.PI) + sd * 0.35;
          add(x, z, 12, ang, idx++ % atlas.adCount, 14, 7, true);
        }
        // overhead gantry sign
        const p = net.pointAt(e, e.length * 0.5);
        const ang = Math.atan2(p.tx, p.tz) + Math.PI;
        const rx = -p.tz, rz = p.tx;
        frame.setColor(0x8a8f95);
        for (const sd of [-1, 1]) frame.cylinder(p.x + rx * (e.halfW + 1) * sd, p.h, p.z + rz * (e.halfW + 1) * sd, 0.3, 7.5, 8, false);
        frame.box(p.x, p.h + 7.4, p.z, 0.4, 0.4, e.halfW * 2 + 2, ang + Math.PI / 2);
        add(p.x + rx * 5, p.z + rz * 5, p.h + 5.2, ang, atlas.highwaySigns[r.int(0, 1)], 8, 4, false);
      }
    }
    for (const [x, z, a] of [[-150, -100, -1.2], [-720, -620, 0], [380, -100, 1.57], [-860, 300, 1.57], [-200, 700, 3.14]] as [number, number, number][]) {
      add(x, z, 8, a, idx++ % atlas.adCount, 12, 6, true);
    }
    this.group.add(new THREE.Mesh(frame.build(), vc()));
    const fm = new THREE.MeshStandardMaterial({ map: atlas.tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: atlas.tex, emissiveIntensity: 0.15 });
    fm.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 1.0 + uNight * 6.0;');
    };
    this.group.add(new THREE.Mesh(face.build(), fm));
  }
}
