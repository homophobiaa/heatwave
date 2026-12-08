import type { EngineAudio } from '../vehicles/VehicleDef';
import type { SurfaceType } from '../world/roads/RoadNetwork';
import { AUDIO_CONFIG, BACKFIRE_CONFIG } from '../config';
import { Ambience } from './ambience';
import { EngineVoice, engineVoice, loadEngineWorklet, OVERRUN_MAP, type EngineTune } from './engineSynth';
import { Backfire } from './Backfire';
import { SampleBanks } from './samples';
import { Reverb, type SpaceId } from './spaces';
import { TrafficVoices, type TrafficSource } from './spatial';

export interface AudioFrame {
  rpm: number; throttle: number; speed: number; slip: number; gearShift?: boolean;
  oceanAmt: number; cityAmt: number; horn: boolean; inAir: boolean; dt: number;
  engineOn?: boolean; engine?: EngineAudio;
  gear?: number;
  /** what the player's tyres are on */
  surface?: SurfaceType;
  /** upgrades that change the engine's voice */
  tune?: EngineTune;
  /** 0 day .. 1 night */
  night?: number;
  /** room kind the player is in (a venue kind, or 'garage'), null outdoors */
  room?: string | null;
  /** the camera sits in the car (bumper view): cabin acoustics */
  inCar?: boolean;
  /** distance to the nearest club (m) */
  clubDist?: number;
  /** how fast the car body slid along something this frame (m/s) */
  scrape?: number;
  /** distance from the camera to the car's tailpipes (m) */
  camDist?: number;
}

const ROOM_SPACE: Record<string, SpaceId> = {
  shop: 'shop', petrol: 'shop', cafe: 'cafe', house: 'home', apartment: 'home', hotel: 'hotel',
  club: 'club', stripclub: 'club', warehouse: 'warehouse', parking: 'parking', garage: 'garage',
};

/** footstep bank for a surface (venue floors pass their room kind) */
function stepBank(s: string) {
  if (s === 'grass') return 'step_grass';
  if (s === 'sand') return 'step_sand';
  if (s === 'house' || s === 'apartment' || s === 'hotel' || s === 'cafe' || s === 'wood') return 'step_wood';
  if (s === 'gravel') return 'step_gravel';
  return 'step_concrete';
}

/**
 * The mixer and every sound in the game. Engines are synthesised per configuration (see
 * engineSynth.ts) with turbo, supercharger and electric layers on top; footsteps, impacts,
 * scrapes, glass, doors, the starter and the ambience beds play CC0 recordings when they have
 * loaded (public/audio) and synthesise a fallback otherwise. Everything runs through engine,
 * effects, ambience and music buses into a reverb send for the current space, a compressor and a
 * final limiter.
 */
