@AGENTS.md

# Claude Code notes

- Project rules, priorities, commands and Git expectations are in the imported `AGENTS.md`. Don't duplicate them here.
- To verify visual or gameplay changes, start the dev server and use the in-app browser: `preview_start`, then drive the game with scripted input (set `game.input.drive = () => ({throttle, brake, steer, handbrake})`, step with `game.frame(1/60)`, teleport the car with `game.car.place(x, z, heading)` then `game.chase.snap(game.car)`). Real key events through the preview pane are unreliable, so say when feel could not be tested by hand.
- Capture full-resolution frames with `renderer.domElement.toDataURL()` immediately after a `game.frame()` call (the drawing buffer is cleared between tasks).
- Before ending a substantial task: run `npm run typecheck` and `npm run build`, update `docs/DEVELOPMENT_STATUS.md`, and commit in scoped Conventional Commits.
- Docs map: [GAME_DESIGN](docs/GAME_DESIGN.md) (creative reference) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [DECISIONS](docs/DECISIONS.md) · [ROADMAP](docs/ROADMAP.md) · [DEVELOPMENT_STATUS](docs/DEVELOPMENT_STATUS.md) · [ASSET_CREDITS](docs/ASSET_CREDITS.md) · [CHANGELOG](CHANGELOG.md).
