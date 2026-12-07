import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { decodeLibrary, bindSkeleton, buildTracks, type CanonLibrary, type BoneTracks, type RetargetBinding } from './retarget';

/**
 * The game's people: realistic MakeHuman bodies (scripts/build_characters.py) and the shared
 * animation library (Quaternius' CC0 Universal Animation Library, canonicalised by retarget.ts).
 *
 * Each person is one skinned mesh with one atlas material (colour, normal, and a mask holding
 * alpha, roughness and a skin flag), so a person is one draw call. Motions are retargeted to each
 * body once, lazily, the first time that body plays them.
 */

/** a motion converted for one body */
export interface Motion {
  name: string;
  duration: number;
  fps: number;
  frames: number;
  /** the ground speed its steps are made for, m/s on this body (0 when standing) */
  speed: number;
  tracks: BoneTracks;
  /** direction the clip travels in (rad about up from +Z, the body's forward), for stepping clips */
  dir: number;
  /** where in the cycle (0..1) the left foot strikes the ground, measured on this body (lazily, by Human) */
  strike?: number;
  /**
   * how fast a planted foot moves back under the body at rate 1 (m/s), measured on this body
   * (lazily, by Human): the ground speed at which the feet do not slide
   */
  stance?: number;
}

export interface PersonKind {
  id: string;
  female: boolean;
  /** MakeHuman age (0.5 = 25 years, 1 = 90) */
  age: number;
  scene: THREE.Object3D;
  skeleton: THREE.Skeleton;
  bind: RetargetBinding;
  material: THREE.MeshStandardMaterial;
  depth: THREE.MeshDepthMaterial;
  /** hip height and standing height (m) */
  hipH: number;
  height: number;
  motions: Map<string, Motion | null>;
}

/** a placed person: its own skeleton over the kind's shared mesh data */
export interface PersonInstance {
  kind: PersonKind;
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
}

/** clips that keep the pelvis's travel (root motion) instead of playing in place */
const ROOT_MOTION = new Set(['Roll', 'Hit_Knockback', 'Death01', 'LayToIdle', 'GetUp_Front', 'GetUp_Back', 'GetUp_Side', 'Fall_Front', 'Fall_Back', 'Stumble']);
/**
 * Clips whose travel the game moves the body along itself: the hips stay where the first frame puts
 * them, so the clip only supplies the pose. Climbing: OnFoot moves the walker up and over the car on
 * its own path; keeping the clip's ~1.2 m rise on top of that lifted the body to ~2.7 m (feet) and
 * ~3.9 m (head) above the start before it dropped back.
 */
const NO_TRAVEL = new Set(['ClimbUp_1m_RM']);

async function loadTexture(url: string, max: number, srgb: boolean, aniso: number) {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const im = new Image();
    im.onload = () => res(im); im.onerror = rej;
    im.src = url;
  });
  let src: HTMLImageElement | HTMLCanvasElement = img;
  if (img.width > max) {
    const c = document.createElement('canvas');
    c.width = c.height = max;
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, max, max);
    src = c;
  }
  const t = new THREE.Texture(src);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** alpha from the mask's red channel (three reads alphaMap's green, where the roughness lives) */
function maskAlpha(sh: { fragmentShader: string }) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', '#ifdef USE_ALPHAMAP\n diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).r;\n#endif');
}

/**
 * Per-vertex tangents for the normal map. Without them three builds a tangent frame per pixel from
 * screen-space derivatives, which on these low-poly bodies shows each triangle as a hard-edged
 * shard (worst in the soft, low light indoors). Vertices whose UVs collapse (squeezed atlas tiles)
 * get a neutral tangent instead of NaN, which would spread through the bloom as a black square.
 */
export function addTangents(g: THREE.BufferGeometry) {
  if (g.attributes.tangent || !g.index || !g.attributes.uv || !g.attributes.normal) return;
  g.computeTangents();
  const t = g.getAttribute('tangent').array as Float32Array;
  for (let i = 0; i < t.length; i += 4) {
    const l = Math.hypot(t[i], t[i + 1], t[i + 2]);
    if (!(l > 1e-6)) { t[i] = 1; t[i + 1] = 0; t[i + 2] = 0; t[i + 3] = 1; }
  }
}

export function personMaterial(map: THREE.Texture, normalMap: THREE.Texture, mask: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: mask, alphaMap: mask, roughness: 1, metalness: 0, alphaTest: 0.5, side: THREE.DoubleSide });
  m.alphaToCoverage = true;
  m.onBeforeCompile = (sh) => {
    maskAlpha(sh);
    // skin (the mask's blue channel): a soft wrap of light into the shadowed side, as light does
    // through skin, so faces do not go hard and grey
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n float skinK = texture2D( roughnessMap, vRoughnessMapUv ).b;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse += skinK * 0.18 * reflectedLight.indirectDiffuse * vec3(1.0, 0.55, 0.45);');
  };
  m.customProgramCacheKey = () => 'person-v1';
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: mask, alphaTest: 0.5 });
  d.onBeforeCompile = maskAlpha;
  d.customProgramCacheKey = () => 'person-depth-v1';
  return { m, d };
}

