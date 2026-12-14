import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { WeaponId } from '../config';

/*
 * Weapons made offline from real 3D models by scripts/build_weapons.mjs, in hand space (grip at
 * the origin, barrel +Z, up +Y). Components stay separate nodes (body, slide, trigger...), each
 * with `userData.component`; a node called `mag` is the reload prop.
 *
 * Two folders are read: public/weapons/ (committed) and then public/local/weapons/ (gitignored,
 * for models that must not be published), which overrides the first per weapon id. Everything is
 * optional: a weapon with no model uses the drawn one in GunModel.ts. See docs/LOCAL_ASSETS.md.
 */

export interface WeaponInfo { file: string; tris: number; size: number[]; muzzle: [number, number, number]; parts: string[]; mag: boolean; source: string; license: string }
interface Baked { gun: THREE.Object3D; mag: THREE.Object3D | null; muzzle: THREE.Vector3; info: WeaponInfo; local: boolean }

const weapons = new Map<string, Baked>();

/** read a manifest that may not exist (the dev server answers unknown paths with index.html) */
export async function readManifest<T>(url: string): Promise<Record<string, T> | null> {
  try {
    const r = await fetch(url);
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    return await r.json();
  } catch { return null; }
}

async function loadFrom(base: string, local: boolean, anisotropy: number) {
  const manifest = await readManifest<WeaponInfo>(base + 'weapons.json');
  if (!manifest) return;
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(manifest).map(async ([id, info]) => {
    try {
      const gltf = await loader.loadAsync(base + info.file);
      if (!Array.isArray(info.muzzle) || info.muzzle.length !== 3 || !info.muzzle.every(Number.isFinite)) return;
      const gun = new THREE.Group();
      let mag: THREE.Object3D | null = null;
      gltf.scene.updateMatrixWorld(true);
      for (const o of [...gltf.scene.children]) {
        if (o.name === 'mag') mag = o; else gun.add(o);
      }
      for (const root of mag ? [gun, mag] : [gun]) root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          const s = mat as THREE.MeshStandardMaterial;
          for (const t of [s.map, s.normalMap, s.roughnessMap]) if (t) t.anisotropy = anisotropy;
        }
      });
      if (mag) (mag as THREE.Object3D).removeFromParent();
      // Hierarchical imports keep the mounted piece. The hand copy needs its own centred pivot.
      gun.updateMatrixWorld(true);
      let hasGeometry = false;
      gun.traverse(o => {
        if (o instanceof THREE.Mesh) hasGeometry = true;
        if (!o.userData.reload) return;
        o.name = 'Heatwave_reload';
        const copy = o.clone();
        o.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
        copy.position.sub(new THREE.Box3().setFromObject(copy).getCenter(new THREE.Vector3()));
        mag = new THREE.Group().add(copy);
      });
      if (!hasGeometry) return;
      weapons.set(id, { gun, mag, muzzle: new THREE.Vector3(...info.muzzle), info, local });
    } catch { /* the drawn gun stays */ }
  }));
}

/** load the committed weapons, then local overrides; never throws */
export async function loadWeapons(anisotropy = 4) {
  const base = import.meta.env.BASE_URL;
  await loadFrom(`${base}weapons/`, false, anisotropy);
  if (import.meta.env.DEV) await loadFrom(`${base}local/weapons/`, true, anisotropy);
}

/** a fresh copy of a weapon's model (geometry and materials shared), or null */
export function bakedGun(id: WeaponId): THREE.Object3D | null { return weapons.get(id)?.gun.clone() ?? null; }
export function bakedMag(id: WeaponId): THREE.Object3D | null { return weapons.get(id)?.mag?.clone() ?? null; }
export function bakedMuzzle(id: WeaponId): THREE.Vector3 | null { return weapons.get(id)?.muzzle ?? null; }
/** what is loaded, for the dev console (wtest) */
export function bakedWeapons() {
  return Object.fromEntries([...weapons].map(([id, w]) => [id, { source: w.info.source, local: w.local, tris: w.info.tris, parts: w.info.parts, mag: !!w.mag }]));
}
