# Heatwave — Asset Credits

## Summary

Heatwave contains **no externally sourced models, HDRIs, sounds or music**, and the only external textures are the CC0 ground scans listed below. Every 3D model (cars, buildings, palms, props, character), every texture (road and facade shading, sign and billboard atlases drawn on canvas, palm-frond texture), the sky and ocean shaders, the map, and all audio (synthesized with the Web Audio API at runtime) are original and generated procedurally in this repository's code.

No assets from Grand Theft Auto or any other commercial game are used. "Vice City" and "Leonida" are used only as fictional setting names.

## Textures

| Files | Source | License |
| --- | --- | --- |
| `public/textures/ground/grass_*` | [ambientCG Grass004](https://ambientcg.com/view?id=Grass004) | CC0 1.0 |
| `public/textures/ground/grassdirt_*` | [ambientCG Ground037](https://ambientcg.com/view?id=Ground037) | CC0 1.0 |
| `public/textures/ground/sand_*` | [ambientCG Ground080](https://ambientcg.com/view?id=Ground080) | CC0 1.0 |
| `public/textures/ground/sandfine_*` | [ambientCG Ground054](https://ambientcg.com/view?id=Ground054) | CC0 1.0 |
| `public/textures/ground/asphalt_*` | [ambientCG Asphalt031](https://ambientcg.com/view?id=Asphalt031) | CC0 1.0 |
| `public/textures/ground/asphaltdark_*` | [ambientCG Asphalt025C](https://ambientcg.com/view?id=Asphalt025C) | CC0 1.0 |
| `public/textures/ground/concrete_*` | [ambientCG Concrete034](https://ambientcg.com/view?id=Concrete034) | CC0 1.0 |
| `public/textures/ground/paving_*` | [ambientCG PavingStones070](https://ambientcg.com/view?id=PavingStones070) | CC0 1.0 |

The files are reprocessed (colour multiplied by ambient occlusion; normal and height packed into one image) by `scripts/build_ground_textures.py`. The game runs without them, using its procedural ground.

## Third-party software included in the build

| Package | Used for | License |
| --- | --- | --- |
| [three](https://github.com/mrdoob/three.js) (0.170) | 3D rendering | MIT |
| [@fontsource/oswald](https://fontsource.org/fonts/oswald) | UI and sign typography (Oswald, by Vernon Adams et al.) | SIL Open Font License 1.1 (font), MIT (packaging) |
| [@fontsource/inter](https://fontsource.org/fonts/inter) | UI typography (Inter, by Rasmus Andersson) | SIL Open Font License 1.1 (font), MIT (packaging) |

The fonts are bundled with the build from npm; they are not loaded from a CDN. The OFL requires that the font license accompany redistributed font files; the `@fontsource` packages ship their license text, and it is copied alongside the fonts by `npm run build` only if the bundler emits it. If you redistribute built output separately, include the OFL text.

## Build and development tooling (not shipped to players)

| Package | License |
| --- | --- |
| [vite](https://vitejs.dev/) | MIT |
| [typescript](https://www.typescriptlang.org/) | Apache-2.0 |
| [@types/three](https://github.com/three-types/three-ts-types) | MIT |

Transitive dependencies are listed in `package-lock.json`.

## Project license

Heatwave's own code is licensed under the GNU General Public License v3.0 (see `LICENSE`). MIT and OFL components are compatible with GPL-3.0 distribution.

## If external assets are added later

Record each one here with: name, source URL, author, license, what it is used for, where it lives in the repo, and any attribution wording required. Prefer CC0 or permissively licensed sources (for example Poly Haven, Kenney, Quaternius, ambientCG). Do not add assets whose license forbids redistribution or requires non-compatible terms.
