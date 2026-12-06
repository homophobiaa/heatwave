/**
 * Dev-only scripted handling tests. In the browser console: `htest()`.
 * Runs the car on an infinite flat road with no colliders and reports key metrics.
 */
import type { VehiclePhysics, DriveInput } from '../vehicles/VehiclePhysics';
import { VEHICLES, baseConfig } from '../vehicles/Vehicles';

type Inp = DriveInput | ((t: number) => DriveInput);

export function handlingTest(c: VehiclePhysics) {
  const net = c['net' as keyof VehiclePhysics] as any, col = c['col' as keyof VehiclePhysics] as any;
  const sa = net.surfaceAt, cb = col.collideBox;
  net.surfaceAt = (_x: number, _z: number, _y: number, out: any) => { out = out || {}; out.h = 0; out.type = 'road'; out.edge = -1; return out; };
  col.collideBox = (_a: any, _b: any, _c: any, _d: any, _e: any, _f: any, _g: any, out: any[]) => { out.length = 0; return out; };
  const I = (throttle: number, steer: number, handbrake = false, brake = 0): DriveInput => ({ throttle, brake, steer, handbrake });
  const run = (v0: number, inp: Inp, secs: number) => {
    c.place(0, 0, 0); c.vz = v0; c.y = 0;
    let maxSlip = 0, maxYaw = 0;
    const log: string[] = [];
    for (let i = 0; i < secs * 120; i++) {
      c.step(1 / 120, typeof inp === 'function' ? inp(i / 120) : inp);
      maxSlip = Math.max(maxSlip, Math.abs(c.rearSlip));
      maxYaw = Math.max(maxYaw, Math.abs(c.yawRate));
      if (i % 60 === 0) log.push(`${(i / 120).toFixed(1)}s ${Math.round(c.speed * 2.237)}mph yaw${c.yawRate.toFixed(2)} slip${c.rearSlip.toFixed(2)}`);
    }
    return { mph: Math.round(c.speed * 2.237), maxSlip: +maxSlip.toFixed(2), maxYaw: +maxYaw.toFixed(2), endSlip: +Math.abs(c.rearSlip).toFixed(2), log: log.join(' | ') };
  };
  const r: Record<string, unknown> = {};
  c.place(0, 0, 0);
  let t = 0, t60 = 0, t100 = 0;
  for (let i = 0; i < 2400; i++) {
    c.step(1 / 120, I(1, 0)); t += 1 / 120;
    const mph = c.speed * 2.237;
    if (!t60 && mph >= 60) t60 = +t.toFixed(2);
    if (!t100 && mph >= 100) t100 = +t.toFixed(2);
  }
  r.accel = { t60, t100, after20s: Math.round(c.speed * 2.237) };
  r.step40_release = run(40, (t) => I(0.6, t < 1 ? 1 : 0), 3);
  r.slalom30 = run(30, (t) => I(0.5, Math.sin(Math.PI * t) > 0 ? 1 : -1), 6);
  r.laneChange60 = run(60, (t) => I(1, t < 0.25 ? 1 : t < 0.5 ? -1 : 0), 2);
  r.powerTurn15 = run(15, I(1, 1), 3);
  r.handbrakeDrift = run(20, (t) => I(t > 0.3 ? 0.8 : 0, t < 1.2 ? 1 : 0, t < 0.5), 4);
  r.donut = run(4, (t) => I(1, 1, t < 0.5), 5);
  r.brake30 = (() => { c.place(0, 0, 0); c.vz = 30; let t = 0; while (c.speed > 0.5 && t < 10) { c.step(1 / 120, I(0, 0, false, 1)); t += 1 / 120; } return +t.toFixed(2); })();
  net.surfaceAt = sa; col.collideBox = cb;
  return r;
}

/** every roster car through the same tests, as a compact table (the player's own car config is restored) */
export function rosterTest(c: VehiclePhysics) {
  const own = c.C;
  const rows: Record<string, unknown> = {};
  for (const d of VEHICLES) {
    c.C = baseConfig(d.id);
    const r = handlingTest(c) as any;
    rows[d.id] = {
      drive: d.spec.drive, t60: r.accel.t60, t100: r.accel.t100, v20s: r.accel.after20s, brake30: r.brake30,
      slalom: r.slalom30.maxSlip, lane: r.laneChange60.maxSlip, powerTurn: r.powerTurn15.maxSlip,
      hbDrift: r.handbrakeDrift.maxSlip, hbEnd: r.handbrakeDrift.endSlip, donutYaw: r.donut.maxYaw,
    };
  }
  c.C = own;
  console.table(rows);
  return rows;
}
