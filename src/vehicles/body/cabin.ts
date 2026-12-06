import * as THREE from 'three';
import { GeoBuilder } from '../../utils/GeoBuilder';
import type { BodyShape } from './Body';
import type { CarShape } from '../CarModel';
import type { Interior } from '../CarDetails';

/**
 * A cabin fitted to a lofted body. Every part is sized from the body's own surfaces: the
 * dashboard's top is a height field under the windscreen, seat backs and headrests stop under
 * the roof and rear glass, door cards follow the sides, and parts that cannot fit (rear seats
 * under a fastback, a binnacle under a raked screen) shrink or are left out. Nothing is placed
 * from fixed offsets, so no part can poke through glass, hood or roof whatever the car's shape.
 */

type P3 = [number, number, number];
const unitBox: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12).rotateX(Math.PI / 2);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function bx(B: GeoBuilder, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, g = unitBox) {
  _q.setFromEuler(_e.set(rx, ry, 0, 'YXZ'));
  _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
  B.geometry(g, _m);
}
/** a grid of points as flat-shaded quads (the material is double-sided) */
function sheet(B: GeoBuilder, rows: P3[][]) {
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < rows[i].length - 1; j++) B.quad([rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]]);
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface CabinColours { seat: number; dash: number }

export function fitCabin(b: BodyShape, S: CarShape, doors: number, bright: boolean, cols?: CabinColours): Interior {
  const def = b.def;
  const zWT = Math.min(def.windshield[0], def.windshield[1]), zWB = Math.max(def.windshield[0], def.windshield[1]);
  // ---- the body as seen from inside ----
  const skin = 0.03;
  const ceil = (x: number, z: number) => b.topY(x, z) - skin;
  const beltAt = (z: number) => b.keys(z)[4][1];
  // inside the sides, and inboard of the wheel-well liners wherever a wheel arch rises past this height
  const liner = S.track / 2 - 0.19;
  const wIn = (z: number, y: number) => {
    // under an arch's ceiling the section is cut away: the liner and the shoulder bound the cabin there
    if (y < b.archY(z) + 0.04) return Math.max(0.2, Math.min(liner, b.keys(z)[3][0] - 0.065));
    return Math.max(0.2, b.sideX(z, y) - 0.065);
  };
  const floorAt = (z: number) => b.keys(z)[2][1] + 0.05;
  /** lowest ceiling over a footprint */
  const roofOver = (x0: number, x1: number, z0: number, z1: number) => {
    let m = Infinity;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 3; j++) m = Math.min(m, ceil(x0 + ((x1 - x0) * i) / 4, z0 + ((z1 - z0) * j) / 3));
    return m;
  };
  const belt = beltAt((zWB + zWT) / 2 - 0.4);

  const dark = cols?.dash ?? 0x1b1c1f, seatC = cols?.seat ?? (bright ? 0x6b5643 : 0x26262a);
  const seatDark = new THREE.Color(seatC).multiplyScalar(0.62).getHex();
  const carpet = 0x17171a, lining = bright ? 0x9a948a : 0x6f6d6a, metal = 0x8a8d92, screen = 0x0d1620, soft = new THREE.Color(dark).lerp(new THREE.Color(0x3a3a3e), 0.35).getHex();
  const B = new GeoBuilder();

  // ---- where the cabin ends: the last station with headroom over the belt (deck lid, bed, tail) ----
  let zEnd = zWT - 0.3;
  while (zEnd > -S.length / 2 + 0.2 && ceil(0, zEnd - 0.05) > beltAt(zEnd - 0.05) + 0.08) zEnd -= 0.05;

  // ---- dashboard: a height field under the windscreen, its back edge where the glass gives headroom ----
  let zDash = zWB - 0.3;
  while (zDash > zWB - 0.8 && ceil(0, zDash) - belt < 0.34) zDash -= 0.02;
  const dashFront = zWB + 0.12, dashTopMax = belt + 0.08;
  const dashTop = (x: number, z: number) => Math.min(dashTopMax, ceil(x, z) - 0.035);
  const dashW = (z: number) => wIn(z, belt) * 0.99;
  {
    B.setColor(dark);
    const nz = 9, nx = 12, rows: P3[][] = [];
    for (let i = 0; i <= nz; i++) {
      const z = dashFront + ((zDash - dashFront) * i) / nz, w = dashW(z), row: P3[] = [];
      for (let j = 0; j <= nx; j++) { const x = -w + (2 * w * j) / nx; row.push([x, dashTop(x, z), z]); }
      rows.push(row);
    }
    sheet(B, rows);
    // rounded back edge, the fascia dropping to the knee line, the lower dash sloping into the footwell
    const w = dashW(zDash), yLow = belt - 0.2, fl = floorAt(zDash);
    const edge: P3[] = [], lip: P3[] = [], face: P3[] = [], knee: P3[] = [], toe: P3[] = [];
    for (let j = 0; j <= nx; j++) {
      const x = -w + (2 * w * j) / nx, yt = dashTop(x, zDash);
      edge.push([x, yt, zDash]); lip.push([x, yt - 0.035, zDash - 0.025]);
      face.push([x, yt - 0.1, zDash - 0.03]); knee.push([x, yLow, zDash + 0.04]); toe.push([x, fl + 0.05, zDash + 0.42]);
    }
    sheet(B, [edge, lip]);
    B.setColor(soft);
    sheet(B, [lip, face]);
    B.setColor(dark);
    sheet(B, [face, knee, toe]);
    // ends of the dash, against the doors
    for (const s of [1, -1]) {
      const x = s * w;
      B.quad([[x, dashTop(x, zDash), zDash], [x, dashTop(x, dashFront), dashFront], [x, yLow, dashFront], [x, yLow, zDash + 0.04]]);
    }
    // a bright trim strip across the fascia
    B.setColor(metal);
    bx(B, 0, dashTop(0, zDash) - 0.07, zDash - 0.032, w * 1.6, 0.008, 0.006);
  }
  const yDash = dashTop(0, zDash);

  // ---- seats: as far back as the roof lets a seat back stand, and only as tall as the headroom ----
  const cushY = Math.max(floorAt(zDash - 0.9) + 0.2, belt - 0.5);
  const fit = (z: number, x: number, w: number) => roofOver(x - w / 2, x + w / 2, z - 0.24, z + 0.06) - 0.03 - cushY;
  let seatZ = zDash - 0.98;
  while (seatZ < zDash - 0.62 && fit(seatZ, 0.32, 0.5) < 0.62) seatZ += 0.02;
  seatZ = Math.max(seatZ, zEnd + 0.3);
  const drvX = clamp(wIn(seatZ, belt - 0.1) * 0.47, 0.25, 0.39);
  const seatW = Math.min(0.52, (wIn(seatZ, cushY + 0.3) - drvX) * 2 - 0.03, drvX * 2 - 0.16);
  const recline = 0.24;
  const seat = (x: number, z: number, w: number, h: number, rear = false) => {
    // cushion
    B.setColor(seatC);
    bx(B, x, cushY - 0.03 + (rear ? 0.03 : 0), z + 0.24, w - 0.08, 0.11, 0.48, 0.07);
    B.setColor(seatDark);
    for (const s of [1, -1]) bx(B, x + s * (w / 2 - 0.045), cushY + (rear ? 0.03 : 0), z + 0.24, 0.09, 0.15, 0.46, 0.07);
    // back: reclined, with side bolsters; the headrest above it on two posts when there is room
    const hr = h > 0.58 && !rear ? Math.min(0.17, h - 0.5) : rear && h > 0.6 ? 0.14 : 0;
    const bh = h - (hr ? hr + 0.04 : 0);
    const ty = Math.cos(recline), tz = Math.sin(recline);
    const cy = cushY + bh / 2 * ty, cz = z - bh / 2 * tz;
    B.setColor(seatC);
    if (!rear) bx(B, x, cy, cz, w - 0.1, bh, 0.12, -recline);
    B.setColor(seatDark);
    if (!rear) for (const s of [1, -1]) bx(B, x + s * (w / 2 - 0.045), cy - 0.02, cz + 0.035, 0.09, bh * 0.9, 0.17, -recline);
    if (hr) {
      const hy = cushY + (bh + 0.04 + hr / 2) * ty, hz = z - (bh + 0.04 + hr / 2) * tz - 0.01;
      B.setColor(metal);
      for (const s of [1, -1]) bx(B, x + s * 0.06, hy - hr / 2 - 0.02, hz, 0.012, 0.05, 0.012, -recline);
      B.setColor(seatC);
      bx(B, x, hy, hz, Math.min(0.26, w - 0.16), hr, 0.1, -recline * 0.7);
    }
    // pedestal down to the floor
    B.setColor(carpet);
    const fl = floorAt(z + 0.24);
    if (cushY - 0.09 > fl + 0.02) bx(B, x, (fl + cushY - 0.09) / 2, z + 0.22, w - 0.16, cushY - 0.09 - fl, 0.38);
  };
  const frontH = clamp(fit(seatZ, drvX, seatW), 0.42, 0.8);
  seat(drvX, seatZ, seatW, frontH);
  seat(-drvX, seatZ, seatW, frontH);

  // ---- rear bench, only where the roof and rear glass leave room for one ----
  const rz = seatZ - 0.84;
  const rw = wIn(rz, cushY + 0.3) * 2 - 0.1;
  const rearRoom = roofOver(-rw / 2 + 0.1, rw / 2 - 0.1, rz - 0.26, rz + 0.05) - 0.03 - (cushY + 0.03);
  const hasRear = (doors === 4 || rearRoom > 0.55) && rz - 0.2 > zEnd && rearRoom > 0.42 && rw > 0.9;
  let backZ = seatZ - 0.3; // the cabin's back wall or the rear seat back
  if (hasRear) {
    const h = Math.min(rearRoom, 0.72);
    seat(0, rz, rw, h, true);
    // a bench back in three panels, following the roof over each
    const ty = Math.cos(recline + 0.04), tz = Math.sin(recline + 0.04);
    for (const k of [-1, 0, 1]) {
      const pw = rw / 3, x = (k * rw) / 3;
      const hh = Math.min(h, roofOver(x - pw / 2, x + pw / 2, rz - 0.26, rz + 0.05) - 0.06 - cushY);
      const hr = hh > 0.62 && k !== 0 ? 0.13 : 0;
      const bh = hh - (hr ? hr + 0.03 : 0);
      B.setColor(k === 0 ? seatDark : seatC);
      bx(B, x, cushY + 0.03 + (bh / 2) * ty, rz - (bh / 2) * tz, pw - 0.02, bh, 0.13, -(recline + 0.04));
      if (hr) {
        B.setColor(seatC);
        bx(B, x, cushY + 0.03 + (bh + 0.03 + hr / 2) * ty, rz - (bh + 0.03 + hr / 2) * tz, 0.24, hr, 0.09, -(recline + 0.04));
      }
    }
    backZ = rz - 0.32;
  } else {
    // two-seater: a trimmed bulkhead behind the seats up to the roof
    const zb = Math.max(seatZ - 0.42, zEnd + 0.02), nx = 10, wb = wIn(zb, belt) , top: P3[] = [], bot: P3[] = [];
    for (let j = 0; j <= nx; j++) { const x = -wb + (2 * wb * j) / nx; top.push([x, ceil(x, zb) - 0.005, zb]); bot.push([x, floorAt(zb), zb]); }
    B.setColor(soft);
    sheet(B, [top, bot]);
    backZ = zb;
  }

  // ---- behind the seats: a parcel shelf under the rear glass, or a cargo floor ----
  if (backZ - zEnd > 0.12) {
    const shelfY = (x: number, z: number) => Math.min(belt + 0.03, ceil(x, z) - 0.02);
    const nz = 5, nx = 10, rows: P3[][] = [];
    const deep = ceil(0, zEnd + 0.1) - belt > 0.4; // hatch, estate, SUV, van: a load floor instead
    for (let i = 0; i <= nz; i++) {
      const z = backZ - ((backZ - zEnd) * i) / nz, w = wIn(z, deep ? cushY : belt) * 0.99, row: P3[] = [];
      for (let j = 0; j <= nx; j++) { const x = -w + (2 * w * j) / nx; row.push([x, deep ? cushY - 0.05 : shelfY(x, z), z]); }
      rows.push(row);
    }
    B.setColor(deep ? carpet : dark);
    sheet(B, rows);
  }

  // ---- floor and footwells ----
  {
    const z0 = zDash + 0.4, z1 = Math.max(zEnd, hasRear ? rz - 0.2 : backZ), nz = 10, rows: P3[][] = [];
    for (let i = 0; i <= nz; i++) {
      const z = z0 + ((z1 - z0) * i) / nz, f = floorAt(z), w = wIn(z, f + 0.08);
      rows.push([[-w, f, z], [-w * 0.3, f, z], [w * 0.3, f, z], [w, f, z]]);
    }
    B.setColor(carpet);
    sheet(B, rows);
    // tunnel and centre console between the front seats
    const fl = floorAt(seatZ);
    B.setColor(dark);
    const cTop = Math.min(cushY + 0.2, yDash - 0.12);
    bx(B, 0, (fl + cTop) / 2, (seatZ + zDash) / 2 + 0.05, 0.22, cTop - fl, zDash - seatZ + 0.2);
    B.setColor(soft);
    bx(B, 0, cTop + 0.02, seatZ + 0.05, 0.2, 0.05, 0.32); // armrest
    B.setColor(metal);
    bx(B, 0, cTop + 0.025, (seatZ + zDash) / 2 + 0.12, 0.05, 0.05, 0.08); // gear selector
    B.setColor(0x0a0a0b);
    bx(B, 0.045, cTop + 0.006, (seatZ + zDash) / 2 - 0.05, 0.07, 0.01, 0.07, 0, 0, unitCyl); // cupholders
    bx(B, -0.045, cTop + 0.006, (seatZ + zDash) / 2 - 0.05, 0.07, 0.01, 0.07, 0, 0, unitCyl);
    // pedals in the driver's footwell
    B.setColor(metal);
    for (const [dx, w] of [[-0.12, 0.05], [0, 0.08], [0.1, 0.05]] as [number, number][])
      bx(B, drvX + dx, floorAt(zDash + 0.3) + 0.09, zDash + 0.28, w, 0.09, 0.015, -0.5);
  }

  // ---- door cards: panels following the sides from the dash back, with an armrest and a handle ----
  {
    const z0 = zDash + 0.05, z1 = Math.max(zEnd + 0.05, backZ - (hasRear ? 0.1 : 0)), nz = 10;
    for (const s of [1, -1]) {
      const top: P3[] = [], mid: P3[] = [], bot: P3[] = [];
      for (let i = 0; i <= nz; i++) {
        const z = z0 + ((z1 - z0) * i) / nz, yb = beltAt(z), f = floorAt(z);
        top.push([s * wIn(z, yb - 0.02), yb + 0.012, z]);
        mid.push([s * wIn(z, yb - 0.2), yb - 0.2, z]);
        bot.push([s * wIn(z, f + 0.12), f + 0.02, z]);
      }
      B.setColor(soft);
      sheet(B, [top, mid]);
      B.setColor(dark);
      sheet(B, [mid, bot]);
      for (const zc of hasRear ? [seatZ + 0.15, rz + 0.1] : [seatZ + 0.15]) {
        const yb = beltAt(zc);
        B.setColor(seatDark);
        bx(B, s * (wIn(zc, yb - 0.2) - 0.04), yb - 0.19, zc, 0.08, 0.04, 0.4);
        B.setColor(metal);
        bx(B, s * (wIn(zc + 0.3, yb - 0.08) - 0.008), yb - 0.08, zc + 0.3, 0.01, 0.025, 0.1);
      }
    }
  }

  // ---- headliner over the roof and glass, just inside the skin ----
  {
    const za = zWT + 0.05, zb = Math.max(zEnd + 0.05, backZ - 0.2), nz = 10, nx = 8, rows: P3[][] = [];
    B.setColor(lining);
    for (let i = 0; i <= nz; i++) {
      const z = za + ((zb - za) * i) / nz, w = wIn(z, ceil(0, z) - 0.06) * 0.96, row: P3[] = [];
      for (let j = 0; j <= nx; j++) { const x = -w + (2 * w * j) / nx; row.push([x, ceil(x, z) - 0.008, z]); }
      rows.push(row);
    }
    sheet(B, rows);
  }

  // ---- instruments: binnacle hood, cluster and centre screen, where the screen line leaves room ----
  const clear = (x: number, z: number) => ceil(x, z) - dashTop(x, z);
  {
    const z = zDash + 0.1, hood = Math.min(0.08, clear(drvX, z) - 0.07);
    if (hood > 0.025) {
      B.setColor(dark);
      bx(B, drvX, yDash + hood / 2, z, 0.34, hood, 0.16, 0.15);
      B.setColor(screen);
      bx(B, drvX, yDash + hood * 0.35, z - 0.081, 0.28, hood * 0.7, 0.004, 0.15);
    } else {
      B.setColor(screen);
      bx(B, drvX, yDash - 0.05, zDash - 0.034, 0.28, 0.07, 0.006);
    }
    const sh = Math.min(0.16, clear(0, zDash + 0.05) - 0.05);
    B.setColor(screen);
    if (sh > 0.06) bx(B, 0, yDash + sh / 2 - 0.01, zDash + 0.04, 0.24, sh, 0.012, -0.12);
    else bx(B, 0, yDash - 0.06, zDash - 0.034, 0.22, 0.09, 0.006);
    // vents
    B.setColor(0x08080a);
    for (const x of [-0.6, -0.17, 0.17, 0.6]) if (Math.abs(x) * 1.05 < dashW(zDash) - 0.1) bx(B, x * dashW(zDash) / 0.75, yDash - 0.06, zDash - 0.033, 0.12, 0.04, 0.004);
  }

  // ---- steering wheel: in front of the driver, its rim kept under the screen line ----
  const wb = new GeoBuilder();
  wb.setColor(0x0e0e10);
  wb.geometry(new THREE.TorusGeometry(0.165, 0.019, 7, 28), new THREE.Matrix4());
  wb.setColor(0x2a2b2e);
  bx(wb, 0, 0, 0, 0.1, 0.075, 0.045);
  wb.setColor(metal);
  bx(wb, 0, 0, -0.024, 0.04, 0.025, 0.004);
  wb.setColor(0x2a2b2e);
  for (const a of [0, Math.PI, -Math.PI / 2]) bx(wb, Math.cos(a) * 0.095, Math.sin(a) * 0.095, 0, a === -Math.PI / 2 ? 0.035 : 0.15, a === -Math.PI / 2 ? 0.15 : 0.032, 0.016);
  const tilt = -0.45, wz = zDash - 0.16;
  let wy = yDash - 0.02;
  // the rim's top leans back by sin(tilt); keep it clear of the glass above it
  while (wy > belt - 0.2 && wy + 0.165 * Math.cos(tilt) > ceil(drvX, wz + 0.165 * Math.sin(tilt)) - 0.06) wy -= 0.01;
  // column from the hub into the dash
  B.setColor(0x16171a);
  const cl = 0.24;
  bx(B, drvX, wy + Math.sin(-tilt) * cl * 0.5 - 0.02, wz + cl * 0.5 * Math.cos(tilt), 0.06, 0.06, cl, tilt, 0, unitCyl);

  // last, every vertex is held inside the envelope: anything a box's corner pushed past the
  // sides, liners, roof or glass is pulled back onto it
  const geo = B.build();
  const P = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i);
    const z = P.getZ(i), w = wIn(z, y) + 0.04;
    if (Math.abs(x) > w) x = Math.sign(x) * w;
    const c = ceil(x, z) + skin - 0.006;
    if (y > c) y = c;
    P.setXY(i, x, y);
  }
  geo.computeBoundingSphere();

  const seatPos = new THREE.Vector3(drvX, Math.max(cushY - 0.02, S.sill + 0.2), seatZ + 0.12);
  return { geo, wheel: wb.build(), wheelPos: new THREE.Vector3(drvX, wy, wz), wheelTilt: tilt, seat: seatPos };
}
