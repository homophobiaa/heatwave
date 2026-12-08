# Heatwave — agent instructions

Shared instructions for coding agents (Claude Code, Codex, others). `CLAUDE.md` imports this file; keep project-wide rules here and put tool-specific notes in the tool's own file.

## What this is

Heatwave is a long-term, experimental project: an increasingly ambitious tech demo, inspired by GTA VI, that should be genuinely fun to play. It is a driving sandbox that runs entirely in the browser (Three.js + TypeScript + Vite). The world — buildings, palms, sky, ocean — is procedural; cars are real 3D models baked offline into `public/cars` (see docs/ASSET_CREDITS.md) and people are skinned models. There are no API keys and no backend. Fictional setting: Vice City in the state of Leonida (South Florida).

**Direction (owner-confirmed):** Heatwave is not meant to become a commercially serious indie game or a GTA VI competitor. It exists to explore what AI coding agents and browser 3D can do, and to be entertaining. Favour cool, ambitious, fun features and immersion over conventional game-studio requirements. It is still not disposable: keep the code healthy, the docs current and the history clean.

## Priorities (in order)

1. Visual atmosphere and identity (warm tropical light, pastel Art Deco, neon, turquoise water).
2. Satisfying, predictable arcade driving.
3. Cinematic third-person camera.
4. A believable, cohesive open world.
5. Lighting, shadows and effects.
6. World liveliness (traffic, pedestrians, detail).
7. Performance and stability (60 fps at 1080p on a decent desktop).
8. Extra gameplay systems.

Prioritize gameplay quality, atmosphere, visual consistency and game feel over adding features. A small, polished world beats a large empty one. Do not build missions, dialogue, inventories or multiplayer ahead of the core experience.

## Commands

```bash
npm ci               # install from the lockfile
npm run dev          # Vite dev server on http://localhost:5173
npm run typecheck    # tsc --noEmit
npm run build        # typecheck + production build into dist/
```

There is no unit-test framework. In dev, `htest()` in the browser console runs scripted handling tests (see `src/dev/handlingTest.ts`), and `ctest()` runs collision regression checks: ramming parked cars (no duplicates) and running at pedestrians (no pass-through or teleports); see `src/dev/worldTest.ts`. Run `ctest()` after touching crashes, traffic or pedestrians. `npm run validate:cars` checks every car model's scale, origin, wheels, layers and triangle budgets; run it after building a model. `window.game` exposes the running `Game`; `game.frame(dt)` steps it deterministically for scripted checks.

## Conventions

- Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before changing a system; read [docs/DECISIONS.md](docs/DECISIONS.md) before replacing an approach — several were rejected on purpose.
- Creative direction lives in [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md); status in [docs/DEVELOPMENT_STATUS.md](docs/DEVELOPMENT_STATUS.md); plans in [docs/ROADMAP.md](docs/ROADMAP.md).
- Tunable values (handling, camera, quality presets, palette) live in `src/config.ts`. Add new tunables there, not as magic numbers.
- Physics runs at a fixed 120 Hz step with render interpolation; never tie handling to frame rate.
- World units are metres; +X east, +Z south; car forward is `(sin heading, cos heading)`.
- Repeated objects must be instanced (`src/utils/chunked.ts`) or merged (`GeoBuilder`); avoid thousands of separate meshes. Prefer shared geometry and materials.
- Procedural content must remain visually sophisticated (real architectural features, individual palm fronds) — never plain boxes and spheres. Cars are never generated: a new car is a real 3D model built with `scripts/build_vehicles.py` and taken through docs/VEHICLE_CHECKLIST.md.
- Never let a missing optional resource prevent the game from running.
- Inspect existing systems before replacing or significantly modifying them. Avoid unnecessary architectural complexity and premature abstraction.
- TypeScript is `strict`. Keep modules small and separated by system.

## Testing and verification

- Compilation is not verification. For any gameplay or visual change, run the game, exercise the change, and inspect real rendered screenshots (including at night and at speed when relevant).
- For driving/camera changes, run `htest()` and drive the affected scenario; check performance (draw calls and triangles via `renderer.info`).
- Report what was verified and what was not; say so plainly when something could only be checked via scripted input rather than real play.
- Preserve existing working functionality. If a change risks regressions elsewhere (physics, roads, collisions, map), check them.

## Git and documentation

- Make meaningful, appropriately scoped commits at natural milestones, with Conventional Commits messages (`feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `chore:`). Never lump a whole session's unrelated changes into one commit.
- Keep significant docs current as the game evolves. After substantial work, update `docs/DEVELOPMENT_STATUS.md`; update `docs/ROADMAP.md` and `CHANGELOG.md` for milestones, and `docs/DECISIONS.md` when a significant decision is made or reversed.
- Push completed, verified work to GitHub (`origin/main`) when appropriate.
- Never force-push, rewrite published history or discard existing work without explicit approval.
- Respect established creative decisions and the owner's stated preferences; if you want to change one, ask first.
- Do not commit secrets, local config, `.claude/`, build output or `node_modules`.
