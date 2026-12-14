# Changelog

Meaningful milestones only, newest first. Heatwave has no tagged releases yet, and entries are not dated; the Git history has exact commits. Update this file for significant additions, not every small change.

## Unreleased

### Local asset imports
- Scan glTF and GLB files by slot, override generated settings when needed and validate local cars before loading them. Production builds omit private overrides.
- Shipped three original arcade weapon models, a parking meter, a beach lounger and a Poly Haven AC unit. Added a separate CC0 vehicle round-trip test. Fixed first-person launcher clipping and matched reload props to the character animation.

### Real street props
- Fire hydrants, bins and benches are now real scanned 3D models with proper textures instead of shapes drawn in code. They still get knocked over like before.
- Back streets have clutter now: rubbish bags and boxes beside bins, stashes of barrels, crates and old tyres, and utility cabinets on the pavement. All of it can be driven into and sent flying.
- Cafes have real bistro tables with two chairs under their umbrellas. The beach has plastic chairs by the umbrellas, lifebuoys on the lifeguard towers, rocks near the water, picnic tables at the back of the sand and marker buoys out at sea.
- The pistol is a real model, in the hand and in first person, with a real magazine during reloads.
- Models that cannot be published can be used locally: `scripts/local/` recipes build into `public/local/`, both ignored by Git, and override the shipped weapon or prop of the same name (docs/LOCAL_ASSETS.md).
- A build script turns any 3D model into a game-ready prop: one mesh, a triangle budget, real-world size and small textures. A staged plan for doing the same to the rest of the world is in `docs/ASSET_LIBRARY_PLAN.md`.

### Doors take their cards and glass

- Door cards and door windows now swing with the doors on the Kastell, Vireo, Civetta, RS Avant, Stallion, Raiden, Vindicator (rear) and R3 Competition; they used to stay standing in the opening.
- Rear doors on the Kastell, Meridian, Sovereign, Sierra and R5 no longer drag wheel-arch trim with them.

### Real recorded backfires
- Exhaust pops, bangs and burbles are now recordings of real cars: anti-lag shots, an Audi R8 backfiring, a crackle-tuned car passing by and isolated bangs. The synthesised pops are gone completely.
- Four kinds: light pops, sharp cracks, deep bangs and whole rolling runs of burble exactly as they were recorded. A hard lift on the sportier maps can set off a full run.
- The exhaust system and overrun map pick how loud, how bright and how often: factory is a muffled occasional pop, a straight pipe on the top map is loud and sharp. A cold exhaust barely pops.
- Each recording plays once, near its real pitch, a few a second at most, and never stacked on a burble run. The engine dips for a moment under a big bang and the bangs skip the mix compressor, so nothing clips or pumps.
- Exhaust flames fire on the same events, including each pop inside a recorded run.
- The engine sound itself is unchanged.
- Extreme is extreme now. A straight pipe on the top overrun map plays a recorded burble run on every hard lift, chains more runs while the overrun lasts, fires cracks and bangs over them about ten times a second, and lets off a volley on every downshift. Lower settings stay progressively calmer, down to an occasional soft pop on the factory setup.
- Every recording is matched to the same perceived loudness, so no backfire is barely audible next to another. Backfires are timed on the audio clock instead of once per frame, so they stay regular at low frame rates.
- Flames at the Extreme setting are longer and wider, and every backfire lights at least one pipe.

