/**
 * Visual modifications a car is built with. Every field's 0 is the shape's stock part, so an
 * empty object is a stock car; the tuning garage writes these and rebuilds the car.
 */
export interface CarMods {
  /** 0 stock, 1 none, 2 lip, 3 ducktail, 4 wing, 5 GT wing */
  spoiler: number;
  /** 0 stock, 1 sport lip, 2 race splitter */
  frontBumper: number;
  /** 0 stock, 1 sport valance, 2 race diffuser */
  rearBumper: number;
  /** 0 stock, 1 side skirts */
  skirts: number;
  /** 0 stock, 1 twin round, 2 quad, 3 large centre */
  exhaust: number;
  /** rim design, 0 = the shape's stock rim */
  rim: number;
  /** window tint 0 (clear) .. 1 (limo) */
  tint: number;
  /** headlight colour: 0 warm white, 1 xenon, 2 yellow */
  headlights: number;
}

export const STOCK_MODS: CarMods = { spoiler: 0, frontBumper: 0, rearBumper: 0, skirts: 0, exhaust: 0, rim: 0, tint: 0.35, headlights: 0 };

export const withStock = (m?: Partial<CarMods>): CarMods => ({ ...STOCK_MODS, ...(m ?? {}) });
