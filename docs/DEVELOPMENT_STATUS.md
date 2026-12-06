# Heatwave — Development Status

A living handoff. Keep it current and short; history belongs in [CHANGELOG](../CHANGELOG.md).

## Current state

Playable, public, and documented. Launching shows a Heatwave title over the Ocean Drive scene; clicking starts a drive in a pink supercar on Ocean Drive at golden hour. On foot the player now has three guns. The full feature set is listed in [GAME_DESIGN](GAME_DESIGN.md) section 6. The code is ~16,000 lines of TypeScript ([ARCHITECTURE](ARCHITECTURE.md)). `main` is pushed to https://github.com/homophobiaa/heatwave; CI runs `npm ci`, `npm run typecheck` and `npm run build`.

## Most recently completed

1. **Dealership browsing rework** (`DealerMenu`): free orbit (drag yaw and pitch, wheel zoom, Q/E/R/F, +/-) that stops the drift and turntable until a view is picked again; camera limited by `Dealers.cameraReach` (analytic room box and prop boxes in the showroom frame; mesh raycasts cost ~89 ms against merged world meshes and were dropped); clickable category tabs, view chips (1-5), named swatches, key-hint bar, list scroll kept; canvas clicks in the showroom no longer request pointer lock; narrow-window layout.
1. **Authored car bodies** (`src/vehicles/body/`): a lofted body surface from side- and plan-view curves (`Body.ts`), projected features (decals, rings, walls, bosses) and shared 3D parts (`Kit.ts`, `parts.ts`), and one file per model in `models/`. Done: `g80` (r3comp), `e46` (r3csl), `ioniq5n` (pulse), `jesko` (jarl). Built once per LOD and cached.
1. **Wheels** (`src/vehicles/Wheel.ts`): swept spokes with real openings, brake disc, caliper and barrel; 11 designs (`RIM_STYLES`), per-car stock design, rim size and colour (`CarShape.wheel`).
1. **Garage and title fixes**: the car is held (`VehiclePhysics.held`) and glided into place in tuning bays and showrooms instead of being braked, so it no longer creeps or revs; R revs it in the garage. The title orbit camera only runs before the game starts.
1. **Loose-car cleanup** (`Game.cleanupLoose`, `CLEANUP_CONFIG`): every 2 s, burnt wrecks older than 75 s, ordinary loose cars beyond 650 m and the farthest beyond a cap of 10 are removed (colliders disabled, geometry disposed); nothing within 120 m, never a garage-customised car or the currently saved car. Dealer-delivered cars are protected while they are the saved car.
1. **Car dealerships** (`src/dealer/`): four showrooms placed by the shared `findPlot` (`src/world/plots.ts`, extracted from `Garages`), themed stock lists (`DEALER_CONFIG.sites`), lazy merged display cars, a turntable `CarVisual`, a salesperson, `DealerMenu` (categories, paints, five camera views, comparison, measured 0–100 and quarter mile), delivery to a free bay, radar and map blips. `mergeGeos` moved to `src/utils/mergeGeos.ts`.
1. **Roster traffic** (`src/vehicles/Spawner.ts`): traffic and parked cars pick roster models by rarity weight and district (`trafficDistrict` maps `districtAt` names to beach/marina/downtown/residential/industrial/highway). Traffic instanced meshes are built per model on first use, sized by weight, and hidden (no draw call) when empty; only the body casts a shadow. Each 90 m parked-car block draws from at most four models to bound draw calls. Occasional custom cars (lowered, tinted, bright paint) keep those mods when carjacked.
1. **31-car roster** (`roster.ts`): distinctive bodies per car (tapers, flares, beds, panel van, scoops, headlight/grille/tail styles) and per-car specs; `htestAll()` prints the roster handling table.
1. **Vehicle definitions and per-vehicle physics** (`VehicleDef.ts`, `Vehicles.ts`, `roster.ts`): spec-sheet definitions turned into physics by `configFor`; RWD/FWD/AWD drive, power-limited torque curves, per-car roll softness; engine sound follows cylinders and rev range; the current five bodies are the first five roster cars. Garage upgrades scale the car's own base.
1. **Performance pass**: the shaped low beam no longer renders its shadow map while it is dark (`shadow.autoUpdate` follows the lights, so there is no shader recompile); Ultra's pixel ratio went from 1.5 to 1.25; a Render scale row in the pause menu (Preset, 67–150 %, `RENDER_SCALES`, saved as `heatwave.renderScale`; benchmark runs ignore it).
1. **Tuning garages** (`src/garage/`): physical garages placed before buildings (`GARAGE_CONFIG.sites`), roll-up doors, entry by driving into the bay, `GarageMenu` with live preview and framing cameras, visual mods (`CarMods`) and performance upgrades (`src/vehicles/Performance.ts`, applied to `VehiclePhysics.C`), saved in localStorage (`heatwave.garage.v1`). Radar and map blips (`src/ui/Blips.ts`).
1. **Car models** (`src/vehicles/CarProfile.ts`, `CarDetails.ts`, `CarMods.ts`): analytic body profile, full exterior detail, mod-ready build options, near/far LODs for traffic and parked cars, tinted see-through windows with an interior on High/Ultra (`QUALITY_PRESETS.carInterior`, `carNear`).
1. **Characters** (`src/characters/`): one detailed procedural body (15 bones) with mask-based outfit parts, three LODs, and a shader-animated instanced crowd; the player is the same body as a posable bone hierarchy. Pedestrian LOD counts are in the F3 overlay.
1. **Performance tools**: F3 overlay (`src/ui/PerfOverlay.ts`, `src/core/Perf.ts`) with measured frame, CPU, GPU and per-system timings and world/render counters; F4 seeded benchmark (`src/core/Benchmark.ts`) with stored, compared results.
1. **Fixes pass (autonomous session)**: night roads now look lit rather than covered by solid light slabs (multiply-style lamp pools; shaped, shadowed low beam on High/Ultra); bridge, ramp and junction surfaces are smooth (no wobble at the ends); handling is more consistent (drift assists blend in and out instead of switching, friction circle and load sensitivity so braking in a corner no longer spins the car, centring the wheel ends a drift smoothly); on-foot jumping reworked (`FOOT_CONFIG`).
1. **Wheels and drifting**: real wheels (rounded tyre, tread, spoked rim, hub, lug nuts; open arch liners fix the "one long tyre" look) on every car; deeper, steadier drifts; throttle + brake power-brake that swings the tail around the front axle; new lit tyre smoke driven by tyre heat, with a pause-menu amount setting (`TYRE_SMOKE`).
1. **Every car drivable and destroyable**: carjacking traffic (F), and parked, left-behind and own cars that burn and explode with chain reactions (`src/vehicles/CarDamage.ts`). Fixed a growing light count when taking cars.
2. **Weapons** (arcade scope, chosen by the agent since the owner left scope open): pistol, micro SMG and pump shotgun on foot; aim, hip fire, reload, recoil, spread; muzzle flash light, tracers, impacts; pedestrians knocked down and fleeing; traffic that panics, burns and explodes with chain reactions; traffic stops for the walker; crosshair and ammo HUD; synthesized gun sounds. Code in `src/weapons/`, tunables in `WEAPON_CONFIG`/`COMBAT_CONFIG`.
3. Project named Heatwave, published to GitHub with a layered commit history; repository, CI, agent instructions and the `docs/` set.
4. Before that: compact-world pass, full map with GPS, on-foot play and car swapping, detail pass, handling and camera polish.

