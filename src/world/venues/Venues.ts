import * as THREE from 'three';
import { GeoBuilder } from '../../utils/GeoBuilder';
import { RNG } from '../../utils/math';
import { RoadNetwork } from '../roads/RoadNetwork';
import { findPlot, plotToWorld, worldToPlot, type Plot } from '../plots';
import { StaticColliders, type Col } from '../../physics/Colliders';
import { CharacterVisual } from '../../characters/CharacterRig';
import { Part, bit, type Look } from '../../characters/Body';
import { GLOBAL_UNIFORMS } from '../../rendering/shaderChunks';
import { VENUE_CONFIG } from '../../config';
import { furnish, pump, type Fit, type Room, type VenueKind } from './furnish';
import { Dancer, dancerBody, type DancerBody } from '../../characters/Dancer';
import { settings } from '../../core/Settings';

type DoorType = 'slide' | 'swing' | 'double';
type Windows = 'store' | 'house' | 'slots' | 'high' | 'none';

interface Spec {
  /** footprint along the road and away from it, ceiling height, wall top (m) */
  W: number; D: number; H: number; top: number;
  /** a forecourt in front of the building, inside the plot */
  front?: number;
  door: { x: number; w: number; h: number; type: DoorType };
  car?: { x: number; w: number; h: number };
  win: Windows;
  floor: number; tile: number; inner: number; ceil: number;
  /** storeys above the ground floor drawn on the outside */
  storeys?: number;
  awning?: boolean;
  canopy?: boolean;
  light: number;
}

const T = 0.3;

const SPECS: Record<VenueKind, Spec> = {
  shop: { W: 14, D: 12, H: 3.6, top: 4.8, door: { x: 3.6, w: 2.0, h: 2.4, type: 'slide' }, win: 'store', floor: 0xe9e7e1, tile: 0.6, inner: 0xf3f1ec, ceil: 0xf6f6f4, awning: true, light: 0xf4f8ff },
  petrol: { W: 12, D: 9, H: 3.4, top: 4.6, front: 12, door: { x: 3.2, w: 1.8, h: 2.4, type: 'slide' }, win: 'store', floor: 0xe6e4de, tile: 0.6, inner: 0xf2f0ea, ceil: 0xf6f6f4, light: 0xf4f8ff },
  cafe: { W: 12, D: 11, H: 3.6, top: 4.8, door: { x: 3.0, w: 1.1, h: 2.3, type: 'swing' }, win: 'store', floor: 0x9b6b45, tile: 0, inner: 0xeadfcc, ceil: 0xf1ebe0, awning: true, light: 0xffe2b8 },
  hotel: { W: 20, D: 14, H: 5.4, top: 19, door: { x: 0, w: 2.4, h: 3.0, type: 'double' }, win: 'store', floor: 0xeee8dc, tile: 1.2, inner: 0xf1e8d8, ceil: 0xf7f1e6, storeys: 4, canopy: true, light: 0xffe6c4 },
  house: { W: 13, D: 10, H: 3.0, top: 3.9, door: { x: -2.6, w: 1.0, h: 2.2, type: 'swing' }, win: 'house', floor: 0xa47551, tile: 0, inner: 0xf3eee5, ceil: 0xf7f4ee, light: 0xffe2b8 },
  apartment: { W: 10, D: 10, H: 3.0, top: 12, door: { x: 2.6, w: 1.0, h: 2.2, type: 'swing' }, win: 'house', floor: 0xb08960, tile: 0, inner: 0xf1ede6, ceil: 0xf7f4ee, storeys: 2, light: 0xffe2b8 },
  club: { W: 18, D: 16, H: 5.0, top: 7.2, door: { x: -5.5, w: 1.6, h: 2.5, type: 'double' }, win: 'none', floor: 0x17171b, tile: 1.0, inner: 0x1c1a22, ceil: 0x141317, canopy: true, light: 0xff4fb0 },
  stripclub: { W: 18, D: 16, H: 5.0, top: 7.2, door: { x: 3.0, w: 1.6, h: 2.5, type: 'double' }, win: 'none', floor: 0x120f14, tile: 1.0, inner: 0x1e1220, ceil: 0x120d14, canopy: true, light: 0xff5fb8 },
  warehouse: { W: 21, D: 16, H: 7, top: 8.2, door: { x: 5.0, w: 1.1, h: 2.3, type: 'swing' }, car: { x: -3.5, w: 4.6, h: 4.6 }, win: 'high', floor: 0x8d8d88, tile: 0, inner: 0xc2c4c0, ceil: 0x9ea2a6, light: 0xf4f8ff },
  parking: { W: 22, D: 16, H: 3.2, top: 7.2, door: { x: 7.8, w: 1.2, h: 2.2, type: 'swing' }, car: { x: -4.5, w: 5.5, h: 2.8 }, win: 'slots', floor: 0x7b7c7a, tile: 0, inner: 0xb5b5ae, ceil: 0xaeb0ac, storeys: 1, light: 0xeef6ff },
};

/** one blurb per kind for the map */
const BLURB: Record<VenueKind, string> = {
  shop: 'A corner store open late: drinks, snacks and a cold fridge wall. Walk in through the sliding doors.',
  petrol: 'Fuel pumps under a canopy and a shop inside. Walk in through the sliding doors.',
  cafe: 'Coffee, pastries and a seat by the window. Walk in.',
  hotel: 'A grand Art Deco lobby with a marble floor, a chandelier and reception. Walk in through the double doors.',
  house: 'A family bungalow: living room, kitchen and bedroom. Walk in through the front door.',
  apartment: 'A ground-floor studio flat in an Art Deco block. Walk in through the front door.',
  club: 'A nightclub with a light-up dance floor, a DJ and a neon bar. Walk in.',
  stripclub: 'A gentlemen’s club: a pole stage with a runway, a bar and a private booth at the back. Walk in, take a seat by the stage or press E in the booth for a private dance.',
  warehouse: 'Racks, pallets and a forklift by the docks. Walk in by the side door or drive through the loading bay.',
  parking: 'A covered car park. Drive in through the entrance, or walk in by the side door.',
};

