/**
 * Authored car bodies are the slowest part of loading (~200 ms a model and level of detail on a
 * fast desktop, all on the main thread, so the loading screen froze between steps). A small pool
 * of workers builds them in parallel while the main thread lays out the rest of the world; the
 * results land in the car cache's memory (carCache.ts) and are served from there. Anything a worker
 * cannot do (no Worker support, a failed build) is simply built on the main thread as before.
 */
import { VEHICLES } from './Vehicles';
import { bakedOf } from './baked';
import { hasCached, provideBuilt, type CarCacheEntry } from './carCache';

type Job = { id: string; lod: number; done: () => void; started: boolean };
const jobs = new Map<string, Job>();
const queue: Job[] = [];
const idle: Worker[] = [];
let workers: Worker[] = [];
export const carBuildStats = { workers: 0, jobs: 0, ms: 0, failed: 0 };

const keyOf = (id: string, lod: number) => `${id}:${lod}`;

function next(w: Worker) {
  const j = queue.shift();
  if (!j) { idle.push(w); if (idle.length === workers.length) stop(); return; }
  j.started = true;
  w.postMessage({ id: j.id, lod: j.lod });
}

function stop() {
  for (const w of workers) w.terminate();
  workers = []; idle.length = 0;
}

/**
 * Start building every authored model at both levels of detail (skipping ones already cached).
 * Returns at once; `carReady` waits for a model.
 */
export function prebuildCars() {
  // localStorage heatwave.carWorkers = '0' builds on the main thread as before (for comparisons)
  try { if (localStorage.getItem('heatwave.carWorkers') === '0' || typeof Worker === 'undefined') return; } catch { /* no storage */ }
  const todo: Job[] = [];
  for (const d of VEHICLES) {
    if (!d.shape.model || bakedOf(d.shape)) continue;
    for (const lod of [0, 1]) {
      if (hasCached(`${d.shape.model}:${lod}:`)) continue;
      let done!: () => void;
      const p = new Promise<void>((r) => (done = r));
      const j: Job = { id: d.id, lod, done, started: false };
      jobs.set(keyOf(d.id, lod), Object.assign(j, { p }));
      todo.push(j);
    }
  }
  if (!todo.length) return;
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  try {
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./carWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev: MessageEvent<{ id: string; lod: number; entry?: CarCacheEntry; ms?: number; error?: string }>) => {
        const { id, lod, entry, ms, error } = ev.data;
        const d = VEHICLES.find((v) => v.id === id)!;
        if (entry) { provideBuilt(`${d.shape.model}:${lod}:`, entry); carBuildStats.jobs++; carBuildStats.ms += ms ?? 0; }
        else { carBuildStats.failed++; console.warn('car worker failed', id, lod, error); }
        jobs.get(keyOf(id, lod))?.done();
        next(w);
      };
      w.onerror = (e) => { console.warn('car worker unavailable', e.message); fail(w); };
      workers.push(w);
    }
  } catch (e) {
    console.warn('car workers unavailable', e);
    for (const j of todo) j.done();
    stop();
    return;
  }
  carBuildStats.workers = workers.length;
  queue.push(...todo);
  for (const w of workers) next(w);
}

/** a worker died: hand its jobs back to the main thread (they build there when first needed) */
function fail(w: Worker) {
  w.terminate();
  workers = workers.filter((x) => x !== w);
  if (!workers.length) { for (const j of jobs.values()) j.done(); queue.length = 0; }
}

/** move a model's builds to the front of the queue and wait for them */
export function carReady(id: string, lods = [0, 1]): Promise<void> {
  const own = lods.map((lod) => jobs.get(keyOf(id, lod)) as (Job & { p: Promise<void> }) | undefined).filter((j): j is Job & { p: Promise<void> } => !!j);
  for (const j of own) {
    const i = queue.indexOf(j);
    if (i > 0) { queue.splice(i, 1); queue.unshift(j); }
  }
  return Promise.all(own.map((j) => j.p)).then(() => {});
}

/** wait for the queued builds at these levels of detail (the rest finish in the background) */
export async function allCarsReady(report: (f: number) => void, lods = [0, 1]) {
  const all = ([...jobs.values()] as (Job & { p: Promise<void> })[]).filter((j) => lods.includes(j.lod));
  // the ones still needed go first
  queue.sort((a, b) => Number(lods.includes(b.lod)) - Number(lods.includes(a.lod)));
  let n = 0;
  await Promise.all(all.map((j) => j.p.then(() => report(++n / all.length))));
}
