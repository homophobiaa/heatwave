import * as THREE from 'three';
import { RoadNetwork, ROAD_Y, SIDEWALK_Y } from './RoadNetwork';
import { KINDS, type RoadEdge, type RoadPoint } from './roadTypes';
import { GeoBuilder } from '../../utils/GeoBuilder';
import { terrainHeight } from '../geo';
import { GROUND_GLSL, bindGround } from '../../rendering/GroundTextures';
import { NOISE_GLSL } from '../../rendering/shaderChunks';
import type { StaticColliders } from '../../physics/Colliders';

interface ChainPt extends RoadPoint {}
export interface Chain { edges: { e: RoadEdge; dir: 1 | -1 }[]; pts: ChainPt[]; length: number; startNode: number; endNode: number; kind: RoadEdge['kind'] }

export function buildChains(net: RoadNetwork): Chain[] {
  const visited = new Set<number>();
  const chains: Chain[] = [];
  const breaking = (nid: number) => {
    const n = net.nodes[nid];
    return n.edges.length !== 2 || n.trim > 0;
  };
  const walk = (start: number, ei: number) => {
    const list: { e: RoadEdge; dir: 1 | -1 }[] = [];
    let cur = start;
    let e = net.edges[ei];
    for (;;) {
      visited.add(e.id);
      const dir: 1 | -1 = e.a === cur ? 1 : -1;
      list.push({ e, dir });
      cur = dir === 1 ? e.b : e.a;
      if (breaking(cur)) break;
      const next = net.nodes[cur].edges.find((x) => x !== e.id && !visited.has(x));
      if (next === undefined) break;
      e = net.edges[next];
    }
    // concatenate points
    const pts: ChainPt[] = [];
    let s = 0;
    for (const { e, dir } of list) {
      const src = dir === 1 ? e.pts : e.pts.slice().reverse();
      for (let i = 0; i < src.length; i++) {
        const p = src[i];
        if (pts.length && i === 0) continue;
        if (pts.length) {
          const q = pts[pts.length - 1];
          s += Math.hypot(p.x - q.x, p.z - q.z);
        }
        pts.push({ x: p.x, z: p.z, h: p.h, s, tx: p.tx * dir, tz: p.tz * dir });
      }
    }
    chains.push({ edges: list, pts, length: s, startNode: start, endNode: cur, kind: list[0].e.kind });
  };
  for (const n of net.nodes) {
    if (!breaking(n.id) || n.edges.length === 0) continue;
    for (const ei of n.edges) if (!visited.has(ei)) walk(n.id, ei);
  }
  for (const e of net.edges) if (!visited.has(e.id)) walk(e.a, e.id);
  return chains;
}

/** cut polyline between s0 and s1 */
function cutPts(pts: ChainPt[], s0: number, s1: number): ChainPt[] {
  const out: ChainPt[] = [];
  const lerpP = (a: ChainPt, b: ChainPt, s: number): ChainPt => {
    const t = (s - a.s) / (b.s - a.s || 1);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t, s, tx: a.tx, tz: a.tz };
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (b.s < s0 || a.s > s1) continue;
    if (!out.length) out.push(a.s >= s0 ? a : lerpP(a, b, s0));
    if (b.s <= s1) out.push(b);
    else { out.push(lerpP(a, b, s1)); break; }
  }
  return out;
}

