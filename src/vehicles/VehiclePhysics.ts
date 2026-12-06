import { CAR_CONFIG } from '../config';
import { clamp, moveTowards, wrapAngle } from '../utils/math';
import type { RoadNetwork, SurfaceInfo } from '../world/roads/RoadNetwork';
import type { StaticColliders, Contact } from '../physics/Colliders';
import { WATER_LEVEL } from '../world/geo';

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean }

const G = 9.81;
const smooth01 = (x: number) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };

/**
 * Arcade-simulation hybrid: bicycle-model tyre forces with weight transfer,
 * combined slip on the driven axle, drift assists, and a simple suspension.
 */
export class VehiclePhysics {
  C = CAR_CONFIG;
  x = 0; y = 0; z = 0;
  heading = 0; // forward = (sin h, cos h)
  vx = 0; vz = 0; vy = 0;
  yawRate = 0;
  steer = 0; // actual wheel angle
  steerInput = 0;
  throttle = 0; brake = 0;
  gear = 1; // 0 = reverse, 1.. = forward
  rpm = 950;
  shiftTimer = 0;
  wheelSpin = 0; // rad/s of driven wheels (visual)
  frontSpin = 0;
  wheelRot = [0, 0, 0, 0];
  vLong = 0; vLat = 0;
  accelLong = 0; accelLat = 0;
  /** body attitude on the springs: pitch (nose down +), roll (left side down +), rad, and their rates */
  pitch = 0; roll = 0; pitchVel = 0; rollVel = 0;
  /** the ground plane under the wheels (front up +, left up +) */
  groundPitch = 0; groundRoll = 0;
  /** height of each tyre's contact point, wheels in order front-right, front-left, rear-right, rear-left */
  wheelY = [0, 0, 0, 0];
  /** suspension compression past the resting ride height per wheel (m; negative = hanging) */
  wheelTravel = [0, 0, 0, 0];
  /** wheels touching the ground */
  contacts4 = 4;
  private hPrev = [0, 0, 0, 0];
  private hNow = [0, 0, 0, 0];
  /** the height each tyre's contact patch actually follows (a tyre rolls up an edge rather than jumping it) */
  private hTyre = [0, 0, 0, 0];
  airborne = false;
  airTime = 0;
  rearSlip = 0; frontSlip = 0; wheelspinAmt = 0;
  rearSlipSpeed = 0; // m/s the rear tread scrubs over the ground
  frontSlipSpeed = 0; // same for the front tread (front-drive burnouts)
  surface: SurfaceInfo = { h: 0, type: 'road', edge: -1 };
  impact = 0; // last impact strength (consumed by effects)
  impactTag = '';
  /** where the strongest impact of the step touched (world) and which way it pushed the car */
  impactPx = 0; impactPz = 0; impactNx = 0; impactNz = 0;
  /** speed (m/s) the body slid along whatever it touched this step: scraping (consumed by audio) */
  scrape = 0;
  inWater = 0;
  reversing = false;
  braking = false;
  powerBrake = false; // throttle + brake held together
  private pbTime = 0; // seconds the power-brake has been held
  steerVisual = 0; // front wheel angle shown on the model (steer plus a driver's corrections in a donut)
  private steerWobble = 0;
  landed = 0;
  /**
   * Parked and immobilised (tuning bay, showroom): no tyre, drive, brake or slope forces act,
   * the car keeps its pose exactly and the engine idles. rev (0..1) blips the throttle for a
   * rev preview without driving the wheels.
   */
  held = false;
  rev = 0;
  private contacts: Contact[] = [];
  private prevGround = 0;
  private driftTimer = 0;
  /** 0..1, eases in and out with drift mode so the assists hand over gradually instead of switching */
  driftAmt = 0;
  // render interpolation
  px = 0; py = 0; pz = 0; ph = 0;
  ix = 0; iy = 0; iz = 0; ih = 0;
  savePrev() { this.px = this.x; this.py = this.y; this.pz = this.z; this.ph = this.heading; }
  interp(a: number) {
    this.ix = this.px + (this.x - this.px) * a;
    this.iy = this.py + (this.y - this.py) * a;
    this.iz = this.pz + (this.z - this.pz) * a;
    this.ih = this.ph + wrapAngle(this.heading - this.ph) * a;
  }
  private sTmp: SurfaceInfo = { h: 0, type: 'road', edge: -1 };

  constructor(private net: RoadNetwork, private col: StaticColliders) {}

  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwdX() { return Math.sin(this.heading); }
  get fwdZ() { return Math.cos(this.heading); }