## Current priorities

See [ROADMAP](ROADMAP.md) near-term list: hand-test feel (now including guns), weapon follow-ups, pedestrians reacting to the walker, billboards, per-vehicle handling, day/night cycle.

## Unfinished implementation work

- From the owner's quality brief, still to do: deeper customisation (more part categories, opening hood, doors and trunk with an engine bay and interior previews, part-focused cameras), and an interactive points-of-interest layer on the map (hoverable icons, info panels, waypoints, legend, minimap parity).
- Only four cars have authored bodies; the other 27 still use the older analytic profile (`CarProfile`).

## Known bugs and limitations

- Highway billboards and overhead signs look blank/dark from behind (single-sided faces); seen in the drift screenshot.
- Pedestrians react to the car and to gunfire, but not to the walker bumping into them. Traffic stops for the walker but does not steer around them.
- Guns: no shooting from cars; beach-goers cannot be hit; no bullet decals.
- Character open-shirt sleeves in a contrasting accent colour can read as slightly puffy at a distance; crowd shadows are cast only by the near and medium LODs.
- Carjacking has no visible driver; the traffic car simply becomes yours.
- A burning car's fire and smoke share pooled particles, so many simultaneous wrecks thin each other out.
- Authored bodies: the E46-class side view reads a little plain (its shoulder crease is subtle), and the Pulse 5 N's angular arch cladding was left out because decals cannot cross the arch cut-out.
- Explosions very close to the camera at night still bloom out most of the frame for a moment (by design it is a flash, but it may be too much).
- Traffic cars knocked off their lane (crashes, explosion shoves) stay where they stop until they despawn out of sight.
- Every car uses a collision box.
- Time of day changes only on request (T or pause menu).
- Taking a parked car leaves your previous car parked in place; the list of abandoned cars is unbounded in memory (tiny, but not capped).
- Edgewater North streets (added in the compact-world pass) were verified as connected in the road graph and visible on the map but have not been driven end to end.

