# Local assets

Heatwave can use models that must not be published (bought packs, files exported from other
games, anything without a licence that allows redistribution) **on your machine only**. They never
enter Git: recipes live in `scripts/local/` and built files in `public/local/`, both gitignored,
and the game reads `public/local/` after the committed folders, so a local model replaces the
committed or drawn one of the same name. Without these folders the game runs exactly as the
repository ships it.

Put source files anywhere under `scripts/.cache/` (also gitignored), e.g. `scripts/.cache/local/`.

## Weapons

Ids: `pistol`, `smg`, `shotgun`, `rpg`. Sources: `.glb` or `.gltf`.

1. Look at the file: `node scripts/build_weapons.mjs --inspect scripts/.cache/local/my_smg.glb`
   prints every mesh node with its bounds and materials. Note which axis the barrel runs along.
2. Write `scripts/local/weapons.json` (an array, one entry per weapon):

   ```json
   [
     {
       "id": "smg",
       "file": "scripts/.cache/local/my_smg.glb",
       "forward": "+x", "up": "+y",
       "parts": { "body": "body|receiver", "bolt": "bolt", "stock": "stock" },
       "mag": "mag",
       "length": 0.46,
       "grip": [0.3, 0.25],
       "muzzle": 0.8,
       "tris": 12000, "tex": 1024
     }
   ]
   ```

3. `node scripts/build_weapons.mjs` (or `... smg` for one). It writes
   `public/local/weapons/smg.glb` and `public/local/weapons/weapons.json`.
4. Reload the game. `gtest()` in the dev console lists what loaded and whether it is local.

Fields: `forward`/`up` are the source axes of the barrel and of up. `parts` maps a component
name to a regular expression matched against node, mesh and material names; anything unmatched
is dropped, and without `parts` every mesh is kept under its own name. `mag` picks the node the
left hand carries during a reload. `length` is the size along the barrel in metres. `grip` is
where the hand holds it, as fractions of the gun's bounds along the barrel (0 rear, 1 muzzle) and
upwards (0 bottom, 1 top); `muzzle` is the height of the bore as the same kind of fraction. The
flash, tracers and both views use that muzzle point, so adjust `grip` and `muzzle` until the gun
sits in the hand and the flash leaves the barrel.

Components stay separate nodes with `userData.component` in the game, so later work (slide
animation, levels of detail, per-component culling) has the hierarchy to work with.

## Props

Names the world asks for today: `hydrant`, `bin`, `bench`, `trashbag`, `box`, `woodcrate`, `tyre`,
`barrel`, `utilitybox`, `cafetable`, `cafechairs`, `picnictop`, `picnicbase`, `plasticchair`,
`lifebuoy`, `rocks`, `buoy`.

`scripts/local/props.json`, same recipe fields as `RECIPES` in `scripts/build_props.mjs`:

```json
[
  { "name": "bench", "file": "scripts/.cache/local/street_bench.glb", "height": 0.9, "yaw": 0, "tris": 2500, "tex": 512 }
]
```

Then `node scripts/build_props.mjs` (or `... bench`). Output: `public/local/props/`. Props are
instanced, so each must end up as one mesh with one material; the script warns when a source has
more, and `keep` / `keepMat` narrow it down.

## Vehicles

Not covered here yet: cars go through `scripts/build_vehicles.py` and
[VEHICLE_CHECKLIST](VEHICLE_CHECKLIST.md), which need wheels, layers and lights identified per
model.

## Rules

- Never move anything from `public/local/` or `scripts/local/` into a committed folder.
- `docs/ASSET_CREDITS.md` lists only what the repository ships.
