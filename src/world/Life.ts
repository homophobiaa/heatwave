import * as THREE from 'three';
import { RNG } from '../utils/math';
import { RoadNetwork, SIDEWALK_Y, type SurfaceInfo } from './roads/RoadNetwork';
import { KINDS, type RoadEdge } from './roads/roadTypes';
import { shoreEast, terrainHeight, landSD } from './geo';
import { GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { COMBAT_CONFIG, MELEE_CONFIG, RAGDOLL } from '../config';
import { Crowd, Pose, packLook, randomLook, type CrowdLook } from '../characters/Crowd';
import { Part, bit } from '../characters/Body';
import { Human } from '../characters/Human';
import { Fall } from '../characters/Ragdoll';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { People } from '../characters/people';
import { PEOPLE_LOOKS, BEACH_PEOPLE } from '../characters/peopleLooks';

interface Ped {
  e: RoadEdge; s: number; off: number; dir: number; speed: number; phase: number;
  x: number; y: number; z: number; ang: number;
  flee: number; fvx: number; fvz: number;
  standing: boolean;
  /** knocked down: seconds left lying, fall progress 0..1, knocked position and slide velocity */
  down: number; fall: number; kx: number; kz: number; ky: number; kvx: number; kvz: number;
  /** running away from a threat */
  panic: number;
  /** walking back to the path after a dive: seconds left and where the dive ended */
  ret: number; rx: number; rz: number;
  /** sidestep: how far the player's body has pushed them off their path (eases back) */
  sx: number; sz: number;
  /** health against fists (restored on getting up) and seconds left stumbling from a punch */
  hp: number; hurt: number;
  /** men may fight back: seconds left fighting, punch progress (-1 none), pause before the next, landed yet */
  male: boolean; fight: number; atk: number; cd: number; atkHit: boolean;
  /** ragdoll fall: angular speed of the topple (rad/s) and how limp the limbs are (0..1) */
  tw: number; limp: number;
  /** seconds the walk back to the path takes (ret counts down from it) */
  retT: number;
  /** down as a skinned ragdoll: x, z are the pelvis rather than the feet */
  rag: boolean;
  /** their own walk (a clip name, Human.walkStyle), or null for the standard one */
  style: string | null;
  /** appearance, held pose, gait phase (rad) and smoothed gait speed (0 stand, 1 walk, 2 run) */
  look: CrowdLook; pose: Pose; anim: number; gait: number;
  /** which realistic person this is (index into People.kinds), -1 before they load */
  kind: number;
}

/** the player's car as pedestrians see it: pose, half extents, velocity */
export interface CarBox { x: number; y: number; z: number; h: number; hx: number; hz: number; vx: number; vz: number; speed: number }

/**
 * What a beach-goer is doing: sunbathing on a towel (on their back or front), sitting in a beach
 * chair, standing looking out to sea, or standing in a group, talking
 */
type BeachAct = 'back' | 'front' | 'sit' | 'sea' | 'stand';
interface BeachGoer {
  x: number; y: number; z: number; ang: number; lying: boolean; act: BeachAct;
  /** the clip they idle with, and where in it (lying bodies hold one moment) */
  idle: string; phase: number;
  look: CrowdLook; pose: Pose; kind: number;
  /** knocked down: seconds left before getting up (0 standing or never hit); `rag` while a ragdoll has the body */
  down: number; rag: boolean;
}
/** beach-goers get skinned bodies under keys from here up (walkers use their own index) */
const BEACH_KEY = 1 << 20;
/** beach chair seat height (m); the sitter's hips rest on it */
/** the camera closer than this (m) to a standing person's axis hides them, instead of showing their insides */
const CAM_HIDE_R = 0.42;
/** a walker and the on-foot player keep BUMP_R (m) apart; a sidestep eases back at BUMP_RETURN (1/s) */
const BUMP_R = 0.6, BUMP_RETURN = 1.2;
/**
 * walkers keep AVOID_R (m) from each other; someone within AVOID_AHEAD (m) in front and AVOID_LANE
 * (m) of their line makes them drift aside at up to AVOID_DRIFT (m/s). Neighbours come from a grid
 * of AVOID_CELL (m) cells rebuilt each frame from the walkers within AVOID_RANGE (m) of the player;
 * nobody is pushed more than AVOID_MAX (m) off their line.
 */
const AVOID_R = 0.55, AVOID_AHEAD = 2.6, AVOID_LANE = 0.62, AVOID_DRIFT = 0.5, AVOID_CELL = 2, AVOID_RANGE = 70, AVOID_MAX = 0.9;
const cellKey = (cx: number, cz: number) => (cx & 0xffff) | ((cz & 0xffff) << 16);
/** people glance at the player within GLANCE_DIST (m) and GLANCE_CONE (rad either side), turning the head up to GLANCE_TURN */
const GLANCE_DIST = 7, GLANCE_CONE = 1.9, GLANCE_TURN = 1.1;
/** the eyes follow the player further out than the head turns (m) */
const EYE_DIST = 12;
const SEAT = 0.42;
/** where a sitter's pelvis goes along the chair (chair-local z, forward +): just ahead of the backrest */
const SIT_HIP_Z = -0.1;

const TAU = Math.PI * 2;
/**
 * Walk styles (100STYLE takes): who walks how, by person, and the walking speeds (m/s) each style
 * keeps its feet planted at. Measured in the inspector (casual_m and dress_f, slide of the planted
 * foot): every style slid 0.25-0.8 m/s below these speeds and 0.01-0.02 m/s from them up to 1.3+
 */
const STYLE_SPEED: Record<string, [number, number]> = {
  Walk_Proud_Loop: [1.3, 1.45], Walk_Strut_Loop: [1.0, 1.2], Walk_Heavy_Loop: [0.92, 1.15], Walk_Pockets_Loop: [1.1, 1.3], Walk_Phone_Loop: [1.05, 1.25],
};
function pickStyle(kind: string, x: number): string | null {
  switch (kind) {
    case 'heavy_m': return 'Walk_Heavy_Loop';
    case 'business_m': return x < 0.7 ? 'Walk_Proud_Loop' : null;
    case 'business_f': case 'dress_f': case 'skirt_f': case 'beach_f': case 'swim_f': return x < 0.55 ? 'Walk_Strut_Loop' : null;
    case 'tee_m': case 'casual_m': case 'worker_m': case 'swimmer_m': return x < 0.4 ? 'Walk_Pockets_Loop' : x < 0.6 ? 'Walk_Proud_Loop' : null;
    case 'elder_m': case 'retiree_m': case 'granny_f': return x < 0.35 ? 'Walk_Heavy_Loop' : null;
    default: return null;
  }
}
/** a body whose person has this clip can fall as a ragdoll and get up from it */
const GETUP_CLIP = 'GetUp_Back';
/** gait phase speed for a ground speed: one stride cycle per ~1.3 m walking, longer strides running */
const strideRate = (v: number) => (TAU * v) / (1.3 + 0.25 * Math.max(0, v - 1.5));
const gaitOf = (v: number) => Math.min(1, v / 1.0) + Math.min(1, Math.max(0, (v - 2.2) / 2.5));

/** Pedestrians walking the sidewalks + people on the beach, and seagulls */
export class Life {
  group = new THREE.Group();
  private peds: Ped[] = [];
  private beach: BeachGoer[] = [];
  crowd!: Crowd;
  private birds!: THREE.InstancedMesh;
  private birdState: { cx: number; cz: number; r: number; h: number; sp: number; ph: number }[] = [];
  private rng = new RNG(808);

  constructor(private net: RoadNetwork) {}

  /** a fighting pedestrian's punch landed on the player: direction (unit) and shove (m/s) */
  onPlayerHit?: (dx: number, dz: number, force: number) => void;
  /** the player has a gun out: fighters back off and run */
  playerArmed = false;
  /** height of the player's head (m), for the townspeople's eyes */
  playerHead = 1.6;

  build(count = 950) {
    const r = this.rng;
    // sidewalk walkers on busy streets
    const busy = this.net.edges.filter((e) => !e.elevated && KINDS[e.kind].sidewalk >= 3.5 && (e.kind === 'oceandrive' || e.kind === 'avenue' || e.kind === 'boulevard' || e.kind === 'street'));
    const weights = busy.map((e) => e.length * (e.kind === 'oceandrive' ? 9 : e.pts[0].x > 300 ? 2.5 : 1));
    const total = weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < count; i++) {
      let pick = r.next() * total, e = busy[0];
      for (let k = 0; k < busy.length; k++) { pick -= weights[k]; if (pick <= 0) { e = busy[k]; break; } }
      const k = KINDS[e.kind];
      const side = r.pick([-1, 1]);
      const off = side * (e.halfW + 0.8 + r.next() * (k.sidewalk - 1.6));
      const standing = r.chance(0.14);
      const lk = randomLook(r);
      const pose = standing ? r.pick([Pose.None, Pose.PhoneCall, Pose.PhoneCall, Pose.HandsOnHips, Pose.ArmsCrossed, Pose.Texting]) : r.chance(0.1) ? Pose.Texting : Pose.None;
      if (pose === Pose.PhoneCall || pose === Pose.Texting) lk.mask |= bit(Part.Phone);
      this.peds.push({ e, s: r.range(0, e.length), off, dir: r.pick([-1, 1]), speed: r.range(1.05, 1.45), phase: r.range(0, 10), x: 0, y: 0, z: 0, ang: 0, flee: 0, fvx: 0, fvz: 0, standing, down: 0, fall: 0, kx: 0, kz: 0, ky: 0, kvx: 0, kvz: 0, panic: 0, ret: 0, rx: 0, rz: 0, sx: 0, sz: 0, hp: MELEE_CONFIG.pedHealth, hurt: 0, male: !lk.female, fight: 0, atk: -1, cd: 0, atkHit: false, retT: 0.8, rag: false, style: null, tw: 0, limp: 0, look: packLook(lk), pose, anim: r.range(0, TAU), gait: standing ? 0 : 1, kind: -1 });
    }
    // beach-goers: sunbathers on towels, people in beach chairs, people looking out to sea and
    // groups standing and talking (the sea is to the east: heading pi/2 faces it)
    const beach: { x: number; z: number; ang: number; act: BeachAct; idle: string }[] = [];
    const STAND_IDLES = ['Idle_Talking_Loop', 'Idle_Loop', 'Idle_FoldArms_Loop', 'Idle_Talking_Loop', 'Idle_No_Loop'];
    for (let i = 0; i < 380; i++) {
      const z = r.range(-1150, 1150);
      const x = shoreEast(z) - r.range(8, 120);
      if (landSD(x, z) < -0.5) continue;
      const roll = r.next();
      const act: BeachAct = roll < 0.3 ? 'back' : roll < 0.45 ? 'front' : roll < 0.6 ? 'sit' : roll < 0.72 ? 'sea' : 'stand';
      const sea = Math.PI / 2 + r.range(-0.5, 0.5);
      if (act === 'stand') {
        // two or three people facing in towards each other
        const n = r.chance(0.35) ? 3 : 2, rad = n === 2 ? 0.55 : 0.65, a0 = r.range(0, TAU);
        for (let k = 0; k < n; k++) {
          const a = a0 + (k * TAU) / n;
          beach.push({ x: x + Math.sin(a) * rad, z: z + Math.cos(a) * rad, ang: a + Math.PI + r.range(-0.25, 0.25), act, idle: STAND_IDLES[(i + k) % STAND_IDLES.length] });
        }
        continue;
      }
      beach.push({ x, z, ang: act === 'sea' || act === 'sit' ? sea : r.range(0, TAU), act, idle: act === 'sit' ? r.pick(['Sitting_Idle_Loop', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop']) : act === 'sea' ? r.pick(['Idle_Loop', 'Idle_FoldArms_Loop']) : 'Idle_Loop' });
    }
    for (const b of beach) {
      const y = Math.max(terrainHeight(b.x, b.z), -0.2);
      const lk = randomLook(r, true);
      const lying = b.act === 'back' || b.act === 'front';
      this.beach.push({ x: b.x, y: y + (lying ? 0.1 : 0), z: b.z, ang: b.ang, lying, act: b.act, idle: b.idle, phase: r.range(0, 3), look: packLook(lk), pose: lying ? Pose.Sunbathe : b.act === 'sit' ? Pose.None : r.pick([Pose.None, Pose.HandsOnHips, Pose.ArmsCrossed, Pose.None]), kind: -1, down: 0, rag: false });
    }
    this.crowd = new Crowd(this.peds.length + this.beach.length);
    this.group.add(this.crowd.group);
    this.buildTowels(this.beach);
    this.buildChairs(this.beach);
    this.buildBirds();
    return this;
  }

  private buildTowels(beach: BeachGoer[]) {
    const geo = new THREE.BoxGeometry(0.9, 0.02, 1.9);
    const list = beach.filter((b) => b.lying);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.95 }), list.length);
    const m = new THREE.Matrix4();
    list.forEach((b, i) => {
      // the towel lies under the body: the feet at its near end, the head at the far one
      const c = this.towelCentre(b);
      m.makeRotationY(b.ang).setPosition(c.x, Math.max(terrainHeight(c.x, c.z), -0.2) + 0.02, c.z);
      im.setMatrixAt(i, m);
      im.setColorAt(i, new THREE.Color(this.rng.pick([0xff5c8a, 0x2ec4b6, 0xffbe3d, 0x6a5cff, 0xffffff, 0xff7f50, 0x3a86ff])));
    });
    im.receiveShadow = true;
    this.group.add(im);
  }

  /** a sunbather's towel centre: their body lies from the feet (the goer's spot) back along -heading */
  private towelCentre(b: BeachGoer) { return { x: b.x - Math.sin(b.ang) * 0.82, z: b.z - Math.cos(b.ang) * 0.82 }; }

  /**
   * Low aluminium beach chairs with striped canvas for the sitters: a tubular frame (legs, arm
   * rails, back posts) and a slung seat and reclined back. Two instanced meshes, the canvas tinted
   * per chair.
   */
  private buildChairs(beach: BeachGoer[]) {
    const list = beach.filter((b) => b.act === 'sit');
    if (!list.length) return;
    const tube = (a: THREE.Vector3, b: THREE.Vector3, r = 0.013) => {
      const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 6, 1);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      return g;
    };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const W = 0.27, f = 0.24, bk = -0.24, top = 0.95;
    const parts: THREE.BufferGeometry[] = [];
    for (const sx of [-W, W]) {
      parts.push(tube(V(sx, 0, f + 0.05), V(sx, SEAT - 0.04, f)), tube(V(sx, 0, bk - 0.12), V(sx, SEAT - 0.06, bk)));
      parts.push(tube(V(sx, SEAT - 0.05, f), V(sx, SEAT - 0.07, bk)), tube(V(sx, SEAT - 0.07, bk), V(sx, top, bk - 0.22)));
      parts.push(tube(V(sx, SEAT + 0.18, f - 0.02), V(sx, SEAT + 0.2, bk - 0.05), 0.016)); // arm rail
      parts.push(tube(V(sx, SEAT - 0.04, f), V(sx, SEAT + 0.18, f - 0.02)));
    }
    parts.push(tube(V(-W, 0.03, f + 0.04), V(W, 0.03, f + 0.04)), tube(V(-W, 0.03, bk - 0.11), V(W, 0.03, bk - 0.11)), tube(V(-W, top, bk - 0.22), V(W, top, bk - 0.22)));
    const frame = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
    // slung canvas: a sagging seat and a reclined back, a little narrower than the frame
    const sling = (y0: number, z0: number, y1: number, z1: number, sag: number) => {
      const g = new THREE.PlaneGeometry(2 * W - 0.03, 1, 6, 6), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) / (2 * W), v = p.getY(i) + 0.5; // u -0.5..0.5 across, v 0..1 along
        const y = y0 + (y1 - y0) * v, z = z0 + (z1 - z0) * v, dip = sag * (1 - 4 * u * u) * Math.sin(Math.PI * v);
        p.setXYZ(i, p.getX(i), y - dip, z - dip * 0.3);
      }
      g.computeVertexNormals();
      return g;
    };
    const canvas = mergeGeometries([sling(SEAT - 0.06, f, SEAT - 0.07, bk, 0.04), sling(SEAT - 0.07, bk, top - 0.02, bk - 0.21, 0.03)].map((g) => g.toNonIndexed()))!;
    const fm = new THREE.InstancedMesh(frame, new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 0.7, roughness: 0.35 }), list.length);
    const cv = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    // white stripes across the canvas
    cv.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vStripe;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStripe = position.x;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vStripe;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.93, 0.88), step(0.5, fract(vStripe * 9.0)));');
    };
    const cm = new THREE.InstancedMesh(canvas, cv, list.length);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    list.forEach((b, i) => {
      m.makeRotationY(b.ang).setPosition(b.x, Math.max(terrainHeight(b.x, b.z), -0.2), b.z);
      fm.setMatrixAt(i, m); cm.setMatrixAt(i, m);
      cm.setColorAt(i, col.setHex(this.rng.pick([0x1f8fb3, 0xe8554e, 0xf2b134, 0x2f9e6e, 0x6a5cff, 0xff7aa2])));
    });
    for (const im of [fm, cm]) { im.castShadow = true; im.receiveShadow = true; this.group.add(im); }
  }

  private buildBirds() {
    const g = new THREE.BufferGeometry();
    // simple gull: two wings + body
    const v = [0, 0, 0.35, -1.0, 0.08, -0.05, 0, 0, -0.25, 0, 0, 0.35, 0, 0, -0.25, 1.0, 0.08, -0.05];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ color: 0xf4f1ea, side: THREE.DoubleSide, fog: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = GLOBAL_UNIFORMS.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.21;
          transformed.y += abs(position.x) * sin(uTime * 7.0 + ph) * 0.55;`);
    };
    const n = 60;
    this.birds = new THREE.InstancedMesh(g, mat, n);
    this.birds.frustumCulled = false;
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const flock = i % 5;
      const centres = [[780, -300], [780, 500], [150, -100], [-200, -1000], [850, 1050]];
      this.birdState.push({ cx: centres[flock][0] + r.range(-30, 30), cz: centres[flock][1] + r.range(-30, 30), r: r.range(25, 70), h: r.range(18, 40), sp: r.range(0.12, 0.25) * r.pick([-1, 1]), ph: r.range(0, 6.28) });
    }
    this.group.add(this.birds);
  }

  private surf: SurfaceInfo = { h: 0, type: 'road', edge: -1 };

  /** run along the sidewalk away from (x, z) */
  private fleeFrom(p: Ped, x: number, z: number) {
    const pt = this.net.pointAt(p.e, p.s);
    p.dir = (p.x - x) * pt.tx + (p.z - z) * pt.tz >= 0 ? 1 : -1;
  }

  /**
   * knock pedestrian i over, pushed along (dx, dz). A person with a skinned body falls as a ragdoll:
   * `rag` m/s given to it at height `at` (m above the feet; -1 the whole body) plus `up` m/s lift
   */
  knock(i: number, dx: number, dz: number, force: number, time = COMBAT_CONFIG.pedKnockdown, at = 1.3, up = 0, rag = force) {
    if (i >= BEACH_KEY) { this.knockBeach(i - BEACH_KEY, dx * rag, up, dz * rag, at, time); return; }
    const p = this.peds[i];
    this.shove(i, dx * rag, up, dz * rag, at, p.down <= 0 && p.fall <= 0);
    if (p.down <= 0 && p.fall <= 0) {
      p.kx = p.x; p.kz = p.z; p.ky = p.y;
      p.ang = Math.atan2(-dx, -dz); // face the hit, fall away from it
      // the topple starts with the blow's spin; the limbs start from wherever they were
      p.tw = RAGDOLL.spin0 + force * RAGDOLL.spinPerForce; p.limp = 0;
    } else if (p.fall > 0.9) p.tw = -Math.min(RAGDOLL.jolt, force * 0.22); // a body on the ground jolts
    p.flee = 0;
    p.down = Math.max(p.down, time);
    p.kvx += dx * force; p.kvz += dz * force;
  }

  /**
   * Knock beach-goer j over (or shove them while down): a skinned body falls as a ragdoll from
   * whatever it was doing (lying on the towel, in the chair, standing); the cheap far body just lies down
   */
  private knockBeach(j: number, vx: number, vy: number, vz: number, at: number, time: number) {
    const b = this.beach[j], key = BEACH_KEY + j;
    b.down = Math.max(b.down, time);
    let f = this.falls.get(key);
    if (!f) {
      const h = this.avatars.get(key);
      if (!h || !h.motion(GETUP_CLIP)) {
        if (!b.lying) { b.lying = true; b.act = 'back'; b.pose = Pose.Sunbathe; b.y = this.sandFn(b.x, b.z) + 0.1; }
        return;
      }
      f = new Fall(h, this.sandFn);
      this.falls.set(key, f);
    }
    f.knock(vx, vy, vz, at);
  }

  /** a beach-goer's ragdoll: their spot follows the body; standing where they got up afterwards */
  private updateBeachFall(j: number, b: BeachGoer, f: Fall, dt: number) {
    if (b.down > 0) b.down -= dt;
    const ph = f.update(dt, b.down <= 0);
    b.rag = true;
    if (f.rag && ph !== 'rising') { const a = f.rag.axis(); b.x = a.x; b.z = a.z; }
    if (ph === 'done') {
      this.falls.delete(BEACH_KEY + j);
      b.x = f.stand.x; b.z = f.stand.z; b.y = f.stand.y; b.ang = f.stand.yaw;
      b.lying = false; b.act = 'stand'; b.idle = 'Idle_Loop'; b.pose = Pose.None; b.rag = false; b.down = 0;
    }
  }

  /** the player's car hitting a beach-goer (cars can drive onto the sand) */
  private carBeach(j: number, c: CarBox) {
    const b = this.beach[j];
    if (c.speed < 4 || Math.abs(b.y - c.y) > 1.6) return;
    const sh = Math.sin(c.h), ch = Math.cos(c.h), dx = b.x - c.x, dz = b.z - c.z;
    const lx = dx * ch - dz * sh, lz = dx * sh + dz * ch;
    if (Math.abs(lx) > c.hx + 0.35 || Math.abs(lz) > c.hz + 0.35) return;
    if (b.down > 0 && this.falls.has(BEACH_KEY + j)) return; // already thrown: no push every frame
    const v = c.speed, side = lx >= 0 ? 1 : -1;
    const ux = c.vx / v + ch * side * 0.35, uz = c.vz / v - sh * side * 0.35, ul = Math.hypot(ux, uz) || 1;
    // someone lying on the ground goes under the car rather than being thrown up off it
    this.knockBeach(j, (ux / ul) * Math.min(14, v * 0.8), b.lying ? 0.5 : Math.min(3.5, v * 0.18), (uz / ul) * Math.min(14, v * 0.8), b.lying ? 0.2 : 0.55, 3.5);
  }

  /** push a skinned body's ragdoll (starting the fall if `start` and the person has a body near) */
  private shove(i: number, vx: number, vy: number, vz: number, at: number, start: boolean) {
    let f = this.falls.get(i);
    if (!f) {
      const h = this.avatars.get(i);
      if (!h || !start || !h.motion(GETUP_CLIP)) return;
      f = new Fall(h, this.groundFn);
      this.falls.set(i, f);
    }
    const p = this.peds[i];
    // walking people carry their own speed into the fall
    const v = p.down <= 0 && p.fall <= 0 && p.flee <= 0 && !p.standing ? p.speed : 0;
    f.knock(vx, vy, vz, at, Math.sin(p.ang) * v, Math.cos(p.ang) * v);
  }

  /**
   * Ray test against walking pedestrians (vertical cylinders; lying bodies as a low sphere).
   * Returns the nearest hit within tMax.
   */
  hitTest(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number) {
    let best = tMax, hit = -1;
    const a = dx * dx + dz * dz;
    for (let i = 0; i < this.peds.length; i++) {
      if (!this.on(i)) continue;
      const p = this.peds[i];
      const fx = ox - p.x, fz = oz - p.z;
      // quick reject: closest approach in plan view
      const tc = -(fx * dx + fz * dz) / (a || 1);
      if (tc < -1 || tc > best + 1) continue;
      if (p.fall > 0.5) {
        // lying: sphere around the torso, behind the feet
        const to = this.torso(p), cx = to.x, cz = to.z, cy = p.y + 0.2;
        const gx = ox - cx, gy = oy - cy, gz = oz - cz;
        const b = gx * dx + gy * dy + gz * dz, c = gx * gx + gy * gy + gz * gz - 0.36;
        const disc = b * b - c;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t > 0 && t < best) { best = t; hit = i; }
        continue;
      }
      const R = 0.3;
      const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - R * R;
      const disc = b * b - 4 * a * c;
      if (disc < 0 || a < 1e-8) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0 || t > best) continue;
      const y = oy + dy * t;
      if (y < p.y || y > p.y + 1.8) continue;
      best = t; hit = i;
    }
    // beach-goers: lying (on the towel or knocked down) as a low sphere at the torso, sitting and
    // standing as a cylinder
    for (let j = 0; j < this.beach.length; j++) {
      if (!this.on(j + 7919)) continue;
      const b = this.beach[j];
      const fx = ox - b.x, fz = oz - b.z;
      const tc = -(fx * dx + fz * dz) / (a || 1);
      if (tc < -1 || tc > best + 1) continue;
      if (b.lying || b.rag) {
        const cx = b.rag ? b.x : b.x - Math.sin(b.ang) * 0.8, cz = b.rag ? b.z : b.z - Math.cos(b.ang) * 0.8, cy = b.y + 0.15;
        const gx = ox - cx, gy = oy - cy, gz = oz - cz;
        const bb = gx * dx + gy * dy + gz * dz, c = gx * gx + gy * gy + gz * gz - 0.3;
        const disc = bb * bb - c;
        if (disc < 0) continue;
        const t = -bb - Math.sqrt(disc);
        if (t > 0 && t < best) { best = t; hit = BEACH_KEY + j; }
        continue;
      }
      const R = 0.3, top = b.act === 'sit' ? 1.25 : 1.8;
      const bb = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - R * R;
      const disc = bb * bb - 4 * a * c;
      if (disc < 0 || a < 1e-8) continue;
      const t = (-bb - Math.sqrt(disc)) / (2 * a);
      if (t < 0 || t > best) continue;
      const y = oy + dy * t;
      if (y < b.y || y > b.y + top) continue;
      best = t; hit = BEACH_KEY + j;
    }
    return hit >= 0 ? { i: hit, t: best } : null;
  }

  /**
   * Basic ragdoll: the body is a rod pivoting on its feet. Gravity speeds the topple up as it tips
   * (alpha = 3g/2L sin theta), it lands with a small bounce and settles; the limbs go limp meanwhile.
   */
  private topple(p: Ped, dt: number) {
    const H = Math.PI / 2, R = RAGDOLL;
    let th = p.fall * H;
    p.tw += R.gravity * Math.sin(th + 0.06) * dt;
    th += p.tw * dt;
    if (th >= H) { th = H; p.tw = Math.abs(p.tw) > R.restSpin ? -p.tw * R.bounce : 0; }
    if (th < 0) { th = 0; p.tw = Math.max(p.tw, 0.5); }
    p.fall = th / H;
    p.limp = Math.min(1, p.limp + dt * R.limpRate);
  }

  /** the knock-down time is up: health back; a fighter gets up angry half the time, others run */
  private afterDown(p: Ped, px: number, pz: number) {
    p.hp = MELEE_CONFIG.pedHealth;
    if (p.fight > 0 && !this.playerArmed && this.rng.next() < 0.5) { p.fight = MELEE_CONFIG.pedFight.time; p.atk = -1; p.cd = 0.6; p.kx = p.x; p.kz = p.z; }
    else { p.fight = 0; p.panic = COMBAT_CONFIG.panicTime; this.fleeFrom(p, px, pz); }
  }

  /** where a lying body's torso is (the feet stay at p.x, p.z) */
  private torso(p: Ped) { return p.rag ? { x: p.x, z: p.z } : { x: p.x - Math.sin(p.ang) * 0.8, z: p.z - Math.cos(p.ang) * 0.8 }; }

  /**
   * The person a fight move from (x, z) facing (dx, dz) would go for: nearest within range in the
   * cone; lying people only if low (a kick). Returns their position, or null.
   */
  meleeTarget(x: number, z: number, dx: number, dz: number, range: number, arc: number, low: boolean, ok?: (x: number, z: number) => boolean) {
    let best = range, at: { x: number; z: number } | null = null;
    for (let i = 0; i < this.peds.length; i++) {
      if (!this.on(i)) continue;
      const p = this.peds[i];
      if (Math.abs(p.x - x) > range + 1 || Math.abs(p.z - z) > range + 1) continue;
      const lying = p.fall > 0.5;
      if (lying && !low) continue;
      const c = lying ? this.torso(p) : p;
      const ox = c.x - x, oz = c.z - z, d = Math.hypot(ox, oz);
      if (d >= best || (d > 0.4 && (ox * dx + oz * dz) / d < arc)) continue;
      if (ok && !ok(c.x, c.z)) continue;
      best = d; at = { x: c.x, z: c.z };
    }
    return at;
  }

  /**
   * A punch or kick from (x, z) along (dx, dz): hits the nearest person in reach and cone. Standing
   * people stumble back and lose health, going down when it runs out or on a knockdown move;
   * lying people get shoved. Returns true on a hit.
   */
  melee(x: number, z: number, dx: number, dz: number, reach: number, arc: number, low: boolean, damage: number, force: number, knock: boolean) {
    let best = reach, hit = -1;
    for (let i = 0; i < this.peds.length; i++) {
      if (!this.on(i)) continue;
      const p = this.peds[i];
      if (Math.abs(p.x - x) > reach + 1 || Math.abs(p.z - z) > reach + 1) continue;
      const lying = p.fall > 0.5;
      if (lying && !low) continue;
      const c = lying ? this.torso(p) : p;
      const ox = c.x - x, oz = c.z - z, d = Math.hypot(ox, oz) - (lying ? 0.35 : 0.25);
      if (d >= best || (d > 0.3 && (ox * dx + oz * dz) / Math.hypot(ox, oz) < arc)) continue;
      best = d; hit = i;
    }
    if (hit < 0) return false;
    const p = this.peds[hit];
    if (p.fall > 0.5 || p.down > 0) {
      p.kvx += dx * force * 0.5; p.kvz += dz * force * 0.5;
      p.down = Math.max(p.down, 3);
      this.shove(hit, dx * force * 0.5, 0.6, dz * force * 0.5, 0.2, false);
    } else {
      p.hp -= damage;
      if (p.hp <= 0 || knock) this.knock(hit, dx, dz, force);
      else {
        // stumble back facing the attacker, then run away, or (some men) square up
        p.ang = Math.atan2(-dx, -dz);
        p.flee = p.hurt = MELEE_CONFIG.staggerTime;
        p.fvx = dx * force; p.fvz = dz * force;
        const F = MELEE_CONFIG.pedFight;
        if (p.male && (p.fight > 0 || this.rng.next() < F.chance)) {
          p.fight = F.time; p.panic = 0; p.atk = -1; p.cd = 0.3;
        } else {
          p.panic = COMBAT_CONFIG.panicTime;
          this.fleeFrom(p, x, z);
        }
      }
    }
    this.panic(x, z, 14);
    return true;
  }

  /** gunfire or an explosion nearby: people run away */
  panic(x: number, z: number, r: number) {
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (p.down > 0 || !this.on(i)) continue;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > r * r) continue;
      if (p.panic <= 0) this.fleeFrom(p, x, z);
      p.panic = COMBAT_CONFIG.panicTime;
    }
  }

  /** explosion: knock down everyone close, scare everyone around */
  blast(x: number, z: number, r: number) {
    this.peds.forEach((p, i) => {
      if (!this.on(i)) return;
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      const f = 9 * (1 - d / r) + 2;
      if (d < r) this.knock(i, dx / (d || 1), dz / (d || 1), f, undefined, -1, f * 0.6);
    });
    this.beach.forEach((b, j) => {
      if (!this.on(j + 7919)) return;
      const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz), f = 9 * (1 - d / r) + 2;
      if (d < r) this.knockBeach(j, (dx / (d || 1)) * f, f * 0.6, (dz / (d || 1)) * f, -1, COMBAT_CONFIG.pedKnockdown);
    });
    this.panic(x, z, r * 5);
  }

  /** share of people out and about (pedestrian density setting): the rest are skipped entirely */
  density = 1;
  /** a stable pseudo-random slice of the population, so the same people stay home as density drops */
  /** pedestrians and beach-goers beyond this are hidden (set from the quality preset) */
  farDist = 260;

  private on(i: number) { return this.density >= 1 || ((Math.imul(i + 1, 2654435761) >>> 0) / 4294967296) < this.density; }

  /** pedestrians simulated and drawn in full near the player this frame / all pedestrians */
  nearCount = 0;
  get total() { return this.peds.length; }

  /**
   * The player's car against pedestrian i: knocked down if the car's body (plus a margin) is on
   * them and it is moving; otherwise a dive sideways out of its path if it is coming at them.
   */
  private carCheck(i: number, c: CarBox) {
    const p = this.peds[i];
    if (c.speed < 2.5 || Math.abs(p.y - c.y) > 1.6) return;
    const dx = p.x - c.x, dz = p.z - c.z;
    const sh = Math.sin(c.h), ch = Math.cos(c.h);
    const lx = dx * ch - dz * sh, lz = dx * sh + dz * ch;
    // moving forwards or backwards: the end of the car that leads
    const dir = c.vx * sh + c.vz * ch >= 0 ? 1 : -1;
    const m = 0.35;
    if (Math.abs(lx) < c.hx + m && Math.abs(lz) < c.hz + m) {
      if (c.speed < 4) return;
      // thrown along the car's travel, and off to the side they were on
      const side = lx >= 0 ? 1 : -1, v = c.speed;
      const ux = c.vx / v + ch * side * 0.35, uz = c.vz / v - sh * side * 0.35, ul = Math.hypot(ux, uz) || 1;
      const f = Math.min(8, v * 0.45);
      // already down and sliding: the car shoves them along, it does not keep adding speed
      if (p.down > 0 && Math.hypot(p.kvx, p.kvz) > f * 0.7) return;
      if (p.down > 0) { p.kvx = 0; p.kvz = 0; }
      // the ragdoll takes the bumper's speed at the knees and a lift from the bonnet
      this.knock(i, ux / ul, uz / ul, f, 3.5, 0.55, Math.min(3.5, v * 0.18), Math.min(14, v * 0.8));
      return;
    }
    // in the path ahead (or behind when reversing) and close: dive out of the way
    // only the alert ones react, late (about half a second out), and not always fast enough
    const ahead = lz * dir - c.hz, alert = (p.phase * 7.31) % 1;
    if (alert > 0.45 && p.down <= 0 && p.fall <= 0 && p.flee <= 0 && ahead > 0 && ahead < c.speed * 0.5 && Math.abs(lx) < c.hx + 0.6) {
      const side = lx >= 0 ? 1 : -1, sp = 2.5 + 3.5 * alert;
      p.flee = 0.8; p.fvx = ch * side * sp; p.fvz = -sh * side * sp;
    }
  }

  /** the realistic people: who each walker is, their skinned bodies near the camera, pooled by person */
  private people: People | null = null;
  private avatars = new Map<number, Human>();
  /** skinned bodies falling, lying or getting up as ragdolls, by walker */
  private falls = new Map<number, Fall>();
  private pool = new Map<number, Human[]>();
  /** how far behind the feet a fallen body's pelvis lies, per person (the get-up starts there) */
  private lieShift = new Map<number, number>();
  /** the camera's view, to skip posing people nobody can see */
  frustum: THREE.Frustum | null = null;
  private ikSurf: SurfaceInfo = { h: 0, type: 'road', edge: -1 };
  private wantNear: { i: number; d2: number }[] = [];
  private wantBeach: { i: number; d2: number }[] = [];

  /**
   * Give every walker a realistic body (matched to their sex; beach people get swimwear) and turn
   * their cheap mid-distance look into that person's colours so the hand-over is seamless.
   */
  adoptPeople(people: People) {
    this.people = people;
    const r = new RNG(4242);
    const K = people.kinds;
    const female = K.map((k, i) => (k.female ? i : -1)).filter((i) => i >= 0), male = K.map((k, i) => (k.female ? -1 : i)).filter((i) => i >= 0);
    const beach = K.map((k, i) => (BEACH_PEOPLE.has(k.id) ? i : -1)).filter((i) => i >= 0);
    const lookOf = (k: number, extra = 0) => {
      const L = PEOPLE_LOOKS[K[k].id];
      return L ? packLook({ ...L, mask: L.mask | extra, height: K[k].height / 1.76 }) : null;
    };
    for (const p of this.peds) {
      let pool = p.male ? male : female;
      if (!pool.length) pool = male.length ? male : female;
      p.kind = pool[Math.floor(r.next() * pool.length)];
      const lk = lookOf(p.kind, p.pose === Pose.PhoneCall || p.pose === Pose.Texting ? bit(Part.Phone) : 0);
      if (lk) p.look = lk;
      // their own walk, at a speed its feet stay planted at
      const st = p.pose === Pose.PhoneCall ? 'Walk_Phone_Loop' : pickStyle(K[p.kind].id, r.next());
      if (st && !p.standing) { p.style = st; p.speed = r.range(STYLE_SPEED[st][0], STYLE_SPEED[st][1]); }
    }
    for (const b of this.beach) {
      if (!beach.length) break;
      b.kind = beach[Math.floor(r.next() * beach.length)];
      const lk = lookOf(b.kind);
      if (lk) b.look = lk;
    }
  }

  private avatar(i: number, kind: number) {
    let h = this.avatars.get(i);
    if (h) return h;
    h = this.pool.get(kind)?.pop() ?? new Human(this.people!, this.people!.kinds[kind]);
    this.avatars.set(i, h);
    this.group.add(h.root);
    return h;
  }
  private release(i: number) {
    const h = this.avatars.get(i)!;
    this.avatars.delete(i);
    // a ragdoll leaving the detail range: the cheap body takes over, lying where this one lay
    if (this.falls.delete(i) && i >= BEACH_KEY) {
      // a beach-goer: lies where the body lies
      const b = this.beach[i - BEACH_KEY];
      b.rag = false; b.lying = true; b.act = 'back'; b.pose = Pose.Sunbathe; b.y = this.sandFn(b.x, b.z) + 0.1; b.down = 0;
    } else if (i < BEACH_KEY && this.peds[i].rag) {
      const p = this.peds[i];
      p.rag = false;
      if (p.down <= 0) p.fall = 0;
      else { p.fall = 1; p.tw = 0; p.x = p.kx += Math.sin(p.ang) * 0.8; p.z = p.kz += Math.cos(p.ang) * 0.8; }
    }
    h.footLock = false; h.resetFeet();
    h.root.removeFromParent();
    const k = this.people!.kinds.indexOf(h.kind);
    if (!this.pool.has(k)) this.pool.set(k, []);
    this.pool.get(k)!.push(h);
  }

  /** pick who gets a skinned body this frame: the nearest walkers within the detail range */
  private chooseNear(px: number, pz: number) {
    const W = this.wantNear;
    W.length = 0;
    if (!this.people) return;
    const nd = this.crowd.nearDist, keep = nd * 1.15;
    for (let i = 0; i < this.peds.length; i++) {
      if (!this.on(i)) continue;
      const p = this.peds[i];
      const d2 = (p.x - px) ** 2 + (p.z - pz) ** 2;
      // a little hysteresis: someone who has a body keeps it until a bit further out
      if (d2 < nd * nd || (d2 < keep * keep && this.avatars.has(i))) W.push({ i, d2 });
    }
    W.sort((a, b) => a.d2 - b.d2);
    if (W.length > this.crowd.nearMax) W.length = this.crowd.nearMax;
    // beach-goers near the camera, from the same budget (they share it with walkers nearby)
    const B = this.wantBeach;
    B.length = 0;
    for (let i = 0; i < this.beach.length; i++) {
      const b = this.beach[i];
      if (b.kind < 0 || !this.on(i + 7919)) continue;
      const d2 = (b.x - px) ** 2 + (b.z - pz) ** 2;
      if (d2 < nd * nd || (d2 < keep * keep && this.avatars.has(BEACH_KEY + i))) B.push({ i, d2 });
    }
    B.sort((a, b) => a.d2 - b.d2);
    if (B.length > this.crowd.nearMax) B.length = this.crowd.nearMax;
    const want = new Set(W.map((w) => w.i));
    for (const b of B) want.add(BEACH_KEY + b.i);
    for (const i of [...this.avatars.keys()]) if (!want.has(i)) this.release(i);
    for (const w of W) this.avatar(w.i, this.peds[w.i].kind);
    for (const b of B) this.avatar(BEACH_KEY + b.i, this.beach[b.i].kind);
  }

  private static IDLES: Partial<Record<Pose, string>> = { [Pose.PhoneCall]: 'Idle_TalkingPhone_Loop', [Pose.Texting]: 'Idle_TalkingPhone_Loop', [Pose.ArmsCrossed]: 'Idle_FoldArms_Loop', [Pose.HandsOnHips]: 'Idle_Talking_Loop' };

  /** pose a walker's skinned body from their state (the same state the crowd shader animates) */
  private drive(i: number, h: Human, p: Ped, dt: number, v: number, d2: number, t: number) {
    if (this.falls.has(i)) {
      // the ragdoll poses the body (stepped with the walker's logic)
      const vis = !this.frustum || this.frustum.intersectsSphere(this.sph.set(this.tmpV.set(p.x, p.y + 0.5, p.z), 2.6));
      h.root.visible = vis;
      h.inst.mesh.visible = !this.camInside(p.x, p.y, p.z, true);
      h.mood.fear = 1; h.mood.anger = 0; h.gaze = null;
      return;
    }
    const down = p.down > 0 || p.fall > 0.02;
    // the face: scared when down or running, angry when fighting, startled when just hit
    h.mood.fear = down || p.flee > 0 || p.panic > 0 ? 1 : 0;
    h.mood.anger = p.fight > 0 ? 1 : 0;
    h.mood.surprise = p.hurt > 0 ? 1 : 0;
    this.eyesOn(h, p.x, p.y, p.z, !down);
    let x = p.x, z = p.z;
    if (down) {
      if (p.down > 0) {
        // knocked over: the fall plays with the topple, then the body lies where it landed
        h.play('Death01', { rate: 0, fade: 0.1 });
        h.scrub(0.25 + 0.55 * p.fall + (p.fall >= 0.999 ? 0.2 : 0));
      } else {
        // getting up from where the pelvis lies
        if (!this.lieShift.has(p.kind)) this.lieShift.set(p.kind, this.measureLie(h));
        h.play('LayToIdle', { rate: 0, fade: 0.15 });
        h.scrub(1 - p.fall);
        const sh = this.lieShift.get(p.kind)! * p.fall;
        x -= Math.sin(p.ang) * sh; z -= Math.cos(p.ang) * sh;
      }
    } else if (p.flee > 0 && p.hurt > 0) {
      h.play('Hit_Knockback', { rate: 0, fade: 0.08 });
      h.scrub(1 - p.hurt / MELEE_CONFIG.staggerTime);
    } else if (p.flee > 0) {
      // diving out of the way: a roll in the direction of the dive
      const m = h.motion('Roll');
      if (h.playing !== 'Roll') h.play('Roll', { rate: m ? m.duration / 0.9 : 1, fade: 0.08, restart: true });
    } else {
      h.setLoco(0.3);
      h.walkStyle = p.style;
      h.speed = v;
      h.idle = (p.standing && Life.IDLES[p.pose]) || 'Idle_Loop';
      if (p.fight > 0) {
        h.overlay('Punch_Enter', 10, 1, 'upper');
        if (p.atk >= 0) { const m = h.motion(i & 1 ? 'Punch_Cross' : 'Punch_Jab'); if (m) h.overlay(m.name, p.atk * m.duration, 1, 'upper'); }
      }
    }
    h.lookYaw = this.glance(x, z, p.ang, !down && p.fight <= 0 && p.flee <= 0, p.standing && !down && p.fight <= 0 ? Math.sin(t * 0.25 + p.phase) * 0.45 : 0);
    h.root.position.set(x, p.y, z);
    h.root.rotation.set(0, p.ang, 0);
    // pose only people in view (padded: a body just off screen still casts its shadow in)
    const vis = !this.frustum || this.frustum.intersectsSphere(this.sph.set(this.tmpV.set(x, p.y + 0.9, z), 2.2));
    h.root.visible = vis;
    if (!vis) return;
    h.inst.mesh.visible = !this.camInside(x, p.y, z, down);
    h.ground = d2 < 14 * 14 && !down ? this.groundFn : null;
    // planted feet only show up close; further out skip the foot pass (it costs a skeleton update)
    h.footLock = d2 < 18 * 18 && !down;
    if (!h.footLock) h.resetFeet();
    h.update(dt);
  }
  /** per person: hip height in the sitting clip (m above the feet), to set them on a chair seat */
  private sitHip = new Map<number, { y: number; z: number }>();

  /**
   * Where a person's head turns: their own looking about (`idle`), blended towards the player when
   * the player is close and in front of them (fading in with distance and out towards the side,
   * so the head never snaps).
   */
  private eyesOn(h: Human, x: number, y: number, z: number, can: boolean) {
    const d = Math.hypot(this.px - x, this.pz - z);
    if (!can || d > EYE_DIST || d < 0.3 || Math.abs(this.playerHead - y) > 6) h.gaze = null;
    else h.lookAt(this.px, this.playerHead, this.pz);
  }

  private glance(x: number, z: number, ang: number, can: boolean, idle: number) {
    if (!can) return idle;
    const dx = this.px - x, dz = this.pz - z, d = Math.hypot(dx, dz);
    if (d > GLANCE_DIST || d < 0.3) return idle;
    const rel = Math.atan2(Math.sin(Math.atan2(dx, dz) - ang), Math.cos(Math.atan2(dx, dz) - ang));
    const near = 1 - THREE.MathUtils.smoothstep(d, GLANCE_DIST * 0.5, GLANCE_DIST);
    const front = 1 - THREE.MathUtils.smoothstep(Math.abs(rel), GLANCE_CONE * 0.7, GLANCE_CONE);
    const w = near * front;
    return idle + (THREE.MathUtils.clamp(rel, -GLANCE_TURN, GLANCE_TURN) - idle) * w;
  }
  private px = 0;
  private pz = 0;
  /** the camera's position (set by the game each frame): a body it is inside is not drawn */
  cam: THREE.Vector3 | null = null;
  private camInside(x: number, y: number, z: number, lying: boolean) {
    const c = this.cam;
    if (!c) return false;
    // standing: a body-sized cylinder; lying: a low box round where the torso is
    return lying ? Math.hypot(c.x - x, c.z - z) < 1.9 && c.y - y < 0.5 : Math.hypot(c.x - x, c.z - z) < CAM_HIDE_R && c.y > y - 0.1 && c.y < y + 1.95;
  }

  /**
   * Keep a walker out of the on-foot player's body: the overlap goes into a sideways step that
   * eases back to the path once they are past. Returns the speed the legs should step at while being pushed.
   */
  /** walkers keep out of each other's way (off only to measure the difference) */
  avoidWalkers = true;
  /** walkers near the player by grid cell (indices into peds), rebuilt each frame */
  private grid = new Map<number, number[]>();
  private gridUsed: number[][] = [];
  private gridFree: number[][] = [];

  private buildGrid(px: number, pz: number) {
    for (const a of this.gridUsed) { a.length = 0; this.gridFree.push(a); }
    this.gridUsed.length = 0;
    this.grid.clear();
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (p.down > 0 || p.fall > 0 || !this.on(i)) continue;
      if (Math.abs(p.x - px) > AVOID_RANGE || Math.abs(p.z - pz) > AVOID_RANGE) continue;
      const k = cellKey(Math.floor(p.x / AVOID_CELL), Math.floor(p.z / AVOID_CELL));
      let a = this.grid.get(k);
      if (!a) { a = this.gridFree.pop() ?? []; this.grid.set(k, a); this.gridUsed.push(a); }
      a.push(i);
    }
  }

  /**
   * Keep out of other walkers' way: drift aside from anyone close ahead on the same line (passing on
   * the side already favoured, or each to their own right when dead on), and push apart when
   * touching. Only the 3x3 grid cells around the walker are searched. Returns how fast they step aside.
   */
  private avoid(i: number, p: Ped, dt: number) {
    const fx = Math.sin(p.ang), fz = Math.cos(p.ang), nx = fz, nz = -fx; // forward and left
    const cx = Math.floor(p.x / AVOID_CELL), cz = Math.floor(p.z / AVOID_CELL);
    let drift = 0, push = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = this.grid.get(cellKey(cx + a, cz + b));
      if (!list) continue;
      for (const j of list) {
        if (j === i) continue;
        const o = this.peds[j];
        const dx = o.x - p.x, dz = o.z - p.z;
        const ahead = dx * fx + dz * fz, lat = dx * nx + dz * nz, d = Math.hypot(dx, dz);
        if (d < AVOID_R) {
          // touching: each takes half of the overlap, sideways
          const side = lat >= 0 ? -1 : 1, k = (AVOID_R - d) * 0.5;
          p.sx += nx * side * k; p.sz += nz * side * k;
          push = Math.max(push, k / Math.max(dt, 1e-3));
        } else if (ahead > 0 && ahead < AVOID_AHEAD && Math.abs(lat) < AVOID_LANE) {
          // someone in the way: closer and more central means a firmer drift; dead on, keep right
          const side = Math.abs(lat) < 0.05 ? -1 : lat > 0 ? -1 : 1;
          const w = (1 - ahead / AVOID_AHEAD) * (1 - Math.abs(lat) / AVOID_LANE);
          drift += side * w;
        }
      }
    }
    if (drift) {
      const step = Math.max(-1, Math.min(1, drift)) * AVOID_DRIFT * dt;
      p.sx += nx * step; p.sz += nz * step;
    }
    // never shouldered further than AVOID_MAX off their line (off the kerb into the road)
    const off = Math.hypot(p.sx, p.sz);
    if (off > AVOID_MAX) { p.sx *= AVOID_MAX / off; p.sz *= AVOID_MAX / off; }
    return push;
  }

  private sidestep(p: Ped, px: number, pz: number, dt: number, player: boolean) {
    let push = 0;
    const dx = p.x + p.sx - px, dz = p.z + p.sz - pz, d = Math.hypot(dx, dz);
    if (player && d < BUMP_R) {
      // sideways to their walk (pushing them back would only hold them up): round the side they
      // are already on
      const nx = Math.cos(p.ang), nz = -Math.sin(p.ang);
      const side = dx * nx + dz * nz >= 0 ? 1 : -1, k = BUMP_R - d;
      p.sx += nx * side * k; p.sz += nz * side * k;
      push = k / Math.max(dt, 1e-3);
    }
    if (p.sx || p.sz) {
      p.x += p.sx; p.z += p.sz;
      const f = Math.exp(-dt * BUMP_RETURN);
      p.sx *= f; p.sz *= f;
      if (Math.abs(p.sx) + Math.abs(p.sz) < 1e-3) p.sx = p.sz = 0;
    }
    return Math.min(1.6, push);
  }

  /** pose a beach-goer's skinned body: lying on a towel, sitting in a chair, or standing */
  private driveBeach(h: Human, b: BeachGoer, dt: number, d2: number, t: number) {
    let y = b.y;
    // face-down bodies are turned round so they too reach back from the feet onto the towel
    h.root.rotation.set(0, b.act === 'front' ? b.ang + Math.PI : b.ang, 0, 'YXZ');
    h.lookYaw = 0;
    h.mood.fear = b.down > 0 ? 1 : 0;
    this.eyesOn(h, b.x, b.y, b.z, !b.lying && b.down <= 0);
    let fwd = 0;
    if (b.lying) {
      // a held moment of the standing idle, laid down: the arms rest along the body. The body
      // reaches back from the feet (root) along -heading; it is raised by half its depth
      h.play('Idle_Loop', { rate: 0, fade: 0 });
      h.scrub(b.phase / 3);
      h.root.rotation.x = b.act === 'back' ? -Math.PI / 2 : Math.PI / 2;
      const s = h.kind.height / 1.75;
      y = b.y - 0.1 + 0.02 + (b.act === 'back' ? 0.105 : h.kind.female ? 0.15 : 0.125) * s;
    } else if (b.act === 'sit') {
      if (!this.sitHip.has(b.kind)) this.sitHip.set(b.kind, this.measureSit(h, b.idle));
      h.play(b.idle, { loop: true, fade: 0, time: b.phase });
      // hips (about 0.1 m above where the buttocks touch) on the seat, set back towards the backrest
      const hip = this.sitHip.get(b.kind)!;
      y = b.y + SEAT + 0.09 - hip.y;
      fwd = SIT_HIP_Z - hip.z;
    } else {
      h.setLoco(0);
      h.speed = 0;
      h.idle = b.idle;
      // looking around: out to sea slowly, in a group at the others in turn
      h.lookYaw = this.glance(b.x, b.z, b.ang, true, Math.sin(t * (b.act === 'sea' ? 0.12 : 0.3) + b.phase * 2) * (b.act === 'sea' ? 0.5 : 0.35));
    }
    h.root.position.set(b.x + Math.sin(b.ang) * fwd, y, b.z + Math.cos(b.ang) * fwd);
    const vis = !this.frustum || this.frustum.intersectsSphere(this.sph.set(this.tmpV.set(b.x, y + 0.5, b.z), 2.2));
    h.root.visible = vis;
    if (!vis) return;
    h.inst.mesh.visible = !this.camInside(b.x, b.y, b.z, b.lying);
    h.footLock = false;
    h.resetFeet();
    h.ground = !b.lying && b.act !== 'sit' && d2 < 14 * 14 ? this.sandFn : null;
    h.update(dt);
  }
  private sandFn = (x: number, z: number) => Math.max(terrainHeight(x, z), -0.2);

  /** where the hips are, above and ahead of the root, in a sitting clip */
  private measureSit(h: Human, clip: string) {
    const ry = h.root.rotation.y, rx = h.root.rotation.x;
    h.root.rotation.set(0, 0, 0);
    h.play(clip, { rate: 0, fade: 0, restart: true }); h.update(0);
    h.root.updateMatrixWorld(true);
    const p = h.bone('pelvis').getWorldPosition(this.tmpV);
    const out = { y: p.y - h.root.position.y, z: p.z - h.root.position.z };
    h.root.rotation.set(rx, ry, 0, 'YXZ');
    return out;
  }

  private sph = new THREE.Sphere();
  private tmpV = new THREE.Vector3();
  private groundFn = (x: number, z: number) => this.net.surfaceAt(x, z, 1e9, this.ikSurf).h;

  /** how far behind the feet a fallen body's pelvis is, compared with where the get-up starts */
  private measureLie(h: Human) {
    const pel = h.bone('pelvis');
    const sx = h.root.position.x, sy = h.root.position.y, sz = h.root.position.z, sa = h.root.rotation.y;
    h.root.position.set(0, 0, 0); h.root.rotation.set(0, 0, 0);
    const at = (clip: string, p: number) => { h.play(clip, { rate: 0, fade: 0, restart: true }); h.scrub(p); h.update(0); return pel.getWorldPosition(this.tmpV).z; };
    const d = at('LayToIdle', 0) - at('Death01', 1);
    h.root.position.set(sx, sy, sz); h.root.rotation.y = sa;
    return Math.max(0, Math.min(1.5, d));
  }

  update(dt: number, px: number, pz: number, car: CarBox | null, t: number) {
    this.px = px; this.pz = pz;
    this.nearCount = 0;
    this.chooseNear(px, pz);
    this.buildGrid(px, pz);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    const crowd = this.crowd;
    crowd.begin();
    for (let i = 0; i < this.peds.length; i++) {
      if (!this.on(i)) continue;
      const p = this.peds[i];
      const dxp = p.x - px, dzp = p.z - pz;
      const d2 = dxp * dxp + dzp * dzp;
      if (d2 > this.farDist * this.farDist && p.flee <= 0) {
        // far away: cheap update, hide, forget any knock-down
        p.down = 0; p.fall = 0; p.panic = 0; p.fight = 0; p.sx = p.sz = 0; p.rag = false;
        p.s += p.dir * p.speed * dt;
        if (p.s < 0 || p.s > p.e.length) { p.dir *= -1; p.s = Math.max(0, Math.min(p.e.length, p.s)); }
        const pt = this.net.pointAt(p.e, p.s);
        p.x = pt.x - pt.tz * p.off; p.z = pt.z + pt.tx * p.off;
        continue;
      }
      this.nearCount++;
      let tilt = 0, v = 0;
      const ox = p.x, oz = p.z;
      const fl = this.falls.get(i);
      if (fl) {
        // a skinned body down as a ragdoll: lies until the knock-down time is up, then gets up from
        // where and how it lies; the walker's spot follows the body (torso() lands on the pelvis)
        if (car && fl.phase !== 'rising' && d2 < 196) this.carCheck(i, car);
        const wasDown = p.down > 0;
        if (p.down > 0) p.down -= dt;
        const ph = fl.update(dt, p.down <= 0);
        if (wasDown && p.down <= 0) this.afterDown(p, px, pz);
        p.rag = true;
        if (fl.rag && ph !== 'rising') {
          const ax = fl.rag.axis();
          p.ang = Math.atan2(-ax.hx, -ax.hz);
          p.kx = p.x = ax.x; p.kz = p.z = ax.z;
          p.ky = p.y = this.groundFn(ax.x, ax.z);
          p.fall = 1;
        } else if (ph === 'rising') {
          // the spot follows the pelvis up
          const h = this.avatars.get(i);
          if (h) { h.bone('pelvis').getWorldPosition(this.tmpV); p.kx = p.x = this.tmpV.x; p.kz = p.z = this.tmpV.z; }
          p.fall = 0.4;
        }
        if (ph === 'done') {
          this.falls.delete(i);
          p.x = p.kx = fl.stand.x; p.z = p.kz = fl.stand.z; p.y = p.ky = fl.stand.y; p.ang = fl.stand.yaw;
          p.fall = 0; p.down = 0; p.kvx = p.kvz = 0; p.rag = false;
          if (p.fight <= 0) {
            // back to the path at a walk (or a run if panicking), from where they stood up
            const pt = this.net.pointAt(p.e, p.s);
            p.rx = p.x; p.rz = p.z;
            p.retT = p.ret = Math.max(0.8, Math.hypot(pt.x - pt.tz * p.off - p.x, pt.z + pt.tx * p.off - p.z) / 1.6);
          }
        }
      } else if (p.down > 0 || p.fall > 0) {
        // knocked down: topple backwards, slide, lie still, then get up and run
        if (car && p.down > 0 && d2 < 196) this.carCheck(i, car);
        if (p.down > 0) {
          p.down -= dt;
          this.topple(p, dt);
          const sp = Math.hypot(p.kvx, p.kvz);
          if (sp > 0.05) {
            p.kx += p.kvx * dt; p.kz += p.kvz * dt;
            const f = Math.max(0, 1 - dt * 5);
            p.kvx *= f; p.kvz *= f;
            p.ky = this.net.surfaceAt(p.kx, p.kz, p.ky + 0.4, this.surf).h;
          }
          if (p.down <= 0) this.afterDown(p, px, pz);
        } else { p.fall = Math.max(0, p.fall - dt * 1.8); p.limp = p.fall; p.tw = 0; }
        // ease the fall (fast start, settle) and blend back to the path while getting up
        // falling: the simulated angle; getting up: eased
        const f = p.fall, e = p.down > 0 ? f : 1 - (1 - f) * (1 - f);
        tilt = e * Math.PI / 2;
        const pt = this.net.pointAt(p.e, p.s);
        const pathX = pt.x - pt.tz * p.off, pathZ = pt.z + pt.tx * p.off, pathY = pt.h + SIDEWALK_Y;
        const w = p.down > 0 ? 1 : f;
        p.x = pathX + (p.kx - pathX) * w; p.z = pathZ + (p.kz - pathZ) * w; p.y = pathY + (p.ky - pathY) * w;
        if (p.down <= 0 && p.fall <= 0) p.flee = 0;
        // a fighter getting up stays where they fell instead of blending back to the path
        if (p.fight > 0 && p.down <= 0) { p.x = p.kx; p.z = p.kz; p.y = p.ky; }
      } else if (p.flee > 0) {
        // diving out of the way
        p.flee -= dt;
        p.x += p.fvx * dt; p.z += p.fvz * dt;
        if (p.hurt > 0) {
          // stumbling back from a punch: leaning away, feet shuffling
          p.hurt -= dt;
          p.fvx *= 1 - dt * 6; p.fvz *= 1 - dt * 6;
          tilt = 0.32 * Math.sin(Math.PI * Math.max(0, p.hurt) / MELEE_CONFIG.staggerTime);
          v = 1.2;
        } else {
          p.fvx *= 1 - dt * 2; p.fvz *= 1 - dt * 2;
          p.ang = Math.atan2(p.fvx, p.fvz);
          v = Math.max(4.5, Math.hypot(p.fvx, p.fvz));
        }
        if (p.flee <= 0 && p.fight <= 0) { p.ret = p.retT = 0.8; p.rx = p.x; p.rz = p.z; } // walk back to the path
        if (car) this.carCheck(i, car);
      } else if (p.fight > 0) {
        // squaring up to the player: close in, throw punches, give up when out-gunned or left behind
        const F = MELEE_CONFIG.pedFight;
        const dx = px - p.x, dz = pz - p.z, d = Math.hypot(dx, dz) || 1;
        p.fight -= dt;
        if (car || this.playerArmed || d > F.giveUp) {
          p.fight = 0;
          if (this.playerArmed) { p.panic = COMBAT_CONFIG.panicTime; this.fleeFrom(p, px, pz); }
        }
        p.ang = Math.atan2(dx, dz);
        if (p.atk >= 0) {
          p.atk += dt / F.attack;
          if (!p.atkHit && p.atk >= 0.5) { p.atkHit = true; if (d < F.reach + 0.25) this.onPlayerHit?.(dx / d, dz / d, F.force); }
          if (p.atk >= 1) { p.atk = -1; p.cd = F.cooldown * (0.6 + 0.8 * this.rng.next()); }
        } else {
          p.cd -= dt;
          const gap = d - 0.95;
          if (gap > 0.05) {
            const sp = Math.min(d > 5 ? F.run : F.approach, gap / dt);
            p.x += (dx / d) * sp * dt; p.z += (dz / d) * sp * dt;
            v = sp;
          } else if (p.cd <= 0) { p.atk = 0; p.atkHit = false; }
        }
        p.y = this.net.surfaceAt(p.x, p.z, p.y + 0.4, this.surf).h;
        if (p.fight <= 0) {
          // walk back to the path at a walking pace
          const pt = this.net.pointAt(p.e, p.s);
          p.rx = p.x; p.rz = p.z; p.atk = -1;
          p.retT = p.ret = Math.max(0.8, Math.hypot(pt.x - pt.tz * p.off - p.x, pt.z + pt.tx * p.off - p.z) / 1.6);
        }
      } else {
        const running = p.panic > 0;
        if (running) p.panic -= dt;
        if (!p.standing || running) {
          p.s += p.dir * (running ? 5.2 : p.speed) * dt;
          if (p.s < 0 || p.s > p.e.length) { p.dir *= -1; p.s = Math.max(0, Math.min(p.e.length, p.s)); }
        }
        const pt = this.net.pointAt(p.e, p.s);
        p.x = pt.x - pt.tz * p.off; p.z = pt.z + pt.tx * p.off;
        p.y = pt.h + SIDEWALK_Y;
        p.ang = Math.atan2(pt.tx * p.dir, pt.tz * p.dir) + (p.standing && !running ? 1.2 : 0);
        v = running ? 5.2 : p.standing ? 0 : p.speed;
        if (p.ret > 0) {
          // after a dive: ease back onto the path instead of snapping to it
          const w = p.ret / p.retT, e = w * w * (3 - 2 * w);
          const bx = p.rx - p.x, bz = p.rz - p.z;
          p.x += bx * e; p.z += bz * e;
          if (Math.hypot(bx, bz) > 0.05) { p.ang = Math.atan2(-bx, -bz); v = Math.max(v, 2.2); }
          p.ret -= dt;
        }
        // bumped by the player on foot: step aside, then drift back to the path
        // other walkers, then the player on foot: step aside, then drift back to the path
        const nudge = this.avoidWalkers && (!p.standing || p.panic > 0) ? this.avoid(i, p, dt) : 0;
        v = Math.max(v, Math.min(1.2, nudge), this.sidestep(p, px, pz, dt, !car));
        // react to the player car
        if (car && d2 < 196) this.carCheck(i, car);
        // the legs step at the speed actually covered: drifting aside (avoidance, a sidestep) and
        // easing back add to the walk along the path (capped: an edge turn-round is not a sprint)
        if (dt > 0) v = Math.max(v, Math.min(v + 0.8, Math.hypot(p.x - ox, p.z - oz) / dt));
      }
      // gait: phase advances with the distance covered; speed eases between stand, walk and run
      p.anim = (p.anim + strideRate(v) * dt) % (TAU * 64);
      p.gait += (gaitOf(v) - p.gait) * Math.min(1, dt * 6);
      const down = p.down > 0 || p.fall > 0.02;
      const pose = down ? Pose.Limp : p.fight > 0 && p.flee <= 0 ? Pose.Fight + 0.9 * Math.max(0, p.atk) : p.panic > 0 || p.flee > 0 ? Pose.None : p.pose;
      const lookYaw = p.standing && !down ? Math.sin(t * 0.25 + p.phase) * 0.45 : 0;
      const av = this.avatars.get(i);
      if (av) { this.drive(i, av, p, dt, v, d2, t); continue; }
      // lying or falling: the phase carries how limp the body is and the look the topple speed (flailing)
      crowd.add(p.look, Math.sqrt(d2), p.x, p.y + (tilt ? 0.11 * Math.sin(tilt) : 0), p.z, p.ang, tilt, down ? p.limp : p.anim, down ? 0 : p.gait, pose, down ? Math.max(-1, Math.min(1, p.tw / 6)) : lookYaw);
    }
    for (let i = 0; i < this.beach.length; i++) {
      if (!this.on(i + 7919)) continue;
      const b = this.beach[i];
      const d2 = (b.x - px) ** 2 + (b.z - pz) ** 2;
      if (d2 > this.farDist * this.farDist) continue;
      if (car && d2 < 196) this.carBeach(i, car);
      const fl = this.falls.get(BEACH_KEY + i);
      if (fl) {
        this.updateBeachFall(i, b, fl, dt);
        const h = this.avatars.get(BEACH_KEY + i);
        if (h) { h.root.visible = true; h.inst.mesh.visible = !this.camInside(b.x, b.y, b.z, true); }
        continue;
      }
      const av = this.avatars.get(BEACH_KEY + i);
      if (av) { this.driveBeach(av, b, dt, d2, t); continue; }
      // the cheap crowd body (it lies back from the feet too, so along the towel; sitters stand)
      crowd.add(b.look, Math.sqrt(d2), b.x, b.y, b.z, b.ang, b.lying ? Math.PI / 2 : 0, 0, 0, b.pose, 0);
    }
    crowd.end();
    // birds
    this.birdState.forEach((b, i) => {
      const a = t * b.sp + b.ph;
      const x = b.cx + Math.cos(a) * b.r, z = b.cz + Math.sin(a) * b.r;
      const y = b.h + Math.sin(t * 0.7 + b.ph) * 3;
      const heading = Math.atan2(-Math.sin(a) * Math.sign(b.sp), Math.cos(a) * Math.sign(b.sp));
      q.setFromAxisAngle(up, heading);
      m.compose(pos.set(x, y, z), q, one);
      this.birds.setMatrixAt(i, m);
    });
    this.birds.instanceMatrix.needsUpdate = true;
  }
}
