import * as THREE from 'three';
import { NOISE_GLSL } from './shaderChunks';

export const SKY_UNIFORMS = {
  uSkyTop: { value: new THREE.Color(0.1, 0.3, 0.72) },
  uSkyHorizon: { value: new THREE.Color(1.0, 0.62, 0.45) },
  uSkyBottom: { value: new THREE.Color(0.55, 0.45, 0.45) },
  uSunDir: { value: new THREE.Vector3(0.5, 0.2, 0.8).normalize() },
  uSunColor: { value: new THREE.Color(1.0, 0.72, 0.45) },
  uSunGlow: { value: 1.0 },
  uCloudLit: { value: new THREE.Color(1.0, 0.8, 0.7) },
  uCloudShade: { value: new THREE.Color(0.55, 0.45, 0.6) },
  uCloudCover: { value: 0.45 },
  uStars: { value: 0 },
  uTime: { value: 0 },
  uMoonDir: { value: new THREE.Vector3(-0.4, 0.5, -0.6).normalize() },
};

export const SKY_GLSL = /* glsl */ `
uniform vec3 uSkyTop; uniform vec3 uSkyHorizon; uniform vec3 uSkyBottom;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunGlow;
vec3 skyGradient(vec3 dir) {
  float y = dir.y;
  float t = pow(clamp(y, 0.0, 1.0), 0.33);
  vec3 col = mix(uSkyHorizon, uSkyTop, t);
  // pink band just above horizon
  col = mix(col, uSkyHorizon * vec3(1.05, 0.82, 0.92), exp(-max(y, 0.0) * 14.0) * 0.35);
  col = mix(col, uSkyBottom, smoothstep(0.0, -0.25, y));
  float sd = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 6.0) * 0.38 + pow(sd, 48.0) * 0.6) * uSunGlow;
  // horizon glow towards the sun
  float az = max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);
  col += uSunColor * pow(az, 3.0) * exp(-abs(y) * 7.0) * 0.35 * uSunGlow;
  return col;
}
`;

export function createSky() {
  const geo = new THREE.SphereGeometry(4500, 48, 24);
  const mat = new THREE.ShaderMaterial({
    uniforms: SKY_UNIFORMS,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uCloudCover; uniform float uStars; uniform float uTime; uniform vec3 uMoonDir;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = skyGradient(dir);
        // sun disc
        float sd = dot(dir, uSunDir);
        col += uSunColor * smoothstep(0.9993, 0.99965, sd) * 22.0 * uSunGlow;
        // stars
        if (uStars > 0.0 && dir.y > 0.0) {
          vec2 sp = dir.xz / (dir.y + 0.3) * 220.0;
          float st = step(0.9965, hash12(floor(sp))) * (0.5 + 0.5 * sin(uTime * 3.0 + hash12(floor(sp) + 3.0) * 40.0));
          col += vec3(st) * uStars * smoothstep(0.0, 0.25, dir.y) * 1.6;
          float md = dot(dir, uMoonDir);
          col += vec3(0.9, 0.93, 1.0) * smoothstep(0.9990, 0.9994, md) * 3.0 * uStars;
          col += vec3(0.25, 0.3, 0.45) * pow(max(md, 0.0), 30.0) * 0.4 * uStars;
        }
        // clouds
        if (dir.y > 0.0) {
          vec2 cp = dir.xz / (dir.y + 0.12) * 1.6 + vec2(uTime * 0.004, uTime * 0.0015);
          float n = fbm(cp * 1.3) * 0.65 + fbm(cp * 4.1 + 7.0) * 0.35;
          float cov = smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.25, n);
          float fade = smoothstep(0.0, 0.12, dir.y) * (1.0 - smoothstep(0.55, 0.95, dir.y) * 0.6);
          float lit = clamp(0.5 + 0.8 * dot(normalize(vec3(dir.x, 0.25, dir.z)), uSunDir), 0.0, 1.0);
          float thick = smoothstep(0.0, 0.5, n - (1.0 - uCloudCover));
          vec3 cc = mix(uCloudShade, uCloudLit, lit * (1.0 - thick * 0.5));
          cc += uSunColor * pow(max(sd, 0.0), 10.0) * 0.8 * uSunGlow;
          col = mix(col, cc, cov * fade * 0.9);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}
