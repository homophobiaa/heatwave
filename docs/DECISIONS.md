# Heatwave — Decisions

Significant technical and creative decisions, with reasons, so they are not undone by accident. Each lists who decided: **Owner** (explicitly requested or confirmed) or **Agent** (chosen during implementation; open to revision, but ask first).

## Direction

**Heatwave is an experimental tech demo that should be fun, not a commercial game.** (Owner.) Explore what AI agents and browser 3D can do; prefer cool and ambitious over conventional studio requirements. It is still maintained long-term. See [GAME_DESIGN](GAME_DESIGN.md).

**Atmosphere, then driving, then camera, then world, then everything else.** (Owner, original brief.) A beautiful world with excellent driving beats many mediocre features. Do not build missions, dialogue, inventories or multiplayer before the core is excellent.

**Work autonomously and fast.** (Owner.) Do not ask approval for routine choices; time-boxed tasks are meant literally.

**Compact beats empty.** (Owner: "better small than empty".) The world was trimmed: the empty western strip (Palmetto Flats) and its roads were removed, the mainland coast was rounded, ocean surrounds the city, and a few streets and shore palms were added. Do not enlarge the map with empty land; add density before area.

## Technology

**Three.js + TypeScript + Vite, frontend only.** (Owner, original brief.) No backend, API keys or accounts. The only persistence is `localStorage`.

**Everything is procedural; no downloaded models, textures, HDRIs or audio.** (Agent.) The brief allowed procedural fallbacks. Procedural content keeps the repo small, licence-clean and independent of external hosts, and it let facades, palms and cars be tuned in code. External CC0 assets remain an option for specific upgrades (record any in [ASSET_CREDITS](ASSET_CREDITS.md)).

**Ground surfaces use CC0 photo scans, with the procedural ground as fallback.** (Agent, owner asked for a major ground overhaul and allowed external textures.) Procedural noise could not give asphalt aggregate, sand grain or lawn detail that reads as real up close. Eight ambientCG CC0 scans (grass, worn grass, two sands, two asphalts, concrete, paving) are processed by `scripts/build_ground_textures.py` into small colour and normal/height JPEGs in `public/textures/ground/` (about 6 MB) and loaded into two texture arrays. Cracks, repair patches, ripples, wet shoreline, transitions and tints stay procedural on top. If the files fail to load, every shader keeps its old procedural colours. CC0 means the files can live in Git.

**Hero cars are authored procedural bodies with modelled parts; no downloaded car models.** (Owner allowed procedural, real 3D models or a hybrid and left the choice to the agent.) Each recognisable car gets its own model file: a lofted surface drawn from the real car's published dimensions, design cues projected onto it, and separately modelled 3D parts (wheels, mirrors, wings, tips). Downloaded models were rejected: licences for recognisable cars are rarely clean, their trademarks would undo the fictional makes, and they would not share the game's materials, LODs and damage. Fewer cars done this way beat many generic ones, so the rest of the roster keeps the older analytic profile until each is authored.

**Reversed in part: cars can use baked bodies made from real 3D models, with the procedural body as the fallback.** (Owner, vehicle overhaul brief: the procedural cars are among the weakest-looking parts of the game; any practical way of sourcing or making car meshes is fine; the project is a private, non-commercial experiment, so licensing should not block asset choice, but sources and restrictions must be recorded.) `scripts/build_vehicles.py` turns a source model into the same five layers the procedural bodies use (paint, glass, trim, chrome, lights) plus a wheel, a cabin and three levels of detail, so the concerns that led to the earlier decision do not apply: baked cars share the paint and light shaders, dents, traffic instancing and colours with every other car. What stays from the earlier decision: fictional makes and names, and no manufacturer badges (the build drops them). Because the GitHub repository is public, only bodies whose source licence allows redistribution are committed; the others are built locally and ignored by Git, and those cars show their procedural body for anyone without the files. (Agent.) Layers and flat colours instead of the source's textures and materials: one material set for all cars keeps paint, finishes, liveries, night lighting and instanced traffic working, at the cost of textured details (badging, dashboard graphics, tyre lettering).

