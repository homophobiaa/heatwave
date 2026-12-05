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

  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.gamepad = null;
    for (const p of pads) if (p && p.connected) { this.gamepad = p; break; }
  }

  drive() {
    let throttle = this.down('KeyW', 'ArrowUp') ? 1 : 0;
    let brake = this.down('KeyS', 'ArrowDown') ? 1 : 0;
    let steer = (this.down('KeyA', 'ArrowLeft') ? 1 : 0) - (this.down('KeyD', 'ArrowRight') ? 1 : 0);
    let handbrake = this.down('Space');
    const gp = this.gamepad;
    if (gp) {
      const rt = gp.buttons[7]?.value ?? 0, lt = gp.buttons[6]?.value ?? 0;
      const sx = gp.axes[0] ?? 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (Math.abs(sx) > 0.12) steer = -Math.sign(sx) * Math.pow((Math.abs(sx) - 0.12) / 0.88, 1.4);
      if (gp.buttons[0]?.pressed || gp.buttons[5]?.pressed) handbrake = true;
      if (rt > 0.05 || lt > 0.05 || Math.abs(sx) > 0.2) this.lastInputTime = performance.now();
    }
    return { throttle, brake, steer, handbrake };
  }

  gamepadLook() {
    const gp = this.gamepad;
    if (!gp) return { x: 0, y: 0 };
    const x = gp.axes[2] ?? 0, y = gp.axes[3] ?? 0;
    return { x: Math.abs(x) > 0.15 ? x : 0, y: Math.abs(y) > 0.15 ? y : 0 };
  }

  endFrame() {
    this.pressed.clear();
    this.mouseDX = this.mouseDY = 0;
    this.wheel = 0;
  }
}