## Technical debt

- No unit tests; verification relies on `htest()`, scripted browser runs and screenshots.
- `Game.ts` (≈640 lines) mixes loop, modes, HUD, enter/exit, GPS and weapon wiring; it is now worth splitting (HUD and on-foot/weapon input are the natural pieces).
- Magic numbers remain in some generators (`Buildings.ts`, `Props.ts`, `Detail.ts`); only handling, camera and quality are centralised in `config.ts`.
- Some early commits do not build on their own (the history is layered by subsystem, not reconstructed per feature); only later commits build.
- Source of truth for "what is on the map" is split between `roadData.ts` and generators; there is no editor.

## Testing results (what was actually run)

- **Dealership rework (in-app pane; real clicks through the pane plus scripted keys)**: clicked a category tab, a car row and a swatch; dragged to orbit and scrolled to zoom (orbit, pitch and zoom changed, the turntable stopped, the "Free orbit · reset" chip appeared). With the orbit pushed behind a planter the camera stopped 3.6 m from the car, in front of it; a whole frame cost 3.6 ms in the pane with the analytic limit against ~96 ms with mesh raycasts. Keyboard: ↓, →, X, 3, Q and Enter changed car, category, paint and view, took over the camera and delivered the car, which then drove off (47 km/h after 2 s). Checked at 1280x720 and 760x700. Not tested with a real mouse and keyboard by hand.
- **Authored bodies (in-app pane; scripted close-ups from front, rear, side and three-quarters at golden hour)**: all four render without holes or inverted faces. Build times near/far LOD (first build, cached after): E46 229/89 ms, Pulse 346/77 ms, Jarl 197/55 ms, G80 ~530 ms near. Triangles near LOD: G80 ~56k, E46 ~50k, Pulse ~64k, Jarl ~60k (Pulse trim fell from 55k to 40k after coarsening flat decals). Compared by eye against the real cars' published proportions and design cues; night frames of the new bodies were not checked.
- **Garage hold (scripted)**: zero drift over 15-20 s for five cars, engine off when idle, revs to ~5,450 rpm with R, drives normally after leaving.

