/**
 * Acoustic spaces: a generated stereo impulse response per kind of room (decorrelated noise under
 * an exponential decay, darker as it decays, with a few early reflections), swapped between two
 * convolvers with a crossfade when the listener moves from one space to another.
 */
export type SpaceId = 'street' | 'open' | 'shop' | 'cafe' | 'home' | 'hotel' | 'club' | 'warehouse' | 'parking' | 'garage';

interface SpaceSpec { seconds: number; wet: number; damp: number; early: number; predelay: number }

export const SPACES: Record<SpaceId, SpaceSpec> = {
  // outdoors: a short slap off the buildings downtown, almost nothing in the open
  street: { seconds: 1.1, wet: 0.09, damp: 0.6, early: 0.6, predelay: 0.03 },
  open: { seconds: 0.5, wet: 0.025, damp: 0.7, early: 0.2, predelay: 0.02 },
  shop: { seconds: 0.7, wet: 0.16, damp: 0.55, early: 0.5, predelay: 0.006 },
  cafe: { seconds: 0.6, wet: 0.13, damp: 0.65, early: 0.45, predelay: 0.006 },
  home: { seconds: 0.4, wet: 0.1, damp: 0.75, early: 0.35, predelay: 0.004 },
  hotel: { seconds: 1.6, wet: 0.22, damp: 0.45, early: 0.5, predelay: 0.012 },
  club: { seconds: 1.2, wet: 0.17, damp: 0.6, early: 0.45, predelay: 0.01 },
  warehouse: { seconds: 2.6, wet: 0.3, damp: 0.35, early: 0.6, predelay: 0.02 },
  parking: { seconds: 2.0, wet: 0.3, damp: 0.3, early: 0.7, predelay: 0.012 },
  garage: { seconds: 1.3, wet: 0.2, damp: 0.4, early: 0.6, predelay: 0.008 },
};

export function makeImpulse(ctx: BaseAudioContext, s: SpaceSpec): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.round(sr * s.seconds);
  const buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    const pre = Math.round(s.predelay * sr);
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr;
      const env = Math.exp((-6.9 * t) / s.seconds);
      // high frequencies die faster: the low-pass closes as the tail decays
      const k = 1 - s.damp * Math.min(1, t / (s.seconds * 0.6));
      lp += ((Math.random() * 2 - 1) - lp) * Math.max(0.05, k);
      d[i] = lp * env;
    }
    // early reflections: a handful of discrete taps off the nearest walls
    for (let r = 0; r < 7; r++) {
      const at = pre + Math.round((0.004 + Math.random() * 0.05 * Math.min(1, s.seconds)) * sr);
      if (at < n) d[at] += (Math.random() < 0.5 ? -1 : 1) * s.early * (1 - r / 9);
    }
  }
  return buf;
}

export class Reverb {
  input: GainNode;
  private conv: ConvolverNode[];
  private outs: GainNode[];
  private cur = 0;
  space: SpaceId | '' = '';
  private cache = new Map<SpaceId, AudioBuffer>();

  constructor(private ctx: AudioContext, dest: AudioNode) {
    this.input = ctx.createGain();
    this.conv = [ctx.createConvolver(), ctx.createConvolver()];
    this.outs = [ctx.createGain(), ctx.createGain()];
    for (let i = 0; i < 2; i++) { this.outs[i].gain.value = 0; this.input.connect(this.conv[i]).connect(this.outs[i]).connect(dest); }
  }

  set(id: SpaceId) {
    if (id === this.space) return;
    this.space = id;
    let ir = this.cache.get(id);
    if (!ir) { ir = makeImpulse(this.ctx, SPACES[id]); this.cache.set(id, ir); }
    const t = this.ctx.currentTime;
    const old = this.cur, nxt = 1 - old;
    this.conv[nxt].buffer = ir;
    this.outs[old].gain.setTargetAtTime(0, t, 0.15);
    this.outs[nxt].gain.setTargetAtTime(SPACES[id].wet * 4, t, 0.15);
    this.cur = nxt;
  }
}
