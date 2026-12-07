import '@fontsource/oswald/500.css';
import '@fontsource/oswald/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import { ROSTER } from '../vehicles/roster';

/**
 * The developer menu: http://localhost:5173/dev (built into production too, but opened by URL only; nothing links to it). One place for the dev pages,
 * a jump to any car in the vehicle inspector and the console checks. Add a new dev page to TOOLS.
 */
declare const __COMMIT__: string;

const TOOLS: { name: string; href: string; text: string }[] = [
  { name: 'Vehicle inspector', href: 'cars.html', text: 'Any car on a turntable: levels of detail, layers, lamps, opening panels, garage parts, triangle and draw-call counts.' },
  { name: 'Character inspector', href: 'characters.html', text: 'Every person and outfit, each animation clip stepped frame by frame, bones and body parts.' },
  { name: 'Game', href: '../', text: 'The game itself. The console helpers (window.game; shots and lab in the dev server) come with it.' },
  { name: 'Benchmark', href: '../?benchmark', text: 'The repeatable performance run on a fixed world seed; results are shown when it ends.' },
];

const COMMANDS: [string, string][] = [
  ['htest()', 'Scripted handling tests on the current car: launch, braking, cornering, standstill steering.'],
  ['htestAll()', 'The handling tests across the whole roster.'],
  ['ctest()', 'Collision regressions: ramming parked cars, running at pedestrians.'],
  ['itest()', 'Every car: cabin inside the body, eye and wheel in place.'],
  ['ftest()', 'Foot slide of the player on foot; ftest(\'peds\', n) for nearby pedestrians.'],
  ['atest()', 'Engine audio rendered offline and measured (peak, RMS, firing line).'],
  ['hbench()', 'Start the benchmark from the running game.'],
  ['game.frame(1/60)', 'Step the game one deterministic frame (scripted checks).'],
  ["game.deliver(game.world.dealers.list[0], 'r3comp', 0)", 'Put the player in any car by id.'],
  ['game.chase.mode = 4', 'Camera mode: 0-2 chase, 3 bumper, 4 cockpit.'],
];

const $ = (id: string) => document.getElementById(id)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html: string) => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
};

$('meta').innerHTML = `commit <b>${typeof __COMMIT__ === 'string' ? __COMMIT__ : 'unknown'}</b><br>${ROSTER.length} vehicles · ${location.host}`;

for (const t of TOOLS) {
  const a = el('a', 'tool', `<b>${t.name}</b><i>${new URL(t.href, location.href).pathname + new URL(t.href, location.href).search}</i><p>${t.text}</p>`);
  a.href = t.href;
  $('tools').append(a);
}

const cards = ROSTER.map((d) => {
  const a = el('a', 'car', `<b>${d.make} ${d.model}${d.shape.baked ? '<em>BAKED</em>' : ''}</b><span>${d.id} · ${d.class}</span>`);
  a.href = `cars.html?car=${d.id}`;
  $('cars').append(a);
  return { a, key: `${d.make} ${d.model} ${d.id} ${d.class} ${d.shape.baked ? 'baked' : ''}`.toLowerCase() };
});
const filter = $('filter') as HTMLInputElement;
const refresh = () => {
  const q = filter.value.trim().toLowerCase();
  let n = 0;
  for (const c of cards) {
    const on = !q || q.split(/\s+/).every((w) => c.key.includes(w));
    c.a.style.display = on ? '' : 'none';
    if (on) n++;
  }
  $('count').textContent = `${n} of ${cards.length}`;
};
filter.addEventListener('input', refresh);
filter.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const first = cards.find((c) => c.a.style.display !== 'none');
  if (first) location.href = first.a.href;
});
refresh();

for (const [cmd, text] of COMMANDS) {
  const b = el('button', 'cmd', `<code></code><small>${text}</small>`);
  b.querySelector('code')!.textContent = cmd;
  b.addEventListener('click', () => {
    navigator.clipboard?.writeText(cmd).catch(() => undefined);
    b.classList.add('copied');
    setTimeout(() => b.classList.remove('copied'), 1200);
  });
  $('cmds').append(b);
}
