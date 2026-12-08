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
 * Exhaust backfires, played from recordings of real cars (the bf_* banks, cut by
 * scripts/build_backfire.py): light pops, sharp cracks, deep bangs and whole rolling runs of
 * overrun burble. Nothing is synthesised here. This class only decides when one goes off and
 * which recording suits the car, and tells the game the moment each one sounds so the flames
 * land on it.
 *
 * Kept deliberately plain, because processing is what made the old pops sound broken: one
 * recording per event, played close to its recorded pitch, at most a handful a second, and
 * singles hold off while a recorded run is playing so nothing piles up.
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
  private bangCool = 0;
  private queue: { t: number; s: number }[] = [];

  constructor(private ctx: BaseAudioContext, private banks: SampleBanks, dest: AudioNode) {
    // the muffler: a factory exhaust swallows the crack, a straight pipe lets all of it out
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 0.5;
    // that low-pass is the only processing: no equaliser, no compression, so a recording's peak
    // is the peak that reaches the bus
    this.tone.connect(dest);
    this.configure(this.cfg);
  }

  get ready() { return this.banks.has('bf_pop') && this.banks.has('bf_crack') && this.banks.has('bf_bang'); }

  configure(c: BackfireSetup) {
    this.cfg = c;
    const t = this.ctx.currentTime;
    this.tone.frequency.setTargetAtTime(B.muffle[c.exhaust] * (c.turbo ? 0.85 : 1), t, 0.05);
    // engine size shifts the pitch a few percent, no more: a big V8 a touch deeper than a four
    this.rate = (c.cylinders <= 4 ? 1.05 : c.cylinders <= 6 ? 1 : 0.95) * (c.turbo ? 0.97 : 1);
  }

  /**
   * Each frame. `pops` (0..1) is how hard the overrun is burbling right now, `heat` the exhaust
   * temperature (a cold pipe barely lights the fuel).
   */
  update(t: number, pops: number, heat: number) {
    while (this.queue.length && this.queue[0].t <= t) this.onFlame?.(this.queue.shift()!.s);
    if (pops <= 0.01 || this.cfg.loud <= 0) { this.nextT = 0; return; }
    if (t < this.runEnd) return;
    if (this.nextT === 0) this.nextT = t + Math.random() * 0.06;
    if (t < this.nextT) return;
    // sizes are skewed small: mostly pops, now and then a big one
    const u = Math.random();
    const s = (0.25 + 0.75 * u * u) * (0.45 + 0.55 * pops) * (0.3 + 0.7 * heat);
    const big = (this.cfg.exhaust / 4) * B.mapBig[this.cfg.map];
    let kind: BackfireKind = 'pop';
    if (t > this.bangCool && Math.random() < big * (0.06 + 0.3 * s)) kind = 'bang';
    else if (Math.random() < B.crack[this.cfg.exhaust] * (0.2 + 0.5 * pops)) kind = 'crack';
    this.play(kind, s, t);
    // irregular gaps, sometimes a quick pair: a burble is never a metronome
    const pair = pops > 0.4 && Math.random() < 0.22;
    this.nextT = t + (pair ? 0.055 + 0.04 * Math.random() : (0.45 + 1.3 * Math.random()) / (B.rateMin + B.rateSpan * pops));
  }

  /** the throttle just came up from a hard pull: on the sportier maps a whole recorded run of burble */
  lift(strength: number, heat: number, t: number) {
    const c = this.cfg, info = this.banks.meta('bf_burble');
    if (!info?.events || !info.lengths || t < this.runEnd || c.loud <= 0) return;
    if (Math.random() > B.runChance[c.map] * strength * (0.4 + 0.6 * heat)) return;
    const k = Math.floor(Math.random() * info.events.length);
    const gain = this.level() * 0.85 * (0.55 + 0.45 * strength);
    if (!this.banks.play('bf_burble', { dest: this.tone, gain, rate: this.rate, slot: k, when: t })) return;
    this.stats.burble++;
    for (const [at, s] of info.events[k]) this.flame(t + at / this.rate, s * c.loud * 0.9);
    this.runEnd = t + info.lengths[k] / this.rate - 0.06;
    this.nextT = this.runEnd + 0.05 + Math.random() * 0.1;
  }

  /** an ignition cut on a gear change: one sharp crack or bang */
  shot(strength: number, t: number) {
    const c = this.cfg;
    if (c.loud <= 0 || t < this.runEnd) return;
    const kind: BackfireKind = (c.exhaust >= 3 || c.map >= 3) && t > this.bangCool && Math.random() < 0.6 ? 'bang' : 'crack';
    this.play(kind, strength, t);
    this.nextT = Math.max(this.nextT, t + 0.12);
  }

  /** loudness of this car's backfires, 0.3 (factory) .. 1 (straight pipe on the full map) */
  private level() { return 0.3 + 0.7 * Math.min(1, this.cfg.loud / B.loudFull); }

  private play(kind: Exclude<BackfireKind, 'burble'>, s: number, t: number) {
    const gain = this.level() * (0.4 + 0.6 * s) * B.gain[kind];
    const ok = this.banks.play('bf_' + kind, { dest: this.tone, gain, rate: this.rate * (0.97 + 0.06 * Math.random()), when: t });
    if (ok) this.stats[kind]++;
    else { this.stats.fallback++; this.onFallback?.(s); }
    if (kind === 'bang') this.bangCool = t + 0.3 + 0.3 * Math.random();
    if (kind !== 'pop' && gain > 0.35) this.onDuck?.(t, gain);
    this.flame(t, s * this.cfg.loud * (kind === 'bang' ? 1.5 : kind === 'crack' ? 1 : 0.8));
  }

  private flame(t: number, s: number) {
    if (s < 0.18) return;
    this.queue.push({ t, s });
    if (this.queue.length > 1) this.queue.sort((a, b) => a.t - b.t);
  }
}
