/**
 * Builds authored car bodies off the main thread (see carBuilds.ts). Gets `{ id, lod }`, answers
 * with the stock layers as plain typed arrays (transferred, not copied) and the tailpipe outlets.
 */
import { vehicle } from './Vehicles';
import { buildAuthoredStock } from './CarModel';
import type { CarCacheEntry } from './carCache';

self.onmessage = (ev: MessageEvent<{ id: string; lod: number }>) => {
  const { id, lod } = ev.data;
  try {
    const S = vehicle(id).shape;
    const t = performance.now();
    const { layers, outlets } = buildAuthoredStock(S, lod);
    const out: CarCacheEntry = { layers: {}, outlets };
    const transfer = new Set<ArrayBuffer>();
    for (const [k, g] of Object.entries(layers)) {
      const attrs: [string, ArrayLike<number>, number][] = [];
      for (const [n, a] of Object.entries(g.attributes)) {
        const arr = (a as { array: Float32Array }).array;
        attrs.push([n, arr, a.itemSize]);
        transfer.add(arr.buffer as ArrayBuffer);
      }
      const index = g.index ? g.index.array : null;
      if (index) transfer.add((index as Uint32Array).buffer as ArrayBuffer);
      out.layers[k] = { attrs, index };
    }
    (self as unknown as Worker).postMessage({ id, lod, entry: out, ms: performance.now() - t }, [...transfer]);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, lod, error: String(e) });
  }
};
