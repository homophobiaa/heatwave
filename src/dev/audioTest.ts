import { engineVoice, EngineVoice, loadEngineWorklet } from '../audio/engineSynth';
import { SampleBanks } from '../audio/samples';
import type { EngineAudio } from '../vehicles/VehicleDef';
import { ROSTER } from '../vehicles/roster';

/**
 * `atest()` in the dev console: renders every engine configuration offline (OfflineAudioContext,
 * no speakers involved) and measures it - peak, RMS, the strongest spectral line against the
 * expected firing frequency, and how much energy sits at half-orders (the burble of uneven
 * layouts). Then it decodes every recorded bank and reports its peak. Numbers, not listening.
 */
const SR = 44100;

function goertzel(x: Float32Array, f: number) {
  const w = (2 * Math.PI * f) / SR, c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { const s = x[i] + c * s1 - s2; s2 = s1; s1 = s; }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / x.length;
}

async function render(e: EngineAudio, rpm: number, load: number, seconds = 1) {
  const ctx = new OfflineAudioContext(1, Math.round(SR * seconds), SR);
  if (!(await loadEngineWorklet(ctx))) throw new Error('AudioWorklet unavailable');
  const v = new EngineVoice(ctx, engineVoice(e));
  v.param('rpm').value = rpm; v.param('load').value = load; v.param('level').value = 1;
  v.node.connect(ctx.destination);
  return (await ctx.startRendering()).getChannelData(0);
}

export async function audioTest() {
  const configs: [string, EngineAudio][] = [
    ['I4 na', { cylinders: 4, layout: 'I', aspiration: 'na', idleRpm: 800, redline: 7000, electric: false }],
    ['I6 turbo', { cylinders: 6, layout: 'I', aspiration: 'turbo', idleRpm: 750, redline: 7000, electric: false }],
    ['flat-4', { cylinders: 4, layout: 'flat', aspiration: 'turbo', idleRpm: 800, redline: 7000, electric: false }],
    ['flat-6', { cylinders: 6, layout: 'flat', aspiration: 'na', idleRpm: 900, redline: 9000, electric: false }],
    ['V6 tt', { cylinders: 6, layout: 'V', aspiration: 'twin-turbo', idleRpm: 750, redline: 7000, electric: false }],
    ['V8 cross', { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 650, redline: 6500, electric: false }],
    ['V8 flat', { cylinders: 8, layout: 'V', aspiration: 'na', idleRpm: 1000, redline: 8500, electric: false }],
    ['V10', { cylinders: 10, layout: 'V', aspiration: 'na', idleRpm: 1000, redline: 8500, electric: false }],
    ['V12', { cylinders: 12, layout: 'V', aspiration: 'na', idleRpm: 900, redline: 8500, electric: false }],
    ['W16 qt', { cylinders: 16, layout: 'W', aspiration: 'quad-turbo', idleRpm: 900, redline: 6700, electric: false }],
  ];
  const rows: Record<string, unknown>[] = [];
  for (const [name, e] of configs) {
    for (const [rpm, load] of [[e.idleRpm, 0.05], [3000, 1], [6000, 1]] as const) {
      const x = await render(e, rpm, load, 1);
      const tail = x.subarray(SR * 0.25);
      let peak = 0, sum = 0;
      for (const s of tail) { peak = Math.max(peak, Math.abs(s)); sum += s * s; }
      const fire = (rpm / 120) * e.cylinders;
      const crank = rpm / 60;
      // strongest line among crank orders 0.5..(cyl) in half-order steps
      let best = 0, bestF = 0;
      for (let k = 1; k <= e.cylinders * 2; k++) { const f = crank * k * 0.5; const m = goertzel(tail, f); if (m > best) { best = m; bestF = f; } }
      const atFire = goertzel(tail, fire);
      // energy at half-orders that are not multiples of the firing frequency: the uneven-firing burble
      let sub = 0;
      for (let k = 1; k < e.cylinders; k++) { const f = crank * k * 0.5; if (Math.abs((f / fire) - Math.round(f / fire)) > 0.01) sub += goertzel(tail, f); }
      rows.push({ engine: name, rpm, load, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / tail.length).toFixed(3), fireHz: +fire.toFixed(1), strongestHz: +bestF.toFixed(1), fireLine: +(atFire / (best || 1)).toFixed(2), subOrders: +(sub / (atFire || 1)).toFixed(2) });
    }
  }
  console.table(rows);
  // recorded banks
  const ctx = new OfflineAudioContext(1, SR, SR);
  const banks = new SampleBanks(ctx);
  await banks.load();
  const bankRows: Record<string, unknown>[] = [];
  const names = ['step_concrete', 'step_gravel', 'step_grass', 'step_wood', 'step_sand', 'hit_metal', 'crash_metal', 'glass', 'glass_hit', 'hit_wood', 'hit_generic', 'debris', 'scrape', 'clink', 'starter', 'door_open', 'door_close', 'explosion', 'splash', 'waves', 'amb_traffic', 'amb_crickets', 'amb_birds'];
  for (const n of names) {
    const b = banks.buffer(n);
    if (!b) { bankRows.push({ bank: n, loaded: false }); continue; }
    let peak = 0;
    for (let c = 0; c < b.numberOfChannels; c++) for (const s of b.getChannelData(c)) peak = Math.max(peak, Math.abs(s));
    bankRows.push({ bank: n, loaded: true, seconds: +b.duration.toFixed(2), variations: banks.count(n) || 'loop', peak: +peak.toFixed(3) });
  }
  console.table(bankRows);
  const roster = ROSTER.map((v) => v.audio).filter((a) => !a.electric);
  return { engines: rows, banks: bankRows, rosterEngines: roster.length };
}
