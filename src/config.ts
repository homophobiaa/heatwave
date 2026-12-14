/**
 * Central tuning values. Everything that needs iteration lives here.
 */
export const PHYSICS_HZ = 120;

export const CAR_CONFIG = {
  mass: 1480,
  inertia: 2350,
  cgToFront: 1.22,
  cgToRear: 1.43,
  cgHeight: 0.5,
  track: 1.64,
  wheelRadius: 0.35,
  rideHeight: 0.0,
  halfLength: 2.27,
  halfWidth: 0.99,

  // engine
  idleRpm: 950,
  redline: 7900,
  revLimiter: 8100,
  maxTorque: 600, // Nm at the torque peak
  maxPower: 430, // kW: torque above the power peak is limited to power / engine speed
  torqueLow: 0.62, // share of peak torque at idle
  torquePeakRpm: 5600,
  gears: [3.35, 2.35, 1.78, 1.40, 1.13, 0.94, 0.79],
  reverseGear: 3.1,
  finalDrive: 3.45,
  drivetrainEff: 0.86,
  driveFront: 0, // share of drive torque at the front axle (0 RWD, 1 FWD)
  shiftUpRpm: 7500,
  shiftDownRpm: 3400,
  shiftTime: 0.16,

  // resistance
  drag: 0.36,
  rolling: 11,

  // suspension: a spring and damper at each wheel carries the body (heave, pitch, roll)
  axleF: 1.3, // z of the front and rear axles in the car's frame (m)
  axleR: -1.35,
  rollGain: 1, // how far the body leans under cornering, braking and acceleration
  suspFreq: 2.0, // body bounce frequency on its springs (Hz): ~1.3 soft SUV .. 2.3 stiff sports car
  suspZeta: 0.45, // damping ratio (0.3 floaty .. 0.6 tied down)
  suspBump: 0.1, // wheel travel above the resting ride height before the bump stop (m)
  bumpStop: 14, // bump-stop rate as a multiple of the spring rate
  bumpDamp: 0.75, // damping on compression and on rebound, as multiples of the damping ratio's figure
  reboundDamp: 1.5,
  dampKnee: 0.25, // compression damping is linear up to this wheel speed (m/s), then
  dampHigh: 0.3, // continues at this fraction of the slope (blow-off), so sharp bumps don't kick the body
  droopSlack: 0.035, // a wheel this far past full droop still touches the road, unloaded (tyre and bushing give)
  leanSag: 0.6, // pitch and roll from weight transfer lift an axle at most this fraction of the static sag
  // a tyre rolls up an edge (curb, bridge joint) at base + perSpeed x speed m/s; the damper sees at most damp m/s of it
  tyreClimb: { base: 0.8, perSpeed: 0.45, damp: 1.5, max: 2.6 },
  bumpMax: 1.6, // most a bump stop pushes one corner (per unit of the car's mass, in g): the tyre gives first

  // brakes
  brakeForce: 15500,
  handbrakeForce: 6000,
  engineBrake: 0.0,

  // tyres
  mu: 1.18,
  frontPeakSlip: 0.12,
  rearPeakSlip: 0.14,
  slideFalloff: 0.24, // grip lost past peak (0..1)
  handbrakeRearGrip: 0.5,
  powerOversteer: 0.32, // how much longitudinal load eats rear lateral grip
  lowSpeedBlend: 4.5, // m/s under which kinematic steering blends in
  steerBiteSpeed: 1.2, // m/s by which a turned front tyre pushes sideways in full: standing still it only scrubs, so steering alone cannot turn the car

  // steering
  maxSteerLow: 0.62,
  steerSpeedFalloff: 0.062,
  steerRate: 3.2, // rad/s towards target (keyboard)
  steerReturnRate: 5.0,
  steerRateFalloff: 0.028, // steering speed reduction per m/s
  tractionControl: 0.6, // 0 = off, 1 = no excess power at speed
  downforce: 1.1, // N per (m/s)^2
  highSpeedYawDamp: 0.012,
  yawLimitGrip: 1.3, // max non-drift yaw rate = mu*g*this/speed
  stabilityAssist: 0.55, // extra rear grip when sliding unintentionally
  counterSteerAssist: 0.9,
  yawDamping: 0.9,
  driftSustain: 0.14,
  driftBlendIn: 4, // per second: how fast the drift assists take over once a slide is committed
  driftBlendOut: 1.5, // per second: how gradually normal stability assists return after a drift
  loadSensitivity: 0.7, // tyre grip grows with load^this (1 = linear); lower = milder weight-transfer effects
  brakeBias: 0.75, // share of braking done by the front tyres (uses their cornering grip)
  driftThrottleHold: 0.15, // how much throttle cancels the self-straightening in a deliberate drift (0..1)
  driftLimitStiffness: 3.5, // how hard rotation past driftMaxAngle is resisted
  driftMaxAngle: 0.7, // rad of body slip (~40 deg) before a deliberate drift starts resisting further rotation
  powerBrakeRearGrip: 0.3, // rear lateral grip while throttle + brake spin the rear wheels
  powerBrakeYaw: 1.9, // rad/s the tail swings at full lock during a low-speed power-brake
  powerBrakeSpinUp: 1.3, // s for a power-brake to build up from a gentle swing to full donut speed
  donutBuild: 1.1, // a donut held past the spin-up rotates up to this much faster (1 = twice as fast)
  donutBuildTime: 5, // s after the spin-up for a held donut to reach that extra speed
  powerBrakeCreep: 2.2, // m/s forward creep at full lock during a power-brake
  powerBrakePivotSpeed: 9, // m/s above which the power-brake is pure tyre physics (no pivot assist)

  offroadGrip: 0.72,
  sandGrip: 0.55,
  sandDrag: 3.0,
};

