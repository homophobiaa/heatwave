import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { RoadNetwork } from '../world/roads/RoadNetwork';
import { KINDS } from '../world/roads/roadTypes';
import { landSD, MARINA } from '../world/geo';
import { StaticColliders, type Col } from '../physics/Colliders';
import { CharacterVisual } from '../characters/CharacterRig';
import { Part, bit, type Look } from '../characters/Body';
import { GARAGE_CONFIG } from '../config';

/** footprint of a garage (metres): width along the road, depth away from it, wall height */
const W = 13, D = 17, H = 5.6, WALL = 0.35, DOOR_W = 4.6, DOOR_H = 3.7;

export interface Garage {
  name: string;
  x: number; z: number; y: number; ang: number;
  door: THREE.Group;
  /** 0 closed .. 1 open */
  open: number;
  doorCol: Col;
  mechanic: CharacterVisual;
  /** world position just outside the door, for map markers and the approach check */
  front: { x: number; z: number };
  /** set after a visit until the car has left the bay */
  exitLock: boolean;
}

const MECHANIC_LOOK: Look = {
  mask: bit(Part.TorsoM) | bit(Part.SleeveLong) | bit(Part.Trousers) | bit(Part.HairShort) | bit(Part.Cap) | bit(Part.Brows),
  skin: 0x8d5a3b, top: 0x24406e, bottom: 0x24406e, shoes: 0x1a1a1a, hair: 0x15100c, accent: 0xff2d7a,
  build: 1.08, height: 1.02,
};

const NAMES = ['Neon Motorworks', 'Biscayne Kustoms', 'Little Havana Speed'];

/**
 * Tuning garages: physical buildings with a roll-up door the player drives through, a lit
 * workshop interior and a mechanic. Plots are claimed before the city's buildings are placed.
 */
