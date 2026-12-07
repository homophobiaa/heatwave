import { Part, bit, type Look } from './Body';

/**
 * Each realistic person's outfit in the crowd's terms, so the cheap mid-distance body a walker
 * turns into further away keeps their skin, clothes and hair colours (and roughly their cut).
 * Keyed by the ids in scripts/build_characters.py.
 */
const B = bit(Part.Brows);
const m = (mask: number, skin: number, top: number, bottom: number, shoes: number, hair: number, build = 1): Omit<Look, 'height'> => ({ mask: mask | B, skin, top, bottom, shoes, hair, accent: top, build });
const TM = bit(Part.TorsoM), TF = bit(Part.TorsoF), SS = bit(Part.SleeveShort), SL = bit(Part.SleeveLong), TR = bit(Part.Trousers), SH = bit(Part.Shorts);

export const PEOPLE_LOOKS: Record<string, Omit<Look, 'height'>> = {
  jogger_m: m(TM | SL | TR | bit(Part.HairBuzz), 0x6b4226, 0x1a73bf, 0x1f1f24, 0xf2f2f2, 0x0a0806, 1.02),
  beach_f: m(bit(Part.Bikini) | bit(Part.HairBun), 0xe8b894, 0xf25a4d, 0xf25a4d, 0xe6d9bf, 0xc9a66b),
  dress_f: m(TF | bit(Part.Dress) | bit(Part.HairCurly), 0x6b4226, 0xfab333, 0xfab333, 0xbf8c59, 0x0a0806, 1.04),
  retiree_m: m(TM | SS | TR | bit(Part.HairShort), 0xf0cdb0, 0x8cc7eb, 0xbfad85, 0x59381f, 0xc8c6c0, 1.03),
  casual_m: m(TM | SS | TR | bit(Part.HairShort), 0xe8b894, 0xebebe6, 0x3d5a80, 0xd9d9d9, 0x0a0806),
  skirt_f: m(TF | bit(Part.Skirt) | bit(Part.HairLong), 0xf0cdb0, 0xfaf2e6, 0x338c99, 0xe6d9cc, 0x0a0806, 0.96),
  swimmer_m: m(TM | SH | bit(Part.HairShort), 0xd9a07a, 0xd9a07a, 0x1a8ca6, 0xd9a07a, 0x4a3020, 1.06),
  business_f: m(TF | SL | TR | bit(Part.HairShort), 0xf0cdb0, 0x2a2a35, 0x2a2a35, 0x151515, 0x6b2c12),
  business_m: m(TM | SL | TR | bit(Part.HairBuzz), 0x6b4226, 0x22252e, 0x22252e, 0x151515, 0x0a0806, 1.04),
  runner_f: m(bit(Part.CropTop) | TR | bit(Part.HairPony), 0x6b4226, 0xf24d99, 0x1a1a1f, 0xf2f2f2, 0x0a0806),
  tee_m: m(TM | SS | TR | bit(Part.HairShort), 0xd9a07a, 0x268c9e, 0x59614d, 0x262626, 0x0a0806),
  granny_f: m(TF | bit(Part.Dress) | bit(Part.HairShort), 0xf0cdb0, 0x99d9bf, 0x99d9bf, 0xebe6d9, 0x8a8884, 1.05),
  elder_m: m(TM | SL | TR | bit(Part.HairBuzz), 0x4a2c1d, 0xf7f2e0, 0x8c806b, 0x40261a, 0x8a8884),
  tiedye_f: m(TF | SH | bit(Part.HairShort), 0xe8b894, 0xc77dff, 0x4a6fa5, 0xd9b380, 0x0a0806),
  heavy_m: m(TM | SS | TR | bit(Part.HairShort), 0xf0cdb0, 0x334d8c, 0x998c73, 0x262626, 0x4a3020, 1.16),
  swim_f: m(bit(Part.Bikini) | bit(Part.HairWavy), 0xd9a07a, 0x2699b3, 0x2699b3, 0xf28066, 0x1a120c),
  worker_m: m(TM | SL | TR | bit(Part.HairShort), 0xd9a07a, 0x3b4a6b, 0x3b4a6b, 0x262626, 0x0a0806, 1.06),
};

/** who can be on the beach */
export const BEACH_PEOPLE = new Set(['beach_f', 'swimmer_m', 'swim_f', 'runner_f', 'jogger_m']);