### Real cars
- Cars can now be real 3D models instead of shapes drawn in code. The first one is the AMW R1 Coupé: proper panels, lights with projector lenses, a modelled cabin and real alloy wheels. It drives, crashes, dents, parks and shows up in traffic like every other car.
- A build script turns a car model into the game's format with three levels of detail, and a checker makes sure it is the right size, sits on the ground and has its wheels on straight.
- Four hero cars are real models now: the AMW R3 Competition, the AMW A340, the Kvist Jarl and the Hanseo Pulse N. Each has its true proportions, modelled lights, wheels and brakes, and a real cabin you sit in from the cockpit view. These four are for private use only and are not part of the public repository; without the files the game shows the older drawn-in-code bodies.
- The player's car casts a lighter shadow mesh, which saves about a quarter of its drawing cost.
- The cabins feel alive: the centre display of the R3, A340 and Pulse N shows a drawn phone-style screen (map, music, clock), and the speed and rev gauges sit on each car's own instrument panel.
- The centre screens now lie on each car's real display (the builder drops the image onto the modelled panel), and the Kvist Jarl gets its upright one. The Jarl's driver view sits at head height inside the cabin instead of above the windscreen.
- Fixed: wheels of the real cars wobbled (camber baked into the model, brake parts spinning with the rim); they now run true.
- Fixed: the view before the cockpit one sat inside the dashboard; it is a bumper camera again.
- Fixed: being thrown out of an exploding car could drop you far away under the map.
- Turn signals: hold a turn at low speed and that side flashes until the wheel is straight again.
- Fixed: garage exhausts and backfire flames on the real cars sat on two made-up pipes under the bumper. They now use each car's own tailpipes: four on the R3 and R1, two on the A340, the centre pair on the Jarl. The electric Pulse N has none. The A340's boot and wing lettering is gone too.
- New real car: the AMW XR5, a big luxury SUV. All four doors open, the bonnet lifts over a modelled engine and the tailgate over a real boot; its lamps light in their real shapes at night. Private use only, like the other four.
- New real car: the Kessler 9R GT RS, the winged track car. Four-point headlights and the full-width tail light bar light up at night, the doors open, and in the cockpit the steering wheel turns under the driver's hands with the map on the real centre display. Private use only.
- New real car: the Nakara Raiden GT, the big twin-turbo coupe. Lightning-bolt running lights and the four round tail lights light up at night, the carbon bonnet opens on the engine, the doors open, the four real tailpipes take the garage exhausts, and the cockpit has a turning wheel and the map on the centre display. The source model was right-hand drive and is mirrored. Private use only.
- New real car: the Halvorsen Stallion GT, the V8 muscle coupe. Three-element headlights and the triple-bar tail lights light up at night, the bonnet opens on the V8, the boot and doors open, the four real tailpipes take the garage exhausts, and the cockpit shows the gauges and the map on the long dashboard display. Private use only.
- New real car: the Aurion RS Avant, the fast estate. All four doors, the bonnet (over the V8) and the tailgate (onto a real load bay) open, the headlights and the full-width tail lights light up at night, and the cockpit has the gauges and map on its own displays. Private use only.
- New real car: the Veloce Saetta RS, the mid-engined wedge. Both doors and the front lid (onto a luggage tub) open, the headlights and tail lights light up at night, and the cockpit has the gauges on its own cluster and the map on the console screen. The engine cover stays shut.
- New real car: the Ramsey Vindicator 392, the four-door muscle sedan (also common in traffic). All four doors, the bonnet (over the supercharged V8) and the boot open, the headlights and the full-width tail lamp light up at night, and the cockpit has the gauges and map on the car's own dash.
- New real car: the Halvorsen Bison 150, the lifted desert-runner pickup. All four doors and the bonnet (over the engine) open, the headlights, tail lamps and amber grille markers light up at night, and the cockpit has the gauges and map on the truck's own dash. The tailgate stays shut.
- New real car: the Corvane Vela Z, the mid-engined V8 sports car. The front lid opens onto a real luggage well, the glass engine hatch lifts over the V8 and the rear boot, both doors open, the lamps light up at night, and the cockpit has the gauges and map on the car's own driver-angled dash.
- New real car: the Montclair Regent, the full-size luxury SUV. All four doors, the bonnet and the tailgate (onto the modelled load bay) open, the vertical lamps front and rear light up at night, and the cockpit has the gauges and map on the truck's own wide curved display.
- New real car: the Corvane Prowler SS, the supercharged muscle coupe. Both doors, the bonnet (onto a modelled engine) and the boot open, the lamps light up at night with their inner detail visible, and the cockpit has the gauges on the cluster and the map on the centre screen.
- New real car: the Kessler Sierra Turbo, the coupe-roofed performance SUV. All four doors, the bonnet (onto a modelled engine) and the sloping tailgate (onto a fully modelled load bay) open, the full-width tail light bar and the four-point headlamps light up at night, and the cockpit has the gauges on the cluster and the map on the wide centre screen.
- New real car: the Brandt Civetta GTI, the three-door hot hatch. Both doors, the bonnet (onto a modelled engine) and the hatch (onto a modelled boot with its parcel shelf) open, the lamps light up at night with their inner detail visible, and the cockpit has the gauges over the twin dials and the map on the centre screen.
- New real car: the Corsini 480 Furia (mid-engined V8 supercar) is built from a real model: separate doors, front lid and glass engine cover that open, the engine visible under the cover, modelled cabin with working gauges and screen, LED headlamps and ring tail lamps that light.
- New real car: the Marlowe 720 Spectre (carbon-tub supercar) is built from a real model: glass canopy, opening doors and front lid, a rear wing that lifts like an airbrake on the boot control, modelled cabin with working gauges and a portrait screen, eye-socket headlamps and thin tail strips that light.
- New real car: the Kvist Ager R (hypercar) is built from a real model: front and rear clamshells that open over the luggage bay and the whole engine, opening doors, modelled cabin with working gauges and screen, headlamps and ring tail lamps that light.
- New real car: the Bellacourt Cirrus (hypercar) is built from a real model: two-tone side curve, opening doors and front lid, rear wing that lifts as an airbrake, modelled leather cabin with working gauges, eight-lens headlamps and a full-width tail lamp that light.
- New real car: the Ashcombe Sovereign (luxury SUV) is built from a real model: four opening doors, bonnet and a top-hinged tailgate with its glass and spoiler, modelled wood-and-leather cabin with working gauges and screen, round headlamps, fog lamps and block tail lamps that light.
- New real car: the Nakara Meridian (family saloon) is built from a real model: four opening doors, bonnet and boot lid, modelled red-and-black cabin with working gauges and screen, layered headlamps and tail lamps that light.
- New real car: the Sternhaus Imperator S (flagship limousine) is built from a real model: four opening doors, bonnet and boot lid (the inner halves of the tail lamps lift with it), modelled cream leather lounge cabin with working gauges and screen, multi-strip headlamps and tail lamps that light.
- New real car: the AMW R5 ’01 (V8 sports saloon) is built from a real model: four opening doors, bonnet with its kidney grilles and a boot lid with the inner tail lamps, modelled tan leather cabin with working gauges and screen, ringed quad headlamps and clear-and-red tail lamps that light.
- New real car: the Volta Sigma Tri (electric liftback) is built from a real model: four opening doors, front boot and a rear hatch that lifts with its glass and inner tail lamps, modelled cabin with a turning yoke, drawn centre screen and gauges in the cluster, no badges or plates.
- New real car: the AMW R3 Coupé ’03 (straight-six sports coupé) is built from a real model: two frameless doors cut along their shut lines, bonnet with the kidney grilles, boot lid with its inner lamps and lip spoiler, modelled cabin with working gauges and a drawn screen in the radio slot, clear-lens tail lamps, quad exhaust tips, no badges or plates.
- New real car: the AMW R3 Sport ’95 (boxy 90s sports coupé) is built from a real model: two frameless doors cut along their shut lines, bonnet, boot lid with its spoiler and third brake lamp, twin round reflector headlamps, modelled cabin with working gauges and a drawn screen in the radio slot, twin exhaust tips, no badges or plates.
- New real car: the Halvorsen Porter Van, with sliding side doors and split cargo doors.
- Every car is now a real 3D model: the old code-generated car bodies, their cabins and the bolt-on body kit are removed. The garage keeps paint, liveries, rims, stance, tint, lights, underglow, performance and exhaust upgrades.
- New car: the Veloce Cuneo S ’78, a seventies wedge with scissor doors, a rear wing and a V12 under the engine cover. Sold as a classic; rare in traffic around the beach and marina.
- New car: the Sternhaus Kastell 63, a boxy luxury off-roader with a bull bar, side pipes and a spare wheel on a side-hinged rear door.
- New car: the Corsini Quaranta ’87, a twin-turbo eighties supercar whose front and rear clamshells both open.
- New car: the Corsini Tramonto ’86, an eighties flat-twelve wedge with side strakes, a front lid hinged at the nose, an engine cover over a modelled flat twelve and a tan cabin with a car phone. Sold as a classic; seen in traffic around the beach and marina.
- New real car: the Kaida Solace (compact saloon) is built from a real model: four opening doors with their own cards and mirrors, bonnet, boot lid over a lined boot, modelled cabin with working gauges and screen. With it, every car in the roster is a real model.
- New real car: the Hoshi Vireo becomes the Vireo RS, a winged hot hatch built from a real model: four opening doors, bonnet over a modelled engine, lifting hatch, modelled cabin with working gauges and screen, three centre tailpipes. It moves to the sports class with 235 kW.
- Rear doors can be opened from the vehicle menu on cars that have them.
- A written acceptance checklist (`docs/VEHICLE_CHECKLIST.md`) that every new real car has to pass before it counts as done.
- Fixed: steering while standing still no longer turns the car on the spot.
- Traffic-distance versions of the real cars keep their shape (no more broken roofs and grilles).
- The AMW R3 Competition opens up: both front doors with their door cards, mirrors and glass, the bonnet over a modelled engine, and the boot with its lining (its lamps and plate now go up with the lid).
- The other real cars open too: the AMW A340 (bonnet, boot, front doors), the Kvist Jarl (front lid, the whole rear engine cover, and doors that swing up and out) and the Hanseo Pulse N (front doors, tailgate, and the full-width bonnet over its modelled motor bay).
- A vehicle menu in free roam (X): open and close doors, bonnet and boot, or everything at once, and switch the headlights, without stopping the game.
- A developer menu at `/dev` (typed into the address bar; nothing in the game links to it) gathers the development pages: the vehicle and character inspectors, a jump to any car, and the console checks.
- A vehicle inspector page for development: look at any car from any side, under any light, with its lights, steering, collision box and levels of detail.