/** Night lighting on the ground: street lamp pools and the player's headlights. */
/** turn signals on the driven car: they latch on a held turn at low speed and cancel when the wheel comes back */
export const INDICATOR_CONFIG = {
  /** steering angle (rad) that counts as a turn, and the time it must be held (s) */
  steer: 0.22, hold: 0.35,
  /** above this speed (m/s) a turn is just a bend in the road */
  maxSpeed: 13,
  /** wheel straighter than this (rad) for this long (s) cancels */
  release: 0.05, releaseTime: 0.7,
  /** flashes per second */
  rate: 1.5,
  /** above this speed (m/s) open doors, bonnet and boot shut themselves */
  panelShutSpeed: 5,
};

export const NIGHT_LIGHT = {
  lampPool: 22, // how strongly a street lamp lights the ground under it (multiplies the ground's own brightness)
  lampPoolSize: 34, // m across the pool decal (falloff reaches zero at its edge)
  lampHeight: 8, // m, sets the falloff shape (cos^3 law)
  // simple beam (Low/Medium): narrow soft cone aimed slightly down
  headlightIntensity: 1400, // candela-ish (decay 2 = inverse square)
  headlightRange: 110, // m
  headlightAngle: 0.32, // rad half-angle of the beam
  headlightPenumbra: 0.75, // soft beam edge
  headlightAim: 45, // m ahead where the beam centre meets the road
  // shaped low beam (High/Ultra): projected beam pattern with headlight shadows
  beamIntensity: 2600,
  beamAngle: 0.55,
  beamShadowSize: 1024,
};

/**
 * Tyre smoke. Tyres heat up while their tread scrubs over the road and smoke harder the hotter
 * they are: a short slide gives wisps, a held burnout or donut builds a thick lingering cloud.
 */
export const TYRE_SMOKE = {
  amount: 1, // overall smoke multiplier (0 = off, 2 = very heavy); the pause menu sets this
  maxParticles: 1400,
  minSlip: 2.5, // m/s of tread scrub below which tyres do not smoke
  fullSlip: 10, // m/s of scrub for full burn
  heatUp: 0.33, // heat gained per second at full scrub (heat is 0..1): ~3 s to a full burnout
  coolDown: 0.45, // heat lost per second while gripping
  coldBurn: 0.18, // how much a cold tyre smokes relative to a fully hot one
  rate: 28, // puffs per second per rear wheel at full burn and amount 1
  life: [1.6, 3.4] as [number, number], // seconds a puff lives (hotter = longer)
  startSize: 0.5, // m, puff diameter at the tyre
  growSize: 3.8, // m the puff grows towards over its life
  rise: 0.45, // m/s buoyancy
  drag: 1.4, // how quickly puffs lose the car's speed
  inherit: 0.3, // share of the car's velocity a new puff keeps
  throwBack: 3.5, // m/s a spinning wheel throws smoke backwards
  wind: [0.55, 0, 0.25] as [number, number, number], // m/s drift
  opacity: 0.4,
  albedo: 0xe6e9ef, // smoke colour (lit by sun and sky)
  nightGlow: 0.22, // extra ambient on smoke after dark (city lights), so night burnouts stay visible
  lightTint: 0.45, // how much of the sun/sky colour the smoke takes on (0 = neutral grey light, 1 = full)
  dust: 0xb59f80, // colour of dust kicked up off-road
};

/** On-foot movement and jumping. */
export const FOOT_CONFIG = {
  walkSpeed: 1.5, // m/s: a real walking pace, inside the walk clip's range so the feet stay planted (2.4 slid; see DECISIONS)
  runSpeed: 6.8,
  aimSpeed: 2.2,
  jumpSpeed: 6.6, // m/s take-off; with the gravity below a ~0.9 m hop lasting ~0.5 s
  gravity: 24, // m/s^2 going up (real 9.8 feels floaty for a game character)
  fallGravity: 1.35, // multiplier on the way down and when stepping off ledges
  maxFall: 30,
  airControl: 3.5, // how quickly the jump can be steered in the air (ground is 12)
  runJumpBoost: 0.08, // extra forward push for a running jump
  coyoteTime: 0.1, // s after stepping off an edge in which a jump still works
  jumpBuffer: 0.15, // s a jump press is remembered before landing
  stepDown: 0.4, // m drop the walker sticks to without going airborne (kerbs, slopes)
  hardLanding: 9, // m/s impact above which landing costs a moment of control
  fallDown: 17, // m/s impact above which the player falls over (a drop of about 4.5 m)
  lieTime: 1.1, // s the player lies after a fall before getting up
  blastDown: 0.75, // share of an explosion's radius inside which it knocks the player over
  crouchSpeed: 1.5, // m/s sneaking
  crouchHeight: 1.15, // m: collision height while crouched (standing is 1.7)
  hopHeight: 0.75, // m: anything lower is jumped onto; higher (up to climbReach) is climbed
  climbReach: 1.7, // m above the feet a standing jump can climb onto (a car roof)
  grabReach: 1.25, // m above the feet a hand can catch an edge in mid-air
};

