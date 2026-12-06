import { AUDIO_CONFIG } from '../config';
import type { SampleBanks } from './samples';

export interface AmbienceParams {
  dt: number;
  oceanAmt: number;
  cityAmt: number;
  /** 0 day .. 1 night */
  night: number;
  /** kind of room the player is in, if any ('garage' for the tuning garage) */
  room: string | null;
  /** distance to the nearest nightclub (m) and whether the player is inside it */
  clubDist: number;
}

/**
 * The world's beds: surf with recorded waves breaking over it, the city's traffic roar, birds by
 * day and crickets by night, room tone indoors, the tuning garage's hum and clatter, and a
 * synthesised club track that thumps through the walls as you walk up to the door.
 */
export class Ambience {
  private surf: GainNode;
  private city: GainNode;
  private traffic: GainNode | null = null;
  private birds: GainNode | null = null;
  private crickets: GainNode | null = null;
  private hum: { g: GainNode; f: BiquadFilterNode; o: OscillatorNode[] };
  private air: { g: GainNode; f: BiquadFilterNode };
  private waveT = 2;
  private clinkT = 4;
  // club music
  private music: GainNode;
  private musicLP: BiquadFilterNode;
  private beat = 0;
  private nextBeat = 0;
  private looped = false;

  constructor(private ctx: AudioContext, private banks: SampleBanks, private amb: AudioNode, musicBus: AudioNode, private noise: AudioBuffer, private verb: AudioNode) {
    // synthesised surf bed: slow swells of low noise
    {
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; src.playbackRate.value = 0.5;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
      const g = ctx.createGain(); g.gain.value = 0;
      const swell = ctx.createGain(); swell.gain.value = 0.5;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
      const lg = ctx.createGain(); lg.gain.value = 0.45;
      lfo.connect(lg).connect(swell.gain); lfo.start();
      src.connect(f).connect(swell).connect(g).connect(amb); src.start();
      this.surf = g;
    }
    // synthesised city rumble (the fallback for the recorded traffic bed, and a low floor under it)
    {
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; src.playbackRate.value = 0.3;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 250; f.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(amb); src.start();
      this.city = g;
    }
    // room tone: mains hum of fridges, lights and fans
    {
      const g = ctx.createGain(); g.gain.value = 0;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      const o: OscillatorNode[] = [];
      for (const [fr, a] of [[60, 0.5], [120, 0.35], [180, 0.12], [240, 0.08]] as const) {
        const osc = ctx.createOscillator(); osc.frequency.value = fr; osc.type = fr === 120 ? 'sawtooth' : 'sine';
        const og = ctx.createGain(); og.gain.value = a * (fr === 120 ? 0.25 : 1);
        osc.connect(og).connect(f); osc.start(); o.push(osc);
      }
      f.connect(g).connect(amb);
      this.hum = { g, f, o };
    }
    // ventilation air
    {
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; src.playbackRate.value = 0.6;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(amb); src.start(0, 0.7);
      this.air = { g, f };
    }
    this.musicLP = ctx.createBiquadFilter(); this.musicLP.type = 'lowpass'; this.musicLP.frequency.value = 300;
    this.music = ctx.createGain(); this.music.gain.value = 0;
    this.music.connect(this.musicLP).connect(musicBus);
  }

  /** called once the recorded banks have loaded */
  attachLoops() {
    if (this.looped) return;
    this.looped = true;
    this.traffic = this.banks.loop('amb_traffic', this.amb);
    this.birds = this.banks.loop('amb_birds', this.amb);
    this.crickets = this.banks.loop('amb_crickets', this.amb);
  }

