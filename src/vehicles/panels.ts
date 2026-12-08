import type * as THREE from 'three';

/** every panel a car can open: bonnet, boot lid, the doors (R = the driver's side, +X; 2 = the rear pair), and the two halves of a van's cargo doors */
export type PanelName = 'hood' | 'trunk' | 'doorR' | 'doorL' | 'doorR2' | 'doorL2' | 'trunkR' | 'trunkL';
/** the layers a body is drawn in, each with its own material */
export const LAYERS = ['body', 'glass', 'trim', 'chrome', 'lights'] as const;
export type LayerName = (typeof LAYERS)[number];
export type Layered = Record<LayerName, THREE.BufferGeometry>;
