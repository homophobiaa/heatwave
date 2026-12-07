import type { EngineAudio } from '../vehicles/VehicleDef';

/**
 * Combustion engine synthesis in an AudioWorklet. Instead of tuned oscillators, the processor
 * turns the crank and fires each cylinder at its real crank angle: every firing is a pressure
 * kick (plus a burst of flow noise) sent down its bank's exhaust, a pair of pipe resonances and a
 * muffler. The character of each layout falls out of its firing intervals: an even 180° I4 buzzes
 * at second order, a cross-plane V8's uneven per-bank pulses burble, a 60° V12 is smooth and dense,
 * a boxer four with unequal headers lopes. Load sharpens the pulses and opens the muffler; on
 * overrun they thin out and occasionally misfire into a crackle.
 */

export interface EngineTune {
  /** performance engine tune 0..4: sharper, louder pulses */
  engine: number;
  /** aftermarket turbo fitted */
  turbo: number;
  /** exhaust system 0 factory, 1 sport, 2 performance, 3 race, 4 straight pipe */
  exhaust: number;
  /** overrun map 0 off, 1 factory, 2 sport, 3 aggressive, 4 extreme */
  overrun?: number;
}

/**
 * What each exhaust system does to an engine's own voice (multipliers on its layout's values, so
 * a V8 stays a V8 and a flat-six a flat-six): the muffler opens, the pipes drop and resonate
 * harder, the rasp (upper pipe mode) and flow noise grow, and the whole thing gets louder and
 * rougher. A straight pipe has no muffler at all: loud, raw and raspy rather than deep.
 */
export const EXHAUST_VOICE = [
  { muffle: 1, open: 1, pipe: 1, drone: 1, rasp: 1, noise: 1, trim: 1, rough: 1, crack: 0.15 },
  { muffle: 1.15, open: 1.2, pipe: 0.97, drone: 1.15, rasp: 1.12, noise: 1.08, trim: 1.12, rough: 1.05, crack: 0.3 },
  { muffle: 1.3, open: 1.45, pipe: 0.94, drone: 1.32, rasp: 1.3, noise: 1.18, trim: 1.25, rough: 1.12, crack: 0.5 },
  { muffle: 1.55, open: 1.8, pipe: 0.91, drone: 1.4, rasp: 1.6, noise: 1.35, trim: 1.42, rough: 1.22, crack: 0.75 },
  { muffle: 2.1, open: 2.5, pipe: 0.95, drone: 1.15, rasp: 2.1, noise: 1.7, trim: 1.6, rough: 1.4, crack: 1 },
];
/** overrun maps: how readily the pipe pops, how long the burble lasts after a lift (s), how loud */
export const OVERRUN_MAP = [
  { rate: 0, hold: 0, loud: 0 },
  { rate: 0.12, hold: 0.5, loud: 0.45 },
  { rate: 0.32, hold: 1.1, loud: 0.75 },
  { rate: 0.55, hold: 1.9, loud: 1.05 },
  { rate: 0.85, hold: 3.0, loud: 1.4 },
];

export interface EngineVoiceOpts {
  /** crank angle (deg, 0..720) of each firing, ascending */
  angles: number[];
  /** exhaust bank of each firing */
  banks: number[];
  /** per-firing amplitude (cylinder-to-cylinder variation gives the lope) */
  amps: number[];
  /** two pipe resonances (Hz) and their mix per bank */
  pipes: [number, number][];
  res: [number, number];
  /** pulse length scale (smaller = sharper, brighter) */
  sharp: number;
  /** muffler cutoff range (Hz) at no load and full load */
  muffle: [number, number];
  /** intake roar level */
  intake: number;
  /** firing-to-firing randomness */
  rough: number;
  /** overall level trim so every layout sits at a similar loudness */
  trim: number;
  /** flow-noise amount (1 = normal; tests set 0 to measure the tonal part alone) */
  noise: number;
  /** overrun bang loudness, and how bright their crack is (how open the exhaust is, 0..1) */
  bang: number;
  crack: number;
  /** idle speed (rpm): the overrun runs down to just above it */
  idle: number;
}

