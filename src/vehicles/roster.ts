import type { CarShape } from './CarModel';
import type { VehicleDef, VehicleSpec, EngineAudio, TrafficInfo } from './VehicleDef';

/*
 * The roster: fictional makes and models, each modelled on a real car's proportions,
 * dimensions and published figures (power, torque, mass, gearing, top speed).
 * Bodies come from a few tuned templates scaled to the real length, height and wheelbase,
 * then reshaped per car (cabin position, glass angles, overhangs, flares, lamps, grille).
 */

// ---------- body templates (the original tuned shapes) ----------
const T: Record<string, CarShape> = {
  mid: { length: 4.6, width: 2.0, frontAxle: 1.38, rearAxle: -1.36, wheelR: 0.35, track: 1.68, sill: 0.2, belt: 0.86, hood: 0.78, nose: 0.5, deck: 0.92, tail: 0.84, roof: 1.18, cabinFront: 1.05, cabinRear: -1.75, windshield: 0.95, fastback: 1.2, roofWidth: 0.6, squareness: 0.32 },
  sedan: { length: 4.8, width: 1.86, frontAxle: 1.45, rearAxle: -1.4, wheelR: 0.34, track: 1.58, sill: 0.25, belt: 0.95, hood: 0.92, nose: 0.68, deck: 0.98, tail: 0.92, roof: 1.45, cabinFront: 0.85, cabinRear: -1.55, windshield: 0.75, fastback: 0.55, roofWidth: 0.68, squareness: 0.3 },
  suv: { length: 4.85, width: 1.95, frontAxle: 1.45, rearAxle: -1.45, wheelR: 0.39, track: 1.66, sill: 0.42, belt: 1.15, hood: 1.12, nose: 0.92, deck: 1.15, tail: 1.12, roof: 1.78, cabinFront: 0.95, cabinRear: -2.2, windshield: 0.62, fastback: 0.15, roofWidth: 0.8, squareness: 0.22 },
  hatch: { length: 4.1, width: 1.78, frontAxle: 1.25, rearAxle: -1.25, wheelR: 0.31, track: 1.52, sill: 0.24, belt: 0.92, hood: 0.88, nose: 0.66, deck: 0.98, tail: 0.95, roof: 1.42, cabinFront: 0.7, cabinRear: -1.75, windshield: 0.62, fastback: 0.3, roofWidth: 0.7, squareness: 0.3 },
  coupe: { length: 4.5, width: 1.9, frontAxle: 1.4, rearAxle: -1.3, wheelR: 0.34, track: 1.6, sill: 0.22, belt: 0.88, hood: 0.84, nose: 0.6, deck: 0.92, tail: 0.88, roof: 1.3, cabinFront: 0.75, cabinRear: -1.6, windshield: 0.85, fastback: 0.95, roofWidth: 0.64, squareness: 0.3 },
};

/** a template scaled to real length, width, roof height and wheelbase, then overridden */
function body(tpl: keyof typeof T, L: number, W: number, H: number, wb: number, wheelR: number, o: Partial<CarShape> = {}): CarShape {
  const t = T[tpl], kz = L / t.length, kh = H / t.roof;
  const c = ((t.frontAxle + t.rearAxle) / 2) * kz;
  return {
    ...t,
    length: L, width: W, roof: H, wheelR, track: W * 0.85,
    frontAxle: c + wb / 2, rearAxle: c - wb / 2,
    cabinFront: t.cabinFront * kz, cabinRear: t.cabinRear * kz, windshield: t.windshield * kz, fastback: t.fastback * kz,
    sill: t.sill * kh, belt: t.belt * kh, hood: t.hood * kh, nose: t.nose * kh, deck: t.deck * kh, tail: t.tail * kh,
    ...o,
  };
}

// ---------- paints ----------
const SILVER = 0xc7c9cc, WHITE = 0xf2f2f2, BLACK = 0x101114, GREY = 0x8a8f96, DARK = 0x2a2d33, GUN = 0x4a4f57;
const BLUE = 0x1d3f8f, NAVY = 0x16213f, RED = 0xb31b1b, GREEN = 0x0f5c4c, BEIGE = 0xd9c7a1, WINE = 0x5a1a2a, SKY = 0x2b6fb8;
const YELLOW = 0xffd23f, ORANGE = 0xff7a1a, LIME = 0x8fdc2a, PINK = 0xff2d7a, TEAL = 0x18b5a8, PURPLE = 0x6a2fb0;
const EVERYDAY = [SILVER, WHITE, BLACK, GREY, DARK, BLUE, RED, BEIGE, WINE, GREEN, SILVER, WHITE, GREY];
const LUXURY = [BLACK, WHITE, SILVER, NAVY, GUN, DARK, BLACK, 0x3b3226];
const EXOTIC = [RED, YELLOW, ORANGE, LIME, PINK, WHITE, BLACK, SKY, TEAL, GREEN, PURPLE];

// ---------- engines ----------
const eng = (cylinders: number, layout: EngineAudio['layout'], aspiration: EngineAudio['aspiration'], idleRpm: number, redline: number): EngineAudio =>
  ({ cylinders, layout, aspiration, idleRpm, redline, electric: false });
const ev = (redline: number): EngineAudio => ({ cylinders: 0, layout: 'electric', aspiration: 'electric', idleRpm: 0, redline, electric: true });

// gearboxes
const AT8 = [5.0, 3.2, 2.14, 1.72, 1.31, 1.0, 0.82, 0.64];
const AT10 = [4.7, 2.99, 2.15, 1.8, 1.52, 1.28, 1.0, 0.85, 0.69, 0.64];
const MAN6 = [4.23, 2.53, 1.67, 1.23, 1.0, 0.83];

type Def = Omit<VehicleDef, 'spec' | 'audio' | 'traffic'> & { spec: VehicleSpec; audio: EngineAudio; traffic: TrafficInfo };
const car = (d: Def): VehicleDef => d;

