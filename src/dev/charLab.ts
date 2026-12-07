import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Game } from '../core/Game';

/**
 * Dev-only bench for character work: freeze the game loop, load a character file, stand it in
 * front of the camera and render close-ups into PNGs (posted to a local receiver when one runs).
 */
export function installCharLab(game: Game) {
  const w = window as any;
  const loader = new GLTFLoader();
  let held = false;
  const raf = window.requestAnimationFrame.bind(window);
  const lab = {
    hold(on = true) {
      held = on;
      window.requestAnimationFrame = on ? ((() => 0) as any) : raf;
      if (!on) (game as any).loop();
    },
    async load(url: string) { return loader.loadAsync(url + (url.includes('?') ? '&' : '?') + Date.now()); },
    /** stand `obj` 6 m ahead of the game camera and render it from `dist` at height `h` */
    async shot(name: string, obj: THREE.Object3D, o: { dist?: number; h?: number; yaw?: number; fov?: number; post?: boolean } = {}) {
      const { dist = 3, h = 1, yaw = 0, fov = 35 } = o;
      const cam = game.camera;
      game.frame(1 / 60);
      const d = new THREE.Vector3(); cam.getWorldDirection(d); d.y = 0; d.normalize();
      const base = cam.position.clone().addScaledVector(d, 6);
      const gy = (game as any).world.net.surfaceAt(base.x, base.z).h;
      obj.position.set(base.x, gy, base.z);
      obj.rotation.y = Math.atan2(-d.x, -d.z) + yaw;
      obj.updateMatrixWorld(true);
      const c2 = (cam as THREE.PerspectiveCamera).clone(); c2.fov = fov;
      c2.position.set(base.x - d.x * dist, gy + h + 0.15, base.z - d.z * dist); c2.lookAt(base.x, gy + h, base.z);
      c2.updateProjectionMatrix(); c2.updateMatrixWorld();
      const rp = (game as any).env.composer.passes[0]; const oc = rp.camera; rp.camera = c2;
      (game as any).env.composer.render(); rp.camera = oc;
      const url = game.renderer.domElement.toDataURL();
      try { return await (await fetch('http://127.0.0.1:5199/' + name, { method: 'POST', body: url })).text(); } catch { return url.length; }
    },
  };
  w.lab = lab;
}
