import type { PanelName } from '../vehicles/body/panels';

/** what the menu needs from the game: the driven car's panels and lights */
export interface VehicleMenuHost {
  /** make and model of the driven car */
  carName(): string;
  /** the car's opening panels and whether each is (going) open */
  panels(): { name: PanelName; open: boolean }[];
  setPanel(name: PanelName, open: boolean): void;
  lights(): boolean;
  setLights(on: boolean): void;
}

interface Row { label: string; value: () => string; on: () => boolean; act: () => void; dim?: boolean }

const LABEL: Record<PanelName, string> = { doorR: 'Driver door', doorL: 'Passenger door', doorR2: 'Rear door, left', doorL2: 'Rear door, right', hood: 'Bonnet', trunk: 'Boot', trunkR: 'Cargo door, left', trunkL: 'Cargo door, right' };
const ORDER: PanelName[] = ['doorR', 'doorL', 'doorR2', 'doorL2', 'hood', 'trunk', 'trunkR', 'trunkL'];

/**
 * The vehicle interaction menu: a small list in the corner of the screen, opened from the driver's
 * seat, that works the car's doors, bonnet, boot and lights while the game carries on. Up and down
 * pick a row, left, right or Enter switch it; driving stays on the letter keys meanwhile.
 */
export class VehicleMenu {
  /** keys the open menu takes from the driving controls */
  static readonly KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'NumpadEnter', 'Backspace'];
  open = false;
  private el = document.createElement('div');
  private sel = 0;
  private rows: Row[] = [];

  constructor(private host: VehicleMenuHost) {
    this.el.id = 'carmenu';
    this.el.className = 'hidden';
    document.body.appendChild(this.el);
  }

  toggle(on = !this.open) {
    if (on === this.open) return;
    this.open = on;
    if (on) { this.sel = 0; this.build(); this.render(); }
    this.el.classList.toggle('hidden', !on);
    // restart the slide-in each time it opens
    if (on) { this.el.classList.remove('in'); void this.el.offsetWidth; this.el.classList.add('in'); }
  }

  private build() {
    const H = this.host, ps = H.panels();
    const has = (n: PanelName) => ps.some((p) => p.name === n);
    const isOpen = (n: PanelName) => !!H.panels().find((p) => p.name === n)?.open;
    this.rows = [];
    for (const n of ORDER) {
      if (!has(n)) continue;
      this.rows.push({ label: LABEL[n], on: () => isOpen(n), value: () => (isOpen(n) ? 'Open' : 'Closed'), act: () => H.setPanel(n, !isOpen(n)) });
    }
    if (ps.length > 1) {
      const any = () => H.panels().some((p) => p.open);
      this.rows.push({ label: 'Everything', on: any, value: () => (any() ? 'Close all' : 'Open all'), act: () => { const o = !any(); for (const p of H.panels()) H.setPanel(p.name, o); } });
    }
    if (!ps.length) this.rows.push({ label: 'Doors, bonnet and boot', on: () => false, value: () => 'Sealed on this car', act: () => {}, dim: true });
    this.rows.push({ label: 'Headlights', on: () => H.lights(), value: () => (H.lights() ? 'On' : 'Auto'), act: () => H.setLights(!H.lights()) });
  }

  /** menu keys for this frame; returns true while the menu has the arrow keys */
  keys(hit: (...codes: string[]) => boolean) {
    if (!this.open) return false;
    const n = this.rows.length;
    if (hit('ArrowUp')) { this.sel = (this.sel + n - 1) % n; this.render(); }
    if (hit('ArrowDown')) { this.sel = (this.sel + 1) % n; this.render(); }
    if (hit('Enter', 'NumpadEnter', 'ArrowLeft', 'ArrowRight')) { this.rows[this.sel].act(); this.render(); }
    if (hit('Backspace')) this.toggle(false);
    return this.open;
  }

  /** keep the shown states current (panels can be shut by the game, lights by their own key) */
  refresh() { if (this.open) this.render(); }

  private last = '';
  private render() {
    const rows = this.rows.map((r, i) => {
      const cls = `cm-row${i === this.sel ? ' sel' : ''}${r.dim ? ' dim' : ''}${r.on() ? ' on' : ''}`;
      return `<div class="${cls}"><span>${r.label}</span><span class="cm-val"><b>‹</b>${r.value()}<b>›</b></span></div>`;
    }).join('');
    const html =
      `<div class="cm-head"><div class="cm-title">Vehicle</div><div class="cm-car">${this.host.carName()}</div></div>` +
      `<div class="cm-bar"><span>Interaction menu</span><span>${this.sel + 1} / ${this.rows.length}</span></div>` +
      `<div class="cm-list">${rows}</div>` +
      `<div class="cm-help"><kbd>↑</kbd><kbd>↓</kbd> select <kbd>Enter</kbd> switch <kbd>⌫</kbd> close</div>`;
    if (html === this.last) return;
    this.last = html;
    this.el.innerHTML = html;
  }
}
