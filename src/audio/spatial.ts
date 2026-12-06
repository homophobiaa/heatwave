import { AUDIO_CONFIG } from '../config';

/** what the mixer needs to know about a traffic car */
export interface TrafficSource { x: number; y: number; z: number; heading: number; speed: number; active: boolean; crashed?: number; burnt?: boolean }

interface Voice {
  car: TrafficSource | null;
  panner: PannerNode;
  out: GainNode;
  osc: OscillatorNode; osc2: OscillatorNode;
  noise: AudioBufferSourceNode; noiseF: BiquadFilterNode; noiseG: GainNode;
  engF: BiquadFilterNode;
  dist: number;
  /** a per-car pitch so two cars side by side don't phase */
  pitch: number;
  closing: number;
}

/**
 * Traffic heard where it is: the nearest few cars each get a voice (a small engine and their tyre
 * roar) placed by a panner, pitched by Doppler from how fast they close on the listener, and
 * handed to another car when they fall out of range.
 */
export class TrafficVoices {
  private voices: Voice[] = [];

  constructor(private ctx: AudioContext, bus: AudioNode, noiseBuf: AudioBuffer) {
    for (let i = 0; i < AUDIO_CONFIG.trafficVoices; i++) {
      const panner = new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 6, rolloffFactor: 1.3, maxDistance: 400 });
      const out = ctx.createGain(); out.gain.value = 0;
      const engF = ctx.createBiquadFilter(); engF.type = 'lowpass'; engF.frequency.value = 500; engF.Q.value = 2;
      const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      const osc2 = ctx.createOscillator(); osc2.type = 'square';
      const og = ctx.createGain(); og.gain.value = 0.16;
      const og2 = ctx.createGain(); og2.gain.value = 0.08;
      osc.connect(og).connect(engF); osc2.connect(og2).connect(engF);
      const noise = ctx.createBufferSource(); noise.buffer = noiseBuf; noise.loop = true;
      const noiseF = ctx.createBiquadFilter(); noiseF.type = 'bandpass'; noiseF.frequency.value = 700; noiseF.Q.value = 0.7;
      const noiseG = ctx.createGain(); noiseG.gain.value = 0;
      noise.connect(noiseF).connect(noiseG).connect(out);
      engF.connect(out);
      out.connect(panner).connect(bus);
      osc.start(); osc2.start(); noise.start(0, Math.random() * 1.5);
      this.voices.push({ car: null, panner, out, osc, osc2, noise, noiseF, noiseG, engF, dist: 0, pitch: 0.85 + Math.random() * 0.3, closing: 0 });
    }
  }

  update(cars: readonly TrafficSource[], lx: number, lz: number, dt: number, level: number) {
    const t = this.ctx.currentTime;
    const R = AUDIO_CONFIG.trafficRange, c = AUDIO_CONFIG.soundSpeed;
    // nearest audible cars
    const near: { car: TrafficSource; d: number }[] = [];
    for (const car of cars) {
      if (!car.active || car.burnt) continue;
      const d = Math.hypot(car.x - lx, car.z - lz);
      if (d < R) near.push({ car, d });
    }
    near.sort((a, b) => a.d - b.d);
    const want = new Set(near.slice(0, this.voices.length).map((n) => n.car));
    // release voices whose car went away
    for (const v of this.voices) if (v.car && !want.has(v.car)) { v.car = null; v.out.gain.setTargetAtTime(0, t, 0.25); }
    const held = new Set(this.voices.map((v) => v.car));
    for (const car of want) {
      if (held.has(car)) continue;
      const v = this.voices.find((x) => !x.car);
      if (!v) break;
      v.car = car; v.dist = Math.hypot(car.x - lx, car.z - lz); v.closing = 0;
      v.pitch = 0.8 + Math.random() * 0.4;
    }
    for (const v of this.voices) {
      const car = v.car;
      if (!car) continue;
      const d = Math.hypot(car.x - lx, car.z - lz);
      // closing speed from the change in distance, smoothed; Doppler shift c / (c - closing)
      const closing = dt > 0 ? (v.dist - d) / dt : 0;
      v.closing += (Math.max(-60, Math.min(60, closing)) - v.closing) * Math.min(1, dt * 8);
      v.dist = d;
      const dop = c / (c - v.closing);
      const p = v.panner;
      p.positionX.setTargetAtTime(car.x, t, 0.03); p.positionY.setTargetAtTime(car.y + 0.5, t, 0.03); p.positionZ.setTargetAtTime(car.z, t, 0.03);
      const sp = car.crashed ? 0 : car.speed;
      // a rough automatic gearbox: rpm climbs through each gear's speed band
      const band = 9 + sp * 0.12;
      const rpm = 850 + ((sp % band) / band) * 2200 + sp * 25;
      const f = (rpm / 60) * 2 * v.pitch * dop;
      v.osc.frequency.setTargetAtTime(f, t, 0.05);
      v.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      v.engF.frequency.setTargetAtTime(300 + sp * 22, t, 0.1);
      v.noise.playbackRate.setTargetAtTime(Math.max(0.3, Math.min(2, (0.5 + sp / 25) * dop)), t, 0.05);
      v.noiseF.frequency.setTargetAtTime(400 + sp * 25, t, 0.1);
      v.noiseG.gain.setTargetAtTime(Math.min(1, sp / 18) * 0.5, t, 0.1);
      const fade = Math.max(0, 1 - d / R);
      v.out.gain.setTargetAtTime(level * fade * (0.5 + Math.min(0.5, sp / 30)), t, 0.12);
    }
  }

  /** count of voices currently following a car (for checks) */
  get active() { return this.voices.filter((v) => v.car).length; }
  /** the Doppler factor each voice is using (for checks) */
  get doppler() { return this.voices.filter((v) => v.car).map((v) => AUDIO_CONFIG.soundSpeed / (AUDIO_CONFIG.soundSpeed - v.closing)); }
}
