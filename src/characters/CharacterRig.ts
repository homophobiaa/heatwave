import * as THREE from 'three';
import { clamp } from '../utils/math';
import { GeoBuilder } from '../utils/GeoBuilder';
import { buildBodyParts, LODS, PIVOTS, PARENT, BONE_COUNT, Bone, Part, bit, type Look } from './Body';
import { buildGun, buildReloadProp, muzzleOf } from '../weapons/GunModel';
import { reloadPose, type ReloadPose } from '../weapons/reloadAnim';
import { FP_CONFIG, FOOT_CONFIG, MELEE_CONFIG, type WeaponId, type MeleeMove } from '../config';
import { Human } from './Human';
import type { People, PersonKind } from './people';

/**
 * Where a held gun sits on the skinned right hand, and the reload prop on the left: position (m)
 * and rotation (rad, XYZ) in hand-bone space (+Y runs along the hand towards the fingers).
 * GRIP.r was solved from the pistol aim pose (handle at the palm centre, nudged to the palm side;
 * barrel along the forearm, slide up), not tuned by eye. GRIP.l is still the first guess.
 */
export const GRIP = { r: { pos: [-0.0321, 0.0507, -0.0082], rot: [-1.665, -0.159, -2.816] }, l: { pos: [-0.03, 0.09, 0.02], rot: [-Math.PI / 2, 0, -Math.PI / 2] } };
/** gun models are built 1.3x for the blocky body; on a realistic hand they are shown at this size */
const SKINNED_GUN_SCALE = 0.9 / 1.3;

/** the player's look: pink shirt, cream trousers, shades (the game's established outfit) */
export const PLAYER_LOOK: Look = {
  mask: bit(Part.TorsoM) | bit(Part.SleeveShort) | bit(Part.Trousers) | bit(Part.HairShort) | bit(Part.Shades) | bit(Part.Brows),
  skin: 0xd9a066, top: 0xff4f8b, bottom: 0xf2efe6, shoes: 0x1a1a1a, hair: 0x1b120c, accent: 0xffffff,
  build: 1.04, height: 1.0,
};

const TAU = Math.PI * 2;

/**
 * A closed fist in hand-bone space (wrist at the origin, hanging along -Y, knuckles forward along
 * +Z): the back of the hand, the knuckle row, the folded fingers on the palm side and the thumb
 * across them. inward = the palm's side (+1 or -1 along X).
 */
export const FIST = { back: [0.024, 0.046, 0.04, 0.003, -0.05], knuckle: [0.0185, 0.076, 0.005, -0.088], fold: [0.017, 0.07, 0.024, -0.07], thumb: [0.0105, 0.046, 0.022, -0.064, 0.036, 0.7] };
function buildFist(inward: number, skin: number) {
  const b = new GeoBuilder(), F = FIST;
  b.setColor(skin);
  const along = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  b.geometry(new THREE.SphereGeometry(1, 12, 8), new THREE.Matrix4().makeScale(F.back[0], F.back[1], F.back[2]).setPosition(inward * F.back[3], F.back[4], 0.004));
  b.geometry(new THREE.CapsuleGeometry(F.knuckle[0], F.knuckle[1] - 2 * F.knuckle[0], 4, 10), along.clone().setPosition(inward * F.knuckle[2], F.knuckle[3], 0.004));
  b.setColor(skin, 0.92);
  b.geometry(new THREE.CapsuleGeometry(F.fold[0], F.fold[1] - 2 * F.fold[0], 4, 10), along.clone().setPosition(inward * F.fold[2], F.fold[3], 0.002));
  b.setColor(skin);
  b.geometry(new THREE.CapsuleGeometry(F.thumb[0], F.thumb[1] - 2 * F.thumb[0], 4, 8), new THREE.Matrix4().makeRotationX(F.thumb[5]).setPosition(inward * F.thumb[2], F.thumb[3], F.thumb[4]));
  return b.build();
}

type BonePose = Partial<Record<Bone, [number, number, number]>>;
/**
 * Fighting poses (joint angles x, y, z per bone). Chest and pelvis yaw: + turns to the left, so -
 * brings the left shoulder forward. Upper arms: x - raises forward, y - swings the left arm across.
 * Each move has a wind-up and a strike pose; the guard is the base between them.
 */
