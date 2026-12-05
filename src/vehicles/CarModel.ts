import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder';
import { NIGHT_LIGHT } from '../config';

/** Parametric body description. Car forward = +Z, origin at ground under centre. */
export interface CarShape {
  length: number; width: number;
  frontAxle: number; rearAxle: number; wheelR: number; track: number;
  sill: number; belt: number; hood: number; nose: number; deck: number; tail: number;
  roof: number; cabinFront: number; cabinRear: number; windshield: number; fastback: number;
  roofWidth: number; squareness: number;
}

export const SHAPES: Record<string, CarShape> = {
  supercar: { length: 4.6, width: 2.0, frontAxle: 1.38, rearAxle: -1.36, wheelR: 0.35, track: 1.68, sill: 0.2, belt: 0.86, hood: 0.78, nose: 0.5, deck: 0.92, tail: 0.84, roof: 1.18, cabinFront: 1.05, cabinRear: -1.75, windshield: 0.95, fastback: 1.2, roofWidth: 0.6, squareness: 0.32 },
  sedan: { length: 4.8, width: 1.86, frontAxle: 1.45, rearAxle: -1.4, wheelR: 0.34, track: 1.58, sill: 0.25, belt: 0.95, hood: 0.92, nose: 0.68, deck: 0.98, tail: 0.92, roof: 1.45, cabinFront: 0.85, cabinRear: -1.55, windshield: 0.75, fastback: 0.55, roofWidth: 0.68, squareness: 0.3 },
  suv: { length: 4.85, width: 1.95, frontAxle: 1.45, rearAxle: -1.45, wheelR: 0.39, track: 1.66, sill: 0.42, belt: 1.15, hood: 1.12, nose: 0.92, deck: 1.15, tail: 1.12, roof: 1.78, cabinFront: 0.95, cabinRear: -2.2, windshield: 0.62, fastback: 0.15, roofWidth: 0.8, squareness: 0.22 },
  compact: { length: 4.1, width: 1.78, frontAxle: 1.25, rearAxle: -1.25, wheelR: 0.31, track: 1.52, sill: 0.24, belt: 0.92, hood: 0.88, nose: 0.66, deck: 0.98, tail: 0.95, roof: 1.42, cabinFront: 0.7, cabinRear: -1.75, windshield: 0.62, fastback: 0.3, roofWidth: 0.7, squareness: 0.3 },
  coupe: { length: 4.5, width: 1.9, frontAxle: 1.4, rearAxle: -1.3, wheelR: 0.34, track: 1.6, sill: 0.22, belt: 0.88, hood: 0.84, nose: 0.6, deck: 0.92, tail: 0.88, roof: 1.3, cabinFront: 0.75, cabinRear: -1.6, windshield: 0.85, fastback: 0.95, roofWidth: 0.64, squareness: 0.3 },
};

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface CarGeometry {
  body: THREE.BufferGeometry; // painted
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry; // dark plastic, grille, lights housing (vertex colours)
  lights: THREE.BufferGeometry; // emissive bits with vertex colour: head = white, tail = red
  wheel: THREE.BufferGeometry;
  shape: CarShape;
}