export class Garages {
  group = new THREE.Group();
  list: Garage[] = [];
  /** one shared workshop light, moved to the nearest garage */
  private light = new THREE.PointLight(0xfff1dc, 0, 22, 1.6);
  private fill = new THREE.PointLight(0xff4f9b, 0, 14, 1.8);
  private mats = {
    shell: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    door: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 }),
  };
  private t = 0;
  /** temporary colliders keeping driveways clear while the world is decorated */
  private reserved: Col[] = [];

  constructor(private net: RoadNetwork, private colliders: StaticColliders) {
    this.group.add(this.light, this.fill);
  }

  /** claim plots near the configured spots and build the garages (call before buildings) */
  build() {
    GARAGE_CONFIG.sites.forEach(([tx, tz], i) => {
      const plot = this.findPlot(tx, tz);
      if (!plot) return;
      this.create(NAMES[i % NAMES.length], plot);
      this.reserved.push(this.colliders.addBox(plot.dx, plot.dz, DOOR_W / 2 + 1.5, plot.dl / 2 + 1, plot.ang, -1, 6, 'reserved'));
    });
    return this;
  }

  private findPlot(tx: number, tz: number) {
    const net = this.net;
    let best: { x: number; z: number; y: number; ang: number; d: number; dx: number; dz: number; dl: number } | null = null;
    for (const e of net.edges) {
      if (e.elevated || !['street', 'local', 'avenue', 'oceandrive', 'boulevard'].includes(e.kind)) continue;
      const k = KINDS[e.kind];
      const tA = net.nodes[e.a].trim + 6, tB = net.nodes[e.b].trim + 6;
      for (let s = tA + W / 2; s < e.length - tB - W / 2; s += 4) {
        const pc = net.pointAt(e, s);
        if (Math.hypot(pc.x - tx, pc.z - tz) > GARAGE_CONFIG.searchRadius) continue;
        for (const side of [-1, 1]) {
          const nx = -pc.tz * side, nz = pc.tx * side;
          const off = e.halfW + k.sidewalk + 2.5 + D / 2;
          const cx = pc.x + nx * off, cz = pc.z + nz * off;
          const d = Math.hypot(cx - tx, cz - tz);
          if (best && d >= best.d) continue;
          const ang = Math.atan2(-nx, -nz);
          if (!this.plotFree(cx, cz, ang)) continue;
          // the driveway from the kerb to the door must be clear of lamps, palms and benches
          const dl = e.halfW + k.sidewalk + 2.5, dx = pc.x + nx * (e.halfW + dl / 2), dz = pc.z + nz * (e.halfW + dl / 2);
          const tmp: unknown[] = [];
          this.colliders.collideBox(dx, dz, DOOR_W / 2 + 0.6, dl / 2, ang, 0, 3, tmp as any);
          if (tmp.length) continue;
          best = { x: cx, z: cz, y: pc.h, ang, d, dx, dz, dl };
        }
      }
    }
    return best;
  }

  private plotFree(cx: number, cz: number, ang: number) {
    const c = Math.cos(ang), s = Math.sin(ang);
    for (let lx = -W / 2 - 1; lx <= W / 2 + 1; lx += 2.5) for (let lz = -D / 2 - 1; lz <= D / 2 + 1; lz += 2.5) {
      const x = cx + lx * c + lz * s, z = cz - lx * s + lz * c;
      if (landSD(x, z) < 6) return false;
      const sf = this.net.surfaceAt(x, z);
      if (sf.type === 'road' || sf.type === 'sidewalk') return false;
      if (x > MARINA.x0 - 10 && x < MARINA.x1 + 90 && z > MARINA.z0 - 10 && z < MARINA.z1 + 10) return false;
    }
    const tmp: unknown[] = [];
    this.colliders.collideBox(cx, cz, W / 2 + 1.5, D / 2 + 1.5, ang, 0, 10, tmp as any);
    return tmp.length === 0;
  }

  /** local plot coordinates to world */
  private L(g: { x: number; z: number; ang: number }, lx: number, lz: number) {
    const c = Math.cos(g.ang), s = Math.sin(g.ang);
    return { x: g.x + lx * c + lz * s, z: g.z - lx * s + lz * c };
  }

  private create(name: string, p: { x: number; z: number; y: number; ang: number }) {
    const y0 = p.y + 0.06;
    const root = new THREE.Group();
    root.position.set(p.x, y0, p.z);
    root.rotation.y = p.ang;
    const shell = new GeoBuilder(), glow = new GeoBuilder();
    const hz = D / 2, hx = W / 2;
    const pastel = [0xf6c1d4, 0xa8e6df, 0xf9d8a7][this.list.length % 3];
    const accent = [0x2ec4b6, 0xff5c8a, 0x6a5cff][this.list.length % 3];
    const neon = [0xff2d7a, 0x2ee6d6, 0xffb020][this.list.length % 3];
    const box = (B: GeoBuilder, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, faces = [1, 1, 1, 1, 1, 1]) => { B.setColor(c); B.box(x, y, z, sx, sy, sz, 0, faces); };

    // ---- shell: slab, walls with the door opening, roof, parapet ----
    box(shell, 0x5d6066, 0, -0.25, 0, W + 0.6, 0.5, D + 0.6);
    box(shell, 0x3b3e44, 0, 0.005, 0, W - 2 * WALL, 0.01, D - 2 * WALL, [0, 0, 0, 0, 1, 0]); // polished floor
    box(shell, pastel, -hx + WALL / 2, H / 2, 0, WALL, H, D);
    box(shell, pastel, hx - WALL / 2, H / 2, 0, WALL, H, D);
    box(shell, pastel, 0, H / 2, -hz + WALL / 2, W, H, WALL);
    const sideW = (W - DOOR_W) / 2;
    for (const sx of [-1, 1]) box(shell, pastel, sx * (DOOR_W / 2 + sideW / 2), H / 2, hz - WALL / 2, sideW, H, WALL);
    box(shell, pastel, 0, (DOOR_H + H) / 2, hz - WALL / 2, DOOR_W, H - DOOR_H, WALL);
    box(shell, 0xe9e4da, 0, H + 0.12, 0, W + 0.3, 0.24, D + 0.3);
    // Art Deco front: stepped parapet, fins, a fascia band and a canopy over the door
    box(shell, pastel, 0, H + 0.8, hz - 0.2, W * 0.62, 1.4, 0.4);
    box(shell, pastel, 0, H + 1.7, hz - 0.2, W * 0.3, 0.6, 0.4);
    for (const sx of [-1, 1]) {
      box(shell, 0xffffff, sx * (W * 0.31 + 0.15), H + 0.6, hz - 0.1, 0.3, 1.8, 0.5);
      box(shell, accent, sx * (hx - 0.25), H / 2 + 0.3, hz + 0.06, 0.5, H + 0.6, 0.25);
      for (let i = 0; i < 3; i++) box(shell, 0xffffff, sx * (DOOR_W / 2 + 0.7 + i * 0.45), H - 0.6, hz + 0.05, 0.12, 1.4 - i * 0.3, 0.2);
    }
    box(shell, accent, 0, DOOR_H + 0.25, hz + 0.08, W - 1.0, 0.18, 0.3);
    box(shell, 0xf2efe6, 0, DOOR_H + 0.15, hz + 0.9, DOOR_W + 1.6, 0.14, 1.8);
    // office window beside the door
    box(shell, 0x1d2a33, -(DOOR_W / 2 + sideW / 2), 1.6, hz + 0.01, sideW - 1.6, 1.6, 0.06, [0, 0, 1, 0, 0, 0]);
    box(shell, 0xf2efe6, -(DOOR_W / 2 + sideW / 2), 0.75, hz + 0.08, sideW - 1.4, 0.12, 0.2);
    // neon: outline round the door, and the sign band glow
    glow.setColor(new THREE.Color(neon).multiplyScalar(2.2));
    glow.box(0, DOOR_H + 0.06, hz + 0.18, DOOR_W + 0.3, 0.06, 0.06);
    for (const sx of [-1, 1]) glow.box(sx * (DOOR_W / 2 + 0.15), DOOR_H / 2, hz + 0.18, 0.06, DOOR_H, 0.06);
    glow.setColor(new THREE.Color(0xffffff).multiplyScalar(1.4));
    glow.box(0, DOOR_H + 0.05, hz + 1.7, DOOR_W + 1.2, 0.04, 0.08); // canopy downlight strip
    // driveway apron
    box(shell, 0x8e9095, 0, -0.04, hz + 1.6, DOOR_W + 2, 0.1, 3.2, [1, 1, 1, 0, 1, 0]);

    // ---- interior: lit workshop ----
    const inner = 0xdcdad4, lowerWall = 0x2d3036;
    for (const sx of [-1, 1]) {
      box(shell, inner, sx * (hx - WALL - 0.01), H / 2 + 0.6, 0, 0.02, H - 1.2, D - 2 * WALL, [sx < 0 ? 1 : 0, sx > 0 ? 1 : 0, 0, 0, 0, 0]);
      box(shell, lowerWall, sx * (hx - WALL - 0.015), 0.6, 0, 0.02, 1.2, D - 2 * WALL, [sx < 0 ? 1 : 0, sx > 0 ? 1 : 0, 0, 0, 0, 0]);
    }
    box(shell, inner, 0, H / 2 + 0.6, -hz + WALL + 0.01, W - 2 * WALL, H - 1.2, 0.02, [0, 0, 1, 0, 0, 0]);
    box(shell, lowerWall, 0, 0.6, -hz + WALL + 0.015, W - 2 * WALL, 1.2, 0.02, [0, 0, 1, 0, 0, 0]);
    box(shell, 0x9a9890, 0, H - 0.02, 0, W - 2 * WALL, 0.02, D - 2 * WALL, [0, 0, 0, 0, 0, 1]); // ceiling
    // painted bay lines
    for (const sx of [-1, 1]) box(shell, 0xf2c230, sx * 1.6, 0.012, -1, 0.1, 0.01, 8, [0, 0, 0, 0, 1, 0]);
    box(shell, 0xf2c230, 0, 0.012, -5, 3.3, 0.01, 0.1, [0, 0, 0, 0, 1, 0]);
    // ceiling light strips
    glow.setColor(new THREE.Color(0xfff6e8).multiplyScalar(1.6));
    for (const lx of [-2.4, 0, 2.4]) glow.box(lx, H - 0.06, -0.5, 0.18, 0.05, D - 4);
    // tool chests along the left wall, with drawer lines and handles
    for (let i = 0; i < 3; i++) {
      const z = -5.5 + i * 1.3, x = -hx + WALL + 0.4;
      box(shell, 0xc8202c, x, 0.55, z, 0.7, 1.1, 1.15);
      for (let d = 0; d < 5; d++) { box(shell, 0x1a1a1c, x + 0.36, 0.15 + d * 0.2, z, 0.01, 0.015, 1.1); box(shell, 0xb8bcc2, x + 0.37, 0.24 + d * 0.2, z, 0.02, 0.025, 0.5); }
      box(shell, 0x2a2b2f, x, 1.12, z, 0.72, 0.04, 1.17);
    }
    // workbench with a pegboard of tools on the back wall
    box(shell, 0x6e5238, 2.0, 0.92, -hz + WALL + 0.4, 3.6, 0.08, 0.75);
    for (const sx of [-1, 1]) box(shell, 0x2d3036, 2.0 + sx * 1.7, 0.45, -hz + WALL + 0.4, 0.08, 0.9, 0.7);
    box(shell, 0x8a7a5c, 2.0, 1.9, -hz + WALL + 0.03, 3.6, 1.4, 0.04);
    for (let i = 0; i < 9; i++) box(shell, [0x30343a, 0xc8202c, 0x8d9298][i % 3], 0.5 + i * 0.37, 1.95 + (i % 2) * 0.25, -hz + WALL + 0.08, 0.06, 0.45 - (i % 3) * 0.1, 0.04);
    // tyre stacks, oil drums, a compressor
    const tyres = new THREE.TorusGeometry(0.29, 0.11, 6, 14).rotateX(Math.PI / 2);
    for (let i = 0; i < 4; i++) for (const [tx, tz] of [[hx - 0.8, -6], [hx - 0.8, -4.9]]) { shell.setColor(0x151517); shell.geometry(tyres, new THREE.Matrix4().makeTranslation(tx, 0.11 + i * 0.22, tz)); }
    for (const [dx, dz, c] of [[hx - 0.7, 2.5, 0x2a6cff], [hx - 0.7, 3.25, 0xc8202c]] as const) { shell.setColor(c); shell.cylinder(dx, 0, dz, 0.3, 0.9, 12); }
    box(shell, 0x3fae5a, hx - 0.75, 0.45, 0.8, 0.6, 0.9, 0.9);
    // posters (glowing) on the walls
    for (const [px, pz, c] of [[-hx + WALL + 0.03, 0.5, 0xff5c8a], [-hx + WALL + 0.03, 2.4, 0x2ec4b6], [hx - WALL - 0.03, -1.5, 0xffbe3d]] as const) {
      glow.setColor(new THREE.Color(c).multiplyScalar(0.8));
      glow.box(px, 2.6, pz, 0.02, 1.1, 0.8);
    }
    // inside of the front wall around the door
    for (const sx of [-1, 1]) {
      box(shell, inner, sx * (DOOR_W / 2 + sideW / 2 - WALL / 2), H / 2 + 0.6, hz - WALL - 0.01, sideW - WALL, H - 1.2, 0.02, [0, 0, 0, 1, 0, 0]);
      box(shell, lowerWall, sx * (DOOR_W / 2 + sideW / 2 - WALL / 2), 0.6, hz - WALL - 0.015, sideW - WALL, 1.2, 0.02, [0, 0, 0, 1, 0, 0]);
    }
    box(shell, inner, 0, (DOOR_H + H) / 2, hz - WALL - 0.01, DOOR_W, H - DOOR_H, 0.02, [0, 0, 0, 1, 0, 0]);
    // a two-post lift against the back wall, arms folded
    for (const sx of [-1, 1]) {
      box(shell, 0x3b6fd6, -2.2 + sx * 1.6, 1.6, -hz + WALL + 0.35, 0.28, 3.2, 0.28);
      box(shell, 0x2d3036, -2.2 + sx * 1.2, 0.5, -hz + WALL + 0.6, 0.9, 0.08, 0.14);
    }
    box(shell, 0x3b6fd6, -2.2, 3.15, -hz + WALL + 0.35, 3.5, 0.18, 0.22);

    const shellMesh = new THREE.Mesh(shell.build(), this.mats.shell);
    shellMesh.castShadow = true; shellMesh.receiveShadow = true;
    root.add(shellMesh, new THREE.Mesh(glow.build(), this.mats.glow));
    root.add(this.signMesh(name, neon, hz));

    // ---- roll-up door: hinged at the top, scaled to roll up ----
    const db = new GeoBuilder();
    db.setColor(0xb9c3c9);
    db.box(0, -DOOR_H / 2, 0, DOOR_W, DOOR_H, 0.08);
    db.setColor(0x8f9aa1);
    for (let i = 0; i < 18; i++) db.box(0, -0.1 - i * (DOOR_H / 18), 0.05, DOOR_W, 0.03, 0.03, 0, [1, 1, 1, 1, 1, 1]);
    db.setColor(0x2d3036);
    db.box(0, -DOOR_H + 0.05, 0.05, DOOR_W, 0.1, 0.1);
    const door = new THREE.Group();
    door.position.set(0, DOOR_H, hz - WALL - 0.1);
    door.add(new THREE.Mesh(db.build(), this.mats.door));
    root.add(door);
    this.group.add(root);

    // ---- colliders (world space) ----
    const g = { x: p.x, z: p.z, ang: p.ang };
    const add = (lx: number, lz: number, ex: number, ez: number) => { const w = this.L(g, lx, lz); return this.colliders.addBox(w.x, w.z, ex, ez, p.ang, y0 - 1, y0 + H + 2, 'building'); };
    add(-hx + WALL / 2, 0, WALL / 2, hz);
    add(hx - WALL / 2, 0, WALL / 2, hz);
    add(0, -hz + WALL / 2, hx, WALL / 2);
    for (const sx of [-1, 1]) add(sx * (DOOR_W / 2 + sideW / 2), hz - WALL / 2, sideW / 2, WALL / 2);
    for (const sx of [-1, 1]) add(sx * (hx - 0.9), -5.0, 0.6, 1.5); // tool chests and tyres
    add(-2.2, -hz + WALL + 0.4, 1.9, 0.3);
    const doorCol = add(0, hz - WALL / 2, DOOR_W / 2, 0.3);

    // ---- mechanic ----
    const mechanic = new CharacterVisual(MECHANIC_LOOK);
    const mp = this.L(g, -3.6, -1.5);
    mechanic.root.position.set(mp.x, y0, mp.z);
    mechanic.root.rotation.y = p.ang + Math.PI / 2;
    this.group.add(mechanic.root);

    const fr = this.L(g, 0, hz + 4);
    this.list.push({ name, x: p.x, z: p.z, y: y0, ang: p.ang, door, open: 0, doorCol, mechanic, front: fr, exitLock: false });
    this.setDoor(this.list[this.list.length - 1], 0);
  }

  /** free the driveways once street furniture, trees and parking have been placed */
  releaseDriveways() {
    for (const c of this.reserved) this.colliders.disable(c);
    this.reserved = [];
  }

  /** the shop's name on a glowing sign above the door */
  private signMesh(name: string, neon: number, hz: number) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 160;
    const x = c.getContext('2d')!;
    x.fillStyle = '#16121c'; x.fillRect(0, 0, 1024, 160);
    x.font = '700 92px Oswald, Impact, sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const col = '#' + new THREE.Color(neon).getHexString();
    x.shadowColor = col; x.shadowBlur = 24;
    x.fillStyle = col;
    x.fillText(name.toUpperCase(), 512, 84);
    x.shadowBlur = 0; x.fillStyle = '#ffffff';
    x.font = '600 26px Inter, sans-serif';
    x.fillText('PAINT · WHEELS · BODY · PERFORMANCE', 512, 142);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.58, W * 0.58 * 160 / 1024), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) }));
    m.position.set(0, H + 0.8, hz + 0.02);
    return m;
  }

  private setDoor(g: Garage, open: number) {
    g.open = open;
    g.door.scale.y = Math.max(0.04, 1 - open);
    // passable once mostly open
    g.doorCol.y0 = open > 0.85 ? 1e9 : g.y - 1;
    g.doorCol.y1 = open > 0.85 ? -1e9 : g.y + H + 2;
  }

  /** car position in a garage's local frame */
  local(g: Garage, x: number, z: number) {
    const dx = x - g.x, dz = z - g.z, c = Math.cos(g.ang), s = Math.sin(g.ang);
    return { lx: dx * c - dz * s, lz: dx * s + dz * c };
  }

  /** inside the bay (between the lift posts, past the door) */
  inBay(g: Garage, x: number, z: number) {
    const { lx, lz } = this.local(g, x, z);
    return Math.abs(lx) < 2.2 && lz > -6 && lz < D / 2 - 3.2;
  }

  /** where a finished car waits, facing out of the door */
  exitPose(g: Garage) {
    const p = this.L(g, 0, -2.2);
    return { x: p.x, z: p.z, heading: g.ang };
  }

  /**
   * Doors open for the player and close behind; returns a garage when the player's car has
   * pulled into a bay and stopped (the caller starts the tuning session).
   */
  update(dt: number, focus: { x: number; z: number }, car: { x: number; z: number; speed: number } | null, busy: Garage | null) {
    this.t += dt;
    let nearest: Garage | null = null, nd = 1e9;
    let entered: Garage | null = null;
    for (const g of this.list) {
      const d = Math.hypot(focus.x - g.front.x, focus.z - g.front.z);
      if (d < nd) { nd = d; nearest = g; }
      const want = g === busy ? 0 : d < GARAGE_CONFIG.doorOpenDistance ? 1 : 0;
      const o = g.open + Math.sign(want - g.open) * Math.min(Math.abs(want - g.open), dt / GARAGE_CONFIG.doorTime);
      if (o !== g.open) this.setDoor(g, o);
      if (car) {
        const inside = this.inBay(g, car.x, car.z);
        if (!inside) g.exitLock = false;
        else if (!g.exitLock && !busy && Math.abs(car.speed) < GARAGE_CONFIG.enterSpeed) entered = g;
      }
      // the mechanic idles (shifts weight, looks around) unless serving a car
      if (d < 60) g.mechanic.animate(dt, 0, false);
    }
    // the workshop lights follow the nearest garage
    if (nearest) {
      const on = nd < 60 ? 1 : 0;
      const p = this.L(nearest, 0, -1);
      this.light.position.set(p.x, nearest.y + H - 0.6, p.z);
      const q = this.L(nearest, -4, 2);
      this.fill.position.set(q.x, nearest.y + 2.6, q.z);
      this.light.intensity = on * 40;
      this.fill.intensity = on * 6;
    }
    return entered;
  }

  /** place the mechanic beside the car for a session (or back at his bench) */
  serve(g: Garage, carX: number, carZ: number, on: boolean) {
    const p = on ? this.L(g, -2.6, 0.5) : this.L(g, -3.6, -1.5);
    g.mechanic.root.position.set(p.x, g.y, p.z);
    g.mechanic.root.rotation.y = on ? Math.atan2(carX - p.x, carZ - p.z) : g.ang + Math.PI / 2;
  }
}