export interface PeopleOptions {
  /** largest textures to upload (px): colour atlas, normal map, mask; the player's colour atlas */
  atlas: number;
  normal: number;
  mask: number;
  player: number;
  anisotropy: number;
}

export class People {
  kinds: PersonKind[] = [];
  player: PersonKind | null = null;
  constructor(public lib: CanonLibrary) {}

  /** load the animation library and every person; null when the files are missing or broken */
  static async load(o: PeopleOptions, base = `${import.meta.env.BASE_URL}chars/`): Promise<People | null> {
    try {
      const [manifest, animBuf] = await Promise.all([
        fetch(base + 'people.json').then((r) => { if (!r.ok) throw new Error('people.json ' + r.status); return r.json(); }),
        fetch(base + 'anims.bin').then((r) => { if (!r.ok) throw new Error('anims.bin ' + r.status); return r.arrayBuffer(); }),
      ]);
      const people = new People(decodeLibrary(animBuf));
      const loader = new GLTFLoader();
      const ids = Object.keys(manifest);
      const kinds = await Promise.all(ids.map(async (id) => {
        try {
          const isPlayer = id === 'player';
          const cap = isPlayer ? o.player : o.atlas;
          const [gltf, map, nrm, mask] = await Promise.all([
            loader.loadAsync(base + id + '.glb'),
            loadTexture(base + id + '.jpg', cap, true, o.anisotropy),
            loadTexture(base + id + '_n.jpg', isPlayer ? cap / 2 : o.normal, false, o.anisotropy),
            loadTexture(base + id + '_m.png', isPlayer ? cap / 2 : o.mask, false, 1),
          ]);
          return people.makeKind(id, manifest[id], gltf.scene, map, nrm, mask);
        } catch (e) { console.warn('person', id, 'failed to load', e); return null; }
      }));
      for (const k of kinds) if (k) { if (k.id === 'player') people.player = k; else people.kinds.push(k); }
      if (!people.kinds.length) return null;
      return people;
    } catch (e) {
      console.warn('people: falling back to the procedural characters', e);
      return null;
    }
  }

  private makeKind(id: string, info: { female: boolean; age: number }, scene: THREE.Object3D, map: THREE.Texture, nrm: THREE.Texture, mask: THREE.Texture): PersonKind {
    let mesh: THREE.SkinnedMesh | null = null;
    scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh) mesh = o as THREE.SkinnedMesh; });
    if (!mesh) throw new Error('no skinned mesh in ' + id);
    const sm = mesh as THREE.SkinnedMesh;
    addTangents(sm.geometry);
    const { m, d } = personMaterial(map, nrm, mask);
    sm.material = m;
    sm.customDepthMaterial = d;
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.frustumCulled = false;
    const bind = bindSkeleton(sm.skeleton, this.lib);
    sm.geometry.computeBoundingBox();
    const height = sm.geometry.boundingBox!.max.y;
    return { id, female: info.female, age: info.age, scene, skeleton: sm.skeleton, bind, material: m, depth: d, hipH: bind.hipH, height, motions: new Map() };
  }

  /** a motion for a body (converted on first use), or null when the library has no such clip */
  motion(kind: PersonKind, name: string): Motion | null {
    let m = kind.motions.get(name);
    if (m !== undefined) return m;
    const c = this.lib.clips.find((x) => x.name === name);
    let dir = 0;
    if (c) {
      const n = c.frames - 1, dx = c.hips[n * 3] - c.hips[0], dz = c.hips[n * 3 + 2] - c.hips[2];
      if (Math.hypot(dx, dz) > 0.1 * c.duration) dir = Math.atan2(dx, dz);
    }
    m = c ? { name, duration: c.duration, fps: c.fps, frames: c.frames, speed: c.speed * kind.hipH, dir, tracks: buildTracks(kind.bind, kind.skeleton, c, { inPlace: !ROOT_MOTION.has(name) }) } : null;
    if (m && NO_TRAVEL.has(name)) {
      const h = m.tracks.hips;
      for (let f = 1; f < m.frames; f++) { h[f * 3] = h[0]; h[f * 3 + 1] = h[1]; h[f * 3 + 2] = h[2]; }
    }
    kind.motions.set(name, m);
    return m;
  }

  spawn(kind: PersonKind): PersonInstance {
    const root = SkeletonUtils.clone(kind.scene);
    let mesh: THREE.SkinnedMesh | null = null;
    root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh) mesh = o as THREE.SkinnedMesh; });
    const sm = mesh! as THREE.SkinnedMesh;
    sm.frustumCulled = false;
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.customDepthMaterial = kind.depth;
    return { kind, root, mesh: sm, bones: sm.skeleton.bones };
  }
}
