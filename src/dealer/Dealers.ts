import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { RoadNetwork } from '../world/roads/RoadNetwork';
import { findPlot, plotToWorld, worldToPlot } from '../world/plots';
import { StaticColliders, type Col } from '../physics/Colliders';
import { CharacterVisual } from '../characters/CharacterRig';
import { Part, bit, type Look } from '../characters/Body';
import { CarVisual, buildCarGeometry, placedWheel, isLeanCars } from '../vehicles/CarModel';
import { mergeGeos } from '../utils/mergeGeos';
import { VEHICLES } from '../vehicles/Vehicles';
import type { VehicleDef } from '../vehicles/VehicleDef';
import { DEALER_CONFIG } from '../config';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';

/**
 * Footprint (metres): W along the road; the plot is a forecourt (FC deep, at the road) in front of
 * a double-height showroom (DB deep). Local frame: +x along the road, +z towards it.
 */
const W = 26, DB = 15, FC = 9, DT = DB + FC, H = 6.6, WALL = 0.4;
/** showroom front and back (local z) and the people's entrance (local x, width) */
const ZF = DT / 2 - FC, ZB = -DT / 2, ENT_X = 9, ENT_W = 2.6;
/** the turntable the browsed car stands on */
const TT = { x: -2, z: (ZF + ZB) / 2 + 0.6, r: 3.3 };
/** delivery bays on the forecourt (local x) */
const BAYS = [-8.4, -4.9];
const BAY_Z = ZF + FC / 2 + 0.2;

export interface Dealer {
  name: string;
  tagline: string;
  /** what the dealer sells, in menu order */
  stock: VehicleDef[];
  x: number; z: number; y: number; ang: number;
  /** world position of the entrance (map markers, prompts) */
  front: { x: number; z: number };
  turntable: THREE.Group;
  /** the car on the turntable (swapped while browsing) */
  hero: CarVisual | null;
  heroId: string;
  display: THREE.Group;
  populated: boolean;
  staff: CharacterVisual;
  colliders: Col[];
}

const STAFF_LOOK: Look = {
  mask: bit(Part.TorsoF) | bit(Part.SleeveLong) | bit(Part.Trousers) | bit(Part.HairBun) | bit(Part.Brows),
  skin: 0xc68a62, top: 0xf4f1ea, bottom: 0x1d2433, shoes: 0x111111, hair: 0x2b1a10, accent: 0x2ee6d6,
  build: 0.96, height: 1.0,
};

const CLASS_ORDER = ['economy', 'utility', 'suv', 'executive', 'classic', 'muscle', 'sports', 'electric', 'luxury', 'super', 'hyper'];

/**
 * Car dealerships: Art Deco showrooms with a glass front, a turntable, display cars, a salesperson
 * and a forecourt with delivery bays. Plots are claimed before the city's buildings are placed.
 */
