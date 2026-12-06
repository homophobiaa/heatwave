import * as THREE from 'three';
import { COMBAT_CONFIG } from '../config';
import type { CarVisual } from './CarModel';
import type { WeaponFX } from '../weapons/WeaponFX';
import type { Dent } from './Deform';

/**
 * Health, fire and wreck state for full-detail cars (the player's car and cars left in the world).
 * The wreck flip (lift + roll) is visual only; the car's pose and collider stay put.
 */
export interface CarState {
  hp: number;
  fuse: number; // > 0 while burning before the explosion
  burnt: boolean;
  burnT: number; // seconds the wreck keeps burning
  lift: number; vy: number; // visual vertical offset of the flip
  roll: number; rollV: number;
  /** full health, for a repair */
  maxHp: number;
  /** bodywork dents, in body space (Deform.ts) */
  dents: Dent[];
}

export const newCarState = (hp = COMBAT_CONFIG.carHealth): CarState => ({ hp, maxHp: hp, fuse: 0, burnt: false, burnT: 0, lift: 0, vy: 0, roll: 0, rollV: 0, dents: [] });

/** apply damage; returns true if this hit set the car on fire */
export function damageCar(st: CarState, amount: number) {
  if (st.burnt) return false;
  st.hp -= amount;
  if (st.hp <= 0 && st.fuse <= 0) { st.fuse = COMBAT_CONFIG.burnTime; return true; }
  return false;
}

/** shorten a burning fuse (chain reactions) */
export function hurryFuse(st: CarState) {
  if (st.fuse > 0) st.fuse = Math.min(st.fuse, 0.4 + Math.random() * 0.6);
}

/** advance fire and flip; returns true on the frame the car explodes */
export function updateCarState(st: CarState, dt: number) {
  let boom = false;
  if (st.fuse > 0) {
    st.fuse -= dt;
    if (st.fuse <= 0) {
      st.fuse = 0; st.burnt = true; st.hp = 0; st.burnT = 18;
      st.vy = 6.5 + Math.random() * 3;
      st.rollV = (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5);
      boom = true;
    }
  }
  if (st.burnT > 0) st.burnT -= dt;
  if (st.lift > 0 || st.vy !== 0) {
    st.vy -= 9.81 * dt;
    st.lift += st.vy * dt;
    st.roll += st.rollV * dt;
    if (st.lift <= 0) {
      st.lift = 0;
      if (st.vy < -5) { st.vy = -st.vy * 0.22; st.rollV *= 0.4; } else { st.vy = 0; st.rollV = 0; }
    }
  } else if (st.roll !== 0) {
    const rest = Math.round(st.roll / Math.PI) * Math.PI;
    st.roll += (rest - st.roll) * Math.min(1, dt * 6);
  }
  return boom;
}

/** place a car visual with its wreck flip applied */
export function poseWreck(v: CarVisual, st: CarState, x: number, y: number, z: number, heading: number) {
  v.root.position.set(x, y + st.lift + v.shape.roof * 0.5 * (1 - Math.cos(st.roll)), z);
  v.root.rotation.set(0, heading, st.roll, 'YXZ');
}

/** burn the paint, glass, trim and wheels; switch the lights off */
export function charVisual(v: CarVisual) {
  v.paint.color.setHex(0x1a1715);
  v.paint.metalness = 0.1; v.paint.roughness = 0.95; v.paint.clearcoat = 0;
  v.paintU.uLivery.value = 0; v.paintU.uCarbon.value = 0;
  v.lightMat.uniforms.uHead.value = 0; v.lightMat.uniforms.uBrake.value = 0; v.lightMat.uniforms.uRev.value = 0;
  if (v.headlight) v.headlight.intensity = 0;
  const done = new Set<THREE.Material>([v.paint, v.lightMat]);
  v.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m || done.has(m)) return;
    done.add(m);
    // materials are per visual (built in the CarVisual constructor), so darkening them is safe
    if (m.color) m.color.multiplyScalar(0.22);
    if ('roughness' in m) m.roughness = 0.95;
  });
}

/** fire, smoke and smoulder at the car's hood */
export function carEffects(fx: WeaponFX, st: CarState, v: CarVisual, x: number, y: number, z: number, heading: number, dt: number) {
  const S = v.shape;
  const f = S.length * 0.32;
  const hx = x + Math.sin(heading) * f, hz = z + Math.cos(heading) * f;
  if (st.fuse > 0) fx.burn(hx, y + S.hood, hz, dt, 1);
  else if (st.burnt && st.burnT > 0) fx.burn(x, y + st.lift + (Math.abs(st.roll) > 1.2 ? 0.5 : S.belt), z, dt, Math.min(1, st.burnT / 8) + 0.3);
  else if (!st.burnt && st.hp < 45) fx.smoulder(hx, y + S.hood, hz, dt);
}
