/**
 * Dev-only regression checks for collisions with the world, in the browser console: `ctest()`.
 * Drives the player's car (scripted) into parked cars and pedestrians and checks for the bugs
 * that have bitten before. Moves the player's car around the map; reload afterwards.
 */
import type { Game } from '../core/Game';

export function worldTest(game: Game, n = 12) {
  const g = game as any;
  if (!game.started) game.start();
  // pedestrians only react to the car the player is driving (on foot the game hands them no car),
  // so a run started on foot would push an empty car through them: get in first
  if (g.onFoot) {
    g.foot.place(g.car.x + Math.cos(g.car.heading) * 1.8, g.car.z - Math.sin(g.car.heading) * 1.8, g.car.heading, g.car.y);
    g.toggleVehicle();
    if (g.onFoot) return { pass: false, rams: 0, approaches: 0, knocked: 0, fail: ['could not get into a car; run ctest() from the car'] };
  }
  const frames = (k: number) => { for (let i = 0; i < k; i++) game.frame(1 / 60); };
  const drive = (throttle: number, brake = 0) => (g.input.drive = () => ({ throttle, brake, steer: 0, handbrake: false }));
  const fail: string[] = [];

  // ---- ramming parked cars: every parked car hit becomes exactly one loose car, never a second copy ----
  // (a ram can shunt the target into its neighbour, so count promotions against newly taken cars)
  const all = g.world.parked as any[];
  const parked = all.filter((p, i) => !p.taken && i % 37 === 0).slice(0, n);
  let rams = 0;
  for (const p of parked) {
    const before = new Set(g.abandoned), takenBefore = all.filter((q) => q.taken).length;
    g.car.place(p.x - Math.sin(p.ang) * 7, p.z - Math.cos(p.ang) * 7, p.ang);
    g.chase.snap(g.car);
    drive(1); frames(70); drive(0, 1); frames(90);
    const added = (g.abandoned as any[]).filter((a) => !before.has(a));
    const taken = all.filter((q) => q.taken).length - takenBefore;
    if (added.length !== taken) fail.push(`ramming the parked car at ${p.x.toFixed(0)},${p.z.toFixed(0)} took ${taken} cars but added ${added.length}`);
    if (p.taken) rams++;
  }

  // ---- pedestrians: never inside the car's body without being knocked down, no teleports ----
  const L = g.world.life;
  let approaches = 0, knocked = 0;
  for (let k = 0; k < n; k++) {
    frames(20);
    let best = -1, bd = 1e9;
    (L.peds as any[]).forEach((p, i) => {
      if (p.down > 0 || p.fall > 0 || p.flee > 0 || p.ret > 0) return;
      const d = Math.hypot(p.x - g.car.x, p.z - g.car.z);
      if (d > 20 && d < bd) { bd = d; best = i; }
    });
    if (best < 0) continue;
    const p = L.peds[best], pt = L.net.pointAt(p.e, p.s);
    const a = Math.atan2(pt.tx, pt.tz) + (k % 2 ? Math.PI : 0);
    g.car.place(p.x - Math.sin(a) * 14, p.z - Math.cos(a) * 14, a);
    g.chase.snap(g.car);
    g.car.vx = Math.sin(a) * 16; g.car.vz = Math.cos(a) * 16;
    drive(0.5);
    let px = p.x, pz = p.z, wasDown = false;
    approaches++;
    for (let f = 0; f < 75; f++) {
      game.frame(1 / 60);
      const c = g.car, sh = Math.sin(c.heading), ch = Math.cos(c.heading), dx = p.x - c.x, dz = p.z - c.z;
      const lx = dx * ch - dz * sh, lz = dx * sh + dz * ch;
      const inside = Math.abs(lx) < c.C.halfWidth && Math.abs(lz) < c.C.halfLength && Math.hypot(c.vx, c.vz) > 4;
      if (inside && p.down <= 0 && p.fall <= 0) { fail.push(`pedestrian ${best} inside the moving car without falling`); break; }
      const jump = Math.hypot(p.x - px, p.z - pz);
      if (jump > 0.5) { fail.push(`pedestrian ${best} jumped ${jump.toFixed(2)} m in one frame`); break; }
      px = p.x; pz = p.z;
      if (p.down > 0) wasDown = true;
    }
    if (wasDown) knocked++;
  }
  delete g.input.drive;
  return { pass: fail.length === 0, rams, approaches, knocked, fail };
}