export const CAMERA_CONFIG = {
  modes: [
    { name: 'Standard', distance: 6.4, height: 1.95, lookHeight: 1.05 },
    { name: 'Far', distance: 9.5, height: 2.9, lookHeight: 1.2 },
    { name: 'Close', distance: 4.6, height: 1.45, lookHeight: 0.95 },
    { name: 'Bumper', distance: -0.4, height: 0.62, lookHeight: 0.62 },
    // first person from the driver's seat (placed from the car's own cabin, see FirstPerson.ts)
    { name: 'Cockpit', distance: 0, height: 0, lookHeight: 0 },
  ],
  /** vehicles longer than 2 x halfLength or taller than roof (m): metres further back per metre of extra half length
   *  and of extra roof, and how much higher the camera and its aim go per metre of extra roof */
  big: { halfLength: 2.6, roof: 1.9, back: 1.5, backPerRoof: 1.2, up: 0.75, look: 0.35 },
  baseFov: 62,
  maxFovBoost: 18,
  fovSpeedRef: 80,
  yawStiffness: 5.5,
  posStiffness: 14,
  driftLookFactor: 0.55,
  speedDistance: 0.024,
  accelPull: 0.35,
  shakeStart: 38,
  shakeAmount: 0.035,
  freeLookReturnDelay: 1.4,
  mouseSensitivity: 0.0026,
  /**
   * collision: the camera is a sphere of this radius (m) swept from the target out to where it
   * wants to be; a hit pulls it in at once, a clear path lets it back out at `release` (share of the
   * way per second, eased) so it never sits inside a wall and does not pop back out
   */
  sphere: { car: 0.4, foot: 0.28, release: 2.2 },
};

/** first-person views: in the driver's seat and on foot */
export const FP_CONFIG = {
  /** Keep the rear of a shoulder-held model clear of the eye and the character's back. */
  launcher: { side: 0.125, lower: 0.07, shoulderOut: 0.105, shoulderUp: 0.015 },
  /** eye above the driver's hip point, and how far back of it (m) */
  eyeUp: 0.7, eyeBack: 0.06,
  /** the driver looks this far down the road by default (rad) */
  tilt: 0.07,
  /** head thrown about by the car: m of head travel per m/s² (longitudinal, lateral), and its limit */
  headLong: 0.0045, headLat: 0.004, headMax: 0.07,
  /** spring of the neck (rad/s) and its damping ratio */
  neckFreq: 7, neckDamp: 0.55,
  /** free look limits in the car (rad) */
  lookYaw: 2.3, lookPitch: 0.9,
  fov: 70, footFov: 74, aimFov: 52,
  /** near clip plane in first person (m); third person keeps the default */
  near: 0.04,
  /** on foot: eye above the feet (m), walk bob height and sway (m) */
  footEye: 1.64, bob: 0.035, sway: 0.02,
  /** colours of the player's sleeves and hands */
  sleeve: 0x1f2a3d, skin: 0xb98463,
  /** rear-view mirror resolution per quality setting (0 off) and frames between refreshes */
  mirror: [null, { w: 224, h: 84, every: 2 }, { w: 448, h: 168, every: 1 }] as ({ w: number; h: number; every: number } | null)[],
  /** gauge refresh (Hz) */
  gaugeRate: 20,
  /** height above the wheel hub the eye looks through to find the instrument panel (m), and the gauge size on it */
  gaugeAim: 0.075,
  gaugeBakedScale: 0.8,
  /** cabins whose instrument display was measured: the gauges' centre (m) and lean (rad) */
  gaugeAt: { f40: { pos: [0.314, 0.74, 0.652], lean: 0.05 }, g63: { pos: [0.396, 1.31, 0.655], lean: 0.28 }, countach: { pos: [0.35, 0.745, 0.714], lean: 0.2 }, testarossa: { pos: [0.36, 0.764, 0.622], lean: 0.11 }, g80: { pos: [0.382, 0.945, 0.555], lean: 0 }, ioniq5n: { pos: [0.39, 0.985, 0.7], lean: 0 }, mustang: { pos: [0.372, 0.985, 0.474], lean: 0 }, rs6: { pos: [0.381, 0.955, 0.73], lean: 0.2 }, huracan: { pos: [0.366, 0.76, 0.618], lean: 0.42 }, charger: { pos: [0.386, 0.955, 0.598], lean: 0.32 }, raptor: { pos: [0.465, 1.49, 1.215], lean: 0 }, c8: { pos: [0.355, 0.83, 0.575], lean: 0.35 }, escalade: { pos: [0.455, 1.385, 0.865], lean: 0 }, camaro: { pos: [0.375, 0.9, 0.53], lean: 0.15 }, cayenne: { pos: [0.395, 1.105, 0.6], lean: 0 }, golf: { pos: [0.352, 0.95, 0.585], lean: 0.1 }, pista: { pos: [0.35, 0.765, 0.575], lean: 0.2 }, m720: { pos: [0.32, 0.8, 0.64], lean: 0.1 }, agera: { pos: [0.311, 0.765, 0.565], lean: 0.1 }, chiron: { pos: [0.39, 0.81, 0.79], lean: 0.3 }, rangerover: { pos: [0.423, 1.305, 0.73], lean: 0 }, camry: { pos: [0.352, 0.895, 0.8], lean: 0.5 }, w222: { pos: [0.365, 0.955, 0.722], lean: 0.1 }, e39: { pos: [0.378, 0.945, 0.675], lean: 0.1 }, plaid: { pos: [0.372, 0.955, 0.65], lean: 0 }, m3e46: { pos: [0.32, 0.932, 0.572], lean: 0.18 }, m3e36: { pos: [0.352, 0.925, 0.612], lean: 0.1 }, sprinter: { pos: [0.505, 1.52, 1.98], lean: 0.12 }, civic: { pos: [0.363, 0.878, 0.676], lean: 0.66 }, jetta: { pos: [0.34, 0.895, 0.736], lean: 0.17 } } as Record<string, { pos: [number, number, number]; lean: number }>,
};

