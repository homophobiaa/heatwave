import { settings } from './core/Settings';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import './style.css';
import { Game } from './core/Game';
import { Benchmark } from './core/Benchmark';

const $ = (id: string) => document.getElementById(id)!;

async function boot() {
  try {
    await Promise.all([document.fonts.load('700 78px Oswald'), document.fonts.load('600 40px Inter')]);
  } catch { /* fonts optional */ }
  // benchmark runs generate the exact same world every time
  if (Benchmark.requested) Benchmark.seed();
  const canvas = $('game') as HTMLCanvasElement;
  const game = new Game(canvas);
  (window as any).game = game;
  if (import.meta.env.DEV) (window as any).settings = settings;
  (window as any).hbench = (preset?: string) => Benchmark.launch(preset as any);
  if (import.meta.env.DEV) import('./dev/worldTest').then((m) => ((window as any).ctest = (n?: number) => m.worldTest(game, n)));
  if (import.meta.env.DEV) import('./dev/footTest').then((m) => ((window as any).ftest = (what?: 'player' | 'peds', n?: number) => m.footTest(game, what, n)));
  if (import.meta.env.DEV) import('./dev/shots').then((m) => m.installShots(game));
  if (import.meta.env.DEV) import('./dev/charLab').then((m) => m.installCharLab(game));
  if (import.meta.env.DEV) import('./dev/animImport').then((m) => m.installAnimImport());
  if (import.meta.env.DEV) (window as any).ptest = () => game.world.props.baked;
  if (import.meta.env.DEV) import('./vehicles/baked').then(({ bakedCars }) => {
    (window as any).vtest = () => Object.fromEntries([...bakedCars()].map(([id, { manifest: m, stats }]) =>
      [id, { local: !!m.local, source: m.credit.name, parts: m.parts, wheels: m.wheelCentres, ...stats }]));
  });
  if (import.meta.env.DEV) import('./weapons/weaponLibrary').then((m) => ((window as any).gtest = () => m.bakedWeapons()));
  if (import.meta.env.DEV) import('./dev/audioTest').then((m) => { (window as any).atest = () => m.audioTest(); (window as any).btest = () => ({ ready: game.audio.backfire?.ready, ...game.audio.backfire?.stats }); (window as any).wtest = () => m.whineTest(); (window as any).ltest = (p?: [number, number, number][]) => m.liveTest(p); });
  if (import.meta.env.DEV) import('./characters/CharacterRig').then((m) => ((window as any).RELOAD_POSE = m.RELOAD_POSE, (window as any).MELEE_POSE = m.MELEE_POSE, (window as any).FIST = m.FIST));
  if (import.meta.env.DEV) import('./dev/handlingTest').then((m) => {
    (window as any).htest = () => m.handlingTest(game.car);
    (window as any).htestAll = () => m.rosterTest(game.car);
  });
  const t0 = performance.now();
  // main-thread stalls during loading (the screen cannot repaint in them), timed by a heartbeat
  // that should fire every 50 ms: window.__loadStalls (gaps over 150 ms)
  const stalls = { count: 0, totalMs: 0, maxMs: 0, over500: 0, worst: [] as [string, number][] };
  let step = '';
  (window as any).__loadStalls = stalls;
  let beat = performance.now();
  const heart = setInterval(() => {
    const now = performance.now(), gap = now - beat - 50;
    beat = now;
    if (gap < 150 || document.hidden) return;
    stalls.count++; stalls.totalMs += Math.round(gap); stalls.maxMs = Math.max(stalls.maxMs, Math.round(gap));
    if (gap > 500) stalls.over500++;
    stalls.worst.push([step, Math.round(gap)]);
    stalls.worst.sort((a, b) => b[1] - a[1]).splice(8);
  }, 50);
  await game.load((p, msg) => {
    // scaleX runs on the compositor, so the bar's easing keeps moving during long steps
    ($('loadbar') as HTMLElement).style.transform = `scaleX(${Math.max(0.01, p).toFixed(3)})`;
    $('loadtext').textContent = msg;
    step = msg;
    $('loadsub').textContent = `${Math.round(p * 100)}%  ·  ${((performance.now() - t0) / 1000).toFixed(0)} s`;
    ((window as any).__loadLog ??= []).push([msg, Math.round(performance.now() - t0)]);
  });
  clearInterval(heart);
  document.querySelector('.loadbox')?.classList.add('done');
  game.loop();
  if (Benchmark.requested) {
    $('loading').remove();
    game.start();
    game.bench = new Benchmark(game);
    return;
  }
  // reveal the world behind the title, then wait for input to drive
  const loading = $('loading');
  loading.classList.add('transparent');
  $('start').classList.remove('hidden');
  $('loadtext').textContent = '';
  $('loadsub').textContent = '';
  (document.querySelector('.bar') as HTMLElement).style.opacity = '0';
  const go = () => {
    if (game.started) return;
    loading.classList.add('fade');
    game.start();
    canvas.focus();
    setTimeout(() => loading.remove(), 1600);
  };
  loading.addEventListener('click', go);
  addEventListener('keydown', go, { once: true });
  canvas.addEventListener('click', () => { if (game.started && !game.paused && !document.body.classList.contains('in-dealer')) game.input.requestLock(); });
}

boot().catch((e) => {
  console.error(e);
  $('loadtext').textContent = 'Error: ' + (e?.message ?? e);
});
