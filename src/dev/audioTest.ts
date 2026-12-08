import { engineVoice, EngineVoice, loadEngineWorklet } from '../audio/engineSynth';
import { SampleBanks } from '../audio/samples';
import type { EngineAudio } from '../vehicles/VehicleDef';
import { ROSTER } from '../vehicles/roster';

/**
 * `atest()` in the dev console: renders every engine configuration offline (OfflineAudioContext,
 * no speakers involved) and measures it - peak, RMS, the strongest spectral line against the
 * expected firing frequency, and how much energy sits at half-orders (the burble of uneven
 * layouts). Then it decodes every recorded bank and reports its peak. Numbers, not listening.
 */
const SR = 44100;

function goertzel(x: Float32Array, f: number) {
  const w = (2 * Math.PI * f) / SR, c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { const s = x[i] + c * s1 - s2; s2 = s1; s1 = s; }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / x.length;
}

async function render(e: EngineAudio, rpm: number, load: number, seconds = 1, noise = 1) {
  const ctx = new OfflineAudioContext(1, Math.round(SR * seconds), SR);
  if (!(await loadEngineWorklet(ctx))) throw new Error('AudioWorklet unavailable');
  const v = new EngineVoice(ctx, { ...engineVoice(e), noise });
  v.param('rpm').value = rpm; v.param('load').value = load; v.param('level').value = 1;
  v.node.connect(ctx.destination);
  return (await ctx.startRendering()).getChannelData(0);
}

/** in-place radix-2 FFT magnitude spectrum (Hann window) */
export function spectrum(x: Float32Array, n = 32768) {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n && i < x.length; i++) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const m = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) m[i] = Math.hypot(re[i], im[i]);
  return m;
}

/**
 * Whine: energy above 1.5 kHz that does not sit on a multiple of the engine-cycle frequency
 * (rpm/120). A real engine's sound is periodic in the cycle, so anything between those lines is
 * an artefact (aliasing, filter ringing, a stray oscillator). Returns that share and the
 * strongest offending tones.
 */
export function whine(x: Float32Array, rpm: number, sr = SR) {
  const n = 32768, m = spectrum(x, n), hz = sr / n, cyc = rpm / 120;
  let all = 0, off = 0, hi = 0;
  const peaks: [number, number][] = [];
  for (let i = 1; i < n / 2; i++) {
    const f = i * hz, e = m[i] * m[i];
    all += e;
    if (f < 1500) continue;
    hi += e;
    const d = Math.abs(f / cyc - Math.round(f / cyc)) * cyc;
    if (d > 4 * hz) { off += e; if (m[i] > m[i - 1] && m[i] >= m[i + 1]) peaks.push([f, m[i]]); }
  }
  peaks.sort((a, b) => b[1] - a[1]);
  const top = peaks.length ? peaks[0][1] : 1;
  // octave-band balance: how far the 4k, 8k and 16k octaves sit below the loudest octave
  const oct: number[] = [];
  for (let lo = 62.5; lo < sr / 2; lo *= 2) { let e = 0; for (let i = Math.ceil(lo / hz); i < Math.min(n / 2, (2 * lo) / hz); i++) e += m[i] * m[i]; oct.push(10 * Math.log10(e + 1e-30)); }
  const mx = Math.max(...oct);
  let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
  return { peak: +pk.toFixed(2), d4k: +(oct[6] - mx).toFixed(1), d8k: +(oct[7] - mx).toFixed(1), d16k: +(oct[8] - mx).toFixed(1), hiShare: +(hi / all).toFixed(4), offShare: +(off / (hi || 1)).toFixed(3), tones: peaks.slice(0, 4).map(([f, a]) => `${f.toFixed(0)}Hz ${(20 * Math.log10(a / top)).toFixed(0)}dB`) };
}

