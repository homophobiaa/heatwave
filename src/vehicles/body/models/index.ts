import type { BodyDef } from '../Body';
import type { Kit } from '../Kit';
import type { PanelSpec } from '../panels';
import { G80 } from './g80';
import { E46 } from './e46';
import { IONIQ5N } from './ioniq5n';
import { JESKO } from './jesko';

/** an authored car: its body surface and the features built on it */
export interface AuthoredModel {
  body: BodyDef;
  /** derived settings that need the body (window outlines from the belt and roof lines) */
  setup?(k: Kit): void;
  /** lights, grilles, intakes, seams, mirrors, aero; hi = near detail */
  build(k: Kit, hi: boolean): void;
  /** opening hood, trunk and doors, and what is under them */
  panels?: PanelSpec;
  /** builds its own stock and garage aero (generated bodies) */
  ownAero?: boolean;
  /** where the dashboard's front edge sits (default: just behind the door hinge) */
  dashZ?: number;
}

export const MODELS: Record<string, AuthoredModel> = { g80: G80, e46: E46, ioniq5n: IONIQ5N, jesko: JESKO };