export type WeaponId = 'pistol' | 'smg' | 'shotgun' | 'rpg';

/** Arcade weapons: hitscan, infinite reserve ammo, magazines with reloads. */
export const WEAPON_CONFIG: Record<WeaponId, {
  name: string; damage: number; pellets: number; rate: number; auto: boolean; mag: number; reload: number;
  spread: number; spreadPerShot: number; spreadMax: number; recoil: number; range: number; force: number; shake: number;
}> = {
  // rate = seconds between shots; spread in radians (cone half-angle)
  pistol: { name: 'Pistol', damage: 22, pellets: 1, rate: 0.16, auto: false, mag: 12, reload: 1.1, spread: 0.006, spreadPerShot: 0.018, spreadMax: 0.06, recoil: 0.035, range: 160, force: 4, shake: 0.18 },
  smg: { name: 'Micro SMG', damage: 11, pellets: 1, rate: 0.07, auto: true, mag: 30, reload: 1.5, spread: 0.014, spreadPerShot: 0.008, spreadMax: 0.07, recoil: 0.016, range: 130, force: 3, shake: 0.12 },
  shotgun: { name: 'Pump Shotgun', damage: 12, pellets: 9, rate: 0.85, auto: false, mag: 6, reload: 2.2, spread: 0.06, spreadPerShot: 0, spreadMax: 0.06, recoil: 0.09, range: 60, force: 3, shake: 0.45 },
  // fires a rocket (see ROCKET_CONFIG); damage is the extra hit on a car struck directly
  rpg: { name: 'Bazooka', damage: 200, pellets: 1, rate: 1.0, auto: false, mag: 1, reload: 2.3, spread: 0.003, spreadPerShot: 0, spreadMax: 0.003, recoil: 0.16, range: 320, force: 0, shake: 0.7 },
};

/** bazooka rockets: a short boost to full speed, a slight drop, then a blast on anything they touch */
export const ROCKET_CONFIG = {
  speed: 62, // m/s at full burn
  launch: 24, // m/s leaving the tube
  boost: 0.25, // seconds to full speed
  gravity: 1.6, // m/s² of drop (arcade: flies nearly straight)
  life: 5, // seconds before it detonates in the air
  radius: 11, // blast radius (m): wider than a car explosion
  carPush: 14, // m/s shove at the centre of the blast for cars knocked into motion
  pedForce: 13,
};

export const COMBAT_CONFIG = {
  carHealth: 100,
  burnTime: 2.6, // seconds a wrecked car burns before exploding
  explosionRadius: 9,
  explosionDamage: 120, // to other cars at the centre, falling off with distance
  pedKnockdown: 7, // seconds a hit pedestrian stays down
  panicRadius: 45, // gunfire scares people and drivers within this range
  panicTime: 10,
  aimFov: 50,
  aimDistance: 2.7,
  aimShoulder: 0.8,
};

/**
 * Unarmed fighting. Moves run from wind-up (until a) to the strike (at b, when the hit lands)
 * to recovery, as fractions of dur (seconds). Punches chain into a combo: jab, cross, uppercut.
 */
export const MELEE_CONFIG = {
  /** reach of a punch / a kick from the body's centre (m), and the half-angle of the hit (cos) */
  reach: 1.2, kickReach: 1.45, arc: 0.5,
  /** soft lock-on: a person within this range and cone of the attack is turned to */
  lockRange: 3.0, lockArc: 0.3,
  /** fastest the lunge closes the gap to a locked target (m/s) */
  closeSpeed: 4.5,
  /** held lock-on (right mouse / LT unarmed): range (m), cone (cos) of the pick, and camera zoom (0..1 of the aim zoom) */
  holdRange: 12, holdArc: 0.5, holdZoom: 0.5,
  /** the lock lets go after the person has been out of sight (behind a wall) this long (s) */
  holdLost: 0.4,
  /** next punch must start within this long after the last to continue the combo (s) */
  comboWindow: 0.55,
  /** seconds the fists stay up after a fight move */
  guardHold: 2.5,
  pedHealth: 100,
  /** how long a punched pedestrian stumbles back (s) */
  staggerTime: 0.5,
  /**
   * Men who are punched may fight back: chance per hit, how long they keep at it (s), their punch
   * (seconds, reach m, shove on the player m/s, pause between punches s) and closing speeds (m/s).
   */
  pedFight: { chance: 0.6, time: 14, attack: 0.55, reach: 1.15, force: 3.4, cooldown: 1.0, approach: 2.6, run: 4.6, giveUp: 25 },
  moves: {
    jab: { dur: 0.3, a: 0.3, b: 0.48, damage: 18, force: 2.2, lunge: 1.4, knock: false, kick: false },
    cross: { dur: 0.38, a: 0.34, b: 0.52, damage: 26, force: 2.8, lunge: 1.8, knock: false, kick: false },
    upper: { dur: 0.56, a: 0.4, b: 0.58, damage: 45, force: 5.5, lunge: 1.5, knock: true, kick: false },
    kick: { dur: 0.5, a: 0.28, b: 0.42, damage: 40, force: 7, lunge: 1.1, knock: true, kick: true },
  },
};
export type MeleeMove = keyof typeof MELEE_CONFIG.moves;