- **Loose-car cleanup (scripted)**: promoted 14 parked cars into loose cars at the spawn and marked one customised. All 14 stayed while the player was nearby; 321 m away the count dropped to 10; 1,156 m away only the customised car remained. A wreck 150-400 m away stayed until it had been burnt for 75 s, then went; a car set as the saved car beside it stayed. No console errors.
- **Dealerships (scripted in the in-app pane)**: all four sites found plots; the garages' positions are identical before and after the plot-finder extraction, and a car stopped in a garage bay still opens the tuning menu. Walked in through the Vice Motors entrance on foot (the prompt appeared inside), opened the menu with E, changed category, car and paint with key events, and took delivery: the Sternhaus Imperator S appeared in the first bay facing the road with its own mass, the old car stayed parked, the save updated, and the car drove straight out onto Ocean Drive. Stopping a car on the forecourt also offers browsing. Frames checked by day, at golden hour and at night (the showroom glows; light spill onto the forecourt is moderate). Draw calls: +1 at the spawn and +83 looking straight at Vice Motors (was +148 before merging the display cars). No console errors. Menu feel with a real mouse and keyboard was not tested by hand; the pane is only 1024 px wide, where the two panels crowd the car.
- **Roster traffic (in-app pane at High, afternoon, six fixed spots; scene counts, not frame rates)**: total draw calls 472/436/439/293/484/515 vs 452/420/427/263/476/518 before (the old 4-shape traffic). Traffic costs 48-64 calls (was a constant 36); parked cars cost the same or fewer (24-61 vs 24-83). 20k-sample pick distributions match the weights per district. Captured frames show roster models in traffic (including a custom R3 Competition) and parked along the kerb. Took a parked car (became the Volta Sigma with its own mass) and carjacked a custom traffic Vireo (kept its drop and tint, drove off). No console errors. Feel not tested by hand.
- **Roster handling (`htestAll()`, scripted)**: 0-60 mph from 2.95 s (Kvist Jarl) to 10.8 s (Porter van); power turns stay at or below 0.18 slip and every handbrake drift recovers for all 31 cars.
- **Per-vehicle physics (`htestAll()`, scripted flat road)**: 0-60 mph Saetta (RWD V10) 3.9 s, Stallion (RWD V8) 4.7 s, Cordillera (AWD SUV) 5.5 s, Civetta (FWD hot hatch) 5.7 s, Meridian (FWD sedan) 7.3 s; 30 m/s stop 2.5-3.0 s; slalom and lane change stay at 0.05-0.13 slip for all; handbrake drifts 1.04 (RWD), 0.69 (AWD), 0.33-0.38 (FWD) and all recover. Power-brake donut settles at ~2.0 rad/s (Saetta), 1.8 (Stallion), 1.3 (AWD), ~0.67 (FWD). Took a parked compact (became the FWD Civetta with its own physics and a name toast); front-drive burnout smoke checked in a captured frame. Feel not tested by hand.
- **Performance pass (in-app pane at High, Ocean Drive spawn; scene counts, not frame rates)**: in daylight with the headlights off, the frame went from ~604 draw calls / 3.20 M triangles to ~522 / 2.61 M (the low beam's shadow pass skipped). The sun shadow pass accounts for ~160 calls and ~0.72 M triangles; the rest is spread across world groups with no single outlier. At night the beam and its shadows still render (frame checked). The render-scale buttons change the renderer's pixel ratio live and persist. No frame-rate claims: the pane's FPS says nothing about the owner's PC.
- **Performance overlay and benchmark (in-app browser pane, 556x1316 at High, which the pane throttles to ~30 fps; not real-hardware numbers)**: F3 overlay shows measured values for every line; GPU timer queries are available in this Chromium (scene render ~5-6 ms), CPU frame ~2.5 ms, ~440 draw calls and ~3 M triangles. Two consecutive benchmark runs gave identical per-scene draw calls and triangles (447/334/486/501) and CPU/GPU times within about 3%, so runs are comparable. FPS figures from the pane are vsync/throttle-limited and say nothing about the owner's PC.
- **Jumping (scripted on foot on Ocean Drive)**: standing and running jumps peak at ~0.9 m with ~0.5 s airtime (was 1.08 m, 0.94 s); running jump covers ~3.5 m; holding jump gives one jump; a press during the fall is buffered into the next jump. Side-view frames checked for the rise, apex and landing poses. Feel not tested by hand.
- **Handling rebalance (scripted, flat test road, 14/22/32 m/s)**: braking mid-corner at full lock now peaks at 0.09-0.29 rad body slip (light brake, was 0.31-0.76) and 0.26-0.53 (heavy, was 0.85-0.88, rotating into a spin); full throttle mid-corner stays at about 0.1; handbrake turn then centred wheel recovers in about 1.5 s without a snap (was up to 1.45 rad at 32 m/s); handbrake turn with countersteer and throttle holds ~0.8-0.88 rad, peaking about 1.05 (was about 1.25). `htest()`: lane change 0.06, slalom 0.11, step 0.12, power turn 0.12, 0-60 4.2 s, brake 2.7 s. Power-brake donut spins up over ~1.3 s to 1.9 rad/s as before. Feel not tested by hand.
- **Bridges (scripted)**: surface scans along every bridge and ramp show at most ~0.02 m change per 0.25 m and slope changes under 0.05; autopilot vertical acceleration on ramps fell from ~700 to ~40 m/s².
- **Night lighting**: captured frames at night on Ocean Drive and an avenue on Medium and High.
- **Type-check and production build**: pass (`npm run typecheck`, `npm run build`). Bundle ~755 kB (215 kB gzip).
- **Weapons (scripted, in the in-app browser with the render loop paused and frames stepped by `game.frame`)**: aimed pistol shot knocks a pedestrian down, it lies ~7 s, gets up and flees for 10 s; 12 of 14 nearby pedestrians panicked from one shotgun blast; ten SMG hits wreck a moving car, which burns 2.6 s, explodes, flips (once landed on its roof), stays charred and burning; hip fire raises the gun and fires within ~5 frames; magazine empties into an automatic reload; getting back in the car hides the weapon HUD. Screenshots inspected at golden hour and night (muzzle light, fire, smoke column, explosion). No console errors. `htest()` numbers unchanged after the change (same as below).
- **Car destruction and carjacking (scripted, same method)**: carjacked a traffic SUV and drove it at 20 m/s; the scene light count stayed at 5. Shot a parked car: it became a full car, burned, exploded and landed on its roof; the blast cost the player's car 67 hp. Shot the player's car until it exploded: charred and no longer enterable. A burning car exploding while driven ejected the player. No console errors; `htest()` unchanged.
- **Wheels and drifting (scripted)**: close-ups of the player's and a parked car's wheels; wheels spin on the player's car and traffic. Drift probe on a flat test road: handbrake drifts peak at ~70 degrees (was ~62 then snapping back), hold ~45 degrees with countersteer and no longer spin or stop dead; throttle + brake at 12 m/s pivots ~1.0 m ahead of the centre (front axle 1.22 m; before, it turned on the spot about the centre). The power-brake spins up over ~1.3 s (about 0.4-0.9 rad/s at first, then a steady ~2.1 rad/s donut) from a stop or a rolling start. `htest()` gripping cases unchanged (lane change 0.05, slalom 0.11, step 0.12, power turn 0.11, 0-60 4.1 s, brake 2.7 s); handbrake drift and donut now peak at 1.25 / 1.15 slip. About 2.48 M triangles at spawn (was ~2.34 M; more detailed wheels). Tyre smoke checked in captured frames during a 5 s donut at golden hour and night and in a handbrake drift: about 140 live puffs, one extra draw call; heat builds over ~3 s. Feel not tested by hand.
- **Weapons performance**: about 441 draw calls / 2.34 M triangles driving, 456 / 2.31 M on foot armed, 453 / 2.21 M with a burning wreck (scene pass, same preview browser). Effects add ~3 draw calls.
- **Weapons not tested**: real mouse and gamepad aiming feel, sound by ear, many simultaneous wrecks, long sessions.
- **Scripted handling (`htest()`)**: 0–60 mph in about 4.2 s, 0–100 mph in about 7.5 s, ~164 mph after 20 s, 30 m/s to stop in about 2.7 s; a quick lane change at ~134 mph and a 67 mph slalom stay under 0.15 rear slip; handbrake drifts and donuts reach 0.8–1.1 slip and recover within a couple of seconds.
- **Graph check**: all 147 road nodes are in one connected component (247 edges, ~42 km); GPS routing works between Ocean Drive and Downtown (about 1.2 mi via the Venetian Causeway).
- **Interaction checks (scripted)**: exited the car, sprinted along Ocean Drive, entered a parked sedan and drove off; opened the map, hovered, zoomed, set a waypoint and saw the route on the minimap.
- **Visual checks**: screenshots of Ocean Drive (golden hour and night), downtown, the causeway at sunset, a drift, on foot and the map, all in this repo under `docs/screenshots/`.
- **Performance**: in a throttled in-app preview browser, about 2.3 M triangles and 450 draw calls per frame; earlier, with fewer objects, about 7 ms GPU per frame. No measurements on other hardware. Frame-rate readouts in that preview are unreliable.
- **Not tested**: real keyboard and gamepad feel, audio quality by ear, long play sessions, other browsers, low-end hardware, mobile.

## Recommended next steps

1. Finish the owner's quality brief: customisation with opening panels and engine-bay and interior previews, then the map points-of-interest layer.
1. Play it by hand for ten minutes (driving, shooting, browsing a dealer) and write down what feels wrong; retune from that.
2. Weapon follow-ups if wanted: drive-by shooting, destroyable parked cars, a wanted level with police.
3. Quick wins: double-sided billboards, pedestrians reacting to the walker, automatic day/night; split `Game.ts`.
4. Consider optional static hosting so the demo can be shared by link.

## Unresolved questions

- Is the arcade weapon scope right (knock-downs instead of deaths, no health, no police), or should it move closer to GTA combat?
- Should in-world "Leonida" place names stay, or move to a Heatwave-specific fiction?
- Is `GPL-3.0-only` (set in `package.json`) intended, or `GPL-3.0-or-later`?
- Target hardware for performance work.
- Any appetite for hosting a playable demo.