export const ROSTER: VehicleDef[] = [
  // ================= everyday =================
  car({
    id: 'solace', make: 'Kaida', model: 'Solace', class: 'economy', price: 23000,
    blurb: 'The compact sedan that is simply everywhere. Sensible, frugal and very hard to kill.',
    shape: body('sedan', 4.702, 1.787, 1.422, 2.693, 0.317, { baked: 'jetta', frontAxle: 1.459, rearAxle: -1.234, track: 1.573, tail: 1.06, belt: 0.93, cabinFront: 1.142, cabinRear: -1.86, windshield: 0.85, fastback: 1.3, nose: 0.79, hood: 0.96, deck: 0.85, style: { front: 'mesh', rear: 'split', brightTrim: false, exhaust: 3 } }),
    spec: { mass: 1350, frontWeight: 0.61, cgHeight: 0.53, powerKw: 126, torqueNm: 205, curve: 'na', idleRpm: 700, redline: 6600, gears: [3.2, 2.1, 1.5, 1.15, 0.92, 0.75], finalDrive: 3.9, shiftTime: 0.3, drive: 'FWD', topSpeed: 190, mu: 0.96, brakeG: 0.95, steer: 0.6, downforce: 0.3, roll: 1.4, drift: 0.2, tc: 0.9 },
    audio: eng(4, 'I', 'na', 700, 6600),
    traffic: { weight: 14, districts: { residential: 1.4, downtown: 1.1 }, paints: EVERYDAY, customChance: 0.03 },
  }),
  car({
    id: 'vireo', make: 'Hoshi', model: 'Vireo RS', class: 'sports', price: 46000,
    blurb: 'The track-day Vireo: a two-litre turbo four, three tailpipes, a wing you can see from space and front tyres doing all the work.',
    shape: body('hatch', 4.594, 1.899, 1.409, 2.752, 0.323, { baked: 'civic', frontAxle: 1.358, rearAxle: -1.394, track: 1.627, belt: 0.96, cabinFront: 1.015, cabinRear: -2.066, windshield: 0.49, fastback: 0.58, nose: 0.8, hood: 0.92, deck: 1.24, tail: 1.04, style: { front: 'mesh', rear: 'bar', brightTrim: false, exhaust: 1, spoiler: 2 } }),
    spec: { mass: 1430, frontWeight: 0.62, cgHeight: 0.51, powerKw: 235, torqueNm: 420, curve: 'turbo', idleRpm: 800, redline: 7000, gears: [3.63, 2.12, 1.53, 1.13, 0.91, 0.73], finalDrive: 3.84, shiftTime: 0.2, drive: 'FWD', topSpeed: 272, mu: 1.12, brakeG: 1.08, steer: 0.63, downforce: 0.6, roll: 1.05, drift: 0.3, tc: 0.7 },
    audio: eng(4, 'I', 'turbo', 800, 7000),
    traffic: { weight: 6, districts: { downtown: 1.3, residential: 1.1, beach: 1.1 }, paints: [...EVERYDAY, SKY, YELLOW, 0x7a1f2b], customChance: 0.15 },
  }),
  car({
    id: 'meridian', make: 'Nakara', model: 'Meridian', class: 'economy', price: 26000,
    blurb: 'The midsize sedan everyone in Leonida has driven at least once. Front drive, smooth, unbreakable.',
    shape: body('sedan', 4.895, 1.87, 1.439, 2.839, 0.339, { baked: 'camry', frontAxle: 1.473, rearAxle: -1.366, track: 1.586, tail: 0.98, deck: 1.02, nose: 0.8, hood: 0.95, belt: 1.0, cabinFront: 1.2, cabinRear: -1.57, windshield: 0.9, fastback: 0.7, style: { front: 'chrome', rear: 'split' } }),
    spec: { mass: 1450, frontWeight: 0.61, cgHeight: 0.56, powerKw: 140, torqueNm: 245, curve: 'na', idleRpm: 750, redline: 6500, gears: [3.5, 2.05, 1.4, 1.03, 0.81, 0.66], finalDrive: 3.9, shiftTime: 0.28, drive: 'FWD', topSpeed: 210, mu: 0.98, brakeG: 0.95, steer: 0.6, downforce: 0.3, roll: 1.4, drift: 0.25, tc: 0.85 },
    audio: eng(4, 'I', 'na', 750, 6500),
    traffic: { weight: 11, districts: { residential: 1.3, downtown: 1.1, beach: 0.8 }, paints: EVERYDAY, customChance: 0.03 },
  }),
  car({
    id: 'civetta', make: 'Brandt', model: 'Civetta GTI', class: 'economy', price: 34000,
    blurb: 'A turbocharged hot hatch: front drive, a short throw and a tail that tucks in when you lift.',
    shape: body('hatch', 4.268, 1.779, 1.466, 2.644, 0.319, { baked: 'golf', frontAxle: 1.269, rearAxle: -1.375, track: 1.508, deck: 1.04, nose: 0.78, hood: 0.95, belt: 1.0, windshield: 0.8, cabinFront: 1.09, cabinRear: -1.9, fastback: 0.25, tail: 1.02, flare: 0.02, style: { front: 'mesh', rear: 'split', head: 'strip', exhaust: 1, splitter: true, spoiler: 2 } }),
    spec: { mass: 1390, frontWeight: 0.62, cgHeight: 0.53, powerKw: 180, torqueNm: 370, curve: 'turbo', idleRpm: 800, redline: 6800, gears: [3.56, 2.53, 1.68, 1.14, 0.86, 0.69, 0.56], finalDrive: 4.1, shiftTime: 0.15, drive: 'FWD', topSpeed: 250, mu: 1.06, brakeG: 1.02, steer: 0.62, downforce: 0.4, roll: 1.15, drift: 0.35, tc: 0.7 },
    audio: eng(4, 'I', 'turbo', 800, 6800),
    traffic: { weight: 7, districts: { downtown: 1.3, residential: 1.1 }, paints: [...EVERYDAY, YELLOW, SKY, 0x9a0f1d], customChance: 0.12 },
  }),

  // ================= American performance =================
  car({
    id: 'stallion', make: 'Halvorsen', model: 'Stallion GT', class: 'muscle', price: 48000,
    blurb: 'Five litres of naturally aspirated V8, a long hood and a short temper. Built for burnouts.',
    shape: body('coupe', 4.811, 1.927, 1.4, 2.738, 0.351, { baked: 'mustang', frontAxle: 1.444, rearAxle: -1.294, track: 1.621, cabinFront: 0.755, cabinRear: -1.455, windshield: 0.9, fastback: 1.0, hood: 0.92, nose: 0.66, deck: 0.94, tail: 0.92, frontTaper: 0.12, rearTaper: 0.05, scoop: true, style: { front: 'mesh', rear: 'vertical', exhaust: 1, doors: 2 } }),
    spec: { mass: 1750, frontWeight: 0.53, cgHeight: 0.52, powerKw: 359, torqueNm: 567, curve: 'v8', idleRpm: 700, redline: 7500, gears: [4.17, 2.34, 1.52, 1.14, 0.87, 0.69], finalDrive: 3.55, shiftTime: 0.2, drive: 'RWD', topSpeed: 250, mu: 1.08, brakeG: 1.02, steer: 0.6, downforce: 0.5, roll: 1.2, drift: 0.85, tc: 0.45 },
    audio: eng(8, 'V', 'na', 700, 7500),
    traffic: { weight: 3, districts: { residential: 1.2, industrial: 1.4, highway: 1.3 }, paints: [RED, BLACK, WHITE, YELLOW, BLUE, GREY, ORANGE, 0x2d6a3e], customChance: 0.2 },
  }),
  car({
    id: 'vindicator', make: 'Ramsey', model: 'Vindicator 392', class: 'muscle', price: 52000,
    blurb: 'A big four-door muscle sedan with a 6.4-litre Hemi-style V8. Comfortable until you floor it.',
    shape: body('sedan', 5.1, 1.984, 1.46, 3.057, 0.361, { baked: 'charger', frontAxle: 1.616, rearAxle: -1.441, track: 1.674, cabinFront: 0.95, cabinRear: -1.55, windshield: 0.95, fastback: 0.8, hood: 1.0, nose: 0.86, deck: 1.0, tail: 0.98, belt: 1.02, frontTaper: 0.1, rearTaper: 0.04, squareness: 0.24, scoop: true, style: { front: 'mesh', rear: 'bar', exhaust: 1, head: 'slim' } }),
    spec: { mass: 1950, frontWeight: 0.55, cgHeight: 0.55, powerKw: 362, torqueNm: 644, curve: 'v8', idleRpm: 650, redline: 6400, gears: [4.71, 3.14, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], finalDrive: 3.09, shiftTime: 0.22, drive: 'RWD', topSpeed: 280, mu: 1.05, brakeG: 1.0, steer: 0.58, downforce: 0.4, roll: 1.35, drift: 0.85, tc: 0.7 },
    audio: eng(8, 'V', 'na', 650, 6400),
    traffic: { weight: 2.5, districts: { residential: 1.3, industrial: 1.5, highway: 1.4 }, paints: [BLACK, WHITE, GREY, RED, 0x1f2a44, 0x5b1f8a, ORANGE, 0x234d2b], customChance: 0.15 },
  }),
  car({
    id: 'prowler', make: 'Corvane', model: 'Prowler SS', class: 'muscle', price: 46000,
    blurb: 'Low roof, slit windows and a small-block V8. Sharper than it looks.',
    shape: body('coupe', 4.831, 1.921, 1.334, 2.84, 0.348, { baked: 'camaro', frontAxle: 1.479, rearAxle: -1.361, track: 1.598, cabinFront: 0.69, cabinRear: -1.44, windshield: 0.95, fastback: 0.9, belt: 0.96, hood: 0.9, nose: 0.62, deck: 0.96, tail: 0.94, roofWidth: 0.58, frontTaper: 0.14, style: { front: 'intake', rear: 'split', exhaust: 1, doors: 2, louvres: false, spoiler: 2, skirts: false, diffuser: false } }),
    spec: { mass: 1690, frontWeight: 0.54, cgHeight: 0.5, powerKw: 339, torqueNm: 617, curve: 'v8', idleRpm: 650, redline: 6600, gears: [4.03, 2.36, 1.53, 1.15, 0.85, 0.67], finalDrive: 3.73, shiftTime: 0.2, drive: 'RWD', topSpeed: 290, mu: 1.1, brakeG: 1.08, steer: 0.6, downforce: 0.6, roll: 1.0, drift: 0.8, tc: 0.45 },
    audio: eng(8, 'V', 'na', 650, 6600),
    traffic: { weight: 2, districts: { residential: 1.2, industrial: 1.3, highway: 1.3 }, paints: [YELLOW, RED, BLACK, WHITE, 0x1b6fd6, GREY, ORANGE], customChance: 0.2 },
  }),

  // ================= German saloons and coupés, old and new =================
  car({
    id: 'r3classic', make: 'AMW', model: 'R3 Sport ’95', class: 'classic', price: 38000,
    blurb: 'A boxy 90s sports coupé with a straight six that loves revs. Light, balanced, a drifter’s favourite.',
    shape: body('coupe', 4.433, 1.724, 1.354, 2.719, 0.318, { baked: 'm3e36', frontAxle: 1.46, rearAxle: -1.259, track: 1.433, cabinFront: 0.915, cabinRear: -1.415, windshield: 0.75, fastback: 0.6, hood: 0.86, nose: 0.68, deck: 0.94, tail: 0.92, belt: 0.92, squareness: 0.2, roofWidth: 0.7, frontTaper: 0.08, rearTaper: 0.03, style: { front: 'kidney', head: 'quad', rear: 'split', doors: 2, exhaust: 1, brightTrim: false, splitter: true, kidney: 0.8 } }),
    spec: { mass: 1460, frontWeight: 0.51, cgHeight: 0.5, powerKw: 236, torqueNm: 350, curve: 'na', idleRpm: 800, redline: 7600, gears: MAN6, finalDrive: 3.15, shiftTime: 0.25, drive: 'RWD', topSpeed: 250, mu: 1.02, brakeG: 0.98, steer: 0.62, downforce: 0.3, roll: 1.15, drift: 0.95, tc: 0.3 },
    audio: eng(6, 'I', 'na', 800, 7600),
    traffic: { weight: 1, districts: { residential: 1.3, industrial: 1.6, beach: 0.8 }, paints: [0x1f3e8a, RED, BLACK, SILVER, 0x2a5236, YELLOW, WHITE], customChance: 0.35 },
  }),
  car({
    id: 'r3csl', make: 'AMW', model: 'R3 Coupé ’03', class: 'classic', price: 52000,
    blurb: 'The early-2000s icon: flared arches, a power-dome hood and an 8,000 rpm straight six.',
    shape: body('coupe', 4.492, 1.782, 1.386, 2.744, 0.334, { baked: 'm3e46', frontAxle: 1.489, rearAxle: -1.255, track: 1.486, model: 'e46', wheel: { style: 9, rimR: 0.2286, width: 0.255, color: 0xb8bcc2 }, cabinFront: 0.5, cabinRear: -1.72, windshield: 0.82, fastback: 0.72, hood: 0.88, nose: 0.66, deck: 0.94, tail: 0.92, belt: 0.92, squareness: 0.25, roofWidth: 0.66, flare: 0.04, scoop: true, style: { front: 'kidney', head: 'slim', rear: 'split', doors: 2, exhaust: 2, brightTrim: false, splitter: true, kidney: 1 } }),
    spec: { mass: 1570, frontWeight: 0.51, cgHeight: 0.5, powerKw: 252, torqueNm: 365, curve: 'naHigh', idleRpm: 850, redline: 8000, gears: MAN6, finalDrive: 3.62, shiftTime: 0.2, drive: 'RWD', topSpeed: 250, mu: 1.08, brakeG: 1.02, steer: 0.62, downforce: 0.35, roll: 1.05, drift: 0.9, tc: 0.3 },
    audio: eng(6, 'I', 'na', 850, 8000),
    traffic: { weight: 0.8, districts: { residential: 1.2, industrial: 1.4, beach: 1.1 }, paints: [0x2f4f8f, SILVER, BLACK, 0x9c1b1b, 0x2a2d33, WHITE, 0x355e3b], customChance: 0.35 },
  }),
  car({
    id: 'r5', make: 'AMW', model: 'R5 ’01', class: 'classic', price: 45000,
    blurb: 'A V8 sports saloon in a business suit. Understated, fast, and happy to go sideways.',
    shape: body('sedan', 4.784, 1.814, 1.435, 2.841, 0.334, { baked: 'e39', frontAxle: 1.537, rearAxle: -1.304, track: 1.512, cabinFront: 1.04, cabinRear: -1.49, windshield: 0.78, fastback: 0.6, belt: 0.95, squareness: 0.22, frontTaper: 0.1, rearTaper: 0.05, roofWidth: 0.72, style: { front: 'kidney', head: 'quad', rear: 'split', brightTrim: true, exhaust: 2, kidney: 0.9 } }),
    spec: { mass: 1795, frontWeight: 0.53, cgHeight: 0.52, powerKw: 294, torqueNm: 500, curve: 'v8', idleRpm: 700, redline: 7000, gears: MAN6, finalDrive: 3.15, shiftTime: 0.24, drive: 'RWD', topSpeed: 270, mu: 1.03, brakeG: 0.98, steer: 0.58, downforce: 0.3, roll: 1.2, drift: 0.85, tc: 0.35 },
    audio: eng(8, 'V', 'na', 700, 7000),
    traffic: { weight: 0.8, districts: { residential: 1.2, downtown: 1.1 }, paints: [BLACK, SILVER, 0x2b3a5c, 0x3a3d40, 0x4e1e24, WHITE], customChance: 0.25 },
  }),
  car({
    id: 'r1m', make: 'AMW', model: 'R1 Coupé', class: 'sports', price: 58000,
    blurb: 'The small one with the big arches: a short wheelbase, a twin-turbo six, a manual box and rear drive.',
    shape: body('coupe', 4.38, 1.803, 1.42, 2.66, 0.347, { baked: 'm1', track: 1.52, wheel: { style: 9, rimR: 0.2413, width: 0.265, color: 0x9a9da3 },
      style: { front: 'kidney', head: 'slim', rear: 'split', brightTrim: false, exhaust: 2, kidney: 1.1, diffuser: true } }),
    spec: { mass: 1495, frontWeight: 0.52, cgHeight: 0.49, powerKw: 250, torqueNm: 500, curve: 'turbo', idleRpm: 750, redline: 7000, gears: MAN6, finalDrive: 3.15, shiftTime: 0.2, drive: 'RWD', topSpeed: 250, mu: 1.12, brakeG: 1.08, steer: 0.63, downforce: 0.45, roll: 1.0, drift: 0.9, tc: 0.4 },
    audio: eng(6, 'I', 'twin-turbo', 750, 7000),
    traffic: { weight: 0.9, districts: { downtown: 1.3, marina: 1.4, beach: 1.4 }, paints: [0xd9531e, WHITE, BLACK, 0x2a2d33, 0x1f5fbf, 0xb31b1b], customChance: 0.2 },
  }),
  car({
    id: 'a340', make: 'AMW', model: '340xi', class: 'executive', price: 62000,
    blurb: 'The everyday executive express: turbo straight six, all-wheel drive and quick on any road.',
    shape: body('sedan', 4.71, 1.83, 1.44, 2.85, 0.34, { baked: 'g20', tail: 0.97, deck: 1.0, nose: 0.76, hood: 0.93, belt: 0.99, cabinFront: 1.005, cabinRear: -1.505, windshield: 0.88, fastback: 0.7, style: { front: 'kidney', head: 'slim', rear: 'split', brightTrim: false, exhaust: 2, kidney: 1.2 } }),
    spec: { mass: 1745, frontWeight: 0.52, cgHeight: 0.5, powerKw: 285, torqueNm: 500, curve: 'turbo', idleRpm: 700, redline: 7000, gears: [5.25, 3.36, 2.17, 1.72, 1.32, 1.0, 0.82, 0.64], finalDrive: 2.81, shiftTime: 0.15, drive: 'AWD', frontShare: 0.35, topSpeed: 250, mu: 1.06, brakeG: 1.02, steer: 0.6, downforce: 0.4, roll: 1.1, drift: 0.5, tc: 0.65 },
    audio: eng(6, 'I', 'turbo', 700, 7000),
    traffic: { weight: 3, districts: { downtown: 1.4, marina: 1.3, residential: 1.1 }, paints: [...LUXURY, 0x1d4fa0, 0xe8e8ea], customChance: 0.08 },
  }),
  car({
    id: 'r3comp', make: 'AMW', model: 'R3 Competition', class: 'sports', price: 88000,
    blurb: 'Tall kidneys, wide arches and a twin-turbo six. Rear drive, and it does not apologise.',
    shape: body('sedan', 4.794, 1.903, 1.418, 2.857, 0.34, { baked: 'g80', frontAxle: 1.537, rearAxle: -1.32, track: 1.62, tail: 0.97, deck: 1.0, nose: 0.76, hood: 0.94, belt: 1.0, cabinFront: 0.55, cabinRear: -1.84, windshield: 0.95, fastback: 0.62, flare: 0.05, scoop: true,
      model: 'g80', wheel: { style: 9, rimR: 0.2413, width: 0.28, color: 0x45484e },
      style: { front: 'kidney', head: 'slim', rear: 'split', brightTrim: false, exhaust: 2, kidney: 2.4, splitter: true, diffuser: true, spoiler: 2 } }),
    spec: { mass: 1730, frontWeight: 0.52, cgHeight: 0.5, powerKw: 375, torqueNm: 650, curve: 'turbo', idleRpm: 750, redline: 7200, gears: AT8, finalDrive: 3.15, shiftTime: 0.12, drive: 'RWD', topSpeed: 290, mu: 1.15, brakeG: 1.1, steer: 0.6, downforce: 0.6, roll: 0.95, drift: 0.85, tc: 0.45 },
    audio: eng(6, 'I', 'twin-turbo', 750, 7200),
    traffic: { weight: 0.8, districts: { downtown: 1.4, marina: 1.5, beach: 1.3 }, paints: [0x7fae2a, 0x1f5fbf, BLACK, WHITE, GREY, 0xd9531e, 0x2a6b5a], customChance: 0.2 },
  }),

  // ================= luxury and SUVs =================
  car({
    id: 'xr5', make: 'AMW', model: 'XR5', class: 'suv', price: 72000,
    blurb: 'A big, plush, fast family SUV with a turbo six and the badge the neighbours notice.',
    shape: body('suv', 4.935, 2.0, 1.745, 2.99, 0.379, { baked: 'x5', frontAxle: 1.592, rearAxle: -1.4, track: 1.673, sill: 0.45, tail: 1.17, deck: 1.2, nose: 0.98, hood: 1.14, belt: 1.2, cabinFront: 1.16, cabinRear: -2.24, windshield: 0.72, fastback: 0.25, style: { front: 'kidney', head: 'slim', rear: 'vertical', brightTrim: true, exhaust: 2, kidney: 2.2, rails: true } }),
    spec: { mass: 2260, frontWeight: 0.52, cgHeight: 0.7, powerKw: 280, torqueNm: 520, curve: 'turbo', idleRpm: 650, redline: 6500, gears: AT8, finalDrive: 3.15, shiftTime: 0.2, drive: 'AWD', frontShare: 0.4, topSpeed: 250, mu: 1.0, brakeG: 0.98, steer: 0.57, downforce: 0.3, roll: 1.7, drift: 0.3, tc: 0.9 },
    audio: eng(6, 'I', 'turbo', 650, 6500),
    traffic: { weight: 4, districts: { residential: 1.3, marina: 1.6, beach: 1.3 }, paints: LUXURY, customChance: 0.05 },
  }),
  car({
    id: 'imperator', make: 'Sternhaus', model: 'Imperator S', class: 'luxury', price: 125000,
    blurb: 'The flagship limousine: a whisper-quiet twin-turbo V8, a cabin like a lounge, presence for days.',
    shape: body('sedan', 5.25, 1.903, 1.514, 3.124, 0.365, { baked: 'w222', frontAxle: 1.71, rearAxle: -1.414, track: 1.57, cabinFront: 1.19, cabinRear: -1.64, windshield: 1.0, fastback: 0.82, hood: 1.0, nose: 0.8, belt: 1.04, deck: 1.05, tail: 1.0, style: { front: 'chrome', head: 'slim', rear: 'split', brightTrim: true, exhaust: 2 } }),
    spec: { mass: 2200, frontWeight: 0.52, cgHeight: 0.56, powerKw: 370, torqueNm: 700, curve: 'turbo', idleRpm: 600, redline: 6200, gears: [5.35, 3.24, 2.25, 1.64, 1.21, 1.0, 0.86, 0.72, 0.6], finalDrive: 2.65, shiftTime: 0.2, drive: 'AWD', frontShare: 0.45, topSpeed: 250, mu: 1.02, brakeG: 1.0, steer: 0.6, downforce: 0.3, roll: 1.4, drift: 0.3, tc: 0.9 },
    audio: eng(8, 'V', 'twin-turbo', 600, 6200),
    traffic: { weight: 1.2, districts: { beach: 2.5, marina: 3, downtown: 2, industrial: 0.3 }, paints: LUXURY, customChance: 0.03 },
  }),
  car({
    id: 'rsavant', make: 'Aurion', model: 'RS Avant', class: 'executive', price: 118000,
    blurb: 'A family estate with a 600-horsepower twin-turbo V8 and all-wheel drive. The ultimate sleeper.',
    shape: body('sedan', 4.995, 1.954, 1.46, 2.936, 0.367, { baked: 'rs6', frontAxle: 1.548, rearAxle: -1.388, track: 1.641, nose: 0.76, hood: 0.94, belt: 1.0, cabinFront: 1.145, cabinRear: -2.25, windshield: 0.9, fastback: 0.35, deck: 1.12, tail: 1.08, flare: 0.05, style: { front: 'single', head: 'slim', rear: 'bar', brightTrim: false, exhaust: 1, rails: true, splitter: true, diffuser: true } }),
    spec: { mass: 2075, frontWeight: 0.57, cgHeight: 0.55, powerKw: 441, torqueNm: 800, curve: 'turbo', idleRpm: 650, redline: 6800, gears: [4.71, 3.14, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], finalDrive: 3.2, shiftTime: 0.14, drive: 'AWD', frontShare: 0.4, topSpeed: 305, mu: 1.12, brakeG: 1.1, steer: 0.58, downforce: 0.5, roll: 1.05, drift: 0.45, tc: 0.6 },
    audio: eng(8, 'V', 'twin-turbo', 650, 6800),
    traffic: { weight: 0.5, districts: { marina: 2, beach: 1.6, downtown: 1.4 }, paints: [0x8a8f96, BLACK, 0x14532d, WHITE, 0x1d3f8f, 0x5d6d7e], customChance: 0.1 },
  }),
  car({
    id: 'sierra', make: 'Kessler', model: 'Sierra Turbo', class: 'suv', price: 145000,
    blurb: 'A sports car on stilts: twin-turbo V8, air suspension and a light bar across the tail.',
    shape: body('suv', 4.942, 1.985, 1.595, 2.899, 0.378, { baked: 'cayenne', frontAxle: 1.453, rearAxle: -1.446, track: 1.656, cabinFront: 1.165, cabinRear: -2.1, windshield: 0.78, fastback: 0.45, hood: 1.06, nose: 0.9, belt: 1.13, deck: 1.12, tail: 1.08, roofWidth: 0.74, squareness: 0.27, style: { front: 'intake', head: 'slim', rear: 'bar', brightTrim: false, exhaust: 2, rails: false, louvres: false, skirts: false, diffuser: false, spoiler: 2, splitter: false } }),
    spec: { mass: 2200, frontWeight: 0.54, cgHeight: 0.66, powerKw: 404, torqueNm: 770, curve: 'turbo', idleRpm: 650, redline: 6800, gears: AT8, finalDrive: 3.2, shiftTime: 0.15, drive: 'AWD', frontShare: 0.4, topSpeed: 286, mu: 1.06, brakeG: 1.05, steer: 0.58, downforce: 0.4, roll: 1.35, drift: 0.4, tc: 0.75 },
    audio: eng(8, 'V', 'twin-turbo', 650, 6800),
    traffic: { weight: 1, districts: { marina: 3, beach: 2, downtown: 1.4, industrial: 0.3 }, paints: LUXURY, customChance: 0.05 },
  }),
  car({
    id: 'sovereign', make: 'Ashcombe', model: 'Sovereign', class: 'luxury', price: 160000,
    blurb: 'A slab-sided, flat-roofed luxury off-roader. Floats over everything; arrives like royalty.',
    shape: body('suv', 4.972, 1.963, 1.909, 2.887, 0.412, { baked: 'rangerover', frontAxle: 1.607, rearAxle: -1.28, track: 1.633, cabinFront: 1.175, cabinRear: -2.32, windshield: 0.62, fastback: 0.15, hood: 1.2, nose: 1.06, belt: 1.22, deck: 1.2, tail: 1.18, roofWidth: 0.86, squareness: 0.14, frontTaper: 0.06, rearTaper: 0.03, style: { front: 'mesh', head: 'slim', rear: 'vertical', brightTrim: true, exhaust: 1, rails: false } }),
    spec: { mass: 2585, frontWeight: 0.51, cgHeight: 0.74, powerKw: 390, torqueNm: 750, curve: 'turbo', idleRpm: 650, redline: 6500, gears: AT8, finalDrive: 3.3, shiftTime: 0.2, drive: 'AWD', frontShare: 0.5, topSpeed: 250, mu: 1.0, brakeG: 0.95, steer: 0.56, downforce: 0.2, roll: 1.8, drift: 0.25, tc: 0.9 },
    audio: eng(8, 'V', 'twin-turbo', 650, 6500),
    traffic: { weight: 1.2, districts: { marina: 3, beach: 2.2, downtown: 1.5 }, paints: [...LUXURY, 0x3c4a3e, 0xc9c2b4], customChance: 0.03 },
  }),
  car({
    id: 'regent', make: 'Montclair', model: 'Regent', class: 'luxury', price: 98000,
    blurb: 'Full-size American luxury: a towering chrome grille, a big V8 and room for the whole entourage.',
    shape: body('suv', 5.382, 2.058, 1.972, 3.067, 0.419, { baked: 'escalade', frontAxle: 1.7, rearAxle: -1.367, track: 1.724, cabinFront: 1.14, cabinRear: -2.5, windshield: 0.6, fastback: 0.12, hood: 1.34, nose: 1.25, belt: 1.32, deck: 1.26, tail: 1.24, roofWidth: 0.86, squareness: 0.13, frontTaper: 0.05, rearTaper: 0.03, style: { front: 'bar', head: 'slim', rear: 'vertical', brightTrim: true, exhaust: 1, rails: true } }),
    spec: { mass: 2650, frontWeight: 0.52, cgHeight: 0.78, powerKw: 313, torqueNm: 624, curve: 'v8', idleRpm: 600, redline: 5800, gears: AT10, finalDrive: 3.23, shiftTime: 0.22, drive: 'AWD', frontShare: 0.4, topSpeed: 210, mu: 0.95, brakeG: 0.88, steer: 0.54, downforce: 0.2, roll: 2.0, drift: 0.3, tc: 0.9 },
    audio: eng(8, 'V', 'na', 600, 5800),
    traffic: { weight: 1.5, districts: { marina: 2, beach: 2, downtown: 2 }, paints: [BLACK, BLACK, WHITE, 0x2a2d33, SILVER, 0x1c2433], customChance: 0.08 },
  }),

  // ================= sports cars =================
  car({
    id: 'gtrs', make: 'Kessler', model: '9R GT RS', class: 'sports', price: 245000,
    blurb: 'A rear-engined track weapon with a 9,000 rpm flat six and a wing taller than some cars.',
    shape: body('coupe', 4.572, 1.905, 1.32, 2.461, 0.361, { baked: 'gt3rs', frontAxle: 1.247, rearAxle: -1.214, track: 1.597, cabinFront: 1.135, cabinRear: -1.385, windshield: 0.78, fastback: 1.35, hood: 0.78, nose: 0.6, deck: 0.98, tail: 0.92, belt: 0.86, frontTaper: 0.3, rearTaper: 0.14, roofWidth: 0.6, flare: 0.06, style: { front: 'intake', head: 'round', rear: 'bar', doors: 2, exhaust: 3, spoiler: 5, louvres: false, skirts: true, splitter: true, diffuser: true } }),
    spec: { mass: 1450, frontWeight: 0.39, cgHeight: 0.45, powerKw: 386, torqueNm: 465, curve: 'naHigh', idleRpm: 950, redline: 9000, gears: [3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84], finalDrive: 4.47, shiftTime: 0.1, drive: 'RWD', topSpeed: 296, mu: 1.3, brakeG: 1.3, steer: 0.62, downforce: 2.2, roll: 0.7, drift: 0.6, tc: 0.5 },
    audio: eng(6, 'flat', 'na', 950, 9000),
    traffic: { weight: 0.25, districts: { beach: 2, marina: 2 }, paints: [WHITE, 0x4a8f2a, 0xc4122e, 0x1b6fd6, BLACK, 0xff9f1c, GREY], customChance: 0.1 },
  }),
  car({
    id: 'vela', make: 'Corvane', model: 'Vela Z', class: 'sports', price: 85000,
    blurb: 'An American mid-engined V8 supercar for sports-car money. Sharp nose, big intakes, loud.',
    shape: body('mid', 4.63, 1.924, 1.229, 2.72, 0.348, { baked: 'c8', frontAxle: 1.279, rearAxle: -1.441, track: 1.604, cabinFront: 1.165, cabinRear: -1.55, windshield: 1.0, fastback: 1.05, nose: 0.52, hood: 0.8, deck: 0.98, tail: 0.92, style: { front: 'intake', head: 'slim', rear: 'split', exhaust: 2, spoiler: 2, louvres: true } }),
    spec: { mass: 1655, frontWeight: 0.4, cgHeight: 0.45, powerKw: 369, torqueNm: 637, curve: 'v8', idleRpm: 700, redline: 6500, gears: [2.91, 1.76, 1.22, 0.97, 0.81, 0.67, 0.56, 0.45], finalDrive: 5.17, shiftTime: 0.1, drive: 'RWD', topSpeed: 312, mu: 1.2, brakeG: 1.2, steer: 0.6, downforce: 1.2, roll: 0.85, drift: 0.7, tc: 0.5 },
    audio: eng(8, 'V', 'na', 700, 6500),
    traffic: { weight: 0.35, districts: { beach: 2, marina: 1.8, highway: 1.3 }, paints: [RED, YELLOW, WHITE, BLACK, 0x1b6fd6, ORANGE, 0x8a8f96], customChance: 0.12 },
  }),
  car({
    id: 'raiden', make: 'Nakara', model: 'Raiden GT', class: 'sports', price: 115000,
    blurb: 'Twin turbos, all-wheel drive and quad round tail lights. A supercar slayer from Japan.',
    shape: body('coupe', 4.69, 1.896, 1.37, 2.767, 0.357, { baked: 'gtr', frontAxle: 1.414, rearAxle: -1.353, track: 1.592, cabinFront: 0.905, cabinRear: -1.455, windshield: 0.95, fastback: 1.0, hood: 0.9, nose: 0.7, deck: 0.98, tail: 0.96, belt: 0.95, roofWidth: 0.62, flare: 0.04, squareness: 0.26, style: { front: 'mesh', head: 'slim', rear: 'round', doors: 2, exhaust: 2, spoiler: 3, splitter: true, diffuser: true } }),
    spec: { mass: 1750, frontWeight: 0.54, cgHeight: 0.5, powerKw: 419, torqueNm: 632, curve: 'turbo', idleRpm: 800, redline: 7000, gears: [4.06, 2.3, 1.59, 1.25, 1.0, 0.8], finalDrive: 3.7, shiftTime: 0.08, drive: 'AWD', frontShare: 0.3, topSpeed: 315, mu: 1.18, brakeG: 1.15, steer: 0.6, downforce: 1.0, roll: 0.95, drift: 0.5, tc: 0.55 },
    audio: eng(6, 'V', 'twin-turbo', 800, 7000),
    traffic: { weight: 0.35, districts: { downtown: 1.6, industrial: 1.3, highway: 1.4 }, paints: [0xc7c9cc, WHITE, BLACK, 0x1e3f8a, 0x9a1418, 0x3d4a52, ORANGE], customChance: 0.3 },
  }),

  // ================= supercars =================
  // the default car keeps the original tuned balance (54 % front) that its drift feel was built on
  car({
    id: 'saetta', make: 'Veloce', model: 'Saetta RS', class: 'super', price: 340000,
    blurb: 'A rear-drive, track-bred V10 wedge. Loud, light and happy to go sideways.',
    shape: body('mid', 4.567, 1.965, 1.168, 2.666, 0.343, { baked: 'huracan', frontAxle: 1.193, rearAxle: -1.473, track: 1.65, fastback: 1.2, windshield: 0.95, cabinFront: 1.125, cabinRear: -1.7, frontTaper: 0.2 }),
    spec: { mass: 1380, frontWeight: 0.54, cgHeight: 0.48, powerKw: 470, torqueNm: 565, curve: 'naHigh', idleRpm: 1000, redline: 8500, gears: [3.35, 2.35, 1.78, 1.40, 1.13, 0.94, 0.79], finalDrive: 3.45, shiftTime: 0.12, drive: 'RWD', topSpeed: 310, mu: 1.18, brakeG: 1.15, steer: 0.62, downforce: 1.3, roll: 0.8, drift: 0.75, tc: 0.55 },
    audio: eng(10, 'V', 'na', 1000, 8500),
    traffic: { weight: 0.4, districts: { beach: 3, marina: 2.5, downtown: 1.5, industrial: 0.2 }, paints: [PINK, ...EXOTIC] },
  }),
  car({
    id: 'furia', make: 'Corsini', model: '480 Furia', class: 'super', price: 290000,
    blurb: 'Italian twin-turbo V8 drama: flowing flanks, twin round tail lamps and instant throttle.',
    shape: body('mid', 4.605, 1.965, 1.186, 2.651, 0.344, { baked: 'pista', frontAxle: 1.148, rearAxle: -1.503, track: 1.653, cabinFront: 1.085, cabinRear: -1.6, windshield: 1.0, fastback: 1.1, nose: 0.55, hood: 0.8, deck: 0.96, tail: 0.94, frontTaper: 0.28, rearTaper: 0.12, squareness: 0.36, style: { front: 'intake', head: 'slim', rear: 'round', exhaust: 2, spoiler: 2, louvres: true } }),
    spec: { mass: 1475, frontWeight: 0.41, cgHeight: 0.45, powerKw: 492, torqueNm: 760, curve: 'turbo', idleRpm: 1000, redline: 8000, gears: [3.08, 2.19, 1.63, 1.29, 1.03, 0.84, 0.69], finalDrive: 4.44, shiftTime: 0.08, drive: 'RWD', topSpeed: 330, mu: 1.22, brakeG: 1.2, steer: 0.6, downforce: 1.4, roll: 0.8, drift: 0.8, tc: 0.5 },
    audio: eng(8, 'V', 'twin-turbo', 1000, 8000),
    traffic: { weight: 0.25, districts: { beach: 3, marina: 2.5, downtown: 1.4 }, paints: [0xc8102e, 0xc8102e, YELLOW, WHITE, BLACK, 0x1b3f8b, GREY] },
  }),
  car({
    id: 'spectre', make: 'Marlowe', model: '720 Spectre', class: 'super', price: 310000,
    blurb: 'A carbon-tubbed British missile with hollowed-out headlights and 720 horsepower.',
    shape: body('mid', 4.543, 1.929, 1.221, 2.671, 0.353, { baked: 'm720', frontAxle: 1.21, rearAxle: -1.461, track: 1.593, cabinFront: 1.17, cabinRear: -1.45, windshield: 1.05, fastback: 1.25, nose: 0.5, hood: 0.76, deck: 0.94, tail: 0.92, roofWidth: 0.55, frontTaper: 0.26, style: { front: 'intake', head: 'slim', rear: 'bar', exhaust: 3, spoiler: 3, louvres: false } }),
    spec: { mass: 1420, frontWeight: 0.42, cgHeight: 0.44, powerKw: 530, torqueNm: 770, curve: 'turbo', idleRpm: 950, redline: 8100, gears: [3.98, 2.61, 1.91, 1.48, 1.16, 0.91, 0.69], finalDrive: 3.31, shiftTime: 0.07, drive: 'RWD', topSpeed: 341, mu: 1.24, brakeG: 1.25, steer: 0.6, downforce: 1.6, roll: 0.75, drift: 0.7, tc: 0.55 },
    audio: eng(8, 'V', 'twin-turbo', 950, 8100),
    traffic: { weight: 0.2, districts: { beach: 3, marina: 2.5, downtown: 1.4 }, paints: [ORANGE, 0x2f6fd6, WHITE, BLACK, 0x9aa0a6, LIME, 0x6b1d2a] },
  }),

  // ================= hypercars =================
  car({
    id: 'jarl', make: 'Kvist', model: 'Jarl', class: 'hyper', price: 2800000,
    blurb: 'A Swedish hypercar with a nine-speed gearbox, a giant wing and about 1,300 horsepower.',
    shape: body('mid', 4.61, 2.03, 1.21, 2.7, 0.355, { baked: 'jesko', frontAxle: 1.325, rearAxle: -1.375, track: 1.68, model: 'jesko', wheel: { style: 8, rimR: 0.2667, width: 0.32, color: 0x22252a }, cabinFront: 1.0, cabinRear: -1.0, windshield: 1.05, fastback: 1.2, nose: 0.48, hood: 0.78, deck: 0.98, tail: 0.98, roofWidth: 0.52, frontTaper: 0.24, rearTaper: 0.08, flare: 0.05, style: { front: 'intake', head: 'slim', rear: 'bar', exhaust: 3, spoiler: 5, louvres: true } }),
    spec: { mass: 1420, frontWeight: 0.42, cgHeight: 0.42, powerKw: 955, torqueNm: 1000, curve: 'turbo', idleRpm: 1000, redline: 8500, gears: [3.0, 2.4, 1.95, 1.6, 1.35, 1.15, 0.98, 0.84, 0.72], finalDrive: 3.3, shiftTime: 0.05, drive: 'RWD', topSpeed: 410, mu: 1.3, brakeG: 1.35, steer: 0.6, downforce: 2.5, roll: 0.7, drift: 0.6, tc: 0.6 },
    audio: eng(8, 'V', 'twin-turbo', 1000, 8500),
    traffic: { weight: 0.04, districts: { beach: 3, marina: 3 }, paints: [WHITE, 0x2a2d33, 0xff6a00, 0x1d6fd8, 0xd9d9d9] },
  }),
  car({
    id: 'ager', make: 'Kvist', model: 'Ager R', class: 'hyper', price: 2400000,
    blurb: 'The record-breaker: compact, wide, twin-turbo V8, built to go absurdly fast in a straight line.',
    shape: body('mid', 4.293, 1.992, 1.132, 2.646, 0.345, { baked: 'agera', frontAxle: 1.269, rearAxle: -1.377, track: 1.642, cabinFront: 1.045, cabinRear: -1.32, windshield: 1.0, fastback: 1.0, nose: 0.46, hood: 0.72, deck: 0.92, tail: 0.92, roofWidth: 0.5, frontTaper: 0.2, rearTaper: 0.06, style: { front: 'intake', head: 'slim', rear: 'round', exhaust: 3, spoiler: 4, louvres: true } }),
    spec: { mass: 1395, frontWeight: 0.44, cgHeight: 0.42, powerKw: 865, torqueNm: 1280, curve: 'turbo', idleRpm: 1000, redline: 8250, gears: [2.7, 1.9, 1.45, 1.15, 0.95, 0.8, 0.66], finalDrive: 3.3, shiftTime: 0.06, drive: 'RWD', topSpeed: 447, mu: 1.25, brakeG: 1.3, steer: 0.6, downforce: 1.8, roll: 0.75, drift: 0.65, tc: 0.75 },
    audio: eng(8, 'V', 'twin-turbo', 1000, 8250),
    traffic: { weight: 0.04, districts: { beach: 3, marina: 3 }, paints: [0xff6a00, WHITE, BLACK, 0x1d3f8f, 0xc0c0c0] },
  }),
  car({
    id: 'cirrus', make: 'Bellacourt', model: 'Cirrus', class: 'hyper', price: 3200000,
    blurb: 'Sixteen cylinders, four turbos, 1,500 horsepower and a two-tone body with a sweeping side curve.',
    shape: body('mid', 4.544, 2.035, 1.214, 2.712, 0.347, { baked: 'chiron', frontAxle: 1.333, rearAxle: -1.379, track: 1.719, cabinFront: 0.92, cabinRear: -1.4, windshield: 0.98, fastback: 1.0, nose: 0.56, hood: 0.84, deck: 1.0, tail: 0.98, roofWidth: 0.56, frontTaper: 0.3, rearTaper: 0.12, squareness: 0.38, style: { front: 'chrome', head: 'quad', rear: 'bar', exhaust: 3, spoiler: 3, louvres: false, brightTrim: true } }),
    spec: { mass: 1995, frontWeight: 0.43, cgHeight: 0.45, powerKw: 1103, torqueNm: 1600, curve: 'turbo', idleRpm: 900, redline: 6700, gears: [3.13, 2.14, 1.6, 1.26, 1.0, 0.8, 0.65], finalDrive: 2.5, shiftTime: 0.07, drive: 'AWD', frontShare: 0.4, topSpeed: 420, mu: 1.22, brakeG: 1.25, steer: 0.58, downforce: 1.5, roll: 0.8, drift: 0.35, tc: 0.7 },
    audio: eng(16, 'W', 'quad-turbo', 900, 6700),
    traffic: { weight: 0.04, districts: { beach: 3, marina: 3, downtown: 1.5 }, paints: [0x1c3f94, BLACK, 0x8a1020, WHITE, 0x5d6d7e] },
  }),

  // ================= utility =================
  car({
    id: 'bison', make: 'Halvorsen', model: 'Bison 150', class: 'utility', price: 55000,
    blurb: 'America’s best-selling pickup: crew cab, twin-turbo V6, a bed full of anything.',
    shape: body('suv', 5.908, 2.141, 2.06, 3.743, 0.443, { baked: 'raptor', frontAxle: 2.042, rearAxle: -1.701, track: 1.901, cabinFront: 1.195, cabinRear: -1.2, windshield: 0.62, fastback: 0.08, hood: 1.34, nose: 1.24, belt: 1.32, deck: 1.32, tail: 1.3, roofWidth: 0.84, squareness: 0.12, frontTaper: 0.05, rearTaper: 0.02, sill: 0.5, bed: 1.68, style: { front: 'bar', head: 'slim', rear: 'vertical', brightTrim: true, exhaust: 1, rails: false } }),
    spec: { mass: 2250, frontWeight: 0.57, cgHeight: 0.78, powerKw: 298, torqueNm: 678, curve: 'turbo', idleRpm: 650, redline: 6000, gears: AT10, finalDrive: 3.55, shiftTime: 0.2, drive: 'RWD', topSpeed: 180, mu: 0.95, brakeG: 0.85, steer: 0.55, downforce: 0.2, roll: 2.0, drift: 0.55, tc: 0.6 },
    audio: eng(6, 'V', 'twin-turbo', 650, 6000),
    traffic: { weight: 5, districts: { industrial: 3, residential: 1.3, highway: 1.4, beach: 0.6 }, paints: [WHITE, BLACK, SILVER, RED, 0x1d3f8f, GREY, 0x6b2a1a, 0x2e4a33], customChance: 0.1 },
  }),
  car({
    id: 'porter', make: 'Halvorsen', model: 'Porter Van', class: 'utility', price: 42000,
    blurb: 'A tall, long work van. Ladders on the roof, tools in the back, surprisingly tidy to drive.',
    shape: body('suv', 6.711, 2.09, 2.8, 4.383, 0.395, { baked: 'sprinter', frontAxle: 2.359, rearAxle: -2.024, track: 1.773, cabinFront: 2.35, cabinRear: -3.31, windshield: 0.9, fastback: 0.06, hood: 1.18, nose: 0.98, belt: 1.24, deck: 1.24, tail: 1.2, roofWidth: 0.92, squareness: 0.1, frontTaper: 0.12, rearTaper: 0.02, sill: 0.42, panel: 0.07, style: { front: 'chrome', head: 'slim', rear: 'vertical', brightTrim: false, exhaust: 1, rails: true, doors: 2 } }),
    spec: { mass: 2300, frontWeight: 0.55, cgHeight: 0.9, powerKw: 125, torqueNm: 405, curve: 'turbo', idleRpm: 750, redline: 4500, gears: AT10, finalDrive: 3.73, shiftTime: 0.25, drive: 'RWD', topSpeed: 160, mu: 0.92, brakeG: 0.8, steer: 0.55, downforce: 0.1, roll: 2.2, drift: 0.4, tc: 0.85 },
    audio: eng(4, 'I', 'turbo', 750, 4500),
    traffic: { weight: 4, districts: { industrial: 3, downtown: 1.5, residential: 0.8, beach: 0.5 }, paints: [WHITE, WHITE, WHITE, SILVER, 0x1d3f8f, RED, GREY], customChance: 0 },
  }),

  // ================= electric =================
  car({
    id: 'sigma', make: 'Volta', model: 'Sigma Tri', class: 'electric', price: 92000,
    blurb: 'A smooth, silent tri-motor sedan that gets to 60 faster than almost anything with a fuel tank.',
    shape: body('sedan', 5.021, 1.984, 1.459, 2.986, 0.355, { baked: 'plaid', frontAxle: 1.554, rearAxle: -1.432, track: 1.698, belt: 0.98, cabinFront: 1.335, cabinRear: -1.685, windshield: 1.1, fastback: 1.0, hood: 0.86, nose: 0.7, deck: 1.0, tail: 0.98, roofWidth: 0.66, frontTaper: 0.28, squareness: 0.34, style: { front: 'blank', head: 'slim', rear: 'bar', brightTrim: false, exhaust: 0, spoiler: 2 } }),
    spec: { mass: 2160, frontWeight: 0.49, cgHeight: 0.45, powerKw: 760, torqueNm: 1420, curve: 'electric', idleRpm: 0, redline: 20000, gears: [1], finalDrive: 8.0, shiftTime: 0, drive: 'AWD', frontShare: 0.45, topSpeed: 322, mu: 1.12, brakeG: 1.08, steer: 0.58, downforce: 0.4, roll: 1.0, drift: 0.35, tc: 0.8 },
    audio: ev(20000),
    traffic: { weight: 2.5, districts: { downtown: 1.6, marina: 1.3, residential: 1.1 }, paints: [WHITE, BLACK, 0x8a8f96, 0x1d3f8f, 0xb31b1b, SILVER], customChance: 0.05 },
  }),
  car({
    id: 'pulse', make: 'Hanseo', model: 'Pulse 5 N', class: 'electric', price: 67000,
    blurb: 'A pixel-lit electric hot hatch with fake gearshifts, a drift mode and a lot of attitude.',
    shape: body('hatch', 4.715, 1.94, 1.585, 3.0, 0.363, { baked: 'ioniq5n', frontAxle: 1.4675, rearAxle: -1.5325, track: 1.645, model: 'ioniq5n', wheel: { style: 5, rimR: 0.2667, width: 0.29, color: 0x2b2d31 }, cabinFront: 0.85, cabinRear: -2.2, windshield: 0.9, fastback: 0.4, hood: 1.0, nose: 0.8, belt: 1.03, deck: 1.06, tail: 1.04, squareness: 0.18, frontTaper: 0.1, rearTaper: 0.03, flare: 0.04, style: { front: 'blank', head: 'strip', rear: 'bar', exhaust: 0, spoiler: 2, splitter: true, diffuser: true, skirts: true } }),
    spec: { mass: 2200, frontWeight: 0.52, cgHeight: 0.52, powerKw: 478, torqueNm: 770, curve: 'electric', idleRpm: 0, redline: 21000, gears: [1], finalDrive: 10.6, shiftTime: 0, drive: 'AWD', frontShare: 0.4, topSpeed: 260, mu: 1.1, brakeG: 1.08, steer: 0.6, downforce: 0.5, roll: 1.05, drift: 0.75, tc: 0.5 },
    audio: ev(21000),
    traffic: { weight: 0.8, districts: { downtown: 1.5, residential: 1.1 }, paints: [0x6f8fa8, WHITE, BLACK, 0x9aa0a6, YELLOW, 0x3a4f2a], customChance: 0.1 },
  }),
];
