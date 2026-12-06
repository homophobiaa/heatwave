/**
 * Weapon pictograms for the HUD: flat side-on silhouettes facing right, drawn in a 64x24 box
 * with `currentColor`, outlined by CSS drop shadows. Keep them simple enough to read at 40 px.
 */
import type { WeaponId } from '../config';

export type WeaponSlot = 'fists' | WeaponId;

const PATHS: Record<WeaponSlot, string> = {
  fists:
    // a fist seen from the front: four finger rolls, the thumb across them, the wrist below
    '<path d="M21 6.5a3 3 0 0 1 5.4-1.8 3 3 0 0 1 5.2-.4 3 3 0 0 1 5.2.4 3 3 0 0 1 5.4 1.8v9c0 2.6-1.8 4.3-4 4.9V23H25v-2.6c-2.4-.7-4-2.6-4-5z"/>' +
    '<path d="M26.4 5v5.5M31.6 4.4v5.6M36.8 5v5.5M23 12.6h11.5c1.5 0 2.3.8 2.3 1.9" fill="none" stroke="rgba(20,10,30,0.6)" stroke-width="1.1" stroke-linecap="round"/>',
  pistol: '<path d="M15 6h34v6H28l-1 1.6h3.2l-1.2 3.4h-5l-2.2 6H13l3.2-11H15zM45 4h3v2h-3z"/>',
  smg:
    '<path d="M13 7h29v7H13zM42 9h11v3H42zM53 8.5h2v4h-2zM29.5 14h5l1.6 9h-5zM19 14h6.5l-2.4 8h-6.3zM2 8h11v3H6v4.5H2z"/>',
  shotgun:
    '<path d="M22 7h41v2.6H22zM34 9.6h15v4.4H34zM15 6.5h9V14h-4.5l-1.8 4h-3.8l1.3-4.5H15zM1 10.5 15 7v7l-3.5.8L1.6 19z"/>',
  rpg:
    '<path d="M5 9h43v6H5zM48 7.5h5.5L63 12l-9.5 4.5H48zM1 7.8h5v8.4H1zM18 15h4.2v6.5H18zM30 15h4.2v6H30zM23 4.5h6V9h-6z"/>',
};

export function weaponIcon(id: WeaponSlot) {
  return `<svg viewBox="0 0 64 24" aria-hidden="true">${PATHS[id]}</svg>`;
}

/** short names under the slot icons */
export const SLOT_LABEL: Record<WeaponSlot, string> = { fists: 'FISTS', pistol: 'PISTOL', smg: 'SMG', shotgun: 'SHOTGUN', rpg: 'BAZOOKA' };