export function buildCarGeometry(S: CarShape, detail = 1): CarGeometry {
  const L = S.length, hl = L / 2, hw = S.width / 2;
  const body = new GeoBuilder();
  const glass = new GeoBuilder();
  const trim = new GeoBuilder();
  const lights = new GeoBuilder();

  // profile functions over z in [-hl, hl]
  const halfW = (z: number) => {
    const f = smooth(hl - 0.9, hl, z), r = smooth(-hl + 0.55, -hl, z);
    return hw * (1 - 0.22 * f * f - 0.1 * r) * (1 - 0.025 * Math.cos((z / hl) * Math.PI));
  };
  const arch = (z: number) => {
    let a = 0;
    for (const za of [S.frontAxle, S.rearAxle]) {
      const d = (z - za) / (S.wheelR + 0.13);
      if (Math.abs(d) < 1) a = Math.max(a, Math.sqrt(1 - d * d) * (S.wheelR * 2 - 0.1 - S.sill));
    }
    return a;
  };
  const yBot = (z: number) => {
    const endsUp = smooth(hl - 0.5, hl, z) * 0.12 + smooth(-hl + 0.45, -hl, z) * 0.18;
    return S.sill + endsUp + arch(z);
  };
  const yTop = (z: number) => {
    if (z > S.cabinFront) {
      const t = (z - S.cabinFront) / (hl - S.cabinFront);
      return S.belt + (S.hood - S.belt) * smooth(0, 0.25, t) + (S.nose - S.hood) * Math.pow(t, 2.2);
    }
    if (z < S.cabinRear + 0.3) {
      const t = (S.cabinRear + 0.3 - z) / (S.cabinRear + 0.3 + hl);
      return S.belt + (S.deck - S.belt) * smooth(0, 0.3, t) + (S.tail - S.deck) * smooth(0.6, 1, t);
    }
    return S.belt;
  };

  // body loft
  const nz = Math.round(44 * detail), nr = Math.round(22 * detail);
  const ring = (z: number) => {
    const w = halfW(z), y0 = yBot(z), y1 = yTop(z);
    const yc = (y0 + y1) / 2, hh = (y1 - y0) / 2;
    const pts: number[][] = [];
    for (let i = 0; i <= nr; i++) {
      const a = (i / nr) * Math.PI * 2 - Math.PI / 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const p = S.squareness;
      let x = w * Math.sign(ca) * Math.pow(Math.abs(ca), p);
      let y = yc + hh * Math.sign(sa) * Math.pow(Math.abs(sa), p);
      // tumblehome near the top
      if (sa > 0) x *= 1 - 0.08 * sa;
      // flatten bottom
      if (sa < 0) y = Math.max(y, y0);
      pts.push([x, y, ca, sa]);
    }
    return pts;
  };
  const rings: number[][][] = [];
  const zs: number[] = [];
  for (let i = 0; i <= nz; i++) {
    const t = i / nz;
    const z = -hl + L * (0.5 - 0.5 * Math.cos(t * Math.PI));
    zs.push(z);
    rings.push(ring(z));
  }
  const base = body.count;
  for (let i = 0; i <= nz; i++) {
    for (let j = 0; j <= nr; j++) {
      const p = rings[i][j];
      body.vert(p[0], p[1], zs[i], p[2], p[3] * 0.8, 0, j / nr, i / nz);
    }
  }
  for (let i = 0; i < nz; i++)
    for (let j = 0; j < nr; j++) {
      const a = base + i * (nr + 1) + j;
      const b = a + nr + 1;
      body.quadIdx(a, a + 1, b + 1, b);
    }
  // end caps
  for (const [i, sgn] of [[0, -1], [nz, 1]] as [number, number][]) {
    const c = body.vert(0, (yBot(zs[i]) + yTop(zs[i])) / 2, zs[i], 0, 0, sgn, 0, 0);
    for (let j = 0; j < nr; j++) {
      const a = base + i * (nr + 1) + j;
      if (sgn > 0) body.tri(c, a, a + 1); else body.tri(c, a + 1, a);
    }
  }

  // cabin (glass + roof)
  const cz0 = S.cabinRear, cz1 = S.cabinFront;
  const roofTop = (z: number) => {
    const wsTop = cz1 - S.windshield;
    const fbTop = cz0 + S.fastback;
    if (z > wsTop) return S.roof + (S.belt - S.roof) * smooth(wsTop, cz1, z) ** 0.9;
    if (z < fbTop) return S.roof + (S.belt + 0.04 - S.roof) * smooth(fbTop, cz0, z);
    return S.roof + 0.02 * Math.sin(((z - fbTop) / (wsTop - fbTop)) * Math.PI);
  };
  const ncz = Math.round(20 * detail), ncr = 12;
  const cabBase = glass.count;
  const roofB = body;
  const cabinPts: number[][][] = [];
  for (let i = 0; i <= ncz; i++) {
    const z = cz0 + ((cz1 - cz0) * i) / ncz;
    const yb = yTop(z) - 0.02, yt = roofTop(z);
    const wb = halfW(z) * 0.9, wt = halfW(z) * S.roofWidth;
    const row: number[][] = [];
    for (let j = 0; j <= ncr; j++) {
      const t = j / ncr; // 0..1 from left base over the roof to right base
      const a = t * Math.PI;
      const x = -Math.cos(a) * (wb + (wt - wb) * Math.sin(a) ** 0.6);
      const y = yb + (yt - yb) * Math.pow(Math.sin(a), 0.35);
      row.push([x, y, -Math.cos(a), Math.sin(a)]);
    }
    cabinPts.push(row);
  }
  const zc = (i: number) => cz0 + ((cz1 - cz0) * i) / ncz;
  for (let i = 0; i < ncz; i++)
    for (let j = 0; j < ncr; j++) {
      const z0 = zc(i), z1 = zc(i + 1);
      const wsTop = cz1 - S.windshield + 0.05, fbTop = cz0 + S.fastback - 0.05;
      const isRoof = j >= 3 && j < ncr - 3 && (z0 + z1) / 2 < wsTop && (z0 + z1) / 2 > fbTop;
      const pillar = (j === 2 || j === ncr - 3) && ((z0 + z1) / 2 > wsTop - 0.12 && (z0 + z1) / 2 < wsTop + 0.15);
      const B = isRoof || pillar ? roofB : glass;
      const p00 = cabinPts[i][j], p01 = cabinPts[i][j + 1], p10 = cabinPts[i + 1][j], p11 = cabinPts[i + 1][j + 1];
      const v = (p: number[], z: number) => B.vert(p[0], p[1], z, p[2] * 0.7, p[3], 0, 0, 0);
      const a = v(p00, z0), b = v(p01, z0), c = v(p11, z1), d = v(p10, z1);
      B.quadIdx(a, d, c, b);
    }
  void cabBase;

  // ---- trim: grille, diffuser, side intakes, mirrors, spoiler, exhausts ----
  trim.setColor(0x0b0c0e);
  trim.box(0, S.sill + 0.17, hl - 0.06, S.width * 0.55, 0.16, 0.12); // lower grille
  trim.box(0, S.sill + 0.06, -hl + 0.1, S.width * 0.7, 0.14, 0.25); // diffuser
  for (const sx of [-1, 1]) {
    trim.box(sx * (halfW(S.rearAxle + 0.75) - 0.02), (S.sill + S.belt) / 2 + 0.05, S.rearAxle + 0.75, 0.06, 0.18, 0.55); // side intake
    // mirrors
    body.box(sx * (halfW(cz1 - 0.3) * 0.95 + 0.1), S.belt + 0.1, cz1 - 0.35, 0.22, 0.11, 0.16);
    trim.box(sx * (halfW(cz1 - 0.3) * 0.88), S.belt + 0.06, cz1 - 0.3, 0.12, 0.05, 0.08);
  }
  // fix exhaust placement (rotate tubes to point back)
  {
    const ex = new THREE.CylinderGeometry(0.065, 0.065, 0.2, 12).rotateX(Math.PI / 2);
    trim.setColor(0x8a8e93);
    for (const sx of [-0.35, 0.35]) trim.geometry(ex, new THREE.Matrix4().makeTranslation(sx, S.sill + 0.14, -hl + 0.02));
  }
  // wheel arch liners: a short dark upper half-shell over each wheel (not one tube across the car)
  trim.setColor(0x050506);
  {
    const lw = 0.42;
    const g = new THREE.CylinderGeometry(S.wheelR + 0.07, S.wheelR + 0.07, lw, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
    // render the inside of the shell too: flip a copy
    const inner = g.clone();
    const ix = inner.index!.array as Uint16Array | Uint32Array;
    for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 2]; ix[i + 2] = t; }
    const n = inner.getAttribute('normal');
    for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
    for (const za of [S.frontAxle, S.rearAxle]) for (const sx of [-1, 1]) {
      const m = new THREE.Matrix4().makeTranslation(sx * (S.track / 2 - 0.02), S.wheelR, za);
      trim.geometry(g, m); trim.geometry(inner, m);
    }
  }
  // rear spoiler for the supercar
  if (S.fastback > 1.0) {
    body.box(0, S.deck + 0.2, -hl + 0.25, S.width * 0.86, 0.04, 0.32);
    trim.setColor(0x111214);
    for (const sx of [-0.55, 0.55]) trim.box(sx, S.deck + 0.1, -hl + 0.3, 0.05, 0.2, 0.12);
  }
  // license plates
  trim.setColor(0xf2f2f2);
  trim.box(0, S.sill + 0.32, -hl - 0.005, 0.5, 0.12, 0.02);

  // ---- lights: headlights (white), tail bar (red), reverse (white small) ----
  const yH = S.nose + (S.hood - S.nose) * 0.25;
  lights.setColor(0xffffff);
  for (const sx of [-1, 1]) {
    const x = sx * (halfW(hl - 0.2) - 0.24);
    lights.box(x, yH - 0.05, hl - 0.18, 0.38, 0.07, 0.25, sx * 0.25);
  }
  lights.setColor(0xff0000);
  const yT = S.tail - 0.1;
  lights.box(0, yT, -hl + 0.02, halfW(-hl + 0.1) * 1.75, 0.06, 0.08);
  for (const sx of [-1, 1]) lights.box(sx * halfW(-hl + 0.15) * 0.8, yT - 0.02, -hl + 0.06, 0.28, 0.1, 0.06);
  lights.setColor(0x00ff00); // marker channel: reverse lights (green channel only)
  for (const sx of [-1, 1]) lights.box(sx * 0.45, S.sill + 0.3, -hl + 0.04, 0.14, 0.05, 0.04);

  // wheel geometry (tyre + rim), axis along X
  const wheel = new GeoBuilder();
  buildWheel(wheel, S.wheelR, detail >= 1);

  return { body: body.build(), glass: glass.build(), trim: trim.build(), lights: lights.build(), wheel: wheel.build(), shape: S };
}

