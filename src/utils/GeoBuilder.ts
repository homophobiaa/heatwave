import * as THREE from 'three';

type Extra = { size: number; data: number[]; cur: number[] };

/**
 * Accumulates triangles into one merged BufferGeometry with vertex colours,
 * uv (facade metres) and optional custom attributes.
 */
export class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  color: [number, number, number] = [1, 1, 1];
  extras: Record<string, Extra> = {};
  private vcount = 0;

  addAttr(name: string, size: number, def: number[]) {
    this.extras[name] = { size, data: [], cur: def.slice() };
  }
  set(name: string, v: number[]) {
    this.extras[name].cur = v;
  }
  setColor(c: number | THREE.Color, mul = 1) {
    const col = typeof c === 'number' ? new THREE.Color(c) : c;
    this.color = [col.r * mul, col.g * mul, col.b * mul];
  }

  /** optional frame for everything added next: a translation and a turn about Y (null to clear) */
  private fr: { x: number; y: number; z: number; c: number; s: number } | null = null;
  frame(x: number, y: number, z: number, ang: number) {
    this.fr = { x, y, z, c: Math.cos(ang), s: Math.sin(ang) };
  }
  clearFrame() {
    this.fr = null;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) {
    const f = this.fr;
    if (f) {
      const px = x, pnx = nx;
      x = f.x + px * f.c + z * f.s; z = f.z - px * f.s + z * f.c; y += f.y;
      nx = pnx * f.c + nz * f.s; nz = -pnx * f.s + nz * f.c;
    }
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(this.color[0], this.color[1], this.color[2]);
    for (const k in this.extras) {
      const e = this.extras[k];
      for (let i = 0; i < e.size; i++) e.data.push(e.cur[i]);
    }
    return this.vcount++;
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }
  quadIdx(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  /** quad from 4 corners (counter-clockwise seen from front), flat normal */
  quad(p: number[][], uvs?: number[][]) {
    const [a, b, c] = p;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i0 = this.vcount;
    for (let i = 0; i < 4; i++) {
      const q = p[i];
      const t = uvs ? uvs[i] : [0, 0];
      this.vert(q[0], q[1], q[2], nx, ny, nz, t[0], t[1]);
    }
    this.quadIdx(i0, i0 + 1, i0 + 2, i0 + 3);
  }

  /**
   * Oriented box. Side faces get facade UVs (u = metres along face, v = world height).
   * faces mask: [+x,-x,+z,-z,top,bottom]
   */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rotY = 0, faces = [1, 1, 1, 1, 1, 0], sideColor?: (face: number) => void) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const P = (x: number, y: number, z: number) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const y0 = cy - hy, y1 = cy + hy;
    // +x face
    if (faces[0]) { sideColor?.(0); this.quad([P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz)], [[0, y0], [sz, y0], [sz, y1], [0, y1]]); }
    if (faces[1]) { sideColor?.(1); this.quad([P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz)], [[0, y0], [sz, y0], [sz, y1], [0, y1]]); }
    if (faces[2]) { sideColor?.(2); this.quad([P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)], [[0, y0], [sx, y0], [sx, y1], [0, y1]]); }
    if (faces[3]) { sideColor?.(3); this.quad([P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz)], [[0, y0], [sx, y0], [sx, y1], [0, y1]]); }
    if (faces[4]) { sideColor?.(4); this.quad([P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz)]); }
    if (faces[5]) { sideColor?.(5); this.quad([P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz)]); }
  }

  /** vertical cylinder / prism */
  cylinder(cx: number, y0: number, cz: number, r: number, h: number, seg = 12, top = true, rTop = r, startAngle = 0, arc = Math.PI * 2) {
    const i0 = this.vcount;
    const full = arc >= Math.PI * 2 - 1e-4;
    const n = full ? seg : seg;
    for (let i = 0; i <= n; i++) {
      const a = startAngle + (arc * i) / n;
      const ca = Math.cos(a), sa = Math.sin(a);
      const u = r * arc * (i / n);
      this.vert(cx + ca * r, y0, cz + sa * r, ca, 0, sa, u, y0);
      this.vert(cx + ca * rTop, y0 + h, cz + sa * rTop, ca, 0, sa, u, y0 + h);
    }
    for (let i = 0; i < n; i++) {
      const a = i0 + i * 2;
      this.quadIdx(a, a + 1, a + 3, a + 2);
    }
    if (top) {
      const c = this.vert(cx, y0 + h, cz, 0, 1, 0, 0, 0);
      const r0 = this.vcount;
      for (let i = 0; i <= n; i++) {
        const a = startAngle + (arc * i) / n;
        this.vert(cx + Math.cos(a) * rTop, y0 + h, cz + Math.sin(a) * rTop, 0, 1, 0, 0, 0);
      }
      for (let i = 0; i < n; i++) this.tri(c, r0 + i + 1, r0 + i);
    }
  }

  /** merge an arbitrary three geometry with a transform */
  geometry(g: THREE.BufferGeometry, m: THREE.Matrix4) {
    const gi = g.index ? g : g;
    const p = gi.getAttribute('position');
    const n = gi.getAttribute('normal');
    const uv = gi.getAttribute('uv');
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const v = new THREE.Vector3(), nv = new THREE.Vector3();
    const base = this.vcount;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      if (n) nv.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); else nv.set(0, 1, 0);
      this.vert(v.x, v.y, v.z, nv.x, nv.y, nv.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    if (gi.index) {
      const ix = gi.index.array;
      for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]);
    } else {
      for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    }
  }

  get count() {
    return this.vcount;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    for (const k in this.extras) g.setAttribute(k, new THREE.Float32BufferAttribute(this.extras[k].data, this.extras[k].size));
    if (this.vcount > 65535) g.setIndex(new THREE.Uint32BufferAttribute(this.idx, 1));
    else g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
