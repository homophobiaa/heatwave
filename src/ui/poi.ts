/**
 * Points of interest: one registry shared by the radar and the full map. Systems that own a place
 * (garages, dealerships, the world's landmarks) register it once at load with what the map shows
 * about it; the map and radar only read the list.
 */

export type PoiCategory = 'garage' | 'dealer' | 'landmark' | 'place';
export type PoiIcon = 'spray' | 'car' | 'anchor' | 'sun' | 'star' | 'door';

export interface Poi {
  id: string;
  name: string;
  category: PoiCategory;
  icon: PoiIcon;
  /** where the icon sits */
  x: number; z: number;
  /** where the GPS takes you: a reachable spot at the door or on the road */
  entrance: { x: number; z: number };
  district: string;
  sub: string;
  /** one or two sentences about the place */
  blurb: string;
  /** what it offers: vehicle types for a dealer, services for a garage */
  listTitle?: string;
  list?: string[];
}

export interface CategoryInfo { id: PoiCategory; label: string; one: string; color: string; key: string }

/** in legend order; key is the map's keyboard shortcut */
export const CATEGORIES: CategoryInfo[] = [
  { id: 'garage', label: 'Tuning garages', one: 'Tuning garage', color: '#ff2d7a', key: '1' },
  { id: 'dealer', label: 'Car dealerships', one: 'Car dealership', color: '#2ee6d6', key: '2' },
  { id: 'landmark', label: 'Landmarks', one: 'Landmark', color: '#ffb347', key: '3' },
  { id: 'place', label: 'Places to walk into', one: 'Open building', color: '#a98bff', key: '4' },
];
export const categoryInfo = (c: PoiCategory) => CATEGORIES.find((k) => k.id === c)!;

export const POIS: Poi[] = [];

export function addPoi(p: Poi) {
  if (!POIS.some((q) => q.id === p.id)) POIS.push(p);
}

export const poisOf = (c: PoiCategory) => POIS.filter((p) => p.category === c);

/**
 * A round badge with a pictogram. `r` is the badge radius in pixels; `glow` (0..1) draws the
 * selection halo, `lift` scales the badge up for hover.
 */
export function drawPoiIcon(c: CanvasRenderingContext2D, x: number, y: number, p: Pick<Poi, 'category' | 'icon'>, r = 9, glow = 0, lift = 1) {
  const col = categoryInfo(p.category).color;
  c.save();
  c.translate(x, y);
  if (glow > 0) {
    c.strokeStyle = col;
    c.globalAlpha = 0.35 + glow * 0.4;
    c.lineWidth = Math.max(2, r * 0.28);
    c.beginPath(); c.arc(0, 0, r * (1.55 + glow * 0.35), 0, Math.PI * 2); c.stroke();
    c.globalAlpha = 1;
  }
  c.scale(lift, lift);
  c.fillStyle = 'rgba(0,0,0,0.45)';
  c.beginPath(); c.arc(0, 1.5, r + 1.5, 0, Math.PI * 2); c.fill();
  c.fillStyle = col;
  c.strokeStyle = '#fff'; c.lineWidth = Math.max(1.5, r * 0.18);
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.stroke();
  c.fillStyle = '#fff'; c.strokeStyle = '#fff';
  const u = r / 9;
  switch (p.icon) {
    case 'spray':
      c.fillRect(-2.6 * u, -2.5 * u, 5.2 * u, 7.5 * u); // can
      c.fillRect(-1.3 * u, -4.6 * u, 2.6 * u, 2 * u); // nozzle
      c.fillRect(2.6 * u, -4.4 * u, 2.4 * u, 1.1 * u); // spray
      break;
    case 'car':
      c.fillRect(-5 * u, -0.5 * u, 10 * u, 3.2 * u);
      c.fillRect(-3 * u, -3 * u, 5.5 * u, 2.6 * u);
      c.fillStyle = col;
      c.beginPath(); c.arc(-2.8 * u, 2.8 * u, 1.3 * u, 0, Math.PI * 2); c.arc(2.8 * u, 2.8 * u, 1.3 * u, 0, Math.PI * 2); c.fill();
      break;
    case 'anchor':
      c.lineWidth = 1.5 * u; c.lineCap = 'round';
      c.beginPath(); c.arc(0, -4 * u, 1.4 * u, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(0, -2.6 * u); c.lineTo(0, 5 * u); c.moveTo(-2.8 * u, -1 * u); c.lineTo(2.8 * u, -1 * u); c.stroke();
      c.beginPath(); c.arc(0, 1 * u, 4.4 * u, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
      break;
    case 'star':
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = (i % 2 ? 2.4 : 5.6) * u;
        if (i) c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr + 0.3 * u); else c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr + 0.3 * u);
      }
      c.closePath(); c.fill();
      break;
    case 'door':
      c.fillRect(-3.4 * u, -4.6 * u, 6.8 * u, 9.4 * u);
      c.fillStyle = categoryInfo(p.category).color;
      c.fillRect(-2.2 * u, -3.4 * u, 4.4 * u, 8.2 * u);
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(1.2 * u, 0.6 * u, 0.8 * u, 0, Math.PI * 2); c.fill();
      break;
    case 'sun':
      c.beginPath(); c.arc(0, -0.5 * u, 2.6 * u, 0, Math.PI * 2); c.fill();
      c.lineWidth = 1.2 * u; c.lineCap = 'round';
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        c.moveTo(Math.cos(a) * 3.8 * u, -0.5 * u + Math.sin(a) * 3.8 * u);
        c.lineTo(Math.cos(a) * 5.4 * u, -0.5 * u + Math.sin(a) * 5.4 * u);
      }
      c.stroke();
      break;
  }
  c.restore();
}

/** the GPS waypoint pin, the same on the map and the radar; (x, y) is its tip */
export function drawPin(c: CanvasRenderingContext2D, x: number, y: number, s: number) {
  c.save();
  c.fillStyle = '#c13bff'; c.strokeStyle = '#fff'; c.lineWidth = 2.5 * (s / 9);
  c.beginPath();
  c.moveTo(x, y); c.lineTo(x - s, y - 2.2 * s); c.arc(x, y - 2.45 * s, s, Math.PI * 0.85, Math.PI * 0.15); c.closePath();
  c.fill(); c.stroke();
  c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y - 2.45 * s, s * 0.38, 0, Math.PI * 2); c.fill();
  c.restore();
}
