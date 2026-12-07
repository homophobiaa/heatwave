import * as THREE from 'three';

/**
 * The centre screen of a car with a modelled cabin: a phone-projection style home view (map with a
 * route, the track that is playing, a dock of apps and the clock), drawn on one canvas that every
 * such car shares. Nothing here is a real product's artwork: the layout is the familiar one, the
 * icons, places and tracks are made up.
 */
const W = 640, H = 256;
const TRACKS: [string, string, string, string][] = [
  ['Neon Tide', 'Vice Coast FM', '#ff4f9a', '#ffb347'],
  ['Leonida Nights', 'Palmera', '#3ad6c4', '#2b6cff'],
  ['Ocean Drive, 2 a.m.', 'The Flamingos', '#b06cff', '#ff5e7a'],
  ['Heatwave', 'Sunset Radio', '#ff8a3c', '#ffd84a'],
];
let tex: THREE.CanvasTexture | undefined;

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.roundRect(x, y, w, h, r); g.closePath();
}

function hhmm(d: Date) { return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }

function draw(g: CanvasRenderingContext2D) {
  const now = new Date(), t = now.getTime() / 1000;
  g.fillStyle = '#0b0c10'; g.fillRect(0, 0, W, H);
  // ---- dock: clock, signal, three apps ----
  g.fillStyle = '#15171d'; g.fillRect(0, 0, 76, H);
  g.fillStyle = '#f2f4f8'; g.font = '600 22px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(hhmm(now), 38, 24);
  for (let i = 0; i < 4; i++) { g.fillStyle = i < 3 ? '#f2f4f8' : '#5b606b'; g.fillRect(22 + i * 9, 48 - i * 3, 6, 6 + i * 3); }
  const apps: [string, string, (x: number, y: number) => void][] = [
    ['#2f8cff', '#35d0ff', (x, y) => { g.beginPath(); g.moveTo(x, y - 13); g.lineTo(x + 10, y + 11); g.lineTo(x, y + 5); g.lineTo(x - 10, y + 11); g.closePath(); g.fill(); }],
    ['#ff3b6b', '#ff8a5c', (x, y) => { g.fillRect(x - 5, y - 11, 3, 18); g.fillRect(x + 8, y - 13, 3, 18); g.fillRect(x - 5, y - 13, 16, 4); g.beginPath(); g.arc(x - 8, y + 8, 5, 0, 7); g.fill(); g.beginPath(); g.arc(x + 5, y + 6, 5, 0, 7); g.fill(); }],
    ['#2fd16b', '#7ae58f', (x, y) => { g.lineWidth = 5; g.strokeStyle = '#fff'; g.lineCap = 'round'; g.beginPath(); g.arc(x - 3, y - 3, 11, 0.5, 2.7); g.stroke(); }],
  ];
  apps.forEach(([a, b, icon], i) => {
    const y = 70 + i * 60, gr = g.createLinearGradient(0, y, 0, y + 48);
    gr.addColorStop(0, b); gr.addColorStop(1, a);
    g.fillStyle = gr; rr(g, 14, y, 48, 48, 12); g.fill();
    g.fillStyle = '#fff'; icon(38, y + 24);
  });
  // ---- map card ----
  const mx = 88, my = 12, mw = 318, mh = H - 24;
  g.save(); rr(g, mx, my, mw, mh, 16); g.clip();
  g.fillStyle = '#1b2733'; g.fillRect(mx, my, mw, mh);
  // the sea and its beach down the right side
  g.fillStyle = '#12384f'; g.beginPath(); g.moveTo(mx + mw, my); g.lineTo(mx + mw - 110, my); g.bezierCurveTo(mx + mw - 60, my + 80, mx + mw - 120, my + 150, mx + mw - 70, my + mh); g.lineTo(mx + mw, my + mh); g.fill();
  g.strokeStyle = 'rgba(217,201,160,0.4)'; g.lineWidth = 10; g.beginPath(); g.moveTo(mx + mw - 114, my); g.bezierCurveTo(mx + mw - 64, my + 80, mx + mw - 124, my + 150, mx + mw - 74, my + mh); g.stroke();
  g.fillStyle = '#1f3a2c'; rr(g, mx + 110, my + 140, 60, 46, 6); g.fill(); // a park
  g.strokeStyle = '#33414f'; g.lineWidth = 7; g.lineCap = 'butt';
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(mx + 14 + i * 44, my); g.lineTo(mx - 6 + i * 44, my + mh); g.stroke(); }
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(mx, my + 26 + i * 50); g.lineTo(mx + mw - 110, my + 16 + i * 50); g.stroke(); }
  g.strokeStyle = '#3aa0ff'; g.lineWidth = 9; g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath(); g.moveTo(mx + 86, my + mh + 6); g.lineTo(mx + 96, my + 124); g.lineTo(mx + 184, my + 120); g.lineTo(mx + 196, my + 22); g.lineTo(mx + 196, my - 6); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(mx + 93, my + 168, 12, 0, 7); g.fill();
  g.fillStyle = '#3aa0ff'; g.beginPath(); g.moveTo(mx + 94, my + 158); g.lineTo(mx + 101, my + 175); g.lineTo(mx + 93, my + 171); g.lineTo(mx + 85, my + 175); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = 'rgba(16,18,24,0.92)'; rr(g, mx + 10, my + 10, 190, 62, 12); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'left'; g.font = '600 20px system-ui, sans-serif'; g.fillText('Ocean Drive', mx + 62, my + 30);
  g.fillStyle = '#9aa3b2'; g.font = '500 15px system-ui, sans-serif'; g.fillText('0.4 mi · turn right', mx + 62, my + 54);
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.moveTo(mx + 28, my + 58); g.lineTo(mx + 28, my + 34); g.lineTo(mx + 42, my + 34); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(mx + 52, my + 34); g.lineTo(mx + 41, my + 25); g.lineTo(mx + 41, my + 43); g.fill();
  g.fillStyle = 'rgba(16,18,24,0.92)'; rr(g, mx + 10, my + mh - 46, 170, 36, 10); g.fill();
  g.fillStyle = '#56e08a'; g.font = '600 17px system-ui, sans-serif'; g.fillText(hhmm(new Date(now.getTime() + 9 * 60000)), mx + 22, my + mh - 27);
  g.fillStyle = '#9aa3b2'; g.font = '500 14px system-ui, sans-serif'; g.fillText('9 min · 3.1 mi', mx + 76, my + mh - 27);
  // ---- now playing card ----
  const px = 418, pw = W - px - 12, len = 204, pos = t % len, tr = TRACKS[Math.floor(t / len) % TRACKS.length];
  g.fillStyle = '#191b22'; rr(g, px, 12, pw, 148, 16); g.fill();
  const ag = g.createLinearGradient(px + 14, 26, px + 78, 90); ag.addColorStop(0, tr[2]); ag.addColorStop(1, tr[3]);
  g.fillStyle = ag; rr(g, px + 14, 26, 64, 64, 10); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(px + 46, 58, 15, 0, 7); g.fill();
  g.fillStyle = tr[2]; g.beginPath(); g.arc(px + 46, 58, 5, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = '600 17px system-ui, sans-serif'; g.fillText(tr[0], px + 88, 46, pw - 98);
  g.fillStyle = '#9aa3b2'; g.font = '500 14px system-ui, sans-serif'; g.fillText(tr[1], px + 88, 70, pw - 98);
  g.fillStyle = '#343844'; rr(g, px + 14, 104, pw - 28, 5, 2.5); g.fill();
  g.fillStyle = '#fff'; rr(g, px + 14, 104, (pw - 28) * (pos / len), 5, 2.5); g.fill();
  const cx = px + pw / 2, cy = 134;
  g.fillRect(cx - 7, cy - 9, 5, 18); g.fillRect(cx + 2, cy - 9, 5, 18);
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 52, cy); g.lineTo(cx + s * 38, cy - 9); g.lineTo(cx + s * 38, cy + 9); g.fill(); g.fillRect(cx + s * 52 - (s > 0 ? 0 : 3), cy - 9, 3, 18); }
  // ---- weather card ----
  g.fillStyle = '#191b22'; rr(g, px, 172, pw, H - 184, 16); g.fill();
  g.fillStyle = '#ffd84a'; g.beginPath(); g.arc(px + 38, 208, 14, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = '600 22px system-ui, sans-serif'; g.fillText('86°', px + 64, 198);
  g.fillStyle = '#9aa3b2'; g.font = '500 14px system-ui, sans-serif'; g.fillText('Vice City · clear', px + 64, 222);
}

