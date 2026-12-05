# Heatwave

An experimental open-world browser game inspired by GTA VI, built with Three.js.

Cruise a sun-drenched, neon-lit Vice City in a procedural supercar: Art Deco hotels on Ocean Drive, a glass downtown, causeway bridges over turquoise water, an elevated Turnpike and winding suburban streets. Everything — cars, palms, buildings, sky, ocean, audio — is generated procedurally at load time, so there are no external assets, API keys or backend.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build in dist/
```

Requires Node 18+ and a browser with WebGL2.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate (brakes while reversing) |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Handbrake (starts a drift) / jump on foot |
| C | Cycle camera (standard / far / close / bumper) |
| Mouse | Free-look (click the game to lock the pointer) |
| V | Look behind |
| H | Horn |
| L | Headlights |
| T | Cycle time of day (golden hour → sunset → night → afternoon) |
| R | Reset onto the nearest road |
| F | Get out of / into a car (any parked car works) |
| Shift | Sprint on foot |
| M / Tab | Full-screen map: drag to pan, scroll to zoom, click to set a GPS waypoint, right-click to clear |
| Esc | Pause menu (graphics, time of day, volume, units) |

Gamepad: RT/LT throttle and brake, left stick steer, A/RB handbrake, right stick look, Y get in/out, Back opens the map.

## What's in the world

The map is roughly 3.6 km across, with a rounded outer coastline surrounded by open ocean.

- **Ocean Drive / Vice Beach** – Art Deco hotels with neon, café seating, a palm promenade and beach with lifeguard towers.
- **Collins Avenue** – balconied condo towers.
- **Downtown** – glass skyscrapers, signalised grid, planted-median boulevards, construction cranes.
- **MacArthur & Venetian causeways** – arched bridges over the bay.
- **Leonida Turnpike** – elevated six-lane loop with on/off ramps.
- **Coral Heights** – winding residential streets, houses with pools and driveways.
- **Bayside Marina, Palm Island, Edgewater, Little Havana, Sunset Shores** – docks and yachts, luxury homes, strip malls and outer beaches.

Plus civilian traffic that obeys signals, pedestrians who dodge your car, beach-goers, seagulls, and a GPS that routes over the real road graph.

## Code layout

```
src/config.ts              tuning: car handling, camera, quality presets, palette
src/core/Game.ts           main loop (fixed 120 Hz physics), modes, HUD wiring
src/vehicles/              VehiclePhysics (tyres, weight transfer, gearbox), CarModel, tyre effects
src/player/OnFoot.ts       on-foot character controller
src/camera/ChaseCamera.ts  chase camera and on-foot camera
src/world/                 coastline, terrain & ocean, buildings, props, vegetation, pedestrians, world assembly
src/world/roads/           road graph data, network queries, road mesh generation
src/traffic/Traffic.ts     instanced lane-following traffic
src/rendering/             sky, lighting and post-processing, facade shader, sign atlases
src/audio/AudioSystem.ts   synthesized engine, tyres, wind, ocean, horn, impacts
src/ui/                    minimap, full-screen map and GPS routing
src/physics/Colliders.ts   static collision grid shared by cars, camera and pedestrians
```

Handling, camera and graphics-quality values all live in [`src/config.ts`](src/config.ts). In development (`npm run dev`) you can run `htest()` in the browser console to execute scripted handling tests (acceleration, slalom, lane change, drift, braking).

## Not implemented yet

Weapons, police, missions and wanted levels, additional drivable vehicle handling classes (every car currently drives like the supercar), and indoor spaces.

## License and credits

Heatwave is released under the [GNU General Public License v3.0](LICENSE).

- [Three.js](https://threejs.org/) — MIT License
- [Oswald](https://fontsource.org/fonts/oswald) and [Inter](https://fontsource.org/fonts/inter) fonts via Fontsource — SIL Open Font License 1.1
- [Vite](https://vitejs.dev/) and [TypeScript](https://www.typescriptlang.org/) — build tooling (MIT / Apache-2.0)

All models, textures, sounds and map data are original and generated procedurally; no assets from any commercial game are included. "Leonida" and "Vice City" are used only as fictional setting names. Heatwave is an independent fan-inspired project and is not affiliated with or endorsed by Rockstar Games or Take-Two Interactive.
