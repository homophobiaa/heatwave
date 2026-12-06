import { SHAPES } from './CarModel';
import type { VehicleDef } from './VehicleDef';

// common factory paint sets
const SILVER = 0xc7c9cc, WHITE = 0xf2f2f2, BLACK = 0x101114, GREY = 0x8a8f96, DARK = 0x2a2d33;
const BLUE = 0x1d3f8f, RED = 0xb31b1b, GREEN = 0x0f5c4c, BEIGE = 0xd9c7a1, WINE = 0x5a1a2a;
const EVERYDAY = [SILVER, WHITE, BLACK, GREY, DARK, BLUE, RED, BEIGE, WINE, GREEN];

/** The roster. Fictional makes and models, each modelled on a real car's proportions and figures. */
export const ROSTER: VehicleDef[] = [
  {
    id: 'saetta', make: 'Veloce', model: 'Saetta RS', class: 'super', price: 340000,
    blurb: 'A rear-drive, track-bred V10 wedge. Loud, light and happy to go sideways.',
    shape: SHAPES.supercar,
    spec: {
      mass: 1380, frontWeight: 0.47, cgHeight: 0.48, powerKw: 470, torqueNm: 565, curve: 'naHigh', idleRpm: 1000, redline: 8500,
      gears: [3.35, 2.35, 1.78, 1.40, 1.13, 0.94, 0.79], finalDrive: 3.45, shiftTime: 0.12, drive: 'RWD',
      topSpeed: 310, mu: 1.2, brakeG: 1.15, steer: 0.62, downforce: 1.3, roll: 0.8, drift: 0.75, tc: 0.55,
    },
    audio: { cylinders: 10, layout: 'V', aspiration: 'na', idleRpm: 1000, redline: 8500, electric: false },
    traffic: { weight: 0.4, districts: { beach: 3, marina: 2.5, downtown: 1.5, industrial: 0.2 }, paints: [0xff2d7a, 0xffd23f, 0x3cff9a, 0xff7a1a, WHITE, BLACK, 0x2b6fb8] },
  },
  {
    id: 'meridian', make: 'Kaida', model: 'Meridian', class: 'economy', price: 26000,
    blurb: 'The midsize sedan everyone in Leonida has driven at least once. Front drive, CVT-smooth, unbreakable.',
    shape: SHAPES.sedan,
    spec: {
      mass: 1450, frontWeight: 0.61, cgHeight: 0.56, powerKw: 140, torqueNm: 245, curve: 'na', idleRpm: 750, redline: 6500,
      gears: [3.5, 2.05, 1.4, 1.03, 0.81, 0.66], finalDrive: 3.9, shiftTime: 0.28, drive: 'FWD',
      topSpeed: 210, mu: 0.98, brakeG: 0.95, steer: 0.6, downforce: 0.3, roll: 1.4, drift: 0.25, tc: 0.85,
    },
    audio: { cylinders: 4, layout: 'I', aspiration: 'na', idleRpm: 750, redline: 6500, electric: false },
    traffic: { weight: 12, districts: { residential: 1.4, downtown: 1.1, beach: 0.8 }, paints: EVERYDAY, customChance: 0.04 },
  },
  {
    id: 'cordillera', make: 'Aldren', model: 'Cordillera', class: 'suv', price: 58000,
    blurb: 'A tall, comfortable seven-seat SUV with a twin-turbo V6 and all-wheel drive.',
    shape: SHAPES.suv,
    spec: {
      mass: 2150, frontWeight: 0.55, cgHeight: 0.72, powerKw: 250, torqueNm: 500, curve: 'turbo', idleRpm: 700, redline: 6200,
      gears: [4.7, 3.14, 2.11, 1.67, 1.29, 1.0, 0.84, 0.67], finalDrive: 3.15, shiftTime: 0.24, drive: 'AWD', frontShare: 0.4,
      topSpeed: 240, mu: 1.0, brakeG: 0.98, steer: 0.58, downforce: 0.3, roll: 1.8, drift: 0.3, tc: 0.9,
    },
    audio: { cylinders: 6, layout: 'V', aspiration: 'twin-turbo', idleRpm: 700, redline: 6200, electric: false },
    traffic: { weight: 6, districts: { residential: 1.3, marina: 1.2 }, paints: EVERYDAY, customChance: 0.05 },
  },
  {
    id: 'civetta', make: 'Brandt', model: 'Civetta GTI', class: 'economy', price: 34000,
    blurb: 'A turbocharged hot hatch: front drive, a short throw and a tail that tucks in when you lift.',
    shape: SHAPES.compact,
    spec: {
      mass: 1390, frontWeight: 0.62, cgHeight: 0.53, powerKw: 180, torqueNm: 370, curve: 'turbo', idleRpm: 800, redline: 6800,
      gears: [3.56, 2.53, 1.68, 1.14, 0.86, 0.69, 0.56], finalDrive: 4.1, shiftTime: 0.15, drive: 'FWD',
      topSpeed: 250, mu: 1.06, brakeG: 1.02, steer: 0.62, downforce: 0.4, roll: 1.15, drift: 0.35, tc: 0.7,
    },
    audio: { cylinders: 4, layout: 'I', aspiration: 'turbo', idleRpm: 800, redline: 6800, electric: false },
    traffic: { weight: 8, districts: { downtown: 1.3, residential: 1.1 }, paints: [...EVERYDAY, 0xffd23f, 0x2b6fb8], customChance: 0.12 },
  },
  {
    id: 'stallion', make: 'Halvorsen', model: 'Stallion GT', class: 'muscle', price: 48000,
    blurb: 'Five litres of naturally aspirated V8 and a live attitude. Built for burnouts.',
    shape: SHAPES.coupe,
    spec: {
      mass: 1720, frontWeight: 0.53, cgHeight: 0.52, powerKw: 336, torqueNm: 556, curve: 'v8', idleRpm: 700, redline: 7500,
      gears: [4.17, 2.34, 1.52, 1.14, 0.87, 0.69], finalDrive: 3.55, shiftTime: 0.2, drive: 'RWD',
      topSpeed: 250, mu: 1.08, brakeG: 1.02, steer: 0.6, downforce: 0.5, roll: 1.2, drift: 0.85, tc: 0.45,
    },
    audio: { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 700, redline: 7500, electric: false },
    traffic: { weight: 3, districts: { residential: 1.2, industrial: 1.4, highway: 1.3 }, paints: [RED, BLACK, WHITE, 0xffd23f, BLUE, GREY, 0xff7a1a], customChance: 0.2 },
  },
];