**Every car is a real 3D model; the generated car bodies are gone.** (Owner, 2026-12-08: once the last cars are converted, make sure none of the old generated-from-code vehicles are left in the game.) All 32 roster cars have a model in `public/cars`, tracked in Git. The lofted and parametric body builders, their cabins, engine bays, bolt-on kit, build cache and worker pool were deleted. Because AGENTS.md says a missing resource must not stop the game, a model that fails to load is replaced by another car's model with a warning rather than by a generated body. Bringing a generated fallback back would need the owner's say.

**Custom arcade physics instead of Rapier.** (Agent.) The brief said "Rapier or another suitable engine if beneficial". A bicycle-model tyre solver with 2.5D box/circle colliders gives direct control over handling and costs far less than a rigid-body engine for a single car on flat-ish ground. Revisit only if real 3D collision or many dynamic bodies become important.

**Fixed 120 Hz physics with render interpolation.** (Agent; the brief required frame-rate-independent handling.)

**Hand-authored road graph, not procedural roads.** (Agent, from the brief's "designed intentionally, not a repetitive grid".) Roads are data in `roadData.ts`; everything (meshes, buildings, traffic, GPS) derives from the graph.

**Facades are shader-drawn on merged meshes**, not textured per building. Window grids, frames and storefronts come from vertex attributes. This keeps draw calls low while giving architectural detail and night lighting.

**Instancing with spatial chunks and distance culling** for repeated objects. Chunking matters because one giant instanced mesh defeats frustum and shadow culling (a measured 18 M triangles per frame before chunking, ~2 M after).

**Environment reflections come from the procedural sky (PMREM)**, not a downloaded HDRI.

**Performance work must not lower visual quality.** (Owner, Dec 2026.) Optimisations are lossless: warm-ups, uploads ahead of time, skipping work whose result is not visible. Resolution, MSAA, bloom, density and draw distance stay as the presets set them; players can lower them themselves.

~~**Audio is synthesized with Web Audio**, no samples.~~ Revised for the audio overhaul (owner's queue item 9): **engines stay synthesised; one-shots and beds use CC0 recordings.** No CC0 recording can cover every engine layout at every rpm and load, so engines are built in an AudioWorklet that fires each cylinder at its real crank angle (cross-plane V8 burble, boxer lope and the rest come from the firing intervals). Footsteps, impacts, scrapes, glass, doors, the starter, explosions, waves and ambience loops are CC0 recordings from OpenGameArt, cut into fixed-slot banks (1.5 MB in all) by a reproducible script and committed because CC0 allows redistribution. Every bank has a synthesised fallback, so the game still plays without them. A gunshot pack whose licence file contradicted its CC0 tag was left out, so guns stay synthesised.

## Driving and camera

**Assisted handling with an explicit drift mode.** (Agent, found through scripted tests.) A raw tyre model spun out on steering release and on quick lane changes at highway speed, which is unacceptable on a keyboard. Fixes: stability assist, grip-based yaw limit, traction control and slower steering at speed, all relaxed once the handbrake or a power-slide starts "drift mode". Rejected: a pure simulation feel.
In drift mode the angle limiter starts later (`driftMaxAngle`) and only resists rotation that deepens the slide, and throttle partly cancels the self-straightening; the low-speed kinematic blend is keyed to total speed so a sideways slide is never treated as crawling. Throttle + brake is a power-brake that pivots the car around the front axle. Tried and rejected (owner: drift changes must not make the car harder to control): treating full throttle + full lock as a deliberate power slide, and much deeper limits; both spun the car in ordinary corners.

**Body motion rides on per-wheel springs; handling stays on the shared tyre model.** (Owner asked for suspension refinement.) Heave, pitch and roll are integrated from a spring, damper and bump stop at each wheel, so curbs and landings move one corner at a time; the weight-transfer lean is fed in so its steady angle matches the earlier tuned figures. The tyre forces still use the axle-level weight transfer, not the per-wheel loads, to keep the tuned arcade handling and drift assists intact. Replaced: a body height snapped to the average ground under four points with the ground tilt applied instantly.

**One handling model, per-car figures.** (Agent, owner asked for per-vehicle physics.) Every car runs the same tyre model and assists, fed from its own spec sheet: real-world-style mass, weight split, power, torque, gearing, drivetrain and grip, with drag derived from power and top speed. The drift assists are scaled by a per-car drift character instead of being retuned per car, so every car stays controllable on a keyboard. Front-drive cars do weak power-brake donuts and smoke from the front tyres; rear-drive cars keep the full donut. Rejected: separate handling code per class.

**Chase camera blends heading with velocity** so drifts show the car's angle; it is never rigidly attached. Rejected: fixed-offset cameras, aggressive shake.

## World and gameplay

**Leaving the car and swapping into any parked car** (Owner request: "why can't you get out of the car"). Implementation swaps the player car's visuals and pose rather than creating a second vehicle simulation; the car you leave stays parked.

**The map and GPS follow the real road graph** (Owner request for a GTA-style, detailed, responsive map). Base map is rendered once to a canvas; routing is a small Dijkstra over 147 nodes.

**Fictional naming.** Project brand is Heatwave; the fictional state and in-world place names (Leonida Bay, Leonida Turnpike, Vice City districts) stay. No Rockstar assets or music.

**Pedestrians and traffic are deliberately simple.** The brief made pedestrians low priority; they follow sidewalks or lanes and react only to a fast car.

**Weapons are arcade, not a combat system** (Owner: "add guns"; scope chosen by the agent, open to revision). Hitscan rays from the camera through the crosshair, infinite reserve ammo with magazines, three guns (pistol, SMG, shotgun), on foot only. Pedestrians are knocked down and get up again rather than dying, so the city does not fill with bodies and the tone stays light. Cars burn, then explode and flip, with chain reactions, because that is the spectacular part. No player health, wanted level or police yet. Every car can be driven and destroyed (Owner: "I want all cars driveable with physics and destroyable"): carjacking turns an instanced traffic car into the single physics car (the car you leave becomes a static full-detail car); a parked car becomes a full-detail car the first time it is shot or blasted. Head/tail lights move between car visuals instead of being re-created, so the scene's light count never changes. All combat effects share two pooled particle systems, one line mesh and one point light that stays in the scene (adding/removing lights would recompile shaders).

**(Superseded: see "Realistic people" below.)** **Characters are one procedural body with outfit masks, animated in the vertex shader.** (Agent, character pass.) Every pedestrian shares one geometry per LOD; outfits, hair and accessories are parts switched by per-instance mask bits, and walking and poses are computed per vertex from a small bone set. This keeps hundreds of varied, animated people in three draw calls (plus shadows) and avoids per-person skeletons and `SkinnedMesh` objects. The player uses the same body as a regular bone hierarchy so gameplay code can pose it freely.

**Car detail follows an analytic body profile.** (Agent, vehicle pass.) Seams, handles, lights and trim are placed with the same functions that generate the body loft, so they sit on the surface for every shape instead of being hand-positioned per car. See-through glass with a cabin is limited to individually rendered cars (player and loose cars); instanced traffic keeps opaque tinted glass.

**Settings are one schema; graphics presets are a starting point.** (Agent, owner asked for a full settings menu.) Every option is a schema entry rendered by one generic menu, so new options need no UI code. Choosing a preset sets every graphics option; changing one makes the preset Custom. Traffic density moved from the graphics preset to Gameplay because it is a sandbox choice as much as a cost. Benchmarks ignore the player's settings so results stay comparable.

**Car-to-car collisions use a small custom solver, not a physics engine.** (Agent, owner asked for a collision overhaul and to check whether custom code is enough first.) The root causes were missing masses and an ad-hoc traffic shove, not the lack of an engine. Non-player cars are planar rigid bodies only while they move (promoted on contact, asleep again at rest), so hundreds of parked and traffic cars cost nothing until touched, and the player's tuned VehiclePhysics stays as it is. Revisit if roll-overs or stacking need real 3D dynamics.

**Dents bend copies of the shared body, not the shared body.** (Agent, owner asked for damage and deformation.) Car bodies are cached per model and shared, so the first dent gives a car private position and normal attributes (index, colours and uvs stay shared) and pushes vertices in body space; dents are stored as data in the car's state so a rebuilt visual re-applies them and a repair just restores the shared geometry. Rejected: a physics-driven soft body, and vertex-shader dents (they would not survive rebuilds or show in shadows correctly).

**Tracks fake their depth.** (Agent, owner asked for ruts.) Tyre tracks are multiply-blended quads shaded from a cross-section profile and the sun direction, so they read as pressed in without touching the terrain mesh, its collision or the physics. Rejected: displacing the terrain (chunked meshes shared with physics heights, far more costly).

**Street furniture breaks by sweep, not by collision response.** (Agent, owner asked for destructible props.) The car's box is swept against a grid of breakable props before each physics step, so a prop goes over before the solver could bounce the car off it; standing props stay instanced and only knocked-down ones become meshes from a pool compiled at load. Rejected: giving every prop a rigid body or collider.

## Project and process

**Licence: GPL-3.0** (Owner chose it when creating the repository). `package.json` says `GPL-3.0-only`; confirm if `-or-later` was intended.

**Layered commit history on top of GitHub's initial commit; never force-push.** (Owner: no single massive commit.) Early commits are grouped by subsystem and do not each build on their own. Published history is not rewritten.

**Scripted verification through `window.game` and `game.frame()`.** (Agent.) Real key events in the preview pane are unreliable, so tests set inputs from code. State plainly when feel was not tested by hand.

**Docs and agent files:** `AGENTS.md` holds shared agent rules; `CLAUDE.md` imports it. No conversation transcripts or personal information go into the repo.

## Rejected or avoided approaches

- Flat plane with scattered boxes, generic grid city, palms as spheres on sticks, rectangular-block cars, flat lighting (original brief).
- A rigid camera, instantaneous steering, arcade movement with no inertia (original brief).
- Downloading external model packs or an HDRI for now (not needed; ground scans are the one exception, see above).
- A full rigid-body physics engine (see above).
- Deployment workflows, sync tooling and elaborate infrastructure (owner, repository setup brief).
- Enlarging the map with empty land (owner: better small than empty).
- Treating compilation as sufficient verification (owner, standing instruction).

## Realistic people

**Characters are real skinned MakeHuman bodies with retargeted CC0 animation; the procedural body is the fallback and the far crowd.** (Owner: "a dramatic improvement, not another iteration of procedural humanoids"; external assets allowed.) 18 people are built offline in headless Blender (MPFB 2, CC0 MakeHuman assets) into one skinned mesh and one texture atlas each; 48 Quaternius clips (CC0) drive them through `Human`, a small pose blender. Near people get skinned bodies, mid-distance ones keep the shader crowd tinted to match.

**Feet are planted with IK foot locking, not by trusting clip speeds alone.** (Agent.) While a clip has a foot down it is held where it touched and the two-bone leg IK reaches it; contact is judged per foot at the ball against that foot's own lowest point. Rejected: velocity-based contact (it locked feet too long, then they snapped) and a cadence feedback loop that sped the clip up from measured drift (it ran away because touchdown and toe-off frames bias the drift). `ftest()` measures slide.

**Walking speed follows the animation: 1.5 m/s for the player, 1.05-1.45 m/s for pedestrians.** (Agent, from the owner's "movement speed must correspond to animation speed".) The clip set has nothing between a natural walk and its jog (6.4 m/s natural); a sweep showed every speed from 1.6 to 3 m/s slides whatever the blend. The old 2.4 m/s walk sat in that gap. Sprint is unchanged. If a faster default is wanted, add a jog tier (needs a jog clip near 3-4 m/s) rather than raising the walk.

**Guns are held from a solved grip and hands close procedurally.** (Agent.) `GRIP.r` is derived from the pistol aim pose (handle at the palm, barrel along the forearm), and `Human.curlL/curlR` bend the fingers about the knuckle line because the clips keep hands open.

**The loading screen shows work continuously; load time itself is unchanged.** (Owner: it looked frozen.) Compositor-driven spinner and shimmer, ~75 progress updates, per-model reporting in the slow car steps, `compileAsync`. Most of the ~18 s is generating car bodies (parked cars ~9.7 s, hero bodies ~3.6 s); baking them at build time is the suggested next step, not done yet.

**Falls use a light Verlet ragdoll, then a motion-captured get-up chosen by how the body lies.** (Agent, for the owner's Phase 2 brief.) 17 points with a rigid torso and joint limits, written in the project rather than adding a physics engine, simulate only while a body is moving; the get-up is aligned to the body's pelvis and head direction and cross-faded in. Rejected: the CMU fall takes (a stunt dive and a rug-pull, nothing like being hit) and a full rigid-body library (weight and integration cost for a few bodies at a time). Known limit: the ragdoll collides with the ground only.

**More motion capture comes from CMU and 100STYLE, imported in the browser.** (Agent.) Quaternius has no side steps, backward movement or face-down get-ups. CMU (free incl. commercial use, not resellable) gives the get-ups; 100STYLE (CC BY 4.0) gives clean single-actor side, backward and forward cycles. Each source is retargeted into the canonical format by `src/dev/animImport.ts`, with loops found automatically. Diagonal moves pick the nearest quadrant and twist the legs, because blending two actors' cycles slid up to 1.7 m/s.

## Strip club

**Dancers are the existing bikini body made topless at load, not a new offline build.** (Owner asked for a GTA-style strip club with topless dancers, jiggle physics and a first-person lap dance.) Blender is not available on every machine, and the body already has textured skin under the bikini top: the top's triangles are dropped and the few holes cut under the cups are fanned closed. Repainting the atlas was tried and rejected: the atlas is fine, the patches were holes. Nudity is a setting (`gp.nudity`, on by default) so it can be turned off.

**Women's bodies carry painted anatomy, and skirts no longer hollow out the body under them.** (Owner: women in skirts had no underwear and a featureless groin, which broke realism; owner chose nude anatomy over adding underwear.) The build paints the anatomy into each woman's own skin texture, in tones taken from her skin, at the spot where the CC0 skins01 skins place it. Pubic hair comes from the CC0 "Alana" skin, tinted to her head hair and trimmed per character (`GROOM`: bare, strip or natural). The first pass used the Alana skin as it is, which owner rejected: it reads as a dark patch. The other CC0 skin paints a small, cartoonish red mark. There is no modelled geometry: a painted texture reads correctly at game distance and adds no triangles. Under skirts and dresses (`OPEN_BELOW`), the build keeps the body from the crotch down instead of applying the garment's cut-away. business_f's suit skirt used to leave her hollow from knees to chest. Because the anatomy is baked into the atlas, the `gp.nudity` setting does not hide it; it only shows from below a skirt.

**Jiggle is a spring per soft region applied in the vertex shader.** (Agent.) The skeleton has no breast or glute bones, so each region's centre trails its anchor bone on a damped spring and the offset moves nearby vertices (smooth falloff) in bind space before skinning. Cheap (four springs per dancer) and needs no rig changes. The same shader pushes those regions outward (owner asked for a fuller chest and seat), so the shape change needs no new mesh either.

## Posture

**Upright stance is a procedural pass, not new clips.** (Owner said everyone looked bent over.) The UAL clips lean the spine forward about 10° and bend the knees about 25° on the MakeHuman bodies. `Human.posture()` measures the pelvis-to-neck lean each frame and turns most of it back over the three spine bones, and the pelvis is raised a little while standing or walking so leg IK straightens the knees. Idle now leans about 5° with about 5° of knee bend.

## Loading on weak PCs

**Authored car bodies are built in a pool of module workers during loading, fed through the car cache.** (Owner: loading takes about a minute on weak PCs and looks frozen.) The builders are plain TypeScript with no DOM at module level, so the same code runs in a worker; results come back as transferred typed arrays and enter the same in-memory map the IndexedDB cache fills, so the rest of the game sees no difference. Cold loads on the dev PC roughly halved, and the longest loading-screen stalls dropped from about 1–2 s to under 0.5 s. A worker failure or missing Worker support falls back to main-thread builds. Prebaking the cars in Blender remains the long-term plan (ROADMAP) and waits for the owner.

**Tried and rejected: posing distant skinned pedestrians at half rate on Low/Medium.** (Agent.) A/B in the same page showed no gain (0.44 ms vs 0.47–0.52 ms for the pedestrian section with 3–6 skinned people), so skeleton posing is not the cost there.

**2026-12-14 — Keep private assets out of production.** Vite's normal public-directory copy includes ignored files. The production plugin now excludes the local subtree and only development loaders consult it. A shared offline scanner keeps source transforms, names and material references for later optimization. Vehicle baking retains the existing three levels, shader layers and measured collider contract. A failed local car must fall back to the same shipped body before another car can stand in.