  place(x: number, z: number, heading: number) {
    this.x = x; this.z = z; this.heading = heading;
    this.vx = this.vz = this.vy = 0; this.yawRate = 0;
    const s = this.net.surfaceAt(x, z, 50);
    this.y = s.h;
    this.prevGround = s.h;
    this.gear = 1; this.rpm = this.C.idleRpm;
    this.inWater = 0;
    this.pbTime = 0;
    this.driftTimer = 0; this.driftAmt = 0;
    this.rest(1);
    this.savePrev(); this.interp(1);
  }

  /** the four wheel positions in the car's frame (x left +, z forward +): FR, FL, RR, RL */
  private cornerX(i: number) { return (i & 1 ? 1 : -1) * this.C.track / 2; }
  private cornerZ(i: number) { return i < 2 ? this.C.axleF : this.C.axleR; }

  /** sample the ground under each wheel and the plane through them */
  private sampleGround() {
    const S = this.sTmp, h = this.hNow;
    for (let i = 0; i < 4; i++) h[i] = this.groundAt(this.cornerX(i), this.cornerZ(i), S);
    const zf = this.C.axleF, zr = this.C.axleR, t = this.C.track;
    this.groundPitch = Math.atan2((h[0] + h[1]) / 2 - (h[2] + h[3]) / 2, zf - zr);
    this.groundRoll = Math.atan2((h[1] + h[3]) / 2 - (h[0] + h[2]) / 2, t);
    return h;
  }

  /** settle the body onto the ground under the wheels (k = 1 at once, less to ease there) */
  private rest(k: number) {
    const h = this.sampleGround();
    const y = (h[0] + h[1] + h[2] + h[3]) / 4;
    this.y += (y - this.y) * k;
    this.pitch += (-this.groundPitch - this.pitch) * k;
    this.roll += (-this.groundRoll - this.roll) * k;
    this.vy = this.pitchVel = this.rollVel = 0;
    for (let i = 0; i < 4; i++) { this.hPrev[i] = this.hTyre[i] = this.wheelY[i] = h[i]; this.wheelTravel[i] = 0; }
    this.prevGround = y;
    this.contacts4 = 4;
  }

  /**
   * Suspension: a spring and damper at each wheel holds the body up. The body heaves, pitches and
   * rolls from the four wheel forces plus the inertia of braking, accelerating and cornering, so a
   * curb lifts one corner and the rest follows through the springs instead of the whole car snapping.
   * Travel past the bump stop gets a stiff progressive spring; a wheel past full droop leaves the road.
   */
  private suspend(dt: number) {
    const C = this.C;
    const g = this.sampleGround(), h = this.hTyre;
    this.net.surfaceAt(this.x, this.z, this.y + 0.3, this.surface);
    // a tyre meeting an edge climbs it over a few centimetres of travel (its round envelope); it drops off at once
    // (at speed the sidewall squashes over a sharp edge, so the wheel can't be flung up faster than max)
    const rise = Math.min(C.tyreClimb.base + C.tyreClimb.perSpeed * this.speed, C.tyreClimb.max) * dt;
    for (let i = 0; i < 4; i++) h[i] = g[i] > h[i] + rise && g[i] - h[i] < 0.45 ? h[i] + rise : g[i];
    const w = 2 * Math.PI * C.suspFreq, k = w * w, sag = G / k;
    const kc = k / 4, cc = (2 * C.suspZeta * w) / 4;
    const Ip = (0.55 * C.halfLength) ** 2, Ir = (0.8 * C.halfWidth) ** 2;
    const zf = C.axleF, zr = C.axleR, t = C.track / 2;
    const Kp = (kc * 2 * (zf * zf + zr * zr)) / Ip, Kr = (kc * 4 * t * t) / Ir;
    let Fy = 0, Mp = 0, Mr = 0, n = 0;
    for (let i = 0; i < 4; i++) {
      const x = this.cornerX(i), z = this.cornerZ(i);
      const yb = this.y - this.pitch * z - this.roll * x;
      const ybDot = this.vy - this.pitchVel * z - this.rollVel * x;
      const comp = h[i] - yb + sag;
      const gRate = clamp((h[i] - this.hPrev[i]) / dt, -C.tyreClimb.damp, C.tyreClimb.damp);
      this.hPrev[i] = h[i];
      // a wheel a little past full droop still has its tyre on the road (just unloaded)
      if (comp <= -C.droopSlack) continue;
      n++;
      if (comp <= 0) continue;
      // dampers resist rebound harder than bump; the bump stop is stiff rubber that soaks up energy
      // both ways, so a curb strike or landing doesn't spring the body back into the air
      const rel = gRate - ybDot, over = comp - sag - C.suspBump;
      // compression damping is digressive (a real damper's blow-off valve): a sharp edge at speed
      // doesn't hammer the body upward; rebound stays linear and firm so it settles without bouncing
      const damp = rel > 0 ? C.bumpDamp * (Math.min(rel, C.dampKnee) + C.dampHigh * Math.max(0, rel - C.dampKnee)) : C.reboundDamp * rel;
      let f = kc * comp + cc * damp;
      if (over > 0) f += Math.max(0, Math.min(kc * C.bumpStop * over * (1 + over * 20), C.bumpMax * G) + cc * 3 * rel);
      if (f < 0) f = 0;
      Fy += f; Mp -= f * z; Mr -= f * x;
    }
    // weight transfer leans the body: steady state equals the target angle, which never lifts the
    // unloaded end further than the springs can extend (else hard braking stood the car on its nose)
    const rg = C.rollGain, grip = n / 4;
    const pMax = Math.min(0.07 * rg, (C.leanSag * sag) / Math.max(zf, -zr));
    const rMax = Math.min(0.085 * rg, (C.leanSag * sag) / t);
    const tPitch = clamp(-this.accelLong * 0.0075 * rg, -pMax, pMax);
    const tRoll = clamp(-this.accelLat * 0.0085 * rg, -rMax, rMax);
    const wasAir = this.airborne, vyIn = this.vy;
    this.vy += (Fy - G) * dt;
    this.pitchVel += (Mp / Ip + Kp * tPitch * grip) * dt;
    this.rollVel += (Mr / Ir + Kr * tRoll * grip) * dt;
    this.y += this.vy * dt;
    this.pitch = clamp(this.pitch + this.pitchVel * dt, -0.6, 0.6);
    this.roll = clamp(this.roll + this.rollVel * dt, -0.6, 0.6);
    // hard limit: no corner sinks further into the ground than the tyre can squash past the bump stop
    let pen = 0;
    for (let i = 0; i < 4; i++) pen = Math.max(pen, h[i] - (this.y - this.pitch * this.cornerZ(i) - this.roll * this.cornerX(i)) - C.suspBump - 0.05);
    if (pen > 0) {
      // a tall step is climbed at a limited rate rather than launching the car
      this.y += pen > 0.5 ? pen : Math.min(pen, 6 * dt + 0.02);
      if (this.vy < 0) this.vy = 0;
    }
    // where the tyres are and how far each spring is compressed (for the wheels drawn on the model)
    for (let i = 0; i < 4; i++) {
      const yb = this.y - this.pitch * this.cornerZ(i) - this.roll * this.cornerX(i);
      this.wheelY[i] = clamp(h[i], yb - sag, yb + C.suspBump + 0.05);
      this.wheelTravel[i] = this.wheelY[i] - yb;
    }
    this.contacts4 = n;
    if (n > 0) {
      if (wasAir && vyIn < -4) this.landed = Math.min(1, -vyIn / 12);
      this.airborne = false; this.airTime = 0;
    } else {
      this.airborne = true; this.airTime += dt;
    }
    this.prevGround = (h[0] + h[1] + h[2] + h[3]) / 4;
  }

