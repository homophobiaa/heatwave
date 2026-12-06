import { RIM_STYLES as WHEEL_STYLES } from './Wheel';

/**
 * Visual modifications a car is built with. For part fields, 0 is the shape's stock part, so an
 * empty object is a stock car; the tuning garage writes these and rebuilds the car.
 */
export interface CarMods {
  /** 0 stock, 1 none, 2 lip, 3 ducktail, 4 wing, 5 GT wing, 6 swan-neck wing */
  spoiler: number;
  /** 0 stock, 1 sport lip, 2 race splitter */
  frontBumper: number;
  /** 0 stock, 1 sport valance, 2 race diffuser */
  rearBumper: number;
  /** 0 stock, 1 side skirts, 2 none */
  skirts: number;
  /** 0 stock, 1 twin round, 2 quad, 3 large centre, 4 side exit */
  exhaust: number;
  /** rim design (index into RIM_STYLES) */
  rim: number;
  /** rim colour (index into RIM_COLORS) */
  rimColor: number;
  /** window tint 0 (light) .. 1 (limo) */
  tint: number;
  /** headlight colour: 0 warm white, 1 xenon, 2 yellow */
  headlights: number;
  /** paint finish (index into FINISHES) */
  finish: number;
  /** brake caliper colour (index into CALIPER_COLORS) */
  caliper: number;
  /** body lowered by this many metres (visual ride height; also lowers the centre of gravity) */
  drop: number;
  /** secondary colour for liveries (index into PAINTS) */
  second: number;
  /** livery design (index into LIVERIES) */
  livery: number;
  /** carbon fibre panels (index into CARBON) */
  carbon: number;
  /** larger rims in the same tyre diameter: 0 stock, +1, +2, +3 inches */
  rimSize: number;
  /** tyre width: 0 stock, 1 +20 mm, 2 +40 mm */
  wheelWidth: number;
  /** wheel offset: 0 stock, 1 flush (+15 mm), 2 poke (+30 mm) */
  wheelOffset: number;
  /** negative camber: 0 none, 1 mild, 2 track, 3 stance */
  camber: number;
  /** tyre sidewall: 0 plain, 1 raised white letters, 2 whitewall */
  sidewall: number;
  /** underglow colour (index into UNDERGLOW; 0 off) */
  underglow: number;
  /** smoked tail lights */
  smoked: number;
  /** cabin colours (index into INTERIORS; 0 the car's own) */
  interior: number;
  /** dive planes on the front corners */
  canards: number;
  /** 0 none, 1 bolt-on arch flares, 2 widebody */
  flares: number;
  /** add-on parts material (index into AERO_MATS: stock, carbon, gloss black, body colour) */
  aeroMat: number;
  /** exhaust tip finish (index into TIP_FINISHES) */
  tips: number;
}

export const STOCK_MODS: CarMods = { spoiler: 0, frontBumper: 0, rearBumper: 0, skirts: 0, exhaust: 0, rim: 0, rimColor: 0, tint: 0.35, headlights: 0, finish: 0, caliper: 0, drop: 0, second: 10, livery: 0, carbon: 0, rimSize: 0, wheelWidth: 0, wheelOffset: 0, camber: 0, sidewall: 0, underglow: 0, smoked: 0, interior: 0, canards: 0, flares: 0, aeroMat: 0, tips: 0 };

export const withStock = (m?: Partial<CarMods>): CarMods => ({ ...STOCK_MODS, ...(m ?? {}) });

/** rim choices in the garage: 0 is the car's own stock design */
export const RIM_STYLES = ['Stock', ...WHEEL_STYLES.map((s) => s.name)];
export const RIM_COLORS: { name: string; c: number }[] = [
  { name: 'Silver', c: 0xc4c9cf }, { name: 'Gunmetal', c: 0x50545a }, { name: 'Gloss black', c: 0x1b1c1f },
  { name: 'Gold', c: 0xc9a24a }, { name: 'White', c: 0xeeeeee }, { name: 'Bronze', c: 0x8a5a2b }, { name: 'Neon pink', c: 0xff4f9b },
];
export const CALIPER_COLORS: { name: string; c: number }[] = [
  { name: 'Yellow', c: 0xffcc00 }, { name: 'Red', c: 0xd8202a }, { name: 'Black', c: 0x18191b }, { name: 'Blue', c: 0x2a6cff },
  { name: 'Lime', c: 0x9be22c }, { name: 'Orange', c: 0xff7a1a }, { name: 'Silver', c: 0xb9bec4 },
];
/** paint finishes: physical material settings over the paint colour */
export const FINISHES: { name: string; metalness: number; roughness: number; clearcoat: number; iridescence?: number; chrome?: boolean }[] = [
  { name: 'Gloss', metalness: 0.55, roughness: 0.28, clearcoat: 1 },
  { name: 'Metallic', metalness: 0.9, roughness: 0.32, clearcoat: 1 },
  { name: 'Pearlescent', metalness: 0.6, roughness: 0.25, clearcoat: 1, iridescence: 0.9 },
  { name: 'Satin', metalness: 0.4, roughness: 0.5, clearcoat: 0.3 },
  { name: 'Matte', metalness: 0.1, roughness: 0.8, clearcoat: 0 },
  { name: 'Chrome', metalness: 1, roughness: 0.06, clearcoat: 1, chrome: true },
];
export const PAINTS: { name: string; c: number }[] = [
  { name: 'Heatwave pink', c: 0xff2d7a }, { name: 'Biscayne teal', c: 0x2ee6d6 }, { name: 'Sunset orange', c: 0xff7b29 },
  { name: 'Lemon', c: 0xffd23f }, { name: 'Palm green', c: 0x3fae5a }, { name: 'Ocean blue', c: 0x1f6fff },
  { name: 'Ultraviolet', c: 0x7a3cff }, { name: 'Flamingo', c: 0xff8fb8 }, { name: 'Mint', c: 0x9be8c8 },
  { name: 'Cream', c: 0xf2e6c8 }, { name: 'Pure white', c: 0xf4f4f2 }, { name: 'Silver', c: 0xb9bec4 },
  { name: 'Gunmetal', c: 0x4a4e55 }, { name: 'Midnight', c: 0x14161c }, { name: 'Race red', c: 0xd11a2a }, { name: 'Royal purple', c: 0x5b2a86 },
];

/** camber angle (rad) per level: none, mild, track, stance */
export const CAMBER = [0, 0.026, 0.052, 0.105];
export const UNDERGLOW: { name: string; c: number }[] = [
  { name: 'Off', c: 0 }, { name: 'Hot pink', c: 0xff2d9a }, { name: 'Teal', c: 0x22f0e0 }, { name: 'Ultraviolet', c: 0x8a4dff },
  { name: 'Sunset', c: 0xff7a22 }, { name: 'Ice white', c: 0xd8ecff }, { name: 'Lime', c: 0x8cff3a },
];
/** cabin colours: seats and the dash and door trim */
export const INTERIORS: { name: string; seat: number; dash: number }[] = [
  { name: 'Stock', seat: -1, dash: -1 }, { name: 'Black leather', seat: 0x1c1c1f, dash: 0x151517 }, { name: 'Tan leather', seat: 0x8a5a34, dash: 0x2a221c },
  { name: 'Oxblood', seat: 0x5e1418, dash: 0x1a1517 }, { name: 'Cream', seat: 0xcfc3a6, dash: 0x3a342c }, { name: 'Blue alcantara', seat: 0x22345c, dash: 0x16181f },
  { name: 'Heatwave', seat: 0xc81f63, dash: 0x141216 },
];
