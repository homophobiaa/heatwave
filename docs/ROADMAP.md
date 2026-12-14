# Heatwave — Roadmap

A practical list, not a promise. There are no deadlines. Heatwave is an experimental tech demo that should be fun ([GAME_DESIGN](GAME_DESIGN.md)); items are ordered by usefulness to that goal, and brainstormed ideas are not commitments.

## Completed

- Development-only GLB/glTF scanning, editable recipe defaults, local Blender car overrides, multi-material instanced props and optional test scenes. See [Local assets](LOCAL_ASSETS.md).

- Procedural world: rounded landmass with a barrier island, ~42 km of hand-authored roads, bridges, an elevated highway with ramps, 1,276 buildings, 567 parked cars.
- Rendering: sky, animated ocean, real-time shadows, bloom and grade, four times of day, night lighting with neon and lit windows.
- Driving: tyre model with weight transfer, gearbox, handbrake drifting, stability assists, collisions, tyre smoke and skid marks, scripted handling tests.
- Cinematic chase camera with drift framing, free-look, four distances, collision avoidance.
- Synthesized audio (engine, tyres, wind, ocean, city, horn, impacts).
- Audio overhaul: cylinder-by-cylinder engine synthesis per layout, forced induction and electric layers, CC0 recordings for footsteps, impacts, glass, scrapes, doors and ambience, Doppler traffic, room reverb.
- HUD, minimap, pause menu with quality presets, loading screen.
- Traffic with signals; pedestrians that dodge; beach crowds; seagulls.
- Detail pass: planters, shade trees, beachwalk, cranes, shore palms.
- On-foot play and taking any parked car.
- Weapons: pistol, SMG and shotgun with aiming, recoil, tracers and impacts; knocked-down and fleeing pedestrians; cars that burn and explode with chain reactions; traffic stops for the walker.
- Every car is drivable (carjack traffic) and destroyable (traffic, parked, left-behind and your own).
- Tuning garages with visual and performance upgrades.
- 31-car roster with distinctive bodies and per-car physics; traffic and parked cars weighted by rarity and district.
- Four car dealerships with a browsing menu, turntable preview, free orbit camera, comparison and delivery bays.
- Authored bodies for four hero cars (G80-, E46-, Ioniq 5 N- and Jesko-class) and new wheels with open spokes, discs and calipers.
- Full-screen map with GPS routing and waypoint; interactive points of interest (garages, dealerships, landmarks) with info panels, waypoints to entrances, a cycling legend, keyboard and gamepad control.
- Opening hood, doors and trunk with modelled engine bays on the authored cars.
- Compact world pass (removed the empty west, rounded coast, new north streets).
- Public repository, CI (typecheck + build), screenshots, agent instructions and project docs.
- Exhaust tuning (five systems, pops and bangs, flames from the real tailpipes, garage rev preview) and the engine-whine fix.
- First person in the car (wheel, hands, gauges, mirror, head motion) and on foot (guns, aiming, reload, fists).
- Tyre tracks and ruts in sand and grass; crash deformation with a free garage repair; clear entrances and knock-over street furniture.

## In progress

- The owner's work queue below. Done so far: hero cars, dealership rework, opening panels with engine bays, interactive map points of interest and sidebar, pause menu and settings. No half-finished code is committed.

## Owner's work queue (in order; keep until done)

Set by the owner; each item ships in verified, playable commits. Details of each request are summarised here so nothing is lost between sessions.