export function createRoadMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0 });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -6;
  mat.onBeforeCompile = (sh) => {
    bindGround(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aRoad; attribute vec4 aEnds;
        varying vec4 vRoad; varying vec4 vEnds; varying vec2 vRUv; varying vec3 vWP;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vRoad = aRoad; vEnds = aEnds; vRUv = uv;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vRoad; varying vec4 vEnds; varying vec2 vRUv; varying vec3 vWP;
        ${NOISE_GLSL}
        ${GROUND_GLSL}
        float lineMask(float x, float c, float w) { float d = abs(x - c); float aa = fwidth(x) * 1.2; return 1.0 - smoothstep(w * 0.5 - aa, w * 0.5 + aa, d); }
        float gRoadPaint; float gWear; vec2 gTN; float gRough; float gNStr;
        // distance to the nearest Voronoi edge (cells of 1 unit): crack networks
        float vEdge(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 mr = vec2(0.0); float md = 8.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y)), o = vec2(hash12(i + g), hash12(i + g + 19.7));
            vec2 rr = g + o - f; float d = dot(rr, rr);
            if (d < md) { md = d; mr = rr; }
          }
          md = 8.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y)), o = vec2(hash12(i + g), hash12(i + g + 19.7));
            vec2 rr = g + o - f;
            if (dot(mr - rr, mr - rr) > 0.0001) md = min(md, dot(0.5 * (mr + rr), normalize(rr - mr)));
          }
          return md;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float n1 = fbm(vWP.xz * 0.35);
          float n2 = vnoise(vWP.xz * 2.7);
          float n3 = vnoise(vWP.xz * 0.05);
          vec3 asph = vec3(0.115, 0.112, 0.118) * (0.86 + 0.22 * n1 + 0.07 * n2) * (0.92 + 0.16 * n3);
          float patchN = smoothstep(0.62, 0.66, vnoise(vWP.xz * 0.08 + 13.0));
          gTN = vec2(0.0); gNStr = 0.0; gRough = 0.93;
          gBegin(vWP.xz);
          if (uGroundOn > 0.5) {
            float dist = distance(vWP, cameraPosition);
            // weathered grey asphalt, darker fresher stretches, and a drift over hundreds of metres
            GS A = gLayer(vWP.xz, 3.6, 4.0, dist);
            float fresh = smoothstep(0.45, 0.7, fbm(vWP.xz * 0.012 + 3.0));
            // the darker asphalt is only sampled where it shows
            if (fresh > 0.0) A = gHeightMix(A, gLayer(vWP.xz, 3.0, 5.0, dist), fresh * 0.8, 3.0);
            asph = A.c * vec3(0.62, 0.62, 0.66) * (0.9 + 0.18 * n3);
            gTN = A.n; gNStr = 0.9;
            // repair patches: sealed rectangles in the lanes, crisp edged and darker
            float cell = floor(vRUv.y / 9.0);
            float ph = hash12(vec2(cell, floor(vEnds.x)));
            if (ph > 0.72 && vEnds.w < 1.5) {
              float c0 = (hash12(vec2(cell, 3.1)) - 0.5) * vRoad.w, w0 = 0.8 + 1.6 * hash12(vec2(cell, 5.7));
              float z0 = cell * 9.0 + 1.0 + 4.0 * hash12(vec2(cell, 8.3)), l0 = 1.2 + 3.0 * hash12(vec2(cell, 1.9));
              vec2 dd = abs(vec2(vRUv.x - c0, vRUv.y - z0 - l0 * 0.5)) - vec2(w0, l0) * 0.5;
              float md = max(dd.x, dd.y), aa = fwidth(vRUv.y) * 1.5;
              float inP = 1.0 - smoothstep(-aa, aa, md);
              GS P = gLayer(vWP.xz + 31.0, 2.6, 5.0, dist);
              asph = mix(asph, P.c * vec3(0.5, 0.5, 0.53) * (0.85 + 0.3 * n2), inP);
              gTN = mix(gTN, P.n * 0.6, inP);
              asph *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.03 + aa, abs(md)));
              patchN = 0.0;
            }
            // cracks: a Voronoi network where a slow noise says the surface is tired
            float tired = smoothstep(0.62, 0.8, fbm(vWP.xz * 0.035 + 11.0));
            if (tired > 0.0 && dist < 120.0) {
              float e = vEdge(vWP.xz * 0.3);
              float w = 0.006 + 0.012 * vnoise(vWP.xz * 3.0);
              float aa = fwidth(e) * 1.2;
              float crack = (1.0 - smoothstep(w - aa, w + aa, e)) * tired * step(0.55, vnoise(vWP.xz * 0.7)) * (1.0 - smoothstep(60.0, 120.0, dist));
              // alligator cracking in the worst spots
              float e2 = vEdge(vWP.xz * 1.8);
              float aa2 = fwidth(e2) * 1.2;
              crack = max(crack, (1.0 - smoothstep(0.012 - aa2, 0.012 + aa2, e2)) * smoothstep(0.9, 1.0, tired + 0.15 * n1) * (1.0 - smoothstep(30.0, 70.0, dist)));
              asph *= 1.0 - 0.45 * crack;
              gRough = mix(gRough, 1.0, crack);
              gTN *= 1.0 - 0.5 * crack;
            }
          }
          asph = mix(asph, asph * 0.72, patchN * 0.7);
          float flag = vEnds.w;
          float u = vRUv.x, v = vRUv.y;
          float au = abs(u);
          float lanes = vRoad.x, laneW = vRoad.y, med = vRoad.z, hw = vRoad.w;
          float paint = 0.0; vec3 pcol = vec3(0.92);
          gWear = 0.0;
          if (flag < 1.5) {
            float edgeU = med * 0.5 + lanes * laneW + 0.2;
            // tyre wear in lane centres
            for (int k = 0; k < 3; k++) {
              if (float(k) >= lanes) break;
              float c = med * 0.5 + (float(k) + 0.5) * laneW;
              gWear = max(gWear, lineMask(au, c - 0.85, 0.55) + lineMask(au, c + 0.85, 0.55));
            }
            asph *= 1.0 - 0.18 * gWear;
            // oil drips between the wheel tracks
            for (int k = 0; k < 3; k++) {
              if (float(k) >= lanes) break;
              float c = med * 0.5 + (float(k) + 0.5) * laneW;
              float oil = lineMask(au, c, 0.9) * smoothstep(0.55, 0.8, vnoise(vec2(au * 2.0, v * 0.6) + float(k) * 9.0));
              asph *= 1.0 - 0.25 * oil;
              gRough -= 0.25 * oil;
            }
            float edge = lineMask(au, edgeU, 0.16);
            paint = max(paint, edge);
            if (med < 0.1) {
              float y = max(lineMask(au, 0.13, 0.11), 0.0);
              if (y > 0.0) { pcol = mix(pcol, vec3(0.95, 0.68, 0.08), step(0.01, y)); paint = max(paint, y); }
            } else if (med > 3.0) {
              float g = 1.0 - smoothstep(med * 0.5 - 0.55, med * 0.5 - 0.45, au);
              float curb = lineMask(au, med * 0.5 - 0.25, 0.42);
              vec3 grass = vec3(0.16, 0.30, 0.07) * (0.75 + 0.5 * n1);
              asph = mix(asph, grass, g);
              asph = mix(asph, vec3(0.75, 0.73, 0.68), curb);
            } else {
              float y = lineMask(au, med * 0.5 - 0.1, 0.14);
              if (y > 0.0) { pcol = vec3(0.95, 0.68, 0.08); paint = max(paint, y); }
            }
            // dashed dividers
            float dash = step(fract(v / 12.0), 0.27);
            for (int k = 1; k < 3; k++) {
              if (float(k) >= lanes) break;
              float c = med * 0.5 + float(k) * laneW;
              paint = max(paint, lineMask(au, c, 0.13) * dash);
            }
            // crosswalks + stop lines
            float L = vEnds.x;
            float zebra = step(0.5, fract(u / 1.1 + 0.25)) * step(au, edgeU);
            if (vEnds.y > 0.5) {
              paint = max(paint, zebra * step(1.0, v) * step(v, 4.2));
              paint = max(paint, step(5.0, v) * step(v, 5.45) * step(u, -med*0.5) * step(-edgeU, u));
            }
            if (vEnds.z > 0.5) {
              float ve = L - v;
              paint = max(paint, zebra * step(1.0, ve) * step(ve, 4.2));
              paint = max(paint, step(5.0, ve) * step(ve, 5.45) * step(med*0.5, u) * step(u, edgeU));
            }
            if (flag > 0.5 && au > edgeU + 0.3) asph *= 0.9;
          }
          // paint wear
          paint *= 0.75 + 0.25 * smoothstep(0.2, 0.7, vnoise(vWP.xz * 1.3));
          gRoadPaint = paint;
          diffuseColor.rgb = mix(asph, pcol, paint);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(gRough, 0.62, gRoadPaint) - gWear * 0.12;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gNStr > 0.0) {
          // paint fills the grain: lines are flatter than the asphalt round them
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          normal = normalize((viewMatrix * vec4(gApplyNormal(nW, gTN, gNStr * (1.0 - 0.6 * gRoadPaint)), 0.0)).xyz);
        }`);
  };
  return mat;
}

export function createConcreteMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  mat.onBeforeCompile = (sh) => {
    bindGround(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
      varying vec3 vWP2; varying vec2 vUv2;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
      vUv2 = uv;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      vWP2 = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
      varying vec3 vWP2; varying vec2 vUv2;
      ${NOISE_GLSL}
      ${GROUND_GLSL}
      vec2 gTN; float gNStr; float gRough;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float n = fbm(vWP2.xz * 0.6 + vWP2.y * 0.3);
        gTN = vec2(0.0); gNStr = 0.0; gRough = 0.85;
        vec3 nG = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
        // concrete grain on the tops; the curb faces take it along their length
        vec2 q = abs(nG.y) > 0.6 ? vWP2.xz : vec2(vWP2.x + vWP2.z, vWP2.y);
        gBegin(q);
        if (uGroundOn > 0.5) {
          GS cc = gLayer(q, 3.2, 6.0, distance(vWP2, cameraPosition));
          float lum = dot(cc.c, vec3(0.333));
          diffuseColor.rgb *= mix(vec3(1.0), cc.c / max(0.2, lum) * (0.55 + 0.6 * lum), 0.85);
          gTN = cc.n; gNStr = abs(nG.y) > 0.6 ? 0.8 : 0.0;
          gRough = 0.88 - 0.08 * lum;
        }
        diffuseColor.rgb *= 0.88 + 0.2 * n;
        // paving joints (uv.y along, uv.x across)
        if (vUv2.x > 0.0) {
          float j1 = smoothstep(0.03, 0.0, abs(fract(vUv2.y / 1.6) - 0.5) - 0.47);
          diffuseColor.rgb *= 1.0 - 0.18 * j1;
          gTN.y += j1 * 0.5 * sign(fract(vUv2.y / 1.6) - 0.5);
          // grime along the joints and at the kerb edge
          diffuseColor.rgb *= 1.0 - 0.1 * smoothstep(0.6, 0.9, vnoise(vWP2.xz * 0.7));
        }
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gRough;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gNStr > 0.0) {
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          normal = normalize((viewMatrix * vec4(gApplyNormal(nW, gTN, gNStr), 0.0)).xyz);
        }`);
  };
  return mat;
}

