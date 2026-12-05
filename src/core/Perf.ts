import type * as THREE from 'three';

/**
 * Real-time performance measurement: frame times, per-system CPU timings and GPU time
 * (via EXT_disjoint_timer_query_webgl2 where the browser exposes it). Everything shown is
 * measured; anything the browser does not expose is reported as unavailable.
 *
 * Kept renderer-agnostic on purpose: systems report section times with `begin`/`end`, and the
 * GPU timer is the only WebGL-specific piece (a WebGPU backend would swap in timestamp queries).
 */
export type PerfSection = 'input' | 'physics' | 'player' | 'traffic' | 'pedestrians' | 'effects' | 'camera' | 'culling' | 'environment' | 'hud' | 'audio' | 'render';
export const SECTIONS: PerfSection[] = ['input', 'physics', 'player', 'traffic', 'pedestrians', 'effects', 'camera', 'culling', 'environment', 'hud', 'audio', 'render'];

const RING = 2048;

/** GPU time of a block of WebGL work, read back a few frames later without stalling */
class GpuTimer {
  private ext: any = null;
  private free: WebGLQuery[] = [];
  private pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  /** most recent GPU time in ms, or -1 if none measured yet */
  last = -1;
  readonly available: boolean;
  constructor(private gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.available = !!this.ext;
  }
  begin() {
    if (!this.ext || this.active || this.pending.length > 6) return;
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }
  end() {
    if (!this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }
  /** collect finished queries; returns the newest result in ms or -1 */
  poll(): number {
    if (!this.ext) return -1;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    let got = -1;
    while (this.pending.length) {
      const q = this.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      this.pending.shift(); this.free.push(q);
      if (!disjoint) got = ns / 1e6;
    }
    if (got >= 0) this.last = got;
    return got;
  }
}

export class PerfStats {
  /** wall-clock time between frames (ms) */
  frame = new Float32Array(RING);
  /** CPU time spent inside the game's frame function (ms) */
  cpu = new Float32Array(RING);
  /** GPU time of the scene render (ms), -1 where unknown */
  gpu = new Float32Array(RING).fill(-1);
  count = 0;
  /** smoothed section times (ms) and this frame's raw times */
  sect: Record<PerfSection, number> = Object.fromEntries(SECTIONS.map((s) => [s, 0])) as Record<PerfSection, number>;
  private raw: Record<PerfSection, number> = Object.fromEntries(SECTIONS.map((s) => [s, 0])) as Record<PerfSection, number>;
  private t0 = 0;
  private frameStart = 0;
  private lastFrame = 0;
  /** measuring is on while the overlay is open or a benchmark runs */
  enabled = false;
  gpuTimer: GpuTimer;
  /** render counters for the whole frame (all composer passes) */
  calls = 0; triangles = 0; points = 0; lines = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.gpuTimer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
    // the post-processing chain renders several passes per frame; count them all together
    renderer.info.autoReset = false;
  }

  beginFrame() {
    const now = performance.now();
    this.renderer.info.reset();
    if (!this.enabled) { this.lastFrame = now; return; }
    const i = this.count % RING;
    this.frame[i] = this.lastFrame ? now - this.lastFrame : 16.7;
    this.lastFrame = now;
    this.frameStart = now;
    for (const s of SECTIONS) this.raw[s] = 0;
    this.t0 = now;
  }

  /** time since the last mark is charged to `s` */
  mark(s: PerfSection) {
    if (!this.enabled) return;
    const now = performance.now();
    this.raw[s] += now - this.t0;
    this.t0 = now;
  }

  /** skip time since the last mark (not charged to any section) */
  skip() { if (this.enabled) this.t0 = performance.now(); }

  gpuBegin() { if (this.enabled) this.gpuTimer.begin(); }
  gpuEnd() { if (this.enabled) this.gpuTimer.end(); }

  endFrame() {
    const r = this.renderer.info.render;
    this.calls = r.calls; this.triangles = r.triangles; this.points = r.points; this.lines = r.lines;
    if (!this.enabled) return;
    const i = this.count % RING;
    this.cpu[i] = performance.now() - this.frameStart;
    this.gpuTimer.poll();
    this.gpu[i] = this.gpuTimer.last;
    for (const s of SECTIONS) this.sect[s] += (this.raw[s] - this.sect[s]) * 0.1;
    this.count++;
  }

  /** stats over the most recent `n` frames */
  summary(n = 600) {
    n = Math.min(n, this.count, RING);
    if (n === 0) return null;
    const fr: number[] = [], cpu: number[] = [], gpu: number[] = [];
    for (let k = 0; k < n; k++) {
      const i = (this.count - 1 - k + RING) % RING;
      fr.push(this.frame[i]); cpu.push(this.cpu[i]);
      if (this.gpu[i] >= 0) gpu.push(this.gpu[i]);
    }
    return summarize(fr, cpu, gpu);
  }

  /** newest frame time (ms) */
  get lastFrameMs() { return this.count ? this.frame[(this.count - 1) % RING] : 0; }
}

export function summarize(fr: number[], cpu: number[], gpu: number[]) {
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const sorted = [...fr].sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  // 1% low: the average FPS of the slowest 1% of frames
  const worst = sorted.slice(Math.floor(sorted.length * 0.99));
  const avgMs = mean(fr);
  return {
    frames: fr.length,
    avgFps: 1000 / avgMs,
    low1Fps: 1000 / mean(worst.length ? worst : sorted),
    avgMs, p50Ms: pct(0.5), p99Ms: pct(0.99), maxMs: sorted[sorted.length - 1],
    cpuMs: mean(cpu),
    gpuMs: gpu.length ? mean(gpu) : -1,
  };
}

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x2206) Direct3D11 ...)" -> "NVIDIA GeForce RTX 3080" */
export function gpuLabel(s: string) {
  const m = /ANGLE \(([^,]+),\s*([^,]+?)(?:\s*\(0x[0-9a-fA-F]+\))?\s*(?:Direct3D|OpenGL|Vulkan|Metal|,|\))/.exec(s);
  return (m ? m[2] : s).trim().slice(0, 48);
}