export async function whineTest() {
  const rows: Record<string, unknown>[] = [];
  for (const [name, e] of CONFIGS) {
    for (const [rpm, load] of [[e.idleRpm, 0.05], [3000, 1], [6000, 1], [4500, 0]] as const) {
      const x = await render(e, rpm, load, 1);
      const y = await render(e, rpm, load, 1, 0);
      const w = whine(y.subarray(SR * 0.2), rpm);
      rows.push({ engine: name, rpm, load, ...whine(x.subarray(SR * 0.2), rpm), tonalOff: w.offShare, tonalTones: w.tones.slice(0, 2).join(' ') });
    }
  }
  console.table(rows);
  return rows;
}

const CONFIGS: [string, EngineAudio][] = [
  ['I4 na', { cylinders: 4, layout: 'I', aspiration: 'na', idleRpm: 800, redline: 7000, electric: false }],
  ['I6 turbo', { cylinders: 6, layout: 'I', aspiration: 'turbo', idleRpm: 750, redline: 7000, electric: false }],
  ['flat-4', { cylinders: 4, layout: 'flat', aspiration: 'turbo', idleRpm: 800, redline: 7000, electric: false }],
  ['V8 cross', { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 650, redline: 6500, electric: false }],
  ['V12', { cylinders: 12, layout: 'V', aspiration: 'na', idleRpm: 900, redline: 8500, electric: false }],
];

export async function audioTest() {
  const configs: [string, EngineAudio][] = [
    ['I4 na', { cylinders: 4, layout: 'I', aspiration: 'na', idleRpm: 800, redline: 7000, electric: false }],
    ['I6 turbo', { cylinders: 6, layout: 'I', aspiration: 'turbo', idleRpm: 750, redline: 7000, electric: false }],
    ['flat-4', { cylinders: 4, layout: 'flat', aspiration: 'turbo', idleRpm: 800, redline: 7000, electric: false }],
    ['flat-6', { cylinders: 6, layout: 'flat', aspiration: 'na', idleRpm: 900, redline: 9000, electric: false }],
    ['V6 tt', { cylinders: 6, layout: 'V', aspiration: 'twin-turbo', idleRpm: 750, redline: 7000, electric: false }],
    ['V8 cross', { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 650, redline: 6500, electric: false }],
    ['V8 flat', { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 1000, redline: 8500, electric: false }],
    ['V10', { cylinders: 10, layout: 'V', aspiration: 'na', idleRpm: 1000, redline: 8500, electric: false }],
    ['V12', { cylinders: 12, layout: 'V', aspiration: 'na', idleRpm: 900, redline: 8500, electric: false }],
    ['W16 qt', { cylinders: 16, layout: 'W', aspiration: 'quad-turbo', idleRpm: 900, redline: 6700, electric: false }],
  ];
  const rows: Record<string, unknown>[] = [];
  for (const [name, e] of configs) {
    for (const [rpm, load] of [[e.idleRpm, 0.05], [3000, 1], [6000, 1]] as const) {
      const x = await render(e, rpm, load, 1);
      const tail = x.subarray(SR * 0.25);
      let peak = 0, sum = 0;
      for (const s of tail) { peak = Math.max(peak, Math.abs(s)); sum += s * s; }
      const fire = (rpm / 120) * e.cylinders;
      const crank = rpm / 60;
      // strongest line among crank orders 0.5..(cyl) in half-order steps
      let best = 0, bestF = 0;
      for (let k = 1; k <= e.cylinders * 2; k++) { const f = crank * k * 0.5; const m = goertzel(tail, f); if (m > best) { best = m; bestF = f; } }
      const atFire = goertzel(tail, fire);
      // energy at half-orders that are not multiples of the firing frequency: the uneven-firing burble
      let sub = 0;
      for (let k = 1; k < e.cylinders; k++) { const f = crank * k * 0.5; if (Math.abs((f / fire) - Math.round(f / fire)) > 0.01) sub += goertzel(tail, f); }
      rows.push({ engine: name, rpm, load, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / tail.length).toFixed(3), fireHz: +fire.toFixed(1), strongestHz: +bestF.toFixed(1), fireLine: +(atFire / (best || 1)).toFixed(2), subOrders: +(sub / (atFire || 1)).toFixed(2) });
    }
  }
  console.table(rows);
  // recorded banks
  const ctx = new OfflineAudioContext(1, SR, SR);
  const banks = new SampleBanks(ctx);
  await banks.load();
  const bankRows: Record<string, unknown>[] = [];
  const names = ['step_concrete', 'step_gravel', 'step_grass', 'step_wood', 'step_sand', 'hit_metal', 'crash_metal', 'glass', 'glass_hit', 'hit_wood', 'hit_generic', 'debris', 'scrape', 'clink', 'starter', 'door_open', 'door_close', 'explosion', 'splash', 'waves', 'amb_traffic', 'amb_crickets', 'amb_birds'];
  for (const n of names) {
    const b = banks.buffer(n);
    if (!b) { bankRows.push({ bank: n, loaded: false }); continue; }
    let peak = 0;
    for (let c = 0; c < b.numberOfChannels; c++) for (const s of b.getChannelData(c)) peak = Math.max(peak, Math.abs(s));
    bankRows.push({ bank: n, loaded: true, seconds: +b.duration.toFixed(2), variations: banks.count(n) || 'loop', peak: +peak.toFixed(3) });
  }
  console.table(bankRows);
  const roster = ROSTER.map((v) => v.audio).filter((a) => !a.electric);
  return { engines: rows, banks: bankRows, rosterEngines: roster.length };
}

