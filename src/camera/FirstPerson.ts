import * as THREE from 'three';
import { FP_CONFIG as FP, MELEE_CONFIG, WEAPON_CONFIG, type MeleeMove, type WeaponId } from '../config';
import { buildGun, buildReloadProp, MUZZLE } from '../weapons/GunModel';
import type { CarVisual } from '../vehicles/CarModel';
import { bakedOf } from '../vehicles/baked';

/**
 * First person. In the car, `Cockpit` adds what the driver sees and the outside views never
 * need: the inside of the body shell (the body is single-sided paint), the driver's arms on the
 * wheel, live gauges behind it and a rear-view mirror rendered from the car (resolution and
 * refresh from the settings). On foot, `Viewmodel` holds the hands and the gun in front of the
 * camera: it sways with the walk, kicks with each shot, comes up to the sights when aiming,
 * dips and turns for a reload and throws punches when unarmed.
 */

const skinMat = () => new THREE.MeshStandardMaterial({ color: FP.skin, roughness: 0.7 });
const sleeveMat = () => new THREE.MeshStandardMaterial({ color: FP.sleeve, roughness: 0.85 });

/** a unit limb segment along +y (scaled to length and placed between two points) */
const limbGeo = new THREE.CylinderGeometry(0.5, 0.42, 1, 10, 1).translate(0, 0.5, 0);
/** a hand: a palm with the fingers curled round (a squashed rounded box) */
function handGeo() {
  const g = new THREE.SphereGeometry(0.04, 12, 8);
  g.scale(0.95, 0.6, 1.25);
  return g;
}

/** set a segment mesh to run from a to b with radius r */
function between(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.scale.set(r * 2, len, r * 2);
}

// ---------------------------------------------------------------- cockpit

export class Cockpit {
  private shell: THREE.Mesh | null = null;
  private arms: { upper: THREE.Mesh; fore: THREE.Mesh; hand: THREE.Mesh; side: number }[] = [];
  private gauge: THREE.Mesh;
  private gaugeCtx: CanvasRenderingContext2D;
  private gaugeTex: THREE.CanvasTexture;
  private gaugeT = 0;
  private mirror: THREE.Mesh;
  private mirrorCam = new THREE.PerspectiveCamera(48, 2.6, 0.1, 600);
  private rt: THREE.WebGLRenderTarget | null = null;
  private frameN = 0;
  private group = new THREE.Group();
  private mats: THREE.Material[] = [];
  private doorLinings: THREE.Mesh[] = [];
  private doorTrim: THREE.Mesh[] = [];
  private floor: THREE.Mesh | null = null;

