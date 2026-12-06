import { CAR_CONFIG } from '../config';
import type { CarShape } from './CarModel';
import type { CarConfig } from './Performance';

/**
 * Vehicle definitions: one record per car in the roster. A definition is data only:
 * the body (a parametric CarShape plus style choices), real-world-style specifications
 * that are turned into a physics configuration by `configFor`, engine-sound metadata,
 * how often it appears in traffic and where, and a price for future use.
 * Cars are fictional equivalents of real models; names and badges are invented.
 */

export type VehicleClass =
  | 'economy' | 'muscle' | 'classic' | 'executive' | 'luxury' | 'suv'
  | 'sports' | 'super' | 'hyper' | 'utility' | 'electric';

/** a class's name as shown in showrooms and on the map */
export const CLASS_LABEL: Record<VehicleClass, string> = {
  economy: 'Everyday', utility: 'Work & Utility', suv: 'SUVs', executive: 'Executive', classic: 'Classics',
  muscle: 'Muscle', sports: 'Sports', electric: 'Electric', luxury: 'Luxury', super: 'Supercars', hyper: 'Hypercars',
};

export type Drive = 'RWD' | 'FWD' | 'AWD';

/** shape of the torque curve below the power limit */
export type TorqueCurve =
  /** naturally aspirated: modest low end, peak late */
  | 'na'
  /** high-revving naturally aspirated: thin low end, peak very late */
  | 'naHigh'
  /** big-displacement V8: strong from idle, broad */
  | 'v8'
  /** turbocharged: flat plateau from low rpm */
  | 'turbo'
  /** electric motor: full torque from standstill */
  | 'electric';

export interface VehicleSpec {
  /** kerb mass, kg */
  mass: number;
  /** static share of weight on the front axle (0.4 mid-engine .. 0.62 front-drive) */
  frontWeight: number;
  /** centre-of-gravity height, m */
  cgHeight: number;
  /** peak power, kW */
  powerKw: number;
  /** peak torque, Nm */
  torqueNm: number;
  curve: TorqueCurve;
  idleRpm: number;
  /** redline (for electric cars: motor rpm at top speed) */
  redline: number;
  gears: number[];
  finalDrive: number;
  /** seconds per upshift */
  shiftTime: number;
  drive: Drive;
  /** AWD only: share of drive torque sent to the front axle */
  frontShare?: number;
  /** top speed, km/h (sets aerodynamic drag) */
  topSpeed: number;
  /** tyre friction coefficient (~0.95 economy .. 1.3 semi-slick) */
  mu: number;
  /** braking capability in g */
  brakeG: number;
  /** maximum front wheel angle at low speed, rad */
  steer: number;
  /** downforce, N per (m/s)^2 */
  downforce: number;
  /** body roll / pitch multiplier for the visual suspension (1 = sports car, 1.8 = soft SUV) */
  roll: number;
  /** drift character 0..1: how readily the tail steps out and how long slides hold */
  drift: number;
  /** traction control 0..1 */
  tc: number;
}

export interface EngineAudio {
  cylinders: number;
  layout: 'I' | 'V' | 'flat' | 'W' | 'electric';
  aspiration: 'na' | 'turbo' | 'twin-turbo' | 'quad-turbo' | 'supercharged' | 'electric';
  idleRpm: number;
  redline: number;
  electric: boolean;
  /** V8 crankshaft: cross-plane burble or flat-plane shriek (default: flat above an 8000 rpm redline) */
  crank?: 'cross' | 'flat';
}

/** Leonida districts used for traffic weighting */
export type District = 'beach' | 'downtown' | 'marina' | 'residential' | 'industrial' | 'highway';

export interface TrafficInfo {
  /** relative spawn weight (common sedan ~10, supercar ~0.4, hypercar ~0.05; 0 = never in traffic) */
  weight: number;
  /** multipliers on the weight per district (default 1) */
  districts?: Partial<Record<District, number>>;
  /** factory paints this car is usually seen in */
  paints: number[];
  /** chance a traffic copy has aftermarket rims, tint or a spoiler */
  customChance?: number;
}

export interface VehicleDef {
  id: string;
  make: string;
  model: string;
  /** one-line description for the dealership */
  blurb: string;
  class: VehicleClass;
  shape: CarShape;
  spec: VehicleSpec;
  audio: EngineAudio;
  traffic: TrafficInfo;
  /** in-game price (everything is free for now; kept for later) */
  price: number;
}

