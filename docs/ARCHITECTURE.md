# Heatwave — Architecture

How the code is organised today (about 8,200 lines of strict TypeScript across 38 files, plus HTML/CSS). Read this instead of opening every file.

## Overview

Frontend only: a Vite-built static site. `index.html` holds the loading screen, HUD and pause menu markup; `src/main.ts` boots `Game`; `Game.load()` builds the world procedurally (a few seconds); `Game.loop()` runs forever. There is no server, network call or external asset. Persisted data lives in `localStorage`: settings and key bindings (`heatwave.settings.v1`), the player's car (`heatwave.garage.v1`) and benchmark results.

World units are metres. **+X east, +Z south**. A car faces `(sin heading, cos heading)`. The y axis is up.

## Project structure

```
index.html                 loading screen, HUD markup (the pause menu is built by PauseMenu)
src/main.ts                fonts, Game bootstrap, start-on-click; exposes window.game; dev-only htest()
src/config.ts              ALL tuning: car, camera, quality presets, palette
src/core/Game.ts           main loop, modes (drive/on foot/map), HUD, menus, enter/exit, GPS
src/core/Settings.ts       every player setting: schema, defaults, persistence, graphics preset resolution
src/core/Perf.ts           frame/CPU/GPU timing, per-system section timers, render counters
src/core/Benchmark.ts      seeded, scripted benchmark runs and result history
src/ui/PerfOverlay.ts      F3 developer overlay (stat groups registered by systems)
src/input/Input.ts         keyboard, mouse look, gamepad; edge-triggered presses; named actions
src/input/Bindings.ts      rebindable actions, defaults, conflicts, key labels
src/ui/PauseMenu.ts        tabbed settings menu (mouse, keyboard, gamepad, key capture)
src/camera/ChaseCamera.ts  chase camera + on-foot camera
src/vehicles/              VehiclePhysics, CarModel (procedural cars), Wheel (rims, discs, calipers), Effects (smoke, skids), CarDamage (health, fire, wrecks)
  body/                    authored bodies: Body (lofted surface), Kit (projected features), parts (mirrors, tips, fins), models/ (one file per car)
src/garage/, src/dealer/   tuning garages and car dealerships (sites, menus, measured figures)
src/player/OnFoot.ts       on-foot controller (movement, jump, collisions); re-exports CharacterVisual
src/characters/
  Body.ts                  procedural body: bones, pivots, outfit parts (mask bits), three LODs
  Crowd.ts                 shader-skinned instanced crowd (gait + poses in GLSL), looks and palettes
  CharacterRig.ts          posable player body (bone hierarchy, gait, jump, aim, held gun)
  Ragdoll.ts               Verlet ragdoll falls and the get-up that matches how the body lies
src/weapons/
  Weapons.ts               weapon state, firing, hitscan against peds/traffic/colliders/ground
  WeaponFX.ts              pooled particles (additive + alpha), tracers, shared flash light
  GunModel.ts              procedural pistol, SMG and shotgun meshes with muzzle offsets
src/physics/Colliders.ts   static 2.5D collision grid (OBB + circle) and raycast
src/world/
  geo.ts                   coastline, terrain height, sand/urban factors, districts
  Terrain.ts               terrain mesh/material, water shader, sea-floor depth texture
  Grass.ts                 instanced grass blades round the camera, placement map
  venues/                  enterable buildings: Venues (plots, shells, doors, lights, staff), furnish (furniture kit, layouts per kind)
  World.ts                 world assembly, parked-car registry (take over a parked car)
  Buildings.ts             lot placement + procedural building generators
  Props.ts                 lamps, signals, furniture, beach items, marina, billboards
  Vegetation.ts            palms (sway shader), bushes, hedges
  Detail.ts                planters, shade trees, shore palms, beachwalk, cranes
  Life.ts                  pedestrians, beach-goers, seagulls
  roads/                   roadTypes, roadData (hand-authored graph), RoadNetwork, RoadMesh
src/traffic/Traffic.ts     instanced lane-following traffic; damage, fire, explosions, panic
src/rendering/             Environment (lighting, time of day, post), Sky, FacadeMaterial, Atlases, shaderChunks, GroundTextures (scanned ground layers)
src/audio/                 AudioSystem (mixer, one-shots), engineSynth (AudioWorklet engines), samples (CC0 banks), spatial (traffic), spaces (reverb), ambience
src/ui/                    Minimap, WorldMap (base map, Router, BigMap), poi (points-of-interest registry and icons)
src/utils/                 math/RNG/noise, GeoBuilder (geometry merging), chunked (instancing + culling)
src/dev/handlingTest.ts    scripted handling tests (dev only)
docs/                      design, architecture, decisions, roadmap, status, credits
```

## Startup and loop

`World.build()` order: `RoadNetwork` → road/sidewalk/bridge meshes → terrain and water → boundary colliders → `Props` + `BuildingSystem.generate()` (buildings reserve space first) → props build → `Detail` → `Life` → palms and bushes → parked cars. Then `Game` creates the car, camera, traffic, base map, router and big map, sets quality and time of day, and compiles shaders.

`Game.frame(dt)` per frame: input → mode toggles (map, vehicle, camera, lights, time) → fixed-step physics (120 Hz, up to 12 steps, with `savePrev()`/`interp(alpha)` for render smoothing) → on-foot weapons and movement → traffic and signals → explosions, fire and combat effects → pedestrians (centred on the player or car) → impact effects → visual sync → effects → camera → distance culling → environment (sun shadow follows focus) → HUD → audio → render. `frame()` is public so scripted tests can step the game deterministically. At the end of loading `Game.warmShaders()` compiles every program and uploads every geometry and texture by rendering the whole scene once, unculled and with hidden objects shown, into the composer's render target (compiling for the canvas would build unused sRGB variants). Anything added to the scene later (traffic models, the player's car swaps, showroom cars) still compiles and uploads on first sight.

## Performance instrumentation