const PROC = /* js */ `
class HeatwaveEngine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 800, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'level', defaultValue: 0, minValue: 0, maxValue: 4, automationRate: 'k-rate' },
      { name: 'pops', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor(o) {
    super();
    const c = o.processorOptions;
    this.c = c;
    this.N = c.angles.length;
    this.th = 0; this.next = 0;
    const B = c.pipes.length;
    this.kick = new Float64Array(B); this.nz = new Float64Array(B); this.att = new Float64Array(B); this.nlp = new Float64Array(B); this.nlp2 = new Float64Array(B);
    this.dk = 0.99; this.ak = 0.5; this.post = 0;
    // two band-pass resonators and a low-pass body per bank
    this.r = [];
    for (let b = 0; b < B; b++) this.r.push({ a: this.bq(), b: this.bq(), lp: 0 });
    this.dc = 0; this.dcx = 0; this.muf = 0; this.muf2 = 0; this.inN = 0; this.inN2 = 0; this.inEnv = 0;
    this.seed = 12345 + Math.floor(Math.random() * 1e6);
    this.lastCut = -1;
    this.setPipes(1);
    // overrun bangs: a crack of burning gas at the tailpipe and a thump down the pipe
    this.chain = 0; this.shot = 0; this.bE = 0; this.bT = 0; this.bN = 0; this.bN2 = 0; this.bPh = 0;
    this.port.onmessage = (e) => { if (e.data && e.data.shot) this.shot = Math.max(this.shot, e.data.shot); };
  }
  bangAt(b, s) {
    const c = this.c;
    this.kick[b] += s * 2.2;
    this.bE += s; this.bT += s * 0.8;
    if (s * c.bang > 0.18) this.port.postMessage(s * c.bang);
  }
  bq() { return { b0: 0, b1: 0, b2: 0, a1: 0, a2: 0, x1: 0, x2: 0, y1: 0, y2: 0 }; }
  band(f, q, s) {
    const w = 2 * Math.PI * Math.min(f, sampleRate * 0.45) / sampleRate, al = Math.sin(w) / (2 * q), a0 = 1 + al;
    s.b0 = al / a0; s.b1 = 0; s.b2 = -al / a0; s.a1 = -2 * Math.cos(w) / a0; s.a2 = (1 - al) / a0;
  }
  setPipes(scale) {
    const c = this.c;
    for (let b = 0; b < this.r.length; b++) { this.band(c.pipes[b][0] * scale, 2.2, this.r[b].a); this.band(c.pipes[b][1] * scale, 3.5, this.r[b].b); }
  }
  run(s, x) {
    const y = s.b0 * x + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
    s.x2 = s.x1; s.x1 = x; s.y2 = s.y1; s.y1 = y; return y;
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  fire(i, load, over, frac, pops, fireHz) {
    const c = this.c, b = c.banks[i];
    let a = c.amps[i] * (1 + c.rough * (this.rnd() - 0.5)) * (0.28 + 0.72 * load);
    if (over) {
      // overrun: weak, uneven combustion. Unburnt fuel lights off in the hot pipe - in chains,
      // the way a real burble runs, rather than as an independent coin toss per firing
      a *= 0.4 + 0.3 * this.rnd();
      if (pops > 0) {
        // about 40 bangs a second at full tilt, bunched into bursts, whatever the cylinder count
        if (this.rnd() < Math.min(0.85, pops * (40 / fireHz) * (0.35 + 1.65 * this.chain))) {
          this.bangAt(b, (0.3 + 0.7 * this.rnd()) * (0.45 + 0.55 * pops));
          this.chain = Math.min(1, this.chain + 0.45);
        } else this.chain *= 0.7;
      }
    }
    // a bang asked for by the gearbox (an ignition cut on the shift)
    if (this.shot > 0) { this.bangAt(b, this.shot); this.shot = 0; }
    // the firing happened frac samples ago: start the pulse part-way through, so firing times are
    // not snapped to the sample grid (the jitter of snapping is heard as an inharmonic whine)
    this.kick[b] += a * Math.pow(this.dk, frac);
    this.att[b] += a * (1 - Math.pow(this.ak, frac)) * 0.5;
    this.nz[b] += a * (0.35 + 0.5 * load + (over ? 0.5 : 0)) * c.noise;
    this.inEnv += a;
  }
  process(_in, out, p) {
    const o = out[0][0];
    if (!o) return true;
    const c = this.c, N = this.N;
    const rpm = p.rpm[0], load = p.load[0], level = p.level[0];
    const B = this.r.length;
    if (level <= 0.0001 && rpm < 1) { o.fill(0); for (let ch = 1; ch < out[0].length; ch++) out[0][ch].fill(0); return true; }
    const dth = (rpm / 60) * 360 / sampleRate; // crank degrees per sample
    const fireHz = Math.max(1, (rpm / 120) * N);
    // pulse length: shorter with load and tune, never longer than about half the firing interval
    const tau = Math.min(c.sharp * (1.9 - 0.8 * load) * 0.001, 0.42 / fireHz);
    const dk = (this.dk = Math.exp(-1 / (sampleRate * tau)));
    const dn = Math.exp(-1 / (sampleRate * tau * 1.6));
    // every pulse rises over a fraction of a millisecond instead of jumping: a pressure wave has a
    // finite front, and an instant step sprays energy past Nyquist that folds back as whine
    const ak = (this.ak = Math.exp(-1 / (sampleRate * 0.00012)));
    // pipes sing a little higher as the gas heats up with rpm
    const scale = 1 + Math.min(1, rpm / 9000) * 0.18;
    if (Math.abs(scale - this.lastCut) > 0.004) { this.setPipes(scale); this.lastCut = scale; }
    const cut = c.muffle[0] + (c.muffle[1] - c.muffle[0]) * (0.35 * Math.min(1, rpm / 8000) + 0.65 * load);
    const mk = 1 - Math.exp(-2 * Math.PI * cut / sampleRate);
    const lpk = 1 - Math.exp(-2 * Math.PI * 180 / sampleRate);
    // gas-flow noise is broadband but rolls off well below the hiss of white noise
    // (two poles, and low enough that the rasp resonator never turns it into a whistle)
    const nk = 1 - Math.exp(-2 * Math.PI * Math.min(cut * 0.5, 700 + 900 * load) / sampleRate);
    const over = load < 0.06 && rpm > c.idle * 1.45;
    const pops = p.pops[0];
    // bangs: the crack decays in a few ms, the thump rings at the pipe's own note
    const bd = Math.exp(-1 / (sampleRate * 0.006)), btd = Math.exp(-1 / (sampleRate * 0.02));
    const bk = 1 - Math.exp(-2 * Math.PI * (1800 + 3200 * c.crack) / sampleRate);
    const bw = 2 * Math.PI * c.pipes[0][0] * 0.85 / sampleRate;
    const inK = 1 - Math.exp(-2 * Math.PI * (650 + 350 * load) / sampleRate);
    // the breathing envelope sums every firing: without this it grew tenfold by the redline and the
    // intake's hiss took over the whole upper-mid (the whistle heard when revving)
    const inNorm = Math.sqrt(1 - Math.pow(0.9985, sampleRate / fireHz));
    const pk = 1 - Math.exp(-2 * Math.PI * 7500 / sampleRate);
    const gr0 = c.res[0], gr1 = c.res[1], drive = c.trim * level * 0.6 * (1 + 0.45 * Math.min(1, rpm / 8000));
    for (let n = 0; n < o.length; n++) {
      this.th += dth;
      while (this.next < N && this.th >= c.angles[this.next]) { this.fire(this.next, load, over, (this.th - c.angles[this.next]) / dth, pops, fireHz); this.next++; }
      if (this.th >= 720) {
        this.th -= 720; this.next = 0;
        while (this.next < N && this.th >= c.angles[this.next]) { this.fire(this.next, load, over, (this.th - c.angles[this.next]) / dth, pops, fireHz); this.next++; }
      }
      let sum = 0;
      for (let b = 0; b < B; b++) {
        const k = this.kick[b];
        this.kick[b] = k * dk; this.nz[b] *= dn;
        const a = (this.att[b] += (k - this.att[b]) * (1 - ak));
        const z1 = (this.nlp[b] += (this.nz[b] * (this.rnd() * 2 - 1) - this.nlp[b]) * nk);
        const z = (this.nlp2[b] += (z1 - this.nlp2[b]) * nk);
        const x = a + z * 1.1;
        const R = this.r[b];
        R.lp += (x - R.lp) * lpk;
        // the rasp rings on the pulses; fed noise it sings a pitched hiss that climbs with the revs
        sum += R.lp * 1.6 + this.run(R.a, x) * gr0 + this.run(R.b, a + z * 0.25) * gr1 + x * 0.12;
      }
      // remove DC (the kicks are one-sided pressure), then the muffler (two poles)
      const hp = sum - this.dcx + 0.995 * this.dc; this.dcx = sum; this.dc = hp;
      this.muf += (hp - this.muf) * mk; this.muf2 += (this.muf - this.muf2) * mk;
      // intake: band noise breathing with the firings, mostly under load
      this.inEnv *= 0.9985;
      // two poles, so the roar stays a roar and does not reach up into a hiss
      this.inN += ((this.rnd() * 2 - 1) - this.inN) * inK; this.inN2 += (this.inN - this.inN2) * inK;
      const intake = this.inN2 * 3.3 * this.inEnv * inNorm * c.intake * c.noise * (0.15 + load) * Math.min(1, rpm / 4000);
      // gentle saturation (driven well short of clipping), then smooth off what it adds up top
      this.bE *= bd; this.bT *= btd; this.bPh += bw;
      this.bN += ((this.rnd() * 2 - 1) - this.bN) * bk; this.bN2 += (this.bN - this.bN2) * bk;
      const bang = (this.bN2 * this.bE * (1.2 + 1.6 * c.crack) + Math.sin(this.bPh) * this.bT * 0.5) * c.bang;
      const v = (this.muf2 * 0.92 + this.muf * 0.08 + intake + bang) * drive;
      this.post += (1.6 * Math.tanh(v) - this.post) * pk;
      o[n] = this.post;
    }
    for (let ch = 1; ch < out[0].length; ch++) out[0][ch].set(o);
    return true;
  }
}
registerProcessor('heatwave-engine', HeatwaveEngine);
`;

