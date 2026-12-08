import * as THREE from 'three';
import { CAMERA_CONFIG as CC, COMBAT_CONFIG, FP_CONFIG as FP } from '../config';
import { clamp, damp, wrapAngle, noise2 } from '../utils/math';
import type { VehiclePhysics } from '../vehicles/VehiclePhysics';
import type { StaticColliders } from '../physics/Colliders';

export class ChaseCamera {
  mode = 0;
  /** half the driven car's length (m): where the bumper camera sits */
  nose = 2.2;
  /** the driven car's roof height (m): a van or a tall truck is followed from further back and higher */
  tall = 1.4;
  yaw = 0;
  private yawVel = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private dist = 6;
  private height = 2;
  private fov = CC.baseFov;
  freeYaw = 0; freePitch = 0;
  private freeTimer = 0;
  trauma = 0;
  /** player settings: resting field of view, shake multiplier, seconds before free-look recentres */
  baseFov = CC.baseFov;
  shakeScale = 1;
  recenter = CC.freeLookReturnDelay;
  private t = 0;
  private yFollow = 0;
  lookBack = false;
  initialized = false;

  constructor(public camera: THREE.PerspectiveCamera, private col: StaticColliders) {}

  cycle() {
    this.mode = (this.mode + 1) % CC.modes.length;
  }

  /** the cockpit camera mode is selected */
  get cockpit() { return CC.modes[this.mode]?.name === 'Cockpit'; }
  /** first person on foot (toggled with the camera key) */
  footFP = false;

  // ---------- first person in the car ----------
  private head = new THREE.Vector2();
  private headV = new THREE.Vector2();
  private cockInit = false;
  private tmpM = new THREE.Matrix4();