/** Player-quality car object with paint, glass, wheels and dynamic lights */
export class CarVisual {
  root = new THREE.Group();
  body = new THREE.Group(); // pitch/roll applied here
  wheels: { pivot: THREE.Group; spin: THREE.Group; front: boolean; side: number }[] = [];
  lightMat: THREE.ShaderMaterial;
  paint: THREE.MeshPhysicalMaterial;
  shape: CarShape;
  headlight?: THREE.SpotLight;

  constructor(shapeName = 'supercar', color = 0xff2d7a, detail = 1.4) {
    const S = (this.shape = SHAPES[shapeName]);
    const g = buildCarGeometry(S, detail);
    this.paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.25 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1118, metalness: 0.2, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6 });
    const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });
    this.lightMat = new THREE.ShaderMaterial({
      uniforms: { uHead: { value: 1 }, uBrake: { value: 0 }, uRev: { value: 0 } },
      vertexShader: `varying vec3 vC; void main(){ vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uHead; uniform float uBrake; uniform float uRev; varying vec3 vC;
        void main(){
          vec3 c;
          if (vC.r > 0.5 && vC.g > 0.5) c = vec3(1.0, 0.97, 0.9) * (0.9 + uHead * 4.0);
          else if (vC.r > 0.5) c = vec3(1.0, 0.04, 0.03) * (0.9 + uHead * 0.8 + uBrake * 5.0);
          else c = vec3(1.0) * (0.25 + uRev * 5.0);
          gl_FragColor = vec4(c, 1.0);
        }`,
      vertexColors: true,
    });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.body.add(mesh);
      return mesh;
    };
    add(g.body, this.paint);
    add(g.glass, glassMat);
    add(g.trim, trimMat);
    add(g.lights, this.lightMat, false);
    this.root.add(this.body);
    const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.6 });
    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.4 });
    for (const [z, front] of [[S.frontAxle, true], [S.rearAxle, false]] as [number, boolean][]) {
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * (S.track / 2), S.wheelR, z);
        const spin = new THREE.Group();
        const wm = new THREE.Mesh(g.wheel, wheelMat);
        wm.castShadow = true;
        spin.add(wm);
        pivot.add(spin);
        const cal = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.26), caliperMat);
        cal.position.set(-side * 0.02, 0.12, front ? -0.08 : 0.08);
        pivot.add(cal);
        this.root.add(pivot);
        this.wheels.push({ pivot, spin, front, side });
      }
    }
    // blob contact shadow
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const cg = c.getContext('2d')!;
    const gr = cg.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    cg.fillStyle = gr; cg.fillRect(0, 0, 64, 64);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(S.width * 1.35, S.length * 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    blob.position.y = 0.02;
    blob.renderOrder = 2;
    this.root.add(blob);
  }

  /**
   * Move the head/tail lights from another visual onto this one, so taking a new car
   * never adds lights to the scene (a changing light count recompiles every shader).
   */
  takeLightsFrom(other: CarVisual) {
    const spot = other.headlight, tail = (other as any).tailLight as THREE.PointLight | undefined;
    if (!spot) { this.addHeadlights(); return; }
    const S = this.shape;
    spot.position.set(0, S.nose + 0.1, S.length / 2 - 0.2);
    this.body.add(spot, spot.target);
    this.headlight = spot;
    other.headlight = undefined;
    configureHeadlight(spot, S, spot.castShadow);
    if (tail) {
      tail.position.set(0, S.tail, -S.length / 2 - 0.5);
      this.body.add(tail);
      (this as any).tailLight = tail;
      (other as any).tailLight = undefined;
    }
  }

  addHeadlights() {
    const S = this.shape;
    const N = NIGHT_LIGHT;
    // physically based falloff (decay 2); beam shape set by configureHeadlight
    const spot = new THREE.SpotLight(0xfff1dd, 0, N.headlightRange, N.headlightAngle, N.headlightPenumbra, 2);
    spot.position.set(0, S.nose + 0.1, S.length / 2 - 0.2);
    this.body.add(spot, spot.target);
    this.headlight = spot;
    configureHeadlight(spot, S, false);
    const tail = new THREE.PointLight(0xff1010, 0, 7, 2);
    tail.position.set(0, S.tail, -S.length / 2 - 0.5);
    this.body.add(tail);
    (this as any).tailLight = tail;
  }
}

