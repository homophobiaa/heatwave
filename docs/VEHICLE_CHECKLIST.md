# Vehicle acceptance checklist

Every car built from a real model (`scripts/build_vehicles.py`, a recipe in `scripts/vehicles/`) must pass all of this before it is committed as done. Each item exists because it was missed on one of the first cars and the owner had to report it. Work on one car at a time; finish and check it before starting the next.

How to check: the inspector at `/dev/cars?car=<id>` for stills and close-ups, then the running game (`game.deliver(...)`, scripted driving) for motion, night and cameras. Prefer a measured number to a judgement by eye, and say plainly what was only checked by script.

## 1. Source and build

- [ ] The source fits the roster car (body style, engine, era) and has a modelled cabin.
- [ ] Source, author, licence and URL are in the recipe's `credit` and in `docs/ASSET_CREDITS.md`. A body whose licence does not clearly allow redistribution stays out of Git (`public/cars/*` is ignored); the recipe is committed.
- [ ] `npm run validate:cars` passes. Length, width, height and wheelbase are within about 2% of the real car.
- [ ] Every source material has an explicit rule. Nothing is left to the name guesses (a node called "Body" or "Tyre" pulls unrelated pieces into paint or the wheel).

## 2. Identity

- [ ] No manufacturer badges, roundels, model lettering or plates anywhere: bonnet, boot, wings, wheel centres, steering wheel, engine cover, sill plates, screens. Check close-ups of each.

## 3. Materials

- [ ] Only body panels take the paint colour. Check the car in two very different colours: inner tailpipes, grilles, arch liners, mirrors' undersides and cabin parts must not change.
- [ ] Nothing is flat white, unlit or glowing that should not be (alpha decal cards, light cones, helper planes). Look through every window and the sunroof.
- [ ] Glass is glass: no opaque windows, no lamp cover hiding the lamp.
- [ ] Chrome, black plastic, rubber and brake parts read as what they are.

## 4. Lights

- [ ] Headlights, tail lights, brake lights, indicators and reverse lights are the right pieces in the right colours, by day and at night (lights on, braking, reversing).
- [ ] Lamps keep their modelled detail; a lamp unit is not one flat blob.

## 5. Wheels and brakes

- [ ] Wheels run true: spin the car's wheels and measure, tread radius the same all the way round (within about 2 mm), no wobble in motion.
- [ ] Calipers and anything else that should not spin stay still; discs and spokes spin.
- [ ] Wheels sit in the arches at the measured track and axle positions, front and rear, and touch the ground.
- [ ] A garage rim swap replaces the model's own wheel cleanly.

## 6. Opening parts

- [ ] Bonnet, boot or tailgate, and every door the model has, open on believable hinges.
- [ ] Everything on a panel moves with it: lamps, glass, trim, handles, mirrors, door cards. Nothing is left hanging in the air and nothing from the body is dragged along (seats, dashboard).
- [ ] Cut edges are clean (no saw teeth or stray shards).
- [ ] Doors are checked **side-on, from both sides, with every door open** (a three-quarter view hides the fault): each door carries its own card and its own glass, the opening shows no card or glass left standing in it, and a rear door does not drag the wheel-arch lining with it (`"profile": true`). A card that stays behind means the door's `depth` is too shallow.
- [ ] Behind each panel there is something to see: an engine or a lined bay, a lined boot, door shuts. No view through the car to the ground or sky.
- [ ] The vehicle menu (X) drives every panel.

## 7. Cabin and cameras

- [ ] Cockpit camera sits at the driver's head, inside the cabin, looking over the wheel; nothing clips through the view when steering.
- [ ] The camera before it is a bumper camera, not inside the dashboard.
- [ ] Chase camera frames the car at rest and at speed.
- [ ] The steering wheel is the car's own and turns about its own column.
- [ ] The centre screen lies on the modelled display: right place, size, tilt, upright and not mirrored. Gauges sit on the car's instrument panel.

## 8. Exhaust

- [ ] The recipe lists the real tailpipes in `outlets` (measured from the mesh). Garage exhaust levels sleeve those tips and flames leave them. An electric car has an empty list: no pipes, no flames.

## 9. Customisation

- [ ] Paint colours and finishes, window tint, rims, ride height, underglow and exhaust all work and look right on the car.
- [ ] Garage options that cannot work on a baked body are hidden, not shown doing nothing.

## 10. In the world

- [ ] The middle and far levels of detail look like the same car (traffic, parked cars, the dealer).
- [ ] Crashes dent it; `ctest()` passes. Blowing it up and getting out leaves the player beside the wreck.
- [ ] Shadows are right; nothing floats above or sinks into the road.

## 11. Driving

- [ ] `htest()` runs; the car's handling suits what it is (mass, drive, tyres), and the spec matches the real car closely enough.
- [ ] Driven at speed, through corners and over kerbs by scripted input: nothing detaches, flickers or clips.

## 12. Performance

- [ ] Triangles per level and file size are recorded from the build. The player's car cost (triangles a frame, draw calls from `renderer.info`) is measured and in line with the other baked cars.

## 13. Finish

- [ ] `npx tsc --noEmit` and `npm run build` pass.
- [ ] `docs/DEVELOPMENT_STATUS.md`, `CHANGELOG.md` and `docs/ASSET_CREDITS.md` are updated; known gaps are written down, not left out.
- [ ] One scoped commit per car, pushed.