- `PerfStats` (`src/core/Perf.ts`) wraps every `Game.frame()`: wall-clock frame time, CPU time of the frame function, and `perf.mark(section)` calls that charge the time since the previous mark to a system (input, physics, player, traffic, pedestrians, effects, camera, culling, environment, hud, audio, render). Measuring only runs while the overlay is open or a benchmark runs; when off, each mark is a single branch.
- GPU time uses `EXT_disjoint_timer_query_webgl2` around `env.render()` (all composer passes, shadows included), read back a few frames later without stalling; where the browser does not expose it, the overlay says so. `renderer.info.autoReset` is off and reset once per frame so draw calls and triangles cover every post-processing pass.
- `PerfOverlay` (F3) shows FPS (current, average, 1% low), a frame/CPU/GPU graph, per-system times and groups of lines that systems register with `addGroup()` (rendering counters, world entities, instanced chunks in range and in the view frustum, memory, renderer). New systems (LODs, garages) add their own group.
- `Benchmark` (F4, pause menu, `hbench('ultra')` in the console, or `?benchmark[=preset]` in the URL) reloads with Math.random seeded before world generation, then drives the player car along fixed lane routes through four scenes (Ocean Drive, Downtown day and night, Collins Avenue) at fixed speeds with the simulation advanced in fixed 1/60 s steps, so the world, traffic, pedestrians and effects are identical on every run. Each scene has a 1.5 s warm-up. Results (avg FPS, 1% low, p99, CPU, GPU, draw calls, triangles per scene) are stored in localStorage `heatwave.benchmarks` and compared with the previous run with the same preset, resolution and GPU. The build's git commit is baked in through Vite's `define` (`__COMMIT__`).
- Only the GPU timer, the renderer counters and the drawing-buffer size are WebGL-specific; a WebGPU backend would replace the timer with timestamp queries and keep the rest.

## Vehicles