export const MELEE_POSE: { guard: BonePose; moves: Record<MeleeMove, { wind: BonePose; strike: BonePose }> } = {
  guard: {
    [Bone.Chest]: [0.08, -0.2, 0], [Bone.Head]: [0.06, 0.2, 0],
    [Bone.LUpper]: [-0.55, -0.45, 0], [Bone.LFore]: [-2.0, 0, 0], [Bone.LHand]: [0, 0, 0],
    [Bone.RUpper]: [-0.45, 0.5, 0], [Bone.RFore]: [-2.15, 0, 0], [Bone.RHand]: [0, 0, 0],
  },
  moves: {
    jab: {
      wind: { [Bone.LUpper]: [-1.05, -0.35, 0.1], [Bone.LFore]: [-1.8, 0, 0], [Bone.Chest]: [0.08, -0.12, 0] },
      strike: { [Bone.LUpper]: [-1.55, 0.12, 0], [Bone.LFore]: [-0.08, 0, 0], [Bone.Chest]: [0.12, -0.45, 0], [Bone.Head]: [0.06, 0.4, 0] },
    },
    cross: {
      wind: { [Bone.RUpper]: [-0.6, 0.5, -0.1], [Bone.RFore]: [-2.2, 0, 0], [Bone.Chest]: [0.06, -0.42, 0] },
      strike: { [Bone.RUpper]: [-1.55, -0.12, 0], [Bone.RFore]: [-0.08, 0, 0], [Bone.Chest]: [0.14, 0.42, 0], [Bone.Pelvis]: [0, 0.22, 0], [Bone.Head]: [0.06, -0.35, 0] },
    },
    upper: {
      wind: { [Bone.RUpper]: [0.15, 0.25, -0.1], [Bone.RFore]: [-1.7, 0, 0], [Bone.Chest]: [0.32, -0.3, 0], [Bone.LThigh]: [-0.3, 0, 0.04], [Bone.LShin]: [0.5, 0, 0], [Bone.RThigh]: [-0.25, 0, -0.04], [Bone.RShin]: [0.45, 0, 0] },
      strike: { [Bone.RUpper]: [-1.15, 0.15, 0], [Bone.RFore]: [-1.5, 0, 0], [Bone.Chest]: [-0.1, 0.32, 0], [Bone.Pelvis]: [0, 0.2, 0], [Bone.Head]: [-0.1, -0.3, 0] },
    },
    kick: {
      wind: { [Bone.RThigh]: [-1.6, 0, -0.05], [Bone.RShin]: [2.2, 0, 0], [Bone.RFoot]: [0, 0, 0], [Bone.LShin]: [0.2, 0, 0], [Bone.Chest]: [-0.08, -0.1, 0] },
      strike: { [Bone.RThigh]: [-1.55, 0, -0.05], [Bone.RShin]: [0.08, 0, 0], [Bone.RFoot]: [0.5, 0, 0], [Bone.LThigh]: [0.12, 0, 0], [Bone.LShin]: [0.15, 0, 0], [Bone.Chest]: [-0.32, -0.1, 0], [Bone.Head]: [0.25, 0.1, 0] },
    },
  },
};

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
/** how far the legs turn from the chest when strafing (rad), and the hysteresis round the side */
const STRAFE_TWIST = 1.2, STRAFE_FLIP = 0.17;
/** turning on the spot faster than TURN_STEP_MIN (rad/s) steps the feet, at GAIN m/s per rad/s up to MAX m/s */
const TURN_STEP_MIN = 1.2, TURN_STEP_GAIN = 0.35, TURN_STEP_MAX = 0.9;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** 1/s: how fast the stepping direction follows the direction of travel */
const STRAFE_EASE = 9;

