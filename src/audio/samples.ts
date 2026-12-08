import { AUDIO_CONFIG } from '../config';

/** one bank entry of public/audio/manifest.json (written by scripts/build_audio.py) */
interface BankInfo {
  file: string; slot?: number; count?: number; loop?: boolean; seconds?: number;
  /** per slot: the events inside it as [seconds, strength] (the pops of a recorded burble) and its real length */
  events?: [number, number][][]; lengths?: number[];
}

export interface PlayOpts {
  /** node to play into (a bus, a panner, a reverb send) */
  dest: AudioNode;
  gain?: number;
  /** playback rate: pitch and speed together */
  rate?: number;
  /** a particular variation; random (never the last one twice) by default */
  slot?: number;
  /** context time to start at */
  when?: number;
  /** stereo position -1..1 (ignored when 0) */
  pan?: number;
  /** extra send (reverb) and its level */
  send?: AudioNode; sendGain?: number;
}

/**
 * Recorded sound banks (CC0, see docs/ASSET_CREDITS.md). Each bank is one file of equal-length
 * slots, one variation per slot. Everything is optional: until a bank has loaded, or if the files
 * are missing, `play` returns false and the caller synthesises its fallback instead.
 */
export class SampleBanks {
  private bufs = new Map<string, AudioBuffer>();
  private info = new Map<string, BankInfo>();
  private lastSlot = new Map<string, number>();
  /** live voices, oldest first, for the voice limit */
  private voices: { bank: string; src: AudioBufferSourceNode; g: GainNode; end: number }[] = [];
  loaded = 0;
  failed = false;

  constructor(private ctx: BaseAudioContext) {}

  async load(base = `${import.meta.env.BASE_URL}audio/`) {
    let manifest: Record<string, BankInfo>;
    try {
      const r = await fetch(base + 'manifest.json');
      if (!r.ok) throw new Error(String(r.status));
      manifest = await r.json();
    } catch { this.failed = true; return; }
    await Promise.all(Object.entries(manifest).map(async ([name, info]) => {
      try {
        const r = await fetch(base + info.file);
        if (!r.ok) return;
        const buf = await this.ctx.decodeAudioData(await r.arrayBuffer());
        this.bufs.set(name, buf); this.info.set(name, info); this.loaded++;
      } catch { /* that bank keeps its synthesised fallback */ }
    }));
  }

  has(name: string) { return this.bufs.has(name); }
  buffer(name: string) { return this.bufs.get(name); }
  /** a loaded bank's manifest entry */
  meta(name: string) { return this.bufs.has(name) ? this.info.get(name) : undefined; }
  count(name: string) { return this.info.get(name)?.count ?? 0; }

  /** play one variation of a bank; false when the bank is not available */
  play(name: string, o: PlayOpts): boolean {
    const buf = this.bufs.get(name), info = this.info.get(name);
    if (!buf || !info || !info.slot) return false;
    const ctx = this.ctx;
    const n = info.count ?? 1;
    let k = o.slot ?? Math.floor(Math.random() * n);
    if (o.slot === undefined && n > 1 && k === this.lastSlot.get(name)) k = (k + 1 + Math.floor(Math.random() * (n - 1))) % n;
    this.lastSlot.set(name, k);
    const rate = o.rate ?? 1;
    const when = Math.max(ctx.currentTime, o.when ?? 0);
    this.limit(name, when);
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = o.gain ?? 1;
    let tail: AudioNode = g;
    if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); g.connect(p); tail = p; }
    src.connect(g); tail.connect(o.dest);
    if (o.send && (o.sendGain ?? 0) > 0.001) { const s = ctx.createGain(); s.gain.value = o.sendGain!; tail.connect(s).connect(o.send); }
    const dur = info.slot;
    src.start(when, k * dur, dur);
    const v = { bank: name, src, g, end: when + dur / rate };
    this.voices.push(v);
    src.onended = () => { const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); src.disconnect(); g.disconnect(); };
    return true;
  }

  /** a looping bed (ambience): returns its gain to fade, or null when the bank is missing */
  loop(name: string, dest: AudioNode, offset = Math.random()): GainNode | null {
    const buf = this.bufs.get(name);
    if (!buf) return null;
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const g = this.ctx.createGain(); g.gain.value = 0;
    src.connect(g).connect(dest);
    src.start(0, offset * buf.duration);
    return g;
  }

  /** keep at most N voices per bank and overall: the oldest fade out quickly */
  private limit(bank: string, when: number) {
    const A = AUDIO_CONFIG;
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.end > now);
    const same = this.voices.filter((v) => v.bank === bank);
    const steal = (v: (typeof this.voices)[number]) => {
      v.g.gain.setTargetAtTime(0, when, 0.015);
      try { v.src.stop(when + 0.08); } catch { /* already stopped */ }
      v.end = 0;
    };
    if (same.length >= A.voicesPerBank) steal(same[0]);
    const live = this.voices.filter((v) => v.end > 0);
    if (live.length >= A.maxVoices) steal(live[0]);
    this.voices = this.voices.filter((v) => v.end > 0);
  }
}