### Real people
- Faces show feeling: people look scared when they run or get knocked down, angry when they fight, and startled when they are hit; the player frowns when fighting or aiming. Mouths have teeth, a tongue and a dark inside, and eyes look back at you when you come near.
- People fall like bodies now: a car, punch, shot or blast throws them into a ragdoll tumble that follows the hit. They lie where they land, then get up face-up or face-down depending on how they ended up, and walk back to where they were going.
- Pedestrians walk in their own ways: some strut, some swagger, heavier people walk heavier, others stroll with their hands in their pockets.
- The camera no longer slips inside walls when you back the player or the car up against a building; it pulls in instantly and eases back out.
- People on the beach are no longer untouchable: shoot one, drive into a group or set off a blast and they go flying, then get back up.
- Pedestrians no longer walk through each other: they drift aside and pass.
- The player can be knocked over too: by a long drop (about 4.5 m) or an explosion close by. You get up from where you land.
- Motion-captured side steps, backward walking and running, and get-ups (CMU and 100STYLE). Feet no longer skate when running, sprinting or strafing.
- People stand up straight: no more curved backs, pushed-out chests or arms held behind; hands rest open instead of clenched; clothes no longer poke through each other; skin and clothes no longer look faceted under indoor light.
- The beach is full of real people: sunbathers on towels, people in striped beach chairs, and groups standing and chatting by the water.
- Aiming while moving sideways or backwards now strafes and backpedals properly instead of sliding, and turning on the spot takes steps.
- Faces come alive: people blink, move their lips when they talk, and have their own resting smile; passers-by glance at you as you walk near them.
- Walking into people no longer passes through them: they step round you and carry on.
- Guns are held properly again: both hands on the gun when aiming (long guns into the shoulder), the barrel pointing where you aim, and a relaxed low-ready hold the rest of the time.
- The camera no longer shows the inside of people when it gets too close.
- The player and nearby pedestrians are now realistic people: 18 MakeHuman bodies (player plus 17 townspeople of different ages, builds, heights and ethnicities in beachwear, casual, sport and formal outfits) animated with motion-captured-style clips for idling, walking, jogging, sprinting, crouching, jumping, landing, climbing, aiming, reloading, punching, falling and getting up. Distant crowds keep the lighter shader people, coloured to match.
- Feet stay planted: walking and running no longer skate. Walking is now a real walking pace (1.5 m/s; pedestrians 1.05-1.45) so steps match the ground; sprint is unchanged.
- Guns sit properly in the hand with the fingers wrapped round the grip, at a realistic size; hands close into fists when you put your guard up.
- People only off screen are no longer animated, which keeps crowds cheap.

