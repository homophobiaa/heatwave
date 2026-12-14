# Heatwave — Asset Credits

## Summary

Heatwave combines original game art and procedural scenery with third-party models, textures, motion capture and audio. The tables below record the sources. The local import examples include no Leonidapedia assets.

## People and animation

| Files | Source | License |
| --- | --- | --- |
| `public/chars/*.glb`, `*.jpg`, `*_n.jpg`, `*_m.png`, `people.json` | Built by `scripts/build_characters.py` from the [MakeHuman](http://www.makehumancommunity.org/) base mesh, skeleton, skins, eyes, brows, teeth and tongue (MakeHuman system assets; the women's groin detail is blended in from the "Alana" skin of the CC0 skins01 pack) and MakeHuman community clothes and hair from the CC0 asset packs (the `cc_*` items and the `*_casualsuit*`, `*_elegantsuit*`, `*sportsuit*`, `*worksuit*` and `shoes0*` system clothes listed in the script) | CC0 1.0 |
| `public/chars/anims.bin` (Quaternius clips) | 48 clips from [Quaternius' Universal Animation Library 1 and 2](https://quaternius.com/), retargeted and re-encoded in the browser by `src/dev/charLab.ts` (the source glbs are kept out of Git in `scripts/.cache/chars/`) | CC0 1.0 |
| `public/chars/anims.bin` (`GetUp_*`, `Fall_*`, `Stumble`) | Motion capture from the [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/) (subjects 90, 91 and 140), via [Bruce Hahne's BVH conversion](https://github.com/sfd158/cmu-mocap). Cut, retargeted and re-encoded by `src/dev/animImport.ts` from the list in `src/dev/mocapList.ts` | Free for research and commercial use; may not be resold as motion data. "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217." |
| `public/chars/anims.bin` (`Walk_Bwd_Loop`, `Run_Bwd_Loop`, `Strafe_*`, `Run_Strafe_*`, `Walk_Fwd_Mocap_Loop`, `Idle_Mocap_Loop`, `Walk_Proud_Loop`, `Walk_Strut_Loop`, `Walk_Heavy_Loop`, `Walk_Pockets_Loop`, `Walk_Phone_Loop`) | **The 100STYLE Dataset - Ian Mason** ([project page](https://www.ianxmason.com/100style/), [Zenodo](https://zenodo.org/record/8127870)): the "Neutral" style, plus forward walks from the Proud, Strutting, Heavyset, HandsInPockets and OnPhoneLeft styles. Single cycles found and cut by `src/dev/animImport.ts` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): credit "The 100STYLE Dataset - Ian Mason" |

The bodies are assembled with the [MPFB 2](https://github.com/makehumancommunity/mpfb2) Blender extension (GPL-3.0), which is a build tool only: no MPFB code ships in the game. Clothes and hair are recoloured, masked, decimated and packed into one atlas per person. The licence of each pack was recorded by the session that built them; this file lists them as CC0 on that basis, and the script's asset paths are the authoritative list of what was used. Without these files the game falls back to its procedural bodies.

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

## Weapons

| File | Source | Licence |
| --- | --- | --- |
| `public/weapons/pistol.glb` | [Poly Haven: Service Pistol](https://polyhaven.com/a/service_pistol) | CC0 1.0 |
| `public/weapons/smg.glb`, `shotgun.glb`, `rpg.glb` | Original Heatwave arcade models from `scripts/local_examples.mjs` | GPL-3.0-only |

## Props

Built by `scripts/build_props.mjs` into `public/props/` (the downloads are cached outside Git in `scripts/.cache/props/`).

| Files | Source | License |
| --- | --- | --- |
| `meter.glb`, `lounger.glb` | Original Heatwave street and beach models from `scripts/local_examples.mjs` | GPL-3.0-only |
| `ac.glb` | [Poly Haven Exterior Aircon Unit](https://polyhaven.com/a/exterior_aircon_unit) | CC0 1.0 |
| `hydrant.glb` | [Poly Haven: Fire Hydrant](https://polyhaven.com/a/fire_hydrant) | CC0 1.0 |
| `bin.glb` | [Poly Haven: Metal Trash Can](https://polyhaven.com/a/metal_trash_can) | CC0 1.0 |
| `bench.glb` | [Poly Haven: Painted Wooden Bench](https://polyhaven.com/a/painted_wooden_bench) | CC0 1.0 |
| `trashbag.glb` | [Poly Haven: Trashbag](https://polyhaven.com/a/trashbag) | CC0 1.0 |
| `box.glb` | [Poly Haven: Cardboard Box 01](https://polyhaven.com/a/cardboard_box_01) | CC0 1.0 |
| `woodcrate.glb` | [Poly Haven: Wooden Crate 02](https://polyhaven.com/a/wooden_crate_02) | CC0 1.0 |
| `tyre.glb` | [Poly Haven: Old Tyre](https://polyhaven.com/a/old_tyre) | CC0 1.0 |
| `barrel.glb` | [Poly Haven: Barrel 01](https://polyhaven.com/a/Barrel_01) | CC0 1.0 |
| `utilitybox.glb` | [Poly Haven: Utility Box 01](https://polyhaven.com/a/utility_box_01) | CC0 1.0 |
| `cafetable.glb`, `cafechairs.glb` | [Poly Haven: Outdoor Table Chair Set 01](https://polyhaven.com/a/outdoor_table_chair_set_01) | CC0 1.0 |
| `picnictop.glb`, `picnicbase.glb` | [Poly Haven: Wooden Picnic Table](https://polyhaven.com/a/wooden_picnic_table) | CC0 1.0 |
| `plasticchair.glb` | [Poly Haven: Plastic Monobloc Chair 01](https://polyhaven.com/a/plastic_monobloc_chair_01) | CC0 1.0 |
| `lifebuoy.glb` | [Poly Haven: Lifebuoy](https://polyhaven.com/a/lifebuoy) | CC0 1.0 |
| `rocks.glb` | [Poly Haven: Rock 09](https://polyhaven.com/a/rock_09) | CC0 1.0 |
| `buoy.glb` | [Poly Haven: Ocean Buoy](https://polyhaven.com/a/ocean_buoy) | CC0 1.0 |

## Vehicle import test

`scripts/fixtures/cars/m1.glb` is a separate bake of Mike Pan’s CC0 [BMW27 benchmark coupe](https://www.blender.org/download/demo-files/) with a steering test ring. The game still uses its existing `public/cars/m1.glb` by default.

## Sounds

Recorded banks in `public/audio/` (one Ogg file per bank, listed in `manifest.json`). The exhaust backfires (`bf_*`) are slices of Freesound recordings, cut by `scripts/build_backfire.py`; five of them are CC BY 4.0 and credited by name below. The rest come from OpenGameArt pages marked CC0; each was downloaded, cut, levelled and encoded by `scripts/fetch_audio.py` and `scripts/build_audio.py`. The raw downloads are cached outside Git (`scripts/.cache/`).

| Banks | Source page | License |
| --- | --- | --- |
| `step_concrete`, `step_gravel`, `step_grass`, `step_wood` | [OpenGameArt: different-steps-on-wood-stone-leaves-gravel-and-mud](https://opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud) | CC0 1.0 |
| `step_wood` | [OpenGameArt: steps-in-wood-floor](https://opengameart.org/content/steps-in-wood-floor) | CC0 1.0 |
| `step_sand`, `splash` | [OpenGameArt: water-splash-and-sand-footsteps](https://opengameart.org/content/water-splash-and-sand-footsteps) | CC0 1.0 |
| `hit_metal`, `crash_metal`, `glass`, `glass_hit`, `hit_generic`, `debris` | [OpenGameArt: 75-cc0-breaking-falling-hit-sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) | CC0 1.0 |
| `hit_metal`, `crash_metal`, `hit_wood` | [OpenGameArt: 100-cc0-metal-and-wood-sfx](https://opengameart.org/content/100-cc0-metal-and-wood-sfx) | CC0 1.0 |
| `glass` | [OpenGameArt: glass-break](https://opengameart.org/content/glass-break) | CC0 1.0 |
| `scrape` | [OpenGameArt: scrapes](https://opengameart.org/content/scrapes) | CC0 1.0 |
| `clink` | [OpenGameArt: metal-impact-sounds](https://opengameart.org/content/metal-impact-sounds) | CC0 1.0 |
| `waves` | [OpenGameArt: beach-ocean-waves](https://opengameart.org/content/beach-ocean-waves) | CC0 1.0 |
| `amb_crickets` | [OpenGameArt: crickets-ambient-noise-loopable](https://opengameart.org/content/crickets-ambient-noise-loopable) | CC0 1.0 |
| `amb_traffic` | [OpenGameArt: high-traffic-road-sounds](https://opengameart.org/content/high-traffic-road-sounds) | CC0 1.0 |
| `amb_birds` | [OpenGameArt: park-ambiences](https://opengameart.org/content/park-ambiences) | CC0 1.0 |
| `starter` | [OpenGameArt: car-engine-start-01](https://opengameart.org/content/car-engine-start-01) | CC0 1.0 |
| `starter` | [OpenGameArt: car-engine-start-up-02](https://opengameart.org/content/car-engine-start-up-02) | CC0 1.0 |
| `door_open`, `door_close` | [OpenGameArt: cardoorsfx](https://opengameart.org/content/cardoorsfx) | CC0 1.0 |
| `explosion` | [OpenGameArt: explosion-0](https://opengameart.org/content/explosion-0) | CC0 1.0 |
| `explosion` | [OpenGameArt: chunky-explosion](https://opengameart.org/content/chunky-explosion) | CC0 1.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "Car Antilag" by modusmogulus](https://freesound.org/s/797835/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC0 1.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "S41-25 Car backfires; reverberant" by craigsmith](https://freesound.org/s/675723/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC0 1.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "BACKFIRE" by CeebFrack](https://freesound.org/s/105351/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC0 1.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "Car Pop" by 2011Rhode](https://freesound.org/s/577252/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC0 1.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "S012_Engine_Backfire_Mono" by Pól](https://freesound.org/s/385935/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC0 1.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "Audi R8 Idling Reving Backfire" by Jonas_Jocys](https://freesound.org/s/457733/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC BY 4.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "car pass by - afterfire crackle-tune" by klankbeeld](https://freesound.org/s/873008/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC BY 4.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "Backfire" by JustInvoke](https://freesound.org/s/446101/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC BY 4.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "Boosted Bang" by moodyfingers](https://freesound.org/s/719206/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC BY 4.0 |
| `bf_pop`, `bf_crack`, `bf_bang`, `bf_burble` | [Freesound: "Lamborghini Sounds" by JaimeLopes](https://freesound.org/s/564375/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC BY 4.0 |
| `bf_bang` | [Freesound: "Start-Rev-Stop_Bckfre_AMGSLS_32bit" by whillsway](https://freesound.org/s/789670/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC BY-NC 4.0 (Heatwave is non-commercial; remove these two if that ever changes) |
| `bf_bang` | [Freesound: "backfire backfire explosion" by bevibeldesign](https://freesound.org/s/315859/) (slices cut, filtered and levelled by `scripts/build_backfire.py`) | CC BY-NC 4.0 (Heatwave is non-commercial; remove these two if that ever changes) |

Not used: an OpenGameArt gunshot pack tagged CC0 whose bundled licence file says CC-BY 3.0; gunshots stay synthesised. Engine sounds, turbo, supercharger, electric drive, tyres, wind, horn, club music and room tones are synthesised. The game runs without any of these files: every bank has a synthesised fallback.

## Vehicle models (baked car bodies)

Built by `scripts/build_vehicles.py` from the recipes in `scripts/vehicles/` into `public/cars/<id>.glb` and `<id>.json`. Each manifest repeats its source and licence under `credit`. Manufacturer badges are removed in every build; the cars keep Heatwave's fictional makes and names.

| Car (roster id) | Source model | Author | Licence | In the repository |
| --- | --- | --- | --- | --- |
| AMW R1 Coupé (`r1m`, body `m1`) | BMW 1M Coupé from the Blender "BMW27" benchmark scene, [blender.org demo files](https://www.blender.org/download/demo-files/) | Mike Pan | CC0 | Yes |
| AMW R3 Competition (`r3comp`, body `g80`) | ["BMW M3 G80 2025"](https://sketchfab.com/3d-models/bmw-m3-g80-2025-bb30c32dc0624ca89bd865aed5214ca3) | Drifter Models (Golden-Models) | CC-BY-4.0 as uploaded | No: private use |
| AMW A340 (`a340`, body `g20`) | ["2020_bmw_m340i_xdrive"](https://sketchfab.com/3d-models/2020-bmw-m340i-xdrive-049224d6a9eb40d9b7b7045338a106ef) | 007 (tangwang920) | CC-BY-4.0 as uploaded | No: private use |
| Kvist Jarl (`jarl`, body `jesko`) | ["2019 \| Koenigsegg Jesko"](https://sketchfab.com/3d-models/2019-koenigsegg-jesko-408bed6ddca14a1a9c9eeaa5437f62f0) | kevin (sohyalebret) | CC-BY-4.0 as uploaded | No: private use |
| Hanseo Pulse N (`pulse`, body `ioniq5n`) | ["2024_hyundai_ioniq_5_n"](https://sketchfab.com/3d-models/2024-hyundai-ioniq-5-n-2e62fa6cd7814178acf49df42bb4ff24) | 007 (tangwang920) | CC-BY-4.0 as uploaded | No: private use |
| AMW XR5 (`xr5`, body `x5`) | ["2024 Bmw X5 xDrive40i"](https://sketchfab.com/3d-models/2024-bmw-x5-xdrive40i-b453ba441ff04f9290955d09c3d46b9f) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Kessler 9R GT RS (`gtrs`, body `gt3rs`) | ["2023 Porsche 911 GT3 RS 2.7 Carrera Tribute 992"](https://sketchfab.com/3d-models/2023-porsche-911-gt3-rs-27-carrera-tribute-992-f17a982d5d8a4d97baef4b00b51a4e9a) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Nakara Raiden GT (`raiden`, body `gtr`) | ["2024 Nissan GT-R Nismo"](https://sketchfab.com/3d-models/2024-nissan-gt-r-nismo-20a14338df064c06a3606bab6894adbc) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Halvorsen Stallion GT (`stallion`, body `mustang`) | ["2024 Ford Mustang GT"](https://sketchfab.com/3d-models/2024-ford-mustang-gt-16f0753d26a04a089223f2d9107a777f) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Aurion RS Avant (`rsavant`, body `rs6`) | ["2020 Audi RS6 Avant"](https://sketchfab.com/3d-models/2020-audi-rs6-avant-980dbda2cbbb4bae8decaed2fa80aa0c) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Veloce Saetta RS (`saetta`, body `huracan`) | ["2023 Lamborghini Huracán Tecnica"](https://sketchfab.com/3d-models/2023-lamborghini-huracan-tecnica-62828d633c2545a98af6c8b498d787df) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Ramsey Vindicator 392 (`vindicator`, body `charger`) | ["2021 Dodge Charger SRT Hellcat Redeye"](https://sketchfab.com/3d-models/2021-dodge-charger-srt-hellcat-redeye-7f60778bcd514ad6883fc9e0b1a7b18f) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Halvorsen Bison 150 (`bison`, body `raptor`) | ["2024 Ford F-150 Raptor R"](https://sketchfab.com/3d-models/2024-ford-f-150-raptor-r-91aedf1119724f3396dcfe87686545c1) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Corvane Vela Z (`vela`, body `c8`) | ["2020 Chevrolet Corvette C8 Stingray"](https://sketchfab.com/3d-models/2020-chevrolet-corvette-c8-stingray-f59b9f961c9b48c9b0f8cb59c6a345aa) | Ddiaz Design (ddiaz-design) | CC-BY-4.0 | No: private use (reads as a game rip) |
| Montclair Regent (`regent`, body `escalade`) | ["2021 Cadillac Escalade Premium"](https://sketchfab.com/3d-models/2021-cadillac-escalade-premium-54a2bdd83bb048fb8ef5b539c1b82346) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use |
| Corvane Prowler SS (`prowler`, body `camaro`) | ["2017 Chevrolet Camaro ZL1"](https://sketchfab.com/3d-models/2017-chevrolet-camaro-zl1-c57c5b0ff3e347c5aa40795a23e22187) | Ddiaz Design (ddiaz-design) | CC-BY-4.0 | No: private use (reads as a game rip) |
| Kessler Sierra Turbo (`sierra`, body `cayenne`) | ["2022 Porsche Cayenne Turbo GT"](https://sketchfab.com/3d-models/2022-porsche-cayenne-turbo-gt-74fbea5a4dfc4197839fdd2bf654369a) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use (reads as a game rip) |
| Brandt Civetta GTI (`civetta`, body `golf`) | ["2014 Volkswagen Golf GTI Mk7"](https://sketchfab.com/3d-models/2014-volkswagen-golf-gti-mk7-93f2b79c56c14b269fbe914205c4712e) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use (reads as a game rip) |
| Corsini 480 Furia (`furia`, body `pista`) | ["2019 Ferrari 488 Pista"](https://sketchfab.com/3d-models/2019-ferrari-488-pista-1d1344847d8540e9a6a7f21184ab7769) | Ddiaz Design (ddiaz-design) | CC-BY-4.0 | No: private use (reads as a game rip) |
| Marlowe 720 Spectre (`spectre`, body `m720`) | ["2017 McLaren 720S"](https://sketchfab.com/3d-models/2017-mclaren-720s-738727995dd7489086975659fe852637) | Ddiaz Design (ddiaz-design) | CC-BY-4.0 | No: private use (reads as a game rip) |
| Kvist Ager R (`ager`, body `agera`) | ["2012 Koenigsegg Agera R"](https://sketchfab.com/3d-models/2012-koenigsegg-agera-r-41a90096ae5a4136a2a139d5ebd5849f) | Ddiaz Design (ddiaz-design) | CC-BY-4.0 | No: private use (reads as a game rip) |
| Bellacourt Cirrus (`cirrus`, body `chiron`) | ["2016 Bugatti Chiron"](https://sketchfab.com/3d-models/2016-bugatti-chiron-065129f73f2849029909d8beeea760ff) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use, non-commercial (reads as a game rip) |
| Ashcombe Sovereign (`sovereign`, body `rangerover`) | ["2008 Land Rover Range Rover Supercharged"](https://sketchfab.com/3d-models/2008-land-rover-range-rover-supercharged-43fe3d9855ef409892d976bd8850d819) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use, non-commercial (reads as a game rip) |
| Nakara Meridian (`meridian`, body `camry`) | ["2019 Toyota Camry Hybrid XSE"](https://sketchfab.com/3d-models/2019-toyota-camry-hybrid-xse-2970152b253d4dd29bb7e7b702d2ce60) | Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | No: private use, non-commercial (reads as a game rip) |
| Sternhaus Imperator S (`imperator`, body `w222`) | ["Mersedes-Benz s65 w222"](https://sketchfab.com/3d-models/mersedes-benz-s65-w222-f42d9d13b0404b5b9a2302a4c590a94d) | Black Snow (BlackSnow02) | CC-BY-4.0 | Attribution required; private use here (reads as a game-mod conversion) |
| AMW R5 ’01 (`r5`, body `e39`) | ["BMW E39 Free"](https://sketchfab.com/3d-models/bmw-e39-free-531a5a93da5d493d9918eb36f011c20d) | Black Snow (BlackSnow02) | CC-BY-4.0 | Attribution required; private use here (reads as a conversion from a game) |
| Volta Sigma Tri (`sigma`, body `plaid`) | ["2023 Tesla Model S Plaid"](https://sketchfab.com/3d-models/2023-tesla-model-s-plaid-2f23bc6da9d84630997ae3927469b5ca) | twr422 | CC-BY-4.0 | Attribution required; private use here (reads as a conversion of game assets, so replace before any public release). Badges and plates removed. |
| AMW R3 Coupé ’03 (`r3csl`, body `m3e46`) | ["2005 BMW M3 E46 Coupe"](https://sketchfab.com/3d-models/2005-bmw-m3-e46-coupe-fd48a292643840cd9e4593712c3f146d) | OUTPISTON (outpiston) | CC-BY-NC-SA-4.0 | Attribution, non-commercial, share-alike; private use here (reads as a conversion of game assets, so replace before any public release). Badges and plates removed. |
| AMW R3 Sport ’95 (`r3classic`, body `m3e36`) | ["1997 BMW M3 E36"](https://sketchfab.com/3d-models/1997-bmw-m3-e36-16c6f03483b24d7da3f88cd253a33cc7) | OUTPISTON (outpiston) | CC-BY-NC-SA-4.0 | Attribution, non-commercial, share-alike; private use here (reads as a conversion of game assets, so replace before any public release). Badges and plates removed. |
| Halvorsen Porter Van | "2019 Mercedes-Benz Sprinter" by tonielpro520 | CC-BY-4.0 | https://sketchfab.com/3d-models/2019-mercedes-benz-sprinter-5788a290ddb5483fbbd5831aeef829a1 | Badges, plate and wheel-cap emblems removed. Local file, not committed. |
| Hoshi Vireo RS | "2023 Honda Civic Type R" by Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | https://sketchfab.com/3d-models/2023-honda-civic-type-r-8c9484184a2b4254aafd67418b8c18db | Badges, plates, front and rear emblems and wheel-cap emblems removed. Non-commercial, share-alike; the mesh reads as a racing-game asset: private use only. |
| Kaida Solace | "2019 Volkswagen Jetta" by Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | https://sketchfab.com/3d-models/2019-volkswagen-jetta-c9031d4501f74639a2552539fd2dba36 | Badges, lettering, plates and wheel-cap emblems removed. Non-commercial, share-alike: private use only. |
| Corsini Tramonto ’86 | "1986 Ferrari 512 Testarossa Miami Vice Edition" by OUTPISTON (outpiston) | CC-BY-NC-SA-4.0 | https://sketchfab.com/3d-models/1986-ferrari-512-testarossa-miami-vice-edition-a977e5df447343f48febe499ef4a681b | Badges, engine-cover lettering and plates removed; bonnet badge recess covered. Reads as a conversion from a racing game. Non-commercial, share-alike: private use only. |
| Veloce Cuneo S ’78 | "1978 Lamborghini Countach LP400S" by Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | https://sketchfab.com/3d-models/1978-lamborghini-countach-lp400s-7bb3704a15a84ce4a9d704ee393d3e20 | Badges, rear lettering, steering-wheel emblem and lamp covers removed. Reads as a conversion from a racing game. Non-commercial, share-alike: private use only. |
| Sternhaus Kastell 63 | "2020 Mercedes-Benz G-Class AMG G 63" by Ddiaz Design (ddiaz-design) | CC-BY-NC-SA-4.0 | https://sketchfab.com/3d-models/2020-mercedes-benz-g-class-amg-g-63-64db1862be754722bbf4f23695bf06a5 | Grille, bonnet, spare-cover and steering-wheel emblems, badges and plates removed. Reads as a conversion from a racing game. Non-commercial, share-alike: private use only. |
| Corsini Quaranta ’87 | "1987 Ferrari F40" by Ddiaz Design (ddiaz-design) | CC-BY-4.0 | https://sketchfab.com/3d-models/1987-ferrari-f40-80b0cdeb364b4223a006f3be12f16dc4 | Badges, plates, the wing-endplate lettering and the wing shields removed. Reads as a conversion from a racing game. |

**Licence caution for the four Sketchfab bodies.** Each upload is tagged CC-BY-4.0, and the credit line above is what that licence asks for. But the meshes carry the naming and structure of racing-game assets (material and node names from game exporters), so the uploaders very likely did not own them and could not license them. The owner's direction (2026-12-07) is that Heatwave is a private, non-commercial experiment and that such assets may be used for private use, with the restriction written down. So: these four files are built locally, are not committed, and must not be published or deployed. Before any public release, replace each with a model whose author clearly owns it, or go back to the procedural body (delete the file: the game falls back by itself). An alternative M3 download (the "2021 BMW M3 Competition (G80)" upload by DisneyCars) was tried and rejected for broken geometry; it is not used.

**Owner decision (2026-12-08): all baked bodies are committed and deployed** (the `public/cars/*` ignore rule was removed), reversing the private-use restriction above. The credits in this table are the attribution the CC-BY and CC-BY-NC-SA licences ask for, and the game stays non-commercial. The risk noted above remains: several sources look like conversions of commercial game assets, so a takedown request could require removing a file (delete it and the car falls back to its procedural body).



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
