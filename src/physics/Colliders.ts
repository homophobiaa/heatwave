/**
 * Static 2.5D collision world: oriented boxes and circles with a vertical extent,
 * stored in a uniform grid. The car is tested as an oriented box.
 */
export interface BoxCol { type: 0; x: number; z: number; hx: number; hz: number; ang: number; c: number; s: number; y0: number; y1: number; tag: string; id: number }
export interface CircleCol { type: 1; x: number; z: number; r: number; y0: number; y1: number; tag: string; id: number }
export type Col = BoxCol | CircleCol;

export interface Contact { nx: number; nz: number; depth: number; px: number; pz: number; tag: string }

const CELL = 24;

export class StaticColliders {
  private grid = new Map<number, Col[]>();
  all: Col[] = [];
  private stamp = 0;
  private marks = new Map<number, number>();

  private key(cx: number, cz: number) {
    return (cx + 2000) * 8192 + (cz + 2000);
  }
  private insert(c: Col, minx: number, maxx: number, minz: number, maxz: number) {
    for (let cx = Math.floor(minx / CELL); cx <= Math.floor(maxx / CELL); cx++)
      for (let cz = Math.floor(minz / CELL); cz <= Math.floor(maxz / CELL); cz++) {
        const k = this.key(cx, cz);
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(c);
      }
  }
  /** ang: rotation about Y (local +z = (sin ang, cos ang)) */
  addBox(x: number, z: number, hx: number, hz: number, ang: number, y0: number, y1: number, tag = 'building') {
    const c = Math.cos(ang), s = Math.sin(ang);
    const col: BoxCol = { type: 0, x, z, hx, hz, ang, c, s, y0, y1, tag, id: this.all.length };
    this.all.push(col);
    const ex = Math.abs(c) * hx + Math.abs(s) * hz;
    const ez = Math.abs(s) * hx + Math.abs(c) * hz;
    this.insert(col, x - ex, x + ex, z - ez, z + ez);
    return col;
  }
  addCircle(x: number, z: number, r: number, y0: number, y1: number, tag = 'pole') {
    const col: CircleCol = { type: 1, x, z, r, y0, y1, tag, id: this.all.length };
    this.all.push(col);
    this.insert(col, x - r, x + r, z - r, z + r);
    return col;
  }

  /** move a box (a car that was pushed): re-filed in the grid cells it now covers */
  move(col: BoxCol, x: number, z: number, ang: number, y0: number, y1: number) {
    const ext = (b: BoxCol) => {
      const ex = Math.abs(b.c) * b.hx + Math.abs(b.s) * b.hz, ez = Math.abs(b.s) * b.hx + Math.abs(b.c) * b.hz;
      return [b.x - ex, b.x + ex, b.z - ez, b.z + ez];
    };
    const [a0, a1, b0, b1] = ext(col);
    for (let cx = Math.floor(a0 / CELL); cx <= Math.floor(a1 / CELL); cx++)
      for (let cz = Math.floor(b0 / CELL); cz <= Math.floor(b1 / CELL); cz++) {
        const a = this.grid.get(this.key(cx, cz));
        const i = a ? a.indexOf(col) : -1;
        if (i >= 0) a!.splice(i, 1);
      }
    col.x = x; col.z = z; col.ang = ang; col.c = Math.cos(ang); col.s = Math.sin(ang); col.y0 = y0; col.y1 = y1;
    const [n0, n1, m0, m1] = ext(col);
    this.insert(col, n0, n1, m0, m1);
  }

  /** permanently disable a collider (e.g. a parked car that got driven away) */
  disable(c: Col) { c.y0 = 1e9; c.y1 = -1e9; }

  query(minx: number, maxx: number, minz: number, maxz: number, out: Col[] = []) {
    out.length = 0;
    this.stamp++;
    for (let cx = Math.floor(minx / CELL); cx <= Math.floor(maxx / CELL); cx++)
      for (let cz = Math.floor(minz / CELL); cz <= Math.floor(maxz / CELL); cz++) {
        const a = this.grid.get(this.key(cx, cz));
        if (!a) continue;
        for (const c of a) {
          if (this.marks.get(c.id) === this.stamp) continue;
          this.marks.set(c.id, this.stamp);
          out.push(c);
        }
      }
    return out;
  }

