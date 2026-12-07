import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Game } from '../core/Game';
import { CharacterVisual } from '../characters/CharacterRig';
import { Human } from '../characters/Human';

/**
 * Dev-only bench for character work: freeze the game loop, spawn any person, pose any clip and
 * render close-ups into PNGs (posted to a local receiver on 127.0.0.1:5199 when one runs).
 *
 *   lab.hold()                       stop the game loop (lab.hold(false) resumes)
 *   lab.kinds()                      ids of every loaded person
 *   const h = lab.person('beach_f')  a posed Human standing 6 m ahead of the game camera
 *   lab.pose(h, 'Walk_Loop', 0.3)    hold a clip at a time (s); or lab.loco(h, speed, t)
 *   await lab.turn('name', h)        front, side, back and three-quarter shots
 */
export function installCharLab(game: Game) {
  const w = window as any;
  const loader = new GLTFLoader();
  let held = false;
  const raf = window.requestAnimationFrame.bind(window);
  const spot = () => {
    const cam = game.camera;
    const d = new THREE.Vector3(); cam.getWorldDirection(d); d.y = 0; d.normalize();
    const base = cam.position.clone().addScaledVector(d, 6);
    base.y = (game as any).world.net.surfaceAt(base.x, base.z).h;
    return { base, d };
  };
  const render = async (name: string, c2: THREE.Camera, jpeg = false) => {
    const rp = (game as any).env.composer.passes[0]; const oc = rp.camera; rp.camera = c2;
    (game as any).env.composer.render(); rp.camera = oc;
    const url = jpeg ? game.renderer.domElement.toDataURL('image/jpeg', 0.9) : game.renderer.domElement.toDataURL();
    try { return await (await fetch('http://127.0.0.1:5199/' + name, { method: 'POST', body: url })).text(); } catch { return url.length; }
  };
  const lab = {
    last: null as Human | null,
    hold(on = true) {
      held = on;
      window.requestAnimationFrame = on ? ((() => 0) as any) : raf;
      if (!on) (game as any).loop();
    },
    get held() { return held; },
    /** the Human class (its dev switches: Human.upright, Human.straighten) */
    Human,
    /** forward lean of a posed person: pelvis to neck, degrees (+ forward) */
    lean(h: Human) {
      h.root.updateMatrixWorld(true);
      const p = h.bone('pelvis').getWorldPosition(new THREE.Vector3()), n = h.bone('neck_01').getWorldPosition(new THREE.Vector3());
      const f = new THREE.Vector3(0, 0, 1).applyQuaternion(h.root.getWorldQuaternion(new THREE.Quaternion()));
      n.sub(p);
      return +(Math.atan2(n.dot(f), n.y) * 180 / Math.PI).toFixed(1);
    },
    async load(url: string) { return loader.loadAsync(url + (url.includes('?') ? '&' : '?') + Date.now()); },
    kinds() { const P = CharacterVisual.people; return P ? [...(P.player ? [P.player.id] : []), ...P.kinds.map((k) => k.id)] : []; },
    /** a person standing 6 m ahead of the camera, facing it */
    person(id: string) {
      const P = CharacterVisual.people!;
      const kind = id === 'player' ? P.player! : P.kinds.find((k) => k.id === id)!;
      const h = new Human(P, kind);
      const { base, d } = spot();
      h.root.position.copy(base);
      h.root.rotation.y = Math.atan2(-d.x, -d.z);
      game.scene.add(h.root);
      lab.last?.dispose();
      lab.last = h;
      return h;
    },
    /** hold a clip at time t (s) */
    pose(h: Human, clip: string, t = 0) {
      h.footLock = false; h.ground = null;
      h.play(clip, { fade: 0, rate: 0, restart: true, loop: true });
      h.scrub(t / (h.motion(clip)?.duration || 1));
      h.update(0);
      h.root.updateMatrixWorld(true);
    },
    /** the locomotion blend at a speed, stepped for t seconds */
    loco(h: Human, speed: number, t = 1) {
      h.setLoco(0); h.speed = speed;
      for (let s = 0; s < t; s += 1 / 60) h.update(1 / 60);
      h.root.updateMatrixWorld(true);
    },
    /** render the person from several sides (yaw 0 = in front) at a height, distance and field of view */
    async turn(name: string, h: Human, o: { dist?: number; h?: number; fov?: number; yaws?: number[] } = {}) {
      const { dist = 3.2, fov = 32 } = o, ht = o.h ?? 0.95;
      const yaws = o.yaws ?? [0, 90, 180, 35];
      const p = h.root.position, f = h.root.rotation.y;
      const out = [];
      for (const yd of yaws) {
        const a = f + (yd * Math.PI) / 180;
        const c2 = (game.camera as THREE.PerspectiveCamera).clone(); c2.fov = fov;
        c2.position.set(p.x + Math.sin(a) * dist, p.y + ht + 0.1, p.z + Math.cos(a) * dist);
        c2.lookAt(p.x, p.y + ht, p.z);
        c2.updateProjectionMatrix(); c2.updateMatrixWorld();
        out.push(await render(`${name}_${yd}`, c2, true));
      }
      return out;
    },
    /** stand `obj` 6 m ahead of the game camera and render it from `dist` at height `h` */
    async shot(name: string, obj: THREE.Object3D, o: { dist?: number; h?: number; yaw?: number; fov?: number } = {}) {
      const { dist = 3, h = 1, yaw = 0, fov = 35 } = o;
      game.frame(1 / 60);
      const { base, d } = spot();
      obj.position.copy(base);
      obj.rotation.y = Math.atan2(-d.x, -d.z) + yaw;
      obj.updateMatrixWorld(true);
      const c2 = (game.camera as THREE.PerspectiveCamera).clone(); c2.fov = fov;
      c2.position.set(base.x - d.x * dist, base.y + h + 0.15, base.z - d.z * dist); c2.lookAt(base.x, base.y + h, base.z);
      c2.updateProjectionMatrix(); c2.updateMatrixWorld();
      return render(name, c2);
    },
  };
  w.lab = lab;
}