/**
 * Knocked-down people: the topple is a rod on its feet (gravity term 3g/2L for a 1.75 m body),
 * starting with a spin from the hit (rad/s), bouncing off the ground and settling; limbs go limp
 * at limpRate per second. jolt: the most spin a blow gives a body already lying.
 */
/**
 * Skinned bodies' falls (src/characters/Ragdoll.ts): Verlet points and constraints, then a get-up.
 * gravity m/s^2; damping per 1/120 s step; iterations of the constraints per step; friction: share
 * of a grounded point's slide lost per iteration; stillSpeed m/s below which the body counts as at
 * rest; settle s at rest before it may get up; maxTumble s cap on the simulation; getUpRate
 * playback speed of the get-up (the CMU takes are slow and careful); getUpBlend s cross-fade in;
 * buckle m/s the knees give way with when the body is knocked over.
 */
export const RAGDOLL_CONFIG = { gravity: 9.8, damping: 0.995, iterations: 6, friction: 0.6, stillSpeed: 0.3, settle: 0.5, maxTumble: 5, getUpRate: 1.45, getUpBlend: 0.45, buckle: 1.2 };

export const RAGDOLL = { gravity: 8.4, spin0: 1.1, spinPerForce: 0.22, bounce: 0.28, restSpin: 0.8, limpRate: 5, jolt: 2 };

export type Quality ='low' | 'medium' | 'high' | 'ultra';

export const QUALITY_PRESETS: Record<Quality, {
  pixelRatio: number; shadows: boolean; shadowSize: number; shadowRange: number;
  bloom: boolean; msaa: number; drawDistance: number; vegetation: number; traffic: number; propsDistance: number;
  /** shaped low-beam headlight that casts shadows */
  headlightShadows: boolean;
  /** pedestrian detail: full-detail bodies within near m (at most nearMax people), medium within mid m */
  crowd: { near: number; nearMax: number; mid: number; /** pedestrians beyond this are hidden and only advanced cheaply (m) */ far: number };
  /** people's texture sizes (px): townspeople's colour atlas, normal and mask maps, and the player's atlas */
  people: { atlas: number; normal: number; mask: number; player: number };
  /** see-through tinted car windows with a modelled cabin (player and loose cars) */
  carInterior: boolean;
  /** traffic and parked cars within this distance (m) use the detailed model */
  carNear: number;
  /** ground materials: 0 one texture tap, 1 anti-tiling, 2 plus distance blending; texture size (px) */
  groundDetail: number; groundTex: number;
  /** grass blades around the camera: 0 none .. 1 full density and reach */
  grass: number;
}> = {
  low: { pixelRatio: 0.75, shadows: false, shadowSize: 1024, shadowRange: 60, bloom: false, msaa: 0, drawDistance: 1300, vegetation: 0.5, traffic: 14, propsDistance: 250, headlightShadows: false, crowd: { near: 9, nearMax: 6, mid: 40, far: 150 }, people: { atlas: 1024, normal: 256, mask: 512, player: 2048 }, carInterior: false, carNear: 25, groundDetail: 0, groundTex: 512, grass: 0 },
  medium: { pixelRatio: 1, shadows: true, shadowSize: 2048, shadowRange: 80, bloom: true, msaa: 0, drawDistance: 2000, vegetation: 0.75, traffic: 24, propsDistance: 400, headlightShadows: false, crowd: { near: 15, nearMax: 12, mid: 60, far: 200 }, people: { atlas: 1024, normal: 512, mask: 1024, player: 2048 }, carInterior: false, carNear: 45, groundDetail: 1, groundTex: 1024, grass: 0.35 },
  high: { pixelRatio: 1, shadows: true, shadowSize: 2048, shadowRange: 110, bloom: true, msaa: 4, drawDistance: 3000, vegetation: 1, traffic: 34, propsDistance: 650, headlightShadows: true, crowd: { near: 24, nearMax: 28, mid: 85, far: 260 }, people: { atlas: 1024, normal: 512, mask: 1024, player: 2048 }, carInterior: true, carNear: 70, groundDetail: 2, groundTex: 1024, grass: 0.7 },
  ultra: { pixelRatio: 1.25, shadows: true, shadowSize: 4096, shadowRange: 150, bloom: true, msaa: 4, drawDistance: 4200, vegetation: 1, traffic: 44, propsDistance: 1000, headlightShadows: true, crowd: { near: 36, nearMax: 56, mid: 130, far: 260 }, people: { atlas: 2048, normal: 1024, mask: 1024, player: 4096 }, carInterior: true, carNear: 110, groundDetail: 2, groundTex: 1024, grass: 1 },
};

/** a preset as the renderer uses it, plus the player's extra graphics options */
export type QualitySpec = (typeof QUALITY_PRESETS)[Quality] & { reflections?: boolean; bloomStrength?: number };

/** render-scale choices in the pause menu (0 = use the preset's own pixel ratio) */
export const RENDER_SCALES = [0, 0.67, 0.85, 1, 1.25, 1.5];

export const PALETTE = {
  pastels: [0xf7b7c8, 0xf9d0b0, 0xa8e6d4, 0xc9b8f0, 0xfff1d0, 0xffc9a3, 0x9fd8ef, 0xf6a6b9, 0xbdf0e0, 0xffe0a8, 0xe9c6ff, 0xffffff],
  neon: [0xff2fa0, 0x29f0ff, 0xb44dff, 0xff7a1a, 0x3cff9a, 0xff3b5c],
  carPaints: [0xe8e8ea, 0x101114, 0x8a8f96, 0x1d3f8f, 0xb31b1b, 0xf2f2f2, 0x2a2d33, 0xc7c9cc, 0x0f5c4c, 0xd9c7a1, 0x5a1a2a, 0x2b6fb8, 0xffd23f],
  glass: [0x9fd6ea, 0x6cb9c9, 0x86a8d8, 0x5f8fae, 0xa8c4c0],
};