1. **Garage customisation overhaul** (in progress). Done: opening hood, doors and trunk with modelled engine bays on the four authored cars; free orbit and part cameras; liveries, secondary colours and carbon panels; rim size, tyre width, offset, camber, sidewalls, underglow, smoked tail lights and interior colours; shared aero parts (splitters, canards, flares and widebody, diffusers, swan-neck wing, side exit exhausts) that also fit the authored cars. Still to do: interior materials beyond colour. Still to do: free orbit (yaw, pitch, zoom) at all times; part-focused cameras (engine with the hood open, interior with a door open, wheels and brakes, rear for exhaust and diffuser, stance view); new part categories with a real effect (rim size, width and offset, tyres, camber and stance, splitters, canards, diffusers, spoilers, skirts, widebody and fenders, exhausts, carbon parts, paint finishes, secondary colours, liveries, tint and lighting, interior colours and materials). Authored cars must honour the mods (cache by mod key; skip stock parts a mod replaces).
1b. **GTA VI-style map sidebar** (done: Map Index, linked selection, location card, prompts, keyboard/pad focus). Further polish welcome once the real game can be compared directly.
2. **Pause menu and settings overhaul** (done: six tabs, 50 persisted settings with descriptions and resets, 27 rebindable actions, mouse/keyboard/gamepad navigation). Still worth a hand test with a real controller (rumble, stick feel) and a check of the frame-rate cap on real displays.
3. **Vehicle collision overhaul** (done: mass-based rigid-body contacts for parked, loose and traffic cars with sleep/wake, damage by severity; still open: traffic AI driving into wrecks, vertical effects such as roll-overs from side impacts): traffic cars currently fly ~50 m when hit, parked cars act as immovable walls. Give every vehicle mass; promote parked and traffic cars into full simulation on contact and demote them later; impulse response from both masses, velocities, contact point and direction, with restitution, friction and angular impulse; no repeated impulses, wild bounces, instant stops or spinning; light contact feels light, big crashes violent but grounded; weight classes (sports car, SUV, pickup, saloon). Sideswipes, rear-ends, head-ons, pushing stationary cars, pileups. Impact sound, camera shake and damage scale with severity. Investigate whether the custom collision code is enough before replacing anything; test speeds, angles and weight pairs.
4. **Finish the vehicle model overhaul** (done: all 27 get generated lofted bodies with their own lamps, grilles, glass and opening panels; still open: more distinct silhouettes for the low supercars, and triangle cost on real hardware): 27 of 31 cars still use the generic analytic body (`CarProfile`). Audit the roster and author every car (civilian traffic included) to the standard of the four hero cars: recognisable silhouette and proportions, model-specific lamps, grilles, bodywork, glass, roofline, bumpers and aero, open-spoke wheels, interiors, and compatibility with customisation and damage. Inspect rendered models from several angles; not done until no generic bodies remain.
5. **Suspension and vehicle motion refinement** (done: per-wheel springs, dampers and bump stops carry the body; tyre envelope over edges; per-class rates; garage suspension and lowering change them; still open: per-wheel load in the tyre forces, a hand-driven feel check): curbs, sidewalks, bridge joints and uneven ground currently make the car snap, jerk and tilt as a whole. Investigate the fixed step, render interpolation and road/curb collision geometry for root causes, then give each wheel its own spring/damper contact so wheels ride over edges individually with believable compression and rebound. Improve body roll, weight transfer, squat and dive; per-class tuning (soft luxury SUV, economy car, stiff supercar); garage suspension and ride-height mods must change the behaviour; better airborne attitude, landings and bump-stop compression; camera follows height changes smoothly without amplifying jitter. Fix the behaviour itself rather than hiding it with visual smoothing; keep drifting, donuts and responsive handling intact. Test curbs, sidewalks, bridge transitions and rough ground at several speeds.