let cookie: THREE.Texture | null = null;
/**
 * Low-beam pattern projected by the headlight: brightest in a band just below the horizon,
 * fading towards the bumper (so the road right in front is not a blown-out disc despite the
 * inverse-square falloff) and a cut-off above the horizon, slightly darker at the sides.
 */
function lowBeamCookie() {
  if (cookie) return cookie;
  const n = 128, c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d')!;
  const img = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n) * 2 - 1;
    const up = 1 - (j + 0.5) / n; // 0 = bottom of the beam, 1 = top
    const below = Math.max(0, 0.5 - up) / 0.5;
    let b = up > 0.53 ? 0.05 + 0.3 * Math.max(0, 0.56 - up) / 0.03 : Math.pow(1 - below, 2.6);
    b *= 1 - 0.4 * u * u;
    const o = (j * n + i) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(255 * Math.min(1, Math.max(0, b)));
    img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  cookie = new THREE.CanvasTexture(c);
  return cookie;
}

/**
 * Shape the player's headlight. shaped = projected low-beam pattern with shadows (High/Ultra);
 * otherwise a narrow soft cone aimed down the road (projected patterns need a shadow map).
 */
export function configureHeadlight(spot: THREE.SpotLight, S: CarShape, shaped: boolean) {
  const N = NIGHT_LIGHT;
  spot.castShadow = shaped;
  spot.map = shaped ? lowBeamCookie() : null;
  if (shaped) {
    spot.angle = N.beamAngle; spot.penumbra = 0.5;
    spot.shadow.mapSize.set(N.beamShadowSize, N.beamShadowSize);
    spot.shadow.bias = -0.0006;
    spot.shadow.camera.near = 0.4;
    spot.target.position.set(0, S.nose + 0.1, S.length / 2 + 45); // level: the pattern does the aiming
  } else {
    spot.angle = N.headlightAngle; spot.penumbra = N.headlightPenumbra;
    spot.target.position.set(0, 0.15, S.length / 2 + N.headlightAim);
  }
  spot.distance = N.headlightRange;
  spot.userData.intensity = shaped ? N.beamIntensity : N.headlightIntensity;
}

