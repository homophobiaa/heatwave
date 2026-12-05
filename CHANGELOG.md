# Changelog

Meaningful milestones only, newest first. Heatwave has no tagged releases yet, and entries are not dated; the Git history has exact commits. Update this file for significant additions, not every small change.

## Unreleased

### Repository and tooling
- Named the project Heatwave and published it on GitHub (GPL-3.0), with a layered commit history built on the initial commit.
- Added CI (Node 20: `npm ci`, typecheck, production build), `AGENTS.md` and `CLAUDE.md` for AI coding agents, a README with real screenshots, and the `docs/` set (design, architecture, decisions, roadmap, status, asset credits).

### Compact world pass
- Removed the empty western strip (Palmetto Flats) and its roads; rounded the mainland coastline with open ocean around the city; added Edgewater North streets and palm-lined outer beaches. The road graph remains one connected network.

### Map and GPS
- Added a full-screen map (M or Tab): building footprints, roads, bridges, water depth, district and street labels, pan, zoom and hover info.
- Click to set a waypoint; a Dijkstra GPS route over the real road graph is drawn on the map and minimap with distance remaining. The minimap now uses the same detailed base map and has a north marker.

### On-foot play
- Press F to leave the car; walk, sprint and jump with a simple animated character and an over-the-shoulder camera.
- Get into your car again or any of the ~570 parked cars; the car you leave stays where you parked it.

### Detail pass
- About 950 pedestrians that dodge or are knocked down by a fast car, beach-goers on towels, seagulls, flowering planters, shade trees, a winding beachwalk, construction cranes and shore palms.

### Handling and camera polish
- Render interpolation of the fixed-step physics; steering that slows with speed; light traction control, downforce, a grip-based yaw limit and a stability assist; an explicit drift mode entered with the handbrake. Fixed spin-outs on steering release and high-speed lane changes found in scripted tests.
- Camera: airborne smoothing, speed-based height, rumble on grass/sand and landings; lighter tyre smoke.
- Added the dev-only `htest()` scripted handling test.

### Initial build
- Procedural Vice City: Ocean Drive with Art Deco hotels and neon, Collins Avenue condos, glass downtown with working traffic lights, causeway bridges, elevated Turnpike with ramps, Coral Heights suburbs, marina.
- Hand-authored road network (~42 km) with shader-drawn lane markings, sidewalks, curbs, crosswalks, bridges and barriers.
- Lighting and effects: golden-hour sun with shadows, procedural sky and clouds, animated turquoise ocean with foam, bloom and colour grade, four times of day with night lighting.
- Driving: tyre model with weight transfer, automatic gearbox, handbrake drifting, collisions, tyre smoke and skid marks.
- Cinematic chase camera with drift framing, free-look and four distances.
- Lane-following traffic that obeys signals; parked cars; synthesized V8, tyre, wind, ocean and city audio.
- HUD, minimap, pause menu with graphics presets, loading screen, gamepad support.