/** tuning garages: rough sites (each claims the nearest free plot), door and entry behaviour */
/**
 * Grass blades round the camera: rings from the camera outwards with their outer radius (m),
 * grid cell (m, one blade per cell at most; scaled by quality), blade height and width (m).
 * mapSize: width of the placement map rendered round the player (m).
 */
export const GRASS_CONFIG = {
  rings: [
    { radius: 10, cell: 0.085, height: 0.24, width: 0.03 },
    { radius: 24, cell: 0.17, height: 0.23, width: 0.034 },
    { radius: 55, cell: 0.36, height: 0.21, width: 0.036 },
  ],
  mapSize: 160,
};

export const GARAGE_CONFIG = {
  sites: [[615, 240], [-420, 60], [-640, -560]] as [number, number][],
  searchRadius: 240,
  /** the door opens when the player is this close to it (m) */
  doorOpenDistance: 15,
  doorTime: 1.1,
  /** a car rolling slower than this in the bay starts the tuning session (m/s) */
  enterSpeed: 2.5,
  /** saved customised car */
  storageKey: 'heatwave.garage.v1',
  /** a garage throttle blip (B): how long the pedal is stabbed before the lift (s) */
  blipTime: 0.32,
  /** a garage rev waits this long after the engine is started, while it cranks and catches (s) */
  startTime: 1.2,
};

/** bodywork bent by crashes (Deform.ts) */
export const DEFORM_CONFIG = {
  /** closing speed below which nothing bends (m/s) */
  minSpeed: 3.5,
  /** dent depth per m/s over that, and the most one hit can push in (m) */
  depthPerMs: 0.011, maxDepth: 0.17,
  /** dent radius at the threshold, growth per m/s, largest (m) */
  radius: 0.36, radiusPerMs: 0.03, maxRadius: 0.95,
  /** the falloff reaches this much further up and down than along the panel */
  tall: 1.35,
  /** how high on the body hits land (bumper and wing line, m) */
  height: 0.55,
  /** no point of the body moves further than this from where it was built (m) */
  cap: 0.3,
  /** dents kept per car; harder hits past this still bend what is there */
  maxDents: 90,
  /** sum of depth x radius that counts as fully crumpled (for the garage's damage readout) */
  wrecked: 1.6,
};

/** street furniture a car can knock over (Breakables.ts) */
/** street clutter from real models (docs/ASSET_LIBRARY_PLAN.md, stage 2): how often it appears and how far away it is drawn */
export const CLUTTER_CONFIG = {
  /** share of kerb bins on back streets that have rubbish piled beside them */
  rubbish: 0.5,
  /** share of kerb furniture spots on back streets that get a stash of barrels, tyres and crates instead */
  stash: 0.16,
  /** share of kerb spots (any street) that get a utility cabinet */
  utility: 0.1,
  /** draw distance (m): small clutter is not worth drawing, or shadowing, far away */
  far: 170,
};

/** beach and cafe dressing from real models (docs/ASSET_LIBRARY_PLAN.md, stage 3) */
export const BEACH_CONFIG = {
  /** share of beach umbrellas with a plastic chair or two beside them */
  chairs: 0.4,
  /** chance per 14 m of shoreline of a rock near the water, a picnic table at the back of the sand, a marker buoy offshore */
  rocks: 0.22,
  picnic: 0.12,
  buoys: 0.1,
  /** draw distance of the small beach props, and of the cafe tables and chairs (m) */
  far: 200,
  cafeFar: 150,
};

export const BREAK_CONFIG = {
  /** footprint radius per kind (m) */
  radius: { lamp: 0.25, bin: 0.35, hydrant: 0.25, meter: 0.15, bench: 0.9, trashbag: 0.35, box: 0.3, woodcrate: 0.4, tyre: 0.35, barrel: 0.35, utilitybox: 0.4 } as Record<string, number>,
  /** slowest hit that knocks it over (m/s); slower and a lamp stops the car like a wall */
  minSpeed: { lamp: 7, bin: 1.5, hydrant: 3, meter: 2, bench: 2.5, trashbag: 0.8, box: 0.6, woodcrate: 1.5, tyre: 1, barrel: 1.5, utilitybox: 4 } as Record<string, number>,
  /** share of the car's speed the hit takes */
  slow: { lamp: 0.22, bin: 0.02, hydrant: 0.08, meter: 0.03, bench: 0.06, trashbag: 0.01, box: 0.005, woodcrate: 0.03, tyre: 0.015, barrel: 0.03, utilitybox: 0.1 } as Record<string, number>,
  /** how fast it is thrown, as a share of the car's speed */
  throw: { lamp: 0.08, bin: 0.75, hydrant: 0.35, meter: 0.55, bench: 0.4, trashbag: 0.8, box: 0.95, woodcrate: 0.6, tyre: 0.85, barrel: 0.65, utilitybox: 0.3 } as Record<string, number>,
  /** tumble per m/s */
  spin: { lamp: 0, bin: 0.7, hydrant: 0.35, meter: 0.6, bench: 0.25, trashbag: 0.5, box: 0.9, woodcrate: 0.5, tyre: 0.9, barrel: 0.7, utilitybox: 0.2 } as Record<string, number>,
  /** knocked-down pieces simulated and drawn at once */
  maxDebris: 40,
  /** seconds before a knocked-down prop can stand again, and how far the camera must be (m) */
  respawn: 90, respawnDistance: 120,
  /** seconds a broken hydrant sprays */
  sprayTime: 30,
};

