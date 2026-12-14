import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import type { WeaponId } from '../config';
import { bakedGun, bakedMag, bakedMuzzle } from './weaponLibrary';

/**
 * Procedural guns built in hand space: grip at the origin, barrel along +Z, up = +Y.
 * Each has a muzzle offset so flashes and tracers start at the barrel tip.
 */
const BLACK = 0x17181b, STEEL = 0x3a3d42, DARK = 0x0d0d0f, WOOD = 0x6b3d1f, CHROME = 0x9aa0a8;

const ALL = [1, 1, 1, 1, 1, 1];
function bx(b: GeoBuilder, x: number, y: number, z: number, w: number, h: number, d: number) { b.box(x, y, z, w, h, d, 0, ALL); }
function barrel(b: GeoBuilder, x: number, y: number, z0: number, len: number, r: number, seg = 10) {
  b.geometry(new THREE.CylinderGeometry(r, r, len, seg, 1, false), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z0 + len / 2));
}
function tilted(b: GeoBuilder, x: number, y: number, z: number, w: number, h: number, d: number, tilt: number) {
  b.geometry(new THREE.BoxGeometry(w, h, d), new THREE.Matrix4().makeRotationX(tilt).setPosition(x, y, z));
}

function pistol(b: GeoBuilder) {
  b.setColor(STEEL);
  bx(b, 0, 0.075, 0.07, 0.032, 0.034, 0.2); // slide
  b.setColor(DARK);
  bx(b, 0, 0.094, 0.07, 0.034, 0.004, 0.16); // slide serrations / top rib
  b.setColor(BLACK);
  bx(b, 0, 0.045, 0.06, 0.03, 0.028, 0.17); // frame
  tilted(b, 0, -0.02, -0.005, 0.03, 0.11, 0.045, 0.28); // grip, raked back
  bx(b, 0, 0.017, 0.06, 0.008, 0.024, 0.006); // trigger
  bx(b, 0, 0.006, 0.075, 0.03, 0.006, 0.05); // trigger guard bottom
  b.setColor(CHROME);
  barrel(b, 0, 0.075, 0.17, 0.012, 0.009);
  b.setColor(DARK);
  bx(b, 0, 0.098, 0.165, 0.006, 0.008, 0.008); // front sight
}

function smg(b: GeoBuilder) {
  b.setColor(BLACK);
  bx(b, 0, 0.07, 0.07, 0.045, 0.06, 0.26); // receiver
  b.setColor(STEEL);
  bx(b, 0, 0.105, 0.07, 0.03, 0.012, 0.22); // top rail
  b.setColor(BLACK);
  tilted(b, 0, -0.02, 0.0, 0.035, 0.11, 0.045, 0.2); // pistol grip
  b.setColor(DARK);
  bx(b, 0, -0.06, 0.12, 0.03, 0.16, 0.035); // long magazine in front of the grip
  bx(b, 0, 0.015, 0.2, 0.03, 0.06, 0.03); // fore grip
  b.setColor(STEEL);
  barrel(b, 0, 0.07, 0.2, 0.1, 0.012);
  b.setColor(DARK);
  barrel(b, 0, 0.07, 0.27, 0.07, 0.018); // suppressor-style muzzle shroud
  // folding wire stock
  b.setColor(STEEL);
  bx(b, 0.018, 0.07, -0.1, 0.006, 0.012, 0.16);
  bx(b, -0.018, 0.07, -0.1, 0.006, 0.012, 0.16);
  bx(b, 0, 0.055, -0.18, 0.042, 0.05, 0.01);
}

function shotgun(b: GeoBuilder) {
  b.setColor(BLACK);
  bx(b, 0, 0.06, 0.05, 0.04, 0.06, 0.17); // receiver
  b.setColor(STEEL);
  barrel(b, 0, 0.078, 0.13, 0.46, 0.014); // barrel
  b.setColor(DARK);
  barrel(b, 0, 0.05, 0.13, 0.38, 0.012); // magazine tube
  b.setColor(WOOD);
  bx(b, 0, 0.05, 0.3, 0.05, 0.045, 0.16); // pump
  tilted(b, 0, -0.02, 0.0, 0.035, 0.1, 0.045, 0.3); // grip
  // stock, angled down toward the shoulder
  tilted(b, 0, 0.02, -0.2, 0.042, 0.07, 0.3, -0.12);
  b.setColor(DARK);
  bx(b, 0, 0.0, -0.36, 0.044, 0.1, 0.02); // butt pad
  b.setColor(CHROME);
  bx(b, 0, 0.094, 0.58, 0.006, 0.01, 0.01); // bead sight
}

const OLIVE = 0x4b5a3a, OLIVE_D = 0x3a4630;

