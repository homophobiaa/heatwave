/** points of interest shown on the radar and the big map (garages, later dealerships) */
export type BlipKind = 'garage' | 'dealer';
export interface Blip { x: number; z: number; kind: BlipKind; name: string }
export const BLIPS: Blip[] = [];

const COLORS: Record<BlipKind, string> = { garage: '#ff2d7a', dealer: '#2ee6d6' };

/** a round badge with a pictogram: a spray can for garages, a car for dealerships */
export function drawBlip(c: CanvasRenderingContext2D, x: number, y: number, kind: BlipKind, r = 9) {
  c.save();
  c.translate(x, y);
  c.fillStyle = 'rgba(0,0,0,0.45)';
  c.beginPath(); c.arc(0, 1.5, r + 1.5, 0, Math.PI * 2); c.fill();
  c.fillStyle = COLORS[kind];
  c.strokeStyle = '#fff'; c.lineWidth = Math.max(1.5, r * 0.18);
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.stroke();
  c.fillStyle = '#fff';
  const u = r / 9;
  if (kind === 'garage') {
    c.fillRect(-2.6 * u, -2.5 * u, 5.2 * u, 7.5 * u); // can
    c.fillRect(-1.3 * u, -4.6 * u, 2.6 * u, 2 * u); // nozzle
    c.fillRect(2.6 * u, -4.4 * u, 2.4 * u, 1.1 * u); // spray
  } else {
    c.fillRect(-5 * u, -0.5 * u, 10 * u, 3.2 * u);
    c.fillRect(-3 * u, -3 * u, 5.5 * u, 2.6 * u);
    c.fillStyle = COLORS[kind];
    c.beginPath(); c.arc(-2.8 * u, 2.8 * u, 1.3 * u, 0, Math.PI * 2); c.arc(2.8 * u, 2.8 * u, 1.3 * u, 0, Math.PI * 2); c.fill();
  }
  c.restore();
}
