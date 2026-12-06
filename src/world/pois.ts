import { addPoi } from '../ui/poi';
import { districtAt, MARINA } from './geo';
import { CLASS_LABEL, type VehicleClass } from '../vehicles/VehicleDef';
import type { RoadNetwork } from './roads/RoadNetwork';
import type { Garage } from '../garage/Garages';
import type { Dealer } from '../dealer/Dealers';
import { venueBlurb, type Venue } from './venues/Venues';

/** what every tuning garage does (the garage menu's sections) */
const GARAGE_SERVICES = [
  'Paint: colours and finishes',
  'Wheels: rim designs, colours, brake calipers',
  'Body: spoilers, bumpers, skirts, exhausts',
  'Window tint, headlights, ride height',
  'Performance: engine, turbo, gearbox, brakes, tyres, suspension',
];

const GARAGE_BLURB: Record<string, string> = {
  'Neon Motorworks': 'Paint and chrome under pink neon, a block back from Ocean Drive. Drive in through the roll-up door.',
  'Biscayne Kustoms': 'Downtown body shop for aero, stance and custom paint. Drive in through the roll-up door.',
  'Little Havana Speed': 'Old-school speed shop on the west side: engines, turbos and suspension. Drive in through the roll-up door.',
};

const CLASS_ORDER: VehicleClass[] = ['economy', 'utility', 'suv', 'executive', 'classic', 'muscle', 'sports', 'electric', 'luxury', 'super', 'hyper'];

/** landmarks: an icon spot and a point near where you can stop (snapped to the nearest road) */
const LANDMARKS = [
  {
    id: 'marina', name: 'Bayside Marina', icon: 'anchor' as const,
    at: { x: (MARINA.x0 + MARINA.x1) / 2, z: MARINA.z1 - 40 }, door: { x: (MARINA.x0 + MARINA.x1) / 2, z: MARINA.z1 + 20 },
    blurb: 'Yachts and fishing boats along the docks on Leonida Bay, with Palm Island across the water.',
  },
  {
    id: 'beach', name: 'Vice Beach', icon: 'sun' as const,
    at: { x: 860, z: 60 }, door: { x: 800, z: 60 },
    blurb: 'Miles of sand and turquoise surf along the Atlantic, one step off Ocean Drive.',
  },
];

/** register the world's places on the map; call once the garages and dealerships exist */
export function registerPois(net: RoadNetwork, garages: Garage[], dealers: Dealer[], venues: Venue[] = []) {
  const where = (x: number, z: number) => districtAt(x, z);
  garages.forEach((g, i) => {
    const d = where(g.front.x, g.front.z);
    addPoi({
      id: `garage-${i}`, name: g.name, category: 'garage', icon: 'spray', x: g.x, z: g.z, entrance: g.front,
      district: d.name, sub: d.sub, blurb: GARAGE_BLURB[g.name] ?? 'Tuning garage. Drive in through the roll-up door.',
      listTitle: 'Services', list: GARAGE_SERVICES,
    });
  });
  dealers.forEach((dl, i) => {
    const d = where(dl.front.x, dl.front.z);
    const counts = new Map<VehicleClass, number>();
    for (const v of dl.stock) counts.set(v.class, (counts.get(v.class) ?? 0) + 1);
    const list = CLASS_ORDER.filter((c) => counts.has(c)).map((c) => `${CLASS_LABEL[c]} · ${counts.get(c)}`);
    addPoi({
      id: `dealer-${i}`, name: dl.name, category: 'dealer', icon: 'car', x: dl.x, z: dl.z, entrance: dl.front,
      district: d.name, sub: d.sub,
      blurb: `${dl.tagline.charAt(0)}${dl.tagline.slice(1).toLowerCase()}. ${dl.stock.length} models on sale. Stop on the forecourt or walk in to browse.`,
      listTitle: 'Vehicle types', list,
    });
  });
  venues.forEach((v, i) => {
    const d = where(v.door.x, v.door.z);
    const name = v.name && v.kind !== 'house' ? v.name : v.kind === 'house' ? `House on ${d.name}` : v.kind;
    addPoi({ id: `venue-${i}`, name, category: 'place', icon: 'door', x: v.x, z: v.z, entrance: v.front, district: d.name, sub: d.sub, blurb: venueBlurb(v.kind) });
  });
  for (const L of LANDMARKS) {
    const n = net.nearest(L.door.x, L.door.z, 400);
    const d = where(L.at.x, L.at.z);
    addPoi({
      id: L.id, name: L.name, category: 'landmark', icon: L.icon, x: L.at.x, z: L.at.z,
      entrance: n ? { x: n.x, z: n.z } : L.door, district: d.name, sub: d.sub, blurb: L.blurb,
    });
  }
}
