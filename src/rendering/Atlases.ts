import * as THREE from 'three';

export const HOTEL_NAMES = [
  'SUNRAY', 'Flamingo', 'LA PALMA', 'AQUA', 'Starlite', 'NEPTUNE', 'Blue Lagoon', 'SEAGLASS',
  'Mirage', 'CORALINA', 'Pelican', 'MOONGLOW', 'Riviera', 'HELIOS', 'Casa Rosa', 'VELVET',
];
export const SHOP_NAMES = ['CAFE', 'BODEGA', 'Tacos', 'PHARMACY', 'Barber', 'LIQUOR', 'Cubano', 'SURF', 'PIZZA', 'Bar', 'LAUNDRY', 'MOTEL'];
export const NEON_COLORS = ['#ff3fae', '#38f4ff', '#c35bff', '#ff8a2a', '#5dff9e', '#ff4d6d', '#fff36b'];

/** Neon signage atlas: 4 columns x 8 rows (512x128 cells) */
export function createSignAtlas() {
  const cw = 512, chh = 128, cols = 4, rows = 8;
  const canvas = document.createElement('canvas');
  canvas.width = cw * cols;
  canvas.height = chh * rows;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, canvas.width, canvas.height);
  const entries = [...HOTEL_NAMES, ...SHOP_NAMES];
  entries.forEach((txt, i) => {
    const cx = (i % cols) * cw, cy = Math.floor(i / cols) * chh;
    const col = NEON_COLORS[i % NEON_COLORS.length];
    const script = txt !== txt.toUpperCase();
    g.save();
    g.translate(cx + cw / 2, cy + chh / 2 + 4);
    g.font = script ? 'italic 700 84px "Brush Script MT", "Segoe Script", cursive' : '700 78px "Oswald", "Arial Narrow", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let w = g.measureText(txt).width;
    const sc = Math.min(1, (cw - 40) / w);
    g.scale(sc, 1);
    g.shadowColor = col;
    g.shadowBlur = 22;
    g.lineWidth = 7;
    g.strokeStyle = col;
    g.strokeText(txt, 0, 0);
    g.shadowBlur = 8;
    g.fillStyle = '#ffffff';
    g.fillText(txt, 0, 0);
    g.restore();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const uvOf = (i: number) => {
    const c = i % cols, r = Math.floor(i / cols);
    return { u0: c / cols, u1: (c + 1) / cols, v0: 1 - (r + 1) / rows, v1: 1 - r / rows };
  };
  return { tex, uvOf, hotelCount: HOTEL_NAMES.length, shopOffset: HOTEL_NAMES.length, shopCount: SHOP_NAMES.length };
}

/** Billboard ads & highway signs atlas: 2 cols x 4 rows of 1024x512 */
export function createBillboardAtlas() {
  const cw = 1024, chh = 512, cols = 2, rows = 4;
  const canvas = document.createElement('canvas');
  canvas.width = cw * cols;
  canvas.height = chh * rows;
  const g = canvas.getContext('2d')!;
  const ads: ((x: number, y: number) => void)[] = [
    (x, y) => { // soda
      const gr = g.createLinearGradient(x, y, x + cw, y + chh);
      gr.addColorStop(0, '#ff2d87'); gr.addColorStop(1, '#ff9a3c');
      g.fillStyle = gr; g.fillRect(x, y, cw, chh);
      g.fillStyle = '#fff'; g.font = 'italic 900 150px Oswald, Impact, sans-serif'; g.textAlign = 'left';
      g.fillText('VICE COLA', x + 60, y + 230);
      g.font = '600 52px Inter, Arial, sans-serif'; g.fillText('Taste the heat.', x + 66, y + 320);
      g.beginPath(); g.fillStyle = '#ffe14d'; g.arc(x + 860, y + 260, 140, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ff2d87'; g.font = '900 64px Oswald, Impact'; g.textAlign = 'center'; g.fillText('ICE', x + 860, y + 285);
    },
    (x, y) => { // lawyer
      g.fillStyle = '#0f2a5c'; g.fillRect(x, y, cw, chh);
      g.fillStyle = '#ffd23f'; g.fillRect(x, y + chh - 90, cw, 90);
      g.fillStyle = '#fff'; g.font = '900 96px Oswald, Impact'; g.textAlign = 'left';
      g.fillText('INJURED? CRASHED?', x + 50, y + 150);
      g.font = '700 70px Oswald, Impact'; g.fillText('CALL RAMOS & REYES', x + 50, y + 260);
      g.fillStyle = '#0f2a5c'; g.font = '900 64px Oswald'; g.fillText('1-800-GET-PAID', x + 50, y + chh - 25);
    },
    (x, y) => { // car dealer
      const gr = g.createLinearGradient(x, y, x, y + chh);
      gr.addColorStop(0, '#1b1b2f'); gr.addColorStop(1, '#4b1d6b');
      g.fillStyle = gr; g.fillRect(x, y, cw, chh);
      g.strokeStyle = '#38f4ff'; g.lineWidth = 10; g.strokeRect(x + 25, y + 25, cw - 50, chh - 50);
      g.fillStyle = '#38f4ff'; g.font = 'italic 900 120px Oswald, Impact'; g.textAlign = 'center';
      g.fillText('SUNSHINE MOTORS', x + cw / 2, y + 200);
      g.fillStyle = '#fff'; g.font = '600 56px Inter, Arial'; g.fillText('0% APR • NO CREDIT? NO PROBLEM', x + cw / 2, y + 310);
      g.fillStyle = '#ff3fae'; g.font = '900 70px Oswald'; g.fillText('LEONIDA\'S #1 DEALER', x + cw / 2, y + 420);
    },
    (x, y) => { // radio
      const gr = g.createLinearGradient(x, y, x + cw, y);
      gr.addColorStop(0, '#00c2c7'); gr.addColorStop(1, '#3a47d5');
      g.fillStyle = gr; g.fillRect(x, y, cw, chh);
      g.fillStyle = '#fff'; g.font = 'italic 900 200px Oswald, Impact'; g.textAlign = 'center';
      g.fillText('98.7', x + cw / 2 - 120, y + 300);
      g.font = '800 70px Oswald'; g.fillText('WAVE FM', x + cw / 2 + 300, y + 230);
      g.font = '600 44px Inter, Arial'; g.fillText('Vice City\'s Hottest Hits', x + cw / 2, y + 420);
    },
    (x, y) => { // condos
      const gr = g.createLinearGradient(x, y, x, y + chh);
      gr.addColorStop(0, '#ffb07a'); gr.addColorStop(0.6, '#ff6f91'); gr.addColorStop(1, '#6a3093');
      g.fillStyle = gr; g.fillRect(x, y, cw, chh);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      for (let i = 0; i < 6; i++) g.fillRect(x + 560 + i * 70, y + 380 - i * 40 - (i % 2) * 60, 55, 140 + i * 40 + (i % 2) * 60);
      g.fillStyle = '#fff'; g.font = '300 64px Inter, Arial'; g.textAlign = 'left';
      g.fillText('LIVE ABOVE IT ALL', x + 50, y + 150);
      g.font = '900 110px Oswald'; g.fillText('ONE BAYFRONT', x + 50, y + 280);
      g.font = '500 40px Inter'; g.fillText('Luxury residences from $4.9M', x + 54, y + 350);
    },
    (x, y) => { // energy drink
      g.fillStyle = '#111'; g.fillRect(x, y, cw, chh);
      g.fillStyle = '#5dff9e'; g.font = 'italic 900 170px Oswald, Impact'; g.textAlign = 'center';
      g.fillText('JOLT!', x + cw / 2, y + 250);
      g.fillStyle = '#fff'; g.font = '700 54px Oswald'; g.fillText('ENERGY THAT BITES BACK', x + cw / 2, y + 360);
    },
    (x, y) => { // highway sign north
      g.fillStyle = '#0d6b3a'; g.fillRect(x, y, cw, chh);
      g.strokeStyle = '#fff'; g.lineWidth = 12; g.strokeRect(x + 16, y + 16, cw - 32, chh - 32);
      g.fillStyle = '#fff'; g.textAlign = 'left';
      g.font = '700 90px Inter, Arial'; g.fillText('Downtown', x + 70, y + 170);
      g.fillText('Vice Beach', x + 70, y + 290);
      g.font = '600 64px Inter'; g.fillText('EXIT 4B  →', x + 70, y + 420);
      g.fillStyle = '#1f4fb8'; g.fillRect(x + 720, y + 70, 220, 220);
      g.fillStyle = '#fff'; g.font = '800 120px Inter'; g.textAlign = 'center'; g.fillText('95', x + 830, y + 225);
    },
    (x, y) => { // highway sign 2
      g.fillStyle = '#0d6b3a'; g.fillRect(x, y, cw, chh);
      g.strokeStyle = '#fff'; g.lineWidth = 12; g.strokeRect(x + 16, y + 16, cw - 32, chh - 32);
      g.fillStyle = '#fff'; g.textAlign = 'left';
      g.font = '700 86px Inter, Arial'; g.fillText('Port of Leonida', x + 70, y + 170);
      g.fillText('Coral Heights', x + 70, y + 290);
      g.font = '600 64px Inter'; g.fillText('1 MILE', x + 70, y + 420);
    },
  ];
  ads.forEach((fn, i) => fn((i % cols) * cw, Math.floor(i / cols) * chh));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const uvOf = (i: number) => {
    const c = i % cols, r = Math.floor(i / cols);
    return { u0: c / cols, u1: (c + 1) / cols, v0: 1 - (r + 1) / rows, v1: 1 - r / rows };
  };
  return { tex, uvOf, adCount: 6, highwaySigns: [6, 7] };
}

/** soft round sprite */
export function createRadialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  return t;
}