  update(p: AmbienceParams) {
    const t = this.ctx.currentTime;
    const inside = !!p.room;
    const out = inside ? 0.25 : 1;
    // ---- outdoors ----
    this.surf.gain.setTargetAtTime(p.oceanAmt * 0.28 * out, t, 0.5);
    const cityLvl = p.cityAmt * out * (1 - 0.35 * p.night);
    this.city.gain.setTargetAtTime(cityLvl * (this.traffic ? 0.04 : 0.1), t, 0.5);
    this.traffic?.gain.setTargetAtTime(cityLvl * 0.22, t, 0.6);
    this.birds?.gain.setTargetAtTime((1 - p.night) * (0.35 + 0.65 * (1 - p.cityAmt)) * (1 - p.oceanAmt * 0.5) * 0.35 * out, t, 1);
    this.crickets?.gain.setTargetAtTime(p.night * (1 - 0.7 * p.cityAmt) * (1 - p.oceanAmt * 0.6) * 0.4 * out, t, 1);
    // recorded waves break over the surf bed, more often the closer the water
    this.waveT -= p.dt;
    if (this.waveT <= 0) {
      this.waveT = 2.6 + Math.random() * 3.5;
      if (p.oceanAmt > 0.05) this.banks.play('waves', { dest: this.amb, gain: p.oceanAmt * 0.6 * out, rate: 0.92 + Math.random() * 0.16, pan: Math.random() * 0.8 - 0.4 });
    }
    // ---- indoors ----
    const R = p.room;
    const hum = R === 'shop' || R === 'petrol' ? 0.05 : R === 'cafe' ? 0.03 : R === 'garage' ? 0.045 : R === 'warehouse' ? 0.02 : R ? 0.012 : 0;
    this.hum.g.gain.setTargetAtTime(hum, t, 0.4);
    this.hum.f.frequency.setTargetAtTime(R === 'garage' ? 2200 : 900, t, 0.2);
    const air = R === 'parking' ? 0.12 : R === 'warehouse' ? 0.09 : R === 'hotel' ? 0.05 : R ? 0.03 : 0;
    this.air.g.gain.setTargetAtTime(air, t, 0.5);
    this.air.f.frequency.setTargetAtTime(R === 'parking' ? 260 : 420, t, 0.3);
    // the tuning garage and the warehouse: tools and metal clattering somewhere in the room
    this.clinkT -= p.dt;
    if (this.clinkT <= 0) {
      this.clinkT = 3 + Math.random() * 6;
      if (R === 'garage' || R === 'warehouse') {
        const b = Math.random() < 0.6 ? 'clink' : 'hit_metal';
        this.banks.play(b, { dest: this.amb, gain: b === 'clink' ? 0.25 : 0.06, rate: 0.85 + Math.random() * 0.3, pan: Math.random() * 1.4 - 0.7, send: this.verb, sendGain: 0.6 });
      }
    }
    // ---- club music ----
    const inClub = R === 'club';
    const lvl = inClub ? 0.55 : Math.max(0, 1 - p.clubDist / 45) * 0.4;
    this.music.gain.setTargetAtTime(lvl, t, 0.3);
    this.musicLP.frequency.setTargetAtTime(inClub ? 16000 : 260, t, 0.25);
    if (lvl > 0.001) this.schedule(t);
    else this.nextBeat = 0;
  }

  /** a four-on-the-floor track in A minor, scheduled a little ahead of time */
  private schedule(now: number) {
    const spb = 60 / AUDIO_CONFIG.clubBpm / 2; // eighth notes
    if (this.nextBeat < now) this.nextBeat = now + 0.05;
    const ctx = this.ctx, M = this.music;
    // Am - F - C - G, two bars each
    const roots = [55, 43.65, 65.41, 49];
    while (this.nextBeat < now + 0.25) {
      const at = this.nextBeat, s = this.beat % 8, bar = Math.floor(this.beat / 8) % 8;
      const root = roots[Math.floor(bar / 2)];
      if (s % 2 === 0) {
        // kick
        const o = ctx.createOscillator(); o.frequency.setValueAtTime(150, at); o.frequency.exponentialRampToValueAtTime(42, at + 0.12);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.9, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
        o.connect(g).connect(M); o.start(at); o.stop(at + 0.32);
      } else {
        // off-beat open hat
        this.noiseHit(at, 'highpass', 7000, 0.12, 0.09);
        // bass on the off-beats
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = root * (s === 7 ? 2 : 1);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, at); f.frequency.exponentialRampToValueAtTime(160, at + spb);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.28, at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, at + spb * 0.95);
        o.connect(f).connect(g).connect(M); o.start(at); o.stop(at + spb);
      }
      if (s === 2 || s === 6) this.noiseHit(at, 'bandpass', 1600, 0.35, 0.16);
      // a chord stab at the start of every bar
      if (s === 1) {
        for (const r of [1, 1.189, 1.498]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = root * 4 * r; o.detune.value = Math.random() * 14 - 7;
          const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
          const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.06, at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, at + 0.35);
          o.connect(f).connect(g).connect(M); o.start(at); o.stop(at + 0.4);
        }
      }
      this.beat++;
      this.nextBeat += spb;
    }
  }

  private noiseHit(at: number, type: BiquadFilterType, fr: number, vol: number, len: number) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = fr;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
    src.connect(f).connect(g).connect(this.music); src.start(at, Math.random()); src.stop(at + len + 0.02);
  }
}