  private groundAt(lx: number, lz: number, out: SurfaceInfo) {
    const fx = this.fwdX, fz = this.fwdZ;
    // local x = left (cos h, -sin h)
    const wx = this.x + fx * lz + Math.cos(this.heading) * lx;
    const wz = this.z + fz * lz - Math.sin(this.heading) * lx;
    return this.net.surfaceAt(wx, wz, this.y + 0.3, out).h;
  }

  /** immobilised: settle the suspension, zero every motion, free-rev the engine */
  private holdStep(dt: number) {
    const C = this.C;
    this.vx = this.vz = this.vy = 0;
    this.yawRate = 0;
    this.vLong = this.vLat = 0;
    this.accelLong = this.accelLat = 0;
    this.steer = moveTowards(this.steer, 0, dt * 2);
    this.steerVisual = this.steer;
    this.steerInput = 0;
    this.brake = 0;
    this.throttle = moveTowards(this.throttle, this.rev, dt * (this.rev > this.throttle ? 6 : 4));
    this.gear = 1;
    // free revving: no load, so the needle climbs fast and falls back slower
    const target = C.idleRpm + this.throttle * (C.redline * 0.88 - C.idleRpm);
    this.rpm += (target - this.rpm) * Math.min(1, dt * (target > this.rpm ? 9 : 2.2));
    this.wheelSpin = this.frontSpin = 0;
    this.rearSlip = this.frontSlip = this.wheelspinAmt = 0;
    this.rearSlipSpeed = this.frontSlipSpeed = 0;
    this.reversing = this.braking = this.powerBrake = false;
    this.pbTime = 0; this.driftTimer = 0; this.driftAmt = 0;
    this.airborne = false; this.airTime = 0;
    // the springs settle onto the floor
    this.rest(Math.min(1, dt * 6));
    this.impact = 0;
  }