export class Dealers {
  group = new THREE.Group();
  list: Dealer[] = [];
  private light = new THREE.PointLight(0xfff4e6, 0, 26, 1.3);
  private mats = {
    shell: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
    floor: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.1 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.55, envMapIntensity: 1.3 }),
    carGlass: new THREE.MeshStandardMaterial({ color: 0x0c1218, roughness: 0.05, metalness: 0.6 }),
    carDetail: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.45, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fd3dc, roughness: 0.04, metalness: 0.9, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.4 }),
  };
  private reserved: Col[] = [];

  constructor(private net: RoadNetwork, private colliders: StaticColliders) {
    this.group.add(this.light);
  }

  build() {
    DEALER_CONFIG.sites.forEach((site, i) => {
      const plot = findPlot(this.net, this.colliders, site.at[0], site.at[1], { width: W, depth: DT, setback: 0.5, radius: DEALER_CONFIG.searchRadius, drive: { width: 8, offset: (BAYS[0] + BAYS[1]) / 2 } });
      if (!plot?.drive) return;
      const stock = VEHICLES.filter((d) => !site.classes.length || site.classes.includes(d.class))
        .sort((a, b) => CLASS_ORDER.indexOf(a.class) - CLASS_ORDER.indexOf(b.class) || a.price - b.price);
      this.create(site.name, site.tagline, stock, plot, i);
      // keep the forecourt and its driveway free of street furniture and buildings until the world is decorated
      this.reserved.push(this.colliders.addBox(plot.drive.x, plot.drive.z, 4.5, plot.drive.len / 2 + 1, plot.ang, -1, 6, 'reserved'));
      const fc = plotToWorld(plot, 0, ZF + FC / 2);
      this.reserved.push(this.colliders.addBox(fc.x, fc.z, W / 2, FC / 2, plot.ang, -1, 6, 'reserved'));
    });
    return this;
  }

  releaseDriveways() {
    for (const c of this.reserved) this.colliders.disable(c);
    this.reserved = [];
  }

  private create(name: string, tagline: string, stock: VehicleDef[], p: { x: number; z: number; y: number; ang: number }, idx: number) {
    const y0 = p.y + 0.08;
    const root = new THREE.Group();
    root.position.set(p.x, y0, p.z);
    root.rotation.y = p.ang;
    const shell = new GeoBuilder(), floor = new GeoBuilder(), glow = new GeoBuilder(), glass = new GeoBuilder();
    const pastel = [0xf3e3c3, 0xb9e4f0, 0xf6c9d6, 0xcdeccf][idx % 4];
    const accent = [0x14b8a6, 0xd4af37, 0x6a5cff, 0xff6a3d][idx % 4];
    const neon = new THREE.Color([0x2ee6d6, 0xffd36e, 0xff5cc8, 0xffa040][idx % 4]);
    const hx = W / 2, zc = (ZF + ZB) / 2, hz = (ZF - ZB) / 2;
    const box = (B: GeoBuilder, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, faces = [1, 1, 1, 1, 1, 1]) => { B.setColor(c); B.box(x, y, z, sx, sy, sz, 0, faces); };

    // ---- ground: slab, polished showroom floor, forecourt paving with delivery bays ----
    box(shell, 0x6b6e74, 0, -0.3, zc, W + 0.6, 0.6, DB + 0.6);
    box(floor, 0xdcd8cf, 0, 0.005, zc, W - 2 * WALL, 0.01, DB - 2 * WALL, [0, 0, 0, 0, 1, 0]);
    // floor tile joints
    for (let x = -hx + 3; x < hx; x += 3) box(floor, 0xc3beb4, x, 0.012, zc, 0.03, 0.01, DB - 2 * WALL, [0, 0, 0, 0, 1, 0]);
    box(shell, 0xd9d5cc, 0, -0.06, ZF + FC / 2, W, 0.14, FC, [1, 1, 1, 0, 1, 0]);
    for (let x = -hx + 1.5; x < hx; x += 3) box(shell, 0xc6c2b9, x, 0.012, ZF + FC / 2, 0.04, 0.01, FC, [0, 0, 0, 0, 1, 0]);
    // the bays: painted outlines and a glowing DELIVERY sign post between them
    for (const bx of BAYS) {
      for (const sx of [-1, 1]) box(shell, 0xf2c230, bx + sx * 1.6, 0.025, BAY_Z, 0.12, 0.01, 5.6, [0, 0, 0, 0, 1, 0]);
      box(shell, 0xf2c230, bx, 0.025, BAY_Z - 2.8, 3.3, 0.01, 0.12, [0, 0, 0, 0, 1, 0]);
    }
    // forecourt kerb planters along the sides, and feather flags
    for (const sx of [-1, 1]) {
      box(shell, 0xe8e2d4, sx * (hx - 0.5), 0.3, ZF + FC / 2, 0.8, 0.6, FC - 1);
      this.plants(shell, sx * (hx - 0.5), 0.6, ZF + 1.6, 3);
      this.plants(shell, sx * (hx - 0.5), 0.6, ZF + FC - 1.6, 3);
    }
    for (const fx of [-hx + 1.6, hx - 1.6]) {
      box(shell, 0xd8dade, fx, 2.2, DT / 2 - 0.6, 0.07, 4.4, 0.07);
      shell.setColor(accent);
      shell.quad([[fx, 4.3, DT / 2 - 0.6], [fx, 1.9, DT / 2 - 0.6], [fx + 0.05, 2.2, DT / 2 - 1.3], [fx + 0.05, 4.2, DT / 2 - 1.4]]);
      shell.quad([[fx + 0.05, 4.2, DT / 2 - 1.4], [fx + 0.05, 2.2, DT / 2 - 1.3], [fx, 1.9, DT / 2 - 0.6], [fx, 4.3, DT / 2 - 0.6]]);
    }

    // ---- shell: side and back walls, roof with stepped parapet, pylons, front frame ----
    box(shell, pastel, -hx + WALL / 2, H / 2, zc, WALL, H, DB);
    box(shell, pastel, hx - WALL / 2, H / 2, zc, WALL, H, DB);
    box(shell, pastel, 0, H / 2, ZB + WALL / 2, W, H, WALL);
    box(shell, 0xf4f1ea, 0, H + 0.15, zc, W + 0.4, 0.3, DB + 0.4);
    box(shell, pastel, 0, H + 0.75, ZF - 0.3, W + 0.4, 1.0, 0.6); // fascia band carrying the sign
    box(shell, accent, 0, H + 0.2, ZF + 0.02, W + 0.4, 0.14, 0.1);
    // central stepped tower with a vertical fin
    box(shell, pastel, 0, H + 1.9, ZF - 0.6, 8, 1.4, 1.2);
    box(shell, pastel, 0, H + 3.0, ZF - 0.7, 4.4, 0.9, 1.0);
    box(shell, 0xffffff, 0, H + 3.75, ZF - 0.7, 1.6, 0.6, 0.8);
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) box(shell, 0xffffff, sx * (4.4 + i * 0.5), H + 1.3 - i * 0.25, ZF - 0.05, 0.16, 1.6 - i * 0.5, 0.25);
    // corner pylons with racing stripes
    for (const sx of [-1, 1]) {
      box(shell, pastel, sx * (hx - 0.6), H / 2 + 0.4, ZF - 0.4, 1.2, H + 0.8, 0.9);
      box(shell, accent, sx * (hx - 0.6), H / 2 + 0.4, ZF + 0.06, 0.18, H + 0.8, 0.04);
      box(shell, 0xffffff, sx * (hx - 0.6) + 0.3, H / 2 + 0.4, ZF + 0.06, 0.08, H + 0.8, 0.04);
    }
    // the glass front: mullions and transoms, a gap for the people's entrance
    const gx0 = -hx + 1.2, gx1 = hx - 1.2;
    for (let x = gx0; x <= gx1 + 0.01; x += (gx1 - gx0) / 7) box(shell, 0xf6f6f2, x, H / 2, ZF - 0.15, 0.16, H, 0.22);
    box(shell, 0xf6f6f2, 0, 3.2, ZF - 0.15, gx1 - gx0, 0.14, 0.2);
    box(shell, 0x3a3d42, 0, 0.12, ZF - 0.15, gx1 - gx0, 0.24, 0.26);
    const panes: [number, number][] = [[gx0, ENT_X - ENT_W / 2], [ENT_X + ENT_W / 2, gx1]];
    for (const [a, b] of panes) glass.box((a + b) / 2, H / 2, ZF - 0.15, b - a, H - 0.1, 0.04, 0, [0, 0, 1, 1, 0, 0]);
    glass.box(ENT_X, (H + 3.2) / 2, ZF - 0.15, ENT_W, H - 3.2, 0.04, 0, [0, 0, 1, 1, 0, 0]);
    // entrance: open glass doors swung inwards, a canopy and a mat
    for (const sx of [-1, 1]) glass.box(ENT_X + sx * (ENT_W / 2 - 0.05), 1.55, ZF - 0.75, 0.04, 3.0, 1.2, 0, [1, 1, 0, 0, 0, 0]);
    box(shell, 0xf4f1ea, ENT_X, 3.35, ZF + 0.9, ENT_W + 1.4, 0.16, 2.0);
    box(shell, 0x2d3036, ENT_X, 0.02, ZF + 0.8, ENT_W, 0.02, 1.4, [0, 0, 0, 0, 1, 0]);
    glow.setColor(new THREE.Color(0xffffff).multiplyScalar(1.4));
    glow.box(ENT_X, 3.26, ZF + 1.7, ENT_W + 1.0, 0.03, 0.08);
    // neon trim: under the fascia and up the tower fin
    glow.setColor(neon.clone().multiplyScalar(2.2));
    glow.box(0, H + 0.04, ZF + 0.12, W - 2.4, 0.06, 0.06);
    glow.box(0, H + 2.6, ZF - 0.08, 0.08, 1.4, 0.08);
    glow.box(0, H + 1.22, ZF + 0.02, 7.6, 0.06, 0.06);

    // ---- interior ----
    const inner = 0xd9d4ca, dado = 0x2a2d33;
    for (const sx of [-1, 1]) box(shell, inner, sx * (hx - WALL - 0.01), H / 2, zc, 0.02, H, DB - 2 * WALL, [sx < 0 ? 1 : 0, sx > 0 ? 1 : 0, 0, 0, 0, 0]);
    box(shell, inner, 0, H / 2, ZB + WALL + 0.01, W - 2 * WALL, H, 0.02, [0, 0, 1, 0, 0, 0]);
    box(shell, dado, 0, 0.5, ZB + WALL + 0.02, W - 2 * WALL, 1.0, 0.02, [0, 0, 1, 0, 0, 0]);
    box(shell, 0xb9b4aa, 0, H - 0.02, zc, W - 2 * WALL, 0.02, DB - 2 * WALL, [0, 0, 0, 0, 0, 1]); // ceiling
    // ceiling light rings over the floor
    glow.setColor(new THREE.Color(0xfff8ee).multiplyScalar(1.7));
    for (const lx of [-8, -2, 4, 9]) glow.box(lx, H - 0.06, zc - 0.5, 0.22, 0.05, DB - 4);
    // back wall: a lit brand panel (the sign texture again) and an office door
    box(shell, 0x1a1720, -2, 3.6, ZB + WALL + 0.06, 11.2, 2.4, 0.08);
    box(shell, 0x8a6a46, 8.5, 1.15, ZB + WALL + 0.04, 1.1, 2.3, 0.06);
    box(shell, 0xc9b38f, 8.85, 1.1, ZB + WALL + 0.09, 0.05, 0.05, 0.08);
    // turntable plinth (the disc itself turns, below)
    shell.setColor(0x24262b); shell.cylinder(TT.x, 0, TT.z, TT.r + 0.25, 0.08, 40);
    // glowing ring round the turntable
    glow.setColor(neon.clone().multiplyScalar(1.8));
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      glow.box(TT.x + Math.sin(a) * (TT.r + 0.18), 0.09, TT.z + Math.cos(a) * (TT.r + 0.18), 0.46, 0.03, 0.06, a);
    }
    // reception desk: curved front made of panels, a counter, a monitor
    for (let i = 0; i < 7; i++) {
      const a = -0.9 + (i / 6) * 1.8;
      const dx = 5 + Math.sin(a) * 1.6, dz = -3.6 + Math.cos(a) * 1.0;
      shell.setColor(i % 2 ? 0xf4f1ea : 0xe8e3d8);
      shell.box(dx, 0.55, dz, 0.5, 1.1, 0.12, a);
    }
    box(shell, accent, 5, 1.13, -3.25, 3.4, 0.06, 0.9);
    box(shell, 0x1b1d22, 5.3, 1.45, -3.55, 0.6, 0.38, 0.04);
    box(shell, 0x1b1d22, 5.3, 1.2, -3.6, 0.06, 0.16, 0.06);
    glow.setColor(new THREE.Color(0x9fdcff).multiplyScalar(0.9));
    glow.box(5.3, 1.45, -3.52, 0.54, 0.32, 0.01);
    // lounge: two armchairs and a low table by the side wall
    for (const cz of [-1.6, 0.6]) {
      box(shell, 0x2f3a4a, -hx + 1.4, 0.25, cz, 0.9, 0.5, 0.9);
      box(shell, 0x2f3a4a, -hx + 1.0, 0.62, cz, 0.18, 0.75, 0.9);
      for (const s of [-1, 1]) box(shell, 0x2f3a4a, -hx + 1.4, 0.45, cz + s * 0.4, 0.9, 0.3, 0.12);
    }
    box(shell, 0xf4f1ea, -hx + 1.5, 0.35, -0.5, 0.7, 0.05, 0.7);
    shell.setColor(0x9aa0a6); shell.cylinder(-hx + 1.5, 0, -0.5, 0.06, 0.33, 8);
    this.plants(shell, -hx + 1.0, 0, ZB + 1.2, 4);
    this.plants(shell, hx - 1.0, 0, ZB + 1.2, 4);
    this.plants(shell, 2.6, 0, -3.8, 3);

    const shellMesh = new THREE.Mesh(shell.build(), this.mats.shell);
    shellMesh.castShadow = true; shellMesh.receiveShadow = true;
    const floorMesh = new THREE.Mesh(floor.build(), this.mats.floor);
    floorMesh.receiveShadow = true;
    const glassMesh = new THREE.Mesh(glass.build(), this.mats.glass);
    glassMesh.renderOrder = 2;
    root.add(shellMesh, floorMesh, new THREE.Mesh(glow.build(), this.mats.glow), glassMesh);
    const tex = this.signTexture(name, tagline, neon);
    root.add(this.signMesh(tex, 13, 0, H + 0.78, ZF + 0.03));
    const back = this.signMesh(tex, 10.6, -2, 3.6, ZB + WALL + 0.11);
    root.add(back);
    // delivery sign post
    const ds = this.signMesh(this.bayTexture(neon), 2.4, BAYS[0] - 2.6, 2.4, BAY_Z + 1.6);
    root.add(ds);
    const post = new GeoBuilder();
    post.setColor(0xd8dade); post.box(BAYS[0] - 2.6, 1.0, BAY_Z + 1.54, 0.1, 2.0, 0.1);
    root.add(new THREE.Mesh(post.build(), this.mats.shell));

    // turntable disc (turns with the hero car)
    const tt = new THREE.Group();
    const disc = new GeoBuilder();
    disc.setColor(0xdedbd4); disc.cylinder(0, 0.08, 0, TT.r, 0.06, 40);
    disc.setColor(0xb9b5ad);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI; disc.box(0, 0.141, 0, 0.03, 0.005, TT.r * 2 - 0.2, a, [0, 0, 0, 0, 1, 0]); }
    const discMesh = new THREE.Mesh(disc.build(), this.mats.floor);
    discMesh.receiveShadow = true;
    tt.add(discMesh);
    tt.position.set(TT.x, 0, TT.z);
    root.add(tt);
    const display = new THREE.Group();
    display.visible = false;
    root.add(display);
    this.group.add(root);

    // ---- colliders (world space) ----
    const g = { x: p.x, z: p.z, ang: p.ang };
    const cols: Col[] = [];
    const add = (lx: number, lz: number, ex: number, ez: number, kind: 'building' | 'car' = 'building', rot = 0) => {
      const w = plotToWorld(g, lx, lz);
      const c = this.colliders.addBox(w.x, w.z, ex, ez, p.ang + rot, y0 - 1, y0 + H + 2, kind);
      cols.push(c);
      return c;
    };
    add(-hx + WALL / 2, zc, WALL / 2, hz);
    add(hx - WALL / 2, zc, WALL / 2, hz);
    add(0, ZB + WALL / 2, hx, WALL / 2);
    for (const [a, b] of panes) add((a + b) / 2, ZF - 0.15, (b - a) / 2, 0.2);
    for (const sx of [-1, 1]) add(sx * (hx - 0.6), ZF - 0.4, 0.6, 0.45);
    add(TT.x, TT.z, TT.r * 0.75, TT.r * 0.75, 'car');
    add(5, -3.4, 1.8, 0.7);
    for (const sx of [-1, 1]) add(sx * (hx - 0.5), ZF + FC / 2, 0.45, FC / 2 - 0.5);
    // display car spots
    for (const s of DISPLAY) add(s[0], s[1], 1.0, 2.4, 'car', s[2]);

    // ---- salesperson at the desk ----
    const staff = new CharacterVisual(STAFF_LOOK);
    const sp = plotToWorld(g, 5, -4.3);
    staff.root.position.set(sp.x, y0, sp.z);
    staff.root.rotation.y = p.ang;
    this.group.add(staff.root);

    const fr = plotToWorld(g, ENT_X, ZF + 2);
    const heroId = stock.find((d) => d.class === 'super' || d.class === 'hyper')?.id ?? stock[stock.length - 1].id;
    this.list.push({ name, tagline, stock, x: p.x, z: p.z, y: y0, ang: p.ang, front: fr, turntable: tt, hero: null, heroId, display, populated: false, staff, colliders: cols });
  }

  /** a cluster of broad tropical leaves in a round pot */
  private plants(B: GeoBuilder, x: number, y: number, z: number, n: number) {
    B.setColor(0xe9e4d8); B.cylinder(x, y, z, 0.34, 0.55, 12, true, 0.4);
    B.setColor(0x3b2a1e); B.cylinder(x, y + 0.5, z, 0.33, 0.04, 12);
    for (let i = 0; i < n * 3; i++) {
      const a = (i / (n * 3)) * Math.PI * 2 + i * 0.7, tilt = 0.5 + (i % 3) * 0.25, len = 0.9 + (i % 4) * 0.18;
      const bx = x, by = y + 0.55, bz = z;
      const dx = Math.sin(a), dz = Math.cos(a);
      const tx = bx + dx * Math.sin(tilt) * len, ty = by + Math.cos(tilt) * len, tz = bz + dz * Math.sin(tilt) * len;
      const mx = (bx + tx) / 2, my = (by + ty) / 2 + 0.08, mz = (bz + tz) / 2;
      const w = 0.16, px = dz * w, pz = -dx * w;
      B.setColor(i % 2 ? 0x2f7d3b : 0x3d9448);
      const q = [[bx, by, bz], [mx + px, my, mz + pz], [tx, ty, tz], [mx - px, my, mz - pz]];
      B.quad(q); B.quad([q[3], q[2], q[1], q[0]]);
    }
  }

  private signTexture(name: string, tagline: string, neon: THREE.Color) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 160;
    const x = c.getContext('2d')!;
    x.fillStyle = '#121019'; x.fillRect(0, 0, 1024, 160);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const col = '#' + neon.getHexString();
    x.font = '700 88px Oswald, Impact, sans-serif';
    x.shadowColor = col; x.shadowBlur = 26; x.fillStyle = col;
    x.fillText(name.toUpperCase(), 512, 78);
    x.shadowBlur = 0; x.fillStyle = '#ffffff';
    x.font = '600 26px Inter, sans-serif';
    x.fillText(tagline, 512, 140);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private bayTexture(neon: THREE.Color) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 160;
    const x = c.getContext('2d')!;
    x.fillStyle = '#121019'; x.fillRect(0, 0, 512, 160);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '700 76px Oswald, Impact, sans-serif';
    x.fillStyle = '#' + neon.getHexString();
    x.fillText('DELIVERY', 256, 70);
    x.font = '600 24px Inter, sans-serif'; x.fillStyle = '#ffffff';
    x.fillText('NEW CARS COLLECT HERE', 256, 132);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private signMesh(tex: THREE.Texture, w: number, x: number, y: number, z: number) {
    const img = tex.image as HTMLCanvasElement;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * img.height) / img.width), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5) }));
    m.position.set(x, y, z);
    return m;
  }

  /** build the display cars the first time the player comes near (keeps the world load light) */
  private populate(d: Dealer) {
    d.populated = true;
    const picks = d.stock.filter((v) => v.id !== d.heroId);
    // the display cars never move: merged into three meshes for the lot (paint, glass, trim and
    // wheels) instead of a full car model each
    const paint: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], detail: THREE.BufferGeometry[] = [];
    const tint = (geo: THREE.BufferGeometry, c: THREE.Color) => {
      const n = geo.getAttribute('position').count, a = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { a[k * 3] = c.r; a[k * 3 + 1] = c.g; a[k * 3 + 2] = c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return geo;
    };
    DISPLAY.forEach(([lx, lz, a], i) => {
      const def = picks[Math.floor(((i + 1) * picks.length) / (DISPLAY.length + 1)) % picks.length];
      if (!def) return;
      const S = def.shape;
      // low vehicle detail shows the simple model here too, as on parked and traffic cars
      const cg = isLeanCars() ? buildCarGeometry(S, 0.6, { lod: 1 }) : buildCarGeometry(S, 1.0, { lod: 0 });
      const m = new THREE.Matrix4().makeTranslation(lx, 0, lz).multiply(new THREE.Matrix4().makeRotationY(a));
      paint.push(tint(cg.body.clone(), new THREE.Color(def.traffic.paints[i % def.traffic.paints.length])).applyMatrix4(m));
      glass.push(cg.glass.clone().applyMatrix4(m));
      detail.push(cg.trim.clone().applyMatrix4(m), tint(cg.chrome.clone(), new THREE.Color(0.78, 0.78, 0.8)).applyMatrix4(m), cg.lights.clone().applyMatrix4(m));
      for (const z of [S.frontAxle, S.rearAxle]) for (const sx of [-1, 1]) {
        detail.push(placedWheel(cg.wheel, S, sx, z).applyMatrix4(m));
      }
    });
    if (paint.length) {
      const pm = new THREE.Mesh(mergeGeos(paint), this.mats.paint);
      pm.castShadow = true; pm.receiveShadow = true;
      const dm = new THREE.Mesh(mergeGeos(detail), this.mats.carDetail);
      dm.receiveShadow = true;
      d.display.add(pm, new THREE.Mesh(mergeGeos(glass), this.mats.carGlass), dm);
    }
    this.setHero(d, d.heroId, vehicleColor(d.heroId));
  }

  /** put a car on the turntable (the browsing menu calls this as the selection changes) */
  setHero(d: Dealer, id: string, color: number) {
    if (d.hero && d.hero.shapeName === id) { d.hero.paint.color.setHex(color); return d.hero; }
    if (d.hero) { d.turntable.remove(d.hero.root); disposeCar(d.hero); }
    const v = new CarVisual(id, color, 1.4);
    v.lightMat.uniforms.uHead.value = 0;
    v.root.position.y = 0.14;
    d.turntable.add(v.root);
    d.hero = v;
    d.heroId = id;
    return v;
  }

  /** the turntable centre in world space (the browsing camera orbits it) */
  turntableWorld(d: Dealer) {
    const p = plotToWorld(d, TT.x, TT.z);
    return { x: p.x, y: d.y + 0.14, z: p.z };
  }

  /**
   * How far the browsing camera may go from `from` along `dir` (world space) before it leaves the
   * showroom or runs into a prop. Analytic boxes in the showroom's own frame: no mesh raycasts.
   */
  cameraReach(d: Dealer, from: THREE.Vector3, dir: THREE.Vector3, far: number) {
    const local = (x: number, z: number, a: number) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - z * s, x * s + z * c]; };
    const [ox, oz] = local(from.x - d.x, from.z - d.z, d.ang), [vx, vz] = local(dir.x, dir.z, d.ang);
    const oy = from.y - d.y, vy = dir.y;
    let t = far;
    // stay inside the room
    const lo = [-W / 2 + WALL + 0.3, 0.15, ZB + WALL + 0.3], hi = [W / 2 - WALL - 0.3, H - 0.4, ZF - 0.5];
    const o = [ox, oy, oz], v = [vx, vy, vz];
    for (let i = 0; i < 3; i++) {
      if (v[i] > 1e-6) t = Math.min(t, (hi[i] - o[i]) / v[i]);
      else if (v[i] < -1e-6) t = Math.min(t, (lo[i] - o[i]) / v[i]);
    }
    // stop short of the props: slab test against each box (centre, half extents, turn, height)
    for (const [bx, bz, ex, ez, rot, h] of CAMERA_PROPS) {
      const [px, pz] = local(ox - bx, oz - bz, rot), [dx, dz] = local(vx, vz, rot);
      let t0 = 0, t1 = t;
      for (const [p0, dv, e0, e1] of [[px, dx, -ex, ex], [pz, dz, -ez, ez], [oy, vy, 0, h]] as [number, number, number, number][]) {
        if (Math.abs(dv) < 1e-9) { if (p0 < e0 || p0 > e1) { t0 = Infinity; break; } continue; }
        const a = (e0 - p0) / dv, b = (e1 - p0) / dv;
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 > 0) t = Math.min(t, t0);
    }
    return Math.max(0, t);
  }

  /** a free delivery bay facing the road (cars parked within 2.5 m of a bay make it busy) */
  bayPose(d: Dealer, busy: (x: number, z: number) => boolean) {
    for (const bx of BAYS) {
      const p = plotToWorld(d, bx, BAY_Z);
      if (!busy(p.x, p.z)) return { x: p.x, z: p.z, y: d.y, heading: d.ang };
    }
    const p = plotToWorld(d, BAYS[0], BAY_Z);
    return { x: p.x, z: p.z, y: d.y, heading: d.ang };
  }

  /** inside the showroom (on foot) */
  inShowroom(d: Dealer, x: number, z: number) {
    const { lx, lz } = worldToPlot(d, x, z);
    return Math.abs(lx) < W / 2 - WALL && lz > ZB + WALL && lz < ZF - 0.2;
  }

  /** on the forecourt (in a car) */
  onForecourt(d: Dealer, x: number, z: number) {
    const { lx, lz } = worldToPlot(d, x, z);
    return Math.abs(lx) < W / 2 && lz > ZF && lz < DT / 2 + 1;
  }

  /**
   * Turntables turn, the salesperson idles, display cars appear near the player and the shared
   * showroom lights follow the nearest dealer. Returns the dealer the player can browse at.
   */
  update(dt: number, focus: { x: number; z: number }, onFoot: boolean, carSpeed: number, browsing: Dealer | null, spin: boolean) {
    let nearest: Dealer | null = null, nd = 1e9, here: Dealer | null = null;
    for (const d of this.list) {
      const dist = Math.hypot(focus.x - d.x, focus.z - d.z);
      if (dist < nd) { nd = dist; nearest = d; }
      const show = dist < DEALER_CONFIG.displayDistance;
      if (show && !d.populated) this.populate(d);
      d.display.visible = show;
      d.turntable.visible = show;
      d.staff.root.visible = dist < 90;
      if (show && (spin || d !== browsing)) d.turntable.rotation.y += dt * 0.32;
      if (dist < 60) d.staff.animate(dt, 0, false);
      if (onFoot ? this.inShowroom(d, focus.x, focus.z) : Math.abs(carSpeed) < 2 && this.onForecourt(d, focus.x, focus.z)) here = d;
    }
    if (nearest) {
      const on = nd < 80 ? 1 : 0;
      const c = plotToWorld(nearest, 0, ZB + 5.5);
      this.light.position.set(c.x, nearest.y + H - 0.8, c.z);
      // brighter after dark so the showroom glows from the street
      this.light.intensity = on * (30 + 45 * GLOBAL_UNIFORMS.uNight.value);
    }
    return here;
  }

  /** the salesperson walks over to the turntable for a browsing session (or back to the desk) */
  serve(d: Dealer, on: boolean) {
    const p = on ? plotToWorld(d, TT.x + TT.r + 1.2, TT.z + 1.2) : plotToWorld(d, 5, -4.3);
    d.staff.root.position.set(p.x, d.y, p.z);
    const c = this.turntableWorld(d);
    d.staff.root.rotation.y = on ? Math.atan2(c.x - p.x, c.z - p.z) : d.ang;
  }
}

/** display spots inside the showroom: local x, z, heading */
const DISPLAY: [number, number, number][] = [
  [-9.2, (ZF + ZB) / 2 - 1.6, 0.55],
  [8.6, ZB + 3.6, -0.75],
  [3.0, ZB + 3.2, 1.45],
];
/** props the browsing camera must not pass through: [x, z, half x, half z, turn, height] in the showroom frame */
const CAMERA_PROPS: [number, number, number, number, number, number][] = [
  [-W / 2 + 1.0, ZB + 1.2, 0.7, 0.7, 0, 2.2], [W / 2 - 1.0, ZB + 1.2, 0.7, 0.7, 0, 2.2], [2.6, -3.8, 0.7, 0.7, 0, 2.0],
  [5, -3.4, 1.8, 0.7, 0, 1.2],
  ...DISPLAY.map(([x, z, a]) => [x, z, 1.0, 2.4, a, 1.4] as [number, number, number, number, number, number]),
];

function vehicleColor(id: string) {
  const d = VEHICLES.find((v) => v.id === id)!;
  return d.traffic.paints[0];
}

export function disposeCar(v: CarVisual) {
  v.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); }
  });
}