### Faster loading
- Car bodies are saved in the browser after the first visit, so loading again is much quicker (about 18 s down to 6 s on a fast PC).
- On first launch the game picks a graphics preset to suit your PC (Low for older laptops, Medium for most integrated graphics), which you can change in the menu.
- On Low, parked and traffic cars use their simpler model, which makes loading much faster (about 18 s down to 10 s on a fast PC).
- Lower presets draw distant pedestrians, bushes and hedges less far, and garage mechanics are no longer drawn from across the map: frames are about 10–15% quicker.
- Car bodies are now built on several CPU cores at once while the rest of the city is laid out: a first load takes roughly half as long, and the loading screen keeps moving instead of freezing for seconds at a time.
- Ramming a parked car no longer freezes the game for up to a second the first time each model is hit.
- One fewer full-screen pass per frame on every preset (no visible change), and Low draws the dealership's display cars with their simpler model.

### Donuts
- The front wheels hold the steering angle in a donut instead of wobbling back and forth.
- Hold a donut and it keeps winding up: after a few seconds it spins about 70% faster.

### The Velvet Peach
- A strip club near the beach: a pole stage with a runway, mirrored wall and stage lights, chairs round the rail, a neon bar, sofas, and a curtained private booth at the back. Its music carries through the walls like the nightclub's.
- Three dancers work the stage, swaying, dancing, turning and circling the poles, and one waits by the booth. Soft tissue moves on springs, so chests and hips jiggle with every move.
- Sit in the booth and press E for a private dance, seen in first person from the sofa; look round with the mouse and press E (or walk) to get up.
- The dancers perform topless; the new Nudity setting (Gameplay) keeps their bikini tops on instead.
- Everyone stands up straight: the skinned people no longer hunch forward or stand on bent knees when idle or walking.

### Fist fights, reworked
- Right mouse (LT on a pad) with no gun now locks on to the nearest person in front: the camera swings over your shoulder onto them and zooms in a little, a pink marker sits over their head, and your punches and kicks go at them. Guard (fists up) moved to the middle mouse button (R3), rebindable in the controls menu.
- The kick (Q) is quicker: the knee comes up and the leg snaps out in about a fifth of a second.
- Stepping into a punch or kick takes a real step instead of gliding across the ground.
- Jumping onto a car no longer throws you about 3 m into the air.

### A loading screen that shows it is working
- A spinning ring and a moving shimmer keep going the whole time, the text names each step (down to each car model being built) with the percentage and elapsed seconds, and the longest pause between updates fell from about 10 s to under 2 s. Loading no longer slows down if you switch to another tab.

### Quieter top end, calmer lawns
- Revving no longer brings up a whistling hiss: the engine's intake noise used to swell with the revs and fill the upper mids. Engines are darker and rounder at high rpm while staying about as loud.
- Lawns no longer sparkle in the sun: grass blades stay matte at a distance and the white straws in the ground texture stop flickering as you move.

### Knock it over
- Street lamps topple when you hit them hard enough, and bins, fire hydrants, parking meters and benches go flying and tumble to rest, each with its own crash and sparks. Broken hydrants shoot a column of water for half a minute. Explosions flatten them too. Everything is back in place a while later, once you have driven away.
- Lamps, palms, benches, bins, hydrants, meters, planters and trees no longer stand across doorways, house driveways, or the entrances of garages, dealerships and the places you can walk into, or on the road itself: a lamp or palm in the way moves a few metres along the kerb instead.

### Crumpled bodywork, free repairs
- Crashes now bend your car where they hit: bonnets buckle, bumpers and lights fold in, doors cave in, and the harder the hit the deeper and wider the damage. Cars you leave in the street dent when they are hit too.
- Any tuning garage straightens the body and restores the car's health for free: choose Repair in the garage menu, which shows how damaged the car is.
- New gameplay setting: Body deformation (on by default).

### Tracks in the sand
- Every wheel presses a track into sand and grass: a compacted groove with a tread pattern, walls the sun shades and a raised edge, wider when you slide and deeper when you spin or brake. Drive the same line again and it becomes a rut. Tracks fill back in over a couple of minutes.

### First person, in the car and on foot
- A new Cockpit camera (C cycles to it): sit behind the wheel with your hands on the rim turning with it, working speedometer, rev counter, gear and shift light, a live rear-view mirror, and a head that leans into corners, nods under braking and shakes over bumps and crashes. Hold V to look back.
- On foot, C switches to first person: your hands and gun in view, sights raised when you aim, the magazine coming out when you reload, recoil that kicks the gun, and fists that jab, cross and uppercut. Shots leave the gun's actual muzzle.
- New graphics setting: Mirrors (Off, Low, High).

### Exhausts you can tune, hear and see
- The thin high whine under every engine is gone (it was digital aliasing in the engine synth, not a turbo or gearbox sound).
- A new Exhaust menu in the tuning garage: Factory, Sport, Performance, Race and Straight pipe systems change how each engine sounds (deeper, louder, raspier, rawer) with new tips and pipes you can see and a little more power.
- Pops and bangs from Off to Extreme: lift off, blip or downshift and the exhaust burbles and cracks in time with the engine; higher settings crack on upshifts too.
- Exhaust flames from Off to Extreme shoot out of the car's actual tailpipes with every bang, and glow on the road at night.
- In the garage, press B to blip the throttle (R still holds it) and watch from the new Tailpipes and Rear-high views.