6. **Vehicle interiors that fit** (done: cabins fitted to each body's own surfaces, `itest()` passes for all 31 cars; still open: richer interior materials, jagged door-panel edges on some generated cars with the doors open): dashboards poked through windscreens and hoods, rear headrests through rear windows. Audit every car, fit dashboards, seats, headrests and wheels to the real geometry; keep customisation, opening panels and see-through glass working; fix the fitting approach, not individual cases.
7. **Ground graphics overhaul** (done: CC0 scanned layers with normals and anti-tiling, procedural cracks, patches, ripples and wet shoreline, instanced grass blades scaled by preset; still open: GPU cost of the grass on real hardware, puddles after rain): asphalt (cracks, patches, wear, roughness), sand (grain, ripples, colour, shoreline), grass with real blades and density, concrete, sidewalks, curbs; natural transitions, normal mapping, close-up detail, less tiling, better distant terrain. Must be obvious in normal play; Ultra genuinely impressive, lower presets fast.
8. **Enterable buildings** (done: 13 venues of 9 kinds with doors, colliders, lights, staff, map entries; still open: upper floors and stairs, NPC customers walking in and out, indoor audio): physically walk into varied, furnished interiors around the map (shops and petrol stations, restaurants and cafés, hotel lobbies, houses, apartments, clubs and bars, warehouses, parking garages) with lighting, doors, collision and clear entrances; reuse components with variety; render and simulate only when needed; keep props and NPCs out of entrances.
9. **Audio overhaul** (done: per-layout AudioWorklet engines, turbo/supercharger/electric layers, CC0 recorded banks with synthesised fallbacks, spatial traffic with Doppler, reverb per space, indoor occlusion, ambience and club music; still open: per-car recorded engines, pedestrian voices, separate transmission whine): the best achievable browser audio, fully autonomous (find, download, process recordings and/or synthesise). Distinct engines per car and configuration (I4, I6, V6, V8, V10, V12, electric; NA, turbo, supercharged), RPM and load layers with crossfades, intake/exhaust/mechanical, turbo spool and blow-off, pops, shifts, start-up and shut-down, transmission, tyres (roll, slip, drift, burnout), wind and road noise; upgrades change the sound. Spatial traffic with Doppler, inside-car/outdoor/indoor acoustics, reverb and occlusion, ocean, wind, city, pedestrians, surface footsteps, impacts by severity and material, scraping, glass, weapons, explosions, garage and dealer ambience; variation, mixing, prioritisation, voice limits, no clipping. Assets not cleared for redistribution stay out of Git, with procedural fallbacks so the repository plays on its own.

## Planned: prebaked asset pipeline (owner-approved; cars started)

The owner wants to move from generating expensive assets at runtime to an optimised, prebaked pipeline, done in a future session on the owner's more powerful PC with Blender. A larger download is fine if loading is fast, the game runs smoothly and it looks clearly better. Weaker PCs currently take about a minute to load and the page looks frozen. Measured baseline and design notes are in [ARCHITECTURE](ARCHITECTURE.md#performance-baseline-and-the-prebake-plan).

Goals, in the owner's order:
1. **Realistic cars made in Blender** (autonomously). *Started:* the baked car pipeline, loader, validator and inspector exist and one car uses them (see ARCHITECTURE, "Baked car bodies"). *Done:* baked bodies for the Kvist Jarl, AMW R3 Competition, AMW A340 and Hanseo Pulse N, from private-use sources that stay out of Git (see ASSET_CREDITS). *Next:* opening panels and garage parts on baked cars, blinking indicators, a driver in the seat, and clean-licence replacements for the four. Cars are among the weakest-looking parts of the game. Each car becomes a GLB with LODs, named parts for the opening panels, wheels, lights and glass, and the slots the garage mods use.
2. **Prebake expensive procedural models**: buildings, vegetation, street furniture, venue interiors and other reusable geometry, exported as GLB/glTF with LODs, shared materials, baked detail and compressed textures (KTX2/Basis, Draco or meshopt).
3. **Precompute static world data** where it pays: terrain, road meshes, collision data, the base map.
4. **World streaming**: load only nearby regions and the assets they use.
5. **Keep what is dynamic**: physics, customisation, deformation, destruction and procedural placement stay at runtime.

Migration order (by measured load cost): car bodies first (already about 70% of loading), then people atlases (memory), then buildings and props, then the road and terrain meshes, then streaming. Each step must leave a playable game, with the procedural path kept as a fallback until its baked replacement is verified.

## Planned: real models for the rest of the world

Staged plan in [ASSET_LIBRARY_PLAN.md](ASSET_LIBRARY_PLAN.md): street props, beach and cafe sets, weapons, venue interiors, more traffic, garage parts, landmarks. Stages 1 to 3 are done (the prop pipeline; a real hydrant, bin and bench; street clutter; beach and cafe dressing). Next is the rest of the street furniture (stage 2b), which needs sources beyond Poly Haven.

## Near-term priorities

1. **Work through the owner's queue above**, one verified, playable checkpoint at a time.
2. **Hand-test the feel.** Play with a real keyboard, mouse and gamepad; retune `CAR_CONFIG`, `CAMERA_CONFIG` and `WEAPON_CONFIG` from real feedback. Nothing so far was tuned by hand.
3. Weapons follow-ups worth considering: shooting from the car, bullet decals, a wanted level with police, a visible driver thrown out when carjacking.
4. Pedestrians bumping into or reacting to the walker (traffic already stops for you).
5. Fix single-sided billboards and highway signs (blank from behind).
6. Hand-test the roster: each car's feel, and the dealership menu with a real mouse and keyboard.
7. Automatic day/night cycle (time of day is currently manual).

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
