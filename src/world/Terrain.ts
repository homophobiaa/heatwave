import * as THREE from 'three';
import { WORLD_HALF, WATER_LEVEL, terrainHeight, sandFactor, urbanFactor, landSD } from './geo';
import { NOISE_GLSL, GLOBAL_UNIFORMS } from '../rendering/shaderChunks';
import { GROUND_GLSL, bindGround } from '../rendering/GroundTextures';
import { SKY_GLSL, SKY_UNIFORMS } from '../rendering/Sky';

export function createTerrain() {
  const size = WORLD_HALF * 2;
  const seg = 400;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const ground = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    ground[i * 3] = sandFactor(x, z);
    ground[i * 3 + 1] = urbanFactor(x, z);
    ground[i * 3 + 2] = Math.max(-1, Math.min(1, landSD(x, z) / 30));
  }
  geo.setAttribute('aGround', new THREE.BufferAttribute(ground, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  mat.onBeforeCompile = (sh) => {
    bindGround(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aGround; varying vec3 vGround; varying vec3 vWPt;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vGround = aGround; vWPt = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGround; varying vec3 vWPt;
        ${NOISE_GLSL}
        ${GROUND_GLSL}
        vec2 gTN; float gRough; float gNStr;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 p = vWPt.xz;
          float dist = distance(vWPt, cameraPosition);
          float n1 = fbm(p * 0.05);
          float n2 = fbm(p * 0.6);
          float n3 = vnoise(p * 3.0);
          float sandF = smoothstep(0.3, 0.7, vGround.x + (n2 - 0.5) * 0.35);
          float urbF = smoothstep(0.35, 0.65, vGround.y + (n1 - 0.5) * 0.2);
          float wet = smoothstep(-0.12, -0.32, vWPt.y);
          float under = smoothstep(-0.25, -1.5, vWPt.y);
          gTN = vec2(0.0); gRough = 0.95; gNStr = 0.0;
          vec3 c;
          gBegin(p);
          if (uGroundOn > 0.5) {
            // Only the layers a pixel shows are sampled: a height blend at weight 0 or 1 returns one
            // input exactly, so skipping the other is invisible (most pixels need one or two layers).
            GS gr, sand, fin;
            if (sandF < 1.0) {
              GS grass, paved;
              if (urbF < 1.0) {
                // lawn with worn, dusty patches; low-frequency hue drift so big fields never look tiled
                grass = gLayer(p, 3.1, 0.0, dist);
                float worn = smoothstep(0.52, 0.78, fbm(p * 0.035 + 4.0) + (n2 - 0.5) * 0.25);
                if (worn > 0.0) grass = gHeightMix(grass, gLayer(p, 4.2, 1.0, dist), worn * 0.85, 3.0);
                // the scans hold thin white straws: once a pixel covers more than a few texels they
                // are thinner than a pixel and pop in and out as the view moves (the lawn sparkles).
                // Compress those highlights as the footprint grows; up close they stay as scanned.
                float foot = max(length(gDx), length(gDy));
                float tame = smoothstep(0.004, 0.02, foot);
                float gl = dot(grass.c, vec3(0.2126, 0.7152, 0.0722));
                float cap = 0.16;
                if (gl > cap && tame > 0.0) grass.c *= mix(1.0, (cap + (gl - cap) * 0.3) / gl, tame);
                grass.c *= mix(vec3(0.92, 1.12, 0.78), vec3(1.08, 1.04, 0.86), smoothstep(0.3, 0.75, n1)) * (0.9 + 0.2 * n2);
              }
              if (urbF > 0.0) {
                // urban ground: concrete slabs with stretches of setts
                float sett = smoothstep(0.55, 0.7, fbm(p * 0.02 + 9.0));
                if (sett < 1.0) paved = gLayer(p, 4.0, 6.0, dist);
                if (sett > 0.0) { GS pv = gLayer(p, 2.6, 7.0, dist); if (sett >= 1.0) paved = pv; else paved = gHeightMix(paved, pv, sett, 4.0); }
                paved.c *= vec3(1.04, 1.0, 0.95);
              }
              if (urbF <= 0.0) gr = grass; else if (urbF >= 1.0) gr = paved; else gr = gHeightMix(grass, paved, urbF, 4.0);
            }
            if (sandF > 0.0) {
              // beach: rippled dry sand up the beach, fine damp sand by the water
              float shore = clamp(smoothstep(0.16, 0.03, vGround.z) + wet, 0.0, 1.0);
              if (shore < 1.0) sand = gLayer(p, 5.5, 2.0, dist);
              if (shore > 0.0) { GS s2 = gLayer(p, 2.4, 3.0, dist); if (shore >= 1.0) sand = s2; else sand = gHeightMix(sand, s2, shore, 2.5); }
              sand.c = sand.c * vec3(1.13, 1.08, 1.0) * (0.95 + 0.1 * n1);
              sand.c = mix(sand.c, sand.c * vec3(0.66, 0.62, 0.58), wet);
            }
            if (sandF <= 0.0) fin = gr; else if (sandF >= 1.0) fin = sand; else fin = gHeightMix(gr, sand, sandF, 3.0);
            c = fin.c;
            gTN = fin.n;
            gNStr = mix(1.0, 0.6, sandF) * (1.0 - under);
            gRough = mix(mix(0.97, 0.9, urbF), mix(0.96, 0.55, wet), sandF);
          } else {
            vec3 grassA = vec3(0.20, 0.33, 0.08);
            vec3 grassB = vec3(0.36, 0.40, 0.14);
            vec3 grass = mix(grassA, grassB, smoothstep(0.35, 0.7, n1)) * (0.82 + 0.3 * n2 + 0.08 * n3);
            vec3 sandC = vec3(0.93, 0.82, 0.62) * (0.92 + 0.1 * n2 + 0.05 * n3);
            sandC = mix(sandC, vec3(0.62, 0.52, 0.38), wet);
            vec3 paved = vec3(0.70, 0.66, 0.60) * (0.88 + 0.14 * n2);
            vec2 tile = abs(fract(p / 3.0) - 0.5);
            paved *= 1.0 - 0.12 * smoothstep(0.47, 0.5, max(tile.x, tile.y));
            c = mix(grass, paved, urbF);
            c = mix(c, sandC, sandF);
          }
          // underwater / seawall
          c = mix(c, mix(vec3(0.75, 0.68, 0.5), vec3(0.32, 0.36, 0.3), smoothstep(-1.0, -4.0, vWPt.y)), under);
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gRough;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gNStr > 0.0) {
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          normal = normalize((viewMatrix * vec4(gApplyNormal(nW, gTN, gNStr), 0.0)).xyz);
        }`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Heightmap texture of the sea floor for the water shader */
function createDepthTexture() {
  const N = 512;
  const data = new Float32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = -WORLD_HALF + ((i + 0.5) / N) * WORLD_HALF * 2;
      const z = -WORLD_HALF + ((j + 0.5) / N) * WORLD_HALF * 2;
      data[j * N + i] = terrainHeight(x, z);
    }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.FloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export const WATER_UNIFORMS = {
  uFogColor: { value: new THREE.Color() },
  uFogDensity: { value: 0.0006 },
  uShallow: { value: new THREE.Color(0.1, 0.78, 0.72) },
  uDeep: { value: new THREE.Color(0.02, 0.22, 0.42) },
  uWaterLight: { value: 1.0 },
};

export function createWater() {
  const geo = new THREE.PlaneGeometry(14000, 14000, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const depthTex = createDepthTexture();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      ...SKY_UNIFORMS,
      ...WATER_UNIFORMS,
      uTime: GLOBAL_UNIFORMS.uTime,
      uNight: GLOBAL_UNIFORMS.uNight,
      uDepth: { value: depthTex },
      uHalf: { value: WORLD_HALF },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWP;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWP;
      uniform float uTime; uniform float uNight;
      uniform sampler2D uDepth; uniform float uHalf;
      uniform vec3 uFogColor; uniform float uFogDensity;
      uniform vec3 uShallow; uniform vec3 uDeep; uniform float uWaterLight;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      vec2 waveGrad(vec2 p, float t) {
        vec2 g = vec2(0.0);
        // directional swell
        vec2 d1 = normalize(vec2(-1.0, 0.25)); float f1 = 0.09;
        g += d1 * cos(dot(d1, p) * f1 + t * 1.1) * 0.12;
        vec2 d2 = normalize(vec2(-0.7, -0.6)); float f2 = 0.21;
        g += d2 * cos(dot(d2, p) * f2 + t * 1.7) * 0.07;
        vec2 d3 = normalize(vec2(0.3, -1.0)); float f3 = 0.47;
        g += d3 * cos(dot(d3, p) * f3 + t * 2.4) * 0.05;
        // ripples via noise derivative
        float e = 0.35;
        vec2 q = p * 0.55 + vec2(t * 0.35, t * 0.22);
        float n0 = vnoise(q), nx = vnoise(q + vec2(e, 0.0)), nz = vnoise(q + vec2(0.0, e));
        g += vec2(nx - n0, nz - n0) / e * 0.22;
        vec2 q2 = p * 1.7 - vec2(t * 0.6, t * 0.4);
        float m0 = vnoise(q2), mx = vnoise(q2 + vec2(e, 0.0)), mz = vnoise(q2 + vec2(0.0, e));
        g += vec2(mx - m0, mz - m0) / e * 0.1;
        return g;
      }
      void main() {
        vec2 uv = (vWP.xz + uHalf) / (2.0 * uHalf);
        float floorH = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? -12.0 : texture2D(uDepth, uv).r;
        float depth = max(${WATER_LEVEL.toFixed(2)} - floorH, 0.0);
        vec3 V = normalize(cameraPosition - vWP);
        float dist = length(cameraPosition - vWP);
        vec2 g = waveGrad(vWP.xz, uTime);
        float calm = mix(0.35, 1.0, smoothstep(0.3, 6.0, depth));
        float fadeDetail = 1.0 - smoothstep(200.0, 1600.0, dist) * 0.75;
        vec3 N = normalize(vec3(-g.x * calm * fadeDetail, 1.0, -g.y * calm * fadeDetail));
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        vec3 refl = skyGradient(R);
        float shallowT = smoothstep(0.4, 9.0, depth);
        vec3 body = mix(uShallow, uDeep, shallowT);
        float sunAmt = clamp(uSunDir.y * 3.0, 0.0, 1.0);
        body *= mix(0.15, 1.0, uWaterLight) * (0.75 + 0.35 * max(dot(N, uSunDir), 0.0));
        // subsurface brightening on wave faces toward sun
        body += uShallow * 0.12 * pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 3.0) * sunAmt * (1.0 - shallowT);
        vec3 col = mix(body, refl, fres * 0.85);
        // sun glints
        float spec = pow(max(dot(R, uSunDir), 0.0), 700.0) * 40.0 + pow(max(dot(R, uSunDir), 0.0), 60.0) * 0.6;
        col += uSunColor * spec * sunAmt;
        // shoreline foam
        float foamBand = 1.0 - smoothstep(0.0, 0.55, depth);
        float fn = vnoise(vWP.xz * 0.7 + vec2(uTime * 0.3, 0.0)) * 0.6 + vnoise(vWP.xz * 2.3 - uTime * 0.2) * 0.4;
        float waves = 0.5 + 0.5 * sin(depth * 9.0 - uTime * 1.6 + fn * 3.0);
        float foam = foamBand * smoothstep(0.45, 0.75, fn * waves + foamBand * 0.25);
        col = mix(col, vec3(1.0, 0.98, 0.95) * mix(0.25, 1.0, uWaterLight), foam * 0.85);
        float alpha = mix(0.55, 1.0, smoothstep(0.05, 1.6, depth));
        alpha = max(alpha, foam);
        // fog
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, fogF);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_LEVEL;
  mesh.renderOrder = 1;
  return mesh;
}