  /**
   * the driver's eye: the seat's hip point in the moving body (so pitch, roll, bumps and the
   * suspension all carry the head), thrown forward under braking and sideways in corners on a
   * damped neck, with free look from the mouse and shake from crashes and rough ground
   */
  updateCockpit(dt: number, car: VehiclePhysics, body: THREE.Object3D, eyeAt: THREE.Vector3) {
    this.t += dt;
    // free look returns to the road ahead once the mouse rests
    if (this.freeTimer > 0) this.freeTimer -= dt;
    else {
      const k = damp(2.5, dt);
      this.freeYaw += (0 - this.freeYaw) * k;
      this.freePitch += (0 - this.freePitch) * k;
    }
    const fy = clamp(this.freeYaw, -FP.lookYaw, FP.lookYaw), fp = clamp(this.freePitch, -FP.lookPitch * 0.6, FP.lookPitch);
    // neck: the head lags the car's acceleration
    const w = FP.neckFreq, z = FP.neckDamp;
    const tx = clamp(car.accelLat * FP.headLat, -FP.headMax, FP.headMax), tz = clamp(-car.accelLong * FP.headLong, -FP.headMax, FP.headMax);
    if (!this.cockInit) { this.head.set(tx, tz); this.headV.set(0, 0); this.cockInit = true; }
    for (const [i, tgt] of [[0, tx], [1, tz]] as const) {
      const x = i === 0 ? this.head.x : this.head.y, v = i === 0 ? this.headV.x : this.headV.y;
      const a = (tgt - x) * w * w - 2 * z * w * v;
      const nv = v + a * dt, nx = x + nv * dt;
      if (i === 0) { this.head.x = nx; this.headV.x = nv; } else { this.head.y = nx; this.headV.y = nv; }
    }
    body.updateWorldMatrix(true, false);
    const eye = new THREE.Vector3(eyeAt.x + this.head.x, eyeAt.y, eyeAt.z + this.head.y).applyMatrix4(body.matrixWorld);
    this.tmpM.extractRotation(body.matrixWorld);
    const q = new THREE.Quaternion().setFromRotationMatrix(this.tmpM);
    // camera looks down -z: turn it to face the car's +z, then apply the free look
    q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI + fy + (this.lookBack ? Math.PI : 0), 0)));
    q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-fp - FP.tilt, 0, 0)));
    this.camera.position.copy(eye);
    this.camera.quaternion.copy(q);
    // shake: impacts, landings, rough ground; and the head rolls a touch into a corner
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const st = car.surface.type;
    if (!car.airborne && (st === 'grass' || st === 'sand')) this.trauma = Math.max(this.trauma, Math.min(0.3, car.speed / 100));
    if (car.landed > 0.2) this.trauma = Math.max(this.trauma, car.landed * 0.7);
    const sk = this.trauma * this.trauma * this.shakeScale;
    this.camera.rotateZ(clamp(-car.accelLat * 0.0016, -0.03, 0.03) + noise2(this.t * 24, 5.2) * sk * 0.05);
    if (sk > 0) { this.camera.rotateX(noise2(this.t * 30, 3.1) * sk * 0.04); this.camera.rotateY(noise2(this.t * 30, 8.4) * sk * 0.04); }
    const tf = this.baseFov - CC.baseFov + FP.fov + Math.min(car.speed, 80) * 0.06;
    this.fov += (tf - this.fov) * damp(3, dt);
    this.camera.fov = this.fov;
    this.camera.near = FP.near;
    this.camera.updateProjectionMatrix();
  }

  /** leave first person: the third-person near plane, and the next cockpit entry starts settled */
  thirdPerson() {
    this.cockInit = false;
    if (this.camera.near !== 0.3) { this.camera.near = 0.3; this.camera.updateProjectionMatrix(); }
  }

  // ---------- first person on foot ----------
  private bobT = 0;
  private bobAmt = 0;
  /** walking bob phase (radians), for the viewmodel's sway */
  get bobPhase() { return this.bobT; }

  /** eyes in the head: yaw and pitch from the mouse, a step-locked bob, recoil and blast shake */
  updateFootFP(dt: number, p: { x: number; y: number; z: number; speed: number; grounded: boolean }, aim = 0) {
    this.t += dt;
    const sp = p.grounded ? Math.min(p.speed, 7) : 0;
    this.bobAmt += (Math.min(1, sp / 2.4) - this.bobAmt) * damp(6, dt);
    this.bobT += dt * (5.2 + sp * 0.9);
    const yaw = this.footYaw + (this.lookBack ? Math.PI : 0);
    const k = 1 - 0.7 * aim;
    const bob = Math.abs(Math.sin(this.bobT)) * FP.bob * this.bobAmt * k, sway = Math.sin(this.bobT) * FP.sway * this.bobAmt * k;
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);
    this.camera.position.set(p.x + rx * sway, p.y + FP.footEye - FP.bob * 0.5 * this.bobAmt + bob, p.z + rz * sway);
    // footPitch > 0 looks down, as in the third-person camera
    this.camera.quaternion.setFromEuler(new THREE.Euler(-this.footPitch, yaw + Math.PI, 0, 'YXZ'));
    this.camera.rotateZ(sway * 0.4);
    this.trauma = Math.max(0, this.trauma - dt * 2.2);
    const sk = this.trauma * this.trauma * this.shakeScale;
    if (sk > 0) {
      this.camera.rotateX(noise2(this.t * 30, 3.1) * sk * 0.05);
      this.camera.rotateY(noise2(this.t * 30, 8.4) * sk * 0.05);
    }
    const tf = (FP.footFov + Math.min(p.speed, 7) * 0.6) * (1 - aim) + FP.aimFov * aim + this.baseFov - CC.baseFov;
    this.fov += (tf - this.fov) * damp(aim > 0 ? 10 : 3, dt);
    this.camera.fov = this.fov;
    this.camera.near = FP.near;
    this.camera.updateProjectionMatrix();
  }

  addLook(dx: number, dy: number) {
    if (dx === 0 && dy === 0) return;
    this.freeYaw = wrapAngle(this.freeYaw - dx * CC.mouseSensitivity);
    this.freePitch = clamp(this.freePitch + dy * CC.mouseSensitivity, -0.5, 0.9);
    this.freeTimer = this.recenter;
  }

  snap(car: VehiclePhysics) {
    car.interp(1);
    this.yaw = car.heading;
    this.yFollow = car.y;
    this.freeYaw = 0; this.freePitch = 0;
    this.initialized = false;
    this.update(1 / 60, car);
    this.initialized = true;
  }

  update(dt: number, car: VehiclePhysics) {
    this.t += dt;
    const m = CC.modes[this.mode];
    const speed = car.speed;
    const bumper = m.distance < 0;
    // target yaw: blend heading with velocity direction while drifting
    let target = car.ih;
    if (speed > 4 && car.vLong > 0) {
      const velYaw = Math.atan2(car.vx, car.vz);
      const diff = wrapAngle(velYaw - car.ih);
      target = car.ih + clamp(diff, -0.9, 0.9) * CC.driftLookFactor;
    }
    if (car.vLong < -3 && !bumper) target = car.ih; // reversing keeps behind
    // critically damped spring on yaw
    const stiff = bumper ? 40 : CC.yawStiffness * (1 + Math.min(speed, 40) / 60) * (car.airborne ? 0.45 : 1);
    const err = wrapAngle(target - this.yaw);
    const accel = err * stiff * stiff - this.yawVel * 2 * stiff;
    this.yawVel += accel * dt;
    this.yaw = wrapAngle(this.yaw + this.yawVel * dt);
    if (!this.initialized) { this.yaw = target; this.yawVel = 0; }

    // free look decay
    if (this.freeTimer > 0) this.freeTimer -= dt;
    else if (speed > 2) {
      const k = damp(2.2, dt);
      this.freeYaw += (0 - this.freeYaw) * k;
      this.freePitch += (0 - this.freePitch) * k;
    }

    const yaw = this.yaw + this.freeYaw + (this.lookBack ? Math.PI : 0);
    // distance & height react to speed/accel
    const accelPull = clamp(car.accelLong * 0.04, -0.6, 0.8) * CC.accelPull;
    // a long or tall vehicle would fill the frame from a car's distance
    const long = Math.max(0, this.nose - CC.big.halfLength), high = Math.max(0, this.tall - CC.big.roof);
    const targetDist = bumper ? m.distance : m.distance + speed * CC.speedDistance + accelPull + long * CC.big.back + high * CC.big.backPerRoof;
    this.dist += (targetDist - this.dist) * damp(4, dt);
    this.height += (m.height + (bumper ? 0 : Math.min(speed, 70) * 0.006 + high * CC.big.up) - this.height) * damp(4, dt);
    // vertical follow with lag (smooth over bumps, follow jumps)
    this.yFollow += (car.iy - this.yFollow) * damp(bumper ? 30 : 7, dt);
    if (!this.initialized) this.yFollow = car.iy;

    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const pitch = this.freePitch;
    const horiz = this.dist * Math.cos(pitch * 0.8);
    const focus = new THREE.Vector3(car.ix, this.yFollow + m.lookHeight + (bumper ? 0 : high * CC.big.look), car.iz);
    const desired = new THREE.Vector3(
      car.ix - fx * horiz,
      this.yFollow + this.height + this.dist * Math.sin(pitch) * 0.9,
      car.iz - fz * horiz,
    );
    if (bumper) {
      // on the very nose of the car (it used to sit 0.6 m ahead of the middle, which is inside the dashboard)
      const n = this.nose + 0.06;
      desired.set(car.ix + Math.sin(car.ih) * n, car.iy + m.height, car.iz + Math.cos(car.ih) * n);
      if (this.lookBack) desired.set(car.ix - Math.sin(car.ih) * (n + 0.2), car.iy + m.height + 0.2, car.iz - Math.cos(car.ih) * (n + 0.2));
    }
    // collision: sweep the camera's sphere out from the car; pulled in at once, eased back out
    if (!bumper) {
      this.carFree = this.reach(this.carFree, this.col.raycast(focus.x, focus.y, focus.z, desired.x, desired.y, desired.z, CC.sphere.car, CC.sphere.car), dt, 0.15);
      if (this.carFree < 1) desired.lerpVectors(focus, desired, this.carFree);
    }
    const k = bumper || !this.initialized ? 1 : damp(CC.posStiffness, dt);
    this.pos.lerp(desired, k);
    if (!this.initialized) this.pos.copy(desired);
    // the smoothing must not carry the camera through a wall: if the eased spot is blocked, use the safe one
    else if (!bumper && this.col.raycast(focus.x, focus.y, focus.z, this.pos.x, this.pos.y, this.pos.z, CC.sphere.car * 0.9, CC.sphere.car * 0.9) < 1) this.pos.copy(desired);
    this.pos.y = Math.max(this.pos.y, car.iy + 0.4);

    // look target ahead of the car
    const lookAhead = bumper ? 30 : 2.5 + Math.min(speed, 50) * 0.03;
    const lookT = bumper
      ? new THREE.Vector3(car.ix + Math.sin(car.ih) * lookAhead * (this.lookBack ? -1 : 1), car.iy + 0.9, car.iz + Math.cos(car.ih) * lookAhead * (this.lookBack ? -1 : 1))
      : new THREE.Vector3(focus.x + fx * lookAhead, focus.y - this.freePitch * 2, focus.z + fz * lookAhead);
    if (!this.initialized) this.look.copy(lookT);
    this.look.lerp(lookT, bumper ? 1 : damp(18, dt));

    // shake: speed, impacts, off-road rumble, landings
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const st = car.surface.type;
    if (!car.airborne && (st === 'grass' || st === 'sand')) this.trauma = Math.max(this.trauma, Math.min(0.35, speed / 90));
    if (car.landed > 0.2) this.trauma = Math.max(this.trauma, car.landed * 0.7);
    const sp = (clamp((speed - CC.shakeStart) / 40, 0, 1) * CC.shakeAmount + this.trauma * this.trauma * 0.35) * this.shakeScale;
    const sx = noise2(this.t * 18, 1.3) * sp, sy = noise2(this.t * 21, 7.7) * sp;
    this.camera.position.copy(this.pos);
    this.camera.position.y += sy * 0.6;
    this.camera.lookAt(this.look);
    this.camera.rotateZ(sx * 0.12 + clamp(-car.accelLat * 0.0012, -0.02, 0.02));
    this.camera.position.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion), sx);

    // FOV
    const tf = this.baseFov + CC.maxFovBoost * clamp(speed / CC.fovSpeedRef, 0, 1) ** 1.3 + clamp(car.accelLong, 0, 10) * 0.25 + (bumper ? 8 : 0);
    this.fov += (tf - this.fov) * damp(3, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  // ---------- on-foot camera: mouse orbit, over the shoulder ----------
  footYaw = 0; footPitch = 0.12;
  private footDist = 3.8;
  private footIdle = 0;
  private footPos = new THREE.Vector3();
  private footInit = false;
  /** share of the wanted distance the camera may use (collision), car and on foot */
  private carFree = 1;
  private footFree = 1;

  /**
   * The share of the wanted distance to use from a sphere-cast hit `t` (0..1): straight in to just
   * short of the hit, then back out gradually once the way is clear
   */
  private reach(cur: number, t: number, dt: number, min: number) {
    const want = t < 1 ? Math.max(min, t - 0.03) : 1;
    if (want < cur) return want;
    return cur + (want - cur) * damp(CC.sphere.release, dt);
  }

  footLook(dx: number, dy: number) {
    if (dx === 0 && dy === 0) return;
    this.footYaw = wrapAngle(this.footYaw - dx * CC.mouseSensitivity);
    this.footPitch = clamp(this.footPitch + dy * CC.mouseSensitivity, this.footFP ? -1.35 : -0.35, this.footFP ? 1.35 : 1.1);
    this.footIdle = 0;
  }

  startFoot(heading: number) {
    this.footYaw = heading; this.footPitch = 0.15; this.footInit = false;
  }

  /** weapon recoil: tip the view up */
  recoil(pitch: number, shake: number) {
    this.footPitch = clamp(this.footPitch - pitch, this.footFP ? -1.35 : -0.35, this.footFP ? 1.35 : 1.1);
    this.trauma = Math.min(1, this.trauma + shake);
  }

  /** aim 0..1 pulls the camera in over the right shoulder and narrows the FOV */
  updateFoot(dt: number, p: { x: number; y: number; z: number; heading: number; speed: number }, aim = 0) {
    this.footIdle += dt;
    // when moving without mouse input, drift the camera behind the character
    if (this.footIdle > 1.2 && p.speed > 1 && aim < 0.1) this.footYaw += wrapAngle(p.heading - this.footYaw) * damp(1.5, dt);
    const yaw = this.footYaw + (this.lookBack ? Math.PI : 0);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);
    const targetDist = (3.6 + Math.min(p.speed, 7) * 0.12) * (1 - aim) + COMBAT_CONFIG.aimDistance * aim;
    this.footDist += (targetDist - this.footDist) * damp(aim > 0 ? 9 : 3, dt);
    const sh = 0.45 + (COMBAT_CONFIG.aimShoulder - 0.45) * aim;
    // the over-the-shoulder point, kept out of a wall beside the player (sweep from the head out)
    const hy = p.y + 1.55 + 0.08 * aim, R = CC.sphere.foot;
    const ts = this.col.raycast(p.x, hy, p.z, p.x + rx * sh, hy, p.z + rz * sh, R, R);
    const s2 = sh * Math.max(0, Math.min(1, ts - 0.05));
    const focus = new THREE.Vector3(p.x + rx * s2, hy, p.z + rz * s2);
    const horiz = this.footDist * Math.cos(this.footPitch);
    const desired = new THREE.Vector3(focus.x - fx * horiz, focus.y + this.footDist * Math.sin(this.footPitch), focus.z - fz * horiz);
    // the camera's sphere swept out from the shoulder: pulled in at once on a hit, eased back out
    this.footFree = this.reach(this.footFree, this.col.raycast(focus.x, focus.y, focus.z, desired.x, desired.y, desired.z, R, R), dt, 0.08);
    if (this.footFree < 1) desired.lerpVectors(focus, desired, this.footFree);
    desired.y = Math.max(desired.y, p.y + 0.4);
    if (!this.footInit) { this.footPos.copy(desired); this.footInit = true; }
    this.footPos.lerp(desired, damp(aim > 0 ? 30 : 16, dt));
    // the smoothing must not carry the camera through a wall: if the eased spot is blocked, use the safe one
    if (this.col.raycast(focus.x, focus.y, focus.z, this.footPos.x, this.footPos.y, this.footPos.z, R * 0.9, R * 0.9) < 1) this.footPos.copy(desired);
    this.camera.position.copy(this.footPos);
    this.camera.lookAt(focus.x + fx * 3, focus.y - this.footPitch * 1.5, focus.z + fz * 3);
    // gunfire and explosion shake
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 2.2);
    const sk = this.trauma * this.trauma * this.shakeScale;
    if (sk > 0) {
      this.camera.rotateX(noise2(this.t * 30, 3.1) * sk * 0.05);
      this.camera.rotateY(noise2(this.t * 30, 8.4) * sk * 0.05);
      this.camera.rotateZ(noise2(this.t * 24, 5.2) * sk * 0.04);
    }
    const tf = (58 + Math.min(p.speed, 7) * 0.8) * (1 - aim) + COMBAT_CONFIG.aimFov * aim;
    this.fov += (tf - this.fov) * damp(aim > 0 ? 10 : 3, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }
}