/** where the support hand's wrist goes on each gun (gun space: +Z barrel, +Y up, metres before scaling) */
const SUPPORT: Record<WeaponId, THREE.Vector3> = {
  pistol: new THREE.Vector3(-0.01, -0.01, -0.04),
  smg: new THREE.Vector3(0.01, -0.02, 0.2),
  shotgun: new THREE.Vector3(0.01, -0.01, 0.34),
  rpg: new THREE.Vector3(0, -0.03, 0.32),
};
/** how far the support hand's fingers close round the gun when aiming (0..1) */
const SUPPORT_CURL = 0.65;
/** a shouldered long gun's grip hand: this far ahead of the shoulder along the aim, below and in (m) */
const SHOULDER = { fwd: 0.3, down: 0.1, inward: 0.05 };
/** at rest the gun hand sits low in front (ahead of, below and in from the shoulder, m), muzzle pitched down (rad) */
const LOW_READY = { fwd: 0.3, down: 0.42, inward: 0.12, pitch: -0.6 };
/** the guns sit rolled a quarter turn in the skinned hand, so the palm wraps the grip */
const GRIP_ROLL = Math.PI / 2;
const _hgF = new THREE.Vector3(), _hgA = new THREE.Vector3(), _hgB = new THREE.Vector3(), _hgD = new THREE.Vector3(), _hgE = new THREE.Vector3();
const _hgC2 = new THREE.Vector3();
const _hgQ = new THREE.Quaternion(), _hgC = new THREE.Quaternion(), _hgR = new THREE.Quaternion(), _hgR2 = new THREE.Quaternion(), _hgI = new THREE.Quaternion();

export class CharacterVisual {
  /** the realistic people, once loaded: every visual (player, staff) moves onto a skinned body */
  static people: People | null = null;
  /** ground height under a point, for foot placement (set by the game) */
  static ground: ((x: number, z: number, y: number) => number) | null = null;
  private static all = new Set<CharacterVisual>();
  private static staffN = 0;
  static adopt(people: People) {
    CharacterVisual.people = people;
    for (const v of CharacterVisual.all) v.upgrade();
  }
  root = new THREE.Group();
  /** the skinned body when the realistic people are loaded (the procedural one stays as a fallback) */
  human: Human | null = null;
  private isPlayer: boolean;
  private wasAir = false;
  /** forget being in the air (a fall took over the body: no landing to play afterwards) */
  grounded() { this.wasAir = false; }
  private groundFn = (x: number, z: number) => CharacterVisual.ground!(x, z, this.root.position.y + 0.6);
  private bones: THREE.Group[] = [];
  /** target joint angles (x pitch, y yaw, z roll) for this frame */
  private E = Array.from({ length: BONE_COUNT }, () => new THREE.Vector3());
  private cycle = 0;
  private walkW = 0; private runW = 0;
  private t = 0;
  /** gun held in the right hand; one mesh per weapon, only the current one visible */
  private hand = new THREE.Group();
  private guns = new Map<WeaponId, THREE.Object3D>();
  private weapon: WeaponId | null = null;
  /** 0 = relaxed, 1 = arms up aiming */
  aim = 0;
  /** 0..1 how far crouched (eased by the controller) */
  crouch = 0;
  /** aim pitch in radians (+ = up) */
  aimPitch = 0;
  private kick = 0;
  /** unarmed fighting: the move in progress, its progress 0..1, and how far the fists are up */
  fight: MeleeMove | null = null;
  fightP = -1;
  guard = 0;
  /** reload progress 0..1, or -1 when not reloading */
  reload = -1;
  private rp: ReloadPose = { env: 0, lw: 1, front: 0, rack: 0, carry: false, jolt: 0 };
  /** what the left hand carries while reloading (magazine, shell, rocket), one per weapon */
  private offHand = new THREE.Group();
  private props = new Map<WeaponId, THREE.Object3D>();

  /** which person to wear (dev tools); default: the player's body, or the next townsperson for staff */
  private kindId: string | null;
  constructor(look: Look = PLAYER_LOOK, kindId: string | null = null) {
    this.isPlayer = look === PLAYER_LOOK;
    this.kindId = kindId;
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
    // closed fists that replace the open hands when fighting (and the gun hand's grip)
    for (const b of [Bone.LHand, Bone.RHand]) {
      const fist = new THREE.Mesh(buildFist(-Math.sign(PIVOTS[b][0]), look.skin), mat);
      fist.castShadow = true;
      fist.visible = false;
      this.bones[b].add(fist);
      this.fists.push({ fist, open: this.bones[b].children[0], c: 0, wait: 1 + Math.random() * 4, flex: 0, hold: 0 });
    }
    CharacterVisual.all.add(this);
    if (CharacterVisual.people) this.upgrade();
  }

