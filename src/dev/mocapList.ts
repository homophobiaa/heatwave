/**
 * Motion-capture cuts imported into the animation library by `anims.build()` (src/dev/animImport.ts).
 * Frames are the source file's own (CMU 120 fps, 100STYLE 60 fps). Sources and licences:
 * docs/ASSET_CREDITS.md. The BVH files live in scripts/.cache/mocap/ (kept out of Git).
 */
export interface MocapCut {
  name: string;
  file: string;
  start: number;
  end: number;
  /** a cycle: its ends are blended together and its step speed is measured */
  loop?: boolean;
  /** which frame faces +Z: 'mean' (loops), 'end', a frame index (at 30 fps), default the first */
  face?: 'mean' | 'end' | number;
  /** extra turn (rad) after facing */
  turn?: number;
  /** swap left and right */
  mirror?: boolean;
  /** search start..end for the best single cycle this long (frames at 30 fps) */
  period?: [number, number];
  /** for the search: travel direction relative to the facing (rad; 0 forward, PI back, PI/2 to the left) */
  travel?: number;
}
export interface MocapSource {
  skeleton: 'cmu' | 'style';
  /** reference (T-pose) frame, or -1 for the BVH rest pose */
  ref: number;
  cuts: MocapCut[];
}

const PI = Math.PI;
/** clips once imported and since dropped from the library (`anims.build` removes them) */
export const RETIRED = new Set([
  'Walk_Old_Loop', // 100STYLE "Old": a hunched shuffle at 0.2 m/s, a caricature next to the real elderly bodies
  'Walk_Wiggle_Loop', // 100STYLE "WiggleHips": the hands held out in front the whole way
]);

export const MOCAP: MocapSource[] = [
  {
    skeleton: 'cmu', ref: 0, cuts: [
      { name: 'GetUp_Front', file: 'cmu/140_01.bvh', start: 150, end: 660, face: 'end' },
      { name: 'GetUp_Back', file: 'cmu/140_09.bvh', start: 150, end: 640, face: 'end' },
      { name: 'GetUp_Side', file: 'cmu/140_04.bvh', start: 150, end: 880, face: 'end' },
      { name: 'Fall_Front', file: 'cmu/90_16.bvh', start: 250, end: 640 },
      { name: 'Fall_Back', file: 'cmu/90_18.bvh', start: 0, end: 330 },
      { name: 'Stumble', file: 'cmu/91_59.bvh', start: 0, end: 312 },
    ],
  },
  {
    skeleton: 'style', ref: -1, cuts: [
      { name: 'Walk_Bwd_Loop', file: '100style/Neutral_BW.bvh', start: 380, end: 8235, loop: true, period: [26, 42], travel: PI },
      { name: 'Run_Bwd_Loop', file: '100style/Neutral_BR.bvh', start: 338, end: 5481, loop: true, period: [16, 28], travel: PI },
      { name: 'Strafe_L_Loop', file: '100style/Neutral_SW.bvh', start: 354, end: 5730, loop: true, period: [26, 44], travel: PI / 2, mirror: true },
      { name: 'Strafe_R_Loop', file: '100style/Neutral_SW.bvh', start: 354, end: 5730, loop: true, period: [26, 44], travel: -PI / 2 },
      { name: 'Run_Strafe_L_Loop', file: '100style/Neutral_SR.bvh', start: 340, end: 3066, loop: true, period: [16, 28], travel: PI / 2, mirror: true },
      { name: 'Run_Strafe_R_Loop', file: '100style/Neutral_SR.bvh', start: 340, end: 3066, loop: true, period: [16, 28], travel: -PI / 2 },
      { name: 'Walk_Fwd_Mocap_Loop', file: '100style/Neutral_FW.bvh', start: 327, end: 7445, loop: true, period: [26, 42], travel: 0 },
      { name: 'Idle_Mocap_Loop', file: '100style/Neutral_ID.bvh', start: 655, end: 1555, loop: true, period: [90, 150], travel: 0 },
      // walk styles for townspeople (Human.walkStyle): forward walk cycles from 100STYLE
      { name: 'Walk_Proud_Loop', file: '100style/Proud_FW.bvh', start: 497, end: 6181, loop: true, period: [26, 44], travel: 0 },
      { name: 'Walk_Strut_Loop', file: '100style/Strutting_FW.bvh', start: 508, end: 8453, loop: true, period: [26, 46], travel: 0 },
      { name: 'Walk_Heavy_Loop', file: '100style/Heavyset_FW.bvh', start: 566, end: 7086, loop: true, period: [28, 48], travel: 0 },
      { name: 'Walk_Pockets_Loop', file: '100style/HandsInPockets_FW.bvh', start: 421, end: 6936, loop: true, period: [26, 44], travel: 0 },
      { name: 'Walk_Phone_Loop', file: '100style/OnPhoneLeft_FW.bvh', start: 411, end: 6955, loop: true, period: [26, 44], travel: 0 },
    ],
  },
];
