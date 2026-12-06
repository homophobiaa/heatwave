import { WORLD_HALF } from '../world/geo';
import type { BaseMap, Pt } from './WorldMap';
import { BLIPS, drawBlip } from './Blips';

/** Radar: the detailed base map drawn rotated around the player, with GPS route and waypoint blip */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  route: Pt[] | null = null;
  waypoint: Pt | null = null;

  constructor(private canvas: HTMLCanvasElement, private base: BaseMap) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(x: number, z: number, heading: number, camYaw: number, zoom: number) {
    const c = this.ctx, W = this.canvas.width, H = this.canvas.height;
    const k = this.base.scale;
    const ox = W / 2, oy = H * 0.62;
    c.fillStyle = '#2f6f8f';
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(ox, oy);
    c.rotate(camYaw + Math.PI);
    c.save();
    c.scale(zoom / k, zoom / k);
    c.translate(-(x + WORLD_HALF) * k, -(z + WORLD_HALF) * k);
    c.drawImage(this.base.canvas, 0, 0);
    c.restore();
    // GPS route in world metres around the player
    if (this.route && this.route.length > 1) {
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (const [w, col] of [[7, 'rgba(40,0,60,0.6)'], [4, '#c13bff']] as [number, string][]) {
        c.strokeStyle = col; c.lineWidth = w;
        c.beginPath();
        this.route.forEach((p, i) => { const sx = (p.x - x) * zoom, sy = (p.z - z) * zoom; if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy); });
        c.stroke();
      }
    }
    c.restore();
    // garages and other places: shown within 450 m, held at the radar's edge
    {
      const a = camYaw + Math.PI;
      for (const b of BLIPS) {
        const dx = (b.x - x) * zoom, dz = (b.z - z) * zoom;
        if (Math.hypot(b.x - x, b.z - z) > 450) continue;
        const sx = Math.max(10, Math.min(W - 10, ox + dx * Math.cos(a) - dz * Math.sin(a)));
        const sy = Math.max(10, Math.min(H - 10, oy + dx * Math.sin(a) + dz * Math.cos(a)));
        drawBlip(c, sx, sy, b.kind, 8);
      }
    }
    // waypoint blip (clamped to the radar edge)
    if (this.waypoint) {
      const a = camYaw + Math.PI;
      const dx = (this.waypoint.x - x) * zoom, dz = (this.waypoint.z - z) * zoom;
      let sx = ox + dx * Math.cos(a) - dz * Math.sin(a);
      let sy = oy + dx * Math.sin(a) + dz * Math.cos(a);
      sx = Math.max(8, Math.min(W - 8, sx)); sy = Math.max(8, Math.min(H - 8, sy));
      c.fillStyle = '#c13bff'; c.strokeStyle = '#fff'; c.lineWidth = 2;
      c.beginPath(); c.arc(sx, sy, 6, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    // player arrow
    c.save();
    c.translate(ox, oy);
    c.rotate(-(heading - camYaw));
    c.fillStyle = '#ffffff';
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, -9); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath();
    c.fill(); c.stroke();
    c.restore();
    // north indicator on the rim
    const na = camYaw + Math.PI;
    const nx = Math.sin(na), ny = -Math.cos(na);
    const t = Math.min((W / 2 - 12) / Math.abs(nx || 1e-6), (H / 2 - 12) / Math.abs(ny || 1e-6));
    const px = W / 2 + nx * t, py = H / 2 + ny * t;
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.beginPath(); c.arc(px, py, 9, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.font = '700 12px Oswald, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', px, py + 1);
  }
}