  /** move onto a realistic skinned body (the player's own, or one of the townspeople for staff) */
  private upgrade() {
    const P = CharacterVisual.people;
    if (!P || this.human) return;
    let kind: PersonKind | null = this.kindId ? (this.kindId === 'player' ? P.player : P.kinds.find((k) => k.id === this.kindId) ?? null) : this.isPlayer ? P.player : null;
    if (!kind) kind = P.kinds[(CharacterVisual.staffN++ * 7) % P.kinds.length];
    if (!kind) return;
    this.guns.forEach((g) => (g.rotation.z = GRIP_ROLL));
    const h = new Human(P, kind);
    this.human = h;
    this.bones[0].visible = false;
    this.root.scale.setScalar(1);
    this.root.add(h.root);
    const set = (g: THREE.Group, bone: string, G: { pos: number[]; rot: number[] }) => {
      h.bone(bone).add(g);
      g.position.fromArray(G.pos);
      g.rotation.set(G.rot[0], G.rot[1], G.rot[2]);
    };
    set(this.hand, 'hand_r', GRIP.r);
    set(this.offHand, 'hand_l', GRIP.l);
    this.hand.scale.setScalar(SKINNED_GUN_SCALE);
    this.offHand.scale.setScalar(SKINNED_GUN_SCALE);
    h.update(0);
  }

  /**
   * Moving other than straight ahead (strafing or backing off while aiming): the legs turn
   * towards the direction of travel, up to STRAFE_TWIST either way, and step backwards when it is
   * behind; the spine keeps the chest on the heading. Hysteresis around the side keeps the stride
   * from flipping between forwards and backwards.
   */
  private steer(h: Human, dt: number, speed: number, off: boolean, dir: number) {
    if (h.directional) {
      // real side and backward steps: the stepping set is the nearest of forwards, left, back and
      // right (hysteresis at the boundaries, a short cross-fade on a change), and the legs turn
      // by what is left over (at most ~half a quadrant), the chest staying on the aim
      h.back = false;
      const moving = !off && speed > 0.3;
      this.travel = moving ? wrap(this.travel + wrap(dir - this.travel) * (1 - Math.exp(-dt * STRAFE_EASE))) : 0;
      let sec = this.sector;
      if (!moving) sec = 0;
      else {
        const rel = wrap(this.travel - sec * (Math.PI / 2));
        if (Math.abs(rel) > Math.PI / 4 + STRAFE_FLIP) sec = (((Math.round(this.travel / (Math.PI / 2)) % 4) + 4) % 4);
      }
      if (sec !== this.sector) { this.sector = sec; h.blendFrom(0.22); }
      h.moveDir = wrap(sec * (Math.PI / 2));
      const want = moving ? THREE.MathUtils.clamp(wrap(this.travel - h.moveDir), -STRAFE_TWIST, STRAFE_TWIST) : 0;
      this.twist += (want - this.twist) * (1 - Math.exp(-dt * 14));
      if (Math.abs(this.twist) < 1e-3) this.twist = 0;
      h.twist = this.twist; h.root.rotation.y = this.twist;
      return;
    }
    let want = 0;
    if (!off && speed > 0.3) {
      const a = Math.abs(dir);
      if (a > Math.PI / 2 + STRAFE_FLIP) this.backing = true;
      else if (a < Math.PI / 2 - STRAFE_FLIP) this.backing = false;
      const rel = this.backing ? wrap(dir - Math.PI) : dir;
      want = clamp(rel, -STRAFE_TWIST, STRAFE_TWIST);
    } else if (speed <= 0.3) this.backing = false;
    h.back = this.backing && speed > 0.3;
    this.twist += (want - this.twist) * (1 - Math.exp(-dt * 10));
    if (Math.abs(this.twist) < 1e-3) this.twist = 0;
    h.twist = this.twist;
    h.root.rotation.y = this.twist;
  }
  private twist = 0;
  private backing = false;
  /** directional stepping: smoothed travel direction (rad, relative to the facing) and its quadrant (0 fwd, 1 left, 2 back, 3 right) */
  private travel = 0;
  private sector = 0;
  private lastYaw = 0;
  private turnRate = 0;