export class AudioSystem {
  ctx: AudioContext | null = null;
  master!: GainNode;
  /** the end of the chain, after the limiter (tap it to measure what reaches the speakers) */
  out!: AudioNode;
  volume = 0.8;
  muted = false;
  /** mix buses under the master: engine, effects, environment, music (0..1 each) */
  busEngine!: GainNode; busFx!: GainNode; busAmb!: GainNode; busMusic!: GainNode;
  levels = { engine: 1, effects: 1, ambience: 1, music: 1 };
  banks!: SampleBanks;
  traffic!: TrafficVoices;
  private noiseBuf!: AudioBuffer;
  private verb!: Reverb;
  private ambience!: Ambience;
  private ambLP!: BiquadFilterNode;
  private ambTrim!: GainNode;
  private cabinLP!: BiquadFilterNode;
  // engine
  private worklet = false;
  private voice: EngineVoice | null = null;
  private voiceKey = '';
  private engGain!: GainNode;
  private legacy!: { oscs: OscillatorNode[]; gains: GainNode[]; filter: BiquadFilterNode; out: GainNode; sub: OscillatorNode; subGain: GainNode; noiseGain: GainNode; noiseFilter: BiquadFilterNode };
  private turbo!: { whistle: OscillatorNode; wg: GainNode; hiss: BiquadFilterNode; hg: GainNode };
  private blower!: { o: OscillatorNode; o2: OscillatorNode; g: GainNode };
  private motor!: { o: OscillatorNode; o2: OscillatorNode; inv: OscillatorNode; g: GainNode; ig: GainNode };
  private squeal!: { gain: GainNode; filter: BiquadFilterNode };
  private dirt!: { gain: GainNode; filter: BiquadFilterNode };
  private roll!: { gain: GainNode; filter: BiquadFilterNode };
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private horn!: { gain: GainNode };
  private scrapeLoop!: { gain: GainNode; filter: BiquadFilterNode };
  private boost = 0;
  private lastThrottle = 0;
  private lastGear = 1;
  private lastRpm = 0;
  private scrapeT = 0;
  /** overrun burble after a lift-off or downshift (0..1, decays over the map's hold time) */
  private burble = 0;
  private thrPeak = 0;
  private lifted = false;
  /** exhaust temperature 0..1: rises under load, cools slowly; a cold pipe barely pops */
  private exHeat = 0.3;
  /** backfire path: perspective filter, level, reverb send and a slapback off the buildings */
  private bfLP!: BiquadFilterNode;
  private bfOut!: GainNode;
  private bfSend!: GainNode;
  private bfEcho!: GainNode;
  /** the recorded backfires (dev: `game.audio.backfire.stats` counts what has played) */
  backfire!: Backfire;
  private bfKey = '';
  /** the engine steps back for a few hundredths of a second under a loud bang */
  private engDuck!: GainNode;
  /** called with each exhaust bang's strength as it happens (the game lights flames from it) */
  onBang: ((s: number) => void) | null = null;
  private engineWasOn = false;
  /** seconds since the engine was started (cranking, catching, settling) or stopped */
  private startT = 99;
  private stopT = 99;
  private stopRpm = 0;

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    // glue compressor, then a brick-wall-ish limiter so nothing clips
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.2;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
    // a decibel of headroom after the limiter: it is fast, not a brick wall, and stacked transients
    // (a bang over a burble run) could otherwise touch full scale
    const trim = ctx.createGain(); trim.gain.value = 0.89;
    this.master.connect(comp).connect(lim).connect(trim).connect(ctx.destination);
    this.out = trim;
    this.busEngine = ctx.createGain(); this.busFx = ctx.createGain(); this.busAmb = ctx.createGain(); this.busMusic = ctx.createGain();
    // cabin: the engine and road heard through the bulkhead
    this.cabinLP = ctx.createBiquadFilter(); this.cabinLP.type = 'lowpass'; this.cabinLP.frequency.value = 20000; this.cabinLP.Q.value = 0.5;
    this.busEngine.connect(this.cabinLP).connect(this.master);
    this.busFx.connect(this.master);
    // the outdoors heard from inside: muffled through the walls
    this.ambLP = ctx.createBiquadFilter(); this.ambLP.type = 'lowpass'; this.ambLP.frequency.value = 20000;
    this.ambTrim = ctx.createGain();
    this.busAmb.connect(this.ambLP).connect(this.ambTrim).connect(this.master);
    this.busMusic.connect(this.master);
    // reverb for the current space: effects send most, the engine a little
    this.verb = new Reverb(ctx, this.master);
    this.verb.set('open');
    const fxSend = ctx.createGain(); fxSend.gain.value = 0.25;
    const engSend = ctx.createGain(); engSend.gain.value = 0.08;
    const musSend = ctx.createGain(); musSend.gain.value = 0.15;
    this.busFx.connect(fxSend).connect(this.verb.input);
    this.cabinLP.connect(engSend).connect(this.verb.input);
    this.busMusic.connect(musSend).connect(this.verb.input);
    this.applyVolume();
    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.5 + b * 3; }

    this.engGain = ctx.createGain(); this.engGain.gain.value = 0.55;
    this.engDuck = ctx.createGain();
    this.engGain.connect(this.engDuck).connect(this.busEngine);
    // backfires bypass the engine's cabin filter: they get their own perspective filter, a much
    // bigger share of the room's reverb than the engine, and outdoors two echoes off the street
    this.bfLP = ctx.createBiquadFilter(); this.bfLP.type = 'lowpass'; this.bfLP.frequency.value = 20000; this.bfLP.Q.value = 0.6;
    this.bfOut = ctx.createGain(); this.bfOut.gain.value = BACKFIRE_CONFIG.bus;
    this.bfSend = ctx.createGain(); this.bfSend.gain.value = 0.3;
    this.bfEcho = ctx.createGain(); this.bfEcho.gain.value = 0;
    // straight to the limiter, past the glue compressor: a bang must not pump the whole mix
    // Their own limiter (it looks a few ms ahead) only works when several land on top of each
    // other; a single recording peaks under its threshold and passes untouched
    const bfLim = ctx.createDynamicsCompressor();
    bfLim.threshold.value = -1; bfLim.knee.value = 0; bfLim.ratio.value = 20; bfLim.attack.value = 0.001; bfLim.release.value = 0.05;
    this.bfLP.connect(this.bfOut).connect(bfLim).connect(lim);
    this.bfOut.connect(this.bfSend).connect(this.verb.input);
    for (const [time, gain, cut] of [[0.115, 1, 1700], [0.27, 0.5, 1000]]) {
      const d = ctx.createDelay(0.5); d.delayTime.value = time;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut;
      const g = ctx.createGain(); g.gain.value = gain;
      this.bfOut.connect(d).connect(f).connect(g).connect(this.bfEcho);
    }
    this.bfEcho.connect(this.master);
    this.buildLegacyEngine();
    this.buildLayers();
    this.banks = new SampleBanks(ctx);
    this.backfire = new Backfire(ctx, this.banks, this.bfLP);
    this.backfire.onFlame = (f) => this.onBang?.(f);
    this.backfire.onFallback = (f) => this.pop(0.3 * f, 150 + Math.random() * 250);
    this.backfire.onDuck = (when, g) => {
      const d = this.engDuck.gain;
      d.setTargetAtTime(1 - BACKFIRE_CONFIG.duck * Math.min(1, g), when, 0.004);
      d.setTargetAtTime(1, when + BACKFIRE_CONFIG.duckHold, 0.09);
    };
    this.traffic = new TrafficVoices(ctx, this.busAmb, this.noiseBuf);
    this.ambience = new Ambience(ctx, this.banks, this.busAmb, this.busMusic, this.noiseBuf, this.verb.input);
    loadEngineWorklet(ctx).then((ok) => { this.worklet = ok; });
    // recordings are optional: until (unless) they load, everything has a synthesised stand-in
    this.banks.load().then(() => this.ambience.attachLoops());
  }

  /** fallback engine when AudioWorklet is unavailable: firing-pulse harmonics through distortion */
  private buildLegacyEngine() {
    const ctx = this.ctx!;
    const out = ctx.createGain(); out.gain.value = 0.0;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 1.2;
    const shaper = ctx.createWaveShaper();
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 - 1; c[i] = (19 * x) / (1 + 18 * Math.abs(x)); }
    shaper.curve = c; shaper.oversample = '2x';
    const pre = ctx.createGain(); pre.gain.value = 0.6;
    pre.connect(shaper).connect(filter).connect(out).connect(this.busEngine);
    const harmonics = [1, 0.5, 2, 1.5, 3, 4];
    const amps = [0.55, 0.35, 0.3, 0.18, 0.12, 0.06];
    const oscs: OscillatorNode[] = [], gains: GainNode[] = [];
    harmonics.forEach((h, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sawtooth' : i === 1 ? 'square' : 'triangle';
      const g = ctx.createGain(); g.gain.value = amps[i];
      o.connect(g).connect(pre); o.start();
      (o as any).harm = h;
      oscs.push(o); gains.push(g);
    });
    const lfo = ctx.createOscillator(); lfo.frequency.value = 7;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.18;
    lfo.connect(lfoG).connect(gains[0].gain); lfo.start();
    const sub = ctx.createOscillator(); sub.type = 'sine';
    const subGain = ctx.createGain(); subGain.gain.value = 0.5;
    sub.connect(subGain).connect(out); sub.start();
    const nsrc = ctx.createBufferSource(); nsrc.buffer = this.noiseBuf; nsrc.loop = true;
    const noiseFilter = ctx.createBiquadFilter(); noiseFilter.type = 'bandpass'; noiseFilter.Q.value = 0.8;
    const noiseGain = ctx.createGain(); noiseGain.gain.value = 0;
    nsrc.connect(noiseFilter).connect(noiseGain).connect(out); nsrc.start();
    this.legacy = { oscs, gains, filter, out, sub, subGain, noiseGain, noiseFilter };
  }

  private loopNoise(rate: number, type: BiquadFilterType, f: number, q: number, dest: AudioNode, offset = 0) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = rate;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = f; filter.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(dest); src.start(0, offset);
    return { gain, filter };
  }

  /** forced induction, electric drive, tyres, wind and horn */
  private buildLayers() {
    const ctx = this.ctx!;
    // turbo: a whistle that climbs with shaft speed, and the hiss of the intake
    {
      const whistle = ctx.createOscillator(); whistle.type = 'sine';
      const wg = ctx.createGain(); wg.gain.value = 0;
      whistle.connect(wg).connect(this.busEngine); whistle.start();
      const h = this.loopNoise(1, 'bandpass', 4000, 3, this.busEngine, 0.3);
      this.turbo = { whistle, wg, hiss: h.filter, hg: h.gain };
    }
    // supercharger: gear-driven whine locked to the crank
    {
      const o = ctx.createOscillator(); o.type = 'triangle';
      const o2 = ctx.createOscillator(); o2.type = 'sine';
      const g = ctx.createGain(); g.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0.4;
      o.connect(g); o2.connect(g2).connect(g); g.connect(this.busEngine); o.start(); o2.start();
      this.blower = { o, o2, g };
    }
    // electric: motor whine (pole-pass harmonics) and the inverter's switching tone
    {
      const o = ctx.createOscillator(); o.type = 'sine';
      const o2 = ctx.createOscillator(); o2.type = 'triangle';
      const inv = ctx.createOscillator(); inv.type = 'sine';
      const g = ctx.createGain(); g.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0.25;
      const ig = ctx.createGain(); ig.gain.value = 0;
      o.connect(g); o2.connect(g2).connect(g); inv.connect(ig).connect(this.busEngine); g.connect(this.busEngine);
      o.start(); o2.start(); inv.start();
      this.motor = { o, o2, inv, g, ig };
    }
    // tyre squeal on hard ground
    {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 9;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 2300; f2.Q.value = 12;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g); src.connect(f2).connect(g);
      g.connect(this.busFx); src.start();
      this.squeal = { gain: g, filter: f };
    }
    // sliding on dirt, grass or sand: a low gritty roar instead of a squeal
    this.dirt = this.loopNoise(0.6, 'lowpass', 700, 0.7, this.busFx, 0.9);
    // tyre roll and road noise
    this.roll = this.loopNoise(0.8, 'bandpass', 500, 0.6, this.busEngine, 0.5);
    this.wind = this.loopNoise(0.7, 'lowpass', 600, 0.7, this.busAmb, 1.1);
    // body scraping along a wall (fallback for the recorded scrapes, and their sustained bed)
    this.scrapeLoop = this.loopNoise(1.3, 'bandpass', 1400, 2.5, this.busFx, 0.2);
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

  applyVolume() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.7, t, 0.05);
    this.busEngine.gain.setTargetAtTime(this.levels.engine, t, 0.05);
    this.busFx.gain.setTargetAtTime(this.levels.effects, t, 0.05);
    this.busAmb.gain.setTargetAtTime(this.levels.ambience, t, 0.05);
    this.busMusic.gain.setTargetAtTime(this.levels.music, t, 0.05);
  }

  /** place the listener (the camera) for spatial sounds */
  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const L = ctx.listener, t = ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(x, t, 0.02); L.positionY.setTargetAtTime(y, t, 0.02); L.positionZ.setTargetAtTime(z, t, 0.02);
      L.forwardX.setTargetAtTime(fx, t, 0.02); L.forwardY.setTargetAtTime(fy, t, 0.02); L.forwardZ.setTargetAtTime(fz, t, 0.02);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(x, y, z); L.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  /** traffic around the listener */
  updateTraffic(cars: readonly TrafficSource[], lx: number, lz: number, dt: number) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    this.traffic.update(cars, lx, lz, dt, 0.5);
  }

  /** a panner at a world position for a one-shot, released after it has played */
  private spot(x: number, y: number, z: number, life = 6): AudioNode {
    const ctx = this.ctx!;
    const p = new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 8, rolloffFactor: 1.1, positionX: x, positionY: y, positionZ: z });
    p.connect(this.busFx);
    setTimeout(() => p.disconnect(), life * 1000);
    return p;
  }

  update(p: AudioFrame) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const eng = p.engine;
    const elec = !!eng?.electric;
    const tune = p.tune ?? { engine: 0, turbo: 0, exhaust: 0 };
    const redline = eng?.redline ?? 8000, idle = eng?.idleRpm ?? 800;
    const on = p.engineOn !== false;
    // ---- start-up and shut-down ----
    if (on && !this.engineWasOn) { this.startT = 0; this.starter(elec); }
    if (!on && this.engineWasOn) { this.stopT = 0; this.stopRpm = Math.max(idle, this.lastRpm); this.shutdown(elec); }
    this.engineWasOn = on;
    this.startT += p.dt; this.stopT += p.dt;
    let rpm = p.rpm, load = p.throttle, level = 1;
    if (on && this.startT < 1.8 && !elec) {
      if (this.startT < 0.55) { rpm = 200 + 60 * Math.sin(this.startT * 40); load = 0.25; level = 0.35; } // cranking
      else rpm = Math.max(rpm, idle * (1 + 0.9 * Math.exp(-(this.startT - 0.55) / 0.3))); // catches and flares
    } else if (!on) {
      rpm = this.stopRpm * Math.max(0, 1 - this.stopT / 0.7); load = 0; level = Math.max(0, 1 - this.stopT / 0.8);
    }
    const rpmN = Math.min(1, rpm / redline);
    // ---- the engine itself ----
    if (eng && !elec && this.worklet) {
      const key = JSON.stringify([eng, tune]);
      if (key !== this.voiceKey) {
        this.voice?.dispose();
        this.voice = new EngineVoice(ctx, engineVoice(eng, tune));
        this.voice.node.connect(this.engGain);
        this.voiceKey = key;
      }
      const lvl = level * (0.5 + 0.45 * load) * (0.75 + 0.45 * rpmN);
      this.voice!.set(rpm, load, lvl, t, this.startT < 1.8 ? 0.01 : 0.03);
      this.legacy.out.gain.setTargetAtTime(0, t, 0.05);
    } else {
      if (this.voice && (elec || !eng)) { this.voice.set(0, 0, 0, t); }
      const e = this.legacy;
      const base = ((rpm / 60) * (elec ? 2.4 : (eng?.cylinders ?? 8) / 2)) / 2;
      e.oscs.forEach((o) => o.frequency.setTargetAtTime(base * (o as any).harm, t, 0.02));
      e.sub.frequency.setTargetAtTime(base * 0.5, t, 0.02);
      const ld = 0.25 + 0.75 * load;
      e.filter.frequency.setTargetAtTime(280 + rpmN * 2600 * (0.45 + 0.55 * load), t, 0.03);
      const vol = elec ? 0 : (0.22 + 0.25 * ld) * (0.7 + rpmN * 0.5) * level;
      e.out.gain.setTargetAtTime(vol, t, 0.04);
      e.subGain.gain.setTargetAtTime(0.35 + 0.25 * load, t, 0.05);
      e.noiseFilter.frequency.setTargetAtTime(600 + rpmN * 3000, t, 0.05);
      e.noiseGain.gain.setTargetAtTime(elec ? 0 : (0.04 + 0.08 * load * rpmN) * level, t, 0.05);
    }
    // ---- electric drive ----
    {
      const m = this.motor;
      const f = Math.max(30, (rpm / 60) * 4);
      m.o.frequency.setTargetAtTime(f, t, 0.03); m.o2.frequency.setTargetAtTime(f * 2.02, t, 0.03);
      m.inv.frequency.setTargetAtTime(2800 + Math.min(1, rpm / 6000) * 900, t, 0.1);
      const g = elec && on ? (0.02 + 0.07 * Math.abs(load)) * Math.min(1, 0.15 + rpm / 4000) : 0;
      m.g.gain.setTargetAtTime(g, t, 0.06);
      m.ig.gain.setTargetAtTime(elec && on ? 0.006 * (0.3 + load) : 0, t, 0.1);
    }
    // ---- forced induction ----
    const turbo = !elec && (tune.turbo > 0 || /turbo/.test(eng?.aspiration ?? ''));
    const target = turbo && on && load > 0.45 ? load * Math.max(0, Math.min(1, (rpm / redline - 0.28) / 0.4)) : 0;
    const k = target > this.boost ? AUDIO_CONFIG.spoolUp : AUDIO_CONFIG.spoolDown;
    this.boost += (target - this.boost) * Math.min(1, p.dt / k);
    // lift off on boost: the blow-off valve dumps it
    if (turbo && Math.max(this.lastThrottle, this.thrPeak) > 0.55 && load < 0.2 && this.boost > 0.35) { this.blowOff(this.boost, tune.turbo > 0 || eng?.aspiration === 'quad-turbo'); this.boost *= 0.2; }
    const multi = eng?.aspiration === 'twin-turbo' ? 1.15 : eng?.aspiration === 'quad-turbo' ? 1.3 : 1;
    this.turbo.whistle.frequency.setTargetAtTime((1500 + this.boost * 5200 + rpmN * 1200) * multi, t, 0.04);
    this.turbo.wg.gain.setTargetAtTime(this.boost * 0.03 * (tune.turbo ? 1.5 : 1), t, 0.04);
    this.turbo.hiss.frequency.setTargetAtTime(2500 + this.boost * 3500, t, 0.05);
    this.turbo.hg.gain.setTargetAtTime(this.boost * 0.05, t, 0.05);
    const sc = !elec && on && eng?.aspiration === 'supercharged';
    this.blower.o.frequency.setTargetAtTime((rpm / 60) * 9.3, t, 0.02);
    this.blower.o2.frequency.setTargetAtTime((rpm / 60) * 18.6, t, 0.02);
    this.blower.g.gain.setTargetAtTime(sc ? (0.008 + 0.04 * load) * (0.3 + rpmN) : 0, t, 0.04);
    // ---- overrun: pops and bangs ----
    // Lifting off at speed (or blipping a downshift) leaves fuel in a hot exhaust: a burble that
    // is strongest at once and thins out over the map's hold time, longer from high revs. A
    // light, steady overrun keeps a faint background crackle. Every pop is a recording of a real
    // car (see Backfire.ts); this only works out how hard the exhaust is burbling.
    const map = OVERRUN_MAP[Math.max(0, Math.min(4, Math.round(tune.overrun ?? 1)))];
    const gear = p.gear ?? 1;
    // a lift: the pedal was well down a moment ago and is now (nearly) up - the pedal eases off
    // over several frames, so compare with a recent peak rather than the last frame
    this.thrPeak = Math.max(load, this.thrPeak - p.dt * 2.5);
    const lift = !this.lifted && this.thrPeak > 0.4 && load < 0.12;
    if (lift) this.lifted = true;
    if (load > 0.3) this.lifted = false;
    if (!elec && on && map.rate > 0) {
      // the harder the pull before the lift, the more fuel is left to burn
      if (lift && rpmN > 0.22) {
        const str = (0.55 + 0.45 * rpmN) * (0.6 + 0.4 * Math.min(1, this.thrPeak));
        this.burble = Math.max(this.burble, str);
        this.backfire.lift(str, this.exHeat, t);
      }
      if (gear < this.lastGear && gear > 0 && load < 0.3) {
        this.burble = Math.max(this.burble, 0.9);
        // the rev-match blip on a downshift ends in a bang on the sportier maps
        if ((tune.overrun ?? 1) >= 2 && rpmN > 0.25) this.backfire.shot(Math.min(1, 0.45 + 0.4 * map.loud), t, true);
      }
      if (load > 0.2) this.burble = 0;
      this.burble *= Math.exp(-p.dt / Math.max(0.05, map.hold * (0.6 + 0.6 * rpmN)));
    } else this.burble = 0;
    const steady = load < 0.06 ? (0.2 + 0.08 * (tune.overrun ?? 1)) * rpmN * rpmN : 0;
    // exhaust temperature: a hard pull heats the pipe in a few seconds, and it cools slowly
    const hot = on && !elec ? Math.min(1, load * (0.35 + 0.9 * rpmN) + 0.3 * rpmN) : 0;
    this.exHeat += (hot - this.exHeat) * Math.min(1, p.dt / (hot > this.exHeat ? 1.2 : 14));
    // (the exhaust temperature is applied per map in Backfire, not here)
    const pops = Math.min(1, map.rate * 1.3 * (this.burble + steady) * (1 + 0.15 * tune.exhaust));
    if (eng && !elec) {
      const key = JSON.stringify([eng, tune]);
      if (key !== this.bfKey) {
        this.bfKey = key;
        this.backfire.configure({
          loud: engineVoice(eng, tune).bang, exhaust: Math.max(0, Math.min(4, Math.round(tune.exhaust))), map: Math.max(0, Math.min(4, Math.round(tune.overrun ?? 1))),
          cylinders: eng.cylinders, turbo,
        });
      }
    }
    this.backfire.update(t, elec || !on ? 0 : pops, this.exHeat);
    {
      // perspective: in the cabin the crack is dulled but the thump comes through the floor;
      // from far behind the car the highs fall away and the echoes take over
      const far = Math.max(0, Math.min(1, ((p.camDist ?? 6) - 9) / 55));
      const room = !!p.room, street = !room && p.cityAmt > 0.45;
      this.bfLP.frequency.setTargetAtTime(p.inCar ? 3600 : 20000 * Math.pow(0.07, far), t, 0.08);
      this.bfOut.gain.setTargetAtTime(BACKFIRE_CONFIG.bus * this.busEngine.gain.value * (p.inCar ? 0.85 : 1 - 0.4 * far), t, 0.08);
      this.bfSend.gain.setTargetAtTime((room ? 0.45 : street ? 0.3 : 0.16) + 0.3 * far, t, 0.15);
      this.bfEcho.gain.setTargetAtTime(room || p.inCar ? 0 : (street ? 0.2 : 0.07) * (1 + far), t, 0.15);
    }
    // gear changes: an upshift under power cuts the ignition for a moment - a sharp crack
    if (!elec && on && gear > this.lastGear && this.lastGear > 0 && this.lastThrottle > 0.4) {
      const cut = (tune.overrun ?? 1) >= 2 || tune.exhaust >= 3;
      if (cut) this.backfire.shot(Math.min(1, 0.6 + 0.25 * map.loud), t);
      if (turbo && this.boost > 0.4) this.blowOff(this.boost * 0.5, true);
      if (p.inCar) this.clunk();
    }
    this.lastGear = gear;
    this.lastRpm = rpm;
    this.lastThrottle = load;
    // ---- tyres and road ----
    const surf = p.surface ?? 'road';
    const hard = surf === 'road' || surf === 'sidewalk' || surf === 'paved';
    const air = p.inAir ? 0 : 1;
    const sl = Math.min(1, Math.max(0, (p.slip - 0.15) * 1.6)) * Math.min(1, p.speed / 6) * air;
    this.squeal.gain.gain.setTargetAtTime(hard ? sl * 0.22 : 0, t, 0.05);
    this.squeal.filter.frequency.setTargetAtTime(1100 + sl * 500 + Math.sin(t * 9) * 60, t, 0.05);
    this.dirt.gain.gain.setTargetAtTime(hard ? 0 : sl * 0.35 + Math.min(1, p.speed / 30) * 0.06 * air, t, 0.06);
    this.dirt.filter.frequency.setTargetAtTime(surf === 'sand' ? 450 : 800, t, 0.2);
    const sp = Math.min(1, p.speed / 45);
    this.roll.gain.gain.setTargetAtTime(air * (hard ? 0.05 : 0.08) * sp * (p.inCar ? 1.2 : 0.8), t, 0.1);
    this.roll.filter.frequency.setTargetAtTime((hard ? 380 : 220) + sp * 500, t, 0.1);
    // wind
    const w = Math.min(1, p.speed / 75);
    this.wind.gain.gain.setTargetAtTime(w * w * (p.inCar ? 0.25 : 0.5), t, 0.1);
    this.wind.filter.frequency.setTargetAtTime(300 + w * 1600, t, 0.1);
    this.horn.gain.gain.setTargetAtTime(p.horn ? 0.6 : 0, t, 0.015);
    // ---- scraping along walls ----
    const scr = Math.min(1, Math.max(0, ((p.scrape ?? 0) - 1) / 10));
    this.scrapeLoop.gain.gain.setTargetAtTime(scr * (this.banks.has('scrape') ? 0.06 : 0.25), t, scr > 0 ? 0.03 : 0.12);
    this.scrapeLoop.filter.frequency.setTargetAtTime(900 + scr * 1400 + Math.random() * 300, t, 0.05);
    this.scrapeT -= p.dt;
    if (scr > 0.05 && this.scrapeT <= 0) {
      this.scrapeT = 0.45 + Math.random() * 0.25;
      this.banks.play('scrape', { dest: this.busFx, gain: 0.35 + 0.6 * scr, rate: 0.85 + scr * 0.3 });
    }
    // ---- spaces ----
    const room = p.room ?? null;
    this.verb.set(room ? ROOM_SPACE[room] ?? 'shop' : p.cityAmt > 0.45 ? 'street' : 'open');
    this.ambLP.frequency.setTargetAtTime(room ? 500 : p.inCar ? 2500 : 20000, t, 0.2);
    this.ambTrim.gain.setTargetAtTime(room ? 0.55 : p.inCar ? 0.7 : 1, t, 0.2);
    this.cabinLP.frequency.setTargetAtTime(p.inCar ? 1700 : 20000, t, 0.15);
    this.ambience.update({ dt: p.dt, oceanAmt: p.oceanAmt, cityAmt: p.cityAmt, night: p.night ?? 0, room, clubDist: p.clubDist ?? 1e9 });
  }

  /** the starter motor (recorded) - or nothing for an electric car but a soft chime */
  private starter(elec: boolean) {
    const ctx = this.ctx!, t = ctx.currentTime;
    if (elec) {
      for (const [i, f] of [[0, 660], [1, 880]]) {
        const o = ctx.createOscillator(); o.frequency.value = f;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.05, t + i * 0.12 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.3);
        o.connect(g).connect(this.busEngine); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.32);
      }
      return;
    }
    if (!this.banks.play('starter', { dest: this.busEngine, gain: 0.45, rate: 0.95 + Math.random() * 0.1 })) {
      // synthesised starter: a geared whirr with a beat as each cylinder compresses
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 170;
      const am = ctx.createOscillator(); am.frequency.value = 12;
      const amg = ctx.createGain(); amg.gain.value = 0.5;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.1, t); g.gain.setTargetAtTime(0, t + 0.5, 0.05);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      am.connect(amg).connect(g.gain);
      o.connect(f).connect(g).connect(this.busEngine); o.start(t); am.start(t); o.stop(t + 0.8); am.stop(t + 0.8);
    }
  }

  private shutdown(elec: boolean) {
    if (elec) return;
    // the last shudder as the crank stops
    const ctx = this.ctx!, t = ctx.currentTime + 0.6;
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.25);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.busEngine); o.start(t); o.stop(t + 0.32);
  }

  /** blow-off valve: a hiss of dumped boost, fluttering on aftermarket and big setups */
  private blowOff(amt: number, flutter: boolean) {
    const ctx = this.ctx!, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.45);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4 * amt, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f).connect(g);
    if (flutter) {
      const am = ctx.createGain(); am.gain.value = 0.5;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.setValueAtTime(22, t); lfo.frequency.linearRampToValueAtTime(12, t + 0.45);
      const lg = ctx.createGain(); lg.gain.value = 0.5;
      lfo.connect(lg).connect(am.gain); g.connect(am).connect(this.busEngine);
      lfo.start(t); lfo.stop(t + 0.55);
    } else g.connect(this.busEngine);
    src.start(t, Math.random()); src.stop(t + 0.55);
  }

  /** gearbox clunk heard from the cabin */
  private clunk() {
    const ctx = this.ctx!, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(f).connect(g).connect(this.busEngine); src.start(t, Math.random()); src.stop(t + 0.08);
  }

  /** short noise burst: an exhaust pop */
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

  /** one footstep on a surface (road types, or a venue kind for its floor) */
  footstep(surface: string, run: boolean, crouch = false) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const bank = stepBank(surface);
    const gain = (run ? 0.55 : 0.35) * (crouch ? 0.45 : 1) * (bank === 'step_grass' || bank === 'step_sand' ? 1.2 : 1);
    if (surface === 'water') { this.banks.play('splash', { dest: this.busFx, gain: gain * 0.5, rate: 1.4 + Math.random() * 0.3 }); return; }
    if (this.banks.play(bank, { dest: this.busFx, gain, rate: 0.93 + Math.random() * 0.14 })) return;
    // synthesised: a soft heel thud with a scuff whose colour depends on the ground
    const t = ctx.currentTime;
    const soft = bank === 'step_grass' || bank === 'step_sand';
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = soft ? 'lowpass' : 'bandpass'; f.frequency.value = soft ? 900 : bank === 'step_wood' ? 700 : 1800; f.Q.value = 1;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain * 0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + (soft ? 0.12 : 0.06));
    src.connect(f).connect(g).connect(this.busFx); src.start(t, Math.random()); src.stop(t + 0.14);
  }

  /** landing from a jump or fall */
  land(surface: string, vy: number) {
    const s = Math.min(1, Math.abs(vy) / 8);
    if (s < 0.2) return;
    this.footstep(surface, true);
    if (s > 0.5) setTimeout(() => this.footstep(surface, true), 70);
  }

  /** car door: open on the way in or out, then shut */
  door(open: boolean) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    if (this.banks.play(open ? 'door_open' : 'door_close', { dest: this.busFx, gain: 0.5 })) return;
    this.punch('metal', 0.4);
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
    // outdoors, a slapback off the buildings (indoors the room's reverb takes over)
    if (this.verb.space === 'street' || this.verb.space === 'open') burst(t + 0.09 + Math.random() * 0.04, P.vol * P.echo, P.crack * 0.4, P.len * 2.2);
  }

  /** a bullet landing: on a car (metal, sometimes a window), a wall, the ground */
  bulletHit(kind: string, x?: number, y?: number, z?: number) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const dest = x !== undefined ? this.spot(x, y ?? 0, z!, 2) : this.busFx;
    if (kind === 'metal') {
      if (Math.random() < 0.2 && this.banks.play('glass_hit', { dest, gain: 0.35, rate: 1.1 + Math.random() * 0.3 })) return;
      if (!this.banks.play('clink', { dest, gain: 0.3, rate: 1.2 + Math.random() * 0.4 })) this.ping();
    } else if (kind === 'wall' || kind === 'ground') {
      this.banks.play('hit_generic', { dest, gain: 0.18, rate: 1.4 + Math.random() * 0.4 });
    } else if (kind === 'water') this.banks.play('splash', { dest, gain: 0.2, rate: 1.8 });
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
    else if (kind === 'metal') {
      if (!this.banks.play('hit_metal', { dest: this.busFx, gain: 0.3 * strength, rate: 1 + Math.random() * 0.2 })) { noise(t, 'bandpass', 2400, 900, 0.5, 0.08); this.ping(); }
      thud(t, 90, 0.5, 0.1);
    } else {
      if (!this.banks.play('hit_generic', { dest: this.busFx, gain: 0.3 * strength, rate: 0.9 + Math.random() * 0.2 })) noise(t, 'lowpass', 900, 200, 0.7, 0.08);
      thud(t, 80, 0.7, 0.12);
    }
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

  /** big explosion: recorded blast (or a synthesised rumble) arriving late with distance, with debris */
  explosion(dist: number, x?: number, y?: number, z?: number) {
    const ctx = this.ctx; if (!ctx) return;
    const delay = Math.min(0.6, dist / AUDIO_CONFIG.soundSpeed);
    const t = ctx.currentTime + delay;
    const vol = Math.min(1.4, 30 / Math.max(15, dist));
    const dest = x !== undefined ? this.spot(x, y ?? 0, z!, 8) : this.busFx;
    if (this.banks.play('explosion', { dest: this.busFx, gain: vol * 0.9, when: t, rate: 0.9 + Math.random() * 0.15 })) {
      if (dist < 50) this.banks.play('debris', { dest, gain: vol * 0.5, when: t + 0.4 });
      if (dist < 35) this.banks.play('glass', { dest, gain: vol * 0.4, when: t + 0.15 });
      return;
    }
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.playbackRate.value = 0.55;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(140, t + 1.8);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
    src.connect(f).connect(g).connect(this.busFx); src.start(t, Math.random()); src.stop(t + 2.5);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(24, t + 1.2);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * 1.1, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    o.connect(og).connect(this.busFx); o.start(t); o.stop(t + 1.6);
    for (let i = 0; i < 6; i++) setTimeout(() => this.pop(vol * 0.25, 300 + Math.random() * 500), (delay + 0.2 + Math.random() * 1.4) * 1000);
  }

  /**
   * A crash. `tag` is what was hit (collider tag: building, wall, venue, barrier, pole, pillar,
   * palm, tree, car); a position places it in the world (other cars' crashes).
   */
  impact(strength: number, tag = '', x?: number, y?: number, z?: number) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const vol = Math.min(1, strength / 14);
    const dest = x !== undefined ? this.spot(x, y ?? 0, z!, 4) : this.busFx;
    const rate = 0.9 + Math.random() * 0.2 - vol * 0.1;
    let played = false;
    if (tag === 'palm' || tag === 'tree') played = this.banks.play('hit_wood', { dest, gain: vol * 0.9, rate: rate * 0.8 });
    else if (tag === 'pole' || tag === 'pillar') played = this.banks.play('hit_metal', { dest, gain: vol * 0.8, rate: rate * 0.85 });
    else if (tag === 'building' || tag === 'wall' || tag === 'venue' || tag === 'barrier') played = this.banks.play('hit_generic', { dest, gain: vol * 0.8, rate: rate * 0.75 });
    // the car's own body crumples in any crash
    if (vol > 0.25) played = this.banks.play('crash_metal', { dest, gain: vol * (played ? 0.7 : 1), rate }) || played;
    else if (!played) played = this.banks.play('hit_metal', { dest, gain: vol * 0.7, rate: rate * 0.8 });
    if (strength > 9 && Math.random() < 0.6) this.banks.play('glass', { dest, gain: vol * 0.6, rate: 0.95 + Math.random() * 0.1, when: t + 0.03 });
    if (strength > 12) this.banks.play('debris', { dest, gain: vol * 0.4, when: t + 0.2 });
    // thump (always: the recordings carry little sub-bass)
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * (played ? 0.6 : 0.9), t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(og).connect(dest); o.start(t); o.stop(t + 0.4);
    if (played) return;
    // synthesised crunch
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1500; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3 + vol * 0.3);
    src.connect(f).connect(g).connect(dest); src.start(t, Math.random()); src.stop(t + 0.7);
  }
}
