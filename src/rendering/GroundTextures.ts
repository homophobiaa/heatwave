import * as THREE from 'three';

/**
 * Photo-scanned ground layers (CC0 scans from ambientCG, built by scripts/build_ground_textures.py)
 * in two texture arrays: colour (sRGB) and detail (normal X, Y and height). Everything that draws
 * ground binds the same uniforms; until the images arrive (or if they never do) uGroundOn stays 0
 * and the shaders fall back to their procedural colours, so the game never waits on them.
 */
export const GROUND_LAYERS = ['grass', 'grassdirt', 'sand', 'sandfine', 'asphalt', 'asphaltdark', 'concrete', 'paving'] as const;
export const GL_LAYER = Object.fromEntries(GROUND_LAYERS.map((n, i) => [n, i])) as Record<(typeof GROUND_LAYERS)[number], number>;

const placeholder = (srgb: boolean) => {
  const t = new THREE.DataArrayTexture(new Uint8Array(4 * GROUND_LAYERS.length).fill(128), 1, 1, GROUND_LAYERS.length);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};

export const GROUND_UNIFORMS = {
  uGroundC: { value: placeholder(true) as THREE.DataArrayTexture },
  uGroundN: { value: placeholder(false) as THREE.DataArrayTexture },
  /** 0 until the layers are loaded */
  uGroundOn: { value: 0 },
  /** 0: one tap per layer; 1: anti-tiling (two rotated taps); 2: plus a far-distance scale */
  uGroundDetail: { value: 2 },
};

/** bind the shared ground uniforms into a material's shader */
export function bindGround(sh: { uniforms: Record<string, THREE.IUniform> }) {
  Object.assign(sh.uniforms, GROUND_UNIFORMS);
}

async function pixels(url: string, size: number) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const cv = new OffscreenCanvas(size, size);
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  cx.drawImage(bmp, 0, 0);
  bmp.close();
  return cx.getImageData(0, 0, size, size).data;
}

let loading: Promise<boolean> | null = null;

/** load every layer at the given size (px); resolves false (and keeps the fallback) on any failure */
export function loadGroundTextures(size = 1024, anisotropy = 8): Promise<boolean> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const n = GROUND_LAYERS.length, layer = size * size * 4;
      const col = new Uint8Array(layer * n), det = new Uint8Array(layer * n);
      const base = `${import.meta.env.BASE_URL}textures/ground/`;
      await Promise.all(GROUND_LAYERS.map(async (name, i) => {
        const [c, d] = await Promise.all([pixels(`${base}${name}_c.jpg`, size), pixels(`${base}${name}_n.jpg`, size)]);
        col.set(c, i * layer);
        det.set(d, i * layer);
      }));
      const mk = (data: Uint8Array, srgb: boolean) => {
        const t = new THREE.DataArrayTexture(data, size, size, n);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.generateMipmaps = true;
        t.anisotropy = anisotropy;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true;
        return t;
      };
      GROUND_UNIFORMS.uGroundC.value = mk(col, true);
      GROUND_UNIFORMS.uGroundN.value = mk(det, false);
      GROUND_UNIFORMS.uGroundOn.value = 1;
      return true;
    } catch (e) {
      console.warn('ground textures unavailable, using procedural ground', e);
      return false;
    }
  })();
  return loading;
}

/**
 * GLSL shared by the terrain, roads and pavements. gTap/gLayer return colour, a tangent-space
 * normal (x, y) and height; gLayer breaks up tiling with a second, rotated and offset tap blended
 * by low-frequency noise, and on the top setting fades in a coarser scale with distance.
 * Call gBegin(p) with the ground position before any gLayer (outside branches).
 * gApplyNormal bends a world-space normal by a tangent normal on the world XZ plane.
 * Needs NOISE_GLSL (vnoise, fbm) before it.
 */
export const GROUND_GLSL = /* glsl */ `
uniform highp sampler2DArray uGroundC;
uniform highp sampler2DArray uGroundN;
uniform float uGroundOn;
uniform float uGroundDetail;
struct GS { vec3 c; vec2 n; float h; };
// screen-space derivatives of the ground position, taken once in uniform control flow (gBegin) so
// layers can be sampled inside branches that skip the ones a pixel doesn't show
vec2 gDx, gDy;
void gBegin(vec2 p) { gDx = dFdx(p); gDy = dFdy(p); }
GS gTap(vec2 uv, float layer, vec2 dx, vec2 dy) {
  GS s;
  s.c = textureGrad(uGroundC, vec3(uv, layer), dx, dy).rgb;
  vec3 d = textureGrad(uGroundN, vec3(uv, layer), dx, dy).rgb;
  s.n = d.rg * 2.0 - 1.0;
  s.n.y = -s.n.y; // image rows run against +v
  s.h = d.b;
  return s;
}
GS gMix(GS a, GS b, float t) { GS s; s.c = mix(a.c, b.c, t); s.n = mix(a.n, b.n, t); s.h = mix(a.h, b.h, t); return s; }
/** blend two layers by their heights: the higher grain shows through the transition */
GS gHeightMix(GS a, GS b, float t, float sharp) {
  float ha = a.h + (1.0 - t) * 1.2, hb = b.h + t * 1.2;
  float k = clamp((hb - ha) * sharp + 0.5, 0.0, 1.0);
  return gMix(a, b, k);
}
GS gLayer(vec2 p, float scale, float layer, float dist) {
  vec2 uv = p / scale, dx = gDx / scale, dy = gDy / scale;
  GS a;
  const float ang = 0.73;
  mat2 R = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
  if (uGroundDetail < 0.5) a = gTap(uv, layer, dx, dy);
  else {
    // anti-tiling: where the blend mask is exactly 0 or 1 only one of the two taps is fetched
    float m = smoothstep(0.32, 0.68, vnoise(p / (scale * 2.7) + layer * 7.3));
    if (m < 1.0) a = gTap(uv, layer, dx, dy);
    if (m > 0.0) {
      GS b = gTap(R * uv * 0.83 + vec2(0.37, 0.71), layer, R * dx * 0.83, R * dy * 0.83);
      b.n = transpose(R) * b.n;
      if (m >= 1.0) a = b; else a = gMix(a, b, m);
    }
    if (uGroundDetail > 1.5) {
      // far away the fine scale averages out to a flat colour: blend in a 5x coarser tap
      float f = smoothstep(scale * 6.0, scale * 22.0, dist);
      if (f > 0.0) {
        GS c = gTap(R * uv * 0.2 + vec2(0.13, 0.29), layer, R * dx * 0.2, R * dy * 0.2);
        c.n = transpose(R) * c.n * 0.5;
        a = gMix(a, c, f * 0.55);
      }
    }
  }
  return a;
}
vec3 gApplyNormal(vec3 nW, vec2 tn, float strength) {
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - nW * nW.x);
  vec3 B = cross(T, nW);
  return normalize(nW + (T * tn.x + B * tn.y) * strength);
}
`;
