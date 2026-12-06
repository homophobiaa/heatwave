import * as THREE from 'three';
import type { Game } from '../core/Game';
import { CarVisual } from '../vehicles/CarModel';
import { vehicle, VEHICLES } from '../vehicles/Vehicles';
import { bit, Part } from '../characters/Body';

/**
 * Dev-only screenshot helpers for scripted visual checks (window.shots in dev builds).
 * Frames are rendered at a fixed landscape size and shown stacked in an overlay image,
 * because the preview pane is narrow and its canvas is cleared between tasks.
 */
export function installShots(game: Game) {
  let frames: string[] = [];
  let big: [number, number] | null = null;
  const g = game as any;

  const start = () => {
    if (!game.started) game.start();
    document.getElementById('loading')?.remove();
    for (let i = 0; i < 5; i++) game.frame(1 / 60);
  };
  /** render at a fixed size (call once; the window's size is ignored until reload) */
  const size = (w = 1200, h = 700) => {
    big = [w, h];
    g.renderer.setPixelRatio(1);
    g.renderer.setSize(w, h, false);
    g.env.composer.setSize(w, h);
    game.camera.aspect = w / h;
    game.camera.updateProjectionMatrix();
  };
  addEventListener('resize', () => { if (big) setTimeout(() => size(...big!), 50); });

  const capture = () => frames.push(g.renderer.domElement.toDataURL('image/jpeg', 0.9));

  /** views from fixed world positions: [x, y, z, targetX, targetY, targetZ, fov?] */
  const at = (views: number[][], cols = 1) => {
    if (!big) size();
    frames = [];
    const cam = game.camera;
    for (const v of views) {
      game.frame(1 / 60);
      cam.position.set(v[0], v[1], v[2]);
      cam.lookAt(v[3], v[4], v[5]);
      const f = cam.fov;
      cam.fov = v[6] ?? 40;
      cam.updateProjectionMatrix();
      g.env.render();
      capture();
      cam.fov = f;
      cam.updateProjectionMatrix();
    }
    return show(cols);
  };
  /** close-ups of the nearest pedestrians: sex 'f', 'm' or any; three-quarter front views in a grid */
  const peds = (n = 4, skip = 0, sex = '', w = 420, h = 560, cols = 2) => {
    size(w, h);
    const L = g.world.life, P = game.camera.position;
    const F = bit(Part.TorsoF) | bit(Part.CropTop) | bit(Part.Bikini);
    const list = (L.peds as any[]).filter((p, i) => {
      if (!L.on(i) || p.down > 0) return false;
      const female = (p.look.b[2] & F) !== 0;
      return sex === '' || (sex === 'f') === female;
    }).map((p) => [p, Math.hypot(p.x - P.x, p.z - P.z)] as [any, number]).sort((a, b) => a[1] - b[1]).slice(skip, skip + n).map((a) => a[0]);
    return at(list.map((p) => { const a = p.ang + 0.35; return [p.x + Math.sin(a) * 2.4, p.y + 1.25, p.z + Math.cos(a) * 2.4, p.x, p.y + 0.92, p.z, 40]; }), cols);
  };
  /** views around the player's car: [yaw offset from heading, distance, height, target height?, fov?] */
  const car = (views: number[][]) => {
    const r = g.visual.root as THREE.Object3D, h = g.car.heading as number;
    return at(views.map((v) => {
      const a = h + v[0];
      return [r.position.x + Math.sin(a) * v[1], r.position.y + v[2], r.position.z + Math.cos(a) * v[1], r.position.x, r.position.y + (v[3] ?? 0.7), r.position.z, v[4] ?? 40];
    }));
  };
  /** drive the player's car into garage i and wait for the session (dev check) */
  const garage = (i = 0) => {
    const G = g.world.garages.list[i];
    g.car.place(G.front.x + Math.sin(G.ang) * 10, G.front.z + Math.cos(G.ang) * 10, G.ang - Math.PI);
    g.chase.snap(g.car);
    g.input.drive = () => ({ throttle: 0.25, brake: 0, steer: 0, handbrake: false });
    for (let k = 0; k < 900 && !g.garageAt; k++) {
      game.frame(1 / 60);
      if (g.world.garages.local(G, g.car.x, g.car.z).lz < 0) g.input.drive = () => ({ throttle: 0, brake: 1, steer: 0, handbrake: false });
    }
    delete g.input.drive;
    for (let k = 0; k < 90; k++) game.frame(1 / 60);
    return !!g.garageAt;
  };
  /** capture the current game camera after stepping a frame */
  const now = () => {
    if (!big) size();
    frames = [];
    game.frame(1 / 60);
    capture();
    return show();
  };
  /** each roster car in turn at the player's car position, seen from the given car views, in a grid */
  const lineup = async (ids: string[] = VEHICLES.map((d) => d.id), views: number[][] = [[0.75, 6.2, 1.5, 0.6, 38], [Math.PI - 0.75, 6.2, 1.5, 0.6, 38]], w = 560, h = 320) => {
    size(w, h);
    const own = g.visual.root as THREE.Object3D, hdg = g.car.heading as number;
    const all: string[] = [];
    own.visible = false;
    for (const id of ids) {
      const d = vehicle(id);
      const v = new CarVisual(d.id, d.traffic.paints[0], 1.4);
      v.lightMat.uniforms.uHead.value = 0;
      v.root.position.copy(own.position);
      v.root.rotation.y = hdg;
      game.scene.add(v.root);
      frames = [];
      at(views.map((q) => {
        const a = hdg + q[0], p = own.position;
        return [p.x + Math.sin(a) * q[1], p.y + q[2], p.z + Math.cos(a) * q[1], p.x, p.y + (q[3] ?? 0.6), p.z, q[4] ?? 38];
      }));
      all.push(...frames);
      game.scene.remove(v.root);
      v.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    }
    own.visible = true;
    frames = all;
    return show(views.length === 1 ? 2 : views.length);
  };
  /**
   * close-ups of roster cars aimed at points on the car. Each view: [target local x, y, z,
   * camera yaw (0 = looking from +x, pi/2 = from the front), distance, camera height offset, fov?].
   * Named targets: 'wheel' (front right), 'wheelL', 'front', 'rear', 'side', 'q3f', 'q3r'.
   */
  const close = async (ids: string[], views: (number[] | string)[], w = 560, h = 380, cols = 3) => {
    size(w, h);
    const own = g.visual.root as THREE.Object3D, hdg = g.car.heading as number;
    const all: string[] = [];
    own.visible = false;
    for (const id of ids) {
      const d = vehicle(id);
      const v = new CarVisual(d.id, d.traffic.paints[0], 1.4);
      v.lightMat.uniforms.uHead.value = 0;
      v.root.position.copy(own.position);
      v.root.rotation.y = hdg;
      game.scene.add(v.root);
      // debug: hide body layers by index (0 paint, 1 glass, 2 trim, 3 chrome, 4 lights)
      for (const i of (window as any).__hideLayers ?? []) if (v.body.children[i]) v.body.children[i].visible = false;
      // debug: open panels ('hood', 'trunk', 'doors', 'doorR', 'doorL')
      for (const n of (window as any).__open ?? []) v.setPanel(n, true);
      v.animatePanels(1);
      const S = v.shape;
      const named: Record<string, number[]> = {
        wheel: [S.track / 2, S.wheelR, S.frontAxle, 0, 1.3, 0.05, 36],
        wheelQ: [S.track / 2, S.wheelR, S.frontAxle, 0.65, 1.35, 0.25, 36],
        wheelL: [-S.track / 2, S.wheelR, S.frontAxle, Math.PI, 1.3, 0.05, 36],
        front: [0, S.roof * 0.45, S.length / 2, Math.PI / 2, 5.2, 0.15, 34],
        rear: [0, S.roof * 0.5, -S.length / 2, -Math.PI / 2, 5.2, 0.2, 34],
        side: [0, S.roof * 0.45, (S.frontAxle + S.rearAxle) / 2, 0, 7.5, 0.1, 34],
        q3f: [0, S.roof * 0.4, 0.2, 0.75, 7.2, 1.0, 34],
        q3r: [0, S.roof * 0.4, -0.2, -0.75, 7.2, 1.0, 34],
      };
      frames = [];
      const vs = views.map((q) => (typeof q === 'string' ? named[q] : q));
      at(vs.map((q) => {
        // local (x left/right, z forward) to world: +x maps to (cos h, -sin h)
        const [tx, ty, tz, yaw, dist, up, fov] = q;
        const wx = own.position.x + tx * Math.cos(hdg) + tz * Math.sin(hdg);
        const wz = own.position.z - tx * Math.sin(hdg) + tz * Math.cos(hdg);
        const lx = Math.cos(yaw), lz = Math.sin(yaw);
        const dx = lx * Math.cos(hdg) + lz * Math.sin(hdg), dz = -lx * Math.sin(hdg) + lz * Math.cos(hdg);
        const wy = own.position.y + ty;
        return [wx + dx * dist, wy + up, wz + dz * dist, wx, wy, wz, fov ?? 36];
      }));
      all.push(...frames);
      game.scene.remove(v.root);
      v.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    }
    own.visible = true;
    frames = all;
    return show(cols);
  };
  const show = async (cols = 1) => {
    const imgs = await Promise.all(frames.map((s) => new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = s; })));
    const w = imgs[0].width, h = imgs[0].height;
    const cv = document.createElement('canvas');
    cv.width = w * cols; cv.height = h * Math.ceil(imgs.length / cols);
    const x = cv.getContext('2d')!;
    imgs.forEach((im, i) => x.drawImage(im, (i % cols) * w, Math.floor(i / cols) * h, w, h));
    let el = document.getElementById('__shots') as HTMLImageElement | null;
    if (!el) {
      el = document.createElement('img');
      el.id = '__shots';
      el.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;width:100%;height:auto;background:#000';
      el.onclick = () => el!.remove();
      document.body.appendChild(el);
    }
    el.src = cv.toDataURL('image/jpeg', 0.88);
    return [cv.width, cv.height];
  };
  const hide = () => document.getElementById('__shots')?.remove();
  /** back to the window's own size, for normal screenshots of the page with its UI */
  const reset = () => {
    big = null;
    hide();
    g.env.setQuality(g.quality, g.qualitySpec());
    dispatchEvent(new Event('resize'));
  };

  /**
   * rev the car, lift off and capture up to n frames while its exhaust flames are lit, from a
   * view behind it ([yaw offset, distance, height, target height, fov] as in car()); returns
   * how many bangs the engine fired per second
   */
  const flames = async (perf: Record<string, number> = { exhaust: 4, overrun: 4, flames: 4 }, view: number[] = [Math.PI - 0.45, 3.4, 0.75, 0.35, 42], n = 4, ms = 3000) => {
    if (!big) size();
    frames = [];
    const v = g.visual;
    Object.assign(v.perf, perf);
    let bangs = 0;
    const prev = g.audio.onBang;
    g.audio.onBang = (s: number) => { bangs++; prev?.(s); };
    g.input.drive = () => ({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    for (let i = 0; i < 150; i++) game.frame(1 / 60);
    g.input.drive = () => ({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    const cam = game.camera, f = cam.fov;
    const t0 = performance.now();
    try {
      while (performance.now() - t0 < ms) {
        game.frame(1 / 60);
        const lit = v.flames?.['flames']?.some((x: any) => x.mesh.visible && x.u.uAmt.value > 0.45);
        if (lit && frames.length < n && Math.random() < 0.5) {
          const r = v.root as THREE.Object3D, a = g.car.heading + view[0];
          cam.position.set(r.position.x + Math.sin(a) * view[1], r.position.y + view[2], r.position.z + Math.cos(a) * view[1]);
          cam.lookAt(r.position.x - Math.sin(g.car.heading) * 1.6, r.position.y + view[3], r.position.z - Math.cos(g.car.heading) * 1.6);
          cam.fov = view[4]; cam.updateProjectionMatrix();
          g.env.render();
          capture();
          cam.fov = f; cam.updateProjectionMatrix();
        }
        await new Promise((res) => setTimeout(res, 16));
      }
    } finally {
      delete g.input.drive;
      g.audio.onBang = prev;
    }
    if (frames.length) await show(2);
    return { bangsPerSec: +(bangs / (ms / 1000)).toFixed(1), frames: frames.length };
  };

  (window as any).shots = { start, size, at, car, now, hide, reset, garage, lineup, close, peds, flames };
}
