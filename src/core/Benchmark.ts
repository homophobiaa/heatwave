import { summarize, gpuLabel } from './Perf';
import type { Game } from './Game';
import type { TimeOfDay } from '../rendering/Environment';
import type { RoadEdge, RoadNode } from '../world/roads/roadTypes';
import { QUALITY_PRESETS, type Quality } from '../config';

declare const __COMMIT__: string;

/**
 * Repeatable performance benchmark. `Benchmark.launch()` (F4, the pause menu or `hbench()`)
 * reloads the page with `?benchmark`, which seeds Math.random before the world is generated,
 * so the city, traffic, pedestrians and effects are identical on every run. The player car then
 * drives fixed routes along the road network at fixed speeds while the simulation advances in
 * fixed 1/60 s steps; only the wall-clock frame times differ between runs. Each scene is warmed
 * up before recording. Results are stored locally and compared with the previous comparable run
 * (same preset and resolution).
 */
interface Scene { name: string; time: TimeOfDay; x: number; z: number; speed: number; secs: number }

const SCENES: Scene[] = [
  { name: 'Ocean Drive · golden hour', time: 'golden', x: 650, z: 260, speed: 17, secs: 12 },
  { name: 'Downtown · afternoon', time: 'afternoon', x: -420, z: 40, speed: 15, secs: 12 },
  { name: 'Downtown · night', time: 'night', x: -300, z: -250, speed: 15, secs: 12 },
  { name: 'Collins Avenue · sunset', time: 'sunset', x: 450, z: -300, speed: 20, secs: 12 },
];
const WARMUP = 1.5; // s of each scene that are not recorded
const DT = 1 / 60;
const STORE = 'heatwave.benchmarks';