  /** the skinned body's frame: base motion (locomotion, jumps, climbing) and upper-body layers */
  private animateHuman(dt: number, speed: number, airborne: boolean, vy: number, land: number, climb: number, dir: number) {
    const h = this.human!;
    this.t += dt;
    this.steer(h, dt, speed, airborne || climb >= 0, dir);
    this.kick *= Math.exp(-dt * 14);
    // base: climbing, jumping (take-off, air, landing), or the locomotion blend
    if (climb >= 0) { h.play('ClimbUp_1m_RM', { rate: 0, fade: 0.12 }); h.scrub(climb); }
    else if (airborne) {
      if (!this.wasAir) {
        const js = h.motion('Jump_Start');
        if (vy > 1 && js) h.play('Jump_Start', { time: js.duration * 0.45, rate: 1.4, fade: 0.08, restart: true });
        else h.play('Jump_Loop', { loop: true, fade: 0.3 });
      } else if (h.playing === 'Jump_Start' && h.progress >= 1) h.play('Jump_Loop', { loop: true, fade: 0.25 });
    } else if (this.wasAir) {
      h.play('Jump_Land', { rate: 1.6, fade: 0.06, restart: true });
    } else if (h.playing === 'Jump_Land') {
      if (h.progress > 0.45 || speed > 1.5) h.setLoco(0.25);
    } else if (h.playing) h.setLoco(0.25);
    this.wasAir = airborne;
    // turning on the spot: step round instead of pivoting on planted feet
    const yaw = this.root.rotation.y, turn = dt > 0 ? Math.min(6, Math.abs(wrap(yaw - this.lastYaw)) / dt) : 0; // capped: a teleport is not a turn
    this.lastYaw = yaw;
    this.turnRate += (turn - this.turnRate) * (1 - Math.exp(-dt * 8));
    const shuffle = airborne || climb >= 0 ? 0 : clamp((this.turnRate - TURN_STEP_MIN) * TURN_STEP_GAIN, 0, TURN_STEP_MAX);
    h.speed = Math.max(speed, shuffle);
    h.crouch = this.crouch;
    // upper body
    const a = this.weapon ? this.aim : 0;
    const rp = this.weapon && this.reload >= 0 ? reloadPose(this.weapon, this.reload, this.rp) : null;
    const rw = rp ? rp.env : 0;
    h.pitch = 0; h.legKick = 0;
    if (this.weapon) {
      h.overlay('Pistol_Idle_Loop', this.t, (1 - a) * (1 - rw), 'rightArm');
      if (a > 0.01) {
        h.overlay('Pistol_Aim_Neutral', 0, a, 'upper');
        const p = this.aimPitch;
        h.overlay(p > 0 ? 'Pistol_Aim_Up' : 'Pistol_Aim_Down', 0, a * Math.min(1, Math.abs(p) / 0.8), 'upper');
        h.pitch = a * (p - THREE.MathUtils.clamp(p, -0.8, 0.8));
      }
      if (rp && rw > 0) { const m = h.motion('Pistol_Reload'); if (m) h.overlay('Pistol_Reload', this.reload * m.duration, rw, 'upper'); }
    } else if (this.guard > 0.01) {
      const g = h.motion('Punch_Enter');
      if (g) h.overlay('Punch_Enter', g.duration, this.guard, 'upper');
      if (this.fight && this.fightP >= 0) {
        const M = MELEE_CONFIG.moves[this.fight], p = this.fightP;
        if (this.fight === 'kick') {
          // no kick in the library: the right leg swings up and snaps out (procedural)
          // fast chamber, snap out to full extension at the strike, a short hold, then pull back
          const e = (x: number) => 1 - (1 - x) * (1 - x);
          h.legKick = p < M.a ? 0.55 * e(p / M.a) : p < M.b ? 0.55 + 0.45 * e((p - M.a) / (M.b - M.a))
            : p < M.b + 0.08 ? 1 : Math.max(0, 1 - e((p - M.b - 0.08) / (0.92 - M.b)));
        } else {
          const clip = this.fight === 'jab' ? 'Punch_Jab' : this.fight === 'cross' ? 'Punch_Cross' : 'Melee_Hook';
          const m = h.motion(clip);
          // the strike lands at the move's b point; the clips land theirs about 40% in
          if (m) h.overlay(clip, (p < M.b ? (p / M.b) * 0.4 : 0.4 + ((p - M.b) / (1 - M.b)) * 0.6) * m.duration, 1, 'upper');
        }
      }
    }
    this.offHand.visible = !!rp && rp.carry && rw > 0.3;
    const mounted = this.weapon && this.guns.get(this.weapon)?.getObjectByName('Heatwave_reload');
    if (mounted) mounted.visible = !this.offHand.visible;
    h.kick = this.kick;
    // the clips keep hands open: close the gun hand around the grip, and both into fists on guard
    const fist = Math.min(1, this.guard * 1.15);
    h.curlR = this.weapon ? 1 : fist;
    // aiming, the support hand closes round the grip or foregrip it holds
    h.curlL = this.weapon ? (rp && rp.carry && rw > 0.3 ? 0.55 : SUPPORT_CURL * a) : fist;
    h.ground = CharacterVisual.ground && !airborne && climb < 0 ? this.groundFn : null;
    h.update(dt);
    if (this.weapon && rw < 0.98) this.holdGun(h, a, 1 - rw);
  }