### Smoother running, same look
- Walking up to a building, or into a part of town you haven't been to yet, no longer freezes the game: every shader is compiled and every model uploaded while the game loads, instead of the first time it appears. Walking up to the club used to freeze for several seconds the first time.
- The ground draws only the surface textures each spot actually shows instead of all of them everywhere: the same picture for less GPU work.

### New sound
- Engines are now built cylinder by cylinder: every car fires each cylinder at its real crank angle, so a muscle car's cross-plane V8 burbles, a flat-plane supercar V8 shrieks, a straight six is smooth, a boxer four lopes, and V10s, V12s and the W16 each sound like themselves. Load sharpens the sound, lifting off makes it thin and crackle, and engine tunes, a fitted turbo and a freer exhaust change it.
- Turbos whistle as they spool and dump with a blow-off hiss when you lift (fluttering on aftermarket kits), superchargers whine, electric cars hum and whine. Engines crank, catch and flare when you get in and shudder to a stop when you get out, doors open and shut, and gear changes pop.
- Recorded (CC0) footsteps on concrete, grass, sand, wood floors and gravel; crashes that sound like what you hit (walls, poles, palms, other cars), with breaking glass and falling debris on big hits; the scrape of bodywork along a wall; recorded explosions.
- Traffic is heard where it is and swooshes past with Doppler. Rooms have their own reverb (a small shop, a hotel lobby, an echoing car park); outside is muffled once you are indoors; the bumper camera hears the engine through the bulkhead.
- Waves break on the beach, the city roars, birds sing by day and crickets at night, fridges hum in shops, the tuning garage clatters, and the Neon Tide club plays a track you can hear thumping from the street. The Music slider now controls it.

### Walk into buildings
- Thirteen buildings around the city can be entered on foot: two corner shops, two petrol stations with pump forecourts, two cafés, the Coral Palms Hotel lobby, two bungalows, a ground-floor flat, the Neon Tide club with a light-up dance floor and a DJ, a dockside warehouse and a covered car park you can drive into. Each has a doorway that opens as you walk up, furniture you bump into, its own lighting and staff behind the counter. They are on the map under "Places to walk into".
- Grass no longer sparkles in the sun.

### New ground
- Roads, pavements, sand and lawns are now built from photo-scanned CC0 surfaces with normal mapping: asphalt shows its aggregate, with darker resurfaced stretches, sealed repair patches, crack networks in tired areas and oil drips between the wheel tracks; pavements and curbs get real concrete grain; the beach has rippled sand that turns fine and wet towards the water; lawns mix grass with worn dirt. Tiling is broken up by a second rotated sample, and a coarser scale takes over in the distance.
- Lawns grow real grass blades round the camera (up to about 230,000 on Ultra) that sway in the wind, bend away from you and your car, and never grow through roads, pavements or buildings. Medium has a short, sparse ring; Low has none.

### Interiors that fit
- Every car's cabin is now fitted to its own body: the dashboard follows the underside of the windscreen, seat backs and headrests stop under the roof and rear glass, rear seats only appear where there is room, the cabin keeps inboard of the wheel wells, and two-seaters get a trimmed bulkhead. New detail: instrument binnacle and screens, vents, trim strip, steering column, centre console with armrest, gear selector and cupholders, pedals, door cards with armrests and handles, headrest posts, a load floor or parcel shelf.

### Suspension
- Fixed after the first version: hard braking no longer stands the car on its nose, flooring it no longer lifts the front wheels, and hitting a curb fast no longer bounces the car into the air. Body lean is limited to what the springs can carry, the bump stops soak up energy instead of springing back, dampers give on sharp edges, and tyres squash over a curb instead of flinging the wheel up.
- Cars now ride on a spring and damper at each wheel. Mounting a curb lifts one corner and the body rolls over onto it instead of the whole car snapping up; tyres roll up edges, wheels drop into dips and hang in the air, landings compress onto the bump stops and settle without bouncing back up. Soft SUVs ride lower-frequency, floatier springs with more travel than stiff sports cars, and garage suspension upgrades and lowering change how the car leans and how much travel it has.

### Every car gets a real body
- The 27 roster cars that still used the old generic shape now have lofted bodies like the hero cars, drawn from each car's own proportions: real glass outlines and pillars, wheel arches, opening doors, hood and boot, and their own lamps, grilles, badges and trim. Pickups get a load bed, the work van gets framed windows in its rear doors.

### Ragdoll falls
- People knocked down by a car, a blast or a blow now topple with gravity instead of snapping flat: the fall starts with the hit, speeds up as they tip, lands with a small bounce and settles, while their arms fling and their legs buckle and go limp. A kick to someone lying down jolts the body.

### People fight back
- Punch a man and he may square up instead of running: fists up, he closes in and throws rights at you, and each one that lands shoves you back with a red flash. He gives up if you pull a gun, get in a car or get away, and may get back up angry after being knocked down.

