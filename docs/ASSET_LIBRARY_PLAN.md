# Asset library plan

How Heatwave moves from shapes drawn in code to real 3D models for everything in the world, not only cars. Written 2026-12-14. Update the status column as stages land.

## Where this came from

The owner pointed at the [Leonidapedia model library](https://leonidapedia.wiki/models) (the GTA VI game files exported as GLB: 4,526 vehicles, 12,350 vehicle parts, 21,958 props, 29,331 interior pieces, 59,074 map pieces, 973 weapon parts, about 9,100 character files) and asked how much of it Heatwave could use.

**Decision for agents:** that library is the yardstick, not the source. Its files are Rockstar's own art, and the agent that wrote this plan declined to import them. It is used here for three things only:

1. **Coverage**: its category list is a checklist of what a believable Leonida contains.
2. **Budgets**: triangle counts and file sizes per kind of object.
3. **Structure**: one file per prop, stock configurations per vehicle, mod parts as separate files.

The models themselves come from open libraries (see "Sources"). The owner's position is that licensing is not a blocker for this personal project; if the owner imports other files himself, the pipeline below takes any GLB or glTF, and anything not cleared for redistribution belongs in `scripts/.cache/` and out of Git, with the drawn-in-code version as the fallback.

## Principles

- **Every stage leaves a playable game.** A baked asset replaces a drawn one only when its file is present; a missing or broken file falls back to the drawn version (AGENTS.md: never let a missing optional resource stop the game).
- **One pipeline per kind, all the same shape**: a recipe list, a build script that downloads into `scripts/.cache/`, an optimised file in `public/`, a manifest, a loader with a fallback, a line in ASSET_CREDITS.
- **Instancing stays.** A prop has one instance slot. Local models may use multiple material groups.
- **Budgets are enforced by the build script**, not by review.

## Budgets

| Kind | Triangles (near) | Texture | File |
| --- | --- | --- | --- |
| Small street prop (hydrant, bin, cone) | 600 to 1,500 | 512 px colour, normal, ORM | under 250 KB |
| Large street prop (bench, barrier, bus stop) | 1,500 to 4,000 | 512 to 1024 px | under 500 KB |
| Weapon | 2,000 to 6,000 | 1024 px | under 600 KB |
| Interior furniture | 500 to 3,000 | shared atlas per venue kind | under 300 KB |
| Traffic car (LOD1) | as `build_vehicles.py` already does | | |
| Landmark building | 10,000 to 40,000 | 2048 px | under 3 MB |

## Stages

| # | Stage | What it replaces | Status |
| --- | --- | --- | --- |
| 1 | **Prop pipeline and street furniture**: `scripts/build_props.mjs`, `public/props/`, `src/world/propLibrary.ts`; hydrant, bin, bench | `hydrantGeo`, `binGeo`, `benchGeo` in `Props.ts` | **done** (2026-12-14) |
| 2 | **Street clutter**: rubbish bags and boxes beside back-street bins, stashes of barrels, crates and tyres, utility cabinets on every kind of street. All can be knocked about | new | **done** (2026-12-14) |
| 2b | **Still wanted for the street**: a proper street bench and litter bin (the current ones are a rustic bench and an alley can), parking meter, road barrier, cone, bollard, bus stop, newspaper box, dumpster, pallets. Poly Haven has none of these as a single-material model, so they need another source (Sketchfab CC0/CC BY) or a multi-material path in the build script | `meterGeo`, more of `Props.ts` | next |
| 3 | **Beach and cafe**: a real bistro table and two chairs at every cafe spot; on the beach, plastic chairs by the umbrellas, a lifebuoy on each lifeguard tower, rocks near the waterline, picnic tables at the back of the sand, marker buoys offshore | drawn cafe tables; the rest is new | **done** (2026-12-14) |
| 3b | **Still drawn on the beach**: umbrellas, loungers, lifeguard towers, volleyball nets. No open single-material models found yet | beach section of `Props.ts` | when sources turn up |
| 4 | **Levels of detail for props**: a second, lighter mesh per prop past 60 m using the `entries` bands in `chunkedInstances` | | planned, do when props pass about 40 kinds |
| 5 | **Weapons**: `scripts/build_weapons.mjs` turns any GLB/glTF into a hand-space weapon with its components kept as separate nodes; the pistol is a real model with its magazine as the reload prop. SMG, shotgun and launcher have optional original local examples and procedural defaults. Local-only models go through `docs/LOCAL_ASSETS.md` | `GunModel.ts` | **pistol and pipeline done** (2026-12-14) |
| 6 | **Venue interiors**: furniture kits per venue kind (shop shelves, bar, club booths, hotel lobby), placed by `venues/furnish.ts` | drawn furniture | planned |
| 7 | **Traffic variety**: more baked cars at traffic detail through the existing `build_vehicles.py`; vans, pickups, a bus, a bin lorry | reuse of hero cars in traffic | planned |
| 8 | **Vehicle parts**: spoilers, bumpers and wheels as separate files per car for the garage | garage parts drawn in code | planned, per car |
| 9 | **Landmarks**: a handful of hand-placed buildings (hotel fronts on Ocean Drive, a stadium, a causeway bridge) on reserved plots | generated buildings on those plots | planned |
| 10 | **Vegetation**: real palm and shrub models with wind, replacing generated fronds if they look better at the same cost | `Vegetation.ts` | evaluate first |
| 11 | **Animals**: gulls, pelicans, a dog on a lead; needs a small behaviour system | nothing yet | idea |

People stay on the MakeHuman pipeline (`build_characters.py`); it already works and is not part of this plan.

Local overrides now support parking meters, loungers, beach umbrellas and rooftop AC units. The optional examples cover all except umbrellas. Vehicle component labels are available offline. See [LOCAL_ASSETS](LOCAL_ASSETS.md).

## Stage 1 design (the pattern for the rest)

- **Recipes** (`RECIPES` at the top of `scripts/build_props.mjs`): source id, which meshes to keep, target height or length in metres, a yaw so the front faces the way the drawn prop did, triangle and texture budgets.
- **Build**: download the glTF and its textures to `scripts/.cache/props/<source>/`; keep the wanted meshes; bake node transforms; join into one mesh; weld; simplify to the triangle budget; scale to the target size; move the origin to the centre of the base; resize textures and encode them as WebP; write `public/props/<name>.glb` and `public/props/props.json` (name, file, triangles, size in metres, bytes, source, licence).
- **Load** (`src/world/propLibrary.ts`): `loadProps()` runs before the world is built and never throws; `bakedProp(name)` returns `{ geometry, material }` or `null`.
- **Use**: `Props.ts` asks for the baked prop first and falls back to the drawn geometry and the vertex-colour material. Breakables take whatever geometry and material they are given, so knocked-over props match.
- **Check**: `ptest()` in the dev console lists which props are baked, their triangles, and how many instances of each are in the world.

## What stage 2 taught

- A source with several materials (Poly Haven's street seating) cannot become a one-material prop without baking its textures into an atlas; the build script does not do that yet.
- Lattice shapes (plastic crates) do not simplify; the script now fails a recipe that ends above twice its budget instead of shipping a heavy file.
- Small clutter is drawn to 170 m (`CLUTTER_CONFIG.far`) and uses its own random stream, so adding or removing it never moves anything else in the world.
- Clutter has no drawn fallback: without its file it is simply absent.
- A model with two materials can ship as two props built with `asIs` (source size and origin kept) and placed at the same spot: the cafe table and its chairs, the picnic table's top and base. `keepMat` picks the primitives by material.

## Sources

- [Poly Haven](https://polyhaven.com/models): scanned, realistic models, CC0, with an API (`api.polyhaven.com`) the build script uses directly. First choice for street props.
- [ambientCG](https://ambientcg.com) and [Poly Haven textures](https://polyhaven.com/textures): CC0 surfaces (already used for the ground).
- [Quaternius](https://quaternius.com) and [Kenney](https://kenney.nl): CC0 kits; stylised, so only for things seen from far away.
- Sketchfab downloads marked CC0 or CC BY for cars and landmarks (the route the baked cars took).

## Open questions

- Whether instance tinting (bench and bin colours) should stay once props have real textures. Stage 1 keeps the texture untinted.
- Texture memory on the Low preset: props may need a half-resolution variant there.