- Every car is a `VehicleDef` (`src/vehicles/VehicleDef.ts`) in the roster (`src/vehicles/roster.ts`): fictional make and model, a body `CarShape`, a real-world-style spec sheet (mass, weight split, CG height, kW and Nm with a torque-curve type, gearing, drivetrain, top speed, tyre grip, braking in g, steering lock, downforce, roll softness, drift character, traction control), engine-sound metadata (cylinders, layout, aspiration, rev range, electric), traffic weighting by district and paints, and a price. `configFor(def)` derives the physics configuration from the spec (drag from power and top speed, inertia from size, brake force from mass, drift assists scaled from the drift character). `Vehicles.ts` registers each body as a shape under the car's id, so the id is what `CarVisual`, saves and traffic store; the old body names (`supercar`, `sedan`, ...) are aliases.
- Cabins of lofted bodies come from `body/cabin.ts` (`fitCabin`): every part is placed against the body's own roof, glass, sides and wheel wells, then clamped inside them; `itest()` audits it. `CarDetails.buildInterior` only serves the analytic fallback.
- Roster cars without an authored body get a generated one at registration: `body/gen.ts` lofts a `BodyDef` from the `CarShape` proportions and `body/models/fleet.ts` dresses it per car (lamps, grille, badge, panels). `CarProfile` remains the fallback.
- `CarProfile` describes a shape's body analytically (lower loft section by angle along Z, glasshouse). `CarDetails.addExterior` places every exterior part on that surface; `buildInterior` builds the cabin. `buildCarGeometry(shape, detail, { lod, mods })` returns body, glass, trim, chrome, lights and wheel geometry; LOD 1 keeps only silhouette parts.
- **Authored bodies** (`src/vehicles/body/`): a `CarShape` with `model` set is built by `buildAuthored` instead of the analytic profile. `BodyShape` lofts one continuous surface from curves drawn in side view (top, bottom, belt, shoulder) and plan view (width, roof edge), with creases or flowing transitions per key line, arch cut-outs, and glass holes filled by framed glass. Features are 2D outlines projected onto the surface from the side, top, front or rear (`Kit.decal`, `ring`, `wall`, `boss`), so they follow its curvature; real 3D parts (mirrors, wings, exhaust tips, dive planes) are added as geometry. Each model file (`models/g80.ts`, `e46.ts`, `ioniq5n.ts`, `jesko.ts`) holds its body curves and features, written from the real car's published dimensions. Results are cached per LOD, and `World` builds them at load.
- **Wheels** (`Wheel.ts`): spoke sections swept between hub and rim leave real openings; a brake disc and a caliper sit behind them. `CarShape.wheel` sets the stock design, rim radius, width and colour; the garage's rim mod overrides the design.
- Light parts use a colour code read by the light shaders: white headlight, red tail/brake, green reverse, orange indicator.
- `CarMods` lists visual modifications (0 = the shape's stock part). `CarVisual` builds from them; the tuning garage rebuilds a visual with new mods.
- Traffic keeps near and far instanced meshes per roster model, built on first use and sized by the model's rarity, and picks per car by camera distance (`Traffic.nearDist`); an empty model is hidden so it costs no draw call. Parked cars use matching 90 m chunks with complementary distance bands (`CullEntry.min/max`, `World.setCarNear`).
- `Spawner` (`src/vehicles/Spawner.ts`) picks roster cars for traffic and parking from weighted tables per district (`trafficDistrict` maps `districtAt` names to beach, marina, downtown, residential, industrial and highway). Each 90 m parked block draws from at most four models to bound draw calls.

### Baked car bodies

A car can name a baked body in `shape.baked`. `scripts/build_vehicles.py` (Blender's Python, `bpy` 4.x) builds it from a recipe in `scripts/vehicles/<id>.json` into `public/cars/<id>.glb` and `<id>.json`:

- **Recipe:** the source file (blend, glb, fbx or obj under `scripts/.cache/vehicles/src`, never committed), which way the source faces, the real car's length, and rules that give each source object and material a role: `paint`, `glass`, `trim`, `chrome`, `interior`, `head`, `tail`, `indicator`, `reverse`, `tyre`, `rim`, `disc`, `swheel` (steering wheel) or `drop` (badges, floors, lens covers). A rule can name an opening part.
- **Build:** every rendered instance is read with its modifiers applied, turned to the game's axes (Y up, +Z forward, origin on the ground under the body centre) and scaled to the real length. The four wheels are found by quadrant; the unsteered +X one is kept, centred, with its axle along X. Dark wheel-well liners and a flat underbody are added, because show models are open underneath. Each layer has a triangle budget at three levels, shared between its pieces by surface area and decimated piece by piece: 0 for the player's car and close-ups (about 220k triangles with four wheels), 1 for instanced cars nearby (about 36k), 2 for far away (about 6k, with a plain drum wheel). Trim, chrome and cabin keep their source colour as vertex colours; lamps get the colour code the light shaders read.
- **Manifest:** measured length, width, height, axles, front and rear track, wheel radius and the cabin outline (the `CarShape` numbers), lamp positions, triangle counts and the source credit and licence.
- **Runtime** (`src/vehicles/baked.ts`): `loadBakedCars` runs at the start of loading, before anything reads a car's shape. It fetches the files of every body the roster names, converts the compact attributes to plain float ones (dents write into them) and copies the measured dimensions into the car's shape, so physics, colliders, the paint zones and the lights match the mesh. `buildCarGeometry` returns a baked car's layers in place of the procedural build, so traffic, parked cars, the dealer, dents and wrecks need no changes. `CarVisual` takes the cabin, seat, eye and steering wheel from the baked body. A body whose files are missing or fail to load is skipped: that car is built procedurally as before. Setting localStorage `heatwave.bakedCars` to `0` turns baked bodies off for comparisons.
- **Opening panels:** a recipe may name `panels` (hood, trunk, doorR, doorL) and `bays` (what is behind them); `within` restricts a panel to the connected islands of its named pieces inside a box (merged shells; with `smooth` the islands also break at creases, for a panel welded into the shell), `tubs` adds a lined well where the model has no bay, `dihedral` marks swing-up doors. The builder writes each as `<part>.<layer>_lod0` with the panel's mesh relative to its measured hinge (`pivots` in the manifest); at the mid and far levels panels are part of the body and bays are left out. `CarVisual.bakedPanels` puts them on hinge groups in `panels`, the list the code-drawn cars use, so `setPanel` and `animatePanels` work the same.
- **Checks:** `npm run validate:cars` (`scripts/validate_vehicles.mjs`) fails a car with the wrong scale or origin, a wheel that is not centred on its axle, missing layers or lamps, or a level over its triangle budget. `dev/dev/cars` (dev only, `src/dev/carInspector.ts`) shows any car without the world: paint, finish, lighting, steering and suspension pose, lights, the three levels, the collision box and wheel contacts, the seat and eye, and what each layer costs.
- **Reading messy sources:** a rule matches `parent node/object|material`, because glTF exports often keep the telling name on the parent. Base-colour textures are sampled at each corner into vertex colours (there are no textures at runtime). Pieces that lie inside a tyre's cylinder join the wheel whatever they are called. `caliper` pieces become their own mesh, which steers with the wheel but does not spin. A `lamp` piece becomes a head or tail lamp by the end of the car it is on. A rule's options: `color` (flat colour), `max` (thin one over-detailed piece first), `extent` (count an unpainted lip towards the car's length), `part`. Without a rule, a glowing material is guessed as a lamp and a see-through one as glass.
- **Shadows:** the player's baked car casts from clones of its mid level (drawn with colour and depth writes off), not from the full mesh.
- **Not yet:** opening doors, hood and boot, engine bays and garage body kits on baked cars (the recipe format has part names, the runtime does not use them yet); front and rear wheels of different sizes (one wheel is used on all four corners).

## Tuning garages

- `Garages` (`src/garage/Garages.ts`) claims the nearest free plot to each configured site (`findPlot` in `src/world/plots.ts`, shared with dealerships) before `BuildingSystem` runs, builds the shell, interior and sign as merged meshes, adds wall colliders and a door collider that is disabled while the door is open, and reserves the driveway until street decoration is done. One shared workshop light follows the nearest garage, so the scene's light count never changes.
- `Garages.update` opens doors for the nearby player and reports when the player's car stops in a bay; `Game.enterGarage` freezes driving, opens `GarageMenu` and hands the camera to it. Leaving turns the car round inside the closed garage and lets the player drive out.
- `GarageMenu` edits a working copy (colour, `CarMods`, `PerfMods`) through a small host interface. Geometry-affecting changes rebuild the car's `CarVisual` (`Game.replaceVisual` keeps the lights); paint, finish and calipers change materials in place. `applyPerformance(base, perf, drop)` scales the car's own base configuration, so upgrades stay relative per vehicle.

## Dealerships

- `Dealers` (`src/dealer/Dealers.ts`) claims plots the same way for the sites in `DEALER_CONFIG`: a double-height glass showroom behind a forecourt with two delivery bays. Shell, floor, glow and glass are merged meshes; the display cars are built the first time the player comes within `displayDistance` and merged into three meshes (paint, glass, trim and wheels). Only the car on the turntable is a full `CarVisual`. One shared point light follows the nearest showroom and brightens after dark.
- `Dealers.update` turns the turntables, idles the salesperson and reports the dealer whose showroom (on foot) or forecourt (stopped car) the player is in; `E` opens `DealerMenu` (`src/dealer/DealerMenu.ts`), which browses the dealer's stock by class, previews paints on the turntable, frames it with eased camera views and compares two cars. Figures are measured by running the car's own physics (`src/dealer/measure.ts`), not quoted. The camera eases between five views plus the player's orbit (yaw, pitch, zoom); `Dealers.cameraReach` limits it with the showroom's room box and prop boxes in its own frame, because ray-casting the merged world meshes is far too slow.
- `Game.cleanupLoose` tows away loose cars (`CLEANUP_CONFIG`): wrecks after `wreckTime`, ordinary cars beyond `farDistance`, and the farthest beyond `maxLoose`; never within `minDistance`, never a garage-customised car or the saved car (`Game.savedVisual`).
- `Game.deliver` parks the old car where it stands as a loose car, puts the new one in a free bay facing the road, seats the player and saves it as the player's car. Prices live in `VehicleDef.price`; `DEALER_CONFIG.free` makes everything free for now.

## Characters

- **Realistic people** (`src/characters/people.ts`, `Human.ts`, `retarget.ts`): `People.load` fetches `public/chars/` (one skinned glb and atlas set per person plus `anims.bin`) while the world builds, and returns null on any failure so the procedural bodies stay. `Human` poses one person per frame: a locomotion blend (idle, walk, jog, sprint, crouch; phase-locked, played at the speed-matched rate) or a single clip, cross-fades, masked overlays (aim, reload, punches), procedural spine pitch, recoil, head look, a leg kick, finger curl (`curlL`/`curlR`), and a foot pass: ground IK for kerbs plus foot locking (planted feet held with two-bone IK). `CharacterVisual.adopt` moves the player and staff onto `Human`; `Life` gives the nearest `crowd.nearMax` walkers a pooled `Human` and poses only those inside the camera frustum (set by `Game` each frame), with foot locking within 18 m.
- **Developer menu:** `/dev` (`dev/index.html` + `src/dev/hub.ts`) lists the dev pages (`dev/cars.html` vehicle inspector, `dev/characters.html` character inspector), every car as a link into the inspector, and the console checks. The pages are built into production as extra Rollup inputs (`vite.config.ts`) but nothing links to them. Add a new dev page as `dev/<name>.html`, a build input and a `TOOLS` entry in the hub.
- Dev tools: `ftest()` (foot slide in m/s for the player and nearby pedestrians), `window.lab` (`src/dev/charLab.ts`, character renders and animation library export), `window.anims` (`src/dev/animImport.ts`, motion-capture import from `mocapList.ts`), and the character inspector at `/inspect.html` (`src/dev/inspector.ts`, dev server only).
- **Faces** (`Human.expressions`, `Human.eyes`, `FACE_CONFIG`): the build bakes 14 morph targets from MakeHuman expression units (blinks, talking, smile, jaw, brows, eyes, mouth shapes) plus teeth and a tongue that follow the jaw and a dark mouth cavity, and adds `eye_l`/`eye_r` bones. `Human.mood` (anger, fear, surprise, 0..1) mixes the shapes, and `Human.gaze` / `lookAt` turns the eyes towards a point; with no target the eyes wander. `Life` sets the moods from a walker's state and points their eyes at the player within 12 m; `Game` sets the player's.
- **Falls** (`Ragdoll.ts`): `Fall` owns a `Ragdoll` while a skinned body is down and then plays the get-up, rebasing the body (`Human.rebase`) onto where the clip ends. `Life` keeps one per knocked walker (the walker's spot follows the pelvis), and `OnFoot` one for the player (host: the visual root).

- `Body.ts` builds one body out of tubes, blobs and boxes, every vertex tagged with a bone, a colour slot (skin, top, bottom, shoes, hair, accent) and an optional outfit part. Each look is a bit mask of parts plus packed colours, build and height, so every outfit shares one geometry per LOD.
- `Crowd` draws pedestrians and beach-goers in three `InstancedMesh` LODs (near, medium, far; counts per quality preset in `QUALITY_PRESETS.crowd`). Per-instance attributes carry the look and animation state (gait phase, stand/walk/run blend, held pose, head yaw); the vertex shader hides masked parts, colours the slots, and poses the bones with forward kinematics. A matching depth material keeps shadows in step. `Life` only feeds positions and state each frame.
- `CharacterRig.CharacterVisual` splits the near LOD per bone into a `Group` hierarchy for the player, with the same gait as the shader plus jump, landing, aim and gun-hold poses.

## Rendering

- `THREE.WebGLRenderer` with ACES tone mapping and sRGB output. Rendering goes through `EffectComposer`: `RenderPass` into a half-float render target (MSAA samples by quality) → `UnrealBloomPass` → a custom grade pass (saturation, split-tone, vignette, grain, chromatic aberration at high speed) → `OutputPass`.
- `Environment`: one directional sun with a texel-snapped shadow camera following the player, a hemisphere light, `FogExp2`, and an environment map regenerated (PMREM) from the sky when the look changes. Four "looks" (afternoon, golden, sunset, night) blend smoothly; they drive sky, lights, fog, water colour and the `uNight` uniform that switches on window/neon/lamp emissives.
- `Sky`: a shader dome (gradient, sun, clouds, stars, moon). `Terrain`: a 400×400 plane displaced by `terrainHeight`, shaded for grass/sand/paved/underwater. Ground surfaces (terrain, roads, pavements) share the scanned layers in `GroundTextures` (texture arrays, `GROUND_GLSL`, shared uniforms swapped in when loaded; procedural colours as fallback). `Grass` draws instanced blades round the camera, placed by a top-down map that the terrain and every occluding mesh render into. Water is a large `ShaderMaterial` that samples a 512² float depth texture of the sea floor for colour, foam and wave damping.
- Roads: one shared material with per-vertex attributes (`aRoad`, `aEnds`); lane markings, wear, crosswalks and stop lines are drawn in the fragment shader. Intersections are convex-hull fans.
- Buildings: one merged mesh per 450 m chunk using `FacadeMaterial`, which draws window grids, frames, storefronts and curtain walls procedurally from vertex attributes (`aWin`, `aWin2`, `aGlass`). Neon bars and sign atlases are separate merged meshes.
- Enterable buildings (`Venues`): claim plots like the dealerships, are merged into a few world meshes (shell, ceiling/wall skins, lit windows, glass, neon, signs), and keep per-venue furniture meshes that are shown only near the camera. `Venues.update` opens doors, places one shared point light and builds staff lazily; `Venues.inside()` drives `Game.indoor` and `OnFoot.floorAt`.
- Repeated objects: `chunkedInstances` buckets instances into 260 m chunks (so frustum culling and shadow culling work per chunk) and `distanceCull` hides chunks beyond a quality-scaled distance. Palms use four variants with a vertex-shader sway.
- Typical load in one test machine: about 2.3 M triangles and 450 draw calls per frame (see [DEVELOPMENT_STATUS](DEVELOPMENT_STATUS.md)).

## Physics and vehicles

- `VehiclePhysics` is a custom arcade-simulation model, not a physics engine: bicycle-model lateral tyre forces with a smooth slip curve, load transfer, downforce, RWD/FWD/AWD drive (traction from the load on the driven axles, power oversteer at the rear, power understeer at the front), combined slip, a torque curve held to the power limit and an automatic gearbox, brakes and handbrake, surface grip (road/grass/sand/water), kinematic steering blend at low speed, and assists (stability assist, grip-based yaw limit, traction control, drift mode). Shared assist tuning is in `config.ts` (`CAR_CONFIG`); each car's own figures come from its `VehicleDef`. `htestAll()` (dev) runs every roster car through the scripted handling tests.
- Vertical motion: `VehiclePhysics.suspend` samples `RoadNetwork.surfaceAt` (roads, sidewalks, bridges, terrain) under each wheel, lets each tyre climb edges at a limited rate, and integrates the body's heave, pitch and roll from four spring-damper-bump-stop forces plus the weight-transfer lean. A car is airborne when no wheel touches. `wheelY`/`wheelTravel` place the drawn wheels; `Game.syncVisual` applies pitch and roll to the body.
- Collisions: `StaticColliders` is a 24 m grid of oriented boxes and circles with a vertical extent, tested with SAT and resolved with an impulse. Colliders can be disabled (taken parked cars).
- `CarModel` builds five lofted body shapes (supercar, sedan, SUV, compact, coupe) from a parametric profile, plus glass, trim, lights and wheels. The player car (`CarVisual`) has working lights and rotating/steering wheels; parked cars and traffic reuse lower-detail geometry via instancing.
- `Effects`: tyre smoke (one instanced, depth-sorted billboard draw lit by the sun and sky; per-tyre heat from `VehiclePhysics.rearSlipSpeed`; amount from the pause menu) and a ring-buffer skid-mark mesh.
- `CarDamage`: health, burn fuse and visual wreck flip for full-detail cars (the player's car and loose cars), charring a `CarVisual`, and their fire effects. `Game` owns the loose cars (`abandoned`): cars the player left and parked cars promoted on first damage. `CarVisual.takeLightsFrom` moves the head/tail lights to the newly entered car.

## World generation

- `geo.ts` defines land as a signed distance field (island, rounded mainland, marina basin) that everything queries: terrain height, sand, districts, lot placement, maps.
- Roads are **hand-authored data** (`roadData.ts`: nodes with heights, edges with kind, name and optional control points). `RoadNetwork` samples edges with Catmull-Rom splines, computes junction trims and hulls, and builds a spatial grid for `surfaceAt`, `nearest` and lane positions. `RoadMesh` turns chains of edges into ribbons, sidewalks, curbs, bridge decks, barriers and pillars and registers barrier colliders.
- Buildings are placed along road edges per zone rules (`BuildingSystem.zoneFor`), rejected if they overlap land limits, roads or earlier lots, and register colliders. Spots for palms, seating, parked cars and rooftop units are collected and consumed by later systems.
- The map is a closed, connected graph (147 nodes, 247 edges in the last check).

## Weapons

- Unarmed, `Melee.update` (in `Game.updateWeapons`) runs the fist and kick moves: lock-on and lunge, then one hit per move through `Life.melee` or `Weapons.meleeTrace`; `CharacterVisual` reads `fight`, `fightP` and `guard` to pose the body from `MELEE_POSE`.
- `Weapons.update` runs only on foot. A shot casts rays from the camera through the crosshair (starting level with the player so nothing behind them is hit), with a spread cone that grows with sustained fire. Each ray takes the nearest of: static colliders (`StaticColliders.raycast`; parked cars ring as metal), the player's own and abandoned cars, the ground and water (a stepped march with bisection over `RoadNetwork.surfaceAt`), traffic (`Traffic.hitTest`, a box in each car's frame), and pedestrians (`Life.hitTest`, cylinders; lying bodies as spheres). Tracers and flashes start at the gun's muzzle, which follows the character's arm.
- Reactions live with their owners: `Life.knock/panic/blast` (knock-down with a slide and fall, then get up and run), `Traffic.damage/panic/blast` (explode flips the car, chars its instance colour and queues an explosion), and `CarDamage` for the player's and loose cars. `Game.explosions` handles every explosion the same way: effects, sound, shake, pedestrian blast, traffic shockwave, and damage to the player's car, loose cars and parked cars in range (chain reactions). `Traffic.nearest/take` support carjacking.
- Tunables: `WEAPON_CONFIG` and `COMBAT_CONFIG` in `config.ts`.

## Input, camera, audio, UI

- `Input` tracks held keys and edge presses (mouse buttons as `Mouse0`/`Mouse2`), clears on blur, blocks browser scrolling, counts wheel notches, reads the gamepad, and exposes mouse deltas (pointer lock on click). Gameplay reads named actions (`act`/`actHit`, codes from `Bindings`), `look()` (sensitivity and inversion applied) and `drive()` (dead zone and steering curve); `rumble()` respects the vibration setting. Menu and tool keys (Esc, F3, F4, the map's and garage's own navigation) are fixed.
- Settings: `Settings.ts` holds one schema (tab, group, label, description, kind, options, default). `settings.set` saves and notifies; `Game.applySetting` routes each id to its system (graphics changes are batched into one `applyQuality` on the next frame). `settings.quality()` resolves the preset plus overrides into a `QualitySpec` that `Environment.setQuality` takes; `Game.qualitySpec()` returns the pure preset during a benchmark. Traffic density is a gameplay setting, no longer tied to the graphics preset. Adding a setting: a schema entry, then a case in `applySetting` (or a read where it is used).
- `ChaseCamera`: critically-damped yaw spring blending heading and velocity, distance and height by speed, raycast collision, shake and FOV; plus `updateFoot` for the on-foot orbit camera, which pulls in over the right shoulder and narrows the FOV while aiming and takes recoil and explosion shake.
- First person (`camera/FirstPerson.ts`): camera mode 4 ("Cockpit") makes `ChaseCamera.updateCockpit` take the eye from the body's world matrix (`CarVisual.eye`) and add a neck spring, lean and shake; `Cockpit` (built lazily per visual) adds the cabin lining, door linings, floor, arms posed from `steeringWheel`, a canvas gauge cluster and a mirror render target (`gfx.mirrors`). On foot, `footFP` makes `updateFootFP` place the eye at `FP_CONFIG.footEye`; `Viewmodel` is a child of the camera (which is added to the scene) drawing the gun or fists, and `Weapons.muzzleFrom` lets shots start at its muzzle.
- `AudioSystem`: engine, effects, ambience and music buses → master → compressor → limiter (−2 dB). The engine bus passes a cabin low-pass (bumper camera); ambience passes a wall low-pass indoors; effects, engine and music send to `Reverb` (`spaces.ts`: generated stereo impulse responses per space, street, open, each venue kind and the garage, crossfaded between two convolvers).
- Engines (`engineSynth.ts`): one `AudioWorkletNode` per car (blob-URL module). The processor turns the crank and fires each cylinder at its crank angle (`engineVoice()` gives the firing angles, exhaust banks, per-cylinder variation, pipe resonances and muffler per layout and upgrades); each firing is a pressure kick plus flow noise into its bank's resonators. Parameters `rpm`, `load`, `level`. Turbo whistle, spool and blow-off (fluttering on aftermarket and quad turbos), supercharger whine, electric motor and inverter tones, overrun crackle, shift pops, start-up (crank, catch, flare) and shut-down are layered in `AudioSystem.update`. Without AudioWorklet the old oscillator engine plays.
- `SampleBanks` (`samples.ts`) loads `public/audio/manifest.json`; `play(bank)` picks a random slot (never the same twice), with voice limits per bank and overall (`AUDIO_CONFIG`). Missing banks return false and the caller synthesises. Impacts pick banks by the collider tag (`VehiclePhysics.impactTag`), scraping follows `VehiclePhysics.scrape`, footsteps follow `OnFoot.surf` or the venue kind.
- `TrafficVoices` (`spatial.ts`): the six nearest traffic cars within 70 m each drive a small engine and tyre voice through a `PannerNode`, pitched by Doppler from the smoothed closing speed. The listener follows the camera. Other cars' crashes and explosions are placed with panners too.
- `Ambience` (`ambience.ts`): surf bed plus recorded wave breaks by shore distance, traffic loop by urban factor, birds by day and crickets by night, room tone per venue, garage hum and clatter, and a synthesised club track (music bus) heard muffled outside the club and clear inside.
- Exhaust tuning: `engineVoice()` scales a layout's own values by `EXHAUST_VOICE[perf.exhaust]` (muffler, pipes, drone, rasp, noise, trim); pulses rise over 0.12 ms from their sub-sample firing time and noise is two-pole filtered, so nothing aliases into a whine. The worklet's `pops` parameter (driven by `AudioSystem`'s burble envelope from lift-offs and downshifts, `OVERRUN_MAP[perf.overrun]`) lets firings on overrun turn into bangs (a crack and a thump at the pipe note, in chains, capped near 40/s); `EngineVoice.shot()` asks for one on an upshift. Each bang is posted back over the worklet port to `AudioSystem.onBang`, which the game feeds to the car's `ExhaustFlames`.
- Backfires (2026-12-08, second pass): **recordings only**. The worklet no longer makes any backfire sound (one output, no `pops`/`heat` params, no `shot`); the earlier synthesised voice was removed after the owner rejected it. `src/audio/Backfire.ts` plays the `bf_pop`, `bf_crack`, `bf_bang` and `bf_burble` banks, cut from Freesound field recordings by `scripts/build_backfire.py` (slices are high-passed, given a 4 dB low shelf, faded and peak-levelled at build time; the game applies no EQ or compression). `AudioSystem` still computes the burble envelope (`pops`, from lifts, downshifts, `OVERRUN_MAP` and `exHeat`) and calls `backfire.update()`, `lift()` (a hard lift may play one whole recorded run; singles wait until it ends) and `shot()` (gear changes). Singles come at 1.2 to 8.7 a second with irregular gaps; kind is chosen from the exhaust and map (`BACKFIRE_CONFIG` in `config.ts`); pitch varies ±3 % plus a few percent for engine size. The only filter is a muffler low-pass per exhaust. Path: `bfLP` (cabin 2.4 kHz; falls with `camDist`) → `bfOut` → **the limiter directly** (not the glue compressor, so bangs do not pump the mix), plus reverb send and two street echoes. `engDuck` dips the engine up to 45 % for ~50 ms under a crack or bang so the sum stays under full scale. Flames: `Backfire.onFlame` fires at each event's start time, and for runs at each pop time listed in the manifest (`events`). If the banks are missing, `onFallback` plays the old quiet noise pop; `btest()` in the dev console returns `{ready, pop, crack, bang, burble, fallback}` counts to prove which path is in use. **Third pass (same day, owner: still inconsistent and too tame at Extreme):** (1) the build script loudness-matches every slice (loudest 30 ms RMS above 120 Hz, one target per bank) and holds peaks at 0.95 with an offline look-ahead limiter, and levels runs on their typical pop; two CC BY-NC sources were added for deeper bangs. (2) `Backfire.update()` schedules singles up to 120 ms ahead on the audio clock (`when`), so the rate no longer depends on frame rate (it used to fire at most one per frame). (3) Everything that decides intensity is a per-map table in `BACKFIRE_CONFIG`: `rate`, `floor` (minimum strength), `heatNeed`, `mapBig`, `runChance`, `runChain`, `volley` (downshift bursts). Over a recorded run only cracks and bangs are added. (4) Mix: `bfOut` → its own limiter (only works on stacked events) → the master limiter → a 0.89 trim before the destination; the engine ducks up to 60 %. Measured with scripted lifts (exhaust/map): 4/4 about 10 singles/s plus runs, output peak 0.89, no sample over 0.98; 3/3 5.4/s, peak 0.67; 2/2 1.3/s; 0/1 0.8/s.
- Breakable props (`world/Breakables.ts`): `Props` registers lamps, bins, hydrants, meters and benches with their `chunkedInstances` slots (and a lamp's head, pool and collider) in a 16 m grid. `Game` calls `sweep` with the car's box before the fixed physics steps and `update` in the effects pass (debris integration, ground rest from bounding-box corners, respawn out of sight); `blast` takes explosions. Placement keeps clear of `Spots.clear` (doorways and driveways written by `BuildingSystem`) and of `reserved` colliders (garage, dealer and venue entrances).
- Body deformation (`vehicles/Deform.ts`): dents are data in `CarState.dents` (body space: centre, push direction, depth, radius, seed). `applyDents(visual, dents)` bends whatever the visual has not taken yet: the first call swaps each mesh's geometry for one with private position and normal attributes (index and other attributes stay shared), later calls only move vertices. `repairDents` restores the shared geometry. `Game.dent` turns an impact into a dent; `Game.repairOwn` backs the garage's Repair row.
- Tyre tracks (`vehicles/TyreTracks.ts`): `Game.pressTracks` samples the surface under each wheel and calls `TyreTracks.add` on sand and grass; one ring-buffered quad mesh drawn with multiply blending (`DstColor x src`), shaded per fragment from a cross-section profile and `env.lightDir`; age fades it through a per-vertex birth time and the `uTime` uniform.
- Exhaust visuals (`vehicles/ExhaustFx.ts`): tailpipe-building parts (`parts.exhaustTip`, `aero` tips and side exits) call `addOutlet`; `collectOutlets` around a body build records them in body space (authored builds cache theirs with the geometry; `fallbackOutlets` when none). `CarVisual.setExhaustSystem` adds one merged hardware mesh per system level; `ensureFlames` builds one additive lathed plume per outlet (shader turbulence and colour ramp, life ~0.06-0.13 s) and an additive ground glow, no light. `gfx.flames` picks off, simple or full.
- Baked cars do not build tailpipes at runtime: their recipe's `outlets` (in the manifest) are the outlets, and their hardware is sleeves only.
- Recipe tools for cleaning a source: a lamp rule with `glow` splits a lamp unit by its emission map into head, indicator and tail lamps; `erase` drops islands inside a game-space box; `recolour` darkens bright corners inside one. Panels may include `doorR2` / `doorL2` (rear doors); `inner: false` on a door keeps the source's own door card. Every new car is taken through [VEHICLE_CHECKLIST](VEHICLE_CHECKLIST.md).
- More recipe tools, for merged sources without a glow map: a rule's `grey` (texture colour to brightness), `glow: "base"` (lit parts from the base texture), `assign` (pieces inside a box take a role, optionally only faces looking along the car: lamp modules, a steering wheel cut out of a merged cabin), `erase` with `fill`, and `flatten` (refit normals inside a box to hide pressed-in lettering).
- A recipe's `mirror: true` flips a right-hand-drive source left to right (positions, normals and triangle winding), so the wheel ends up on the game's driver side.
- An `assign` box with `part` instead of `role` attaches loose pieces to an opening panel (a vent in a bonnet); a panel's `fill` keeps only pieces that span that share of its box's width, so inner structure under a bonnet stays put.
- A door panel's `belt` says where the glass starts leaning in when the door skin includes its window frame; with a negative `depth` the cut then stays outside the seats and belts.
- `wtest()` (dev) measures inharmonic energy and octave balance of offline renders; `ltest()` holds the live game at rpm/load points and analyses the engine and master taps; `shots.flames()` captures frames while flames are lit.
- `atest()` (dev) renders every layout offline and reports peak, RMS, the strongest spectral line against the firing frequency and half-order energy, then decodes every bank.
- UI: `Minimap` and `BigMap` both draw a base map rendered once at startup (`createBaseMap`, 4096² canvas: land/water, building footprints from colliders, roads). `Router` runs Dijkstra on the road graph; the route and waypoint appear on both maps. Points of interest live in one registry (`ui/poi.ts`); owners register them once at load (`world/pois.ts` for garages, dealerships and landmarks) with a category, icon, entrance, blurb and offer list, and both maps only read it. A new kind of place needs a category in `CATEGORIES`, a pictogram in `drawPoiIcon` and an `addPoi` call. The HUD is plain DOM/CSS.

## Assets

Nothing external. Geometry, textures (canvas-generated sign atlases and frond texture), shaders, sky and audio are produced at load time. Fonts (Oswald, Inter) come from npm via `@fontsource`. See [ASSET_CREDITS](ASSET_CREDITS.md).

## Dependencies between systems

`geo` ← `RoadNetwork` ← (`RoadMesh`, `Buildings`, `Props`, `Detail`, `Life`, `Traffic`, `VehiclePhysics`, `OnFoot`, `WorldMap`). `Colliders` is shared by buildings, props, vehicles, camera and the on-foot player. `World` composes the world and owns the parked-car registry; `Game` owns everything with per-frame behaviour. `Environment` depends on `Sky` and `Terrain` (water uniforms). `Traffic` imports `mergeGeos` from `World`.

## Performance baseline and the prebake plan

Measured on 2026-12-07 in the dev server (Chrome, fast desktop, Ultra), from `window.__loadLog` (stage timestamps) and `window.__carCache` (cache hits):

| Stage | Cold load | Warm load (car cache) |
| --- | --- | --- |
| World up to parked cars (roads, terrain, venues, buildings, props, vegetation) | 1.9–2.3 s | 2.7 s |
| Parked car models (21 models, two LODs each) | 9.3–9.7 s | 0.5 s |
| Remaining authored cars for traffic and dealers ("Polishing chrome") | 3.6–4.0 s | 0.2 s |
| Map, traffic, people, settings | 0.7 s | 0.8 s |
| Shader compile and GPU upload | 2.4 s | 2.0 s |
| **Total** | **17.6–18.7 s** | **6.3 s** |

- Each authored car takes about 200 ms (near LOD, ~1.4 MB of geometry) plus 65 ms (far LOD, ~0.4 MB) to build. 62 builds in all, about 65 MB.
- `src/vehicles/carCache.ts` keeps finished builds in IndexedDB per commit, so only the first visit after an update pays for them (off in dev unless localStorage `heatwave.carCache` is '1'). The lofted `BodyShape` is not cached; `bodyOf` recreates it from the model's setup on demand.
- Low vehicle detail (`setLeanCars`) builds only the simple model for parked and traffic cars: cold load on Low 10.3 s against 17.6 s on High (parked cars 3.0 s instead of 9.3 s). The player's car keeps full detail.
- First run picks a preset from the GPU name, CPU cores and memory (`detectPreset` in `Settings.ts`): software or older integrated GPUs get Low, newer integrated GPUs and 4-core or 4 GB machines get Medium, the rest High. The dev PC (AMD Radeon integrated, 16 threads) gets Medium. Saved settings are never overridden.
- Runtime, driving down Ocean Drive from the spawn (240 fixed steps at 1280×720, dev PC with AMD Radeon integrated graphics; `game.perf` sections, GPU timer query):

  | Preset | CPU frame avg / p95 | GPU | Draw calls | Triangles (all passes) | `render` section |
  | --- | --- | --- | --- | --- | --- |
  | High | 25.1 / 33.8 ms | 16.8 ms | 533 | 4.96 M | 15.2 ms |
  | Low | 12.7 / 15.8 ms | 10.4 ms | 230 | 2.34 M | 9.3 ms |
  | High, after crowd and bush culling | 23.2 / 28.9 ms | 18.5 ms | 530 | 4.58 M | 12.1 ms |
  | Low, after crowd and bush culling | 11.1 / 14.5 ms | 10.0 ms | 228 | 2.02 M | 8.2 ms |

  Pedestrians are drawn out to `crowd.far` per preset (Low 150 m, Medium 200 m, High and Ultra 260 m as before). Bushes and hedges are 130 m chunks culled at 450/500 m times the preset's props-distance scale (they were one mesh over the whole map).

  Rendering (draw submission plus shadow and post passes) dominates; simulation (physics, traffic, pedestrians) is under 2 ms together. Biggest visible meshes on Low: the 400×400 ground grid (320k triangles, always drawn), the shader crowd (~280k), hedges (~120k), skinned people (~30–40k each). Garage mechanics used to be drawn from any distance (two at over 1 km); they now hide beyond 90 m like dealer staff.
- Not measured yet: weak hardware (the owner reports about a minute), per-frame CPU/GPU splits in play (use F3 and `hbench()`), memory. People atlases on Ultra are about 430 MB uncompressed (see DEVELOPMENT_STATUS).
- **Car bodies in workers** (`src/vehicles/carBuilds.ts`, `carWorker.ts`). `Game.load` starts up to four module workers (cores − 1) before the world builds. Each builds stock authored models (`buildAuthoredStock`) and transfers the layers as typed arrays, which `provideBuilt` puts into the car cache's memory (and on to IndexedDB). `createParkedCars` awaits a model's builds (moving them to the front of the queue); "Polishing chrome" awaits the rest. With Low vehicle detail only the far models are awaited, and the near ones finish in the background. With no Worker support, or a failed build, the main thread builds as before. `bodyOf` rebuilds a cached model's `BodyShape` by running only the model's `setup` (window outlines), never its geometry. localStorage `heatwave.carWorkers = '0'` disables the pool for comparisons.
- **Load responsiveness.** `window.__loadStalls` counts main-thread gaps over 150 ms during loading (a 50 ms heartbeat) and lists the eight worst with their load step. Buildings, props and the minimap base image yield to the loading screen between streets and rows (`tick`/`paint` repaint at most every 100 ms). Second-session measurements (dev PC, busy, in-app browser, cold dev loads):

  | | Total | Stalls (count, total, worst) |
  | --- | --- | --- |
  | High, workers off | 8.5 / 8.9 / 16.4 s | 15, 3.7 s, 460 ms / 37, 12.0 s, 659 ms |
  | High, workers on | 4.0 / 4.9 / 5.7 / 8.1 s | 7, 2.2 s, 456 ms / 5, 1.5 s, 379 ms |
  | High, workers on, layout yielding | 4.3–7.6 s | 2–6, 0.3–1.7 s, 179–601 ms |
  | Low, workers off / on | 10.4 / 6.5 s | 12, 4.7 s, 978 ms / 6, 1.8 s, 462 ms |

  The machine's load varied a lot (the same build took 4 to 30 s across the session), so only runs taken back to back are compared. The remaining stalls are mostly not script time: long-animation-frame entries showed 565–962 ms frames with only 100–350 ms of script in them.
- **Post-processing.** The grade pass tone-maps and converts to the output colour space itself (`tonemapping_fragment`, `colorspace_fragment`); there is no separate `OutputPass`. Low: RenderPass + grade; others add bloom.

**Prebake plan (see ROADMAP).** What to bake, by measured cost:
1. Cars: Blender-authored GLBs replace `buildAuthored`. Keep the layer split (body, glass, trim, chrome, lights), the panel pivots (`splitPanels`), engine bays, exhaust outlets and a `BodyShape`-like description for cabin fitting and the garage aero parts, or those systems break. Parked and traffic cars use the far LOD. Garage mods stay runtime meshes attached to named sockets.
2. Textures: KTX2/Basis for the people atlases and ground layers (memory, upload time).
3. Buildings, props, vegetation and venue interiors: export each generator's output per type as GLB with LODs; keep procedural placement. Interiors are only needed near their venue, so they can load on demand.
4. Roads, terrain, colliders and the base map: deterministic from seeds, so they can be precomputed into binary files at build time.
5. Streaming by region once assets are files: load the near ring first, the rest in the background.

Risks: Blender output must keep metres, +Z forward and the pivot conventions above; Draco/meshopt decoders add wasm workers; IndexedDB space can be evicted (always keep a fallback); the benchmark must still produce identical worlds.

## Known technical limitations

- No unit or integration tests beyond `htest()`; CI runs typecheck and build only.
- One handling model for all cars; collision box uses the supercar's dimensions.
- Pedestrians do not react to the walker except through gunfire.
- Single JS bundle (about 1.37 MB, 431 kB gzipped); startup runs on the main thread in `await tick()` slices, so the page repaints between steps but each car model blocks for ~0.3 s on a fast desktop (longer on weak PCs).
- Collision is 2.5D (boxes and circles with height ranges); no true 3D mesh collision.
- Billboard and highway-sign faces are single-sided and look blank from behind.
- Performance has only been measured in a throttled preview browser, not across hardware.
