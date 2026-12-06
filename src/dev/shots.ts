import * as THREE from 'three';
import type { Game } from '../core/Game';
import { CarVisual } from '../vehicles/CarModel';
import { vehicle, VEHICLES } from '../vehicles/Vehicles';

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
  const at = (views: number[][]) => {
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
    return show();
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
  const show = async (cols = 1) => {
    const imgs = await Promise.all(frames.map((s) => new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = s; })));
    const w = imgs[0].width, h = imgs[0].height;
    const cv = document.createElement('canvas');
    cv.width = w * cols; cv.height = h * Math.ceil(imgs.length / cols);
    const x = cv.getContext('2d')!;
    imgs.forEach((im, i) => x.drawImage(im, (i % cols) * w, Math.floor(i / cols) * h));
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
    g.env.setQuality(g.quality);
    dispatchEvent(new Event('resize'));
  };

  (window as any).shots = { start, size, at, car, now, hide, reset, garage, lineup };
}
