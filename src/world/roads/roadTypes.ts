export type RoadKind =
  | 'local' | 'street' | 'oceandrive' | 'avenue' | 'boulevard' | 'highway' | 'ramp' | 'bridge' | 'bridge1';

export interface KindSpec {
  lanes: number; // lanes per direction
  laneW: number;
  median: number; // painted / planted median width
  shoulder: number;
  sidewalk: number;
  speed: number; // traffic cruise speed m/s
  barrier: boolean;
  medianPalms: boolean;
  lampSpacing: number;
}

export const KINDS: Record<RoadKind, KindSpec> = {
  local: { lanes: 1, laneW: 3.5, median: 0, shoulder: 1.3, sidewalk: 2.6, speed: 11, barrier: false, medianPalms: false, lampSpacing: 46 },
  street: { lanes: 1, laneW: 3.6, median: 0, shoulder: 1.6, sidewalk: 3.6, speed: 13, barrier: false, medianPalms: false, lampSpacing: 38 },
  oceandrive: { lanes: 1, laneW: 3.7, median: 0, shoulder: 2.6, sidewalk: 5.5, speed: 12, barrier: false, medianPalms: false, lampSpacing: 32 },
  avenue: { lanes: 2, laneW: 3.5, median: 0, shoulder: 1.0, sidewalk: 4.5, speed: 15, barrier: false, medianPalms: false, lampSpacing: 36 },
  boulevard: { lanes: 3, laneW: 3.5, median: 4.0, shoulder: 0.8, sidewalk: 5.0, speed: 17, barrier: false, medianPalms: true, lampSpacing: 36 },
  highway: { lanes: 3, laneW: 3.7, median: 1.2, shoulder: 2.4, sidewalk: 0, speed: 27, barrier: true, medianPalms: false, lampSpacing: 60 },
  ramp: { lanes: 1, laneW: 3.8, median: 0, shoulder: 1.6, sidewalk: 0, speed: 17, barrier: true, medianPalms: false, lampSpacing: 50 },
  bridge: { lanes: 2, laneW: 3.6, median: 0.6, shoulder: 1.2, sidewalk: 2.2, speed: 20, barrier: true, medianPalms: false, lampSpacing: 40 },
  bridge1: { lanes: 1, laneW: 3.6, median: 0, shoulder: 1.2, sidewalk: 2.0, speed: 14, barrier: true, medianPalms: false, lampSpacing: 34 },
};

export function halfWidthOf(kind: RoadKind) {
  const k = KINDS[kind];
  return k.lanes * k.laneW + k.median / 2 + k.shoulder;
}

export interface RoadPoint {
  x: number; z: number; h: number; s: number;
  tx: number; tz: number; // unit tangent
}

export interface RoadNode {
  id: number; x: number; z: number; h: number;
  edges: number[];
  trim: number;
  signal: boolean;
  hull: { x: number; z: number }[] | null;
}

export interface RoadEdge {
  id: number; a: number; b: number;
  kind: RoadKind; name: string;
  ctrl: [number, number][];
  arch: number;
  pts: RoadPoint[];
  length: number;
  halfW: number;
  elevated: boolean;
}
