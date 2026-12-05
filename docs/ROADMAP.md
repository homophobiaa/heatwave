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
- Full-screen map with GPS routing and waypoint.
- Compact world pass (removed the empty west, rounded coast, new north streets).
- Public repository, CI (typecheck + build), screenshots, agent instructions and project docs.

## In progress

- Nothing is mid-flight in code. Repository documentation and CI setup were completed most recently.

## Near-term priorities

1. **Hand-test the feel.** Play with a real keyboard and gamepad; retune `CAR_CONFIG` and `CAMERA_CONFIG` from real feedback. Nothing so far was tuned by hand.
2. **Weapons ("add guns")**: owner-requested. Decide scope (see [DEVELOPMENT_STATUS](DEVELOPMENT_STATUS.md)), then implement something fun and spectacular rather than deep.
3. Make traffic and pedestrians react to the player on foot (currently they ignore you).
4. Fix single-sided billboards and highway signs (blank from behind).
5. Per-vehicle handling classes so a sedan, SUV and supercar really drive differently.
6. Automatic day/night cycle (time of day is currently manual).

## Planned features

None are formally planned beyond the near-term list. Approved by the owner: weapons.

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
- Traffic and pedestrians ignore the on-foot player.
- Highway billboards and gantry signs are blank from behind.
- No automated tests besides `htest()` and the CI typecheck/build.
- Performance has only been measured in a throttled preview browser; real-hardware numbers are unknown.
- Single large JS bundle; startup world generation blocks for a few seconds (not profiled).