const PASTEL = [0xf3e3c3, 0xb9e4f0, 0xf6c9d6, 0xcdeccf, 0xfff1c9, 0xd8cdf2, 0xf9d5b8];
const ACCENT = [0x14b8a6, 0xe0457b, 0x6a5cff, 0xff6a3d, 0x1d8fe0, 0xd4af37];
const NEON = [0x2ee6d6, 0xff5cc8, 0xffd36e, 0x8a5cff, 0x5ef08a];

/** dark night venues with neon (the nightclub and the strip club) */
const clubby = (k: VenueKind) => k === 'club' || k === 'stripclub';

export const venueBlurb = (k: VenueKind) => BLURB[k];

export interface Venue {
  kind: VenueKind;
  name: string;
  spec: Spec;
  x: number; z: number; y: number; ang: number;
  /** the door, in the world, and where to stand in front of it */
  door: { x: number; z: number };
  front: { x: number; z: number };
  room: Room;
  inside: THREE.Group;
  leaves: { obj: THREE.Object3D; type: DoorType; side: number; base: number; w: number }[];
  open: number;
  staffSpots: Fit['staff'];
  staff: CharacterVisual[] | null;
  dance: THREE.Mesh | null;
  /** strip club: where the dancers work, the private booth seat, and the dancers once built */
  dancerSpots: NonNullable<Fit['dancers']>;
  booth: Fit['booth'] | null;
  dancers: Dancer[] | null;
  /** the dancer who works the private booth */
  vip: Dancer | null;
}

/** a private dance in progress */
export interface LapDance { v: Venue; t: number }

const LOOKS: Record<string, Look> = {
  clerk: { mask: bit(Part.TorsoM) | bit(Part.SleeveShort) | bit(Part.Trousers) | bit(Part.HairShort) | bit(Part.Brows) | bit(Part.Cap), skin: 0x8d5a3b, top: 0xd62839, bottom: 0x22252b, shoes: 0x111111, hair: 0x1a120c, accent: 0xffffff, build: 1.05, height: 1.0 },
  barista: { mask: bit(Part.TorsoF) | bit(Part.SleeveShort) | bit(Part.Trousers) | bit(Part.HairPony) | bit(Part.Brows), skin: 0xe0ac86, top: 0x1d1d1f, bottom: 0x2b2b2e, shoes: 0x111111, hair: 0x4a2a14, accent: 0xc9a77c, build: 0.95, height: 0.98 },
  reception: { mask: bit(Part.TorsoM) | bit(Part.SleeveLong) | bit(Part.Trousers) | bit(Part.HairShort) | bit(Part.Brows), skin: 0xc68a62, top: 0x1f2a44, bottom: 0x1a1f2b, shoes: 0x0e0e0e, hair: 0x20140c, accent: 0xd4af37, build: 1.0, height: 1.02 },
  bar: { mask: bit(Part.TorsoF) | bit(Part.SleeveLong) | bit(Part.Trousers) | bit(Part.HairBun) | bit(Part.Brows), skin: 0xb07650, top: 0x101012, bottom: 0x101012, shoes: 0x0e0e0e, hair: 0x14100c, accent: 0xff5cc8, build: 0.95, height: 1.0 },
  dj: { mask: bit(Part.TorsoM) | bit(Part.SleeveShort) | bit(Part.Trousers) | bit(Part.HairCurly) | bit(Part.Shades) | bit(Part.Brows), skin: 0x6e4630, top: 0xf4f1ea, bottom: 0x15151a, shoes: 0xffffff, hair: 0x0e0b09, accent: 0x2ee6d6, build: 1.0, height: 1.0 },
  worker: { mask: bit(Part.TorsoM) | bit(Part.SleeveShort) | bit(Part.Trousers) | bit(Part.HairBuzz) | bit(Part.Beard) | bit(Part.Brows), skin: 0xd9a07a, top: 0xf2d22e, bottom: 0x2c3e5a, shoes: 0x3a2a1a, hair: 0x5a3a1a, accent: 0xff7a00, build: 1.12, height: 1.03 },
  resident: { mask: bit(Part.TorsoF) | bit(Part.SleeveShort) | bit(Part.Shorts) | bit(Part.HairWavy) | bit(Part.Brows), skin: 0xf0c8a8, top: 0x8ecae6, bottom: 0xf4f1ea, shoes: 0xffffff, hair: 0xc9a25a, accent: 0xffb703, build: 0.95, height: 0.97 },
};

const DANCE_VS = /* glsl */ `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DANCE_FS = /* glsl */ `
uniform float uTime; uniform vec2 uSize; varying vec2 vP;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = vP + uSize * 0.5;
  vec2 cell = floor(p / 0.8), f = fract(p / 0.8);
  float beat = floor(uTime * 2.1);
  float r = h(cell + beat * 0.37);
  vec3 c = r < 0.25 ? vec3(1.0, 0.18, 0.6) : r < 0.5 ? vec3(0.18, 0.9, 0.84) : r < 0.75 ? vec3(1.0, 0.82, 0.3) : vec3(0.5, 0.3, 1.0);
  float on = step(0.45, h(cell * 1.7 + beat));
  float pulse = 0.6 + 0.4 * (1.0 - fract(uTime * 2.1));
  float edge = smoothstep(0.0, 0.06, f.x) * smoothstep(0.0, 0.06, f.y) * smoothstep(1.0, 0.94, f.x) * smoothstep(1.0, 0.94, f.y);
  vec3 col = mix(vec3(0.03), c * (0.25 + 1.6 * on * pulse), edge);
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * Enterable buildings: shops, petrol stations, cafés, a hotel lobby, houses, a flat, a club, a
 * warehouse and a car park. Each claims a roadside plot before the city is built, like the
 * garages and dealerships, and has a real doorway, a furnished room with colliders, doors that
 * open for the player, and staff. Shells are merged into a few world meshes; the furniture of
 * each venue is drawn (and its staff animated) only near the camera.
 */
