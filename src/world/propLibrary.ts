import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { readManifest } from '../weapons/weaponLibrary';

/*
 * Offline props keep their hierarchy on disk. At load time each prop gets a single geometry
 * with a group per material primitive, so instancing and debris share a single transform.
 *
 * Everything here is optional. A prop that is missing or fails to load is simply absent, and the
 * world draws its own version of it.
 */

export interface PropInfo { file: string; tris: number; size: [number, number, number]; bytes: number; source: string; license: string }
export interface BakedProp { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; info: PropInfo; local: boolean }

const props = new Map<string, BakedProp>();

/**
 * load every prop in public/props/, then public/local/props/ (gitignored; overrides by name, and
 * may add names). Never throws. See docs/LOCAL_ASSETS.md.
 */
export async function loadProps(anisotropy = 4) {
  await loadFrom(`${import.meta.env.BASE_URL}props/`, anisotropy);
  if (import.meta.env.DEV) await loadFrom(`${import.meta.env.BASE_URL}local/props/`, anisotropy);
}

async function loadFrom(base: string, anisotropy: number) {
  const manifest = await readManifest<PropInfo>(base + 'props.json');
  if (!manifest) return;
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(manifest).map(async ([name, info]) => {
    try {
      const gltf = await loader.loadAsync(base + info.file);
      const meshes: THREE.Mesh[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
      if (!meshes.length) return;
      const materials: THREE.Material[] = [];
      const geometries = meshes.map(m => {
        if (Array.isArray(m.material) || m instanceof THREE.SkinnedMesh) throw new Error('Expected rigid primitives');
        const mat = m.material as THREE.MeshStandardMaterial;
        for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = anisotropy;
        materials.push(mat);
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        if (!g.hasAttribute('normal')) g.computeVertexNormals();
        if (meshes.length > 1) {
          // Make the attributes compatible before forming material groups for a single instance slot.
          const count = g.getAttribute('position').count;
          if (!g.index) g.setIndex(Array.from({ length: count }, (_, i) => i));
          for (const key of Object.keys(g.attributes)) if (!['position','normal','uv','color'].includes(key)) g.deleteAttribute(key);
          if (!g.hasAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
          const c = g.getAttribute('color'), rgb = new THREE.Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3);
          if (c) for (let i = 0; i < count; i++) rgb.setXYZ(i, c.getX(i), c.getY(i), c.getZ(i));
          g.setAttribute('color', rgb);
        }
        return g;
      });
      const geometry = meshes.length === 1 ? geometries[0] : mergeGeometries(geometries, true);
      if (!geometry) return;
      props.set(name, { geometry, material: materials.length === 1 ? materials[0] : materials, info, local: base.endsWith('/local/props/') });
    } catch { /* the drawn version stays */ }
  }));
}

/** a baked prop by name, or null when it is not available */
export function bakedProp(name: string): BakedProp | null { return props.get(name) ?? null; }

export function bakedPropNames() { return [...props.keys()]; }