/**
 * `ltest()`: the live mix, measured. Holds the running audio at a few rpm/load points for real
 * time (the game's own frame is overridden), taps the engine voice and the master output with
 * analysers, and reports octave balance and any narrow tone standing 15 dB above its neighbours.
 */
export async function liveTest(points: [number, number, number][] = [[0, 0.02, 0], [3000, 1, 20], [6000, 1, 35], [5000, 0, 30]]) {
  const g = (window as any).game, a = g.audio, ctx: AudioContext | undefined = a.ctx;
  if (!ctx || ctx.state !== 'running') return 'audio not running: click the game first';
  const undo: (() => void)[] = [];
  const tap = (n: AudioNode) => { const an = ctx.createAnalyser(); an.fftSize = 32768; an.smoothingTimeConstant = 0; n.connect(an); undo.push(() => n.disconnect(an)); return an; };
  const taps: Record<string, AnalyserNode> = { engine: tap(a.engGain), out: tap(a.out) };
  const real = a.update.bind(a);
  let last: any = null, force: any = null;
  a.update = (p: any) => { last = p; real(force ? { ...p, ...force } : p); };
  const hz = ctx.sampleRate / 32768;
  const read = (an: AnalyserNode) => {
    const d = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(d);
    const oct: Record<string, number> = {};
    for (let lo = 62.5; lo < 16000; lo *= 2) { let e = 0; for (let i = Math.ceil(lo / hz); i < (2 * lo) / hz; i++) e += 10 ** (d[i] / 10); oct[Math.round(lo)] = +(10 * Math.log10(e + 1e-30)).toFixed(1); }
    const tones: string[] = [];
    for (let i = 24; i < d.length - 24; i++) {
      if (i * hz < 1200 || d[i] < d[i - 1] || d[i] < d[i + 1] || d[i] < -110) continue;
      const nb = [...d.slice(i - 20, i - 4), ...d.slice(i + 5, i + 21)].sort((x, y) => x - y);
      if (d[i] - nb[16] > 15) tones.push(`${Math.round(i * hz)}Hz`);
    }
    return { oct, tones: tones.slice(0, 6).join(' ') };
  };
  const rows: Record<string, unknown>[] = [];
  try {
    for (const [rpm, throttle, speed] of points) {
      force = { rpm: rpm || g.car.rpm, throttle, speed, gear: 3 };
      const t0 = performance.now();
      while (performance.now() - t0 < 2500) { if (last) a.update({ ...last }); await new Promise((r) => setTimeout(r, 50)); }
      for (const [k, an] of Object.entries(taps)) rows.push({ tap: k, rpm: force.rpm, throttle, ...read(an) });
    }
  } finally {
    a.update = real; undo.forEach((f) => f());
  }
  console.table(rows.map((r: any) => ({ ...r, oct: JSON.stringify(r.oct) })));
  return rows;
}

