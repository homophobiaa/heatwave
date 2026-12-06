import { CAR_CONFIG } from '../config';
import { aeroEffect } from './aero';

export type CarConfig = typeof CAR_CONFIG;

/** performance upgrades; each level is relative to the car's own base configuration */
export interface PerfMods {
  /** 0 stock .. 4 race engine tune */
  engine: number;
  /** 0 none, 1 turbo */
  turbo: number;
  /** 0 stock .. 3 race gearbox (quicker shifts, shorter gearing) */
  transmission: number;
  /** 0 stock .. 3 race brakes */
  brakes: number;
  /** 0 street .. 3 semi-slick tyres */
  tyres: number;
  /** 0 stock .. 3 race suspension (stiffer, lower centre of gravity) */
  suspension: number;
  /** exhaust system: 0 factory, 1 sport, 2 performance, 3 race, 4 straight pipe */
  exhaust: number;
  /** overrun map (pops and bangs): 0 off, 1 factory, 2 sport, 3 aggressive, 4 extreme */
  overrun: number;
  /** exhaust flames: 0 off .. 4 extreme */
  flames: number;
}

export const STOCK_PERF: PerfMods = { engine: 0, turbo: 0, transmission: 0, brakes: 0, tyres: 0, suspension: 0, exhaust: 0, overrun: 1, flames: 0 };

export const PERF_LEVELS: Record<keyof PerfMods, string[]> = {
  engine: ['Stock', 'Street tune', 'Sport tune', 'Race tune', 'Competition build'],
  turbo: ['None', 'Turbo'],
  transmission: ['Stock', 'Street', 'Sport', 'Race'],
  brakes: ['Stock', 'Street', 'Sport', 'Race'],
  tyres: ['Street', 'Sport', 'Performance', 'Semi-slick'],
  suspension: ['Stock', 'Street', 'Sport', 'Race'],
  exhaust: ['Factory', 'Sport', 'Performance', 'Race', 'Straight pipe'],
  overrun: ['Off', 'Factory', 'Sport', 'Aggressive', 'Extreme'],
  flames: ['Off', 'Subtle', 'Sport', 'Big', 'Extreme'],
};

/** what a freer exhaust adds: a little power (less back-pressure), most of it from race and straight pipes */
export const EXHAUST_POWER = [1, 1.012, 1.025, 1.04, 1.05];

/** a car's physics configuration with its upgrades applied to its own base values */
export interface FitMods {
  drop?: number; wheelWidth?: number; wheelOffset?: number; camber?: number;
  spoiler?: number; frontBumper?: number; rearBumper?: number; canards?: number; flares?: number;
}

export function applyPerformance(base: CarConfig, p: PerfMods, fit: FitMods = {}): CarConfig {
  const drop = fit.drop ?? 0, cam = fit.camber ?? 0;
  const c: CarConfig = { ...base, gears: base.gears.slice() };
  const power = (1 + 0.08 * p.engine) * (p.turbo ? 1.14 : 1) * (EXHAUST_POWER[p.exhaust ?? 0] ?? 1);
  c.maxTorque = base.maxTorque * power;
  c.redline = base.redline + 150 * p.engine;
  c.revLimiter = base.revLimiter + 150 * p.engine;
  c.shiftUpRpm = base.shiftUpRpm + 140 * p.engine;
  c.shiftTime = base.shiftTime * (1 - 0.22 * p.transmission);
  c.finalDrive = base.finalDrive * (1 + 0.035 * p.transmission);
  c.brakeForce = base.brakeForce * (1 + 0.12 * p.brakes);
  // garage aero: wings, splitters, diffusers and canards press the car down; wings and flares cost some drag
  const aero = aeroEffect({ spoiler: fit.spoiler, front: fit.frontBumper, rear: fit.rearBumper, canards: fit.canards, flares: fit.flares });
  c.downforce = base.downforce + aero.df;
  c.drag = base.drag + aero.drag;
  // wider tyres grip more; some camber helps a loaded tyre, stance camber leaves only its edge on the road
  c.mu = base.mu * (1 + 0.045 * p.tyres) * (1 + 0.02 * (fit.wheelWidth ?? 0)) * [1, 1.015, 1.025, 0.95][cam] * (1 + 0.012 * (fit.flares ?? 0));
  // stiffer, lower suspension: less weight transfer and roll, a little more turn-in
  // a wider track (wheel offset) resists weight transfer like a lower centre of gravity
  c.cgHeight = Math.max(0.3, base.cgHeight - 0.03 * p.suspension - drop * 0.6 - 0.012 * (fit.wheelOffset ?? 0) - 0.015 * (fit.flares ?? 0));
  c.yawDamping = base.yawDamping * (1 + 0.05 * p.suspension);
  // stiffer springs and dampers lean and bounce less; a lowered car has less travel before the bump stops
  c.rollGain = base.rollGain * (1 - 0.12 * p.suspension);
  c.suspFreq = base.suspFreq * (1 + 0.1 * p.suspension);
  c.suspZeta = base.suspZeta + 0.04 * p.suspension;
  c.suspBump = Math.max(0.03, base.suspBump - 0.008 * p.suspension - drop * 0.8);
  c.maxSteerLow = base.maxSteerLow * (1 + 0.02 * p.suspension + 0.015 * Math.min(cam, 2));
  return c;
}

/** rough 0..1 ratings for the garage's stat bars (relative to a fully upgraded car) */
export function perfStats(c: CarConfig) {
  const top = c.maxTorque * c.gears[c.gears.length - 1] * c.finalDrive;
  return {
    acceleration: Math.min(1, (c.maxTorque * c.gears[0] * c.finalDrive) / c.mass / 11),
    topSpeed: Math.min(1, Math.sqrt(top / c.drag) / 105),
    braking: Math.min(1, c.brakeForce / c.mass / 15),
    grip: Math.min(1, c.mu / 1.55),
  };
}