/** Build road surface meshes, sidewalks, bridge decks/pillars; register barriers. */
export function buildRoadMeshes(net: RoadNetwork, colliders: StaticColliders) {
  const chains = buildChains(net);
  const road = new GeoBuilder();
  road.addAttr('aRoad', 4, [1, 3.5, 0, 5]);
  road.addAttr('aEnds', 4, [0, 0, 0, 0]);
  const walk = new GeoBuilder();
  const concrete = new GeoBuilder();

  const crossing = (nid: number) => {
    const n = net.nodes[nid];
    return n.edges.length >= 3 && n.h < 0.5 ? 1 : 0;
  };

  for (const ch of chains) {
    const k = KINDS[ch.kind];
    const hw = ch.edges[0].e.halfW;
    const t0 = net.nodes[ch.startNode].trim, t1 = net.nodes[ch.endNode].trim;
    const pts = cutPts(ch.pts, t0, ch.length - t1);
    if (pts.length < 2) continue;
    const L = pts[pts.length - 1].s - pts[0].s;
    road.set('aRoad', [k.lanes, k.laneW, k.median, hw]);
    road.set('aEnds', [L, crossing(ch.startNode), crossing(ch.endNode), ch.kind === 'highway' ? 1 : 0]);
    const s0 = pts[0].s;
    // asphalt ribbon
    const base = road.count;
    for (const p of pts) {
      const rx = -p.tz, rz = p.tx;
      const y = p.h + ROAD_Y;
      road.vert(p.x - rx * hw, y, p.z - rz * hw, 0, 1, 0, -hw, p.s - s0);
      road.vert(p.x + rx * hw, y, p.z + rz * hw, 0, 1, 0, hw, p.s - s0);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2;
      road.quadIdx(a, a + 1, a + 3, a + 2);
    }
    // sidewalks + curbs
    const sw = k.sidewalk;
    const elevatedAt = (p: ChainPt) => p.h - Math.max(-6, terrainHeight(p.x, p.z)) > 1.2;
    for (const side of [-1, 1]) {
      if (sw > 0) {
        const b0 = walk.count;
        for (const p of pts) {
          const rx = -p.tz * side, rz = p.tx * side;
          const yb = p.h + ROAD_Y, yt = p.h + SIDEWALK_Y;
          walk.setColor(0xb9b4aa);
          walk.vert(p.x + rx * hw, yb - 0.02, p.z + rz * hw, -rx, 0, -rz, -1, p.s);
          walk.vert(p.x + rx * hw, yt, p.z + rz * hw, -rx, 0, -rz, -1, p.s);
          walk.setColor(0xc9c2b4);
          walk.vert(p.x + rx * (hw + 0.35), yt, p.z + rz * (hw + 0.35), 0, 1, 0, -1, p.s);
          walk.setColor(0xd8d0c2);
          walk.vert(p.x + rx * (hw + 0.35), yt, p.z + rz * (hw + 0.35), 0, 1, 0, 1, p.s);
          walk.vert(p.x + rx * (hw + sw), yt, p.z + rz * (hw + sw), 0, 1, 0, 1, p.s);
          // outer drop (visible on bridges)
          walk.setColor(0xb0aa9e);
          walk.vert(p.x + rx * (hw + sw), yt, p.z + rz * (hw + sw), rx, 0, rz, -1, p.s);
          walk.vert(p.x + rx * (hw + sw), yt - 0.25, p.z + rz * (hw + sw), rx, 0, rz, -1, p.s);
        }
        const stride = 7;
        for (let i = 0; i < pts.length - 1; i++) {
          const a = b0 + i * stride, b = a + stride;
          const q = (p0: number, p1: number) => (side > 0 ? walk.quadIdx(a + p0, a + p1, b + p1, b + p0) : walk.quadIdx(a + p0, b + p0, b + p1, a + p1));
          q(0, 1); // curb face
          q(1, 2); // curb top strip
          q(3, 4); // walkway
          q(5, 6);
        }
      }
      // bridges / elevated: deck sides, jersey barriers, colliders
      const edgeOff = hw + (sw > 0 ? sw : 0);
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        if (!elevatedAt(p) && !elevatedAt(q)) continue;
        const rxp = -p.tz * side, rzp = p.tx * side;
        const rxq = -q.tz * side, rzq = q.tx * side;
        const top = sw > 0 ? SIDEWALK_Y : ROAD_Y;
        // deck fascia
        concrete.setColor(0xe8e2d6);
        const P = (pp: ChainPt, rx: number, rz: number, off: number, y: number) => [pp.x + rx * off, y, pp.z + rz * off];
        const fa = [P(p, rxp, rzp, edgeOff, p.h + top - 0.25), P(q, rxq, rzq, edgeOff, q.h + top - 0.25), P(q, rxq, rzq, edgeOff, q.h - 1.5), P(p, rxp, rzp, edgeOff, p.h - 1.5)];
        if (side > 0) concrete.quad([fa[3], fa[2], fa[1], fa[0]]); else concrete.quad([fa[0], fa[1], fa[2], fa[3]].reverse());
        // jersey barrier
        concrete.setColor(0xd9d3c7);
        const bo = edgeOff - 0.05, bi = edgeOff - 0.55;
        const bp = [P(p, rxp, rzp, bi, p.h + top), P(p, rxp, rzp, bi + 0.2, p.h + top + 0.85), P(p, rxp, rzp, bo, p.h + top + 0.95)];
        const bq = [P(q, rxq, rzq, bi, q.h + top), P(q, rxq, rzq, bi + 0.2, q.h + top + 0.85), P(q, rxq, rzq, bo, q.h + top + 0.95)];
        if (side > 0) {
          concrete.quad([bp[0], bq[0], bq[1], bp[1]].reverse());
          concrete.quad([bp[1], bq[1], bq[2], bp[2]].reverse());
        } else {
          concrete.quad([bp[0], bq[0], bq[1], bp[1]]);
          concrete.quad([bp[1], bq[1], bq[2], bp[2]]);
        }
        // collider
        const mx = (p.x + q.x) / 2 + ((rxp + rxq) / 2) * (edgeOff - 0.25);
        const mz = (p.z + q.z) / 2 + ((rzp + rzq) / 2) * (edgeOff - 0.25);
        const len = Math.hypot(q.x - p.x, q.z - p.z) + 0.6;
        const ang = Math.atan2(q.x - p.x, q.z - p.z);
        colliders.addBox(mx, mz, 0.3, len / 2, ang, Math.min(p.h, q.h) - 1.0, Math.max(p.h, q.h) + 1.2, 'barrier');
      }
    }
    // underside + pillars
    const w2 = hw + (sw > 0 ? sw : 0);
    let lastPillar = -1e9;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1];
      if (!elevatedAt(p) && !elevatedAt(q)) continue;
      concrete.setColor(0x9d978c);
      const rx = -p.tz, rz = p.tx, rxq = -q.tz, rzq = q.tx;
      concrete.quad([
        [p.x + rx * w2, p.h - 1.5, p.z + rz * w2], [q.x + rxq * w2, q.h - 1.5, q.z + rzq * w2],
        [q.x - rxq * w2, q.h - 1.5, q.z - rzq * w2], [p.x - rx * w2, p.h - 1.5, p.z - rz * w2],
      ]);
      const ground = terrainHeight(p.x, p.z);
      if (p.s - lastPillar > 38 && p.h - ground > 3.0) {
        lastPillar = p.s;
        const ang = Math.atan2(p.tx, p.tz);
        concrete.setColor(0xd4cec2);
        const bottom = Math.min(ground, -0.5) - 1;
        const height = p.h - 1.5 - bottom;
        const span = w2 * 0.55;
        for (const o of [-span, span]) {
          concrete.cylinder(p.x + rx * o, bottom, p.z + rz * o, 0.85, height, 14, false);
          colliders.addCircle(p.x + rx * o, p.z + rz * o, 0.9, bottom, p.h - 1.6, 'pillar');
        }
        concrete.setColor(0xc9c3b6);
        concrete.box(p.x, p.h - 2.1, p.z, w2 * 2 - 1, 1.2, 2.0, ang, [1, 1, 1, 1, 0, 1]);
      }
    }
  }

  // intersection hulls
  road.set('aEnds', [0, 0, 0, 2]);
  for (const n of net.nodes) {
    if (!n.hull) continue;
    const c = road.vert(n.x, n.h + ROAD_Y, n.z, 0, 1, 0, 999, 0);
    const first = road.count;
    for (const p of n.hull) road.vert(p.x, n.h + ROAD_Y, p.z, 0, 1, 0, 999, 0);
    for (let i = 0; i < n.hull.length; i++) {
      const a = first + i, b = first + ((i + 1) % n.hull.length);
      road.tri(c, b, a);
    }
    if (n.h > 1.5) {
      // pillar below elevated junction
      concrete.setColor(0xd4cec2);
      concrete.cylinder(n.x, -1, n.z, 1.6, n.h - 1.5 + 1, 16, false);
      colliders.addCircle(n.x, n.z, 1.7, -1, n.h - 1.6, 'pillar');
      concrete.setColor(0x9d978c);
      const xs = n.hull.map((p) => [p.x, n.h - 1.5, p.z]);
      for (let i = 1; i < xs.length - 1; i++) {
        const i0 = concrete.vert(xs[0][0], xs[0][1], xs[0][2], 0, -1, 0, 0, 0);
        const i1 = concrete.vert(xs[i][0], xs[i][1], xs[i][2], 0, -1, 0, 0, 0);
        const i2 = concrete.vert(xs[i + 1][0], xs[i + 1][1], xs[i + 1][2], 0, -1, 0, 0, 0);
        concrete.tri(i0, i1, i2);
      }
    }
  }

  const roadMesh = new THREE.Mesh(road.build(), createRoadMaterial());
  roadMesh.receiveShadow = true;
  const concMat = createConcreteMaterial();
  const walkMesh = new THREE.Mesh(walk.build(), concMat);
  walkMesh.receiveShadow = true;
  (walkMesh.material as THREE.Material).polygonOffset = true;
  const concreteMesh = new THREE.Mesh(concrete.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }));
  concreteMesh.castShadow = true;
  concreteMesh.receiveShadow = true;
  return { roadMesh, walkMesh, concreteMesh, chains };
}
