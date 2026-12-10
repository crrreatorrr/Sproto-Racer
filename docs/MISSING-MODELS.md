# Missing 3D models

Date: 2026-12-10. Checked on `main` at `9c8883b` (`9c8883bf3b7df569a2e0a6262936c691ee227178`, the tip of `origin/main`).

How this was searched. The repo was searched for every model path (`.glb`, `.gltf`, `.fbx`, `.obj`, `.vrm`) and every model loader. Neither exists: the game builds all of its geometry in code, and the only authored model data is `src/assets/circuit-meshes.json`, exported from `art/circuit-props.blend`. Each name the code asks of that manifest was compared to its keys. Then each playable car (`src/roster.js`, 51 ids), each driver, the rivals and ghost, all 20 items with their projectiles and traps, the pickups, the Boost Cells, every Sky Lane obstacle type and crossing, the circuit fixtures and scenery of all nine circuits, the paddock and the hub portal were traced to the code that draws them. The code was searched for `placeholder`, `fallback`, `stand-in`, `TODO`, `missing`, `Sprite` and `billboard`. Each claim about models in `README.md`, `docs/`, `qa/` and `concept-art/` was checked against the code. The Space-Time Car finding was confirmed by building the Relay and Space-Time karts in a throwaway vitest probe and comparing their geometry. Nothing was opened in a browser.

The game has no missing model files. Everything listed below is drawn in code, by a stand-in that is a reused shell or a plain box.

## Summary

