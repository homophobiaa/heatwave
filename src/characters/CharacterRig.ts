import * as THREE from 'three';
import { clamp } from '../utils/math';
import { buildBodyParts, LODS, PIVOTS, PARENT, BONE_COUNT, Bone, Part, bit, type Look } from './Body';
import { buildGun, buildReloadProp, MUZZLE } from '../weapons/GunModel';
import { reloadPose, type ReloadPose } from '../weapons/reloadAnim';
import { FOOT_CONFIG, type WeaponId } from '../config';

/** the player's look: pink shirt, cream trousers, shades (the game's established outfit) */
export const PLAYER_LOOK: Look = {
  mask: bit(Part.TorsoM) | bit(Part.SleeveShort) | bit(Part.Trousers) | bit(Part.HairShort) | bit(Part.Shades) | bit(Part.Brows),
  skin: 0xd9a066, top: 0xff4f8b, bottom: 0xf2efe6, shoes: 0x1a1a1a, hair: 0x1b120c, accent: 0xffffff,
  build: 1.04, height: 1.0,
};

const TAU = Math.PI * 2;

/**
 * Reload poses (joint angles x, y, z): the right arm's hold, and the left arm's key poses as
 * upper arm + forearm. 'short' for pistol and SMG, 'long' for shotgun and bazooka.
 */
export const RELOAD_POSE = {
  short: { ru: [-0.42, 0.3, 0.05], rf: [-1.3, 0, 0], rh: [-0.15, 0, 0.55], belt: [0.18, 0, 0.14, -0.4, 0, 0], gun: [-0.25, -0.55, 0, -1.4, -0.35, 0], rack: [-0.3, -0.55, 0, -1.55, -0.35, 0], front: [-1.15, -0.4, 0, -0.35, -0.1, 0] },
  long: { ru: [-0.42, 0.3, 0.05], rf: [-1.05, 0, 0], rh: [-0.5, 0, 0.25], belt: [0.18, 0, 0.14, -0.4, 0, 0], gun: [-0.45, -0.5, 0, -1.05, -0.25, 0], rack: [-0.25, -0.45, 0, -1.3, -0.25, 0], front: [-1.15, -0.4, 0, -0.35, -0.1, 0] },
};
const strideRate = (v: number) => (TAU * v) / (1.3 + 0.25 * Math.max(0, v - 1.5));

/**
 * Posable character: the detailed body split per bone into a joint hierarchy. Its walk and run
 * cycle matches the crowd's shader animation; on top of it come aiming, holding a gun, recoil,
 * jumping and landing.
 */
export class CharacterVisual {
  root = new THREE.Group();
  private bones: THREE.Group[] = [];
  /** target joint angles (x pitch, y yaw, z roll) for this frame */
  private E = Array.from({ length: BONE_COUNT }, () => new THREE.Vector3());
  private cycle = 0;
  private walkW = 0; private runW = 0;
  private t = 0;
  /** gun held in the right hand; one mesh per weapon, only the current one visible */
  private hand = new THREE.Group();
  private guns = new Map<WeaponId, THREE.Mesh>();
  private weapon: WeaponId | null = null;
  /** 0 = relaxed, 1 = arms up aiming */
  aim = 0;
  /** 0..1 how far crouched (eased by the controller) */
  crouch = 0;
  /** aim pitch in radians (+ = up) */
  aimPitch = 0;
  private kick = 0;
  /** reload progress 0..1, or -1 when not reloading */
  reload = -1;
  private rp: ReloadPose = { env: 0, lw: 1, front: 0, rack: 0, carry: false, jolt: 0 };
  /** what the left hand carries while reloading (magazine, shell, rocket), one per weapon */
  private offHand = new THREE.Group();
  private props = new Map<WeaponId, THREE.Mesh>();

