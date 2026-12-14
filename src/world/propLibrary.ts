import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { readManifest } from '../weapons/weaponLibrary';

/*
 * Props made offline from real 3D models by scripts/build_props.mjs: public/props/<name>.glb, one
 * mesh and one material each, sized in metres with the origin at the centre of the base, listed in
 * public/props/props.json. See docs/ASSET_LIBRARY_PLAN.md.
 *
 * Everything here is optional. A prop that is missing or fails to load is simply absent, and the
 * world draws its own version of it.
 */

export interface PropInfo { file: string; tris: number; size: [number, number, number]; bytes: number; source: string; license: string }
export interface BakedProp { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; info: PropInfo }

const props = new Map<string, BakedProp>();

/**
 * load every prop in public/props/, then public/local/props/ (gitignored; overrides by name, and
 * may add names). Never throws. See docs/LOCAL_ASSETS.md.
 */
export async function loadProps(anisotropy = 4) {
  await loadFrom(`${import.meta.env.BASE_URL}props/`, anisotropy);
  await loadFrom(`${import.meta.env.BASE_URL}local/props/`, anisotropy);
}

async function loadFrom(base: string, anisotropy: number) {
  const manifest = await readManifest<PropInfo>(base + 'props.json');
  if (!manifest) return;
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(manifest).map(async ([name, info]) => {
    try {
      const gltf = await loader.loadAsync(base + info.file);
      let mesh: THREE.Mesh | null = null;
      gltf.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
      if (!mesh) return;
      const m = mesh as THREE.Mesh;
      const material = m.material as THREE.MeshStandardMaterial;
      for (const t of [material.map, material.normalMap, material.roughnessMap]) if (t) t.anisotropy = anisotropy;
      props.set(name, { geometry: m.geometry, material, info });
    } catch { /* the drawn version stays */ }
  }));
}

/** a baked prop by name, or null when it is not available */
export function bakedProp(name: string): BakedProp | null { return props.get(name) ?? null; }

export function bakedPropNames() { return [...props.keys()]; }
