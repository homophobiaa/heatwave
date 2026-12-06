/**
 * Reload choreography, shared by the character rig (arm poses, a prop in the left hand) and the
 * weapon system (sounds on the beats). Everything is a function of reload progress p in 0..1.
 */
import type { WeaponId } from '../config';

export type Clack = 'out' | 'in' | 'rack' | 'shell' | 'load';

export interface ReloadPose {
  /** 0..1 blend from the normal hold into the reload pose (in and out at the ends) */
  env: number;
  /** left hand: 0 at the belt / pocket, 1 at the gun's magazine well */
  lw: number;
  /** left hand reaching to the front of the tube (bazooka) */
  front: number;
  /** left hand pulling the slide, bolt or pump back */
  rack: number;
  /** the left hand carries a fresh magazine, shell or rocket */
  carry: boolean;
  /** a short shove of the gun as the magazine is seated or the action slams home */
  jolt: number;
}

const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 0 → 1 → 0 over [a, b] */
const bump = (a: number, b: number, x: number) => (x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a)));

/** sound beats: progress at which each mechanical noise plays */
export const RELOAD_BEATS: Record<WeaponId, [number, Clack][]> = {
  pistol: [[0.16, 'out'], [0.62, 'in'], [0.8, 'rack']],
  smg: [[0.16, 'out'], [0.62, 'in'], [0.8, 'rack']],
  shotgun: [[0.25, 'shell'], [0.42, 'shell'], [0.59, 'shell'], [0.76, 'shell'], [0.9, 'rack']],
  rpg: [[0.66, 'load'], [0.84, 'in']],
};

export function reloadPose(id: WeaponId, p: number, out: ReloadPose): ReloadPose {
  out.env = sm(0, 0.12, p) * (1 - sm(0.9, 1, p));
  out.front = 0; out.rack = 0; out.jolt = 0; out.carry = false;
  if (id === 'pistol' || id === 'smg') {
    // drop the old magazine, fetch one from the belt, seat it with a slap, rack the slide
    out.lw = 1 - sm(0.22, 0.38, p) + sm(0.48, 0.6, p);
    out.carry = p > 0.36 && p < 0.62;
    out.jolt = bump(0.6, 0.7, p) + 0.5 * bump(0.78, 0.86, p);
    out.rack = bump(0.7, 0.88, p);
  } else if (id === 'shotgun') {
    // four shells, each fetched from the belt and thumbed into the tube, then one pump
    const q = (p - 0.08) / 0.17;
    const cyc = q >= 0 && q < 4;
    const f = q - Math.floor(q);
    out.lw = cyc ? 0.5 + 0.5 * Math.cos(2 * Math.PI * f) : 1;
    out.carry = cyc && f > 0.05 && f < 0.5;
    out.rack = bump(0.83, 0.97, p);
    out.jolt = 0.6 * bump(0.88, 0.95, p);
  } else {
    // bazooka: reach back for a rocket, push it into the front of the tube, slap it home
    out.lw = 1 - sm(0.12, 0.3, p) + sm(0.72, 0.88, p);
    out.front = sm(0.4, 0.62, p) * (1 - sm(0.7, 0.86, p));
    out.carry = p > 0.3 && p < 0.66;
    out.jolt = bump(0.64, 0.74, p);
  }
  return out;
}
