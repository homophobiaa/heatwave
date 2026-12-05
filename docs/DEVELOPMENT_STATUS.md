# Heatwave — Development Status

A living handoff. Keep it current and short; history belongs in [CHANGELOG](../CHANGELOG.md).

## Current state

Playable, public, and documented. Launching shows a Heatwave title over the Ocean Drive scene; clicking starts a drive in a pink supercar on Ocean Drive at golden hour. The full feature set is listed in [GAME_DESIGN](GAME_DESIGN.md) section 6. The code is ~7,100 lines of TypeScript ([ARCHITECTURE](ARCHITECTURE.md)). `main` is pushed to https://github.com/homophobiaa/heatwave; CI runs `npm ci`, `npm run typecheck` and `npm run build`.

## Most recently completed

1. Project named Heatwave, published to GitHub with a layered commit history.
2. Repository configured (description, topics, Issues and Discussions), README with real screenshots, CI workflow, agent instructions (`AGENTS.md`, `CLAUDE.md`) and the `docs/` set.
3. Before that: compact-world pass, full map with GPS, on-foot play and car swapping, detail pass, handling and camera polish.

## Current priorities

See [ROADMAP](ROADMAP.md) near-term list: hand-test feel, weapons, reactions to the on-foot player, billboards, per-vehicle handling, day/night cycle.

## Unfinished implementation work

- **Weapons**: requested ("add guns"), not started. No code exists.
- Nothing else is partially implemented in code.

## Known bugs and limitations

- Highway billboards and overhead signs look blank/dark from behind (single-sided faces); seen in the drift screenshot.
- Traffic does not avoid or react to the on-foot player; pedestrians only react to the car, not the walker.
- Every car handles like the supercar, and uses its collision box.
- Time of day changes only on request (T or pause menu).
- Taking a parked car leaves your previous car parked in place; the list of abandoned cars is unbounded in memory (tiny, but not capped).
- Edgewater North streets (added in the compact-world pass) were verified as connected in the road graph and visible on the map but have not been driven end to end.

## Technical debt

- No unit tests; verification relies on `htest()`, scripted browser runs and screenshots.
- `Game.ts` (≈525 lines) mixes loop, modes, HUD, enter/exit and GPS; fine for now, split when it grows.
- Magic numbers remain in some generators (`Buildings.ts`, `Props.ts`, `Detail.ts`); only handling, camera and quality are centralised in `config.ts`.
- Some early commits do not build on their own (the history is layered by subsystem, not reconstructed per feature); only later commits build.
- Source of truth for "what is on the map" is split between `roadData.ts` and generators; there is no editor.

## Testing results (what was actually run)

- **Type-check and production build**: pass (`npm run typecheck`, `npm run build`). Bundle ~716 kB (202 kB gzip).
- **Scripted handling (`htest()`)**: 0–60 mph in about 4.2 s, 0–100 mph in about 7.5 s, ~164 mph after 20 s, 30 m/s to stop in about 2.7 s; a quick lane change at ~134 mph and a 67 mph slalom stay under 0.15 rear slip; handbrake drifts and donuts reach 0.8–1.1 slip and recover within a couple of seconds.
- **Graph check**: all 147 road nodes are in one connected component (247 edges, ~42 km); GPS routing works between Ocean Drive and Downtown (about 1.2 mi via the Venetian Causeway).
- **Interaction checks (scripted)**: exited the car, sprinted along Ocean Drive, entered a parked sedan and drove off; opened the map, hovered, zoomed, set a waypoint and saw the route on the minimap.
- **Visual checks**: screenshots of Ocean Drive (golden hour and night), downtown, the causeway at sunset, a drift, on foot and the map, all in this repo under `docs/screenshots/`.
- **Performance**: in a throttled in-app preview browser, about 2.3 M triangles and 450 draw calls per frame; earlier, with fewer objects, about 7 ms GPU per frame. No measurements on other hardware. Frame-rate readouts in that preview are unreliable.
- **Not tested**: real keyboard and gamepad feel, audio quality by ear, long play sessions, other browsers, low-end hardware, mobile.

## Recommended next steps

1. Play it by hand for ten minutes and write down what feels wrong; retune from that.
2. Decide the weapons scope (suggested: a couple of fun guns with hit effects, ragdolling pedestrians and traffic reactions, without a combat system).
3. Quick wins: double-sided billboards, traffic/pedestrian reaction to the walker, automatic day/night.
4. Consider optional static hosting so the demo can be shared by link.

## Unresolved questions

- Weapon scope and tone: arcade fun, or something closer to GTA combat?
- Should in-world "Leonida" place names stay, or move to a Heatwave-specific fiction?
- Is `GPL-3.0-only` (set in `package.json`) intended, or `GPL-3.0-or-later`?
- Target hardware for performance work.
- Any appetite for hosting a playable demo.
