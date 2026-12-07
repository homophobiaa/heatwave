import { QUALITY_PRESETS, type Quality, type QualitySpec } from '../config';

/**
 * Every player setting in one schema: what the pause menu shows (tab, label, description,
 * options, default) and what is saved. Systems read values with `settings.get(id)`; the game
 * applies a changed value through `onChange`. Values persist in localStorage as one JSON object.
 */

export type TabId = 'game' | 'graphics' | 'display' | 'audio' | 'controls' | 'gameplay';
export type Value = number | string | boolean;
export interface Option { v: Value; label: string }

export interface SettingDef {
  id: string;
  tab: TabId;
  /** heading the row sits under within its tab */
  group: string;
  label: string;
  desc: string;
  kind: 'choice' | 'slider' | 'toggle';
  options?: Option[];
  min?: number; max?: number; step?: number;
  /** slider value shown as text */
  fmt?: (v: number) => string;
  def: Value;
  /** a graphics value that belongs to the preset: changing it makes the preset "Custom" */
  preset?: boolean;
}

export const TABS: { id: TabId; label: string }[] = [
  { id: 'game', label: 'Game' }, { id: 'graphics', label: 'Graphics' }, { id: 'display', label: 'Display' },
  { id: 'audio', label: 'Audio' }, { id: 'controls', label: 'Controls' }, { id: 'gameplay', label: 'Gameplay' },
];

const pct = (v: number) => `${Math.round(v * 100)}%`;
const opts = (...o: [Value, string][]): Option[] => o.map(([v, label]) => ({ v, label }));
const LEVELS3 = opts([0, 'Off'], [0.5, 'Reduced'], [1, 'Full']);