  /** engine torque: rises from idle to the torque peak, then held to the power limit */
  torqueAt(rpm: number) {
    const C = this.C;
    const u = smooth01((rpm - C.idleRpm) / Math.max(1, C.torquePeakRpm - C.idleRpm));
    const t = C.maxTorque * (C.torqueLow + (1 - C.torqueLow) * u);
    return Math.min(t, (C.maxPower * 1000) / Math.max(1, (rpm * Math.PI) / 30));
  }

  step(dt: number, inp: DriveInput) {
    if (this.held) { this.holdStep(dt); return; }
    const C = this.C;
    const fx = this.fwdX, fz = this.fwdZ;
    const rx = Math.cos(this.heading), rz = -Math.sin(this.heading); // local +x (left)
    this.vLong = this.vx * fx + this.vz * fz;
    this.vLat = this.vx * rx + this.vz * rz; // positive = sliding left
    const speed = Math.hypot(this.vx, this.vz);
    const absV = Math.abs(this.vLong);

    // ---------- input shaping ----------
    // Brake key: brake when moving forward; reverse when (nearly) stopped
    let thr = inp.throttle, brk = inp.brake;
    if (this.gear === 0) {
      // in reverse: S accelerates backwards, W brakes
      if (inp.throttle > 0.05) { thr = 0; brk = inp.throttle; if (this.vLong > -0.5) { this.gear = 1; } }
      else { thr = inp.brake; brk = 0; }
    } else if (inp.brake > 0.05 && this.vLong < 0.8 && inp.throttle < 0.05) {
      this.gear = 0; thr = inp.brake; brk = 0;
    }
    this.throttle = moveTowards(this.throttle, thr, dt * (thr > this.throttle ? 4.5 : 8));
    this.brake = moveTowards(this.brake, brk, dt * 9);
    this.reversing = this.gear === 0 && this.vLong < -0.2;
    this.braking = this.brake > 0.1;

    // speed-sensitive steering
    const maxSteer = C.maxSteerLow / (1 + absV * C.steerSpeedFalloff);
    // allow countersteer up to the slip angle when sliding
    const slipAngle = absV > 2 ? Math.atan2(this.vLat, absV) : 0;
    let target = inp.steer * maxSteer;
    if (this.vLong > 3) {
      // counter-steer assist: when sliding, let steering reach past the slide angle
      const assist = slipAngle * C.counterSteerAssist;
      if (Math.sign(inp.steer) === Math.sign(assist) || inp.steer === 0) target += inp.steer === 0 ? assist * 0.5 : assist * Math.abs(inp.steer);
    }
    // slower wheel movement at speed so keyboard taps don't twitch the car on the highway
    const speedK = 1 / (1 + absV * C.steerRateFalloff);
    const rate = (Math.abs(target) > Math.abs(this.steer) && Math.sign(target) === Math.sign(this.steer || target) ? C.steerRate : C.steerReturnRate) * speedK;
    this.steer = moveTowards(this.steer, clamp(target, -0.75, 0.75), rate * dt);

    // ---------- surface ----------
    let grip = 1, extraDrag = 0;
    const st = this.surface.type;
    if (st === 'grass') grip = C.offroadGrip;
    else if (st === 'sand') { grip = C.sandGrip; extraDrag = C.sandDrag; }
    else if (st === 'water') { grip = 0.3; extraDrag = 8; }

    // ---------- loads with weight transfer ----------
    const m = C.mass, a = C.cgToFront, b = C.cgToRear, Lw = a + b;
    const wTrans = (C.cgHeight / Lw) * m * clamp(this.accelLong, -12, 12);
    let Nf = (m * G * b) / Lw - wTrans;
    let Nr = (m * G * a) / Lw + wTrans;
    const down = C.downforce * absV * absV;
    Nf += down * 0.45; Nr += down * 0.55;
    Nf = Math.max(Nf, m * G * 0.15); Nr = Math.max(Nr, m * G * 0.15);
    const onGround = !this.airborne;

    // ---------- drivetrain ----------
    const ratio = this.gear === 0 ? C.reverseGear : C.gears[this.gear - 1];
    const wheelOmega = absV / C.wheelRadius;
    let engineRpm = wheelOmega * ratio * C.finalDrive * 60 / (2 * Math.PI);
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    // automatic gearbox
    if (this.gear > 0 && this.shiftTimer <= 0) {
      if (engineRpm > C.shiftUpRpm && this.gear < C.gears.length && this.throttle > 0.1) { this.gear++; this.shiftTimer = C.shiftTime; }
      else if (this.gear > 1) {
        const lower = wheelOmega * C.gears[this.gear - 2] * C.finalDrive * 60 / (2 * Math.PI);
        if (engineRpm < C.shiftDownRpm * (this.throttle > 0.5 ? 1.25 : 0.8) && lower < C.shiftUpRpm * 0.92) { this.gear--; this.shiftTimer = C.shiftTime * 0.7; }
      }
    }
    // driven axles: traction from the load on each, in proportion to the torque split
    const df = C.driveFront;
    const maxTraction = C.mu * grip * (df <= 0 ? Nr : df >= 1 ? Nf : Math.min(Nr / (1 - df), Nf / df));
    let driveF = 0;
    const cut = this.shiftTimer > 0 ? 0.15 : 1;
    if (this.throttle > 0) {
      const rpmForTorque = Math.max(engineRpm, 2400);
      let torque = this.torqueAt(rpmForTorque) * this.throttle * cut;
      if (engineRpm > C.revLimiter) torque = 0;
      driveF = (torque * ratio * C.finalDrive * C.drivetrainEff) / C.wheelRadius;
      if (this.gear === 0) driveF = -Math.min(driveF, 5200);
    }
    // light traction control: trims excess power at speed unless the driver is deliberately sliding
    this.driftTimer = Math.max(0, this.driftTimer - dt);
    if (inp.handbrake) this.driftTimer = 1.6;
    // fades out (rather than switching off) as the driver commits to a slide
    // centring the wheel hands traction back to the assist, so a powerful car straightens instead of power-sliding on
    const steering = smooth01((Math.abs(inp.steer) - 0.05) / 0.2);
    const commit = this.driftAmt * (0.25 + 0.75 * steering);
    const tcK = C.tractionControl * (1 - commit) * (1 - smooth01((Math.abs(this.rearSlip) - 0.15) / 0.15) * steering) * smooth01((absV - 5) / 4);
    if (tcK > 0 && Math.abs(driveF) > maxTraction) {
      driveF = Math.sign(driveF) * (maxTraction + (Math.abs(driveF) - maxTraction) * (1 - tcK));
    }
    // power-brake (throttle + brake together): front brakes hold, the rear wheels overpower
    // their brakes and spin, so the tail swings around the front axle
    const pb = this.gear > 0 && onGround && inp.throttle > 0.5 && inp.brake > 0.5 && this.vLong > -1;
    this.powerBrake = pb;
    if (pb) this.driftTimer = Math.max(this.driftTimer, 0.5);
    // spin-up: the tail starts swinging gently and builds to full donut speed
    this.pbTime = pb ? this.pbTime + dt : 0;
    const pbU = clamp(this.pbTime / C.powerBrakeSpinUp, 0, 1);
    const pbRamp = pbU * pbU * (3 - 2 * pbU);
    // wheelspin: excess drive beyond traction
    const spinExcess = Math.max(0, Math.abs(driveF) - maxTraction);
    this.wheelspinAmt = onGround ? (pb ? 1 : clamp(spinExcess / (maxTraction * 0.6 + 1), 0, 1)) : 0;
    driveF = clamp(driveF, -maxTraction, maxTraction);

    // displayed rpm (with wheelspin flare & idle)
    const spinRpm = this.wheelspinAmt * 2500 + (this.airborne ? this.throttle * 2000 : 0);
    const targetRpm = clamp(Math.max(C.idleRpm + this.throttle * (absV < 3 ? 2600 : 0), engineRpm + spinRpm), C.idleRpm, C.revLimiter);
    this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 12);

