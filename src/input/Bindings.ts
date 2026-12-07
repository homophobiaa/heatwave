import { settings } from '../core/Settings';

/**
 * Rebindable keyboard/mouse actions. Each action has up to two codes (primary, secondary),
 * stored in settings as `key.<action>` = "CodeA,CodeB" only when changed from the default.
 * Menu keys (Esc, F3, F4, the map and garage menus' own navigation) stay fixed.
 */
export interface ActionDef { id: string; label: string; group: string; keys: string[] }

export const ACTIONS: ActionDef[] = [
  { id: 'accelerate', label: 'Accelerate', group: 'Driving', keys: ['KeyW', 'ArrowUp'] },
  { id: 'brake', label: 'Brake / reverse', group: 'Driving', keys: ['KeyS', 'ArrowDown'] },
  { id: 'steerLeft', label: 'Steer left', group: 'Driving', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'steerRight', label: 'Steer right', group: 'Driving', keys: ['KeyD', 'ArrowRight'] },
  { id: 'handbrake', label: 'Handbrake', group: 'Driving', keys: ['Space'] },
  { id: 'horn', label: 'Horn', group: 'Driving', keys: ['KeyH'] },
  { id: 'lights', label: 'Headlights', group: 'Driving', keys: ['KeyL'] },
  { id: 'reset', label: 'Reset to road', group: 'Driving', keys: ['KeyR'] },
  { id: 'carMenu', label: 'Vehicle menu (doors, bonnet, boot)', group: 'Driving', keys: ['KeyX'] },
  { id: 'camera', label: 'Change camera', group: 'Camera', keys: ['KeyC'] },
  { id: 'lookBack', label: 'Look back', group: 'Camera', keys: ['KeyV'] },
  { id: 'enterExit', label: 'Enter / exit vehicle', group: 'General', keys: ['KeyF', 'Enter'] },
  { id: 'interact', label: 'Interact (dealerships)', group: 'General', keys: ['KeyE'] },
  { id: 'map', label: 'Map', group: 'General', keys: ['KeyM', 'Tab'] },
  { id: 'timeOfDay', label: 'Cycle time of day', group: 'General', keys: ['KeyT'] },
  { id: 'forward', label: 'Walk forward', group: 'On foot', keys: ['KeyW', 'ArrowUp'] },
  { id: 'back', label: 'Walk back', group: 'On foot', keys: ['KeyS', 'ArrowDown'] },
  { id: 'left', label: 'Walk left', group: 'On foot', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: 'Walk right', group: 'On foot', keys: ['KeyD', 'ArrowRight'] },
  { id: 'sprint', label: 'Sprint', group: 'On foot', keys: ['ShiftLeft', 'ShiftRight'] },
  { id: 'jump', label: 'Jump / climb', group: 'On foot', keys: ['Space'] },
  // C, not Ctrl: Ctrl+W would close the browser tab while walking
  { id: 'crouch', label: 'Crouch', group: 'On foot', keys: ['KeyC'] },
  { id: 'shoot', label: 'Shoot', group: 'Weapons', keys: ['Mouse0'] },
  { id: 'aim', label: 'Aim / lock on (unarmed)', group: 'Weapons', keys: ['Mouse2'] },
  { id: 'guard', label: 'Guard (unarmed)', group: 'Weapons', keys: ['Mouse1'] },
  { id: 'reload', label: 'Reload', group: 'Weapons', keys: ['KeyR'] },
  { id: 'kick', label: 'Kick (unarmed)', group: 'Weapons', keys: ['KeyQ'] },
  { id: 'unarmed', label: 'Unarmed', group: 'Weapons', keys: ['Digit1'] },
  { id: 'weapon1', label: 'Pistol', group: 'Weapons', keys: ['Digit2'] },
  { id: 'weapon2', label: 'SMG', group: 'Weapons', keys: ['Digit3'] },
  { id: 'weapon3', label: 'Shotgun', group: 'Weapons', keys: ['Digit4'] },
  { id: 'weapon4', label: 'Bazooka', group: 'Weapons', keys: ['Digit5'] },
];

const BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));

/** keys the player cannot take: they open menus or tools */
export const RESERVED = ['Escape', 'F3', 'F4', 'F5', 'F11', 'F12'];

/** current codes for an action (an empty slot is '') */
export function keysOf(id: string): string[] {
  const raw = settings.getRaw(`key.${id}`);
  if (typeof raw === 'string') return raw.split(',');
  return BY_ID.get(id)?.keys ?? [];
}

export function isDefault(id: string) { return settings.getRaw(`key.${id}`) === undefined; }

/** set one slot (0 primary, 1 secondary); '' clears it */
export function bind(id: string, slot: number, code: string) {
  const k = [...keysOf(id)];
  while (k.length < 2) k.push('');
  k[slot] = code;
  const def = BY_ID.get(id)?.keys ?? [];
  const same = k.filter(Boolean).join(',') === def.join(',');
  settings.setRaw(`key.${id}`, same ? undefined : k.join(','));
}

/** other actions in the same context that already use a code (driving and on foot share keys on purpose) */
export function conflicts(id: string, code: string): ActionDef[] {
  const a = BY_ID.get(id);
  if (!a || !code) return [];
  // the camera keys only act in a car, so on-foot actions may share them
  const ctx = (g: string) => (g === 'On foot' || g === 'Weapons' ? 'foot' : g === 'Driving' || g === 'Camera' ? 'car' : 'any');
  const mine = ctx(a.group);
  return ACTIONS.filter((b) => b.id !== id && keysOf(b.id).includes(code) && (mine === 'any' || ctx(b.group) === 'any' || ctx(b.group) === mine));
}

/** a code as a short readable label */
export function keyLabel(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  const named: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', Enter: 'Enter', Tab: 'Tab',
    ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt',
    Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5',
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
    CapsLock: 'Caps', Backspace: 'Backspace',
  };
  return named[code] ?? code;
}