  /**
   * Aiming, after the clips: the gun hand turns so the barrel lies along the aim (heading, pitch and
   * recoil) with the gun upright, whatever the retargeted clip left; then the other hand reaches for
   * its support point on the gun (round the grip for the pistol, under the barrel for the others).
   * w blends it in with the aim.
   */
  private holdGun(h: Human, a: number, w: number) {
    const gun = this.guns.get(this.weapon!);
    const hand = h.bone('hand_r');
    if (!gun || !hand) return;
    this.root.updateMatrixWorld(true);
    // aim: along the aim with recoil; at rest: low ready, the muzzle down in front
    const p = THREE.MathUtils.lerp(LOW_READY.pitch, this.aimPitch + this.kick * 0.5, a), yaw = this.root.rotation.y;
    const F = _hgF.set(Math.sin(yaw) * Math.cos(p), Math.sin(p), Math.cos(yaw) * Math.cos(p));
    // where the gun hand's wrist goes: low ready at rest; aiming, long guns come back into the
    // shoulder and the pistol stays where the clip holds it at arm's length
    const long = this.weapon !== 'pistol';
    if (long || a < 0.999) {
      const sh = h.bone('upperarm_r').getWorldPosition(_hgB);
      const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const now = hand.getWorldPosition(_hgD);
      const inward = this.weapon === 'rpg' ? -FP_CONFIG.launcher.shoulderOut : SHOULDER.inward;
      const height = this.weapon === 'rpg' ? FP_CONFIG.launcher.shoulderUp : -SHOULDER.down;
      const aimT = long ? _hgE.copy(sh).addScaledVector(F, SHOULDER.fwd).add(_hgA.set(rx * inward, height, rz * inward)) : _hgE.copy(now);
      const restT = _hgA.copy(sh).add(_hgC2.set(fx * LOW_READY.fwd + rx * LOW_READY.inward, -LOW_READY.down, fz * LOW_READY.fwd + rz * LOW_READY.inward));
      const t = restT.lerp(aimT, a);
      h.reachArm('r', now.lerp(t, w));
    }
    const qg = gun.getWorldQuaternion(_hgQ);
    const cur = _hgA.set(0, 0, 1).applyQuaternion(qg);
    const C = _hgC.setFromUnitVectors(cur, F);
    // roll the gun upright about the barrel
    const up = _hgB.set(0, 1, 0).applyQuaternion(qg).applyQuaternion(C);
    up.addScaledVector(F, -up.dot(F)).normalize();
    const want = _hgD.set(0, 1, 0).addScaledVector(F, -F.y).normalize();
    const roll = Math.atan2(_hgE.crossVectors(up, want).dot(F), up.dot(want));
    C.premultiply(_hgR.setFromAxisAngle(F, roll));
    C.slerp(_hgI, 1 - w);
    // hand world rotation -> C * it, back into the hand's parent space
    const qh = hand.getWorldQuaternion(_hgR2);
    hand.parent!.getWorldQuaternion(_hgQ);
    hand.quaternion.copy(_hgQ.invert().multiply(C.multiply(qh)));
    hand.updateMatrixWorld(true);
    if (a < 0.02) return;
    // support hand
    const sp = SUPPORT[this.weapon!];
    gun.updateMatrixWorld(true);
    const t = _hgA.copy(sp).applyMatrix4(gun.matrixWorld);
    const lh = h.bone('hand_l');
    if (!lh) return;
    const now = lh.getWorldPosition(_hgB);
    h.reachArm('l', now.lerp(t, w * a));
  }
  /** c: 0 open .. 1 clenched, eased; the open hand's fingers draw in, then the fist takes over */
  private fists: { fist: THREE.Object3D; open: THREE.Object3D; c: number; wait: number; flex: number; hold: number }[] = [];

