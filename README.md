<h1 align="center">HEATWAVE</h1>

<p align="center">
  An experimental GTA VI-inspired open-world browser game featuring immersive driving, cinematic visuals and a vibrant tropical city.<br/>
  Built with Three.js, TypeScript and Vite. Fully procedural: no external assets, no backend.
</p>

<p align="center">
  <a href="https://github.com/homophobiaa/heatwave/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/homophobiaa/heatwave/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-0.170-black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
  <img alt="License" src="https://img.shields.io/badge/license-GPL--3.0-blue">
</p>

<p align="center"><img src="docs/screenshots/01-ocean-drive-golden-hour.jpg" alt="Driving down Ocean Drive at golden hour" width="100%"></p>

Heatwave is an experiment in how far AI coding agents and browser-based 3D can be pushed: a sun-soaked, neon-lit Vice City you can drive, drift and walk around, generated entirely in code. It is a tech demo that aims to be genuinely fun, not a commercial game.

> **Status:** early and actively developed. Everything below is implemented and was exercised in a browser, but most testing so far was scripted rather than by hand. See [Development status](docs/DEVELOPMENT_STATUS.md) for what is verified and what is not.

## Screenshots

| | |
| --- | --- |
| ![Downtown](docs/screenshots/02-downtown-afternoon.jpg) **Downtown**: glass towers, planted-median boulevard, planters | ![Causeway](docs/screenshots/03-causeway-sunset.jpg) **Causeway at sunset**: arched bridge over the bay |
| ![Night](docs/screenshots/04-ocean-drive-night.jpg) **Ocean Drive at night**: neon signs, lit windows, headlights | ![Drift](docs/screenshots/05-handbrake-drift.jpg) **Handbrake drift**: smoke and skid marks on the Turnpike |
| ![On foot](docs/screenshots/06-on-foot-ocean-drive.jpg) **On foot**: get out of any car and walk | ![Map](docs/screenshots/07-world-map-gps.jpg) **Full map with GPS**: set a waypoint, follow the route |

All screenshots are real frames captured from the game (the HUD is not shown in them).

## Quick start

```bash
git clone https://github.com/homophobiaa/heatwave.git
cd heatwave
npm ci
npm run dev        # http://localhost:5173
```

`npm run build` type-checks and produces a static build in `dist/` (host it anywhere). Requires Node 18+ and a browser with WebGL2. There is nothing to configure: no API keys, accounts or servers.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate (brakes while reversing) |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Handbrake (starts a drift) / jump on foot |
| W + S together | Power-brake: the rear wheels spin and the tail swings out (burnouts, donuts) |
| C | Cycle camera (standard / far / close / bumper) |
| Mouse | Free-look (click the game to lock the pointer) |
| V | Look behind |
| H | Horn |
| L | Headlights |
| T | Cycle time of day (golden hour, sunset, night, afternoon) |
| R | Reset onto the nearest road |
| F | Get out of / into a car: your own, any parked car, or carjack a traffic car |
| E | Browse a car dealership (on foot inside, or stopped on its forecourt) |
| Shift | Sprint on foot |
| 1–4 / mouse wheel | On foot: unarmed, pistol, micro SMG, pump shotgun |
| Right mouse | Aim (over-the-shoulder) |
| Left mouse | Shoot (also from the hip) |
| R (armed, on foot) | Reload |
| M / Tab | Full-screen map: drag to pan, scroll to zoom, click to set a GPS waypoint, right-click to clear |
| Esc | Pause menu (graphics, time of day, volume, units) |

Gamepad: RT/LT throttle and brake, left stick steer, A/RB handbrake, right stick look, Y get in/out, Back opens the map. On foot: LT aim, RT shoot, LB/RB switch weapon.

## What's in it

- **A compact city** (about 42 km of road, 1,276 buildings): Ocean Drive's Art Deco hotels with neon, Collins Avenue condos, a glass downtown with working traffic lights, two causeway bridges, an elevated Turnpike loop with ramps, winding Coral Heights suburbs, a marina, and open ocean all around.
- **Arcade-simulation driving**: weight transfer, a tyre model with slip curves, automatic gearbox, speed-sensitive steering, handbrake drifting with stability assists, lit tyre smoke that builds as the tyres heat up (adjustable in the pause menu) and skid marks.
- **A cinematic chase camera** that frames your drift angle, widens with speed, avoids walls and supports free-look.
- **Four times of day** with real-time shadows, bloom, animated ocean, and lit windows and neon at night.
- **A living street**: lane-following traffic that obeys signals, about 950 pedestrians who dodge your car, beach crowds, seagulls and about 570 parked cars you can get into.
- **On-foot play**: step out of any car, walk, sprint, jump, and take a different car.
- **Arcade guns**: a pistol, a micro SMG and a pump shotgun with muzzle flashes, tracers and impacts. Shot pedestrians are knocked down and the crowd scatters; every car (traffic, parked and your own) smokes, catches fire and explodes, flipping into the air and setting off its neighbours.
- **A GTA-style map**: building footprints, street names, hover info and GPS routing over the real road graph, mirrored on the minimap.
- **31 fictional cars** with their own handling, gearing and engine sound. Four hero cars have hand-authored bodies built from real published dimensions and design cues: a G80-class sports saloon, an E46-class coupé, an Ioniq 5 N-class electric hatch and a Jesko-class hypercar. Wheels have open spokes, brake discs, calipers and rim barrels.
- **Tuning garages**: drive into one of three workshops for paint, rims, aero, ride height, tint and real performance upgrades, saved between sessions.
- **Car dealerships**: four showrooms with their own stock. Browse on a turntable with a free orbit camera, compare figures measured from each car's physics, and drive away in it (free for now).
- **Synthesized audio**: V8 engine, tyres, wind, ocean and city ambience, all generated with Web Audio.

Not implemented yet: police, missions. See the [roadmap](docs/ROADMAP.md).

## Documentation

| Doc | Purpose |
| --- | --- |
| [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) | Creative direction and design: the authoritative reference |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the code is organised |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Why things are the way they are, and what was rejected |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What's done, what's next, what's only an idea |
| [docs/DEVELOPMENT_STATUS.md](docs/DEVELOPMENT_STATUS.md) | Current state and handoff notes |
| [docs/ASSET_CREDITS.md](docs/ASSET_CREDITS.md) | Third-party licences |
| [CHANGELOG.md](CHANGELOG.md) | Milestone history |
| [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md) | Instructions for AI coding agents |

Tuning values (handling, camera, quality presets) live in [`src/config.ts`](src/config.ts). In development, run `htest()` in the browser console for scripted handling tests.

## Contributing and AI-assisted development

Heatwave is developed largely with AI coding agents. Agents and humans should read [AGENTS.md](AGENTS.md) first. Issues and ideas are welcome.

## License and credits

Released under the [GNU General Public License v3.0](LICENSE). Three.js (MIT), the Oswald and Inter fonts (SIL OFL 1.1) and the build tooling are credited in [docs/ASSET_CREDITS.md](docs/ASSET_CREDITS.md). All models, textures, sounds and map data are original and procedurally generated; nothing from any commercial game is included. "Leonida" and "Vice City" are used only as fictional setting names. Heatwave is an independent fan-inspired project and is not affiliated with or endorsed by Rockstar Games or Take-Two Interactive.