export class Venues {
  group = new THREE.Group();
  list: Venue[] = [];
  private light = new THREE.PointLight(0xffffff, 0, 20, 1.4);
  /** a warm wash over a strip club's stage (on while the player is in or at one) */
  private stageLight = new THREE.PointLight(0xffc6dc, 0, 9, 1.2);
  private reserved: Col[] = [];
  private mats = {
    shell: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fd8e0, roughness: 0.05, metalness: 0.85, transparent: true, opacity: 0.2, depthWrite: false, envMapIntensity: 1.3, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    window: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.6 }),
    ceil: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    furn: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }),
    frame: new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }),
    sign: new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true }),
  };
  private signs: { name: string; bg: string; fg: string }[] = [];

  constructor(private net: RoadNetwork, private colliders: StaticColliders) {
    this.group.name = 'venues';
    this.group.add(this.light, this.stageLight);
    // windows above the shop floors light up at night (their vertex colour is the lit colour)
    // a ceiling only sees light bounced off the floor: fake that bounce so rooms do not look capped in brown
    this.mats.ceil.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * 0.34;');
    };
    this.mats.window.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * uNight * 1.5;\ndiffuseColor.rgb = mix(vec3(0.06, 0.08, 0.1), diffuseColor.rgb * 0.3, uNight);');
    };
  }

  /** claim plots and build everything; parked cars inside car parks go into `parked` */
  build(parked: { x: number; z: number; ang: number; h: number }[]) {
    const S = new GeoBuilder(), GL = new GeoBuilder(), GW = new GeoBuilder(), WN = new GeoBuilder(), SG = new GeoBuilder(), CE = new GeoBuilder();
    VENUE_CONFIG.sites.forEach((site, i) => {
      const spec = SPECS[site.kind];
      const DT = spec.D + (spec.front ?? 0);
      const path = spec.front ? { width: 9, offset: 0 } : spec.car ? { width: spec.car.w, offset: spec.car.x } : { width: spec.door.w + 1.2, offset: spec.door.x };
      // big footprints may need a wider search
      let plot: ReturnType<typeof findPlot> = null;
      for (const at of [site.at, ...(site.alt ?? [])]) for (const k of [1, 2]) if (!plot?.drive) plot = findPlot(this.net, this.colliders, at[0], at[1], { width: spec.W, depth: DT, setback: 0.6, radius: VENUE_CONFIG.searchRadius * k, drive: path });
      if (!plot?.drive) return;
      const name = site.name || (site.kind === 'house' ? '' : site.kind);
      this.create(site.kind, name, spec, plot, i, { S, GL, GW, WN, SG, CE }, parked);
      this.reserved.push(this.colliders.addBox(plot.drive.x, plot.drive.z, path.width / 2 + 0.5, plot.drive.len / 2 + 1, plot.ang, -1, 6, 'reserved'));
      if (spec.front) {
        const fc = plotToWorld(plot, 0, DT / 2 - spec.front / 2);
        this.reserved.push(this.colliders.addBox(fc.x, fc.z, spec.W / 2, spec.front / 2, plot.ang, -1, 6, 'reserved'));
      }
    });
    const add = (B: GeoBuilder, m: THREE.Material, shadow: boolean) => {
      if (!B.count) return;
      const mesh = new THREE.Mesh(B.build(), m);
      mesh.castShadow = shadow; mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    add(S, this.mats.shell, true);
    add(WN, this.mats.window, false);
    add(CE, this.mats.ceil, false);
    add(GL, this.mats.glass, false);
    add(GW, this.mats.glow, false);
    this.mats.sign.map = this.signAtlas();
    add(SG, this.mats.sign, false);
    return this;
  }

  /** let street furniture and parked cars back once the world is decorated */
  releaseReserved() {
    for (const c of this.reserved) this.colliders.disable(c);
    this.reserved = [];
  }

  /** keep parked cars off forecourts, loading bays and the pavement before a door */
  keepsClear(x: number, z: number) {
    return this.list.every((v) => {
      const l = worldToPlot(v, x, z);
      const DT = v.spec.D + (v.spec.front ?? 0), zf = -DT / 2 + v.spec.D;
      return !(Math.abs(l.lx) < v.spec.W / 2 + 2 && l.lz > zf - 0.2 && l.lz < DT / 2 + 8);
    });
  }

  /** the venue whose room contains (x, z), if any */
  inside(x: number, z: number): Venue | null {
    for (const v of this.list) {
      const l = worldToPlot(v, x, z);
      if (Math.abs(l.lx) < v.room.hx && l.lz > v.room.zb && l.lz < v.room.zf) return v;
    }
    return null;
  }

  private create(kind: VenueKind, name: string, spec: Spec, p: Plot, idx: number, B: Record<'S' | 'GL' | 'GW' | 'WN' | 'SG' | 'CE', GeoBuilder>, parked: { x: number; z: number; ang: number; h: number }[]) {
    const rng = new RNG(1000 + idx * 77);
    const y0 = p.y + 0.06;
    const DT = spec.D + (spec.front ?? 0);
    const ZB = -DT / 2, ZF = ZB + spec.D, zc = (ZB + ZF) / 2;
    const W = spec.W, hw = W / 2, H = spec.H, top = spec.top;
    const pastel = clubby(kind) ? 0x2a2233 : kind === 'warehouse' ? 0xb8bcc0 : kind === 'parking' ? 0xd9d6cf : rng.pick(PASTEL);
    const accent = rng.pick(ACCENT), neon = rng.pick(NEON);
    const { S, GL, GW, WN, SG, CE } = B;
    for (const b of [S, GL, GW, WN, SG, CE]) b.frame(p.x, y0, p.z, p.ang);
    const room: Room = { hx: hw - T, zb: ZB + T, zf: ZF - T, h: H, dx: spec.door.x, dw: spec.door.w, car: spec.car };
    const cols: Col[] = [];
    const col = (x: number, z: number, hx: number, hz: number, a: number, ya: number, yb: number, tag = 'venue') => {
      const w = plotToWorld(p, x, z);
      cols.push(this.colliders.addBox(w.x, w.z, hx, hz, p.ang + a, y0 + ya, y0 + yb, tag));
    };
    const box = (G: GeoBuilder, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, faces = [1, 1, 1, 1, 1, 0], side?: (f: number) => void) => { G.setColor(c); G.box(x, y, z, sx, sy, sz, 0, faces, side); };
    const inner = (face: number, c: number) => (f: number) => S.setColor(f === face ? c : pastel);

    // ---- slab, floor and ceiling ----
    box(S, 0x8c8a86, 0, -0.25, zc, W + 0.3, 0.5, spec.D + 0.3, [1, 1, 1, 1, 0, 0]);
    box(S, spec.floor, 0, 0.005, zc, W - 2 * T, 0.01, spec.D - 2 * T, [0, 0, 0, 0, 1, 0]);
    const joint = new THREE.Color(spec.floor).multiplyScalar(0.82).getHex();
    if (spec.tile > 0) {
      for (let x = -room.hx + spec.tile; x < room.hx; x += spec.tile) box(S, joint, x, 0.011, zc, 0.02, 0.002, spec.D - 2 * T, [0, 0, 0, 0, 1, 0]);
      for (let z = room.zb + spec.tile; z < room.zf; z += spec.tile) box(S, joint, 0, 0.011, z, W - 2 * T, 0.002, 0.02, [0, 0, 0, 0, 1, 0]);
    } else if (kind === 'cafe' || kind === 'house' || kind === 'apartment') {
      // planks: long joints across the room and staggered butt joints
      for (let z = room.zb + 0.2; z < room.zf; z += 0.2) {
        box(S, joint, 0, 0.011, z, W - 2 * T, 0.002, 0.012, [0, 0, 0, 0, 1, 0]);
        for (let x = -room.hx + rng.range(0, 1.2); x < room.hx; x += 1.2) box(S, joint, x, 0.011, z + 0.1, 0.012, 0.002, 0.2, [0, 0, 0, 0, 1, 0]);
      }
    }
    box(CE, spec.ceil, 0, H + 0.12, zc, W - 2 * T + 0.02, 0.24, spec.D - 2 * T + 0.02, [0, 0, 0, 0, 0, 1]);
    // skirting
    box(S, 0x55565a, 0, 0.06, room.zb + 0.01, W - 2 * T, 0.12, 0.02, [0, 0, 1, 0, 1, 0]);
    for (const s of [-1, 1]) box(S, 0x55565a, s * (room.hx - 0.01), 0.06, zc, 0.02, 0.12, spec.D - 2 * T, [s < 0 ? 1 : 0, s > 0 ? 1 : 0, 0, 0, 1, 0]);

    // ---- side and back walls ----
    for (const s of [-1, 1]) {
      box(S, pastel, s * (hw - T / 2), top / 2, zc, T, top, spec.D, [1, 1, 1, 1, 1, 0], inner(s < 0 ? 0 : 1, spec.inner));
      col(s * (hw - T / 2), zc, T / 2, spec.D / 2, 0, -0.5, top);
    }
    box(S, pastel, 0, top / 2, ZB + T / 2, W, top, T, [1, 1, 1, 1, 1, 0], inner(2, spec.inner));
    // inner skins with the bounce-lit material: rooms are lit by their own light, not the blue sky
    const skin = (x: number, z: number, sx: number, sz: number, face: number, y0s = 0, y1s = H) => {
      const f = [0, 0, 0, 0, 0, 0]; f[face] = 1;
      box(CE, spec.inner, x, (y0s + y1s) / 2, z, sx, y1s - y0s, sz, f);
    };
    skin(-room.hx + 0.005, zc, 0.01, spec.D - 2 * T, 0);
    skin(room.hx - 0.005, zc, 0.01, spec.D - 2 * T, 1);
    skin(0, room.zb + 0.005, W - 2 * T, 0.01, 2);
    col(0, ZB + T / 2, hw, T / 2, 0, -0.5, top);
    // the roof over everything, drawn on the map; also stops the camera going through the ceiling
    col(0, zc, hw, spec.D / 2, 0, H + 0.02, top + 0.2, 'building');

    // ---- the front: openings for the door, a car entrance and windows ----
    const zw = ZF - T / 2;
    type Op = { x0: number; x1: number; y0: number; y1: number; glass: boolean; mull?: number };
    const ops: Op[] = [];
    const d = spec.door;
    ops.push({ x0: d.x - d.w / 2, x1: d.x + d.w / 2, y0: 0, y1: d.h, glass: false });
    if (spec.car) ops.push({ x0: spec.car.x - spec.car.w / 2, x1: spec.car.x + spec.car.w / 2, y0: 0, y1: spec.car.h, glass: false });
    // free stretches of the front wall between the corners and the openings
    const free: [number, number][] = [];
    {
      const busy = ops.map((o) => [o.x0 - 0.45, o.x1 + 0.45]).sort((a, b) => a[0] - b[0]);
      let c = -hw + 0.6;
      for (const [a, b] of busy) { if (a - c > 0.9) free.push([c, a]); c = Math.max(c, b); }
      if (hw - 0.6 - c > 0.9) free.push([c, hw - 0.6]);
    }
    for (const [a, b] of free) {
      if (spec.win === 'store') ops.push({ x0: a, x1: b, y0: 0.45, y1: H - 0.55, glass: true, mull: Math.max(1, Math.round((b - a) / 2.2)) });
      else if (spec.win === 'house') {
        const n = Math.max(1, Math.floor((b - a) / 3));
        for (let k = 0; k < n; k++) { const c = a + ((k + 0.5) * (b - a)) / n; ops.push({ x0: c - 0.7, x1: c + 0.7, y0: 0.9, y1: 2.15, glass: true, mull: 2 }); }
      } else if (spec.win === 'slots') {
        const n = Math.max(1, Math.round((b - a) / 3.2));
        for (let k = 0; k < n; k++) { const s0 = a + (k * (b - a)) / n + 0.25, s1 = a + ((k + 1) * (b - a)) / n - 0.25; ops.push({ x0: s0, x1: s1, y0: 1.1, y1: H - 0.4, glass: false }); }
      } else if (spec.win === 'high') ops.push({ x0: a, x1: b, y0: H - 1.8, y1: H - 0.7, glass: true, mull: Math.max(1, Math.round((b - a) / 1.5)) });
    }
    ops.sort((a, b) => a.x0 - b.x0);
    let cur = -hw;
    const solid = (x0: number, x1: number, y0w: number, y1w: number) => {
      if (x1 - x0 < 0.01 || y1w - y0w < 0.01) return;
      box(S, pastel, (x0 + x1) / 2, (y0w + y1w) / 2, zw, x1 - x0, y1w - y0w, T, [1, 1, 1, 1, 1, 1], inner(3, spec.inner));
      const sx0 = Math.max(x0, -room.hx), sx1 = Math.min(x1, room.hx);
      if (sx1 > sx0 && y0w < H) skin((sx0 + sx1) / 2, room.zf - 0.005, sx1 - sx0, 0.01, 3, y0w, Math.min(y1w, H));
      col((x0 + x1) / 2, zw, (x1 - x0) / 2, T / 2, 0, y0w - (y0w === 0 ? 0.5 : 0), y1w);
    };
    for (const o of ops) {
      solid(cur, o.x0, 0, top);
      solid(o.x0, o.x1, 0, o.y0);
      solid(o.x0, o.x1, o.y1, top);
      if (o.glass) {
        GL.setColor(0xffffff); GL.box((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, zw, o.x1 - o.x0, o.y1 - o.y0, 0.03, 0, [0, 0, 1, 1, 0, 0]);
        const n = o.mull ?? 1;
        for (let k = 1; k < n; k++) box(S, 0xf4f4f0, o.x0 + (k * (o.x1 - o.x0)) / n, (o.y0 + o.y1) / 2, zw, 0.08, o.y1 - o.y0, 0.12);
        box(S, 0xf4f4f0, (o.x0 + o.x1) / 2, o.y0 + 0.03, zw + 0.04, o.x1 - o.x0 + 0.1, 0.06, T + 0.1);
      }
      cur = o.x1;
    }
    solid(cur, hw, 0, top);
    // door frame
    for (const s of [-1, 1]) box(S, accent, d.x + s * (d.w / 2 + 0.04), d.h / 2, zw + 0.02, 0.08, d.h, T + 0.06);
    box(S, accent, d.x, d.h + 0.05, zw + 0.02, d.w + 0.16, 0.1, T + 0.06);
    box(S, 0x2d3036, d.x, 0.012, ZF + 0.6, d.w + 0.4, 0.02, 1.0, [0, 0, 0, 0, 1, 0]);

    // ---- storeys above: bands and lit windows ----
    if (spec.storeys) {
      const fh = (top - H - 0.6) / spec.storeys;
      for (let k = 0; k < spec.storeys; k++) {
        const yb = H + 0.5 + k * fh;
        box(S, 0xf4f1ea, 0, yb - 0.1, ZF + 0.03, W + 0.1, 0.2, 0.1);
        const nw = Math.max(2, Math.floor(W / 2.4));
        for (let i = 0; i < nw; i++) {
          const x = -hw + ((i + 0.5) * W) / nw;
          const lit = kind === 'parking' ? 0x9fb0b8 : rng.chance(0.55) ? rng.pick([0xffd9a0, 0xffe8c2, 0xcfe4ff]) : 0x1c2024;
          WN.setColor(lit); WN.box(x, yb + fh * 0.45, ZF + 0.02, kind === 'parking' ? (W / nw) * 0.8 : 1.2, kind === 'parking' ? fh * 0.45 : fh * 0.5, 0.04, 0, [0, 0, 1, 0, 0, 0]);
          box(S, 0xf4f1ea, x, yb + fh * 0.18, ZF + 0.05, 1.4, 0.08, 0.14);
        }
        for (const s of [-1, 1]) for (let z = ZB + 2; z < ZF - 1.5; z += 3.2) {
          WN.setColor(rng.chance(0.5) ? 0xffe0b0 : 0x1c2024); WN.box(s * (hw + 0.02), yb + fh * 0.45, z, 0.04, fh * 0.5, 1.1, 0, [s > 0 ? 1 : 0, s < 0 ? 1 : 0, 0, 0, 0, 0]);
        }
      }
    }
    // ---- roof: cornice, parapet, a stepped Art Deco crown on the bigger ones, rooftop units ----
    box(S, 0xf4f1ea, 0, top + 0.1, zc, W + 0.3, 0.2, spec.D + 0.3);
    if (kind === 'house') {
      // a terracotta gable roof with deep eaves over the street and garden fronts
      const rh = spec.D * 0.28, e = 0.6, x0 = -hw - e, x1 = hw + e, z0 = ZB - e, z1 = ZF + e, y = top + 0.2;
      const tiles = rng.pick([0xb5552f, 0xa8482a, 0x8e3b2a, 0x6f7b85]);
      S.setColor(tiles);
      S.quad([[x0, y - e * 0.5, z1], [x1, y - e * 0.5, z1], [x1, y + rh, zc], [x0, y + rh, zc]]);
      S.quad([[x1, y - e * 0.5, z0], [x0, y - e * 0.5, z0], [x0, y + rh, zc], [x1, y + rh, zc]]);
      S.setColor(new THREE.Color(tiles).multiplyScalar(0.6));
      S.quad([[x0, y + rh, zc], [x1, y + rh, zc], [x1, y - e * 0.5, z1], [x0, y - e * 0.5, z1]]);
      S.quad([[x1, y + rh, zc], [x0, y + rh, zc], [x0, y - e * 0.5, z0], [x1, y - e * 0.5, z0]]);
      for (const s of [-1, 1]) {
        S.setColor(pastel);
        const x = s * hw;
        const tri = s > 0 ? [[x, y, ZF], [x, y, ZB], [x, y + rh * 0.92, zc]] : [[x, y, ZB], [x, y, ZF], [x, y + rh * 0.92, zc]];
        S.quad([tri[0], tri[1], tri[2], tri[2]]);
      }
      box(S, 0xf4f1ea, 0, y + rh + 0.05, zc, W + 2 * e, 0.12, 0.25);
      col(0, zc, hw, spec.D / 2, 0, top, top + rh, 'building');
    } else {
      for (const s of [-1, 1]) box(S, pastel, s * (hw - 0.1), top + 0.55, zc, 0.2, 0.7, spec.D);
      box(S, pastel, 0, top + 0.55, ZF - 0.1, W, 0.7, 0.2); box(S, pastel, 0, top + 0.55, ZB + 0.1, W, 0.7, 0.2);
    }
    box(S, accent, 0, top - 0.15, ZF + 0.02, W + 0.1, 0.12, 0.06);
    if (kind === 'hotel' || clubby(kind) || kind === 'apartment') {
      box(S, pastel, 0, top + 1.2, ZF - 0.5, W * 0.4, 1.4, 1.0);
      box(S, pastel, 0, top + 2.2, ZF - 0.55, W * 0.2, 0.8, 0.9);
      GW.setColor(new THREE.Color(neon).multiplyScalar(2.0)); GW.box(0, top + 1.0, ZF + 0.0, W * 0.4 - 0.4, 0.06, 0.06);
    }
    if (kind !== 'house') for (let i = 0; i < 2; i++) box(S, 0xb9bcc0, rng.range(-hw + 2, hw - 2), top + 0.6, rng.range(ZB + 2, ZF - 3), 1.6, 1.0, 1.2);

    // ---- awnings, canopies and signs ----
    if (spec.awning) {
      const stripe = [accent, 0xf7f3ea];
      for (const [a, b] of free) {
        const n = Math.max(2, Math.round((b - a) / 0.5));
        for (let k = 0; k < n; k++) {
          const x0 = a + (k * (b - a)) / n, x1 = a + ((k + 1) * (b - a)) / n;
          S.setColor(stripe[k % 2]);
          const q = [[x0, H - 0.25, ZF + 1.4], [x1, H - 0.25, ZF + 1.4], [x1, H + 0.45, ZF], [x0, H + 0.45, ZF]];
          S.quad(q); S.quad([q[3], q[2], q[1], q[0]]);
          S.quad([[x0, H - 0.45, ZF + 1.4], [x1, H - 0.45, ZF + 1.4], [x1, H - 0.25, ZF + 1.4], [x0, H - 0.25, ZF + 1.4]]);
        }
      }
    }
    if (spec.canopy) {
      const cw = d.w + 2.4;
      box(S, clubby(kind) ? 0x111114 : 0xf4f1ea, d.x, d.h + 0.75, ZF + 1.3, cw, 0.22, 2.6);
      GW.setColor(new THREE.Color(clubby(kind) ? neon : 0xfff1d0).multiplyScalar(1.8));
      GW.box(d.x, d.h + 0.63, ZF + 2.58, cw, 0.04, 0.04);
      GW.box(d.x, d.h + 0.63, ZF + 1.3, cw - 0.6, 0.01, 2.0, 0, [0, 0, 0, 0, 0, 1]);
      if (kind === 'hotel') for (const s of [-1, 1]) box(S, 0xd4af37, d.x + s * (cw / 2 - 0.15), (d.h + 0.65) / 2, ZF + 2.4, 0.1, d.h + 0.65, 0.1);
      if (clubby(kind)) { box(S, 0x9e1b46, d.x, 0.01, ZF + 1.6, d.w + 0.3, 0.02, 3.2, [0, 0, 0, 0, 1, 0]); for (const s of [-1, 1]) for (let z = ZF + 0.6; z < ZF + 3.4; z += 0.9) { box(S, 0xd4af37, d.x + s * 1.5, 0.45, z, 0.06, 0.9, 0.06); } }
    }
    if (name && kind !== 'house') {
      const row = this.signs.length;
      this.signs.push({ name: name.toUpperCase(), bg: clubby(kind) ? '#0d0b12' : '#151319', fg: '#' + new THREE.Color(neon).getHexString() });
      const sw = Math.min(W - 2, kind === 'hotel' ? 9 : 7), sh = sw / 8;
      const sy = spec.storeys ? H + 0.05 + (kind === 'parking' ? 0.6 : 0) : (H - 0.55 + top) / 2;
      const sx = spec.canopy || spec.car ? (kind === 'warehouse' || kind === 'parking' ? spec.car!.x : d.x) : 0;
      const y = kind === 'hotel' ? d.h + 1.55 : clubby(kind) ? d.h + 1.55 : sy;
      box(S, 0x151319, sx, y, ZF + 0.06, sw + 0.2, sh + 0.2, 0.1);
      const N = 16, v1 = 1 - row / N, v0 = 1 - (row + 1) / N;
      SG.setColor(0xffffff);
      SG.quad([[sx - sw / 2, y - sh / 2, ZF + 0.12], [sx + sw / 2, y - sh / 2, ZF + 0.12], [sx + sw / 2, y + sh / 2, ZF + 0.12], [sx - sw / 2, y + sh / 2, ZF + 0.12]], [[0, v0], [1, v0], [1, v1], [0, v1]]);
    }

    // ---- petrol forecourt: paving, canopy on columns, pump islands ----
    if (spec.front) {
      const fz = ZF + spec.front / 2;
      box(S, 0xcfcac0, 0, -0.04, fz, W + 4, 0.1, spec.front, [1, 1, 1, 1, 1, 0]);
      const ch = 4.8;
      box(S, 0xf7f7f5, 0, ch + 0.3, fz, W + 2, 0.6, spec.front - 2);
      box(S, accent, 0, ch + 0.3, fz + spec.front / 2 - 1 + 0.01, W + 2, 0.3, 0.02, [0, 0, 1, 0, 0, 0]);
      GW.setColor(new THREE.Color(0xffffff).multiplyScalar(1.5));
      for (const x of [-3.5, 3.5]) GW.box(x, ch - 0.01, fz, 1.2, 0.02, spec.front - 4, 0, [0, 0, 0, 0, 0, 1]);
      col(0, fz, (W + 2) / 2, (spec.front - 2) / 2, 0, ch, ch + 0.6, 'building');
      const fit0: Fit = { B: S, G: GW, rng, col: (x, z, hx, hz, a, y1) => col(x, z, hx, hz, a, -0.5, y1), staff: [], cars: [] };
      for (const x of [-3.5, 3.5]) {
        box(S, 0xe8e8ea, x, ch / 2, fz, 0.45, ch, 0.45);
        // islands run back from the road with a lane either side
        pump(fit0, x, fz, 0, accent);
      }
    }

    // ---- inside: furniture, its lights, staff spots, cars ----
    const F = new GeoBuilder(), FG = new GeoBuilder();
    const fit: Fit = { B: F, G: FG, rng, col: (x, z, hx, hz, a, y1) => col(x, z, hx, hz, a, 0, y1), staff: [], cars: [] };
    furnish(kind, room, fit, accent);
    const inside = new THREE.Group();
    inside.position.set(p.x, y0, p.z);
    inside.rotation.y = p.ang;
    inside.visible = false;
    if (F.count) { const m = new THREE.Mesh(F.build(), this.mats.furn); m.receiveShadow = true; inside.add(m); }
    if (FG.count) inside.add(new THREE.Mesh(FG.build(), this.mats.glow));
    let dance: THREE.Mesh | null = null;
    if (fit.dance) {
      const dm = new THREE.ShaderMaterial({ uniforms: { uTime: GLOBAL_UNIFORMS.uTime, uSize: { value: new THREE.Vector2(fit.dance.w, fit.dance.d) } }, vertexShader: DANCE_VS, fragmentShader: DANCE_FS });
      dance = new THREE.Mesh(new THREE.PlaneGeometry(fit.dance.w, fit.dance.d), dm);
      dance.rotation.x = -Math.PI / 2;
      dance.position.set(fit.dance.x, 0.02, fit.dance.z);
      inside.add(dance);
    }
    for (const c of fit.cars) {
      const w = plotToWorld(p, c.x, c.z);
      parked.push({ x: w.x, z: w.z, ang: p.ang + c.a, h: y0 });
    }
    // ---- door leaves ----
    const leaves: Venue['leaves'] = [];
    const glassDoor = d.type === 'slide' || kind === 'hotel' || kind === 'cafe';
    const leaf = (w: number) => {
      const g = new THREE.Group();
      if (glassDoor) {
        const fr = new GeoBuilder();
        fr.box(w / 2, d.h / 2, 0, 0.06, d.h, 0.06); fr.box(w / 2, 0.06, 0, w, 0.12, 0.06); fr.box(w / 2, d.h - 0.04, 0, w, 0.08, 0.06);
        fr.box(0.03, d.h / 2, 0, 0.06, d.h, 0.06); fr.box(w - 0.03, d.h / 2, 0, 0.06, d.h, 0.06);
        fr.box(w * 0.5, 1.05, 0.05, w * 0.6, 0.04, 0.04);
        g.add(new THREE.Mesh(fr.build(), this.mats.frame));
        const pane = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, d.h - 0.2, 0.02), this.mats.glass);
        pane.position.set(w / 2, d.h / 2, 0);
        g.add(pane);
      } else {
        const fr = new GeoBuilder();
        fr.setColor(clubby(kind) ? 0x15151a : kind === 'warehouse' || kind === 'parking' ? 0x6f7680 : accent);
        fr.box(w / 2, d.h / 2, 0, w - 0.02, d.h - 0.02, 0.05, 0, [1, 1, 1, 1, 1, 1]);
        fr.setColor(0xd9c8a0); fr.box(w - 0.12, 1.0, 0.04, 0.03, 0.03, 0.08);
        fr.box(w - 0.12, 1.0, -0.04, 0.03, 0.03, 0.08);
        if (kind === 'house' || kind === 'apartment') { fr.setColor(0xf4f1ea); for (const y of [0.55, 1.6]) fr.box(w / 2, y, 0.03, w * 0.6, 0.6, 0.02); }
        g.add(new THREE.Mesh(fr.build(), this.mats.furn));
      }
      inside.add(g);
      return g;
    };
    const dz = ZF - T - 0.04;
    if (d.type === 'slide') for (const s of [-1, 1]) {
      const g = leaf(d.w / 2 + 0.05);
      leaves.push({ obj: g, type: 'slide', side: s, base: d.x + (s < 0 ? -d.w / 2 - 0.05 : -0.0), w: d.w / 2 + 0.05 });
      g.position.set(leaves[leaves.length - 1].base, 0, dz);
    }
    else if (d.type === 'swing') { const g = leaf(d.w); g.position.set(d.x - d.w / 2, 0, dz + 0.04); leaves.push({ obj: g, type: 'swing', side: 1, base: 0, w: d.w }); }
    else for (const s of [-1, 1]) {
      const g = leaf(d.w / 2);
      g.position.set(d.x + s * d.w / 2, 0, dz + 0.04);
      if (s > 0) g.scale.x = -1;
      leaves.push({ obj: g, type: 'double', side: s, base: 0, w: d.w / 2 });
    }
    this.group.add(inside);
    const door = plotToWorld(p, d.x, ZF), front = plotToWorld(p, d.x, ZF + 2.5 + (spec.front ?? 0));
    this.list.push({ kind, name, spec, x: p.x, z: p.z, y: y0, ang: p.ang, door, front, room, inside, leaves, open: 0, staffSpots: fit.staff, staff: null, dance, dancerSpots: fit.dancers ?? [], booth: fit.booth ?? null, dancers: null, vip: null });
  }

  private signAtlas() {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 2048;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const draw = () => {
      const x = c.getContext('2d')!;
      x.clearRect(0, 0, 1024, 2048);
      this.signs.forEach((s, i) => {
        const y = i * 128;
        x.fillStyle = s.bg; x.fillRect(0, y, 1024, 128);
        x.textAlign = 'center'; x.textBaseline = 'middle';
        let size = 74;
        x.font = `700 ${size}px Oswald, Impact, sans-serif`;
        while (x.measureText(s.name).width > 940 && size > 40) { size -= 4; x.font = `700 ${size}px Oswald, Impact, sans-serif`; }
        x.shadowColor = s.fg; x.shadowBlur = 22; x.fillStyle = s.fg;
        x.fillText(s.name, 512, y + 68);
        x.shadowBlur = 0; x.fillStyle = '#ffffff'; x.globalAlpha = 0.9;
        x.fillText(s.name, 512, y + 68);
        x.globalAlpha = 1;
      });
      tex.needsUpdate = true;
    };
    draw();
    document.fonts?.ready.then(draw);
    return tex;
  }

  /** the people behind the counter, hidden until the room is shown */
  private buildStaff(v: Venue) {
    v.staff = v.staffSpots.map((s) => {
      const c = new CharacterVisual(LOOKS[s.role] ?? LOOKS.clerk);
      const w = plotToWorld(v, s.x, s.z);
      c.root.position.set(w.x, v.y, w.z);
      c.root.rotation.y = v.ang + s.a;
      c.root.visible = false;
      this.group.add(c.root);
      return c;
    });
  }

  private body: DancerBody | null | undefined;
  /** the private dance in progress, if any (started and ended by the game) */
  lap: LapDance | null = null;

  /** a strip club's dancers, on the realistic bodies (none without them) */
  private buildDancers(v: Venue) {
    const P = CharacterVisual.people;
    if (!P) return;
    if (this.body === undefined) this.body = dancerBody(P);
    v.dancers = [];
    if (!this.body) return;
    const bare = settings.bool('gp.nudity');
    for (const s of v.dancerSpots) {
      const pw = s.pole ? plotToWorld(v, s.pole.x, s.pole.z) : null;
      const d = new Dancer(P, this.body, bare, pw);
      const w = plotToWorld(v, s.x, s.z);
      d.place(w.x, v.y + s.y, w.z, v.ang + s.a);
      d.root.visible = false;
      this.group.add(d.root);
      v.dancers.push(d);
    }
    if (v.booth) {
      const d = new Dancer(P, this.body, bare);
      const w = this.vipSpot(v);
      d.place(w.x, v.y, w.z, w.a);
      d.root.visible = false;
      this.group.add(d.root);
      v.vip = d;
    }
  }

  /** where the booth's dancer waits: by the curtain, facing the room */
  private vipSpot(v: Venue) {
    const b = v.booth!, w = plotToWorld(v, b.x + 2.2, b.z + 0.7);
    return { x: w.x, z: w.z, a: v.ang + b.a };
  }

  /** the booth seat in the world: where the guest's hips go and the way they face */
  boothSeat(v: Venue) {
    const b = v.booth!, w = plotToWorld(v, b.x + 0.25, b.z);
    return { x: w.x, y: v.y, z: w.z, a: v.ang + b.a };
  }

  /** a strip club booth the player can sit in from here (within reach of its seat), if any */
  boothNear(x: number, z: number): Venue | null {
    for (const v of this.list) {
      if (!v.booth || !v.vip) continue;
      const s = this.boothSeat(v);
      if (Math.hypot(x - s.x, z - s.z) < 1.5) return v;
    }
    return null;
  }

  private dancersFrame(v: Venue, dt: number, near: boolean) {
    const bare = settings.bool('gp.nudity');
    const all = v.vip ? [...v.dancers!, v.vip] : v.dancers!;
    for (const d of all) { d.root.visible = v.inside.visible; if (d.topless !== bare) d.setTopless(bare); }
    if (!near) return;
    v.dancers!.forEach((d, i) => {
      const s = v.dancerSpots[i], w = plotToWorld(v, s.x, s.z);
      d.stage(dt, { x: w.x, y: v.y + s.y, z: w.z, a: v.ang + s.a });
    });
    if (v.vip) {
      const L = this.lap && this.lap.v === v ? this.lap : null;
      if (L) {
        const seat = this.boothSeat(v);
        // walk over first, then dance
        if (L.t < 0) {
          const fx = Math.sin(seat.a), fz = Math.cos(seat.a);
          if (v.vip.walkTo(dt, seat.x + fx * 0.82, seat.z + fz * 0.82, seat.y)) L.t = 0;
        } else v.vip.lap(dt, seat, L.t);
      } else {
        const w = this.vipSpot(v);
        if (Math.hypot(v.vip.x - w.x, v.vip.z - w.z) > 0.1) v.vip.walkTo(dt, w.x, w.z, v.y);
        else v.vip.stage(dt, { x: w.x, y: v.y, z: w.z, a: w.a });
      }
    }
  }

  /** build every venue's staff while loading, so walking up to a door doesn't stall a frame */
  prebuildStaff() {
    for (const v of this.list) if (!v.staff) this.buildStaff(v);
  }

  /**
   * Show the furniture and staff near the camera, open doors for the player and light the room
   * the player is in (or next to). Returns the venue the player is inside.
   */
  update(dt: number, player: { x: number; z: number }, onFoot: boolean, cam: THREE.Vector3): Venue | null {
    const C = VENUE_CONFIG;
    const here = this.inside(player.x, player.z);
    let lit: Venue | null = here, litD = Infinity;
    const night = GLOBAL_UNIFORMS.uNight.value;
    this.mats.sign.color.setScalar(1.0 + 0.6 * night);
    for (const v of this.list) {
      const dc = Math.hypot(cam.x - v.x, cam.z - v.z) - Math.max(v.spec.W, v.spec.D) / 2;
      v.inside.visible = dc < C.showDistance;
      if (!lit) {
        const dd = Math.hypot(player.x - v.door.x, player.z - v.door.z);
        if (dd < 12 && dd < litD) { lit = v; litD = dd; }
      }
      // doors: open while the player is near on foot
      const dd = Math.hypot(player.x - v.door.x, player.z - v.door.z);
      const want = onFoot && dd < C.doorRadius ? 1 : 0;
      v.open += Math.sign(want - v.open) * Math.min(Math.abs(want - v.open), dt * 2.6);
      const e = v.open * v.open * (3 - 2 * v.open);
      for (const l of v.leaves) {
        if (l.type === 'slide') l.obj.position.x = l.base + l.side * e * (l.w - 0.08);
        else if (l.type === 'swing') l.obj.rotation.y = e * 1.45;
        else l.obj.rotation.y = -l.side * e * 1.45;
      }
      // staff are animated only close up
      if (v.inside.visible && !v.staff) this.buildStaff(v);
      if (v.staff) for (const c of v.staff) { c.root.visible = v.inside.visible; if (dc < 40) c.animate(dt, 0, false); }
      if (v.dancerSpots.length && v.inside.visible && !v.dancers) this.buildDancers(v);
      if (v.dancers) this.dancersFrame(v, dt, dc < 40);
    }
    if (lit) {
      const s = lit.spec, c = plotToWorld(lit, 0, (lit.room.zb + lit.room.zf) / 2);
      this.light.position.set(c.x, lit.y + s.H - 0.6, c.z);
      this.light.color.setHex(s.light);
      this.light.distance = Math.max(s.W, s.D) * 1.1;
      this.light.intensity = (clubby(lit.kind) ? 6 : 4) * (0.7 + 0.6 * night);
    } else this.light.intensity = 0;
    const sp = lit?.dancerSpots[0];
    if (lit && sp) {
      const w = plotToWorld(lit, sp.x, sp.z + 1.2);
      this.stageLight.position.set(w.x, lit.y + lit.spec.H - 0.9, w.z);
      this.stageLight.intensity = 40;
      // the booth gets its own glow while a private dance is on
      if (this.lap && this.lap.v === lit && lit.booth) {
        const b = plotToWorld(lit, lit.booth.x + 1.2, lit.booth.z);
        this.stageLight.position.set(b.x, lit.y + 2.6, b.z);
        this.stageLight.intensity = 22;
      }
    } else this.stageLight.intensity = 0;
    return here;
  }
}
