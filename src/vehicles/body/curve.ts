/**
 * A smooth curve through [position, value] knots that never overshoots between them
 * (monotone cubic, Fritsch-Carlson). Outside the knots it holds the end values.
 * Used for car profiles authored from side and plan views.
 */
export type Knots = [number, number][];

export class Curve {
  private x: number[];
  private y: number[];
  private m: number[];

  constructor(knots: Knots | number) {
    const k = typeof knots === 'number' ? [[0, knots], [1, knots]] as Knots : [...knots].sort((a, b) => a[0] - b[0]);
    this.x = k.map((p) => p[0]);
    this.y = k.map((p) => p[1]);
    const n = k.length;
    const d: number[] = [];
    for (let i = 0; i < n - 1; i++) d.push((this.y[i + 1] - this.y[i]) / Math.max(1e-6, this.x[i + 1] - this.x[i]));
    const m: number[] = new Array(n).fill(0);
    if (n > 1) {
      m[0] = d[0]; m[n - 1] = d[n - 2];
      for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
      for (let i = 0; i < n - 1; i++) {
        if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
        const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
        if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
      }
    }
    this.m = m;
  }

  at(z: number) {
    const x = this.x, n = x.length;
    if (n === 1 || z <= x[0]) return this.y[0];
    if (z >= x[n - 1]) return this.y[n - 1];
    let i = 0;
    while (i < n - 2 && z > x[i + 1]) i++;
    const h = x[i + 1] - x[i], t = (z - x[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * this.y[i] + (t3 - 2 * t2 + t) * h * this.m[i] + (-2 * t3 + 3 * t2) * this.y[i + 1] + (t3 - t2) * h * this.m[i + 1];
  }
}

export const curve = (k: Knots | number) => new Curve(k);