  constructor(look: Look = PLAYER_LOOK) {
    const parts = buildBodyParts(LODS[0], look);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    for (let b = 0; b < BONE_COUNT; b++) {
      const g = new THREE.Group();
      g.rotation.order = 'YXZ';
      const p = PIVOTS[b], par = PARENT[b];
      if (par < 0) g.position.set(p[0], p[1], p[2]);
      else { const q = PIVOTS[par]; g.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
      const mesh = new THREE.Mesh(parts[b], mat);
      mesh.castShadow = true;
      g.add(mesh);
      this.bones.push(g);
      (par < 0 ? this.root : this.bones[par]).add(g);
    }
    this.root.scale.setScalar(look.height);
    this.root.children[0].scale.set(look.build, 1, 1 + (look.build - 1) * 0.8);
    // the hand holder maps gun space (+Z barrel, +Y up) onto the hand: barrel along the fingers (-Y)
    this.hand.position.set(0, -0.075, 0.012);
    this.hand.rotation.x = Math.PI / 2;
    this.bones[Bone.RHand].add(this.hand);
    this.offHand.position.set(0, -0.085, 0.02);
    this.offHand.rotation.x = Math.PI / 2;
    this.offHand.visible = false;
    this.bones[Bone.LHand].add(this.offHand);
  }

  setWeapon(id: WeaponId | null) {
    this.weapon = id;
    if (id && !this.guns.has(id)) { const g = buildGun(id); this.guns.set(id, g); this.hand.add(g); }
    this.guns.forEach((g, k) => (g.visible = k === id));
    if (id && !this.props.has(id)) { const m = buildReloadProp(id); this.props.set(id, m); this.offHand.add(m); }
    this.props.forEach((m, k) => (m.visible = k === id));
  }

  /** recoil kick of the arms */
  recoil(amount: number) { this.kick = Math.min(0.5, this.kick + amount); }

  /** world position of the current muzzle */
  muzzle(out: THREE.Vector3) {
    const g = this.weapon ? this.guns.get(this.weapon) : null;
    if (!g) return out.copy(this.root.position).setY(this.root.position.y + 1.4);
    this.root.updateMatrixWorld(true);
    return out.copy(MUZZLE[this.weapon!]).applyMatrix4(g.matrixWorld);
  }

  /** the crowd's gait (kept in step with CrowdMaterial's shader) */
  private gait() {
    const E = this.E, s = Math.sin(this.cycle), c = Math.cos(this.cycle);
    const W = this.walkW, Rn = this.runW, idle = 1 - W;
    const br = Math.sin(this.t * 1.7);
    const legA = 0.4 * W + 0.42 * Rn;
    E[Bone.Pelvis].set(0.05 * Rn, -s * 0.07 * W, idle * 0.025 * Math.sin(this.t * 0.3));
    E[Bone.Chest].set(0.025 * W + 0.17 * Rn + 0.01 * br * idle, s * 0.1 * W, -idle * 0.02 * Math.sin(this.t * 0.3));
    E[Bone.Head].set(-0.04 * Rn, -s * 0.07 * W, 0);
    for (const L of [true, false]) {
      const k = L ? -1 : 1, cc = L ? c : -c;
      const th = k * s * legA - 0.06 * W - 0.22 * Rn;
      const kn = 0.04 + (0.6 * W + 0.8 * Rn) * Math.pow(Math.max(cc, 0), 1.4) + 0.03 * W + 0.2 * Rn;
      E[L ? Bone.LThigh : Bone.RThigh].set(th, 0, (L ? 1 : -1) * (0.02 + idle * 0.02));
      E[L ? Bone.LShin : Bone.RShin].set(kn, 0, 0);
      E[L ? Bone.LFoot : Bone.RFoot].set(-(th + kn) * 0.75 + 0.2 * Math.max(0, k * s) * W, 0, 0);
      const ka = L ? 1 : -1;
      E[L ? Bone.LUpper : Bone.RUpper].set(ka * s * (0.32 * W + 0.5 * Rn) + 0.03 * br * idle, 0, ka * (0.07 + 0.12 * Rn));
      E[L ? Bone.LFore : Bone.RFore].set(-(0.16 + 0.1 * W + 1.05 * Rn) - 0.2 * Math.max(0, -ka * s) * W, 0, 0);
      E[L ? Bone.LHand : Bone.RHand].set(-0.1 * W, 0, 0);
    }
  }

  /** jump state for the animation: vertical speed while airborne, and a 0..1 landing squash */
  /** climb = 0..1 progress of climbing onto something, or -1 */
  animate(dt: number, speed: number, airborne: boolean, vy = 0, land = 0, climb = -1) {
    this.t += dt;
    const E = this.E;
    if (!airborne) this.cycle = (this.cycle + strideRate(speed) * dt) % (TAU * 64);
    const wT = clamp(speed / 1.0, 0, 1), rT = clamp((speed - 2.2) / 2.5, 0, 1);
    const kg = 1 - Math.exp(-dt * 8);
    this.walkW += (wT - this.walkW) * kg; this.runW += (rT - this.runW) * kg;
    this.gait();

    // jumping: push-off tuck on the way up, legs reaching for the ground on the way down
    if (airborne) {
      const up = clamp(vy / FOOT_CONFIG.jumpSpeed, 0, 1), down = clamp(-vy / 6, 0, 1);
      E[Bone.LThigh].set(-0.95 * up - 0.4 * down - 0.15, 0, 0.04);
      E[Bone.LShin].set(1.3 * up + 0.35 * down + 0.2, 0, 0);
      E[Bone.RThigh].set(0.3 * up - 0.15 * down, 0, -0.04);
      E[Bone.RShin].set(0.7 * up + 0.3 * down + 0.15, 0, 0);
      for (const [th, kn, ft] of [[Bone.LThigh, Bone.LShin, Bone.LFoot], [Bone.RThigh, Bone.RShin, Bone.RFoot]]) E[ft].set(-(E[th].x + E[kn].x) * 0.6, 0, 0);
      E[Bone.LUpper].set(-0.7 * up - 0.3 * down, 0, 0.25 + 0.3 * down);
      E[Bone.RUpper].set(0.3 * up - 0.3 * down, 0, -0.25 - 0.3 * down);
      E[Bone.LFore].set(-0.7, 0, 0); E[Bone.RFore].set(-0.6, 0, 0);
      E[Bone.Chest].x = 0.12;
    } else if (climb >= 0) {
      // climbing: hands up on the edge, pull and press down as the body rises, a knee comes up onto the top
      const reach = 1 - clamp((climb - 0.25) / 0.5, 0, 1);
      const knee = Math.sin(Math.PI * clamp((climb - 0.25) / 0.75, 0, 1));
      for (const [up, fore, z] of [[Bone.LUpper, Bone.LFore, 0.1], [Bone.RUpper, Bone.RFore, -0.1]] as [Bone, Bone, number][]) {
        E[up].set(-2.5 * reach - 0.35 * (1 - reach), 0, z * (0.5 + reach));
        E[fore].set(-0.25 * reach - 1.1 * (1 - reach), 0, 0);
      }
      E[Bone.LThigh].set(-1.6 * knee - 0.2, 0, 0.05);
      E[Bone.LShin].set(2.0 * knee + 0.3, 0, 0);
      E[Bone.RThigh].set(0.35 - 0.6 * knee * knee, 0, -0.04);
      E[Bone.RShin].set(0.4 + 0.5 * knee, 0, 0);
      for (const [th, kn, ft] of [[Bone.LThigh, Bone.LShin, Bone.LFoot], [Bone.RThigh, Bone.RShin, Bone.RFoot]]) E[ft].set(-(E[th].x + E[kn].x) * 0.6, 0, 0);
      E[Bone.Chest].x = 0.45 * (1 - 0.5 * climb);
    } else if (this.crouch > 0.001 && land <= 0) {
      // crouched: knees bent and hips low (feet stay flat), the stride kept short; chest and arms forward
      const cw = this.crouch;
      for (const [th, kn, ft] of [[Bone.LThigh, Bone.LShin, Bone.LFoot], [Bone.RThigh, Bone.RShin, Bone.RFoot]]) {
        E[th].x = E[th].x * (1 - 0.45 * cw) - 1.0 * cw;
        E[kn].x = E[kn].x * (1 - 0.45 * cw) + 1.75 * cw;
        E[ft].x = E[ft].x * (1 - cw) - (E[th].x + E[kn].x) * cw;
      }
      E[Bone.Chest].x += 0.32 * cw;
      E[Bone.LUpper].x = E[Bone.LUpper].x * (1 - 0.5 * cw) - 0.35 * cw;
      E[Bone.RUpper].x = E[Bone.RUpper].x * (1 - 0.5 * cw) - 0.35 * cw;
      E[Bone.LFore].x -= 0.5 * cw; E[Bone.RFore].x -= 0.5 * cw;
    } else if (land > 0) {
      // landing: knees absorb the impact, hips drop, chest leans forward
      for (const [th, kn, ft] of [[Bone.LThigh, Bone.LShin, Bone.LFoot], [Bone.RThigh, Bone.RShin, Bone.RFoot]]) {
        E[th].x = E[th].x * (1 - land) - 0.75 * land;
        E[kn].x = E[kn].x * (1 - land) + 1.25 * land;
        E[ft].x = -(E[th].x + E[kn].x) * 0.95;
      }
      E[Bone.Chest].x += 0.3 * land;
      E[Bone.LUpper].x -= 0.4 * land; E[Bone.RUpper].x -= 0.4 * land;
    }

    // guns: relaxed hold low and forward, or raised along the aim with the support hand on the grip
    this.kick *= Math.exp(-dt * 14);
    const a = this.weapon ? this.aim : 0;
    if (this.weapon) {
      const R = E[Bone.RUpper];
      R.x = R.x * 0.3 - 0.32; E[Bone.RFore].x = -0.55;
    }
    const raise = -Math.PI / 2 - this.aimPitch - this.kick;
    const two = this.weapon === 'pistol' ? 0.85 : 1;
    const lerpE = (b: Bone, x: number, y: number, z: number, w: number) => { const e = E[b]; e.set(e.x + (x - e.x) * w, e.y + (y - e.y) * w, e.z + (z - e.z) * w); };
    lerpE(Bone.RUpper, raise, 0.1, 0, a);
    lerpE(Bone.RFore, 0, 0, 0, a);
    lerpE(Bone.RHand, 0, 0, 0, a);
    lerpE(Bone.LUpper, raise + 0.32, -0.62, 0, a * two);
    lerpE(Bone.LFore, -0.62, -0.25, 0, a * two);
    lerpE(Bone.Chest, E[Bone.Chest].x, 0.0, 0, a);

    // reloading: the gun comes down in front of the chest, canted, and the left hand works it
    const rp = this.weapon && this.reload >= 0 ? reloadPose(this.weapon, this.reload, this.rp) : null;
    const rw = rp ? rp.env : 0;
    if (rp && rw > 0) {
      const T = RELOAD_POSE[this.weapon === 'rpg' || this.weapon === 'shotgun' ? 'long' : 'short'];
      lerpE(Bone.RUpper, T.ru[0] + 0.12 * rp.jolt, T.ru[1], T.ru[2], rw);
      lerpE(Bone.RFore, T.rf[0] - 0.1 * rp.jolt, T.rf[1], T.rf[2], rw);
      lerpE(Bone.RHand, T.rh[0], T.rh[1], T.rh[2], rw);
      // left arm: pocket ↔ magazine well, with reaches to the slide or the front of the tube
      const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
      const { belt: BELT, gun: GUN, rack: RACK, front: FRONT } = T;
      let L = mix(BELT, GUN, rp.lw);
      L = mix(L, RACK, rp.rack);
      L = mix(L, FRONT, rp.front);
      lerpE(Bone.LUpper, L[0], L[1], L[2], rw);
      lerpE(Bone.LFore, L[3], L[4], L[5], rw);
      lerpE(Bone.LHand, 0, 0, 0, rw);
      lerpE(Bone.Chest, E[Bone.Chest].x + 0.12, 0.12, 0, rw);
      lerpE(Bone.Head, E[Bone.Head].x + 0.3, 0.1, 0, rw);
    }
    this.offHand.visible = !!rp && rp.carry && rw > 0.3;

    // ease the joints towards the targets (aim follows tightly)
    const k = 1 - Math.exp(-dt * (airborne || climb >= 0 ? 18 : 14));
    for (let b = 0; b < BONE_COUNT; b++) {
      const r = this.bones[b].rotation, e = E[b];
      const kk = (a > 0.05 || rw > 0.05) && (b === Bone.RUpper || b === Bone.RFore || b === Bone.LUpper || b === Bone.LFore) ? 1 : k;
      r.x += (e.x - r.x) * kk; r.y += (e.y - r.y) * kk; r.z += (e.z - r.z) * kk;
    }
    // pelvis height: stride bob and the landing dip
    const pel = this.bones[Bone.Pelvis];
    const bob = airborne ? 0 : (Math.abs(Math.sin(this.cycle)) - 0.6) * (0.035 * this.walkW + 0.05 * this.runW);
    pel.position.y = PIVOTS[Bone.Pelvis][1] + bob * (1 - 0.6 * this.crouch) - land * 0.16 - (airborne || climb >= 0 ? 0 : 0.31 * this.crouch);
  }
}