### Fists and kicks
- Unarmed, you can fight: left mouse throws a jab, cross and uppercut combo, Q kicks, and holding right mouse raises your guard. You step in and turn to the nearest person in front of you. Punches make people stumble back and run; the uppercut, a kick or running out of health puts them on the ground, and you can kick them while they are down. Fists dent cars and thud off walls. The hands close into real fists (also round a gun's grip).

### Reload animations
- Every weapon now has a visible reload: the gun comes down across the chest and the free hand works it. Pistol and SMG drop the magazine, fetch a fresh one from the hip, slap it in and rack the slide; the shotgun thumbs in four shells and pumps; the bazooka takes a new rocket and pushes it into the front of the tube. Each step has its own sound.

### Weapon HUD
- Weapons are shown as pictograms: a row of slots with the key, icon and a small name, and a large icon of the weapon in hand beside the ammo count.

### Bazooka
- A shoulder-fired rocket launcher (key 5): the rocket boosts out of the tube, trails smoke, drops slightly and explodes on whatever it hits, wrecking cars, throwing people and shoving the cars around it. One rocket per load.

### Pedestrians: Miami looks
- Women have hourglass figures with a fuller bust and seat; men have broader shoulders and a chest; shoulders are rounded instead of pointed.
- Much less clothing on the strip: swimsuits straight from the beach, bikini tops over cut-offs or a wrap, crop tops with bare midriffs, fitted mini dresses, long wavy hair; bikinis on the beach. More men in loud open shirts.

### Vehicle collisions
- Cars now have weight in a crash. Parked, left-behind and traffic cars get shoved, spun and slid according to both cars' masses, speeds and where they were hit, then settle; a pickup bullies a hatchback and a nudge stays a nudge. Pile-ups chain from car to car.
- Traffic no longer flies 50 m when touched: it skids to a stop on its tyres and stays there.
- Hard crashes damage both cars (the lighter one more); crashes between other cars are heard nearby.
- Fixed: hitting a parked car could leave a second copy of it behind (a car was woken more than once in one frame's physics steps).
- Fixed: pedestrians could pass through the car and jump back onto the pavement, falling only on a second hit. Hits now test the car's whole body in every state (walking, diving, lying), dives go sideways out of the car's path late and not always in time, and a pedestrian who dived walks back instead of snapping.

### Garage: aero and widebody
- Body parts now fit every car, the detailed hero cars included, replacing their own parts: race splitters, dive planes, bolt-on arch flares or a full widebody, side skirts, diffusers, a swan-neck wing, side-exit exhausts and tip finishes, in carbon, gloss black or body colour.
- Wings, splitters, diffusers and canards add real downforce (and a little drag); wider arches push the wheels out and steady the car.

### Garage: wheels, lights and cabin
- Wheels: rim size (+1 to +3 inches), tyre width, wheel offset and camber, each changing grip or stability; white-letter and whitewall tyres.
- Neon underglow in six colours, smoked tail lights, and seven interior colour schemes.

### Garage: liveries and carbon
- Paint menu: eight liveries (twin and offset stripes, side stripe, two-tone roof or lower body, sunset fade, race roundel, hockey stick), a second colour for them, and carbon fibre hood, roof and boot with a woven finish. Works on every car, including the detailed ones with opening panels.

### Crouching
- Press C on foot (left stick click on a gamepad) to crouch: you sneak at walking-pace-and-a-half, the camera drops with you, and you fit under lower things. Sprinting or jumping stands you back up; you stay down where there is no room to stand. C still changes the camera in a car.

### Climbing onto cars
- On foot you can now get onto and over cars, like in GTA: jump in front of a car and you climb up onto its hood or roof; jump at a car and you catch the edge and pull yourself up. Walk across and drop off the other side. Works on parked cars, traffic, your own car and cars you left behind. Before, the jump (about 0.9 m) could never reach the top of a car, and parked cars were 1.6 m walls.

### Pause menu and settings
- A new pause menu with Game, Graphics, Display, Audio, Controls and Gameplay pages, each option explained in a side panel with its default. Changes apply immediately and are remembered; every page can be reset, and so can everything at once.
- Graphics: preset plus individual resolution scale, anti-aliasing, render distance, vegetation, shadow quality, headlight shadows, reflections, bloom and bloom intensity, speed effects, vehicle and pedestrian detail, car interiors and tyre smoke.
- Display: fullscreen, frame-rate limit, FPS counter, brightness, field of view, and switches for the minimap, speedometer and control hints.
- Audio: master, engine, effects, environment and (future) music volume, mute, and sound in the background.
- Controls: mouse and stick sensitivity and inversion, dead zone, steering response, vibration, traction/stability/countersteer assists, every key rebindable (two per action), and the full mouse, keyboard and gamepad reference.
- Gameplay: traffic and pedestrian density, vehicle damage, time of day and a day cycle, units, camera shake and free-look recentring.
- Works with mouse, keyboard (Q/E pages, arrows, Enter, Esc, R reset) and gamepad (Start, LB/RB, d-pad, A/B/Y).

### Map: interactive places
- A GTA-style Map Index down the left: icon tabs for each kind of place, then its places nearest first with district and distance. The selected place is a white row and is centred on the map; hovering a row lights its icon, hovering an icon lights its row. Press L (or d-pad right) to drive it with the arrows or d-pad. The selected place's card shows distance and road distance as figures, a description, what it offers and the waypoint action; prompts along the bottom right show only what applies, with pad glyphs when a gamepad is in use.
- Garages, dealerships and landmarks on the map are now places you can hover and click: a panel shows the name, district, distance (straight and by road), a description, and the services or vehicle types on offer. Set or remove a GPS waypoint that leads to the entrance.
- The legend lists each kind of place and cycles through them nearest first (click, or 1-3 and Z/X on the keyboard). The map is fully usable with a gamepad (stick, triggers, A/B/X/Y, bumpers, d-pad).
- The radar uses the same icons and keeps the place you are heading to on its edge; arriving names it.
- Fixed: the map opened where you last closed it instead of on you.

### Garage camera
- Drag to orbit and tilt, scroll to zoom (or Q/E, Z/X, +/-); double-click resets. The camera stays inside the workshop.
- Views 1-6: Overview, Engine (opens the hood, or the rear cover on a mid-engined car), Interior (opens the doors onto a modelled cabin), Wheels, Rear, Stance.

### Opening panels
- On the four hero cars the hood, doors and trunk open on their hinges (forward-and-up doors on the Jarl), revealing a modelled engine bay: inline six, V8 or electric drive unit, or a luggage tub.

### Hero cars with authored bodies
- Four cars are now modelled individually from real published dimensions and design cues, so they read as their real-world inspirations without badges: the AMW R3 Competition (G80-class: tall twin grilles, L-shaped lamps, gill, carbon roof, quad tips), the AMW R3 Coupé ’03 (E46-class: power-dome hood, flared arches, twin ring lamps, ducktail, L tail lamps), the Hanseo Pulse 5 N (Ioniq 5 N-class: clamshell hood, pixel lamps front and rear, diagonal door crease, red pinstripes, roof wing) and the Kvist Jarl (Jesko-class: narrow canopy, side intakes, fender louvres, swan-neck wing, mesh tail and central exhaust).
- New wheels on every car: open spokes you can see through, brake discs and calipers behind them, and rim barrels. Eleven designs, each car with its own stock design and size.

### Showroom browsing reworked
- Free camera: drag to orbit and tilt, scroll to zoom, or Q/E/R/F and +/- on the keyboard. The camera stays inside the showroom and stops in front of props. Pick a view with the 1-5 keys or the chips along the bottom; a chip or a double-click resets the orbit.
- Every category is a clickable tab, paints are named, a pinned car is marked in the list, and a key-hint bar shows every control. Compact layout for narrow windows.

### Fixes
- Cars no longer creep backwards or rev on their own in a tuning bay or showroom; hold R in the garage to rev the engine.
- The title screen's orbiting camera no longer takes over the chase camera after you start driving.

### Left-behind cars are towed away
- Cars you leave behind no longer pile up: burnt-out wrecks are cleared after a while, ordinary cars disappear once you are far away, and at most ten stay around. Nothing goes while you are close, and your saved car and any car you customised in a garage are never removed.

### Car dealerships
- Four dealerships, each with its own stock: Vice Motors on Ocean Drive, a short drive north of the start, sells every car; Bayside Prestige at the marina sells luxury cars, supercars and hypercars; Downtown Auto Plaza sells everyday cars, SUVs and electric cars; Havana Muscle & Classics sells muscle cars, classics and sports cars. All four show on the radar and the map.
- Pastel Art Deco showrooms with a full glass front, neon signs, a turntable, display cars, a reception desk and lounge, and a salesperson. Walk in through the doors, or stop on the forecourt, and press E to browse.
- The browsing menu shows the car on the turntable. Browse by category, try paints, switch between cinematic views or drag to turn the camera, and pin a car to compare figures and stat bars. 0–100 km/h and quarter-mile times are measured from each car's own physics.
- Take delivery and the car waits in a bay out front, facing the road; your old car stays parked where you left it. Cars are free for now; prices are shown and kept for later.

### 31-car roster in the streets
- 31 fictional cars, each with its own body: economy sedans and hatchbacks, muscle cars, '90s and modern German sports saloons, luxury limousines and SUVs, supercars, three hypercars, a pickup, a panel van and two electric cars. Each has its own headlights, grille, tail lights, proportions and figures.
- Traffic and parked cars now come from the roster, weighted by rarity and district: mostly everyday cars, luxury cars around Ocean Drive and the marina, work trucks in Edgewater, supercars rare and hypercars very rare. Cars wear believable factory colours, and the odd one is a lowered, tinted car in a loud aftermarket paint.
- Any traffic or parked car you take becomes that model, with its own handling and engine sound.

### Per-vehicle physics
- Every car now drives like itself: its own weight, balance, power and torque curve, gearbox, rear-, front- or all-wheel drive, grip, brakes, steering and body roll. A front-drive hatchback pulls and understeers, an SUV leans, the V8 coupe loves a burnout, and the supercar still drifts.
- Front-drive cars smoke their front tyres; engine sound follows each car's cylinder count and rev range.

### Performance
- In daylight the headlight beam no longer costs a whole extra shadow pass (about 15 % fewer draw calls and 18 % fewer triangles at the spawn).
- New Render scale setting in the pause menu (Preset, 67–150 %) to trade sharpness for frame rate. Ultra now renders at 1.25× instead of 1.5× (2.25× the pixels was a poor default for 1440p).

### Tuning garages
- Three tuning garages around the city (Neon Motorworks is a few metres from the spawn on Ocean Drive), shown on the radar and the map. Drive up and the roll-up door opens; pull into the bay and stop to start customising. No teleporting: you drive in, and you drive out forwards when you are done.
- Pastel Art Deco workshops with neon signs, a lit interior (tool chests, workbench and pegboard, tyre stacks, a lift, posters) and a mechanic who comes over to your car.
- A tuning menu with cameras that frame the part you are changing (drag or Q/E to orbit) and changes applied live: paint colour and finish (gloss, metallic, pearlescent, satin, matte, chrome), six rim designs and rim colours, brake calipers, spoilers, bumpers, side skirts, exhausts, window tint, headlight colour and ride height.
- Real performance upgrades applied to the car's own physics: engine tunes, turbo, transmission, brakes, tyres and suspension, with stat bars showing the gain.
- Everything is free, and your customised car is saved and comes back next time you play.

### Car models
- Every car is far more detailed: panel seams, door handles, fuel flap, grilles styled per body type (chrome slats, mesh, open intakes), projector headlights with daytime running lights and indicators, tail-light clusters with reverse lights and a high brake light, shaped mirrors with repeaters, wipers, pillar trim, side skirts, diffusers, exhaust tips, spoilers and roof rails.
- On High and Ultra the windows are tinted, see-through glass with a modelled cabin: dashboard, seats, console, headliner and a steering wheel that turns with the wheels.
- Traffic and parked cars switch to the detailed model up close (distance set by the quality preset); the F3 overlay shows how many are detailed.

### Characters
- New people: properly proportioned bodies with shaped torsos (male and female), faces with eyes, brows, nose, lips and ears, separate fingers and thumbs up close, and real shoes with soles.
- Outfits mix and match: T-shirts, long sleeves, open short-sleeve shirts over a tee, shorts, trousers and skirts, six hairstyles, beards, caps, sunglasses, bags and phones, across a wide range of skin tones, builds and heights. Beach-goers wear beachwear.
- Everyone walks and runs with a full-body stride (hips, knees, ankles, arm swing), and standing people take phone calls, text, cross their arms, put hands on hips and look around. Sunbathers lie on the beach; knocked-down people limp.
- Three detail levels (about 7k, 3k and 1k triangles); the number of full-detail people scales with the quality preset.
- The player uses the same detailed body, keeping the pink shirt, cream trousers and shades, with matching walk, run, jump, landing and aim poses.

### Performance tools
- F3 toggles a developer performance overlay: current, average and 1% low FPS, a frame-time graph with CPU and GPU lines, CPU time per system (physics, traffic, pedestrians, effects, rendering and more), GPU render time where the browser exposes timer queries, draw calls, triangles, geometries, textures and shader programs, traffic, pedestrian, parked-car and smoke counts, instanced chunks in range and in view, JS heap, renderer, GPU, resolution and preset. Anything the browser does not expose is marked n/a.
- F4 (or the pause menu) runs a repeatable benchmark: the same seeded world and scripted drive through four scenes every time, with per-scene results compared against the previous run on the same preset, resolution and GPU.

### Fixes pass
- Night streets: lamp light now brightens the road surface it falls on instead of laying a flat, almost solid disc on it; headlights no longer burn a hot spot just ahead of the bumper. On High and Ultra the low beam has a projected beam pattern and casts shadows.
- Bridges, ramps and junctions are smooth: no more wobbling or stepping at bridge entrances and exits.
- On-foot jumping is snappier and more reliable: a quick ~0.9 m hop with heavier fall (about half a second in the air instead of a floaty second), one jump per press with a short input buffer and a grace moment after stepping off a ledge, steerable but committed air control, a landing dip and a brief stumble after big drops, no more flickering airborne pose on kerbs, and you can land and stand on car roofs. Tunables in `FOOT_CONFIG`.
- Handling is more consistent: drift assists ease in and out instead of switching on and off, braking uses up tyre grip realistically (front-biased) so a brake in a corner no longer slowly spins the car, an unloaded axle no longer loses half its grip, and centring the wheel lets a slide gather itself up smoothly. Drifting with countersteer and throttle, burnouts and donuts behave as before.

### Wheels and drifting
- Real wheels: rounded tyres with tread, a rim with spokes, hub and lug nuts, and open arch liners instead of one full-width shell, which made the tyres look like one long tube from some angles. Spokes make the spin readable.
- Deliberate drifts can go deeper (about 70 degrees) and hold their angle with throttle; they no longer snap back towards 35 degrees or stop dead when sliding sideways.
- Holding throttle and brake together is a power-brake: the tail swings around the front axle with spinning, smoking rear wheels, instead of the car turning on the spot around its centre. It spins up over about a second, and the front wheels now and then ease off the lock like a driver catching the car. The car orbits a small circle with the front wheels rolling, instead of pivoting on frozen front wheels.
- Normal (non-drift) handling is unchanged.
- New tyre smoke: lit, billowing puffs that take the time of day's light, sit softly on the road and drift with the wind. Tyres heat up while they scrub, so a slide gives wisps and a held burnout or donut builds a cloud over a few seconds. Off-road surfaces throw dust instead. A Tyre smoke setting (Off, Light, Normal, Heavy, Max) is in the pause menu; tunables are in `TYRE_SMOKE`.

### Every car drivable and destroyable
- Carjack any traffic car with F; it becomes a full physics car with its own body shape and colour.
- Parked cars, cars you left behind and your own car now take damage, burn and explode like traffic, with chain reactions between all of them. A burning car can still be driven; if it blows up with you inside, you are thrown clear. Wrecks stay charred and cannot be entered.
- Head and tail lights move between cars instead of being added each time you take a car.

### Weapons
- On foot: unarmed, pistol, micro SMG and pump shotgun (1–4 or the mouse wheel; LB/RB on a gamepad). Right mouse aims over the shoulder with a tighter FOV; left mouse fires (hip fire raises the gun first); R reloads; infinite reserve ammo.
- Hitscan through the crosshair with spread bloom, recoil, camera shake, muzzle flash light, tracers and surface-specific impacts (sparks, dust, water splashes). Synthesized gunshots with a street echo, reload clicks and metal pings.
- Pedestrians hit are knocked over and get back up after a few seconds; gunfire makes nearby people run and drivers speed off through red lights.
- Traffic cars take damage, smoke, catch fire and explode: they flip, land charred and keep burning, and the blast knocks people down and sets off nearby cars.
- Traffic now stops for the player on foot. Procedural gun models in the character's hand with an aim pose; a crosshair and weapon/ammo HUD.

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
