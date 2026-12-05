# Heatwave — Game Design

The authoritative creative reference. When code and this document disagree, either the code has a bug or this document needs updating; ask the owner if unsure.

Status tags used throughout: **[Implemented]** works in the game today; **[Partial]** exists but incomplete; **[Approved]** requested by the owner but not built; **[Idea]** speculative, not a commitment.

## 1. Direction

Heatwave is an **experimental, increasingly ambitious tech demo that should be genuinely fun to play**. It is *not* intended to become a commercially serious indie game or a GTA VI competitor.

- It exists to explore what AI coding agents and browser-based 3D can do, and the surprisingly strong results from a small number of prompts are part of the point.
- Cool, ambitious, entertaining features and immersion take priority over conventional game-development requirements (content pipelines, balancing, polish passes for their own sake, commercial scope).
- It should still feel like a game, not a "Three.js demo": cohesive art direction, good game feel, a world that invites cruising with no objective.
- The original framing was a demo that could be shown in a video along the lines of "I made GTA 6 run in a web browser using AI": gameplay footage should look impressive.

It captures GTA VI's *identity and feeling of freedom*, not feature parity, in an alternate-universe lightweight browser demonstration. All content is original; no Rockstar assets, names beyond generic setting, or music.

## 2. Atmosphere and visual identity

Unmistakably modern South Florida / Vice City. Hierarchy: atmosphere first, then driving, then everything else. A beautiful world with excellent driving beats many half-built features.

- **Light [Implemented]**: golden-hour default, warm low sun, long shadows, cool shadow fill, pink/orange sky gradients, humid haze via fog, bloom kept subtle, saturated colour grade with a teal-shadow / warm-highlight split.
- **Palette [Implemented]**: pastel pinks, peach, cream, mint and lilac facades; saturated turquoise water; neon (pink, cyan, violet, orange, green); yellow road markings; tall palms.
- **Architecture [Implemented]**: Art Deco hotels with eyebrows, fins, neon trim and name signs; balconied condo towers; glass skyscrapers with setbacks and crowns; mid-rise shops with awnings; tropical houses with pools and garages; strip malls; construction cranes.
- **Water [Implemented]**: depth-coloured turquoise-to-deep-blue, animated waves, Fresnel reflections, sun glints, shoreline foam.
- **Night [Implemented]**: lit windows, neon, street-lamp light pools, headlights and tail lights.
- **Style**: coherent stylised, moderately low-poly. Low-poly must not mean lazy: real architectural features, individually modelled palm fronds, proportioned cars.
- **Never** (from the original brief): a flat green plane with scattered boxes, a generic grid city, rectangular-block cars, flat lighting, palms that are green balls on sticks, roads without markings or sidewalks, a rigid camera, instantaneous steering, a webpage with a small canvas.

## 3. Driving and handling philosophy

Driving is the core of the game. Target: a satisfying **arcade-simulation hybrid** that is predictable with a keyboard but still has skill.

- Progressive acceleration, weight transfer (nose dive, rear squat, body roll), mass and inertia, speed-sensitive steering, lateral grip that is lost and regained gradually **[Implemented]**.
- Handbrake initiates slides; slides are controllable and recoverable; donuts possible **[Implemented]**.
- Throttle + brake together is a power-brake: the rear wheels spin and the tail swings around the front axle (burnouts, donuts) **[Implemented]**.
- Outside deliberate drifting the car is kept stable by assists (stability assist, grip-based yaw limit, light traction control) so quick swerves at highway speed do not spin the car; assists relax in "drift mode" **[Implemented]**. See [DECISIONS](DECISIONS.md).
- Collisions have weight: impulse response, spin, camera shake, sound **[Implemented]**.
- Fixed 120 Hz physics so handling is frame-rate independent **[Implemented]**.
- Every car currently shares the supercar's handling regardless of body style **[Partial]**: visuals differ, physics do not.
- Tyre smoke, skid marks, brake/reverse/head lights, visually steering and rotating wheels **[Implemented]**.
- Controls: keyboard first; analog gamepad supported **[Implemented]**.

## 4. Camera

The camera is a major contributor to feeling "expensive"; it was to be tuned heavily.

- Cinematic third-person chase camera with spring-damped position and yaw, inertia, speed-based FOV, subtle speed shake, acceleration pull-back **[Implemented]**.
- Drift framing: the camera blends toward the velocity direction so the car's angle is visible **[Implemented]**.
- Camera collision avoidance, auto-recentering, mouse free-look, look-behind, four distances (standard, far, close, bumper) **[Implemented]**.
- Rumble off-road and on landings; reduced yaw stiffness in the air **[Implemented]**.
- Over-the-shoulder on-foot camera with mouse orbit and auto-follow **[Implemented]**.
- Avoid motion sickness, clipping and snapping.

## 5. World design

Roughly 3.6 km across, handcrafted road graph, intentional geography rather than a repeating grid. **Compact is better than empty**: the owner asked for empty space to be removed, so the map is a rounded landmass surrounded by open ocean **[Implemented]**.