  setWeapon(id: WeaponId | null) {
    this.weapon = id;
    if (id && !this.guns.has(id)) { const g = buildGun(id); if (this.human) g.rotation.z = GRIP_ROLL; this.guns.set(id, g); this.hand.add(g); }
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
    return out.copy(muzzleOf(this.weapon!)).applyMatrix4(g.matrixWorld);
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
  /** dir = direction of travel relative to the facing (rad, same sense as heading), when it can differ (aiming) */
  animate(dt: number, speed: number, airborne: boolean, vy = 0, land = 0, climb = -1, dir = 0) {
    if (this.human) return this.animateHuman(dt, speed, airborne, vy, land, climb, dir);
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
    const mounted = this.weapon && this.guns.get(this.weapon)?.getObjectByName('Heatwave_reload');
    if (mounted) mounted.visible = !this.offHand.visible;

    // fists: guard up, then each move eases from the guard to its wind-up, the strike and back
    const fw = this.weapon ? 0 : this.guard;
    if (fw > 0.01) {
      const apply = (P: BonePose, w: number) => { for (const k in P) { const v = P[k as unknown as Bone]!; lerpE(Number(k) as Bone, v[0], v[1], v[2], w); } };
      apply(MELEE_POSE.guard, fw);
      if (this.fight && this.fightP >= 0) {
        const M = MELEE_CONFIG.moves[this.fight], P = MELEE_POSE.moves[this.fight], p = this.fightP;
        const s = (a: number, b: number) => { const t = clamp((p - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
        const wind = p < M.a ? s(0, M.a) : 1 - s(M.a, M.b);
        const strike = p < M.a ? 0 : p < M.b ? s(M.a, M.b) : 1 - s(M.b + (1 - M.b) * 0.35, 1);
        apply(P.wind, wind);
        apply(P.strike, strike);
      }
    }

    // fists clench while fighting and the right hand round a gun's grip: over ~0.1 s the open
    // hand's fingers draw in towards the wrist, then the fist swells into its full shape
    const closed = [!this.weapon && this.guard > 0.25, !!this.weapon || this.guard > 0.25];
    this.fists.forEach((f, i) => {
      // at rest the fingers flex a little now and then; reloading, the free hand grips what it carries
      // and half-curls while working the gun
      f.wait -= dt;
      if (f.hold > 0) f.hold -= dt;
      else if (f.flex > 0) { f.flex = 0; f.wait = 1.5 + Math.random() * 5; }
      if (f.wait <= 0 && f.hold <= 0) { f.flex = 0.2 + Math.random() * 0.25; f.hold = 0.25 + Math.random() * 0.7; f.wait = 99; }
      let want = closed[i] ? 1 : f.flex;
      if (i === 0 && rp && rw > 0.3) want = rp.carry ? 1 : 0.3 + 0.15 * rp.lw;
      const rate = want > 0 && want < 1 ? 5 : 10;
      f.c += clamp(want - f.c, -dt * rate, dt * rate);
      const shut = f.c >= 0.5;
      f.open.visible = !shut; f.fist.visible = shut;
      f.open.scale.set(1, 1 - 0.55 * (f.c / 0.5), 1);
      const k = 0.8 + 0.2 * clamp((f.c - 0.5) / 0.5, 0, 1);
      f.fist.scale.set(1, k, 1);
    });

    // ease the joints towards the targets (aim follows tightly)
    const k = 1 - Math.exp(-dt * (airborne || climb >= 0 ? 18 : 14));
    for (let b = 0; b < BONE_COUNT; b++) {
      const r = this.bones[b].rotation, e = E[b];
      const kk = this.fight && fw > 0.01 ? Math.max(k, 1 - Math.exp(-dt * 45)) : (a > 0.05 || rw > 0.05) && (b === Bone.RUpper || b === Bone.RFore || b === Bone.LUpper || b === Bone.LFore) ? 1 : k;
      r.x += (e.x - r.x) * kk; r.y += (e.y - r.y) * kk; r.z += (e.z - r.z) * kk;
    }
    // pelvis height: stride bob and the landing dip
    const pel = this.bones[Bone.Pelvis];
    const bob = airborne ? 0 : (Math.abs(Math.sin(this.cycle)) - 0.6) * (0.035 * this.walkW + 0.05 * this.runW);
    pel.position.y = PIVOTS[Bone.Pelvis][1] + bob * (1 - 0.6 * this.crouch) - land * 0.16 - (airborne || climb >= 0 ? 0 : 0.31 * this.crouch);
  }
}