  constructor(private v: CarVisual) {
    const S = v.shape;
    // inside of the body: the same surfaces drawn from behind in a dark headliner colour
    const paintMesh = v.body.children.find((c) => (c as THREE.Mesh).material === v.paint) as THREE.Mesh | undefined;
    if (paintMesh) {
      const m = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.92, side: THREE.BackSide });
      this.mats.push(m);
      this.shell = new THREE.Mesh(paintMesh.geometry, m);
      // no shadow receiving: back faces of a closed shell self-shadow into jagged acne
      this.shell.receiveShadow = false;
      this.group.add(this.shell);
      // the opening doors carry their own skin and frame: line their skin the same way, and hide
      // the frame trim from inside (an open shell whose inward faces draw as jagged black slivers)
      for (const p of v.panels) {
        // a baked door has its own inner skin and door card
        if (!p.name.startsWith('door') || p.group.userData.baked) continue;
        for (const c of p.group.children) {
          const mesh = c as THREE.Mesh;
          if (!mesh.isMesh) continue;
          if (mesh.material === v.paint) {
            const lin = new THREE.Mesh(mesh.geometry, m);
            this.doorLinings.push(lin);
            lin.visible = false;
            p.group.add(lin);
          } else if (!(mesh.material as THREE.Material & { transmission?: number }).transparent && (mesh.material as THREE.Material).type === 'MeshStandardMaterial') {
            this.doorTrim.push(mesh);
          }
        }
      }
    }
    // a floor under the pedals, so the road never shows through the footwells
    const im = v.interior;
    if (im) {
      im.geometry.computeBoundingBox();
      const b = im.geometry.boundingBox!;
      const fm = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 1 });
      this.mats.push(fm);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(b.max.x - b.min.x, b.max.z - b.min.z), fm);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set((b.max.x + b.min.x) / 2, b.min.y + 0.01, (b.max.z + b.min.z) / 2);
      this.floor = floor;
      this.group.add(floor);
    }
    // arms: shoulders by the seat back, hands on the rim
    const skin = skinMat(), sleeve = sleeveMat();
    this.mats.push(skin, sleeve);
    const hg = handGeo();
    for (const side of [1, -1]) {
      const upper = new THREE.Mesh(limbGeo, sleeve), fore = new THREE.Mesh(limbGeo, sleeve), hand = new THREE.Mesh(hg, skin);
      for (const m of [upper, fore, hand]) { m.castShadow = false; this.group.add(m); }
      this.arms.push({ upper, fore, hand, side });
    }
    // gauges: speed, revs and gear on a canvas behind the wheel
    const c = document.createElement('canvas');
    c.width = 512; c.height = 192;
    this.gaugeCtx = c.getContext('2d')!;
    this.gaugeTex = new THREE.CanvasTexture(c);
    this.gaugeTex.colorSpace = THREE.SRGBColorSpace;
    const gm = new THREE.MeshBasicMaterial({ map: this.gaugeTex, toneMapped: false });
    this.mats.push(gm);
    this.gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1125), gm);
    const w = v.steeringWheel;
    if (w) {
      // in the binnacle behind the rim, facing the driver and leaning back with the column
      this.gauge.position.set(w.position.x, w.position.y + 0.07, w.position.z + 0.17);
      this.gauge.rotation.set(-0.3, Math.PI, 0, 'YXZ');
      // a baked cabin has its own instrument panel: find it by looking from the eye over the wheel's hub
      // and lay the gauges on it, so they do not hang in the air in front of the real dashboard
      const baked = bakedOf(v.shape), own = baked?.interior, fixed = baked && FP.gaugeAt[baked.manifest.id];
      if (fixed) {
        this.gauge.position.fromArray(fixed.pos);
        this.gauge.rotation.set(-fixed.lean, Math.PI, 0, 'YXZ');
        this.gauge.scale.setScalar(FP.gaugeBakedScale);
      } else if (own && v.interior) {
        const from = v.eye, dir = new THREE.Vector3(w.position.x, w.position.y + FP.gaugeAim, w.position.z).sub(from).normalize();
        const probe = new THREE.Mesh(v.interior.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        const hit = new THREE.Raycaster(from, dir, 0.2, 1.6).intersectObject(probe)
          .find((h) => h.point.z > w.position.z + 0.06 && h.point.z < w.position.z + 0.5);
        probe.material.dispose();
        if (hit) {
          const n = hit.face ? hit.face.normal.clone() : dir.clone().negate();
          if (n.dot(dir) > 0) n.negate();
          // a panel seen edge-on gives a useless normal: face the driver instead
          if (n.dot(dir) > -0.55) n.copy(dir).negate();
          this.gauge.position.copy(hit.point).addScaledVector(dir, -0.008);
          this.gauge.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(n, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
          this.gauge.scale.setScalar(FP.gaugeBakedScale);
        }
      }
    }
    this.group.add(this.gauge);
    // rear-view mirror at the top of the windscreen
    const mm = new THREE.MeshBasicMaterial({ color: 0x0c0d0f });
    this.mats.push(mm);
    this.mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.075), mm);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.03), new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.6 }));
    this.mats.push(housing.material as THREE.Material);
    const seat = v.seat;
    const my = v.eye.y + 0.05, mz = (w?.position.z ?? seat.z + 0.8) + 0.2;
    housing.position.set(0, my, mz + 0.016);
    this.mirror.position.set(0, my, mz);
    this.mirror.rotation.y = Math.PI;
    // turned a little toward the driver
    housing.rotation.y = -0.12 * Math.sign(seat.x || 1);
    this.mirror.rotation.y = Math.PI - 0.12 * Math.sign(seat.x || 1);
    this.group.add(housing, this.mirror);
    void S;
    this.group.name = 'cockpit';
    v.body.add(this.group);
    this.group.visible = false;
  }

  set visible(on: boolean) {
    this.group.visible = on;
    for (const l of this.doorLinings) l.visible = on;
    for (const t of this.doorTrim) t.visible = !on;
    // the cabin is in the roof's shadow: a little of the light coming in through the glass
    const im = this.v.interior?.material as THREE.MeshStandardMaterial | undefined;
    if (im) { im.emissive.setHex(on ? 0x18181a : 0x000000); }
  }

  /** pose the arms from the wheel, redraw the gauges, render the mirror */
  update(dt: number, s: { speed: number; rpm: number; redline: number; gear: number; kmh: boolean; night: number }, renderer: THREE.WebGLRenderer, scene: THREE.Scene, mirrorQ: number) {
    const v = this.v, w = v.steeringWheel, seat = v.seat;
    if (w) {
      w.updateMatrix();
      for (const a of this.arms) {
        // hands at ten to two on the rim; they turn with the wheel
        const hand = new THREE.Vector3(a.side * 0.14, 0.075, -0.01).applyMatrix4(w.matrix);
        const shoulder = new THREE.Vector3(seat.x + a.side * 0.19, v.eye.y - 0.24, seat.z - 0.02);
        const elbow = shoulder.clone().lerp(hand, 0.5).add(new THREE.Vector3(a.side * 0.09, -0.13, -0.02));
        between(a.upper, shoulder, elbow, 0.045);
        between(a.fore, elbow, hand, 0.037);
        a.hand.position.copy(hand);
        a.hand.quaternion.copy(w.quaternion);
      }
    }
    this.gaugeT -= dt;
    if (this.gaugeT <= 0) { this.gaugeT = 1 / FP.gaugeRate; this.drawGauges(s); }
    // mirror
    const M = FP.mirror[mirrorQ] ?? null;
    const mat = this.mirror.material as THREE.MeshBasicMaterial;
    if (!M) { if (mat.map) { mat.map = null; mat.color.setHex(0x0c0d0f); mat.needsUpdate = true; } return; }
    if (!this.rt || this.rt.width !== M.w) {
      this.rt?.dispose();
      this.rt = new THREE.WebGLRenderTarget(M.w, M.h, { type: THREE.HalfFloatType });
      this.rt.texture.wrapS = THREE.RepeatWrapping;
      // a mirror shows the world reversed left to right
      this.rt.texture.repeat.x = -1; this.rt.texture.offset.x = 1;
      mat.map = this.rt.texture; mat.color.setHex(0xffffff); mat.needsUpdate = true;
    }
    if (this.frameN++ % M.every) return;
    this.mirror.updateWorldMatrix(true, false);
    const p = new THREE.Vector3().setFromMatrixPosition(this.mirror.matrixWorld);
    const q = new THREE.Quaternion().setFromRotationMatrix(this.mirror.matrixWorld);
    // the mirror plane faces the driver (+z of the plane); it shows what is behind, through it
    this.mirrorCam.position.copy(p);
    this.mirrorCam.quaternion.copy(q);
    this.mirrorCam.rotateY(Math.PI);
    this.mirrorCam.updateMatrixWorld();
    const prevT = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    this.group.visible = false;
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, this.mirrorCam);
    renderer.setRenderTarget(prevT);
    this.group.visible = true;
    renderer.shadowMap.autoUpdate = auto;
  }

  private drawGauges(s: { speed: number; rpm: number; redline: number; gear: number; kmh: boolean; night: number }) {
    const g = this.gaugeCtx, W = 512, H = 192;
    g.fillStyle = '#07080a'; g.fillRect(0, 0, W, H);
    const glow = s.night > 0.5 ? '#ff4fa0' : '#e9eef5';
    const dial = (cx: number, frac: number, ticks: number, red: number, label: string, value: string) => {
      const r = 82, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
      g.lineWidth = 3; g.strokeStyle = '#2b2f36';
      g.beginPath(); g.arc(cx, 96, r, a0, a1); g.stroke();
      for (let i = 0; i <= ticks; i++) {
        const a = a0 + (a1 - a0) * (i / ticks), redZone = i / ticks >= red;
        g.strokeStyle = redZone ? '#ff2a3a' : glow; g.lineWidth = i % 2 ? 2 : 4;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 4), 96 + Math.sin(a) * (r - 4)); g.lineTo(cx + Math.cos(a) * (r - (i % 2 ? 12 : 18)), 96 + Math.sin(a) * (r - (i % 2 ? 12 : 18))); g.stroke();
      }
      const a = a0 + (a1 - a0) * Math.min(1, Math.max(0, frac));
      g.strokeStyle = '#ff6a2a'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(cx, 96); g.lineTo(cx + Math.cos(a) * (r - 8), 96 + Math.sin(a) * (r - 8)); g.stroke();
      g.fillStyle = '#16181c'; g.beginPath(); g.arc(cx, 96, 12, 0, Math.PI * 2); g.fill();
      g.fillStyle = glow; g.font = 'bold 28px Inter, sans-serif'; g.textAlign = 'center';
      g.fillText(value, cx, 150);
      g.font = '13px Inter, sans-serif'; g.fillStyle = '#8b93a0'; g.fillText(label, cx, 172);
    };
    const sp = s.speed * (s.kmh ? 3.6 : 2.237), top = s.kmh ? 320 : 200;
    dial(118, sp / top, 16, 2, s.kmh ? 'KM/H' : 'MPH', String(Math.round(sp)));
    const rl = Math.ceil(s.redline / 1000 + 1);
    dial(394, s.rpm / (rl * 1000), rl * 2, s.redline / (rl * 1000), 'RPM x1000', (s.rpm / 1000).toFixed(1));
    // gear in the middle
    g.fillStyle = '#ffb347'; g.font = 'bold 64px Inter, sans-serif'; g.textAlign = 'center';
    g.fillText(s.gear < 0 ? 'R' : s.gear === 0 ? 'N' : String(s.gear), 256, 118);
    // shift light
    if (s.rpm > s.redline * 0.92) { g.fillStyle = '#ff2a3a'; g.beginPath(); g.arc(256, 40, 10, 0, Math.PI * 2); g.fill(); }
    this.gaugeTex.needsUpdate = true;
  }

  dispose() {
    this.visible = false;
    for (const l of this.doorLinings) l.removeFromParent();
    this.floor?.geometry.dispose();
    this.group.removeFromParent();
    this.rt?.dispose();
    this.gaugeTex.dispose();
    this.gauge.geometry.dispose(); this.mirror.geometry.dispose();
    for (const m of this.mats) m.dispose();
  }
}