| District | Character |
| --- | --- |
| Ocean Drive / Vice Beach | Signature area: beachfront boulevard, Art Deco hotels, café seating, palm promenade, beach park with a winding beachwalk, lifeguard towers, volleyball nets |
| Collins Avenue | Balconied condo towers parallel to Ocean Drive |
| Downtown | Glass towers, signalised grid, planted-median boulevard (Biscayne), construction cranes |
| MacArthur and Venetian causeways | Arched bridges over the bay, skyline views |
| Leonida Turnpike | Elevated 6-lane highway loop with ramps, overhead signs, billboards, barriers |
| Coral Heights | Winding residential streets, houses with pools and driveways, hedges |
| Bayside Marina, Palm Island | Docks and yachts, luxury waterfront homes |
| Edgewater, Little Havana, Sunset Shores | Mid-rise shops, colourful Calle Ocho, outer beaches with shore palms |

Environmental detail follows logic: street furniture on sidewalks, palms on medians and promenades, planters at busy corners, parked cars at kerbs and in driveways **[Implemented]**. Roads have lane markings, crosswalks, stop lines, curbs and sidewalks.

## 6. Gameplay mechanics

Implemented today **[Implemented]**:

- Free-roam driving in a supercar from spawn on Ocean Drive; no objectives required.
- Get out of the car (F) and walk, sprint (Shift) and jump (Space); get into your car, **any parked car**, or **carjack any traffic car** (it becomes a full physics car; the car you leave stays where you left it).
- Civilian traffic obeys signals and slows for obstacles (including the player on foot); shoving it makes cars crash and spin.
- Pedestrians walk sidewalks and dive out of the way of a fast car; a very fast hit knocks them down for a few seconds.
- **Weapons (on foot)**: unarmed, pistol, micro SMG, pump shotgun (1–4 or wheel). Hold right mouse to aim over the shoulder, left mouse to shoot (hip fire works too), R to reload; reserve ammo is infinite. Arcade hitscan with spread that grows with sustained fire.
  - Pedestrians hit are knocked over backwards, lie down for a few seconds, then get up and run. Gunfire makes everyone within ~45 m flee and drivers floor it through red lights.
  - Every car takes damage (traffic, parked, left behind and the player's own): it smokes when badly hit, catches fire when wrecked, then explodes after a couple of seconds, flipping into the air and landing charred (sometimes on the roof) while it keeps burning. Wrecks cannot be entered. The blast knocks down pedestrians, shoves and damages nearby cars (chain reactions) and pushes the player's car. A burning car can still be driven; if it explodes with the player inside, the player is thrown out unhurt.
  - No health, wanted level or police yet: the player cannot be hurt.
- Four times of day, switchable on demand (T or pause menu); no automatic day/night cycle yet.
- Full-screen map (M/Tab) with pan, zoom, hover info and street names; click to set a waypoint and get a GPS route over the real roads, shown on the minimap with distance remaining.
- Reset to the nearest road (R); drowning is handled by auto-reset.
- Minimal Rockstar-flavoured HUD: minimap, speedometer, gear, rev bar, district name on entry, control hints that fade.
- Pause menu: graphics presets, time of day, volume/mute, units.

## 7. Progression

None, deliberately. There is no money, XP, unlock or mission structure. A player should enjoy cruising for several minutes with no objective. Anything added later should be fun in itself rather than a progression treadmill.

## 8. Owner preferences

These are statements the owner has actually made (distinct from agent assumptions; see [DECISIONS](DECISIONS.md) for the latter):

- Work fast and autonomously; do not ask for approval on routine decisions. Several tasks were given strict time boxes.
- Visual atmosphere and identity are the top priority, then driving, then camera, then world.
- More detail is better ("make it much more detailed"), as long as it stays coherent.
- The world must not feel empty: **"better small than empty"**.
- The map should behave like a real GTA map: detailed, responsive and functional.
- You should be able to leave the car.
- Weapons are wanted (**[Implemented]**: arcade scope, see section 6).
- Enthusiasm for the agent testing the game by itself in the browser and for results that look far beyond a typical AI-generated browser game.
- The project should be a maintained repository with persistent context for future AI sessions.

Not yet expressed (so do not assume): opinions on how the handling *feels* in hand, on specific car choices, on audio, or on difficulty.

## 9. Deliberately deprioritised

From the original brief, pending the core experience being excellent: extensive missions, complex combat, inventory, dialogue trees, multiplayer, backend services, elaborate menus, licensed music. Pedestrian AI was explicitly low priority and is simple. External asset sourcing was allowed but not required; everything is procedural.

## 10. Confirmed design decisions

See [DECISIONS.md](DECISIONS.md). Highlights: procedural assets only; custom arcade physics rather than a physics engine; hand-authored road graph; compact rounded world; assisted handling with a drift mode; all cars share one handling model for now; frontend-only architecture; fictional state name Leonida kept for in-world places while the project brand is Heatwave.

## 11. Approved but not built

- Nothing at the moment. Weapons were built with an arcade scope (section 6); police, wanted levels and player health remain ideas.

## 12. Ideas (not commitments)

Brainstormed from the original brief's optional list and the demo direction. None of these is promised:

- Police and a wanted level; chases.
- Time trials, race checkpoints, speed cameras, stunt jumps.
- Per-vehicle handling classes, vehicle selection, garages, motorbikes, boats, helicopters.
- Automatic day/night cycle, weather (rain, storms, wet roads), radio stations with original synthesized music.
- Destruction and richer crash damage; ragdoll pedestrians.
- Photo mode, replay camera, cinematic intro flythrough.
- More districts, interiors, an airport or port, denser skyline.
- Richer pedestrians and traffic behaviour (reacting to the on-foot player, emergency vehicles).
- Procedural missions, sandbox toys and chaos mechanics that make the tech demo entertaining.
