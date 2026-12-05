import { SECTIONS, type PerfStats } from '../core/Perf';

export type StatLine = [label: string, value: string];
export type StatGroup = { title: string; lines: () => StatLine[] };

const NA = '<span class="na">n/a</span>';

/**
 * F3 developer overlay. Text refreshes 4 times a second; the frame-time graph every frame.
 * Systems contribute their own groups of lines, so new systems (LODs, streaming, garages)
 * can report stats without the overlay knowing about them.
 */
export class PerfOverlay {
  private el: HTMLDivElement;
  private text: HTMLDivElement;
  private graph: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private groups: StatGroup[] = [];
  private acc = 0;
  visible = false;

  constructor(private stats: PerfStats) {
    this.el = document.createElement('div');
    this.el.id = 'perf';
    this.el.className = 'hidden';
    this.el.innerHTML = '<div class="perf-head"><b>PERFORMANCE</b><span>F3 hide · F4 benchmark</span></div>';
    this.graph = document.createElement('canvas');
    this.graph.width = 300; this.graph.height = 64;
    this.g = this.graph.getContext('2d')!;
    this.text = document.createElement('div');
    this.el.append(this.graph, this.text);
    document.body.appendChild(this.el);
  }

  addGroup(g: StatGroup) { this.groups.push(g); }

  toggle(v = !this.visible) {
    this.visible = v;
    this.stats.enabled = v || this.stats.enabled;
    this.el.classList.toggle('hidden', !v);
    if (v) this.acc = 1;
  }

  update(dt: number) {
    if (!this.visible) return;
    this.drawGraph();
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    this.text.innerHTML = this.render();
  }

  private render() {
    const s = this.stats;
    const now = s.summary(60), long = s.summary(1200);
    const f = (v: number, d = 1) => (v < 0 || !isFinite(v) ? NA : v.toFixed(d));
    const out: string[] = [];
    if (now && long) {
      out.push(`<div class="big"><b>${Math.round(now.avgFps)}</b> fps <span>avg ${Math.round(long.avgFps)} · 1% low ${Math.round(long.low1Fps)}</span></div>`);
      out.push(row('Frame', `${f(now.avgMs, 2)} ms <i>p99 ${f(long.p99Ms, 1)}</i>`));
      out.push(row('CPU (game frame)', `${f(now.cpuMs, 2)} ms`));
      out.push(row('GPU (scene render)', s.gpuTimer.available ? (now.gpuMs >= 0 ? `${f(now.gpuMs, 2)} ms` : '<span class="na">waiting</span>') : `${NA} <i>no timer query ext.</i>`));
    }
    out.push('<h4>CPU by system (ms)</h4><div class="cols">');
    for (const k of SECTIONS) out.push(`<span>${k}</span><b>${s.sect[k].toFixed(2)}</b>`);
    out.push('</div>');
    for (const g of this.groups) {
      out.push(`<h4>${g.title}</h4>`);
      for (const [l, v] of g.lines()) out.push(row(l, v));
    }
    return out.join('');
  }

  private drawGraph() {
    const s = this.stats, g = this.g, W = this.graph.width, H = this.graph.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, W, H);
    // scale: 0..50 ms, reference lines at 60 and 30 fps
    const y = (ms: number) => H - Math.min(ms, 50) / 50 * H;
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
    for (const ms of [8.33, 16.67, 33.3]) { g.beginPath(); g.moveTo(0, y(ms) + 0.5); g.lineTo(W, y(ms) + 0.5); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.font = '9px monospace';
    g.fillText('120', 2, y(8.33) - 2); g.fillText('60', 2, y(16.67) - 2); g.fillText('30', 2, y(33.3) - 2);
    const n = Math.min(W, s.count);
    const series = (arr: Float32Array, color: string) => {
      g.strokeStyle = color; g.beginPath();
      let started = false;
      for (let k = 0; k < n; k++) {
        const i = (s.count - n + k + arr.length) % arr.length;
        const v = arr[i];
        if (v < 0) { started = false; continue; }
        const px = W - n + k;
        if (!started) { g.moveTo(px, y(v)); started = true; } else g.lineTo(px, y(v));
      }
      g.stroke();
    };
    series(s.gpu, '#ff5fa8');
    series(s.cpu, '#5fd7ff');
    series(s.frame, '#ffe9a8');
  }
}

function row(l: string, v: string) { return `<div class="r"><span>${l}</span><b>${v}</b></div>`; }

export const fmt = {
  n: (v: number) => (v >= 1e6 ? (v / 1e6).toFixed(2) + ' M' : v >= 1e4 ? (v / 1e3).toFixed(1) + ' k' : String(Math.round(v))),
  na: (why = '') => `${NA}${why ? ` <i>${why}</i>` : ''}`,
};