/** shoulder-fired launcher: a long tube over the grip, flared rear, sight box, rocket nose in the mouth */
function rpg(b: GeoBuilder) {
  const y = 0.13;
  b.setColor(OLIVE);
  barrel(b, 0, y, -0.55, 1.15, 0.05, 14); // tube
  b.setColor(OLIVE_D);
  b.geometry(new THREE.CylinderGeometry(0.05, 0.075, 0.14, 14, 1, true), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, y, -0.6)); // rear flare
  barrel(b, 0, y, 0.52, 0.06, 0.056, 14); // muzzle ring
  barrel(b, 0, y, -0.12, 0.06, 0.055, 14); // centre band
  b.setColor(BLACK);
  tilted(b, 0, -0.02, 0.0, 0.035, 0.11, 0.045, 0.2); // pistol grip
  bx(b, 0, 0.06, 0.02, 0.03, 0.05, 0.06); // grip mount
  tilted(b, 0, 0.02, 0.28, 0.03, 0.1, 0.04, 0.15); // fore grip
  bx(b, -0.06, y + 0.04, 0.1, 0.035, 0.05, 0.09); // optical sight
  b.setColor(0x1d3f6a);
  bx(b, -0.06, y + 0.04, 0.147, 0.026, 0.035, 0.004); // sight lens
  b.setColor(DARK);
  bx(b, 0, y - 0.06, -0.3, 0.05, 0.03, 0.08); // shoulder rest
  // warhead peeking out of the tube
  b.setColor(OLIVE_D);
  b.geometry(new THREE.ConeGeometry(0.048, 0.16, 12), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, y, 0.66));
}

/** a rocket in flight: body along +Z with fins and a glowing motor at the back (built once) */
export function buildRocket() {
  const b = new GeoBuilder();
  b.setColor(OLIVE_D);
  b.geometry(new THREE.ConeGeometry(0.05, 0.2, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, 0.3));
  b.setColor(OLIVE);
  barrel(b, 0, 0, -0.25, 0.45, 0.045, 10);
  b.setColor(DARK);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.geometry(new THREE.BoxGeometry(0.006, 0.09, 0.12), new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(0, 0.07, -0.2)));
  }
  const body = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }));
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.35, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.42), new THREE.MeshBasicMaterial({ color: 0xffb04a, toneMapped: false }));
  const g = new THREE.Group();
  g.add(body, flame);
  body.castShadow = true;
  return g;
}

/** muzzle of the gun in use: the real model's when there is one, the drawn gun's otherwise */
export function muzzleOf(id: WeaponId) { return bakedMuzzle(id) ?? MUZZLE[id]; }

const MUZZLE: Record<WeaponId, THREE.Vector3> = {
  rpg: new THREE.Vector3(0, 0.13, 0.74),
  pistol: new THREE.Vector3(0, 0.075, 0.2),
  smg: new THREE.Vector3(0, 0.07, 0.35),
  shotgun: new THREE.Vector3(0, 0.078, 0.6),
};

let shared: THREE.Material | null = null;

export function buildGun(id: WeaponId): THREE.Object3D {
  // a real model when one was built (scripts/build_weapons.mjs), the drawn gun otherwise
  const real = bakedGun(id);
  if (real) { real.scale.setScalar(1.3); return real; }
  const b = new GeoBuilder();
  ({ pistol, smg, shotgun, rpg })[id](b);
  shared ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 });
  const mesh = new THREE.Mesh(b.build(), shared);
  mesh.castShadow = true;
  // slightly oversized so it reads at third-person distance (the character is stylised too)
  mesh.scale.setScalar(1.3);
  return mesh;
}

/**
 * What the left hand carries during a reload, in the same hand space as the guns (+Y along the
 * fingers' back, +Z forward): a magazine, a shotgun shell or a rocket.
 */
export function buildReloadProp(id: WeaponId): THREE.Object3D {
  const real = bakedMag(id);
  if (real) return real;
  const b = new GeoBuilder();
  if (id === 'pistol') {
    b.setColor(BLACK); tilted(b, 0, 0, 0, 0.026, 0.1, 0.036, 0.2);
    b.setColor(CHROME); bx(b, 0, 0.05, 0.004, 0.02, 0.008, 0.028);
  } else if (id === 'smg') {
    b.setColor(BLACK); tilted(b, 0, -0.02, 0, 0.026, 0.18, 0.04, 0.12);
    b.setColor(0xc89b3c); bx(b, 0, 0.072, 0.008, 0.016, 0.01, 0.026);
  } else if (id === 'shotgun') {
    b.setColor(0xc4262e); b.geometry(new THREE.CylinderGeometry(0.0105, 0.0105, 0.055, 10), new THREE.Matrix4());
    b.setColor(0xc89b3c); b.geometry(new THREE.CylinderGeometry(0.0115, 0.0115, 0.016, 10), new THREE.Matrix4().setPosition(0, -0.033, 0));
  } else {
    b.setColor(OLIVE_D);
    b.geometry(new THREE.ConeGeometry(0.05, 0.2, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, 0.22));
    b.setColor(OLIVE);
    barrel(b, 0, 0, -0.2, 0.32, 0.042, 10);
  }
  shared ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 });
  const m = new THREE.Mesh(b.build(), shared);
  m.castShadow = true;
  return m;
}
