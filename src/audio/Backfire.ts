import { BACKFIRE_CONFIG as B } from '../config';
import type { SampleBanks } from './samples';

export type BackfireKind = 'pop' | 'crack' | 'bang' | 'burble';

export interface BackfireSetup {
  /** how big this engine's backfires are through its exhaust and overrun map (EngineVoiceOpts.bang) */
  loud: number;
  /** exhaust system and overrun map, 0..4 */
  exhaust: number;
  map: number;
  cylinders: number;
  turbo: boolean;
}

/**
 * Exhaust backfires, played from recordings of real cars (the bf_* banks, cut and loudness-matched
 * by scripts/build_backfire.py): light pops, sharp cracks, deep bangs and whole rolling runs of
 * overrun burble. Nothing is synthesised here. This class only decides when one goes off and
 * which recording suits the car, and tells the game the moment each one sounds so the flames
 * land on it.
 *
 * The recordings are played plainly: close to their recorded pitch, through nothing but a muffler
 * low-pass. How wild it gets is set per overrun map in BACKFIRE_CONFIG: the factory map is an
 * occasional soft pop, the top map on a straight pipe is a recorded run on every lift with cracks
 * and bangs going off over it and a volley on every downshift.
 */
export class Backfire {
  /** what has been played since the start: proof the recordings are in use, not the fallback */
  readonly stats = { pop: 0, crack: 0, bang: 0, burble: 0, fallback: 0 };
  /** a backfire sounds now: its flame strength */
  onFlame: ((s: number) => void) | null = null;
  /** a loud one sounds at `when`: the engine makes room for it */
  onDuck: ((when: number, gain: number) => void) | null = null;
  /** the banks are missing: the caller's stand-in */
  onFallback: ((s: number) => void) | null = null;

  private tone: BiquadFilterNode;
  private cfg: BackfireSetup = { loud: 0, exhaust: 0, map: 0, cylinders: 4, turbo: false };
  private rate = 1;
  private nextT = 0;
  private runEnd = 0;
  private asked = 0;
  private bangCool = 0;
  private queue: { t: number; s: number }[] = [];

  constructor(private ctx: BaseAudioContext, private banks: SampleBanks, dest: AudioNode) {
    // the muffler: a factory exhaust swallows the crack, a straight pipe lets all of it out.
    // That low-pass is the only processing: no equaliser, no compression
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 0.5;
    this.tone.connect(dest);
    this.configure(this.cfg);
  }

  get ready() { return this.banks.has('bf_pop') && this.banks.has('bf_crack') && this.banks.has('bf_bang'); }

  configure(c: BackfireSetup) {
    this.cfg = c;
    this.tone.frequency.setTargetAtTime(B.muffle[c.exhaust] * (c.turbo ? 0.9 : 1), this.ctx.currentTime, 0.05);
    // engine size shifts the pitch a few percent, no more: a big V8 a touch deeper than a four
    this.rate = (c.cylinders <= 4 ? 1.05 : c.cylinders <= 6 ? 1 : 0.95) * (c.turbo ? 0.97 : 1);
  }

  /** a cold pipe barely lights the fuel; the aggressive maps dump enough of it not to care */
  private warm(heat: number) { return 1 - B.heatNeed[this.cfg.map] * (1 - heat); }

  /**
   * Each frame. `pops` (0..1) is how hard the overrun is burbling right now, `heat` the exhaust
   * temperature.
   */
  update(t: number, pops: number, heat: number) {
    while (this.queue.length && this.queue[0].t <= t) this.onFlame?.(this.queue.shift()!.s);
    const c = this.cfg;
    if (pops <= 0.01 || c.loud <= 0) { this.nextT = 0; return; }
    const inRun = t < this.runEnd;
    // one recorded run after another for as long as a hard overrun lasts
    if (!inRun && this.runEnd !== this.asked) {
      // (decided once per run, as it ends)
      const fresh = t - this.runEnd < 0.3;
      this.asked = this.runEnd;
      if (fresh && pops > 0.3 && Math.random() < B.runChain[c.map]) this.run(0.5 + 0.5 * pops, heat, t);
    }
    if (this.nextT === 0) this.nextT = t + Math.random() * 0.04;
    // Scheduled ahead on the audio clock rather than fired once a frame: the spacing is exact and
    // the rate does not sag when the frame rate does
    const open = 0.4 + 0.6 * (c.exhaust / 4), floor = B.floor[c.map], warm = this.warm(heat);
    const per = Math.max(0.5, B.rate[c.map] * (0.25 + 0.75 * pops));
    for (let n = 0; this.nextT < t + 0.12 && n < 8; n++) {
      const at = Math.max(t, this.nextT);
      const over = at < this.runEnd;
      // sizes lean small on the mild maps; the wild ones have a high floor
      const u = Math.random();
      const s = (floor + (1 - floor) * u * Math.sqrt(u)) * (0.6 + 0.4 * pops) * warm;
      let kind: Exclude<BackfireKind, 'burble'> = 'pop';
      if (at > this.bangCool && Math.random() < B.mapBig[c.map] * open * (0.5 + 0.5 * pops)) kind = 'bang';
      else if (Math.random() < B.crack[c.exhaust] * (0.5 + 0.5 * pops)) kind = 'crack';
      // over a recorded run only the big ones go off: the run is already the small stuff
      if (!over || kind !== 'pop') this.play(kind, s, at);
      // irregular gaps, sometimes a quick pair: a burble is never a metronome
      const pair = pops > 0.35 && Math.random() < 0.25;
      this.nextT = at + (pair ? 0.05 + 0.04 * Math.random() : (0.5 + Math.random()) / (over ? per * 0.6 : per));
    }
  }

