import * as THREE from 'three';
import type { Game } from '../core/Game';

/**
 * Dev-only foot-slide check (window.ftest in dev builds).
 *
 * Steps the game with scripted input and measures how fast the planted foot moves over the
 * ground while it is down (the ball of the foot within 2.5 cm of its lowest point). A foot that
 * is really planted moves ~0 m/s; anything above ~0.15 m/s reads as skating on screen.
 *
 * ftest()           the player walking and sprinting (leaves the car first if needed)
 * ftest('peds', n)  the n nearest skinned pedestrians in view while they walk (people off
 *                   screen are not posed, so their feet would read as sliding)
 */
export function footTest(game: Game, what: 'player' | 'peds' = 'player', n = 6) {
  const g = game as any;
  // poses and physics are what is measured: skip drawing while stepping (much faster)
  const render = g.env.render;
  g.env.render = () => {};
  try { return run(); } finally { g.env.render = render; }
  function run() {
  const step = (k: number) => { for (let i = 0; i < k; i++) game.frame(1 / 60); };
  const v = new THREE.Vector3();
  const measure = (bones: THREE.Object3D[][], secs: number) => {
    const rec: number[][][] = bones.map(() => [[], []] as number[][]).map(() => [[], []]) as any;
    const tracks: number[][][] = bones.map(() => []);
    for (let i = 0; i < secs * 60; i++) {
      step(1);
      bones.forEach((pair, j) => pair.forEach((b, k) => { b.getWorldPosition(v); (tracks[j][k] ??= []).push(v.x, v.y, v.z); }));
    }
    void rec;
    return tracks.map((pair) => pair.map((t) => {
      let minY = Infinity;
      for (let i = 1; i < t.length; i += 3) minY = Math.min(minY, t[i]);
      let s = 0, c = 0;
      for (let i = 3; i < t.length; i += 3) {
        if (t[i + 1] < minY + 0.025 && t[i - 2] < minY + 0.025) { s += Math.hypot(t[i] - t[i - 3], t[i + 2] - t[i - 1]) * 60; c++; }
      }
      return c ? +(s / c).toFixed(2) : null;
    }));
  };
  const feet = (h: any) => [h.bone('ball_l') ?? h.bone('foot_l'), h.bone('ball_r') ?? h.bone('foot_r')];

  if (what === 'player') {
    if (!game.started) game.start();
    if (!g.onFoot) { g.car.vx = g.car.vz = 0; step(10); g.toggleVehicle(); step(40); }
    const keys: Set<string> = g.input.keys;
    const out: Record<string, unknown> = {};
    for (const [label, ks] of [['walk', ['KeyW']], ['sprint', ['KeyW', 'ShiftLeft']]] as const) {
      keys.clear(); ks.forEach((k) => keys.add(k));
      step(60);
      const h = g.foot.visual.human;
      if (!h) return 'player has no skinned body';
      const [s] = measure([feet(h)], 2);
      out[label] = { speed: +g.foot.speed.toFixed(2), slide: s };
      keys.clear(); step(40);
    }
    return out;
  }
  // pedestrians: the nearest walking skinned ones
  const L = g.world.life;
  const P = game.camera.position;
  const list = (L.peds as any[]).map((p, i) => ({ p, i, h: L.avatars?.get(i) ?? null, d: Math.hypot(p.x - P.x, p.z - P.z) }))
    .filter((e) => e.h && e.h.root.visible && !e.p.down && !e.p.flee).sort((a, b) => a.d - b.d).slice(0, n);
  if (!list.length) return 'no skinned pedestrians nearby';
  const res = measure(list.map((e) => feet(e.h)), 2);
  return list.map((e, k) => ({ i: e.i, speed: +(e.p.speed ?? 0).toFixed(2), slide: res[k] }));
  }
}