/**
 * Tyre with a rounded shoulder profile and sidewall, a dished multi-spoke rim and a hub.
 * Axis along X, centred at the origin. The spokes make rotation readable at any detail.
 */
function buildWheel(b: GeoBuilder, R: number, hi: boolean) {
  const tw = 0.27, rimR = R * 0.68;
  const seg = hi ? 32 : 12;
  // tyre: lathe of the cross-section (radius, axial position), revolved around the axle
  const h = tw / 2;
  const prof = [
    [rimR * 1.02, -h + 0.02], [R * 0.86, -h], [R * 0.95, -h + 0.012], [R * 0.995, -h + 0.04], [R, -h + 0.075],
    [R, h - 0.075], [R * 0.995, h - 0.04], [R * 0.95, h - 0.012], [R * 0.86, h], [rimR * 1.02, h - 0.02],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const tyre = new THREE.LatheGeometry(prof, seg).rotateZ(Math.PI / 2);
  b.setColor(0x121214);
  b.geometry(tyre, new THREE.Matrix4());
  // tread blocks: thin raised ribs across the contact patch
  b.setColor(0x0b0b0c);
  const ribs = hi ? 28 : 0;
  const rib = new THREE.BoxGeometry(tw - 0.1, 0.012, hi ? 0.035 : 0.05);
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * Math.PI * 2;
    b.geometry(rib, new THREE.Matrix4().makeRotationX(a).multiply(new THREE.Matrix4().makeTranslation(0, R + 0.002, 0)));
  }
  // rim barrel (dark, recessed) and outer lip on both faces
  b.setColor(0x2a2b2f);
  b.geometry(new THREE.CylinderGeometry(rimR, rimR, tw * 0.8, seg, 1, true).rotateZ(Math.PI / 2), new THREE.Matrix4());
  b.setColor(0xc4c9cf);
  for (const sx of [-1, 1]) {
    const face = sx * tw * 0.36;
    b.geometry(new THREE.TorusGeometry(rimR, 0.022, hi ? 4 : 3, seg).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(face, 0, 0));
    // dished face: a shallow cone from the lip to the hub
    const dish = new THREE.CylinderGeometry(rimR * 0.3, rimR * 0.98, 0.04, seg, 1, true).rotateZ(-sx * Math.PI / 2);
    b.setColor(0x55585e);
    b.geometry(dish, new THREE.Matrix4().makeTranslation(face - sx * 0.03, 0, 0));
    // spokes: twin bars, bright, from hub to lip
    b.setColor(0xd2d6db);
    const spokes = hi ? 6 : 5;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      for (const off of hi ? [-0.035, 0.035] : [0]) {
        const sp = new THREE.BoxGeometry(0.035, rimR * 0.78, hi ? 0.03 : 0.06);
        const m = new THREE.Matrix4().makeTranslation(face, 0, 0)
          .multiply(new THREE.Matrix4().makeRotationX(a))
          .multiply(new THREE.Matrix4().makeTranslation(0, rimR * 0.55, off));
        b.geometry(sp, m);
      }
    }
    // hub cap and lug nuts
    b.setColor(0x8d9298);
    b.geometry(new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.26, 0.05, hi ? 12 : 6).rotateZ(Math.PI / 2), new THREE.Matrix4().makeTranslation(face, 0, 0));
    if (hi) {
      b.setColor(0x3a3c40);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.geometry(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6).rotateZ(Math.PI / 2),
          new THREE.Matrix4().makeTranslation(face + sx * 0.02, Math.cos(a) * rimR * 0.15, Math.sin(a) * rimR * 0.15));
      }
    }
  }
}
