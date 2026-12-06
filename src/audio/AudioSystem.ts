import type { EngineAudio } from '../vehicles/VehicleDef';
/**
 * Fully synthesized audio: V8 engine (firing-pulse harmonics through distortion & filters),
 * tyre squeal, wind, ocean, city ambience, horn and impacts.
 */
export class AudioSystem {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private engine!: { oscs: OscillatorNode[]; gains: GainNode[]; filter: BiquadFilterNode; shaper: WaveShaperNode; out: GainNode; sub: OscillatorNode; subGain: GainNode; noiseGain: GainNode; noiseFilter: BiquadFilterNode };
  private squeal!: { gain: GainNode; filter: BiquadFilterNode };
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private ocean!: { gain: GainNode };
  private city!: { gain: GainNode };
  private horn!: { gain: GainNode };
  private noiseBuf!: AudioBuffer;
  volume = 0.8;
  muted = false;
  /** mix buses under the master: engine, effects, environment (0..1 each) */
  busEngine!: GainNode; busFx!: GainNode; busAmb!: GainNode;
  levels = { engine: 1, effects: 1, ambience: 1 };
  private lastRpm = 0;
  private crackleT = 0;

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.busEngine = ctx.createGain(); this.busFx = ctx.createGain(); this.busAmb = ctx.createGain();
    for (const b of [this.busEngine, this.busFx, this.busAmb]) b.connect(this.master);
    this.applyVolume();
    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.5 + b * 3; }

    // ---------- engine ----------
    const out = ctx.createGain(); out.gain.value = 0.0;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 1.2;
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.distCurve(18);
    shaper.oversample = '2x';
    const pre = ctx.createGain(); pre.gain.value = 0.6;
    pre.connect(shaper).connect(filter).connect(out).connect(this.busEngine);
    const harmonics = [1, 0.5, 2, 1.5, 3, 4];
    const amps = [0.55, 0.35, 0.3, 0.18, 0.12, 0.06];
    const oscs: OscillatorNode[] = [], gains: GainNode[] = [];
    harmonics.forEach((h, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sawtooth' : i === 1 ? 'square' : 'triangle';
      const g = ctx.createGain(); g.gain.value = amps[i];
      o.connect(g).connect(pre);
      o.start();
      (o as any).harm = h;
      oscs.push(o); gains.push(g);
    });
    // lumpy idle / firing irregularity via LFO on the fundamental's gain
    const lfo = ctx.createOscillator(); lfo.frequency.value = 7;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.18;
    lfo.connect(lfoG).connect(gains[0].gain); lfo.start();
    const sub = ctx.createOscillator(); sub.type = 'sine';
    const subGain = ctx.createGain(); subGain.gain.value = 0.5;
    sub.connect(subGain).connect(out); sub.start();
    // intake / mechanical noise
    const nsrc = ctx.createBufferSource(); nsrc.buffer = this.noiseBuf; nsrc.loop = true;
    const noiseFilter = ctx.createBiquadFilter(); noiseFilter.type = 'bandpass'; noiseFilter.Q.value = 0.8;
    const noiseGain = ctx.createGain(); noiseGain.gain.value = 0;
    nsrc.connect(noiseFilter).connect(noiseGain).connect(out); nsrc.start();
    this.engine = { oscs, gains, filter, shaper, out, sub, subGain, noiseGain, noiseFilter };

    // ---------- tyre squeal ----------
    {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 9;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 2300; f2.Q.value = 12;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g); src.connect(f2).connect(g);
      g.connect(this.busFx); src.start();
      this.squeal = { gain: g, filter: f };
    }
    // ---------- wind ----------
    {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = 0.7;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.busAmb); src.start();
      this.wind = { gain: g, filter: f };
    }
    // ---------- ocean (slow swells) ----------
    {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = 0.5;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
      const g = ctx.createGain(); g.gain.value = 0;
      const swell = ctx.createGain(); swell.gain.value = 0.5;
      const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.11;
      const lg = ctx.createGain(); lg.gain.value = 0.45;
      lfo2.connect(lg).connect(swell.gain); lfo2.start();
      src.connect(f).connect(swell).connect(g).connect(this.busAmb); src.start();
      this.ocean = { gain: g };
    }
    // ---------- city ambience ----------
    {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = 0.3;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 250; f.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.busAmb); src.start();
      this.city = { gain: g };
    }
    // ---------- horn ----------
    {
      const g = ctx.createGain(); g.gain.value = 0;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
      for (const fr of [392, 494]) {
        const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr;
        const og = ctx.createGain(); og.gain.value = 0.12;
        o.connect(og).connect(f); o.start();
      }
      f.connect(g).connect(this.busFx);
      this.horn = { gain: g };
    }
  }

  private distCurve(k: number) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    return c;
  }

  applyVolume() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.7, t, 0.05);
    this.busEngine.gain.setTargetAtTime(this.levels.engine, t, 0.05);
    this.busFx.gain.setTargetAtTime(this.levels.effects, t, 0.05);
    this.busAmb.gain.setTargetAtTime(this.levels.ambience, t, 0.05);
  }

  update(p: { rpm: number; throttle: number; speed: number; slip: number; gearShift: boolean; oceanAmt: number; cityAmt: number; horn: boolean; inAir: boolean; dt: number; engineOn?: boolean; engine?: EngineAudio }) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const e = this.engine;
    // firing pulses per revolution = cylinders / 2 (four-stroke); an electric motor whines instead
    const eng = p.engine;
    const elec = !!eng?.electric;
    const fire = (p.rpm / 60) * (elec ? 2.4 : (eng?.cylinders ?? 8) / 2);
    const base = fire / 2;
    e.oscs.forEach((o) => o.frequency.setTargetAtTime(base * (o as any).harm, t, 0.02));
    e.sub.frequency.setTargetAtTime(base * 0.5, t, 0.02);
    const load = 0.25 + 0.75 * p.throttle;
    const rpmN = Math.min(1, p.rpm / (eng?.redline ?? 8000));
    e.filter.frequency.setTargetAtTime(280 + rpmN * 2600 * (0.45 + 0.55 * p.throttle), t, 0.03);
    const vol = elec ? (0.05 + 0.1 * load) * rpmN : (0.22 + 0.25 * load) * (0.7 + rpmN * 0.5);
    e.out.gain.setTargetAtTime(p.engineOn === false ? 0 : vol, t, p.engineOn === false ? 0.3 : 0.04);
    e.subGain.gain.setTargetAtTime(0.35 + 0.25 * p.throttle, t, 0.05);
    e.noiseFilter.frequency.setTargetAtTime(600 + rpmN * 3000, t, 0.05);
    e.noiseGain.gain.setTargetAtTime(elec ? 0.01 : 0.04 + 0.08 * p.throttle * rpmN, t, 0.05);
    // exhaust crackle on lift-off at high rpm
    this.crackleT -= p.dt;
    if (!elec && p.throttle < 0.1 && this.lastRpm > (eng?.redline ?? 8000) * 0.56 && this.crackleT <= 0 && Math.random() < 0.25) {
      this.crackleT = 0.06 + Math.random() * 0.1;
      this.pop(0.25 + Math.random() * 0.25, 120 + Math.random() * 300);
    }
    this.lastRpm = p.rpm;
    // tyres
    const sq = Math.min(1, Math.max(0, (p.slip - 0.15) * 1.6)) * Math.min(1, p.speed / 6);
    this.squeal.gain.gain.setTargetAtTime(sq * 0.22, t, 0.05);
    this.squeal.filter.frequency.setTargetAtTime(1100 + sq * 500 + Math.sin(t * 9) * 60, t, 0.05);
    // wind
    const w = Math.min(1, p.speed / 75);
    this.wind.gain.gain.setTargetAtTime(w * w * 0.5, t, 0.1);
    this.wind.filter.frequency.setTargetAtTime(300 + w * 1600, t, 0.1);
    this.ocean.gain.gain.setTargetAtTime(p.oceanAmt * 0.32, t, 0.5);
    this.city.gain.gain.setTargetAtTime(p.cityAmt * 0.1, t, 0.5);
    this.horn.gain.gain.setTargetAtTime(p.horn ? 0.6 : 0, t, 0.015);
  }

  /** short noise burst */
  pop(vol: number, freq: number) {
    const ctx = this.ctx; if (!ctx) return;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq * 6;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(f).connect(g).connect(this.busEngine);
    src.start(t, Math.random()); src.stop(t + 0.15);
  }

  /** gunshot: sharp noise crack + low body thump + a late slapback echo off the buildings */
  gunshot(kind: 'pistol' | 'smg' | 'shotgun' | 'rpg') {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const P = {
      pistol: { vol: 0.9, crack: 2600, body: 150, len: 0.16, echo: 0.28 },
      smg: { vol: 0.55, crack: 3200, body: 180, len: 0.09, echo: 0.16 },
      shotgun: { vol: 1.2, crack: 1700, body: 90, len: 0.32, echo: 0.4 },
      // the launch: a deep thump and a long hiss of the motor
      rpg: { vol: 1.3, crack: 900, body: 60, len: 0.75, echo: 0.45 },
    }[kind];
    const burst = (at: number, vol: number, freq: number, len: number) => {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
      src.playbackRate.value = 0.9 + Math.random() * 0.25;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime(freq * 2.5, at); f.frequency.exponentialRampToValueAtTime(Math.max(200, freq * 0.25), at + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.002); g.gain.exponentialRampToValueAtTime(0.001, at + len);
      src.connect(f).connect(g).connect(this.busFx);
      src.start(at, Math.random() * 1.5); src.stop(at + len + 0.05);
    };
    burst(t, P.vol, P.crack, P.len);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(P.body, t); o.frequency.exponentialRampToValueAtTime(38, t + P.len);
    const og = ctx.createGain(); og.gain.setValueAtTime(P.vol * 0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + P.len * 1.2);
    o.connect(og).connect(this.busFx); o.start(t); o.stop(t + P.len * 1.3);
    // city slapback
    burst(t + 0.09 + Math.random() * 0.04, P.vol * P.echo, P.crack * 0.4, P.len * 2.2);
  }

  /** mechanical clicks: reload (two clacks) or an empty chamber */
  click(reload = false) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const one = (at: number, freq: number, vol: number) => {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 4;
      const g = ctx.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.04);
      src.connect(f).connect(g).connect(this.busFx); src.start(at, Math.random()); src.stop(at + 0.05);
    };
    if (reload) { one(t, 1800, 0.5); one(t + 0.32, 2600, 0.6); one(t + 0.42, 1500, 0.5); }
    else one(t, 3200, 0.35);
  }

  /** one reload noise: magazine out / in, slide or pump racked, a shell thumbed in, a rocket seated */
  clack(kind: 'out' | 'in' | 'rack' | 'shell' | 'load') {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const one = (at: number, freq: number, vol: number, len = 0.04, q = 4) => {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
      src.connect(f).connect(g).connect(this.busFx); src.start(at, Math.random()); src.stop(at + len + 0.01);
    };
    if (kind === 'out') { one(t, 1500, 0.4); one(t + 0.05, 900, 0.25, 0.06); }
    else if (kind === 'in') { one(t, 2200, 0.6); one(t + 0.03, 1200, 0.35); }
    else if (kind === 'rack') { one(t, 2600, 0.55); one(t + 0.11, 3000, 0.6); one(t + 0.13, 1600, 0.4); }
    else if (kind === 'shell') { one(t, 1900, 0.4, 0.035, 6); }
    else { one(t, 700, 0.6, 0.1, 2); one(t + 0.06, 1800, 0.4); }
  }

  /** fists and feet: a swing through the air, or a blow landing on a body, a car or a wall */
  punch(kind: 'whiff' | 'flesh' | 'metal' | 'wall', strength = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const noise = (at: number, type: BiquadFilterType, f0: number, f1: number, vol: number, len: number) => {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = 1.2;
      f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + len);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + len * 0.25); g.gain.exponentialRampToValueAtTime(0.001, at + len);
      src.connect(f).connect(g).connect(this.busFx); src.start(at, Math.random()); src.stop(at + len + 0.02);
    };
    const thud = (at: number, f0: number, vol: number, len: number) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f0 * 0.45, at + len);
      const g = ctx.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
      o.connect(g).connect(this.busFx); o.start(at); o.stop(at + len + 0.02);
    };
    if (kind === 'whiff') noise(t, 'bandpass', 500, 1500, 0.18 * strength, 0.14);
    else if (kind === 'flesh') { noise(t, 'lowpass', 1800, 300, 0.9 * strength, 0.09); thud(t, 120, 0.9 * strength, 0.14); }
    else if (kind === 'metal') { noise(t, 'bandpass', 2400, 900, 0.5, 0.08); thud(t, 90, 0.5, 0.1); this.ping(); }
    else { noise(t, 'lowpass', 900, 200, 0.7, 0.08); thud(t, 80, 0.7, 0.12); }
  }

  /** bullet hitting a car: metallic ping */
  ping() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle';
    const f0 = 1600 + Math.random() * 1400;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.6, t + 0.12);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(g).connect(this.busFx); o.start(t); o.stop(t + 0.16);
  }

  /** big explosion: long low rumble, crackling debris; quieter with distance */
  explosion(dist: number) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + Math.min(0.4, dist / 340);
    const vol = Math.min(1.4, 30 / Math.max(15, dist));
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.playbackRate.value = 0.55;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(140, t + 1.8);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
    src.connect(f).connect(g).connect(this.busFx); src.start(t, Math.random()); src.stop(t + 2.5);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(24, t + 1.2);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * 1.1, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    o.connect(og).connect(this.busFx); o.start(t); o.stop(t + 1.6);
    for (let i = 0; i < 6; i++) setTimeout(() => this.pop(vol * 0.25, 300 + Math.random() * 500), 200 + Math.random() * 1400);
  }

  impact(strength: number) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const vol = Math.min(1, strength / 14);
    // thump
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * 0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(og).connect(this.busFx); o.start(t); o.stop(t + 0.4);
    // crunch
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1500; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3 + vol * 0.3);
    src.connect(f).connect(g).connect(this.busFx); src.start(t, Math.random()); src.stop(t + 0.7);
  }
}