    // brakes
    let brakeF = 0;
    if (this.brake > 0) brakeF = C.brakeForce * this.brake * grip;
    const hb = inp.handbrake;
    // power-brake: the spinning rear drives against the front brakes, so the car only creeps forward
    if (pb) { driveF = 0; brakeF = 0; }

    // ---------- tyre lateral forces ----------
    const vEps = Math.max(absV, 2.5);
    const sgn = this.vLong >= 0 ? 1 : -1;
    // velocity at axles (lateral)
    const vLatF = this.vLat + this.yawRate * a; // yaw rate positive = turning left (heading increases)
    const vLatR = this.vLat - this.yawRate * b;
    // note: local +x is left; positive yaw rotates fwd toward +x (left)
    const slipF = Math.atan2(vLatF, vEps) - this.steer * sgn;
    const slipR = Math.atan2(vLatR, vEps);
    this.frontSlip = slipF;
    this.rearSlip = slipR;
    const tyre = (slip: number, peak: number) => {
      const x = Math.abs(slip) / peak;
      const f = x < 1 ? x * (1.5 - 0.5 * x * x) : 1 - C.slideFalloff * clamp((x - 1) / 4, 0, 1);
      return -Math.sign(slip) * f;
    };
    // load sensitivity: a tyre's grip grows less than linearly with load, so weight transfer
    // shifts the balance progressively instead of halving one axle's grip
    const NfS = (m * G * b) / Lw, NrS = (m * G * a) / Lw;
    const sens = (n: number, n0: number) => n0 * Math.pow(n / n0, C.loadSensitivity);
    // (the rear keeps its full gain when loaded, so accelerating out of a corner stays planted)
    const NfE = sens(Nf, NfS), NrE = Nr < NrS ? sens(Nr, NrS) : Nr;
    // friction circle: braking uses up some of each axle's cornering grip (front-biased brakes)
    const brakeUse = brakeF > 0 && absV > 1 ? Math.min(brakeF, C.mu * grip * (NfE + NrE)) : 0;
    const circle = (fx: number, cap: number) => Math.sqrt(Math.max(0.15, 1 - (fx / cap) * (fx / cap)));
    const frontCap = C.mu * grip * NfE, rearCap = C.mu * grip * NrE;
    // combined slip: drive force eats lateral grip on the driven axles (power understeer at the front)
    const longUse = clamp(Math.abs(driveF) / (maxTraction + 1), 0, 1);
    const fwdUse = df * longUse;
    let FyF = tyre(slipF, C.frontPeakSlip) * frontCap * circle(Math.min(brakeUse * C.brakeBias, frontCap), frontCap)
      * (1 - C.powerOversteer * 0.8 * fwdUse * fwdUse * smooth01((absV - 3) / 3) - this.wheelspinAmt * 0.25 * df);
    let rearMu = rearCap * circle(Math.min(brakeUse * (1 - C.brakeBias), rearCap), rearCap);
    if (hb) rearMu *= C.handbrakeRearGrip;
    const rwdUse = (1 - df) * longUse;
    rearMu *= 1 - C.powerOversteer * rwdUse * rwdUse * smooth01((absV - 3) / 3) - this.wheelspinAmt * 0.25 * (1 - df);
    // drift sustain: once sliding, keep rear grip slightly lower so slides are holdable
    // drift mode: entered with the handbrake (or a power slide at low speed), kept alive while sliding
    if (this.throttle > 0.9 && absV < 20 && Math.abs(slipR) > 0.2) this.driftTimer = Math.max(this.driftTimer, 0.6);
    // a held slide stays a drift while the driver is steering it; centring the wheel lets the assists gather the car up
    if (this.driftTimer > 0 && Math.abs(slipR) > 0.25 && Math.abs(inp.steer) > 0.1) this.driftTimer = Math.max(this.driftTimer, 0.5);
    const driftMode = this.driftTimer > 0;
    this.driftAmt = moveTowards(this.driftAmt, driftMode ? 1 : 0, dt * (driftMode ? C.driftBlendIn : C.driftBlendOut));
    const dA = this.driftAmt;
    const aSlipR = Math.abs(slipR);
    rearMu *= 1 - C.driftSustain * dA * smooth01((aSlipR - 0.12) / 0.13) * smooth01((this.throttle - 0.2) / 0.3);
    // stability assist: outside drift mode, rear tyres pull the car back in line before it snaps
    const excess = aSlipR - C.rearPeakSlip;
    if (!hb && excess > 0 && onGround) rearMu *= 1 + C.stabilityAssist * (1 - dA) * smooth01(excess * 3);
    // self-straightening past ~30 degrees so big slides stay catchable on a keyboard;
    // in a deliberate drift the throttle holds the angle and lifting off lets the car straighten
    if (!hb && Math.abs(slipR) > 0.5) {
      const k = 1 - this.throttle * C.driftThrottleHold * dA;
      rearMu *= 1 + Math.min(0.6, (Math.abs(slipR) - 0.5) * 1.1) * k;
    }
    if (pb) rearMu *= 1 - (1 - C.powerBrakeRearGrip) * pbRamp;
    let FyR = tyre(slipR, C.rearPeakSlip) * rearMu;