// ---------------------------------------------------------------- on foot

/** hip, sights and reload poses of the gun in camera space (camera looks down -z) */
const HIP = new THREE.Vector3(0.17, -0.19, -0.42), SIGHT = new THREE.Vector3(0, -0.128, -0.4);

export class Viewmodel {
  readonly group = new THREE.Group();
  private gunHolder = new THREE.Group();
  private guns: Partial<Record<WeaponId, THREE.Mesh>> = {};
  private props: Partial<Record<WeaponId, THREE.Mesh>> = {};
  private right: { fore: THREE.Mesh; hand: THREE.Mesh };
  private left: { fore: THREE.Mesh; hand: THREE.Mesh };
  private kick = 0;
  private kickV = 0;
  private aimK = 0;
  private lastShots = 0;
  private swayX = 0; private swayY = 0;

  constructor() {
    const skin = skinMat(), sleeve = sleeveMat(), hg = handGeo();
    const arm = () => {
      const fore = new THREE.Mesh(limbGeo, sleeve), hand = new THREE.Mesh(hg, skin);
      this.group.add(fore, hand);
      return { fore, hand };
    };
    this.right = arm(); this.left = arm();
    this.group.add(this.gunHolder);
    this.group.traverse((o) => { o.frustumCulled = false; o.renderOrder = 10; });
    this.group.visible = false;
  }

