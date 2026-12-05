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
  private lastRpm = 0;
  private crackleT = 0;

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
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
    pre.connect(shaper).connect(filter).connect(out).connect(this.master);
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
      g.connect(this.master); src.start();
      this.squeal = { gain: g, filter: f };
    }
    // ---------- wind ----------
    {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = 0.7;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master); src.start();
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
      src.connect(f).connect(swell).connect(g).connect(this.master); src.start();
      this.ocean = { gain: g };
    }
    // ---------- city ambience ----------
    {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = 0.3;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 250; f.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master); src.start();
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
      f.connect(g).connect(this.master);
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
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.7, this.ctx.currentTime, 0.05);
  }

  update(p: { rpm: number; throttle: number; speed: number; slip: number; gearShift: boolean; oceanAmt: number; cityAmt: number; horn: boolean; inAir: boolean; dt: number; engineOn?: boolean }) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const e = this.engine;
    // V8: 4 firing pulses per revolution
    const fire = (p.rpm / 60) * 4;
    const base = fire / 2;
    e.oscs.forEach((o) => o.frequency.setTargetAtTime(base * (o as any).harm, t, 0.02));
    e.sub.frequency.setTargetAtTime(base * 0.5, t, 0.02);
    const load = 0.25 + 0.75 * p.throttle;
    const rpmN = Math.min(1, p.rpm / 8000);
    e.filter.frequency.setTargetAtTime(280 + rpmN * 2600 * (0.45 + 0.55 * p.throttle), t, 0.03);
    e.out.gain.setTargetAtTime(p.engineOn === false ? 0 : (0.22 + 0.25 * load) * (0.7 + rpmN * 0.5), t, p.engineOn === false ? 0.3 : 0.04);
    e.subGain.gain.setTargetAtTime(0.35 + 0.25 * p.throttle, t, 0.05);
    e.noiseFilter.frequency.setTargetAtTime(600 + rpmN * 3000, t, 0.05);
    e.noiseGain.gain.setTargetAtTime(0.04 + 0.08 * p.throttle * rpmN, t, 0.05);
    // exhaust crackle on lift-off at high rpm
    this.crackleT -= p.dt;
    if (p.throttle < 0.1 && this.lastRpm > 4500 && this.crackleT <= 0 && Math.random() < 0.25) {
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
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.15);
  }

  impact(strength: number) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const vol = Math.min(1, strength / 14);
    // thump
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * 0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.4);
    // crunch
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1500; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3 + vol * 0.3);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random()); src.stop(t + 0.7);
  }
}
