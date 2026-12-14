# Private local model imports

Use assets you are allowed to use. The importer takes local glTF 2.0 files. It has no game archive extractor or wiki downloader. Keep the dev server on loopback. Anyone with access to it can request the local files.

## Quick start

Run `npm ci` in the repo root. Put each model in the folder for its kind and name it for the slot it replaces. Keep external buffers and image paths relative to the `.gltf`. A `.glb` works in every slot.

| Folder under `scripts/.cache/local/` | Filename examples | How Heatwave fits it |
| --- | --- | --- |
| `weapons/` | `pistol.glb`, `smg.glb`, `shotgun.glb`, `rpg.glb` | Game hand space, named sockets or a slot preset |
| `props/` | `meter.glb`, `lounger.glb`, `ac.gltf`, `umbrella.glb` | Grounded and scaled to the target prop |
| `cars/` | `m1.glb` | Length from the shipped body manifest. Use its body ID, e.g. `m1` for roster ID `r1m` |

All names in `public/props/props.json` are also valid. Cafe, picnic and buoy parts retain their source origin and scale to keep placements aligned. Use only one file per slot. The scanner reads the top level of each folder.

```sh
npm run assets:local -- --scan
npm run assets:local
npm run dev
```

Scanning is optional. Only the full build invokes Blender, and only if there are cars. Set `BLENDER` to a Blender 4.x executable or `PYTHON` to a Python interpreter with `bpy` and NumPy installed. The default is `python`. Tested with Python 3.11, bpy 4.3.0 and NumPy 1.26.4. Run `npm run validate:cars -- --local` for the installed cars.

To try the workflow without sourcing models, run these optional commands before importing.

```sh
node scripts/local_examples.mjs
node scripts/local_fixture.mjs
```

The first command regenerates source scenes for the shipped SMG, shotgun, launcher, parking meter and lounger. Add `--polyhaven` to create a recipe for the CC0 [Exterior Aircon Unit](https://polyhaven.com/a/exterior_aircon_unit) when there is no local prop recipe or AC file. That recipe downloads the 1K source at build time. The second command reassembles Mike Pan's CC0 BMW27 coupe from the repo with four wheel instances, a steering test ring, skinned lights and a rotated parent. It requires the `m1` slot to be free. Neither command replaces an existing GLB.

To inspect the already baked test coupe without Blender, copy `scripts/fixtures/cars/m1.glb` and `m1.json` into an empty `public/local/cars/` directory and create `index.json` there containing `["m1"]`. Keep any existing local models and index entries when adding the test to a populated directory.

## Recipes and overrides

The scanner rewrites `scripts/local/<kind>.generated.json`. Keep hand edits in `scripts/local/weapons.json`, `props.json` or `cars.json`. Each file contains an array. Matching entries replace individual top-level fields, including whole rule arrays. For a source outside the scanned folders, add `file` relative to the repo and provide the full recipe.

Example `scripts/local/props.json`

```json
[
  { "name": "bench", "yaw": 90, "height": 0.92, "tris": 2600, "tex": 512 },
  { "name": "ac", "source": "exterior_aircon_unit", "keep": "^exterior_aircon_unit$", "height": 1, "tris": 1400, "tex": 512 }
]
```

`keep`, `keepMat` and `drop` filter mesh and material names. `rx` and `yaw` are in degrees. If a generated `height` conflicts with a desired `length`, set `height` to null. A prop can use multiple materials. Its GLB keeps component nodes. The game assembles material groups once during loading so an instance, collider and debris move as a unit. Each visible group costs a draw per batch. Prefer a small number of materials.

Example `scripts/local/weapons.json`

```json
[
  { "id": "smg", "forward": "+x", "up": "+y", "tris": 8000, "tex": 1024 }
]
```

Use complete model scenes. The importer does not assemble unrelated loose parts. The existing `parts` regex map is an allowlist, and `mag` overrides the carried mesh selection. Named empty nodes `Socket_Grip` and `Socket_Muzzle` provide game animation anchors. The legacy `grip` and `muzzle` fractions take priority if set. The model keeps its original nodes beneath a hand-space parent. Static imports evaluate skin weights in the default pose. Bake morph targets first. Runtime clips from the source are not played.

Example `scripts/local/cars.json`

```json
[
  {
    "id": "m1",
    "front": "-Y", "up": "+Z",
    "rules": [["lamp_cover", "glass"], ["shell_paint", "paint"]],
    "customization": { "frontLip": "kit_1" }
  }
]
```

Car overrides use **Blender axes** after glTF import. glTF +Z maps to Blender −Y and glTF +Y maps to Blender +Z. The scanner checks wheel centres and front/rear markers. Without directional evidence it reports an uncertain sign. Verify orientation before relying on the result. Shared skinned batches are split by the dominant joint of each triangle, then classified by parent, mesh, joint, material and shader hints. Explicit rules take priority. Existing `panels` and `bays` dictionaries replace the automatic dictionaries. Use the normal Blender recipe fields for cabin, lights, hinges and exceptions.

The vehicle baker measures all four wheel locations and reuses a representative wheel at runtime. Vehicle textures feed baked vertex colors and shader layers. Customization labels are recorded for future work. They do not add new garage actions. Models with welded panels, missing lamps, unnamed parts, unusual scales or mixed weights may need rules or source edits. A staged car must pass validation before it can replace the installed pair. Imports return a nonzero exit code on errors. A failed rebuild may leave a previous successful bake installed.

## Inspection and rollback

- `scripts/local/reports/<kind>/` contains source hierarchy, local matrices, world origins, mesh bounds, skin joint references, materials, texture slots and attachment hints. Source bounds are pre-skin estimates. Cars also get a component report in game metres.
- `node scripts/build_props.mjs --local bench` and `node scripts/build_weapons.mjs --local smg` rebuild individual recipes after scanning. Omitting `--local` also runs matching shipped recipes.
- In the running development game, `gtest()` lists loaded weapons, `ptest()` counts prop placements and `vtest()` reports bodies, local flags, timings and wheel centres. Use `/dev/cars?car=r1m`, `htest()` and `ctest()`. The last two change the play session. See [the vehicle checklist](VEHICLE_CHECKLIST.md).
- To disable all overrides, move `public/local/` out of `public/` and reload. To remove an individual override, remove its local input and manual recipe entry and rerun the full import. Unreferenced GLBs can remain on disk. A missing runtime file falls back on reload.
- Sources, generated reports, recipes and runtime overrides stay in ignored directories. Production builds omit `public/local/`. Never publish the development server or copy the raw `public/` tree into a release.
- Run `node --test scripts/test_local.mjs` and `python scripts/test_local_vehicle.py` for the offline regression tests. The latter requires NumPy.