/** tyre tracks pressed into sand and grass */
export const TRACKS_CONFIG = {
  /** segments kept (ring buffer, one draw call) */
  max: 8000,
  /** seconds until a track has filled back in (fully faded) */
  fade: 150,
  /** a new segment every this many metres, or speed x stepTime when faster */
  step: 0.3, stepTime: 0.022,
  /** half the width of a tread print (m) */
  halfWidth: 0.16,
  /** how deep each surface takes a print (0..1) */
  depth: { sand: 1, grass: 0.55 } as Record<string, number>,
};

/** exhaust hardware and flames, per garage level */
export const EXHAUST_FX = {
  /** per exhaust system (factory .. straight pipe): tip sleeve size, how far it stands out (m), muffler can width (0 none) */
  hardware: [
    { scale: 1, stick: 0, can: 1 },
    { scale: 1.12, stick: 0.035, can: 0.9 },
    { scale: 1.25, stick: 0.055, can: 0.75 },
    { scale: 1.35, stick: 0.075, can: 0.45 },
    { scale: 1.05, stick: 0.1, can: 0 },
  ],
  /** per flame setting (off .. extreme): the weakest bang that flames (0..1), life (s), plume length and radius (m) */
  flames: [
    { threshold: 9, life: 0, length: 0, width: 0 },
    { threshold: 0.75, life: 0.06, length: 0.2, width: 0.1 },
    { threshold: 0.5, life: 0.08, length: 0.34, width: 0.14 },
    { threshold: 0.3, life: 0.1, length: 0.5, width: 0.18 },
    { threshold: 0.1, life: 0.16, length: 1.0, width: 0.27 },
  ],
};

/** left-behind (loose) cars: how many stay around and when they are towed away */
export const CLEANUP_CONFIG = {
  /** seconds between cleanup passes */
  interval: 2,
  /** loose cars kept at most (the farthest ordinary ones go first) */
  maxLoose: 10,
  /** nothing is removed closer to the player than this (m) */
  minDistance: 120,
  /** ordinary loose cars farther than this are removed regardless of the cap (m) */
  farDistance: 650,
  /** burnt-out wrecks are cleared after this many seconds out of the player's way */
  wreckTime: 75,
};

/** car dealerships: showrooms with a browsing menu and a delivery bay out front */
/**
 * Enterable buildings: requested spots (each claims the nearest free roadside plot within
 * searchRadius), with the kind of interior and the name on the sign. Interiors are drawn within
 * showDistance of the camera; doors open when the player walks within doorRadius.
 */
export const VENUE_CONFIG = {
  searchRadius: 260,
  showDistance: 75,
  doorRadius: 3.2,
  sites: [
    { kind: 'shop', at: [640, 400], name: 'Sunshine Mart' },
    { kind: 'cafe', at: [640, 20], name: 'Café Flamingo' },
    { kind: 'club', at: [600, -320], name: 'Neon Tide' },
    { kind: 'stripclub', at: [720, 520], alt: [[520, 560], [760, 300], [380, 420], [560, -120], [300, -60], [-150, 300], [120, 480], [-400, -100]], name: 'The Velvet Peach' },
    { kind: 'hotel', at: [470, 200], name: 'Coral Palms Hotel' },
    { kind: 'petrol', at: [420, -220], name: 'Gulf Breeze Gas' },
    { kind: 'apartment', at: [-200, 420], name: 'Biscayne Apartments' },
    { kind: 'cafe', at: [-500, 420], name: 'Café Cubano' },
    { kind: 'house', at: [-300, 800], name: '' },
    { kind: 'house', at: [-650, 300], name: '' },
    { kind: 'shop', at: [-100, 100], name: 'Downtown Deli & Market' },
    { kind: 'warehouse', at: [-300, -760], alt: [[-700, -400], [100, -600], [-800, 100], [200, 600]], name: 'Port of Vice Storage' },
    { kind: 'parking', at: [-450, -250], alt: [[-100, -400], [200, -100], [-600, 0], [-300, 600]], name: 'City Center Parking' },
    { kind: 'petrol', at: [-720, 520], name: 'Havana Fuel' },
  ] as { kind: import('./world/venues/furnish').VenueKind; at: [number, number]; alt?: [number, number][]; name: string }[],
};

export const DEALER_CONFIG = {
  /** requested spots (the nearest free roadside plot is used) and what each sells */
  sites: [
    { at: [600, 110], name: 'Vice Motors', tagline: 'EVERY MAKE · EVERY MODEL', classes: [] as string[] },
    { at: [-470, -980], name: 'Bayside Prestige', tagline: 'LUXURY · SUPERCARS · HYPERCARS', classes: ['luxury', 'executive', 'super', 'hyper', 'electric'] },
    { at: [-250, -120], name: 'Downtown Auto Plaza', tagline: 'NEW CARS · SUVS · ELECTRIC', classes: ['economy', 'executive', 'suv', 'electric', 'utility'] },
    { at: [-560, 640], name: 'Havana Muscle & Classics', tagline: 'MUSCLE · CLASSICS · SPORTS', classes: ['muscle', 'classic', 'sports', 'utility'] },
  ],
  searchRadius: 260,
  /** cars are free for now; prices are kept in the vehicle definitions for later */
  free: true,
  /** the showroom's display cars are hidden beyond this distance (m) */
  displayDistance: 160,
};

