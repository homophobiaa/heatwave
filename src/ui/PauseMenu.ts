import { settings, SETTINGS, TABS, DEF, type TabId, type SettingDef, type Value } from '../core/Settings';
import { ACTIONS, keysOf, bind, isDefault, conflicts, keyLabel, RESERVED } from '../input/Bindings';
import type { Input } from '../input/Input';

/**
 * The pause menu: a tabbed settings screen in the style of the map (dark glass panels, white
 * selection bar, condensed caps). Every row is reachable by mouse, keyboard and gamepad:
 * Q/E or LB/RB change tab, ↑/↓ or the d-pad move, ←/→ change a value, Enter/A selects,
 * Esc/B goes back, R/Y resets the tab.
 */

export interface PauseHost {
  resume(): void;
  map(): void;
  resetCar(): void;
  perf(): void;
  perfOn(): boolean;
  bench(): void;
  /** drawing-buffer size, for the resolution-scale description */
  internalRes(): string;
}

type Row =
  | { kind: 'head'; label: string }
  | { kind: 'set'; def: SettingDef }
  | { kind: 'act'; id: string; label: string; desc: string; value?: () => string }
  | { kind: 'bind'; id: string; label: string }
  | { kind: 'info'; label: string; value: string; desc: string };

const PAD = ['A', 'B', 'X', 'Y'];
const padGlyph = (b: string) => `<span class="pm-pad pm-pad-${b.toLowerCase()}">${b}</span>`;

/** controller layout (fixed) shown in the Controls tab */
const PAD_REF: [string, string][] = [
  ['Right trigger', 'Accelerate · shoot on foot'], ['Left trigger', 'Brake and reverse · aim on foot'], ['Left stick', 'Steer · walk'],
  ['Right stick', 'Camera'], ['A', 'Handbrake · sprint'], ['RB', 'Handbrake · next weapon'], ['LB', 'Previous weapon'],
  ['X', 'Jump / climb'], ['Left stick press', 'Crouch'], ['Y', 'Enter / exit vehicle'], ['View / Back', 'Map'], ['Start / Menu', 'Pause menu'],
];
const MOUSE_REF: [string, string][] = [
  ['Mouse', 'Free-look (click the game to lock the pointer; right-drag works too)'], ['Mouse wheel', 'Change weapon'],
  ['Esc', 'Pause menu · back'], ['F3', 'Performance overlay'], ['F4', 'Benchmark'],
];

export class PauseMenu {
  private el = document.getElementById('pause')!;
  private tab: TabId = 'game';
  private sel = 0;
  private rows: Row[] = [];
  /** binding being captured: action and slot */
  private capture: { id: string; slot: number } | null = null;
  /** focused slot of a binding row */
  private slot = 0;
  private confirm: { text: string; yes: () => void } | null = null;
  private padMode = false;
  private padPrev: boolean[] = [];
  private repeat = 0;
  private lastDir = '';
  private open = false;
  private swallow = false;