const loaded = new WeakMap<BaseAudioContext, Promise<boolean>>();

/** register the processor once per context; false when AudioWorklet is unavailable */
export function loadEngineWorklet(ctx: BaseAudioContext): Promise<boolean> {
  let p = loaded.get(ctx);
  if (!p) {
    p = (async () => {
      if (!ctx.audioWorklet) return false;
      const url = URL.createObjectURL(new Blob([PROC], { type: 'application/javascript' }));
      try { await ctx.audioWorklet.addModule(url); return true; } catch { return false; } finally { URL.revokeObjectURL(url); }
    })();
    loaded.set(ctx, p);
  }
  return p;
}

/** seeded per-cylinder variation, so a given car always lopes the same way */
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** the firing layout and exhaust voicing of an engine configuration */
export function engineVoice(e: EngineAudio, tune: EngineTune = { engine: 0, turbo: 0, exhaust: 0 }): EngineVoiceOpts {
  const n = Math.max(1, e.cylinders);
  const even = (k: number, bankOf: (i: number) => number) => {
    const angles: number[] = [], banks: number[] = [];
    for (let i = 0; i < k; i++) { angles.push((720 / k) * i); banks.push(bankOf(i)); }
    return { angles, banks };
  };
  let fire: { angles: number[]; banks: number[] };
  let pipes: [number, number][];
  let res: [number, number] = [0.9, 0.35];
  let sharp = 1, rough = 0.08, intake = 0.25, trim = 1, vary = 0.06;
  let muffle: [number, number] = [900, 4200];
  const flatPlane = e.layout === 'V' && n === 8 && (e.crank === 'flat' || (e.crank !== 'cross' && e.redline >= 8000));
  if (e.layout === 'V' && n === 8 && !flatPlane) {
    // cross-plane: firing order 1-8-4-3-6-5-7-2, odd cylinders on the left bank. Each bank sees
    // uneven gaps (90/180/270°) - the burble
    fire = { angles: [0, 90, 180, 270, 360, 450, 540, 630], banks: [0, 1, 1, 0, 1, 0, 0, 1] };
    pipes = [[92, 410], [98, 430]]; sharp = 1.25; rough = 0.14; vary = 0.1; muffle = [650, 3200]; trim = 1.05;
  } else if (flatPlane) {
    fire = even(8, (i) => i % 2);
    pipes = [[125, 690], [130, 720]]; sharp = 0.8; res = [0.7, 0.55]; muffle = [1100, 5600]; trim = 0.95;
  } else if (e.layout === 'flat' && n === 4) {
    // boxer four with unequal-length headers: the right bank's pulses arrive late - the lope
    fire = { angles: [0, 205, 360, 565], banks: [0, 1, 0, 1] };
    pipes = [[118, 520], [126, 560]]; sharp = 1.1; rough = 0.12; vary = 0.08; muffle = [800, 3800];
  } else if (e.layout === 'flat') {
    fire = even(n, (i) => i % 2);
    pipes = [[150, 640], [156, 610]]; sharp = 0.85; res = [0.75, 0.5]; muffle = [1000, 5400]; trim = 0.95;
  } else if (e.layout === 'I' && n <= 4) {
    fire = even(n, () => 0);
    pipes = [[165, 640]]; sharp = 0.9; rough = 0.07; intake = 0.35; muffle = [900, 4400]; trim = n === 3 ? 1.15 : 1.1;
  } else if (e.layout === 'I' && n === 5) {
    fire = even(5, () => 0);
    pipes = [[140, 560]]; sharp = 0.95; vary = 0.08; muffle = [850, 4200]; trim = 1.05;
  } else if (e.layout === 'I') {
    // straight six: two 3-into-1 manifolds, perfectly even - smooth and silky
    fire = even(n, (i) => i % 2);
    pipes = [[132, 540], [136, 560]]; sharp = 0.85; rough = 0.05; vary = 0.03; muffle = [950, 5000]; trim = 0.95;
  } else if (e.layout === 'V' && n === 6) {
    fire = even(6, (i) => i % 2);
    pipes = [[142, 590], [148, 600]]; sharp = 0.95; vary = 0.07; muffle = [900, 4600];
  } else if (e.layout === 'V' && n === 10) {
    fire = even(10, (i) => i % 2);
    pipes = [[136, 780], [140, 800]]; sharp = 0.7; res = [0.65, 0.6]; muffle = [1200, 6200]; trim = 0.9;
  } else if (e.layout === 'V' && n >= 12) {
    fire = even(n, (i) => i % 2);
    pipes = [[124, 830], [128, 860]]; sharp = 0.65; rough = 0.05; vary = 0.03; res = [0.6, 0.65]; muffle = [1200, 6800]; trim = 0.85;
  } else {
    // W engines and anything unusual: even firing over two banks
    fire = even(n, (i) => i % 2);
    pipes = [[100, 470], [104, 490]]; sharp = 0.75; rough = 0.06; muffle = [700, 3600]; trim = 0.85;
  }
  // forced induction: the turbine smooths and muffles the exhaust; the blower is heard separately
  if (e.aspiration === 'turbo' || e.aspiration === 'twin-turbo' || e.aspiration === 'quad-turbo' || tune.turbo > 0) {
    muffle = [muffle[0] * 0.8, muffle[1] * 0.75]; rough *= 0.8; intake *= 0.6;
  }
  if (e.aspiration === 'na' && !tune.turbo) intake *= 1.3;
  // tune: sharper pulses
  sharp *= 1 - 0.07 * tune.engine;
  trim *= 1 + 0.06 * tune.engine;
  // exhaust system
  const X = EXHAUST_VOICE[Math.max(0, Math.min(4, Math.round(tune.exhaust)))];
  pipes = pipes.map(([a, b]) => [a * X.pipe, b * (0.5 + 0.5 * X.pipe)] as [number, number]);
  muffle = [muffle[0] * X.muffle, muffle[1] * X.open];
  res = [res[0] * X.drone, res[1] * X.rasp];
  trim *= X.trim; rough *= X.rough;
  const r = rng(n * 977 + e.redline + (e.layout.charCodeAt(0) << 8));
  const amps = fire.angles.map(() => 1 + vary * (r() * 2 - 1));
  // bangs: louder through a freer exhaust; a smooth many-cylinder engine burbles more softly
  const bang = (0.55 + 0.25 * tune.exhaust) * (n >= 10 ? 0.8 : 1) * OVERRUN_MAP[Math.max(0, Math.min(4, Math.round(tune.overrun ?? 1)))].loud;
  return { angles: fire.angles, banks: fire.banks, amps, pipes, res, sharp, muffle, intake, rough, trim, noise: X.noise, bang, crack: X.crack, idle: e.idleRpm };
}

/** one running engine: a worklet node with rpm/load/level parameters */
export class EngineVoice {
  node: AudioWorkletNode;
  private lastLoad = 0;
  constructor(ctx: BaseAudioContext, opts: EngineVoiceOpts) {
    this.node = new AudioWorkletNode(ctx, 'heatwave-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: opts });
  }
  param(name: 'rpm' | 'load' | 'level' | 'pops') { return this.node.parameters.get(name)!; }
  /** an ignition-cut bang on the next firing (gear shift) */
  shot(strength: number) { this.node.port.postMessage({ shot: strength }); }
  /** called with each bang's strength as the engine fires it (for flames) */
  onBang(f: (s: number) => void) { this.node.port.onmessage = (e) => f(e.data as number); }
  set(rpm: number, load: number, level: number, t: number, tc = 0.03) {
    this.param('rpm').setTargetAtTime(rpm, t, tc);
    // the pedal coming up is heard at once (the overrun starts); going down it eases in
    this.param('load').setTargetAtTime(load, t, load < this.lastLoad ? 0.015 : 0.05);
    this.lastLoad = load;
    this.param('level').setTargetAtTime(level, t, 0.06);
  }
  dispose() { this.node.disconnect(); }
}