const CURVES: Record<TorqueCurve, { low: number; peak: number }> = {
  // low: torque at idle as a share of peak; peak: share of redline where peak torque arrives
  na: { low: 0.62, peak: 0.66 },
  naHigh: { low: 0.5, peak: 0.75 },
  v8: { low: 0.74, peak: 0.55 },
  turbo: { low: 0.48, peak: 0.3 },
  electric: { low: 1, peak: 0.01 },
};

/** the physics configuration for a vehicle (shared assist tuning comes from CAR_CONFIG) */
export function configFor(def: VehicleDef): CarConfig {
  const s = def.spec, S = def.shape;
  const base = CAR_CONFIG;
  const wb = S.frontAxle - S.rearAxle;
  const curve = CURVES[s.curve];
  const electric = s.curve === 'electric';
  const vTop = s.topSpeed / 3.6;
  // drag chosen so peak power (after drivetrain losses) balances drag at the top speed
  const eff = electric ? 0.92 : s.drive === 'AWD' ? 0.83 : 0.86;
  const drag = (s.powerKw * 1000 * eff - base.rolling * vTop) / (vTop * vTop * vTop);
  // drift character, relative to the tuned baseline (0.7)
  const k = Math.min(1.05, s.drift / 0.7);
  return {
    ...base,
    mass: s.mass,
    inertia: (s.mass * (S.length * S.length + S.width * S.width) / 12) * 0.78,
    cgToFront: wb * (1 - s.frontWeight),
    cgToRear: wb * s.frontWeight,
    cgHeight: s.cgHeight,
    track: S.track,
    wheelRadius: S.wheelR,
    halfLength: S.length / 2 - 0.03,
    halfWidth: S.width / 2 - 0.01,
    idleRpm: s.idleRpm,
    redline: s.redline,
    revLimiter: s.redline + (electric ? 0 : 200),
    maxTorque: s.torqueNm,
    maxPower: s.powerKw,
    torqueLow: curve.low,
    torquePeakRpm: Math.max(s.idleRpm + 200, s.redline * curve.peak),
    gears: s.gears.slice(),
    reverseGear: electric ? s.gears[0] : Math.max(2.8, s.gears[0] * 0.95),
    finalDrive: s.finalDrive,
    drivetrainEff: eff,
    shiftUpRpm: s.redline - (electric ? 0 : 350),
    shiftDownRpm: s.redline * 0.43,
    shiftTime: s.shiftTime,
    drag: Math.max(0.2, drag),
    brakeForce: s.mass * 9.81 * s.brakeG,
    handbrakeForce: base.handbrakeForce * (s.mass / base.mass),
    mu: s.mu,
    maxSteerLow: s.steer,
    downforce: s.downforce,
    tractionControl: s.tc,
    driveFront: s.drive === 'FWD' ? 1 : s.drive === 'AWD' ? (s.frontShare ?? 0.4) : 0,
    axleF: S.frontAxle,
    axleR: S.rearAxle,
    // soft cars (high roll figure) ride lower-frequency, floatier springs with more travel
    rollGain: s.roll,
    suspFreq: Math.max(1.25, Math.min(2.3, 2.55 - 0.55 * s.roll)),
    suspZeta: Math.max(0.34, Math.min(0.55, 0.5 - 0.1 * (s.roll - 1))),
    suspBump: 0.06 + 0.04 * s.roll,
    driftSustain: base.driftSustain * Math.min(1.5, 0.3 + 0.7 * k),
    powerOversteer: base.powerOversteer * (0.5 + 0.5 * k),
    stabilityAssist: base.stabilityAssist * Math.max(0.6, 1.35 - 0.35 * k),
    driftMaxAngle: base.driftMaxAngle + 0.12 * (k - 1),
    // heavy cars rotate more slowly in a power-brake; front-drive cars barely at all
    powerBrakeYaw: base.powerBrakeYaw * Math.min(1.1, Math.sqrt(1500 / s.mass)) * (s.drive === 'FWD' ? 0.45 : s.drive === 'AWD' ? 0.85 : 1),
  };
}

/** derived figures for menus: 0-100 km/h and top speed come from the physics, not from the spec sheet */
export function specLine(def: VehicleDef) {
  const s = def.spec, a = def.audio;
  const engine = a.electric ? 'Electric' : `${a.layout === 'flat' ? 'Flat-' : a.layout}${a.cylinders}${a.aspiration === 'na' ? '' : ` ${a.aspiration}`}`;
  return { engine, power: Math.round(s.powerKw * 1.341), torque: s.torqueNm, mass: s.mass, drive: s.drive, top: s.topSpeed };
}