  private gun(id: WeaponId) {
    let g = this.guns[id];
    if (!g) {
      g = buildGun(id);
      g.scale.setScalar(1);
      g.castShadow = false;
      // the models point down +z; the camera looks down -z
      g.rotation.y = Math.PI;
      g.frustumCulled = false;
      this.guns[id] = g;
      this.gunHolder.add(g);
    }
    return g;
  }

  /** where the muzzle is in the world (for tracers and flashes) */
  muzzle(id: WeaponId, out: THREE.Vector3) {
    const g = this.guns[id];
    if (!g) return false;
    g.updateWorldMatrix(true, false);
    out.copy(MUZZLE[id]).applyMatrix4(g.matrixWorld);
    return true;
  }

  /**
   * pose for this frame. shots counts fired rounds (each new one kicks); reload is 0..1 through
   * a reload or -1; melee is the current move and its progress
   */
  update(dt: number, s: { weapon: WeaponId | null; aim: number; shots: number; reload: number; melee: MeleeMove | null; meleeP: number; guard: number; bob: number; bobAmt: number; lookDX: number; lookDY: number; sprint: boolean }) {
    const t = dt;
    if (s.shots !== this.lastShots) {
      if (s.shots > this.lastShots && s.weapon) this.kickV += 3 + WEAPON_CONFIG[s.weapon].recoil * 60;
      this.lastShots = s.shots;
    }
    // recoil spring
    this.kickV += (-this.kick * 260 - this.kickV * 24) * t;
    this.kick += this.kickV * t;
    this.aimK += ((s.weapon ? s.aim : 0) - this.aimK) * Math.min(1, t * 14);
    // the hands lag the view a little when it turns
    this.swayX += (-s.lookDX * 0.0005 - this.swayX) * Math.min(1, t * 8);
    this.swayY += (s.lookDY * 0.0005 - this.swayY) * Math.min(1, t * 8);
    const bx = Math.sin(s.bob) * 0.012 * s.bobAmt * (1 - 0.8 * this.aimK), by = -Math.abs(Math.cos(s.bob)) * 0.01 * s.bobAmt * (1 - 0.8 * this.aimK);
    for (const [id, g] of Object.entries(this.guns)) g!.visible = id === s.weapon;
    for (const p of Object.values(this.props)) p!.visible = false;
    const R = this.right, L = this.left;
    if (s.weapon) {
      const g = this.gun(s.weapon);
      g.visible = true;
      const pos = HIP.clone().lerp(SIGHT, this.aimK);
      if (s.weapon === 'rpg') pos.add(new THREE.Vector3(0.04, 0.03 * (1 - this.aimK), 0.06));
      pos.x += bx + this.swayX; pos.y += by + this.swayY - (s.sprint ? 0.06 : 0);
      pos.z += this.kick * 0.06;
      const rot = new THREE.Euler(this.kick * 0.18 + (s.sprint ? -0.35 : 0), s.sprint ? 0.5 : 0, s.sprint ? 0.25 : 0);
      // reload: the gun drops and rolls, the left hand goes to the magazine well and back
      let lh = new THREE.Vector3(-0.02, -0.05, 0.15);
      if (s.reload >= 0) {
        const r = Math.sin(Math.PI * Math.min(1, s.reload * 1.15));
        pos.y -= 0.08 * r; pos.x -= 0.03 * r;
        rot.x += 0.35 * r; rot.z += 0.55 * r;
        const ph = s.reload;
        lh = new THREE.Vector3(-0.05 - 0.2 * Math.sin(Math.PI * ph), -0.12 - 0.18 * Math.sin(Math.PI * ph), 0.06);
        let p = this.props[s.weapon];
        if (!p) { p = buildReloadProp(s.weapon); p.castShadow = false; p.frustumCulled = false; this.props[s.weapon] = p; this.group.add(p); }
        p.visible = ph > 0.15 && ph < 0.75;
        p.position.copy(lh.clone().applyEuler(rot).add(pos));
      }
      this.gunHolder.position.copy(pos);
      this.gunHolder.rotation.copy(rot);
      this.gunHolder.updateMatrix();
      // right hand on the grip, left on the fore-end (or the magazine in a reload)
      const grip = new THREE.Vector3(0, -0.04, 0.02).applyMatrix4(this.gunHolder.matrix);
      const fore = (s.weapon === 'pistol' ? new THREE.Vector3(-0.02, -0.05, 0.0) : s.reload >= 0 ? lh : new THREE.Vector3(0, -0.01, -(s.weapon === 'shotgun' ? 0.3 : s.weapon === 'rpg' ? 0.25 : 0.2))).applyMatrix4(this.gunHolder.matrix);
      this.pose(R, new THREE.Vector3(0.3, -0.45, 0.05), grip);
      this.pose(L, new THREE.Vector3(-0.25, -0.45, 0.0), fore);
    } else {
      // fists: guard up, and the punches and kicks of the melee moves
      const guard = Math.max(s.guard, s.melee ? 1 : 0.35);
      const base = (side: number) => new THREE.Vector3(side * 0.16, -0.22 + 0.08 * guard + by, -0.36 - 0.02 * guard).add(new THREE.Vector3(bx + this.swayX, this.swayY, 0));
      const rh = base(1), lhp = base(-1);
      if (s.melee && s.melee !== 'kick') {
        const M = MELEE_CONFIG.moves[s.melee];
        const p = s.meleeP, out = p < M.a ? p / M.a : p < M.b ? 1 : Math.max(0, 1 - (p - M.b) / (1 - M.b));
        const e = out * out * (3 - 2 * out);
        const hand = s.melee === 'cross' ? lhp : rh;
        if (s.melee === 'upper') hand.add(new THREE.Vector3(-0.08 * e, 0.16 * e, -0.2 * e));
        else hand.add(new THREE.Vector3(-Math.sign(hand.x) * 0.1 * e, 0.05 * e, -0.3 * e));
      }
      this.pose(R, new THREE.Vector3(0.3, -0.45, 0.05), rh);
      this.pose(L, new THREE.Vector3(-0.3, -0.45, 0.05), lhp);
    }
  }

  private pose(a: { fore: THREE.Mesh; hand: THREE.Mesh }, from: THREE.Vector3, hand: THREE.Vector3) {
    between(a.fore, from, hand, 0.042);
    a.hand.position.copy(hand);
    a.hand.quaternion.copy(a.fore.quaternion);
  }
}
