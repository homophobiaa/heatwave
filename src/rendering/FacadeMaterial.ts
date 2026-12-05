import * as THREE from 'three';
import { NOISE_GLSL, GLOBAL_UNIFORMS } from './shaderChunks';

/**
 * Procedural facade material.
 * attributes:
 *  aWin   (cellW, cellH, winW fraction, winH fraction)
 *  aWin2  (style, groundTopY, faceWidth, storefront)
 *  aGlass (glass rgb, topLimitY)
 * styles: 0 plain, 1 punched windows, 2 curtain wall, 3 ribbon windows, 5 solid glass
 */
export function createFacadeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = GLOBAL_UNIFORMS.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aWin; attribute vec4 aWin2; attribute vec4 aGlass;
        varying vec4 vWin; varying vec4 vWin2; varying vec4 vGlass; varying vec2 vFUv; varying vec3 vFW; varying vec3 vFN;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vWin = aWin; vWin2 = aWin2; vGlass = aGlass; vFUv = uv;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vFW = (modelMatrix * vec4(transformed, 1.0)).xyz; vFN = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        varying vec4 vWin; varying vec4 vWin2; varying vec4 vGlass; varying vec2 vFUv; varying vec3 vFW; varying vec3 vFN;
        ${NOISE_GLSL}
        float fGlass; float fRough; vec3 fEmit;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          fGlass = 0.0; fRough = 0.85; fEmit = vec3(0.0);
          float style = vWin2.x;
          vec3 wall = diffuseColor.rgb;
          float vert = 1.0 - abs(vFN.y);
          // stucco variation + grime near ground
          float n = vnoise(vFW.xz * 0.9 + vFW.y * 0.7) * 0.5 + vnoise(vFW.xy * 0.13 + vFW.z * 0.11) * 0.5;
          wall *= 0.93 + 0.1 * n;
          wall *= mix(1.0, 0.82 + 0.18 * smoothstep(0.0, 2.5, vFW.y), vert);
          diffuseColor.rgb = wall;
          if (vert > 0.5 && style > 0.5) {
            vec2 uv = vFUv;
            float cellW = vWin.x, cellH = vWin.y;
            float gTop = vWin2.y;
            float W = vWin2.z;
            float nC = max(floor(W / cellW), 1.0);
            float margin = (W - nC * cellW) * 0.5;
            float u = uv.x - margin;
            float y = uv.y - gTop;
            bool inside = u > 0.0 && u < nC * cellW && y > 0.0 && uv.y < vGlass.w;
            if (style > 4.5) {
              fGlass = 1.0;
              diffuseColor.rgb = vGlass.rgb * 0.5;
            } else if (inside) {
              vec2 c = vec2(u / cellW, y / cellH);
              vec2 id = floor(c); vec2 f = fract(c);
              float hw = vWin.z * 0.5, hh = vWin.w * 0.5;
              vec2 d = abs(f - 0.5) - vec2(hw, hh);
              float aaX = fwidth(c.x) * 1.5, aaY = fwidth(c.y) * 1.5;
              float win = (1.0 - smoothstep(-aaX, aaX, d.x)) * (1.0 - smoothstep(-aaY, aaY, d.y));
              float rnd = hash12(id + vec2(floor(vFW.x * 0.05), floor(vFW.z * 0.05)) * 7.0 + vGlass.w);
              if (style > 1.5 && style < 2.5) {
                // curtain wall: spandrel bands + mullions
                vec3 g = vGlass.rgb * (0.38 + 0.14 * rnd);
                float frame = 1.0 - win;
                diffuseColor.rgb = mix(g, wall * 0.55, frame);
                fGlass = win * 0.95 + frame * 0.35;
                float lit = step(0.42, rnd) * uNight;
                fEmit = vec3(0.85, 0.92, 1.0) * lit * win * (0.6 + 0.8 * hash12(id * 1.7 + 4.0)) * 1.1;
              } else {
                // punched / ribbon windows with recess shading and frames
                float frameW = 0.06;
                vec2 dd = abs(f - 0.5) - vec2(hw + frameW, hh + frameW);
                float frameM = (1.0 - smoothstep(0.0, aaX, dd.x)) * (1.0 - smoothstep(0.0, aaY, dd.y)) - win;
                vec3 g = vGlass.rgb * 0.42;
                float blinds = step(0.72, rnd);
                g = mix(g, vec3(0.75, 0.72, 0.66), blinds * 0.6);
                // recess shadow along top & side
                float sh = smoothstep(hh, hh - 0.12, f.y - 0.5) ;
                float shadow = mix(0.45, 1.0, 1.0 - (1.0 - sh));
                vec3 col = mix(wall, g * shadow, win);
                col = mix(col, mix(wall, vec3(0.95), 0.6), clamp(frameM, 0.0, 1.0));
                diffuseColor.rgb = col;
                fGlass = win * (1.0 - blinds * 0.7);
                float lit = step(0.5, rnd) * uNight;
                vec3 warm = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.86, 0.6), hash12(id + 9.0));
                fEmit = warm * lit * win * (0.7 + 0.6 * hash12(id * 3.1)) * 1.2;
              }
            } else if (style > 1.5 && style < 2.5 && uv.y > gTop && uv.y < vGlass.w) {
              diffuseColor.rgb = wall * 0.6;
            }
            // storefront glazing on the ground floor
            if (vWin2.w > 0.5 && uv.y > 0.35 && uv.y < gTop - 0.9 && uv.x > 0.6 && uv.x < W - 0.6) {
              float mull = step(0.06, abs(fract(uv.x / 3.2) - 0.5) - 0.0) ;
              float cell = floor(uv.x / 3.2);
              float r2 = hash12(vec2(cell, floor(vFW.x + vFW.z)));
              diffuseColor.rgb = mix(wall * 0.4, vGlass.rgb * 0.3 + vec3(0.03), mull);
              fGlass = mull * 0.9;
              fEmit = vec3(1.0, 0.8, 0.55) * mull * (0.35 + 0.65 * uNight) * (0.5 + r2) * mix(0.08, 1.4, uNight);
            }
          }
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.06, fGlass);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.85, fGlass);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += fEmit;`);
  };
  return mat;
}