/** car-to-car collisions (src/physics/CarBodies.ts) */
export const CRASH_CONFIG = {
  /** bounce in a gentle contact; harder impacts bounce less (crumple) */
  restitution: 0.22,
  /** closing speed (m/s) at which the bounce is down to a quarter */
  crumpleSpeed: 18,
  /** Coulomb friction between bodywork */
  friction: 0.45,
  /** sideways tyre grip of a knocked car (m/s²) */
  lateralGrip: 8.5,
  /** braking along the car: a parked car on its handbrake, a traffic driver standing on the brakes (m/s²) */
  parkedBrake: 4.5,
  trafficBrake: 6.5,
  /** yaw scrub: proportional (1/s) and constant (rad/s²) */
  spinDamp: 1.2,
  spinDecel: 2.2,
  /** seconds nearly still before a body goes back to sleep */
  sleepAfter: 0.6,
  /** closing speeds below this make no event (no sound or damage) */
  minEvent: 1.2,
  /** closing speed above which bodywork takes damage, and hp per m/s beyond it */
  damageSpeed: 8,
  damagePerMs: 2.2,
};

/**
 * Recorded exhaust backfires (src/audio/Backfire.ts). The arrays are per exhaust system or per
 * overrun map, 0..4. The top of each is meant to be wild: a straight pipe on the full map is a
 * heavily tuned car, not a factory one.
 */
export const BACKFIRE_CONFIG = {
  /** muffler low-pass per exhaust (Hz): factory swallows the crack, a straight pipe is open */
  muffle: [1500, 2800, 5000, 9500, 20000],
  /** how often a pop is one of the sharp cracks, per exhaust */
  crack: [0.05, 0.2, 0.4, 0.6, 0.8],
  /** per map: chance a single is a full bang (scaled by how open the exhaust is) */
  mapBig: [0, 0.04, 0.14, 0.28, 0.42],
  /** per map: chance a hard lift plays a whole recorded run of burble, and that another follows it */
  runChance: [0, 0, 0.55, 0.9, 1],
  runChain: [0, 0, 0.25, 0.6, 0.9],
  /** per map: single backfires a second at full burble */
  rate: [0, 2.5, 5, 9, 15],
  /** per map: the smallest a backfire gets (0..1): the wild maps have no quiet ones */
  floor: [0, 0.25, 0.4, 0.6, 0.8],
  /** per map: how much a cold exhaust holds the backfires down (1 = fully) */
  heatNeed: [1, 0.8, 0.6, 0.35, 0.15],
  /** per map: backfires in the volley after a downshift */
  volley: [0, 0, 2, 4, 7],
  /** the `bang` size (engineSynth) that plays at full level */
  loudFull: 2.1,
  /** playback level per kind (the recordings are loudness-matched and peak at 0.95) */
  gain: { pop: 0.7, crack: 0.9, bang: 1, burble: 0.95 },
  /** bus level, and how far the engine steps back under a full-level bang (0..1) and for how long (s) */
  bus: 1,
  duck: 0.6,
  duckHold: 0.07,
};

/** audio mix: voice limits, distances and levels for the sample banks and spatial voices */
export const AUDIO_CONFIG = {
  /** recorded voices playing at once, per bank and in total (the oldest is cut) */
  voicesPerBank: 5,
  maxVoices: 28,
  /** traffic cars voiced at once (nearest first) and the distance they fade out by (m) */
  trafficVoices: 6,
  trafficRange: 70,
  /** speed of sound for Doppler and delayed distant sounds (m/s) */
  soundSpeed: 343,
  /** footsteps: stride length walking / running (m) */
  strideWalk: 0.78,
  strideRun: 1.35,
  /** turbo spool-up and spool-down time constants (s) */
  spoolUp: 0.55,
  spoolDown: 0.35,
  /** club music tempo (bpm) */
  clubBpm: 122,
};

/**
 * Faces (morph targets from scripts/build_characters.py):
 * - moods: how much of each shape anger, fear and surprise use (the shapes sum, up to `shapeMax`:
 *   MakeHuman's units are gentle, so past 1 they overdrive);
 *   rise / fall: how fast a mood comes on and fades (1/s, exponential);
 * - gaze: the eyes turn up to `gazeMax` rad towards what a person looks at and give up past
 *   `gazeGiveUp`; with nothing to look at they wander (a new small offset every `wanderMin` +
 *   random `wanderVar` s, up to `wanderYaw` / `wanderPitch` rad).
 */
export const FACE_CONFIG = {
  moods: {
    anger: { brow_down: 1.7, squint: 0.8, snarl: 0.3, press: 0.8, frown: 0.9 },
    fear: { brow_inner: 1.6, brow_up: 0.5, eyes_wide: 1.4, stretch: 0.8, jaw: 0.3 },
    surprise: { brow_up: 1.6, eyes_wide: 1.3, jaw: 0.6 },
  } as Record<'anger' | 'fear' | 'surprise', Record<string, number>>,
  shapeMax: 1.7, rise: 9, fall: 1.2,
  gazeMax: 0.5, gazeGiveUp: 1.4,
  wanderMin: 0.4, wanderVar: 2.4, wanderYaw: 0.16, wanderPitch: 0.06,
};

/** a van's own doors: how far a sliding side door steps out and runs back (m), and how wide the cargo doors swing (rad) */
export const VAN_DOORS = { out: 0.13, travel: 1.45, swing: 1.75 };
