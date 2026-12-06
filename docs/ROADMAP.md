# Heatwave — Roadmap

A practical list, not a promise. There are no deadlines. Heatwave is an experimental tech demo that should be fun ([GAME_DESIGN](GAME_DESIGN.md)); items are ordered by usefulness to that goal, and brainstormed ideas are not commitments.

## Completed

- Procedural world: rounded landmass with a barrier island, ~42 km of hand-authored roads, bridges, an elevated highway with ramps, 1,276 buildings, 567 parked cars.
- Rendering: sky, animated ocean, real-time shadows, bloom and grade, four times of day, night lighting with neon and lit windows.
- Driving: tyre model with weight transfer, gearbox, handbrake drifting, stability assists, collisions, tyre smoke and skid marks, scripted handling tests.
- Cinematic chase camera with drift framing, free-look, four distances, collision avoidance.
- Synthesized audio (engine, tyres, wind, ocean, city, horn, impacts).
- HUD, minimap, pause menu with quality presets, loading screen.
- Traffic with signals; pedestrians that dodge; beach crowds; seagulls.
- Detail pass: planters, shade trees, beachwalk, cranes, shore palms.
- On-foot play and taking any parked car.
- Weapons: pistol, SMG and shotgun with aiming, recoil, tracers and impacts; knocked-down and fleeing pedestrians; cars that burn and explode with chain reactions; traffic stops for the walker.
- Every car is drivable (carjack traffic) and destroyable (traffic, parked, left-behind and your own).
- Tuning garages with visual and performance upgrades.
- 31-car roster with distinctive bodies and per-car physics; traffic and parked cars weighted by rarity and district.
- Four car dealerships with a browsing menu, turntable preview, comparison and delivery bays.
- Full-screen map with GPS routing and waypoint.
- Compact world pass (removed the empty west, rounded coast, new north streets).
- Public repository, CI (typecheck + build), screenshots, agent instructions and project docs.

## In progress

- Nothing is mid-flight in code. The vehicle roster, dealerships and cleanup rules were completed most recently.

## Near-term priorities

1. **Hand-test the feel.** Play with a real keyboard, mouse and gamepad; retune `CAR_CONFIG`, `CAMERA_CONFIG` and `WEAPON_CONFIG` from real feedback. Nothing so far was tuned by hand.
2. Weapons follow-ups worth considering: shooting from the car, bullet decals, a wanted level with police, a visible driver thrown out when carjacking.
3. Pedestrians bumping into or reacting to the walker (traffic already stops for you).
4. Fix single-sided billboards and highway signs (blank from behind).
5. Hand-test the roster: each car's feel, and the dealership menu with a real mouse and keyboard.
6. Automatic day/night cycle (time of day is currently manual).

## Planned features

None are formally planned beyond the near-term list.

## Experimental ideas

Not commitments; pick what is exciting:

- Police and wanted-level chases; helicopters.
- Races, time trials, stunt jumps, speed cameras.
- Weather (rain, storms), wet-road reflections.
- Original synthesized radio stations.
- Crash deformation and richer destruction; ragdoll pedestrians.
- Boats and motorbikes; more vehicle types.
- Photo mode, replay camera, cinematic flythrough.
- More districts, interiors, a port or airport.
- Procedural missions or sandbox toys that make the demo more entertaining.
- Optional static hosting (for example GitHub Pages) so the demo can be played from a link. Deliberately not set up yet.

## Known issues

- Handling and camera feel have not been verified by hand (only by scripted runs).
- All cars share the supercar's physics and collision box.
- Pedestrians ignore the walker unless shot or near gunfire.
- Beach-goers are static and cannot be hit.
- Highway billboards and gantry signs are blank from behind.
- No automated tests besides `htest()` and the CI typecheck/build.
- Performance has only been measured in a throttled preview browser; real-hardware numbers are unknown. Run the benchmark (F4) on the target PC to get them.
- Single large JS bundle; startup world generation blocks for a few seconds (not profiled).