| Model | Kind | Status | Where it appears |
| --- | --- | --- | --- |
| Space-Time Car | vehicle | placeholder (Relay's stock shell, repainted) | Garage and paddock preview after the story unlock; any race in that car |
| Sky Lane pylon | obstacle | placeholder (box at collision size) | Sky Lanes, every circuit: lap 1 and lap 2 main lane, lap 2 Sky Gate |
| Sky Lane squeeze walls | obstacle | placeholder (boxes at collision size) | Main lanes: lap 1 on circuits 01–03, 04, 05, 07, 08; lap 3 on all |
| Sky Lane sweeper beam | obstacle | placeholder (box at collision size) | Main lanes: lap 2 and lap 3 on all; lap 1 on 06 and 07 |
| Sky Lane shutter doors | obstacle | placeholder (rounded boxes) | Main lanes lap 2 and 3; Sky Gate lap 2 and 3; lap 1 on 06 and 09 |
| Sky Lane fan gate | obstacle | placeholder (three box blades and a box hub) | Main lane lap 3; Sky Gate lap 3; lap 1 on 08 |
| Sky Lane drifting debris | obstacle | placeholder (cubes) | Main lane lap 3; Sky Gate lap 3; lap 1 on 05 and 08 |
| Sky Lane split plate | obstacle | placeholder (a 130 m slab and five box posts) | Main lane lap 2; lap 1 on 05 and 09 |
| Sky Lane catapult arch and Sky Gate barrier | track | placeholder (three boxes; one box) | Start of every main lane and Sky Gate, all nine circuits |

Totals: 0 file missing, 9 placeholder, 0 partial.

---

## Space-Time Car

**Expected asset.** Roster id `spacetime`, name "Space-Time Car", role "Leaves the official clock", paint `#7ef0e4`, trim `#10282c` (`src/roster.js:21-23`). No model path or spec for it exists in the repo. The only descriptions of what it is:

- The story builds it from three parts, the Launch Coil, the Ridge Chronometer and the Yard Coupling (`src/story-flags.js:32-34`, `src/dialogue.js:9`), and calls it "One car they never listed" (`src/dialogue.js:46-55`).
- The planned still CS-22 shows "a stock-shaped shell painted `#7ef0e4` with trim `#10282c`", with a coil, a blank chronometer disc and a coupling collar beside it (`docs/cutscene-art/cutscenes/act-3-escape-pieces.md:257-287`). The collar is "on the shell" (`act-3-escape-pieces.md:253`).
- The style guide records the current state: "No unique mesh: the generic stock shell" (`docs/cutscene-art/STYLE_GUIDE.md:137-139`, `docs/cutscene-art/README.md:49`).

The repo's budgets for a car: the full model triangle count is pinned per car in `qa/kart-detail-levels.test.js:20` (`spacetime:8982`). A distant rival build may use at most 13,500 triangles and 10 draw calls (`qa/kart-detail-levels.test.js:33`). The fleet mean is at most 8,000 triangles and 7 draw calls for the distant build (`qa/kart-detail-levels.test.js:34`). The concept cars' body limit is under 30,000 triangles and 35 meshes (`qa/concept-vehicles.test.js:47-48`). The code expects one driver mount, wheel axles, an exhaust entry in `src/concepts/exhaust.json`, and an optional wing profile in `src/kart-wings.js`.

**What is drawn instead.** The car is not a concept car and not one of the custom shells (`src/kart-art.js:312`), so `buildShell` draws it (`src/kart-art.js:358`). `buildShell` has branches for Apex, Needle, Pogo and Gecko only. Every other id falls to the final `else` (`src/kart-art.js:142-147` and `170-176`), which is Relay's body. The car is therefore Relay's stock shell in Space-Time paint, on the stock wheels and stock driver.

- Its triangle count equals Relay's: both are 8,982 (`qa/kart-detail-levels.test.js:20`).
- The probe found the body-shell mesh identical in vertex count (1,488) and positions, and the wheel positions identical.
- Its exhaust entry copies Apex's numbers (`src/concepts/exhaust.json:2` and `:18`).
- Its wing profile "Afterimage Glider" copies Apex's family and mounts with new paint (`src/kart-wings.js:12-13`).
- What is its own: the paint, and a teal copy of the kart at opacity 0.28 parked beside it in the paddock preview (`src/paddock.js:108-114`).
- None of the three story parts appears on the model.

**How to see it.** The garage locks it until the flag `assembled_spacetime_car` is set (`src/garage.js:38`, `:68`, `:90`). In the game:

1. Win a Quick Race (first place) on Test Track 01, Crestline Ridge and Switchback Summit. Each win grants one part (`src/dialogue.js:774-820`).
2. Back in the paddock, the "Garage" story panel opens (`src/dialogue.js:167-169`). CONTINUE grants the flag and selects the car (`src/main.js:557-561`).

To see the same body without the unlock, pick **Relay** in the garage.

**Evidence.**
- `src/kart-art.js:116-177`: `buildShell`, with the fallback branch at `:142` and `:170`.
- `src/kart-art.js:312`, `:358`.
- `qa/kart-detail-levels.test.js:20` (`spacetime:8982`, `relay:8982`).
- `src/concepts/exhaust.json:2`, `:18`, `:82`; `src/kart-wings.js:12-13`, `:17`.
- `docs/cutscene-art/STYLE_GUIDE.md:139`.

---

## Sky Lane obstacles

All seven obstacle types share one drawing path, `src/sky-visuals.js:410-467`. Each collision part becomes a unit `BoxGeometry` or a unit `RoundedBoxGeometry` (`src/sky-visuals.js:84`, `:86`) scaled to the part's collision half-extents. Long static parts are cut into short boxes along the curve (`:449-456`). Moving parts and doors are single rounded boxes (`:458-463`). Fan blades are rounded boxes on a pivot (`:434-445`). Static parts are instanced boxes (`:464-465`). All of them share one painted 384×384 canvas texture and three flat-shaded Lambert materials: `solid`, `trim`, and an emissive `moving` (`src/sky-visuals.js:89-92`, `:122-164`). The comment at `src/sky-visuals.js:122` reads "Detailed surface paint preserves the old collision silhouettes". The box shapes were therefore kept to match the hit volumes, which may be on purpose (see the note at the end).

The README names these as physical things: "pylon forests, sweeping beams, rotating fan gates, shutters that open and close, drifting debris, and squeeze gaps" (`README.md:94`). The Selene Station row names an "orbital debris field" (`README.md:61`).

**Spec in the repo.** None exists for obstacle art. The sizes below are the collision sizes in `src/sim/sky.js`, which the drawn boxes follow exactly. Main lanes are 34–36 m wide, with floor 2 m and ceiling 26–27 m (`src/sim/sky.js:16`, `:23`, `:30`; `src/sim/track04-layout.js:19` to `track09-layout.js:31`). The nearest art convention in the repo is the crossing art: one mesh, kept inside the collision box (a ±0.5 unit envelope that is then scaled to that box), with its own dispose (`qa/circuit-obstacle-models.test.js:5-20`).

**Which lap shows which.**
- Lap 1 on circuits 01–03: pylons and squeeze walls.
- Lap 2: sweeper, split, shutter, dense pylons, sweeper.
- Lap 3: fan, debris, shutter, sweeper, squeeze, fan, debris.

All three are listed at `src/sim/sky.js:38-42`. Circuits 04–09 replace lap 1 with their own list (`src/sim/sky.js:45-52`, applied at `:322-327`). The Sky Gate shows nothing on lap 1, pylons and a shutter on lap 2, and fan, debris and shutter on lap 3 (`src/sim/sky.js:53-57`).

**How to see them.** Open Test Drive. For **START SECTION**, pick the section where the circuit's main Sky Lane begins: on Test Track 01 that is "05 · Banked Dish" (`src/sim/sky.js:16`, `README.md:84`). Set **LAP STATE** to Lap 2 or Lap 3 (`src/main.js:418-421`), then drive through the catapult.

### Sky Lane pylon

- **Spec.** A box with half-extents 1.3 × 1.3 m and half-height `(ceiling − floor)/2 + 2`, so 2.6 × 28 × 2.6 m in a 2–26 m lane. There are 8 per cluster, or 13 in the dense variant (`src/sim/sky.js:99-118`, the part at `:114`).
- **Drawn today.** An instanced textured box of that size (`src/sky-visuals.js:464-465`).
- **Evidence.** `src/sim/sky.js:114`; `src/sky-visuals.js:447`, `:464`.

### Sky Lane squeeze walls

- **Spec.** Two walls 12 m deep (half-depth 6) that leave a 4.6 m slot. Each wall reaches from the floor to 7 m below the ceiling (`src/sim/sky.js:119-130`, parts at `:126-127`).
- **Drawn today.** Each wall is cut into boxes about 8 m long (`src/sky-visuals.js:449-456`).
- **Evidence.** `src/sim/sky.js:126-127`; `src/sky-visuals.js:450-455`.

### Sky Lane sweeper beam

- **Spec.** Either a horizontal bar (2.4 m deep, the lane width plus 2 m wide, 2 m tall) moving up and down, or an upright bar (2.2 m wide, full height) moving side to side. Lap 3 adds a second bar (`src/sim/sky.js:131-144`).
- **Drawn today.** One emissive rounded box, moved each frame (`src/sky-visuals.js:458-463`).
- **Evidence.** `src/sim/sky.js:136`, `:138`, `:141`; `src/sky-visuals.js:458`.

### Sky Lane shutter doors

- **Spec.** Two door parts, half-depth 0.8 m, with `open: 1.2` and `swing: 6.5`, closing and opening around a gap (`src/sim/sky.js:145-152`, parts at `:148-149`).
- **Drawn today.** Each door is one emissive rounded box, posed from the collision pose (`src/sky-visuals.js:446-463`).
- **Evidence.** `src/sim/sky.js:148-149`; `src/sky-visuals.js:458-462`.

### Sky Lane fan gate

- **Spec.** Three blades of length `min(half width, half height) − 1.5` (about 10.5 m in a 2–26 m lane) and width 1.2 m, turning on a hub of 2.8 × 2.8 × 2.0 m (`src/sim/sky.js:153-165`, blades at `:159`, hub at `:161`).
- **Drawn today.** Each blade is a rounded box (length × 2.4 × 1.6 m) on a rotating pivot. The hub is a static box (`src/sky-visuals.js:434-445`, `:464`).
- **Evidence.** `src/sim/sky.js:159`, `:161`; `src/sky-visuals.js:434-445`.

### Sky Lane drifting debris

- **Spec.** Four pieces, or five on lap 3. Each is a 3.6 m cube (half-extents 1.8) that drifts on two axes (`src/sim/sky.js:166-179`, part at `:170-175`).
- **Drawn today.** One emissive rounded cube per piece (`src/sky-visuals.js:458-463`).
- **Evidence.** `src/sim/sky.js:174`; `src/sky-visuals.js:458`.

### Sky Lane split plate

- **Spec.** A horizontal plate 130 m long, the lane width plus 2 m wide and 1.6 m thick, with five posts of 2.6 × 12 × 2.6 m above it (`src/sim/sky.js:180-195`, parts at `:183` and `:185`).
- **Drawn today.** The plate is cut into boxes about 8 m long. Its wide part uses the `trim` material (`src/sky-visuals.js:447`, `:449-456`). The posts are boxes.
- **Evidence.** `src/sim/sky.js:183`, `:185`; `src/sky-visuals.js:447`.

---

## Sky Lane catapult arch and Sky Gate barrier

**Expected asset.** The README calls the launch point a catapult: "A catapult at the lip launches your kart into a Sky Stream" (`README.md:80`), and "The Sky Gate is a side catapult that opens from lap 2" (`README.md:97`). The code comment calls it "chevrons on the approach, a launch lip and an arch of light" (`src/sky-visuals.js:384`). No size or budget is given beyond the placement numbers in the code.

**What is drawn instead.**
- **Approach and lip.** Five flat chevron boxes on the approach and a stripe box at the lip (`src/sky-visuals.js:387-390`).
- **Arch.** Two box posts (0.8 × height × 0.8 m) and one box crossbar. The arch is 9 m high on a main lane, or floor + 3 m on a Sky Gate (`src/sky-visuals.js:391-395`).
- **Sky Gate barrier.** Before its opening lap, the gate is closed by one red box, gate width × 2.6 × 0.4 m (`src/sky-visuals.js:396-398`). The box is hidden from `openLap` onward (`src/sky-visuals.js:521`).

**How to see it.**
- **Arch.** In any race or Test Drive, drive into a main Sky Lane. On Test Track 01, the arch is at the start of "05 · Banked Dish".
- **Barrier.** In Test Drive on Lap 1, approach the Sky Gate entry. On Test Track 01, the gate starts in "09 · Brake Basin" (`src/sim/sky.js:17`).

**Evidence.** `src/sky-visuals.js:384-398`, `:521`.

---

## Checked and fine

These look like placeholders but are complete or deliberate:

- **Model files.** No file is referenced and missing. Every prop the code requests exists in `src/assets/circuit-meshes.json`, which holds 11 meshes: `alpine-relay`, `brush`, `cargo`, `divider`, `fir`, `snow-relay`, `snow-station`, `tanks`, `timber-station`, `tree` and `workshop`. The requests are `makeCircuitProp('divider')` at `src/track.js:1282`, the `detail-*` kinds at `src/track.js:1560`, and the lane kits at `src/sky-visuals.js:359-361`. An unknown name would throw (`src/circuit-props.js:71`). To check, run `git grep -hoE "'detail-[a-z-]+'" -- src | sort -u` and compare with the JSON keys.
- **Cars.** The 14 original cars and the 36 concept cars each have their own build.
  - Nine originals have their own module: Geep, Hexshift, Barrage, Ironhide, Crestline Eight, Manta Speedster, Silver Saucer, Shopping Cart and Skipper (`src/kart-art.js:307-312`).
  - Apex, Needle, Pogo, Gecko and Relay are the stock family, sharing a chassis, each with its own shell branch (`src/kart-art.js:116-177`).
  - The 36 concept cars come from `src/concepts/*.mjs`. Their roster is generated and checked by `scripts/build-concept-roster.mjs`, which requires exactly 36.
- **Drivers.** All four drivers exist in two builds. The 36 concept cars seat a shared sculpt (`src/concept-driver.js`). The other 15 cars seat the older `buildDriver` figure (`src/kart-art.js:178-222`, chosen at `:340`). No doc calls the older build a stand-in, so it is not counted.
- **Rivals and ghost.** Rivals drive the 14 original cars (`src/roster.js:34-39`, `README.md:147`). The ghost is the same kart in a ghost material.
- **Items.** All 20 items have a model case in `src/item-art.js:239-619`, as do the two extra projectiles (`bolt`, `lightbolt`). The Bass Speaker pulse and the tow and siphon tethers are effects by design (`src/gameplay.js:173-183`).
- **Pickups.** Road and Sky Lane pickups are opening chests (`src/pickup-chest.js`, `README.md:69`). The older crate model `pickup` is still used, by the pickup cue (`src/item-fx.js:21`).
- **Boost Cells.** Each is a crystal, a ring and a glow (`src/sky-visuals.js:469-479`). The billboard is only the glow around a 3D crystal.
- **Sky Lane crossings.** Each circuit uses `plane`, `birds` or `satellite` (`src/sim/sky.js:13`, `:21`, `:28`; `src/sim/track04-layout.js:17` to `track09-layout.js:30`). All three have one-mesh art (`src/sky-crossing-art.js`, tested in `qa/circuit-obstacle-models.test.js`).
- **Sky Lane markers.** The corridor light posts, the orange warning frames and the landing decks are deliberate markers and slabs (`src/sky-visuals.js:340-353`, `:415-425`, `:400-404`).
- **Circuits.** Circuits 04–09 each have an art module (`src/track.js:20-28`). All seven Seven Wonders landmarks are modelled: `colosseum` (`src/track09-art.js:16`), `petraTreasury`, `tajMahal` and `mutianyuWall` (`src/wonders-asia.js`), and `machuPicchu`, `chichenItza` and `christRedeemer` (`src/wonders-americas.js`). The igloos (`src/circuit-biomes.js`) and log cabins (`src/mountain-cabins.js`) named in `README.md:69` exist.
- **Panoramas and glows.** The photographic horizons are distant backdrops behind real near geometry (`src/stage-horizon.js:5-6`). The race scene's sprites are lamp glows (`src/scenery-halo.js`, used by `src/circuit-instruments.js:221` and `src/harbor-details.js:72`).
- **Test Track 01 fixtures.** The drum, bridge, dock door and spiral tower are multi-part assemblies on a circuit described as geometric by design (`src/track.js:1088-1227`, `README.md:3`).
- **Crowd.** The seated crowd is built in code on purpose; the comment says the old single glob was replaced (`src/circuit-props.js:38-57`).
- **Wings.** 49 of 51 cars get flight wings. Silver Saucer and Violet Orbit fly natively. `README.md:108` says "48 non-saucer karts", a count from before the Space-Time Car had wings. That is a doc count, not a missing model.
- **Paddock.** The unmapped lane is six emissive slabs, and the cutscene audit's verdict is "KEEP the mesh" (`docs/cutscene-art/EXISTING_CUTSCENES.md`, EX-11; `src/paddock.js:95-101`). The hub portal is a ring, a disc and a base (`src/hub/portal-mesh.js`), and no doc asks for more.
- **Relic placeholders.** The "placeholder" rows in `src/hub/unlocks.js` are empty Relic reward rows, not models.
- **Concept art.**
  - No image in `concept-art/` is referenced by any code or doc.
  - `mid-poly-camo-buggy.png` is labelled "geep" and matches the Geep.
  - The Hexshift, Ironhide, Skipper, Barrage, Saucer and Crestline images are variants of cars that exist.
  - `twinfin-hover-racer.png` matches no car, but nothing says a model is meant to exist, so it is not counted.
  - The circuit images in `concept-art/circuits/` show circuits that exist.
- **Story-only figures.** Nobu and Sprotel have no mesh, and the docs plan them only for still images (`docs/cutscene-art/README.md:50-51`). The planned stills (`public/cutscenes/*.png`, listed in `docs/cutscene-art/IMPLEMENTATION_MAP.md`) are 2D images, not models. `public/cutscenes/` is empty.

## Not checked

- The game was not opened in a browser. "What is drawn" comes from the code, plus the vitest geometry comparison for the Space-Time Car.
- `art/circuit-props.blend` was not opened. Only its exported JSON was compared with the code.
- The 36 concept cars were not compared with the six approved boards named in `docs/reference-vehicles.md:3`. Those boards are not in the repo.
- The circuits' look was not compared with `concept-art/circuits/*.webp`.
