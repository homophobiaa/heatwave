import { keysOf } from './Bindings';
import { settings } from '../core/Settings';

export class Input {
  keys = new Set<string>();
  pressed = new Set<string>(); // edge-triggered this frame
  mouseDX = 0; mouseDY = 0;
  pointerLocked = false;
  gamepad: Gamepad | null = null;
  lastInputTime = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const block = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'F3', 'F4'];
    window.addEventListener('keydown', (e) => {
      if (block.includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.lastInputTime = performance.now();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('visibilitychange', () => this.keys.clear());
    window.addEventListener('mousemove', (e) => {
      if (this.pointerLocked || e.buttons & 2) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
    });
    window.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += Math.sign(e.deltaY); }, { passive: false });
    // mouse buttons are tracked like keys: Mouse0 (left), Mouse2 (right)
    canvas.addEventListener('mousedown', (e) => {
      const code = `Mouse${e.button}`;
      if (e.button === 1) e.preventDefault(); // middle click (guard) must not start autoscroll
      if (!this.keys.has(code)) this.pressed.add(code);
      this.keys.add(code);
    });
    window.addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
  }

  /** accumulated wheel notches this frame (+ = down) */
  wheel = 0;

  requestLock() {
    if (!this.pointerLocked) this.canvas.requestPointerLock?.();
  }

  down(...codes: string[]) {
    return codes.some((c) => this.keys.has(c));
  }
  hit(code: string) {
    return this.pressed.has(code);
  }

  private bound = new Map<string, string[]>();
  private codes(id: string) {
    let c = this.bound.get(id);
    if (!c) { c = keysOf(id).filter(Boolean); this.bound.set(id, c); }
    return c;
  }
  /** keys an open in-game menu has taken: actions ignore them, so the arrows pick rows instead of steering */
  muted = new Set<string>();
  /** a rebindable action is held */
  act(id: string) { return this.codes(id).some((c) => this.keys.has(c) && !this.muted.has(c)); }
  /** a rebindable action was pressed this frame */
  actHit(id: string) { return this.codes(id).some((c) => this.pressed.has(c) && !this.muted.has(c)); }
  /** forget cached bindings after the player changes one */
  rebound() { this.bound.clear(); }

  /** camera look this frame from mouse and right stick, with the player's sensitivity and inversion */
  look() {
    const ms = settings.num('ctl.mouseSens'), ps = settings.num('ctl.padLook');
    const gl = this.gamepadLook();
    return {
      x: this.mouseDX * ms + gl.x * 14 * ps,
      y: this.mouseDY * ms * (settings.bool('ctl.invertMouse') ? -1 : 1) + gl.y * 10 * ps * (settings.bool('ctl.invertPad') ? -1 : 1),
    };
  }

  /** controller rumble, if the player allows it and the pad supports it */
  rumble(strong: number, weak: number, ms: number) {
    if (!settings.bool('ctl.vibration')) return;
    const act = (this.gamepad as any)?.vibrationActuator;
    act?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch?.(() => {});
  }

  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.gamepad = null;
    for (const p of pads) if (p && p.connected) { this.gamepad = p; break; }
  }

  drive() {
    let throttle = this.act('accelerate') ? 1 : 0;
    let brake = this.act('brake') ? 1 : 0;
    let steer = (this.act('steerLeft') ? 1 : 0) - (this.act('steerRight') ? 1 : 0);
    let handbrake = this.act('handbrake');
    const gp = this.gamepad;
    const dz = settings.num('ctl.deadzone'), curve = settings.num('ctl.steerCurve');
    if (gp) {
      const rt = gp.buttons[7]?.value ?? 0, lt = gp.buttons[6]?.value ?? 0;
      const sx = gp.axes[0] ?? 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (Math.abs(sx) > dz) steer = -Math.sign(sx) * Math.pow(Math.min(1, (Math.abs(sx) - dz) / (1 - dz)), curve);
      if (gp.buttons[0]?.pressed || gp.buttons[5]?.pressed) handbrake = true;
      if (rt > 0.05 || lt > 0.05 || Math.abs(sx) > 0.2) this.lastInputTime = performance.now();
    }
    return { throttle, brake, steer, handbrake };
  }

  gamepadLook() {
    const gp = this.gamepad;
    if (!gp) return { x: 0, y: 0 };
    const x = gp.axes[2] ?? 0, y = gp.axes[3] ?? 0;
    const dz = Math.max(0.08, settings.num('ctl.deadzone') + 0.03);
    const f = (v: number) => (Math.abs(v) > dz ? Math.sign(v) * (Math.abs(v) - dz) / (1 - dz) : 0);
    return { x: f(x), y: f(y) };
  }

  endFrame() {
    this.pressed.clear();
    this.mouseDX = this.mouseDY = 0;
    this.wheel = 0;
  }
}