    // ---------- longitudinal ----------
    let Fx = driveF;
    // brake opposes motion
    if (absV > 0.1) Fx -= Math.sign(this.vLong) * brakeF;
    // power-brake: settle towards a slow creep (faster with more lock, as in a burnout donut)
    if (pb) Fx += (C.powerBrakeCreep * Math.abs(inp.steer) - this.vLong) * m * 1.6;
    if (hb && absV > 0.1) Fx -= Math.sign(this.vLong) * C.handbrakeForce * 0.6;
    // drag & rolling
    Fx -= this.vLong * absV * C.drag + this.vLong * (C.rolling + extraDrag * 60);
    // engine braking when off throttle
    if (this.throttle < 0.05 && this.gear > 0) Fx -= this.vLong * 45;

    if (!onGround) { FyF = 0; FyR = 0; Fx = -this.vLong * absV * C.drag; }

    // world forces
    const cosS = Math.cos(this.steer);
    const FxW = fx * Fx + rx * (FyF * cosS + FyR);
    const FzW = fz * Fx + rz * (FyF * cosS + FyR);
    // yaw torque (positive = increase heading = turn left)
    let torque = a * FyF * cosS - b * FyR;
    this.vx += (FxW / m) * dt;
    this.vz += (FzW / m) * dt;
    this.yawRate += (torque / C.inertia) * dt;
    // yaw damping & low speed kinematic blend
    this.yawRate *= 1 - C.yawDamping * dt * (onGround ? 1 : 0.2);
    // straight-line stability at speed when gripping (not while drifting)
    if (onGround) this.yawRate *= 1 - C.highSpeedYawDamp * absV * dt * (1 - dA) * (1 - smooth01((aSlipR - 0.08) / 0.12));
    // grip-based yaw limit: outside drift mode the car can't rotate faster than its tyres can turn it
    if (onGround && absV > 6 && dA < 1) {
      const lim = (C.mu * G * C.yawLimitGrip) / absV + 0.08;
      const over = Math.abs(this.yawRate) - lim;
      if (over > 0) this.yawRate -= Math.sign(this.yawRate) * over * Math.min(1, dt * 8 * (1 - dA) * smooth01((absV - 6) / 4));
    }
    // drift-angle limiter: progressively resist spinning out (~35 degrees normally, deeper in a deliberate drift)
    if (onGround && speed > 5 && !pb) {
      const beta = Math.abs(Math.atan2(this.vLat, Math.max(this.vLong, 0)));
      const start = 0.6 + (C.driftMaxAngle - 0.6) * dA;
      // only resist rotation that deepens the slide, never the recovery
      // (sliding left, vLat > 0, deepens when the nose keeps turning right, yawRate < 0)
      const deepening = Math.sign(this.yawRate) !== Math.sign(this.vLat) || this.vLong < 0;
      // progressive: gentle just past the start, firm well past it
      const over = beta - start;
      if (over > 0 && deepening) this.yawRate *= 1 - clamp(over * C.driftLimitStiffness + over * over * 5, 0, 1.6) * dt * 6;
    }
    // power-brake at low speed: steer swings the tail out around the front axle
    // (pivot there: the front axle's lateral velocity stays ~0 while the rear slides)
    // at any speed, the rotation builds up with the spin-up instead of snapping round
    if (pb) {
      const lim = C.powerBrakeYaw * (0.25 + 0.75 * pbRamp) + 0.15;
      if (Math.abs(this.yawRate) > lim) this.yawRate += (Math.sign(this.yawRate) * lim - this.yawRate) * Math.min(1, dt * 8);
    }
    const pbW = pb ? clamp(1 - speed / C.powerBrakePivotSpeed, 0, 1) : 0;
    if (pbW > 0) {
      const tYaw = inp.steer * C.powerBrakeYaw * pbRamp;
      this.yawRate += (tYaw - this.yawRate) * Math.min(1, dt * 3 * pbW);
      // the front axle rolls slowly along its steered wheels while the tail swings round
      const vF = C.powerBrakeCreep * Math.abs(inp.steer) * (0.3 + 0.7 * pbRamp);
      const s = this.steer;
      const fx2 = Math.sin(this.heading), fz2 = Math.cos(this.heading);
      const vLongNow = this.vx * fx2 + this.vz * fz2;
      const vLatNow = this.vx * rx + this.vz * rz;
      const k = Math.min(1, dt * 8 * pbW);
      const dLong = (vF * Math.cos(s) - vLongNow) * k;
      const dLat = (vF * Math.sin(s) - this.yawRate * a - vLatNow) * k;
      this.vx += fx2 * dLong + rx * dLat; this.vz += fz2 * dLong + rz * dLat;
    }
    // low-speed kinematic steering: keyed to total speed so a deep slide is not mistaken for crawling
    if (onGround && speed < C.lowSpeedBlend && !pb) {
      const kin = (this.vLong * Math.tan(this.steer)) / Lw;
      const w = 1 - speed / C.lowSpeedBlend;
      this.yawRate += (kin - this.yawRate) * Math.min(1, w * dt * 12);
      // kill lateral creep at low speed
      const lat = this.vLat * Math.min(1, w * dt * 10);
      this.vx -= rx * lat; this.vz -= rz * lat;
    }
    // stop fully when braking at very low speed
    if (onGround && speed < 0.4 && this.throttle < 0.05 && (this.brake > 0 || hb)) { this.vx *= 0.8; this.vz *= 0.8; }
    this.heading = wrapAngle(this.heading + this.yawRate * dt);

