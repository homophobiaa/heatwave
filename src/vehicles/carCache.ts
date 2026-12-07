/**
 * Keeps built car bodies in IndexedDB between visits. Building every authored car takes most of the
 * load (about 280 ms a model on a fast desktop, both levels of detail); reading the finished
 * geometry back is far quicker. Entries are tied to the build's commit, so a new version rebuilds.
 * In dev the cache is off unless localStorage `heatwave.carCache` is '1' (the commit does not change
 * while car code is being edited). Any failure just means the cars are built as before.
 */
import * as THREE from 'three';
import type { Outlet } from './exhaustOutlets';

declare const __COMMIT__: string;

const DB = 'heatwave-cars', STORE = 'geo';
const VERSION = `${typeof __COMMIT__ === 'string' ? __COMMIT__ : 'dev'}:1`;
const enabled = () => {
  try {
    if (typeof indexedDB === 'undefined') return false;
    return !import.meta.env.DEV || localStorage.getItem('heatwave.carCache') === '1';
  } catch { return false; }
};

type Layer = { attrs: [string, ArrayLike<number>, number][]; index: ArrayLike<number> | null };
type Entry = { layers: Record<string, Layer>; outlets: Outlet[] };

const loaded = new Map<string, Entry>();
const pending = new Map<string, Entry>();
const fromWorker = new Set<string>();
/** entries served from the cache this session, and how many were built fresh */
export const carCacheStats = { hits: 0, built: 0, ms: 0, worker: 0 };

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

/** read every entry for this version into memory and drop entries left by older versions */
export async function loadCarCache() {
  if (!enabled()) return;
  const t = performance.now();
  try {
    const db = await open();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      const cur = tx.objectStore(STORE).openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        const [ver, key] = String(c.key).split('|');
        if (ver === VERSION) loaded.set(key, c.value as Entry);
        else c.delete();
        c.continue();
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch (e) { console.warn('car cache unavailable', e); loaded.clear(); }
  carCacheStats.ms = Math.round(performance.now() - t);
}

const toGeo = (l: Layer) => {
  const g = new THREE.BufferGeometry();
  for (const [name, arr, size] of l.attrs) g.setAttribute(name, new THREE.BufferAttribute(arr as THREE.TypedArray, size));
  if (l.index) g.setIndex(new THREE.BufferAttribute(l.index as THREE.TypedArray, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
};
const fromGeo = (g: THREE.BufferGeometry): Layer => ({
  attrs: Object.entries(g.attributes).map(([n, a]) => [n, (a as THREE.BufferAttribute).array, a.itemSize]),
  index: g.index ? g.index.array : null,
});

/** a cached build of this key (taken out of the cache), or undefined */
export function takeCached(key: string): { layers: Record<string, THREE.BufferGeometry>; outlets: Outlet[] } | undefined {
  const e = loaded.get(key);
  if (!e) return undefined;
  loaded.delete(key);
  if (!fromWorker.delete(key)) carCacheStats.hits++;
  return { layers: Object.fromEntries(Object.entries(e.layers).map(([k, l]) => [k, toGeo(l)])), outlets: e.outlets };
}

/** remember a fresh build so the next visit can skip it */
export function rememberBuilt(key: string, layers: Record<string, THREE.BufferGeometry>, outlets: Outlet[]) {
  carCacheStats.built++;
  if (!enabled()) return;
  pending.set(key, { layers: Object.fromEntries(Object.entries(layers).map(([k, g]) => [k, fromGeo(g)])), outlets });
}

/** whether a build of this key is already waiting (read from IndexedDB or delivered by a worker) */
export function hasCached(key: string) { return loaded.has(key); }

/** a build made off the main thread (in serialised form): served like a cache entry, saved for next visit */
export function provideBuilt(key: string, e: Entry) {
  if (loaded.has(key)) return;
  loaded.set(key, e);
  fromWorker.add(key);
  carCacheStats.built++;
  carCacheStats.worker++;
  if (enabled()) pending.set(key, e);
}

export type CarCacheEntry = Entry;

/** write fresh builds to IndexedDB (in the background; failures are ignored) */
export async function flushCarCache() {
  if (!pending.size || !enabled()) return;
  const batch = [...pending];
  pending.clear();
  try {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    for (const [k, e] of batch) st.put(e, `${VERSION}|${k}`);
    await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
    db.close();
  } catch (e) { console.warn('car cache not saved', e); }
}