  constructor(private input: Input, private host: PauseHost) {
    this.el.innerHTML = `
      <div class="pm-top"><div class="pm-title">HEATWAVE</div><div class="pm-page">Pause</div></div>
      <div class="pm-tabs"></div>
      <div class="pm-body"><div class="pm-list"></div><div class="pm-desc"></div></div>
      <div class="pm-help"></div>
      <div class="pm-confirm hidden"></div>`;
    this.el.addEventListener('mousemove', () => { if (this.padMode) { this.padMode = false; this.renderHelp(); } });
    this.el.querySelector('.pm-tabs')!.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-tab]') as HTMLElement | null;
      if (t) this.setTab(t.dataset.tab as TabId);
      const s = (e.target as HTMLElement).closest('[data-step]') as HTMLElement | null;
      if (s) this.stepTab(+s.dataset.step!);
    });
    const list = this.el.querySelector('.pm-list') as HTMLElement;
    list.addEventListener('mouseover', (e) => {
      const r = (e.target as HTMLElement).closest('[data-i]') as HTMLElement | null;
      if (r && +r.dataset.i! !== this.sel && !this.capture) { this.sel = +r.dataset.i!; this.mark(); }
    });
    list.addEventListener('click', (e) => {
      if (this.capture) return;
      if (this.swallow) { this.swallow = false; return; }
      const t = e.target as HTMLElement;
      const r = t.closest('[data-i]') as HTMLElement | null;
      if (!r) return;
      this.sel = +r.dataset.i!;
      const arrow = t.closest('[data-d]') as HTMLElement | null;
      const bar = t.closest('.pm-bar') as HTMLElement | null;
      const slotEl = t.closest('[data-slot]') as HTMLElement | null;
      if (arrow) this.change(+arrow.dataset.d!);
      else if (bar) this.barClick(bar, e as MouseEvent);
      else if (slotEl) { this.slot = +slotEl.dataset.slot!; this.activate(); }
      else this.activate();
    });
    list.addEventListener('contextmenu', (e) => {
      // right click on a binding clears it
      const slotEl = (e.target as HTMLElement).closest('[data-slot]') as HTMLElement | null;
      const r = (e.target as HTMLElement).closest('[data-i]') as HTMLElement | null;
      if (!slotEl || !r) return;
      e.preventDefault();
      const row = this.rows[+r.dataset.i!];
      if (row.kind === 'bind') bind(row.id, +slotEl.dataset.slot!, '');
      this.render();
    });
    this.el.querySelector('.pm-help')!.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (a) this.command(a.dataset.act!);
    });
    this.el.querySelector('.pm-confirm')!.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-c]') as HTMLElement | null;
      if (a) this.answer(a.dataset.c === 'yes');
    });
    // binding capture takes the raw event so any key or mouse button can be bound
    addEventListener('keydown', (e) => {
      if (!this.capture) return;
      e.preventDefault(); e.stopPropagation();
      if (e.code === 'Escape') { this.capture = null; this.render(); return; }
      if (e.code === 'Backspace' || e.code === 'Delete') { bind(this.capture.id, this.capture.slot, ''); this.capture = null; this.render(); return; }
      if (RESERVED.includes(e.code)) return;
      this.finishCapture(e.code);
    }, true);
    addEventListener('mousedown', (e) => {
      if (!this.capture) return;
      e.preventDefault(); e.stopPropagation();
      this.swallow = e.button === 0; // the click that follows this press must not start another capture
      this.finishCapture(`Mouse${e.button}`);
    }, true);
    settings.onChange(() => { if (this.open && !this.capture) this.render(); });
    this.build();
    this.render();
  }

  show(on: boolean) {
    this.open = on;
    this.el.classList.toggle('hidden', !on);
    if (on) {
      this.capture = null; this.confirm = null;
      this.padMode = !!this.input.gamepad;
      this.padPrev = (this.input.gamepad?.buttons ?? []).map((b) => b.pressed); // ignore the Start press that opened it
      this.build();
      this.render();
    }
  }

  private finishCapture(code: string) {
    const c = this.capture!;
    this.capture = null;
    bind(c.id, c.slot, code);
    this.render();
  }

  // ---------- rows ----------
  private build() {
    const rows: Row[] = [];
    if (this.tab === 'game') {
      rows.push({ kind: 'act', id: 'resume', label: 'Resume', desc: 'Back to the game.' });
      rows.push({ kind: 'act', id: 'map', label: 'Map', desc: 'Open the full map to browse places and set a GPS route.' });
      rows.push({ kind: 'act', id: 'resetCar', label: 'Reset vehicle', desc: 'Put your car (or you, on foot) back on the nearest road, facing the way you were going.' });
      rows.push({ kind: 'head', label: 'Developer' });
      rows.push({ kind: 'act', id: 'perf', label: 'Performance overlay', desc: 'Live frame times, draw calls, triangles and what the world is simulating (F3).', value: () => (this.host.perfOn() ? 'On' : 'Off') });
      rows.push({ kind: 'act', id: 'bench', label: 'Run benchmark', desc: 'Reloads the game and drives a fixed route on every quality preset, then shows measured frame times (F4). Your own settings are not used during the run and are kept.' });
      rows.push({ kind: 'head', label: 'Settings' });
      rows.push({ kind: 'act', id: 'resetAll', label: 'Reset all settings', desc: 'Every graphics, display, audio, control, key binding and gameplay setting back to its default.' });
    } else {
      let group = '';
      for (const d of SETTINGS) {
        if (d.tab !== this.tab) continue;
        if (d.group !== group) { group = d.group; rows.push({ kind: 'head', label: group }); }
        rows.push({ kind: 'set', def: d });
      }
      if (this.tab === 'controls') {
        let g = '';
        for (const a of ACTIONS) {
          if (a.group !== g) { g = a.group; rows.push({ kind: 'head', label: `Keys · ${g}` }); }
          rows.push({ kind: 'bind', id: a.id, label: a.label });
        }
        rows.push({ kind: 'head', label: 'Mouse and keyboard (fixed)' });
        for (const [k, v] of MOUSE_REF) rows.push({ kind: 'info', label: k, value: v, desc: 'Menu and tool keys cannot be rebound, so you can always get back to this screen.' });
        rows.push({ kind: 'head', label: 'Gamepad layout' });
        for (const [k, v] of PAD_REF) rows.push({ kind: 'info', label: k, value: v, desc: 'Standard layout for Xbox-style controllers; PlayStation pads map the same buttons by position. Sensitivity, dead zone, steering response and vibration are adjustable above.' });
      }
      rows.push({ kind: 'act', id: 'resetTab', label: `Reset ${TABS.find((t) => t.id === this.tab)!.label.toLowerCase()} to defaults`, desc: this.tab === 'controls' ? 'Sensitivity, gamepad, assists and every key binding back to their defaults.' : 'Every option on this page back to its default.' });
    }
    this.rows = rows;
    if (!this.focusable(this.sel)) this.sel = this.next(-1, 1);
  }

  private focusable(i: number) { return i >= 0 && i < this.rows.length && this.rows[i].kind !== 'head'; }
  private next(from: number, d: number) {
    for (let i = from + d; i >= 0 && i < this.rows.length; i += d) if (this.focusable(i)) return i;
    return from < 0 ? 0 : from;
  }

  // ---------- values ----------
  private text(d: SettingDef, v: Value) {
    if (d.kind === 'toggle') return v ? 'On' : 'Off';
    if (d.kind === 'slider') return d.fmt ? d.fmt(+v) : String(v);
    return d.options?.find((o) => o.v === v)?.label ?? String(v);
  }

  private change(dir: number) {
    const r = this.rows[this.sel];
    if (!r) return;
    if (r.kind === 'bind') { this.slot = Math.max(0, Math.min(1, this.slot + dir)); this.mark(); return; }
    if (r.kind === 'act' && r.id === 'perf') { this.host.perf(); this.render(); return; }
    if (r.kind !== 'set') return;
    const d = r.def, v = settings.get(d.id);
    if (d.kind === 'toggle') settings.set(d.id, !v);
    else if (d.kind === 'slider') {
      const n = Math.round((Math.min(d.max!, Math.max(d.min!, +v + dir * d.step!))) * 1000) / 1000;
      settings.set(d.id, n);
    } else {
      const o = d.options!;
      let i = o.findIndex((x) => x.v === v);
      // the Custom preset is a state, not a choice: skip it when cycling
      do { i = (i + dir + o.length) % o.length; } while (d.id === 'gfx.preset' && o[i].v === 'custom');
      settings.set(d.id, o[i].v);
    }
    this.render();
  }

  private barClick(bar: HTMLElement, e: MouseEvent) {
    const r = this.rows[this.sel];
    if (r.kind !== 'set' || r.def.kind !== 'slider') return;
    const d = r.def, b = bar.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width));
    const v = d.min! + Math.round((f * (d.max! - d.min!)) / d.step!) * d.step!;
    settings.set(d.id, Math.round(v * 1000) / 1000);
    this.render();
  }

  /** Enter / A / click on the focused row */
  private activate() {
    const r = this.rows[this.sel];
    if (!r) return;
    if (r.kind === 'set') { if (r.def.kind !== 'slider') this.change(1); return; }
    if (r.kind === 'bind') { this.capture = { id: r.id, slot: this.slot }; this.render(); return; }
    if (r.kind !== 'act') return;
    switch (r.id) {
      case 'resume': this.host.resume(); break;
      case 'map': this.host.map(); break;
      case 'resetCar': this.host.resetCar(); break;
      case 'perf': this.host.perf(); this.render(); break;
      case 'bench': this.ask('Run the benchmark? The game reloads and drives a fixed route on every preset (about 2 minutes).', () => this.host.bench()); break;
      case 'resetAll': this.ask('Reset every setting and key binding to its default?', () => settings.reset()); break;
      case 'resetTab': this.resetTab(); break;
    }
  }

  private resetTab() {
    if (this.tab === 'game') return;
    const label = TABS.find((t) => t.id === this.tab)!.label;
    this.ask(`Reset ${label} settings to their defaults?`, () => settings.reset(this.tab));
  }

  private ask(text: string, yes: () => void) { this.confirm = { text, yes }; this.renderConfirm(); }
  private answer(ok: boolean) {
    const c = this.confirm;
    this.confirm = null;
    this.renderConfirm();
    if (ok && c) c.yes();
    this.build(); this.render();
  }

  private setTab(t: TabId) {
    if (t === this.tab) return;
    this.tab = t; this.sel = 0; this.slot = 0;
    this.build();
    this.render();
    (this.el.querySelector('.pm-list') as HTMLElement).scrollTop = 0;
  }
  private stepTab(d: number) {
    const i = TABS.findIndex((t) => t.id === this.tab);
    this.setTab(TABS[(i + d + TABS.length) % TABS.length].id);
  }

  private command(a: string) {
    if (a === 'back') this.back();
    else if (a === 'reset') this.resetTab();
    else if (a === 'tabL') this.stepTab(-1);
    else if (a === 'tabR') this.stepTab(1);
  }

  /** Esc / B: cancel what is open, else close the menu */
  private back() {
    if (this.confirm) return this.answer(false);
    this.host.resume();
  }

  // ---------- per-frame input ----------
  /** keyboard and gamepad for this frame; returns true when the menu should close */
  keys(dt: number): boolean {
    const inp = this.input;
    if (this.capture) return false;
    const hit = (...c: string[]) => c.some((k) => inp.hit(k));
    const gp = inp.gamepad;
    const b = (gp?.buttons ?? []).map((x) => x.pressed);
    const prev = this.padPrev;
    const ph = (i: number) => !!b[i] && !prev[i];
    this.padPrev = b;
    if (gp && b.some(Boolean)) { if (!this.padMode) { this.padMode = true; this.renderHelp(); } }
    if (inp.pressed.size && this.padMode && !hit('Mouse0')) { this.padMode = false; this.renderHelp(); }

    if (this.confirm) {
      if (hit('Enter', 'Space', 'KeyY') || ph(0)) this.answer(true);
      else if (hit('Escape', 'Backspace', 'KeyN') || ph(1)) this.answer(false);
      return false;
    }
    if (hit('Escape') || ph(1) || ph(9)) { this.back(); return false; }
    if (hit('KeyQ', 'PageUp') || ph(4)) this.stepTab(-1);
    if (hit('KeyE', 'PageDown') || ph(5)) this.stepTab(1);
    if (hit('KeyR') || ph(3)) this.resetTab();
    if (hit('Enter', 'Space') || ph(0)) this.activate();
    const r = this.rows[this.sel];
    if (r?.kind === 'bind' && hit('Backspace', 'Delete')) { bind(r.id, this.slot, ''); this.render(); }

    // held directions repeat: d-pad, left stick, arrows and WASD
    const ax = gp?.axes[0] ?? 0, ay = gp?.axes[1] ?? 0;
    const dir = inp.down('ArrowUp', 'KeyW') || b[12] || ay < -0.6 ? 'u'
      : inp.down('ArrowDown', 'KeyS') || b[13] || ay > 0.6 ? 'd'
      : inp.down('ArrowLeft', 'KeyA') || b[14] || ax < -0.6 ? 'l'
      : inp.down('ArrowRight', 'KeyD') || b[15] || ax > 0.6 ? 'r' : '';
    if (dir !== this.lastDir) { this.repeat = 0.38; this.lastDir = dir; if (dir) this.move(dir); }
    else if (dir) { this.repeat -= dt; if (this.repeat <= 0) { this.repeat = dir === 'l' || dir === 'r' ? 0.07 : 0.09; this.move(dir); } }
    return false;
  }

  private move(dir: string) {
    if (dir === 'u' || dir === 'd') {
      const n = this.next(this.sel, dir === 'u' ? -1 : 1);
      if (n !== this.sel) { this.sel = n; this.mark(true); }
    } else this.change(dir === 'l' ? -1 : 1);
  }

  // ---------- rendering ----------
  private render() {
    const tabs = this.el.querySelector('.pm-tabs') as HTMLElement;
    tabs.innerHTML = `<span class="pm-tk" data-step="-1">${this.padMode ? padGlyph('LB') : '<kbd>Q</kbd>'}</span>` +
      TABS.map((t) => `<button data-tab="${t.id}" class="${t.id === this.tab ? 'on' : ''}">${t.label}</button>`).join('') +
      `<span class="pm-tk" data-step="1">${this.padMode ? padGlyph('RB') : '<kbd>E</kbd>'}</span>`;
    const list = this.el.querySelector('.pm-list') as HTMLElement;
    list.innerHTML = this.rows.map((r, i) => this.rowHtml(r, i)).join('');
    this.mark();
    this.renderHelp();
    this.renderConfirm();
  }

  private rowHtml(r: Row, i: number) {
    if (r.kind === 'head') return `<div class="pm-head">${r.label}</div>`;
    if (r.kind === 'info') return `<div class="pm-row pm-info" data-i="${i}"><span class="pm-l">${r.label}</span><span class="pm-v">${r.value}</span></div>`;
    if (r.kind === 'act') {
      const v = r.value ? `<span class="pm-v"><i data-d="-1">‹</i><b>${r.value()}</b><i data-d="1">›</i></span>` : '';
      return `<div class="pm-row pm-act${r.id === 'resetTab' || r.id === 'resetAll' ? ' pm-reset' : ''}" data-i="${i}"><span class="pm-l">${r.label}</span>${v}</div>`;
    }
    if (r.kind === 'bind') {
      const k = keysOf(r.id);
      const slot = (s: number) => {
        const cap = this.capture && this.capture.id === r.id && this.capture.slot === s;
        const code = k[s] ?? '';
        const clash = code && conflicts(r.id, code).length ? ' pm-clash' : '';
        return `<span class="pm-key${cap ? ' pm-cap' : ''}${clash}" data-slot="${s}">${cap ? 'Press a key…' : keyLabel(code)}</span>`;
      };
      return `<div class="pm-row pm-bind${isDefault(r.id) ? '' : ' pm-changed'}" data-i="${i}"><span class="pm-l">${r.label}</span><span class="pm-keys">${slot(0)}${slot(1)}</span></div>`;
    }
    const d = r.def, v = settings.get(d.id);
    const changed = v !== d.def && !(d.preset && settings.get('gfx.preset') !== 'custom') ? ' pm-changed' : '';
    if (d.kind === 'slider') {
      const f = (+v - d.min!) / (d.max! - d.min!);
      const n = Math.min(20, Math.round((d.max! - d.min!) / d.step!));
      const segs = Array.from({ length: n }, (_, k) => `<i class="${(k + 0.5) / n <= f + 1e-6 ? 'on' : ''}"></i>`).join('');
      return `<div class="pm-row${changed}" data-i="${i}"><span class="pm-l">${d.label}</span><span class="pm-v pm-sl"><i data-d="-1">‹</i><span class="pm-bar">${segs}</span><b>${this.text(d, v)}</b><i data-d="1">›</i></span></div>`;
    }
    return `<div class="pm-row${changed}" data-i="${i}"><span class="pm-l">${d.label}</span><span class="pm-v"><i data-d="-1">‹</i><b>${this.text(d, v)}</b><i data-d="1">›</i></span></div>`;
  }

  /** selection highlight and the description panel */
  private mark(scroll = false) {
    const list = this.el.querySelector('.pm-list') as HTMLElement;
    list.querySelectorAll('.pm-row').forEach((e) => {
      const on = +(e as HTMLElement).dataset.i! === this.sel;
      e.classList.toggle('on', on);
      e.querySelectorAll('.pm-key').forEach((k) => k.classList.toggle('slot', on && +(k as HTMLElement).dataset.slot! === this.slot));
      if (on && scroll) (e as HTMLElement).scrollIntoView({ block: 'nearest' });
    });
    this.renderDesc();
  }

  private renderDesc() {
    const el = this.el.querySelector('.pm-desc') as HTMLElement;
    const r = this.rows[this.sel];
    if (!r || r.kind === 'head') { el.innerHTML = ''; return; }
    let title = '', body = '', extra = '';
    if (r.kind === 'set') {
      const d = r.def;
      title = d.label; body = d.desc;
      const def = d.preset ? undefined : this.text(d, d.def);
      if (def !== undefined) extra += `<div class="pm-def">Default · <b>${def}</b></div>`;
      if (d.id === 'gfx.scale' || d.id === 'gfx.preset') extra += `<div class="pm-def">Rendering at · <b>${this.host.internalRes()}</b></div>`;
      if (d.id === 'gfx.preset' && settings.get('gfx.preset') === 'custom') extra += `<div class="pm-note">You have changed individual options. Pick a preset to reset them all.</div>`;
      if (d.preset && settings.get('gfx.preset') !== 'custom') extra += `<div class="pm-def">Set by the <b>${this.text(DEF.get('gfx.preset')!, settings.get('gfx.preset'))}</b> preset</div>`;
      if (d.id === 'disp.fullscreen' && !document.fullscreenEnabled) extra += `<div class="pm-note">This browser or frame does not allow fullscreen.</div>`;
    } else if (r.kind === 'bind') {
      title = r.label;
      const a = ACTIONS.find((x) => x.id === r.id)!;
      body = this.capture ? 'Press the key or mouse button to use. Esc cancels, Backspace clears the slot.'
        : `${this.padMode ? 'Press A' : 'Press Enter or click'} to change the ${this.slot ? 'secondary' : 'primary'} key. ←/→ pick a slot; Backspace or right-click clears it.`;
      extra += `<div class="pm-def">Default · <b>${a.keys.map(keyLabel).join(' / ')}</b></div>`;
      const used = keysOf(r.id).filter(Boolean).flatMap((c) => conflicts(r.id, c).map((o) => `${keyLabel(c)} is also <b>${o.label}</b>`));
      if (used.length) extra += `<div class="pm-note">${used.join('<br>')}</div>`;
    } else if (r.kind === 'act') { title = r.label; body = r.desc; }
    else { title = r.label; body = r.desc; }
    el.innerHTML = `<div class="pm-dt">${title}</div><p>${body}</p>${extra}`;
  }

  private renderHelp() {
    const el = this.el.querySelector('.pm-help') as HTMLElement;
    const p = this.padMode;
    const k = (pad: string, key: string, label: string, act?: string) =>
      `<span${act ? ` class="pm-hint-act" data-act="${act}"` : ''}>${p ? (PAD.includes(pad) ? padGlyph(pad) : `<span class="pm-pad">${pad}</span>`) : `<kbd>${key}</kbd>`} ${label}</span>`;
    el.innerHTML = [
      k('A', 'Enter', 'Select'),
      k('✥', '←→', 'Change'),
      this.tab !== 'game' ? k('Y', 'R', 'Reset page', 'reset') : '',
      k('B', 'Esc', 'Back', 'back'),
    ].join('');
  }

  private renderConfirm() {
    const el = this.el.querySelector('.pm-confirm') as HTMLElement;
    el.classList.toggle('hidden', !this.confirm);
    if (!this.confirm) return;
    const p = this.padMode;
    el.innerHTML = `<div class="pm-cbox"><div class="pm-dt">Are you sure?</div><p>${this.confirm.text}</p>
      <div class="pm-cacts"><button data-c="yes">${p ? padGlyph('A') : '<kbd>Enter</kbd>'} Confirm</button><button data-c="no">${p ? padGlyph('B') : '<kbd>Esc</kbd>'} Cancel</button></div></div>`;
  }
}