    // accelerations (for weight transfer / camera / suspension)
    const nvLong = this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
    // (clamped: a collision's jolt is not a braking force for the springs to lean on)
    const al = clamp((nvLong - this.vLong) / dt, -16, 16);
    this.accelLong += (al - this.accelLong) * Math.min(1, dt * 10);
    const alat = this.yawRate * this.vLong;
    this.accelLat += (alat - this.accelLat) * Math.min(1, dt * 10);

    // ---------- integrate position ----------
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // ---------- collisions ----------
    this.collide();

    // ---------- vertical / suspension ----------
    this.suspend(dt);
    // water
    if (this.y < WATER_LEVEL - 0.5) {
      this.inWater += dt;
      this.vx *= 1 - dt * 2.5; this.vz *= 1 - dt * 2.5;
      this.vy = Math.max(this.vy, -1.2);
    }

    // ---------- wheels ----------
    // visual only: in a donut the driver now and then eases off the lock / catches the slide
    let wob = 0;
    if (pb) {
      const t = this.pbTime;
      const burst = Math.sin(t * 1.9) + 0.6 * Math.sin(t * 4.3 + 1) - 0.5; // irregular, positive now and then
      wob = -Math.sign(this.steer || inp.steer) * C.donutSteerWobble * pbRamp * Math.max(0, burst);
    }
    this.steerWobble = moveTowards(this.steerWobble, wob, dt * 2.5);
    this.steerVisual = clamp(this.steer + this.steerWobble, -0.75, 0.75);
    const fwdSpin = this.vLong / C.wheelRadius;
    const spinBoost = this.wheelspinAmt * 40 * Math.sign(this.throttle) * (this.gear === 0 ? -1 : 1);
    const lock = hb && onGround ? 0 : 1;
    // front wheels roll with the front axle's velocity along their steered direction
    // (in a donut or a slide the front axle moves differently from the car's centre)
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const lx2 = Math.cos(this.heading), lz2 = -Math.sin(this.heading);
    const vLongF = this.vx * hx + this.vz * hz;
    const vLatFa = this.vx * lx2 + this.vz * lz2 + this.yawRate * a;
    const frontSpin = (vLongF * Math.cos(this.steer) + vLatFa * Math.sin(this.steer)) / C.wheelRadius;
    const frontBoost = spinBoost * (df > 0.5 ? 1 : 0);
    this.wheelRot[0] += (frontSpin + frontBoost) * dt; this.wheelRot[1] += (frontSpin + frontBoost) * dt;
    this.frontSlipSpeed = onGround ? Math.abs(frontBoost * C.wheelRadius) + Math.abs(vLatFa * Math.cos(this.steer) - vLongF * Math.sin(this.steer)) * 0.5 : 0;
    // how fast the rear tread scrubs over the road (wheelspin, locked wheels, sideways slide): drives tyre smoke
    const vLatRa = this.vx * lx2 + this.vz * lz2 - this.yawRate * C.cgToRear;
    const rearBoost = df > 0.5 ? 0 : spinBoost;
    const rearSurf = (fwdSpin * lock + rearBoost) * C.wheelRadius;
    this.rearSlipSpeed = onGround ? Math.hypot(rearSurf - vLongF, vLatRa) : 0;
    this.wheelRot[2] += (fwdSpin * lock + rearBoost) * dt; this.wheelRot[3] += (fwdSpin * lock + rearBoost) * dt;
  }

  private collide() {
    const C = this.C;
    const cs = this.col.collideBox(this.x, this.z, C.halfWidth, C.halfLength, this.heading, this.y + 0.2, this.y + 1.3, this.contacts, 'car');
    if (!cs.length) return;
    const m = C.mass, I = C.inertia * 1.4;
    for (const c of cs) {
      // positional correction
      this.x += c.nx * c.depth;
      this.z += c.nz * c.depth;
      const rx = c.px - this.x, rz = c.pz - this.z;
      // velocity of contact point (yaw rate about +y, heading increase = rotate +z toward +x)
      // angular velocity w about y: v = w × r -> (w*rz, -w*rx)
      const vpx = this.vx + this.yawRate * rz, vpz = this.vz - this.yawRate * rx;
      const vn = vpx * c.nx + vpz * c.nz;
      // touching and sliding along it (even when not pushing in): the body scrapes
      if (vn < 0.5) this.scrape = Math.max(this.scrape, Math.abs(-vpx * c.nz + vpz * c.nx));
      if (vn >= 0) continue;
      const rCrossN = rz * c.nx - rx * c.nz; // effective lever (consistent with above)
      const e = 0.18;
      const j = (-(1 + e) * vn) / (1 / m + (rCrossN * rCrossN) / I);
      this.vx += (j * c.nx) / m;
      this.vz += (j * c.nz) / m;
      this.yawRate += (j * rCrossN) / I;
      // friction along the wall
      const tx = -c.nz, tz = c.nx;
      const vt = vpx * tx + vpz * tz;
      const jt = clamp(-vt / (1 / m + 1 / I), -j * 0.35, j * 0.35);
      this.vx += (jt * tx) / m;
      this.vz += (jt * tz) / m;
      const strength = -vn;
      if (strength > this.impact) { this.impact = strength; this.impactTag = c.tag; this.impactPx = c.px; this.impactPz = c.pz; this.impactNx = c.nx; this.impactNz = c.nz; }
    }
  }
}