/** an upright display (the Jarl's): the map above the track that is playing, cut from the same drawing */
const PW = 342, PH = 476;
function drawTall(g: CanvasRenderingContext2D, wide: HTMLCanvasElement) {
  g.fillStyle = '#0b0c10'; g.fillRect(0, 0, PW, PH);
  g.drawImage(wide, 88, 12, 318, 232, 12, 12, 318, 232);
  g.drawImage(wide, 418, 12, 210, 148, 12, 256, 318, 208);
}

let tall: THREE.CanvasTexture | undefined;
/** the shared screen texture (the upright one for a display taller than it is wide); it redraws itself now and
 *  then so the clock and the track move on */
export function infotainmentTexture(upright = false) {
  if (!tex) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    const c2 = document.createElement('canvas');
    c2.width = PW; c2.height = PH;
    const g2 = c2.getContext('2d')!;
    draw(g); drawTall(g2, c);
    tex = new THREE.CanvasTexture(c);
    tall = new THREE.CanvasTexture(c2);
    for (const t of [tex, tall]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; }
    setInterval(() => { draw(g); drawTall(g2, c); tex!.needsUpdate = true; tall!.needsUpdate = true; }, 5000);
  }
  return upright ? tall! : tex;
}

/** width over height of the screen image */
export const INFOTAINMENT_ASPECT = W / H;
export const INFOTAINMENT_TALL_ASPECT = PW / PH;