  /** the throttle just came up from a hard pull: on the sportier maps a whole recorded run of burble */
  lift(strength: number, heat: number, t: number) {
    if (t < this.runEnd || Math.random() > B.runChance[this.cfg.map] * (0.5 + 0.5 * strength) * this.warm(heat)) return;
    this.run(strength, heat, t);
  }

  private run(strength: number, heat: number, t: number) {
    const c = this.cfg, info = this.banks.meta('bf_burble');
    if (!info?.events || !info.lengths || c.loud <= 0) return;
    const k = Math.floor(Math.random() * info.events.length);
    const gain = this.level() * B.gain.burble * (0.7 + 0.3 * strength) * (0.6 + 0.4 * this.warm(heat));
    if (!this.banks.play('bf_burble', { dest: this.tone, gain, rate: this.rate, slot: k, when: t })) return;
    this.stats.burble++;
    for (const [at, s] of info.events[k]) this.flame(t + at / this.rate, (0.35 + 0.65 * s) * c.loud * 0.9);
    this.runEnd = t + info.lengths[k] / this.rate - 0.08;
  }

  /** an ignition cut on a gear change: one sharp crack or bang, and on the wild maps a volley after it */
  shot(strength: number, t: number, volley = false) {
    const c = this.cfg;
    if (c.loud <= 0) return;
    const big = (c.exhaust >= 3 || c.map >= 3) && Math.random() < 0.35 + 0.15 * c.map;
    this.play(big ? 'bang' : 'crack', strength, t);
    let at = t;
    const n = volley ? Math.round(B.volley[c.map] * (0.6 + 0.4 * Math.random())) : 0;
    for (let i = 0; i < n; i++) {
      at += 0.055 + 0.075 * Math.random();
      const r = Math.random();
      this.play(r < 0.2 * (c.exhaust / 4) ? 'bang' : r < 0.2 + 0.6 * B.crack[c.exhaust] ? 'crack' : 'pop', strength * (0.6 + 0.4 * Math.random()), at);
    }
    this.nextT = Math.max(this.nextT, at + 0.06);
  }

  /** loudness of this car's backfires: 0.25 (factory) .. 1 (straight pipe on the full map) */
  private level() { return 0.25 + 0.75 * Math.pow(Math.min(1, this.cfg.loud / B.loudFull), 1.2); }

  private play(kind: Exclude<BackfireKind, 'burble'>, s: number, t: number) {
    const gain = this.level() * (0.5 + 0.5 * Math.min(1, s)) * B.gain[kind];
    const ok = this.banks.play('bf_' + kind, { dest: this.tone, gain, rate: this.rate * (0.97 + 0.06 * Math.random()), when: t });
    if (ok) this.stats[kind]++;
    else { this.stats.fallback++; this.onFallback?.(s); }
    if (kind === 'bang') this.bangCool = t + 0.1 + 0.15 * Math.random();
    if (kind !== 'pop' && gain > 0.3) this.onDuck?.(t, gain);
    this.flame(t, s * this.cfg.loud * (kind === 'bang' ? 1.5 : kind === 'crack' ? 1.1 : 0.8));
  }

  private flame(t: number, s: number) {
    if (s < 0.15) return;
    this.queue.push({ t, s });
    if (this.queue.length > 1) this.queue.sort((a, b) => a.t - b.t);
  }
}