  private tmp: Col[] = [];
  /** collide an oriented box (car) against the world */
  collideBox(x: number, z: number, hx: number, hz: number, ang: number, y0: number, y1: number, out: Contact[], skipTag?: string) {
    out.length = 0;
    const r = Math.hypot(hx, hz);
    const cands = this.query(x - r, x + r, z - r, z + r, this.tmp);
    const c = Math.cos(ang), s = Math.sin(ang);
    // car axes: local x = (c, -s), local z = (s, c)
    const ax = [c, -s], az = [s, c];
    for (const col of cands) {
      if (col.y1 < y0 || col.y0 > y1 || col.tag === skipTag) continue;
      if (col.type === 1) {
        // circle vs OBB: closest point on box to circle centre
        const dx = col.x - x, dz = col.z - z;
        const lx = dx * ax[0] + dz * ax[1];
        const lz = dx * az[0] + dz * az[1];
        const qx = Math.max(-hx, Math.min(hx, lx)), qz = Math.max(-hz, Math.min(hz, lz));
        const px = x + ax[0] * qx + az[0] * qz, pz = z + ax[1] * qx + az[1] * qz;
        let ex = px - col.x, ez = pz - col.z;
        let d = Math.hypot(ex, ez);
        if (d >= col.r) continue;
        if (d < 1e-4) { ex = x - col.x; ez = z - col.z; d = Math.hypot(ex, ez) || 1; out.push({ nx: ex / d, nz: ez / d, depth: col.r, px, pz, tag: col.tag }); continue; }
        out.push({ nx: ex / d, nz: ez / d, depth: col.r - d, px, pz, tag: col.tag });
      } else {
        // SAT between two OBBs
        const bx = [col.c, -col.s], bz = [col.s, col.c];
        const axes = [ax, az, bx, bz];
        let minD = 1e9, nX = 0, nZ = 0;
        const dx = x - col.x, dz = z - col.z;
        let sep = false;
        for (const a of axes) {
          const pa = hx * Math.abs(ax[0] * a[0] + ax[1] * a[1]) + hz * Math.abs(az[0] * a[0] + az[1] * a[1]);
          const pb = col.hx * Math.abs(bx[0] * a[0] + bx[1] * a[1]) + col.hz * Math.abs(bz[0] * a[0] + bz[1] * a[1]);
          const dist = dx * a[0] + dz * a[1];
          const o = pa + pb - Math.abs(dist);
          if (o <= 0) { sep = true; break; }
          if (o < minD) { minD = o; const sg = dist >= 0 ? 1 : -1; nX = a[0] * sg; nZ = a[1] * sg; }
        }
        if (sep) continue;
        // contact point: car corner deepest along -n
        let best = 1e9, cpx = x, cpz = z;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const px = x + ax[0] * hx * sx + az[0] * hz * sz;
          const pz = z + ax[1] * hx * sx + az[1] * hz * sz;
          const d = px * nX + pz * nZ;
          if (d < best) { best = d; cpx = px; cpz = pz; }
        }
        out.push({ nx: nX, nz: nZ, depth: minD, px: cpx, pz: cpz, tag: col.tag });
      }
    }
    return out;
  }

  /** ray (2D with height) – returns hit fraction 0..1 or 1 if none */
  /** first hit (0..1 along the segment, 1 for none) of a ray padded by `pad` sideways and `padY` vertically (a sphere cast uses both) */
  raycast(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, pad = 0.3, padY = 0) {
    const cands = this.query(Math.min(x0, x1) - 2, Math.max(x0, x1) + 2, Math.min(z0, z1) - 2, Math.max(z0, z1) + 2, this.tmp);
    let best = 1;
    const dx = x1 - x0, dz = z1 - z0;
    for (const col of cands) {
      let t = 1;
      if (col.type === 0) {
        // into box local space
        const rx = x0 - col.x, rz = z0 - col.z;
        const lx0 = rx * col.c - rz * col.s, lz0 = rx * col.s + rz * col.c;
        const ldx = dx * col.c - dz * col.s, ldz = dx * col.s + dz * col.c;
        let tmin = 0, tmax = 1;
        const hx = col.hx + pad, hz = col.hz + pad;
        const slab = (o: number, d: number, h: number) => {
          if (Math.abs(d) < 1e-8) return o >= -h && o <= h;
          let t1 = (-h - o) / d, t2 = (h - o) / d;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          return tmin <= tmax;
        };
        if (!slab(lx0, ldx, hx) || !slab(lz0, ldz, hz)) continue;
        t = tmin;
      } else {
        const fx = x0 - col.x, fz = z0 - col.z;
        const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - (col.r + pad) ** 2;
        const disc = b * b - 4 * a * c;
        if (disc < 0 || a < 1e-8) continue;
        t = (-b - Math.sqrt(disc)) / (2 * a);
        if (t < 0 || t > 1) continue;
      }
      // padY: a sphere skimming over a wall top or under an overhang still touches it
      const y = y0 + (y1 - y0) * t;
      if (y < col.y0 - padY || y > col.y1 + padY) continue;
      if (t < best) best = t;
    }
    return best;
  }
}