export const SETTINGS: SettingDef[] = [
  // ---------- graphics ----------
  { id: 'gfx.preset', tab: 'graphics', group: 'Quality', label: 'Preset', kind: 'choice', def: 'high',
    options: opts(['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['custom', 'Custom']),
    desc: 'Sets every graphics option below at once. Changing any of them afterwards switches the preset to Custom.' },
  { id: 'gfx.scale', tab: 'graphics', group: 'Quality', label: 'Resolution scale', kind: 'choice', def: 0, preset: true,
    options: opts([0, 'Preset'], [0.5, '50%'], [0.67, '67%'], [0.75, '75%'], [0.85, '85%'], [1, '100%'], [1.25, '125%'], [1.5, '150%']),
    desc: 'Renders the 3D scene at a fraction of the window resolution. Lower is faster and softer; above 100% supersamples for a sharper image. Preset uses the quality preset\'s own value.' },
  { id: 'gfx.aa', tab: 'graphics', group: 'Quality', label: 'Anti-aliasing', kind: 'choice', def: 4, preset: true,
    options: opts([0, 'Off'], [2, 'MSAA 2x'], [4, 'MSAA 4x'], [8, 'MSAA 8x']),
    desc: 'Multisampling smooths jagged edges on geometry. 8x is limited to what your GPU supports.' },
  { id: 'gfx.distance', tab: 'graphics', group: 'World', label: 'Render distance', kind: 'choice', def: 'far', preset: true,
    options: opts(['near', 'Near'], ['medium', 'Medium'], ['far', 'Far'], ['max', 'Maximum']),
    desc: 'How far the world is drawn, and how far street furniture, signs and small props stay visible.' },
  { id: 'gfx.vegetation', tab: 'graphics', group: 'World', label: 'Vegetation density', kind: 'slider', def: 1, min: 0.25, max: 1, step: 0.25, fmt: pct, preset: true,
    desc: 'How many palms and trees are drawn across the city.' },
  { id: 'gfx.shadows', tab: 'graphics', group: 'Lighting', label: 'Shadow quality', kind: 'choice', def: 'high', preset: true,
    options: opts(['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']),
    desc: 'Sun shadow resolution and how far around you shadows are cast. Off is the biggest single saving.' },
  { id: 'gfx.headlightShadows', tab: 'graphics', group: 'Lighting', label: 'Headlight shadows', kind: 'toggle', def: true, preset: true,
    desc: 'Your low beam is a shaped light that casts shadows at night.' },
  { id: 'gfx.reflections', tab: 'graphics', group: 'Lighting', label: 'Reflections', kind: 'toggle', def: true, preset: true,
    desc: 'Sky and environment reflections on paint, glass and chrome. Off makes cars look flat but saves a little GPU time.' },
  { id: 'gfx.bloom', tab: 'graphics', group: 'Post-processing', label: 'Bloom', kind: 'toggle', def: true, preset: true,
    desc: 'The glow around neon, headlights and the sun.' },
  { id: 'gfx.bloomStrength', tab: 'graphics', group: 'Post-processing', label: 'Bloom intensity', kind: 'slider', def: 1, min: 0.25, max: 2, step: 0.25, fmt: pct,
    desc: 'How strong the glow is when bloom is on.' },
  { id: 'gfx.motion', tab: 'graphics', group: 'Post-processing', label: 'Speed effects', kind: 'toggle', def: true,
    desc: 'Chromatic aberration at the edges of the screen at high speed.' },
  { id: 'gfx.vehicles', tab: 'graphics', group: 'Detail', label: 'Vehicle detail', kind: 'choice', def: 'high', preset: true,
    options: opts(['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']),
    desc: 'How close traffic and parked cars must be before they switch to the detailed model.' },
  { id: 'gfx.interiors', tab: 'graphics', group: 'Detail', label: 'Car interiors', kind: 'toggle', def: true, preset: true,
    desc: 'See-through tinted windows with a modelled cabin on your car and on cars you leave behind.' },
  { id: 'gfx.peds', tab: 'graphics', group: 'Detail', label: 'Pedestrian detail', kind: 'choice', def: 'high', preset: true,
    options: opts(['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']),
    desc: 'How many nearby people use the full-detail body, and how far the medium-detail body reaches.' },
  { id: 'gfx.particles', tab: 'graphics', group: 'Detail', label: 'Tyre smoke', kind: 'choice', def: 1,
    options: opts([0, 'Off'], [0.5, 'Light'], [1, 'Normal'], [1.7, 'Heavy'], [2.6, 'Maximum']),
    desc: 'How much smoke burnouts and drifts make. Heavy smoke fills the screen and costs GPU time.' },
  { id: 'gfx.mirrors', tab: 'graphics', group: 'Detail', label: 'Cockpit mirror', kind: 'choice', def: 1,
    options: opts([0, 'Off'], [1, 'Low'], [2, 'High']),
    desc: 'The rear-view mirror in the cockpit camera draws the scene a second time. Low renders a small image every other frame; High a sharper one every frame.' },
  { id: 'gfx.flames', tab: 'graphics', group: 'Detail', label: 'Exhaust flames', kind: 'choice', def: 2,
    options: opts([0, 'Off'], [1, 'Simple'], [2, 'Full']),
    desc: 'Flames from tuned exhausts (set in the garage). Simple uses coarser plumes and no glow on the road.' },
  // ---------- display ----------
  { id: 'disp.fullscreen', tab: 'display', group: 'Window', label: 'Fullscreen', kind: 'toggle', def: false,
    desc: 'Fill the whole screen. Browsers only allow this after a click or key press, so it is not restored automatically on the next visit.' },
  { id: 'disp.fpsLimit', tab: 'display', group: 'Window', label: 'Frame rate limit', kind: 'choice', def: 0,
    options: opts([0, 'Unlimited'], [30, '30 fps'], [60, '60 fps'], [75, '75 fps'], [120, '120 fps'], [144, '144 fps']),
    desc: 'Caps how often frames are drawn. The browser already syncs to your display; a cap saves power and heat on laptops.' },
  { id: 'disp.fpsCounter', tab: 'display', group: 'Window', label: 'FPS counter', kind: 'toggle', def: true,
    desc: 'Frames per second in the top corner. F3 opens the full performance overlay.' },
  { id: 'disp.brightness', tab: 'display', group: 'Picture', label: 'Brightness', kind: 'slider', def: 1, min: 0.6, max: 1.5, step: 0.05, fmt: pct,
    desc: 'Overall exposure of the image, on top of the lighting for the time of day.' },
  { id: 'disp.fov', tab: 'display', group: 'Picture', label: 'Field of view', kind: 'slider', def: 62, min: 50, max: 80, step: 2, fmt: (v) => `${v}°`,
    desc: 'The chase camera\'s vertical field of view at rest. It still widens with speed.' },
  { id: 'disp.minimap', tab: 'display', group: 'HUD', label: 'Minimap', kind: 'toggle', def: true, desc: 'The radar in the bottom-left corner.' },
  { id: 'disp.speedo', tab: 'display', group: 'HUD', label: 'Speedometer', kind: 'toggle', def: true, desc: 'Speed, gear and rev bar in the bottom-right corner.' },
  { id: 'disp.hints', tab: 'display', group: 'HUD', label: 'Control hints', kind: 'toggle', def: true, desc: 'The key reminder along the bottom of the screen after you start.' },
  // ---------- audio ----------
  { id: 'aud.master', tab: 'audio', group: 'Volume', label: 'Master volume', kind: 'slider', def: 0.8, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Everything you hear.' },
  { id: 'aud.engine', tab: 'audio', group: 'Volume', label: 'Engine', kind: 'slider', def: 1, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Your engine, exhaust pops and crackles.' },
  { id: 'aud.effects', tab: 'audio', group: 'Volume', label: 'Effects', kind: 'slider', def: 1, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Tyres, horn, crashes, gunfire and explosions.' },
  { id: 'aud.ambience', tab: 'audio', group: 'Volume', label: 'Environment', kind: 'slider', def: 1, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Wind, ocean surf and city noise.' },
  { id: 'aud.music', tab: 'audio', group: 'Volume', label: 'Music', kind: 'slider', def: 0.7, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Music playing in the world, such as the club on the strip.' },
  { id: 'aud.mute', tab: 'audio', group: 'Volume', label: 'Mute all', kind: 'toggle', def: false, desc: 'Silence everything without losing your volume levels.' },
  { id: 'aud.unfocused', tab: 'audio', group: 'Behaviour', label: 'Sound in background', kind: 'toggle', def: false, desc: 'Keep playing sound when the game\'s tab or window is not in focus.' },
  // ---------- controls ----------
  { id: 'ctl.mouseSens', tab: 'controls', group: 'Mouse', label: 'Mouse sensitivity', kind: 'slider', def: 1, min: 0.25, max: 3, step: 0.05, fmt: pct, desc: 'How fast the camera turns with the mouse (free-look and aiming).' },
  { id: 'ctl.invertMouse', tab: 'controls', group: 'Mouse', label: 'Invert mouse Y', kind: 'toggle', def: false, desc: 'Moving the mouse forward looks down.' },
  { id: 'ctl.padLook', tab: 'controls', group: 'Gamepad', label: 'Camera sensitivity', kind: 'slider', def: 1, min: 0.25, max: 3, step: 0.05, fmt: pct, desc: 'How fast the right stick turns the camera.' },
  { id: 'ctl.invertPad', tab: 'controls', group: 'Gamepad', label: 'Invert camera Y', kind: 'toggle', def: false, desc: 'Pushing the right stick up looks down.' },
  { id: 'ctl.deadzone', tab: 'controls', group: 'Gamepad', label: 'Stick dead zone', kind: 'slider', def: 0.12, min: 0.04, max: 0.3, step: 0.02, fmt: pct, desc: 'How far a stick must move before it counts. Raise it if the car or camera drifts on its own.' },
  { id: 'ctl.steerCurve', tab: 'controls', group: 'Gamepad', label: 'Steering response', kind: 'choice', def: 1.4,
    options: opts([1, 'Linear'], [1.4, 'Progressive'], [1.9, 'Very progressive']),
    desc: 'Progressive steering is gentle near the centre of the stick and quick at full lock, which makes small corrections at speed easier.' },
  { id: 'ctl.vibration', tab: 'controls', group: 'Gamepad', label: 'Vibration', kind: 'toggle', def: true, desc: 'Rumble on crashes, landings, gunfire and explosions, where the controller and browser support it.' },
  { id: 'ast.traction', tab: 'controls', group: 'Driving assists', label: 'Traction control', kind: 'choice', def: 1, options: LEVELS3,
    desc: 'Trims power when the driven wheels spin. Off lets powerful cars light up their tyres on every throttle input.' },
  { id: 'ast.stability', tab: 'controls', group: 'Driving assists', label: 'Stability control', kind: 'choice', def: 1, options: LEVELS3,
    desc: 'Catches the rear end before it snaps round, and keeps the car straight at speed. Drifts started deliberately are left alone.' },
  { id: 'ast.countersteer', tab: 'controls', group: 'Driving assists', label: 'Countersteer assist', kind: 'choice', def: 1, options: LEVELS3,
    desc: 'Lets the front wheels follow a slide on their own so drifts are easy to hold. Off makes you catch every slide yourself.' },
  // ---------- gameplay ----------
  { id: 'gp.traffic', tab: 'gameplay', group: 'World', label: 'Traffic density', kind: 'choice', def: 34,
    options: opts([0, 'None'], [14, 'Light'], [24, 'Medium'], [34, 'Busy'], [44, 'Rush hour'], [56, 'Gridlock']),
    desc: 'How many cars drive around you. More traffic costs CPU time.' },
  { id: 'gp.peds', tab: 'gameplay', group: 'World', label: 'Pedestrian density', kind: 'slider', def: 1, min: 0, max: 1, step: 0.1, fmt: pct,
    desc: 'How many people walk the sidewalks and lie on the beach.' },
  { id: 'gp.damage', tab: 'gameplay', group: 'World', label: 'Vehicle damage', kind: 'toggle', def: true, desc: 'Cars take damage, burn and explode. Off makes your own car indestructible.' },
  { id: 'gp.nudity', tab: 'gameplay', group: 'World', label: 'Nudity', kind: 'toggle', def: true, desc: 'Dancers in the strip club perform topless. Off keeps their bikini tops on.' },
  { id: 'gp.deform', tab: 'gameplay', group: 'World', label: 'Body deformation', kind: 'toggle', def: true, desc: 'Crashes dent and crumple the bodywork of your car and of cars left in the street. A tuning garage straightens it for free.' },
  { id: 'gp.time', tab: 'gameplay', group: 'Time', label: 'Time of day', kind: 'choice', def: 'golden',
    options: opts(['afternoon', 'Afternoon'], ['golden', 'Golden hour'], ['sunset', 'Sunset'], ['night', 'Night']),
    desc: 'The light and sky. T cycles it while playing.' },
  { id: 'gp.cycle', tab: 'gameplay', group: 'Time', label: 'Time passes', kind: 'choice', def: 0,
    options: opts([0, 'Never'], [60, 'Fast (1 min)'], [180, 'Normal (3 min)'], [480, 'Slow (8 min)']),
    desc: 'Moves on to the next time of day on its own, blending smoothly. The time shown is how long each part of the day lasts.' },
  { id: 'gp.units', tab: 'gameplay', group: 'Interface', label: 'Units', kind: 'choice', def: 'mph', options: opts(['mph', 'Imperial (mph, mi)'], ['kmh', 'Metric (km/h, km)']),
    desc: 'Speed and distance on the speedometer, GPS and map.' },
  { id: 'gp.shake', tab: 'gameplay', group: 'Camera', label: 'Camera shake', kind: 'slider', def: 1, min: 0, max: 2, step: 0.1, fmt: pct, desc: 'Shake at speed, on impacts, landings and gunfire.' },
  { id: 'gp.recenter', tab: 'gameplay', group: 'Camera', label: 'Free-look recentre', kind: 'choice', def: 1.4,
    options: opts([0.6, 'Quick'], [1.4, 'Normal'], [3, 'Slow'], [999, 'Never']),
    desc: 'How long the camera waits after you look around before swinging back behind the car.' },
];

export const DEF = new Map(SETTINGS.map((s) => [s.id, s]));

/** the graphics values a quality preset stands for */
export function presetValues(q: Quality): Record<string, Value> {
  const p = QUALITY_PRESETS[q];
  return {
    'gfx.scale': 0,
    'gfx.aa': p.msaa,
    'gfx.distance': ({ low: 'near', medium: 'medium', high: 'far', ultra: 'max' } as const)[q],
    'gfx.vegetation': p.vegetation,
    'gfx.shadows': !p.shadows ? 'off' : q === 'ultra' ? 'ultra' : q === 'high' ? 'high' : 'medium',
    'gfx.headlightShadows': p.headlightShadows,
    'gfx.reflections': true,
    'gfx.bloom': p.bloom,
    'gfx.vehicles': q,
    'gfx.interiors': p.carInterior,
    'gfx.peds': q,
  };
}

const KEY = 'heatwave.settings.v1';

/** what the first-run preset was picked from (shown in the console, for bug reports) */
export const hardware = { gpu: 'unknown', cores: 0, memory: 0, preset: 'high' as Quality };

/**
 * First run only: guess a preset from the GPU name, CPU cores and memory. Software renderers and
 * older integrated graphics get Low, newer integrated graphics and small machines get Medium,
 * everything else High (Ultra is always a manual choice). The player can change it any time.
 */
export function detectPreset(): Quality {
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch { /* no WebGL info: judge by CPU and memory */ }
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const g = gpu.toLowerCase();
  let q: Quality = 'high';
  if (/swiftshader|llvmpipe|softpipe|basic render|microsoft basic/.test(g)) q = 'low';
  else if (/intel.*(hd|uhd) graphics|mali|adreno|powervr|gma/.test(g)) q = 'low';
  else if (/intel|iris|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics/.test(g)) q = 'medium';
  if (cores <= 2 || memory <= 2) q = 'low';
  else if ((cores <= 4 || memory <= 4) && q === 'high') q = 'medium';
  Object.assign(hardware, { gpu: gpu || 'unknown', cores, memory, preset: q });
  return q;
}

export class Settings {
  private values: Record<string, Value> = {};
  private listeners: ((id: string) => void)[] = [];

  constructor() {
    for (const s of SETTINGS) this.values[s.id] = s.def;
    Object.assign(this.values, presetValues('high'));
    let saved: Record<string, Value> | null = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { saved = null; }
    if (saved) {
      for (const [k, v] of Object.entries(saved)) if (DEF.has(k) || k.startsWith('key.')) this.values[k] = v;
    } else this.migrate();
  }

  /** first run with the new menu: carry over the old separate keys */
  private migrate() {
    const q = (localStorage.getItem('heatwave.quality') ?? localStorage.getItem('leonida.quality')) as Quality | null;
    const pick = q && QUALITY_PRESETS[q] ? q : detectPreset();
    this.values['gfx.preset'] = pick; Object.assign(this.values, presetValues(pick));
    const rs = localStorage.getItem('heatwave.renderScale');
    if (rs && +rs) this.values['gfx.scale'] = +rs;
    const sm = localStorage.getItem('heatwave.smoke');
    if (sm !== null) this.values['gfx.particles'] = +sm;
  }

  get<T extends Value = Value>(id: string): T { return this.values[id] as T; }
  num(id: string) { return +this.values[id]; }
  bool(id: string) { return !!this.values[id]; }

  /** change a value, save, and tell the game; graphics values move the preset to Custom */
  set(id: string, v: Value, notify = true) {
    if (this.values[id] === v) return;
    this.values[id] = v;
    if (id === 'gfx.preset' && v !== 'custom') {
      for (const [k, pv] of Object.entries(presetValues(v as Quality))) {
        if (this.values[k] !== pv) { this.values[k] = pv; if (notify) this.emit(k); }
      }
    } else if (DEF.get(id)?.preset && this.values['gfx.preset'] !== 'custom') {
      this.values['gfx.preset'] = 'custom';
      if (notify) this.emit('gfx.preset');
    }
    this.save();
    if (notify) this.emit(id);
  }

  /** back to defaults, for one tab or everything (key bindings are reset with the Controls tab) */
  reset(tab?: TabId) {
    for (const s of SETTINGS) if (!tab || s.tab === tab) this.set(s.id, s.def);
    if (!tab || tab === 'graphics') this.set('gfx.preset', 'high');
    if (!tab || tab === 'controls') for (const k of Object.keys(this.values)) if (k.startsWith('key.')) { delete this.values[k]; this.emit(k); }
    this.save();
  }

  /** raw access for the key bindings (key.<action> = comma-separated codes) */
  getRaw(id: string) { return this.values[id]; }
  setRaw(id: string, v: Value | undefined) {
    if (v === undefined) delete this.values[id]; else this.values[id] = v;
    this.save();
    this.emit(id);
  }

  onChange(f: (id: string) => void) { this.listeners.push(f); }
  private emit(id: string) { for (const f of this.listeners) f(id); }
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* storage full or blocked: settings stay for this session */ } }

  /** the graphics preset as the game uses it, with every individual graphics option applied */
  quality(): QualitySpec {
    const base = QUALITY_PRESETS[(this.values['gfx.preset'] === 'custom' ? 'high' : this.values['gfx.preset']) as Quality];
    const dist = ({ near: [1300, 250], medium: [2000, 400], far: [3000, 650], max: [4200, 1000] } as Record<string, [number, number]>)[this.get<string>('gfx.distance')] ?? [3000, 650];
    const sh = ({ off: [0, 1024, 60], low: [1024, 1024, 60], medium: [2048, 2048, 80], high: [2048, 2048, 110], ultra: [4096, 4096, 150] } as Record<string, number[]>)[this.get<string>('gfx.shadows')] ?? [2048, 2048, 110];
    const veh = { low: 25, medium: 45, high: 70, ultra: 110 }[this.get<string>('gfx.vehicles') as Quality] ?? 70;
    const peds = QUALITY_PRESETS[(this.get<string>('gfx.peds') as Quality) ?? 'high']?.crowd ?? base.crowd;
    return {
      ...base,
      pixelRatio: this.num('gfx.scale') || base.pixelRatio,
      msaa: this.num('gfx.aa'),
      drawDistance: dist[0], propsDistance: dist[1],
      vegetation: this.num('gfx.vegetation'),
      shadows: sh[0] > 0, shadowSize: sh[1], shadowRange: sh[2],
      headlightShadows: this.bool('gfx.headlightShadows'),
      bloom: this.bool('gfx.bloom'),
      carInterior: this.bool('gfx.interiors'),
      carNear: veh,
      crowd: peds,
      traffic: this.num('gp.traffic'),
      reflections: this.bool('gfx.reflections'),
      bloomStrength: this.num('gfx.bloomStrength'),
    };
  }
}

export const settings = new Settings();