type SceneResult = ReturnType<typeof summarize> & { name: string; calls: number; triangles: number };
export interface BenchResult {
  date: string; commit: string; preset: Quality; resolution: string; scale: number; gpu: string; userAgent: string;
  overall: SceneResult; scenes: SceneResult[];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Benchmark {
  static launch(preset?: Quality) {
    const u = new URL(location.href);
    u.searchParams.set('benchmark', preset ?? '');
    location.href = u.toString();
  }
  static get requested() { return new URLSearchParams(location.search).has('benchmark'); }
  /** preset forced for this run (`?benchmark=ultra`), else the player's saved one */
  static get preset(): Quality | null {
    const v = new URLSearchParams(location.search).get('benchmark') as Quality | null;
    return v && QUALITY_PRESETS[v] ? v : null;
  }
  /** call before anything is generated */
  static seed() { Math.random = mulberry32(0x4ea7); }

  private scene = -1;
  private t = 0;
  private route: { x: number; z: number; h: number; s: number }[] = [];
  private frames: number[] = []; private cpu: number[] = []; private gpu: number[] = [];
  private calls: number[] = []; private tris: number[] = [];
  private results: SceneResult[] = [];
  private all = { frames: [] as number[], cpu: [] as number[], gpu: [] as number[], calls: [] as number[], tris: [] as number[] };
  private banner: HTMLDivElement;
  done = false;

  constructor(private game: Game) {
    game.perf.enabled = true;
    this.banner = document.createElement('div');
    this.banner.id = 'bench-banner';
    document.body.appendChild(this.banner);
    this.next();
  }

  private next() {
    this.scene++;
    if (this.scene >= SCENES.length) { this.finish(); return; }
    const S = SCENES[this.scene], g = this.game;
    g.env.setTime(S.time, true);
    this.route = this.buildRoute(S.x, S.z, S.speed * (S.secs + WARMUP) + 60);
    this.t = 0;
    this.frames = []; this.cpu = []; this.gpu = []; this.calls = []; this.tris = [];
    this.pose();
    g.chase.snap(g.car);
    this.banner.innerHTML = `<b>BENCHMARK</b> ${this.scene + 1}/${SCENES.length} · ${S.name}`;
  }

  /** follow lanes from the nearest road, taking the straightest way through each junction */
  private buildRoute(x: number, z: number, len: number) {
    const net = this.game.world.net;
    const near = net.nearest(x, z, 600, true);
    const pts: { x: number; z: number; h: number; s: number }[] = [];
    if (!near) return pts;
    let e: RoadEdge = near.e, dir: 1 | -1 = 1, d = near.s;
    let total = 0, lx = NaN, lz = 0;
    for (let guard = 0; guard < 60 && total < len; guard++) {
      for (; d <= e.length; d += 2) {
        const p = net.lanePos(e, dir, 0, d);
        if (!isNaN(lx)) total += Math.hypot(p.x - lx, p.z - lz);
        lx = p.x; lz = p.z;
        pts.push({ x: p.x, z: p.z, h: p.h, s: total });
      }
      const end = net.lanePos(e, dir, 0, e.length - 1);
      const node: RoadNode = net.nodes[dir === 1 ? e.b : e.a];
      let best: RoadEdge | null = null, bestDir: 1 | -1 = 1, bestScore = -Infinity;
      for (const ei of node.edges as number[]) {
        if (ei === e.id) continue;
        const c: RoadEdge = net.edges[ei];
        const out = net.endInfo(c, node.id, 2);
        const score = out.tx * end.tx + out.tz * end.tz - (c.elevated ? 0.6 : 0);
        if (score > bestScore) { bestScore = score; best = c; bestDir = c.a === node.id ? 1 : -1; }
      }
      if (!best) { best = e; bestDir = dir === 1 ? -1 : 1; }
      e = best; dir = bestDir; d = 0;
    }
    return pts;
  }

  /** place the car on the route at the current time */
  private pose() {
    const S = SCENES[this.scene], c = this.game.car, R = this.route;
    if (R.length < 2) return;
    const s = Math.min(this.t * S.speed + 5, R[R.length - 1].s - 1);
    const at = (q: number) => {
      let lo = 0, hi = R.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R[m].s <= q) lo = m; else hi = m; }
      const a = R[lo], b = R[hi], k = b.s > a.s ? (q - a.s) / (b.s - a.s) : 0;
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, h: a.h + (b.h - a.h) * k };
    };
    const p = at(s), ahead = at(s + 6), back = at(Math.max(0, s - 6));
    const heading = Math.atan2(ahead.x - back.x, ahead.z - back.z);
    c.x = p.x; c.z = p.z; c.heading = heading;
    if (this.t === 0) { c.y = p.h; c.savePrev(); }
    c.vx = Math.sin(heading) * S.speed; c.vz = Math.cos(heading) * S.speed; c.yawRate = 0;
  }

  beforeFrame() { if (!this.done) this.pose(); }
  camera() { /* the chase camera follows the car; hook kept for scripted camera paths */ }

  afterFrame() {
    if (this.done) return;
    const p = this.game.perf, S = SCENES[this.scene];
    if (this.t >= WARMUP) {
      const i = (p.count - 1) % p.frame.length;
      this.frames.push(p.frame[i]); this.cpu.push(p.cpu[i]);
      if (p.gpu[i] >= 0) this.gpu.push(p.gpu[i]);
      this.calls.push(p.calls); this.tris.push(p.triangles);
    }
    this.t += DT;
    if (this.t >= S.secs + WARMUP) {
      this.results.push(this.sceneResult(S.name, this.frames, this.cpu, this.gpu, this.calls, this.tris));
      this.all.frames.push(...this.frames); this.all.cpu.push(...this.cpu); this.all.gpu.push(...this.gpu);
      this.all.calls.push(...this.calls); this.all.tris.push(...this.tris);
      this.next();
    }
  }

  private sceneResult(name: string, fr: number[], cpu: number[], gpu: number[], calls: number[], tris: number[]): SceneResult {
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    return { name, ...summarize(fr, cpu, gpu), calls: Math.round(mean(calls)), triangles: Math.round(mean(tris)) };
  }

  private finish() {
    this.done = true;
    this.banner.remove();
    const g = this.game, r = g.renderer;
    const gl = r.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const res: BenchResult = {
      date: new Date().toISOString(),
      commit: typeof __COMMIT__ === 'string' ? __COMMIT__ : 'unknown',
      preset: g.quality,
      resolution: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`,
      scale: +r.getPixelRatio().toFixed(3),
      gpu: dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'masked',
      userAgent: navigator.userAgent,
      overall: this.sceneResult('Overall', this.all.frames, this.all.cpu, this.all.gpu, this.all.calls, this.all.tris),
      scenes: this.results,
    };
    const hist: BenchResult[] = JSON.parse(localStorage.getItem(STORE) || '[]');
    const prev = [...hist].reverse().find((h) => h.preset === res.preset && h.resolution === res.resolution && h.gpu === res.gpu) ?? null;
    hist.push(res);
    localStorage.setItem(STORE, JSON.stringify(hist.slice(-30)));
    console.log('[benchmark]', JSON.stringify(res, null, 1));
    (window as any).benchResult = res;
    this.show(res, prev);
  }

  private show(res: BenchResult, prev: BenchResult | null) {
    const el = document.createElement('div');
    el.id = 'bench-result';
    const delta = (a: number, b: number | undefined, higherBetter: boolean) => {
      if (b === undefined || b <= 0 || a <= 0) return '';
      const p = (a / b - 1) * 100;
      const good = higherBetter ? p > 0 : p < 0;
      return Math.abs(p) < 1 ? '<i>±0%</i>' : `<i class="${good ? 'up' : 'down'}">${p > 0 ? '+' : ''}${p.toFixed(0)}%</i>`;
    };
    const rowFor = (s: SceneResult, ps?: SceneResult) => `<tr><td>${s.name}</td>
      <td>${s.avgFps.toFixed(0)} ${delta(s.avgFps, ps?.avgFps, true)}</td>
      <td>${s.low1Fps.toFixed(0)} ${delta(s.low1Fps, ps?.low1Fps, true)}</td>
      <td>${s.p99Ms.toFixed(1)}</td>
      <td>${s.cpuMs.toFixed(2)} ${delta(s.cpuMs, ps?.cpuMs, false)}</td>
      <td>${s.gpuMs >= 0 ? s.gpuMs.toFixed(2) + ' ' + delta(s.gpuMs, ps?.gpuMs, false) : 'n/a'}</td>
      <td>${s.calls}</td><td>${(s.triangles / 1e6).toFixed(2)} M</td></tr>`;
    el.innerHTML = `<div class="br-inner">
      <h2>Benchmark results</h2>
      <p>${res.preset.toUpperCase()} · ${res.resolution} (scale ${res.scale}) · ${gpuLabel(res.gpu)} · build ${res.commit}</p>
      <p class="note">Measured in this browser on this machine. ${prev ? `Compared with the previous run on ${new Date(prev.date).toLocaleString()} (build ${prev.commit}).` : 'No earlier comparable run (same preset, resolution and GPU) to compare with.'}
      ${res.overall.gpuMs < 0 ? ' GPU time: this browser does not expose timer queries.' : ''}</p>
      <table><tr><th>Scene</th><th>Avg FPS</th><th>1% low</th><th>p99 ms</th><th>CPU ms</th><th>GPU ms</th><th>Draws</th><th>Tris</th></tr>
      ${res.scenes.map((s, i) => rowFor(s, prev?.scenes[i])).join('')}
      ${rowFor(res.overall, prev?.overall)}</table>
      <div class="br-btns"><button data-b="copy">Copy JSON</button><button data-b="again">Run again</button><button data-b="close">Back to the game</button></div>
    </div>`;
    document.body.appendChild(el);
    el.querySelector('[data-b="copy"]')!.addEventListener('click', () => navigator.clipboard?.writeText(JSON.stringify(res, null, 1)));
    el.querySelector('[data-b="again"]')!.addEventListener('click', () => location.reload());
    el.querySelector('[data-b="close"]')!.addEventListener('click', () => {
      const u = new URL(location.href); u.searchParams.delete('benchmark'); location.href = u.toString();
    });
  }
}