/**
 * `btest()` in the dev console: renders the backfire bus alone (the worklet's second output) on a
 * steady overrun for every exhaust system and overrun map of one engine, and measures it: peak,
 * RMS, crest factor (peak over RMS: high means punchy, low means mush), samples at the ceiling
 * (clipping), spectral centroid (brightness), the share of energy under 120 Hz (punch), and how
 * many bangs fired. Numbers, not listening.
 */
export async function backfireTest(e: EngineAudio = { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 800, redline: 7200, electric: false }, seconds = 4, pops?: number) {
  const rows: Record<string, unknown>[] = [];
  for (const exhaust of [0, 1, 2, 3, 4]) for (const overrun of [1, 2, 3, 4]) {
    const ctx = new OfflineAudioContext(2, Math.round(SR * seconds), SR);
    if (!(await loadEngineWorklet(ctx))) throw new Error('AudioWorklet unavailable');
    const v = new EngineVoice(ctx, engineVoice(e, { engine: 0, turbo: 0, exhaust, overrun }));
    let bangs = 0, flame = 0;
    v.onBang((s) => { bangs++; flame = Math.max(flame, s); });
    v.param('rpm').value = 5200; v.param('load').value = 0; v.param('level').value = 0.5; v.param('heat').value = 0.9;
    // the same pops value the game would send just after a hard lift on this map
    v.param('pops').value = pops ?? Math.min(1, [0, 0.12, 0.32, 0.55, 0.85][overrun] * 0.9 * (1 + 0.15 * exhaust));
    const merge = ctx.createChannelMerger(2);
    v.node.connect(merge, 0, 0); v.node.connect(merge, 1, 1);
    merge.connect(ctx.destination);
    const buf = await ctx.startRendering();
    const x = buf.getChannelData(1), eng = buf.getChannelData(0);
    let peak = 0, sq = 0, clip = 0, esq = 0;
    for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; if (a >= 0.975) clip++; sq += x[i] * x[i]; esq += eng[i] * eng[i]; }
    const rms = Math.sqrt(sq / x.length);
    // spectrum of the loudest 0.74 s
    let best = 0, bestE = -1;
    for (let s0 = 0; s0 + 32768 <= x.length; s0 += 8192) { let en = 0; for (let i = s0; i < s0 + 32768; i += 8) en += x[i] * x[i]; if (en > bestE) { bestE = en; best = s0; } }
    const mag = spectrum(x.subarray(best, best + 32768));
    let num = 0, den = 0, low = 0;
    for (let k = 1; k < mag.length; k++) { const f = (k * SR) / 32768, p = mag[k] * mag[k]; num += f * p; den += p; if (f < 120) low += p; }
    rows.push({ exhaust, overrun, bangs, perSec: +(bangs / seconds).toFixed(1), peak: +peak.toFixed(3), rms: +rms.toFixed(4), crest: +(peak / (rms || 1)).toFixed(1), clipped: clip, centroidHz: Math.round(num / (den || 1)), lowShare: +(low / (den || 1)).toFixed(3), engineRms: +Math.sqrt(esq / x.length).toFixed(4), maxFlame: +flame.toFixed(2) });
  }
  console.table(rows);
  return rows;
}

/** render one configuration's backfire bus and return it (for saving as a WAV or plotting) */
export async function backfireRender(exhaust: number, overrun: number, seconds = 3, pops = 0.6, e: EngineAudio = { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 800, redline: 7200, electric: false }) {
  const ctx = new OfflineAudioContext(1, Math.round(SR * seconds), SR);
  if (!(await loadEngineWorklet(ctx))) throw new Error('AudioWorklet unavailable');
  const v = new EngineVoice(ctx, engineVoice(e, { engine: 0, turbo: 0, exhaust, overrun }));
  v.param('rpm').value = 5200; v.param('load').value = 0; v.param('level').value = 0.5; v.param('heat').value = 0.9; v.param('pops').value = pops;
  v.node.connect(ctx.destination, 1);
  return (await ctx.startRendering()).getChannelData(0);
}
