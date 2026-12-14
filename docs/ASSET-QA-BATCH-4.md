# Asset QA, batch 4: Sproto Racer

Date: 2026-12-14. Branch `claude/missing-models-3d-assets-6362dd` (not pushed).

This pass covers every row of [`docs/MISSING-MODELS.md`](MISSING-MODELS.md): 9 rows, 10 models.

- **All 9 rows PASS**, each with a model and an in-game screenshot.
  - The Space-Time Car has its own body. It shows the Launch Coil, the Ridge Chronometer and the Yard Coupling collar.
  - The 7 Sky Lane obstacle types, the catapult arch and the Sky Gate barrier are models instead of painted boxes.
- **No rows are parked.**
- **10 new models** were made, all from a concept image.
- **Credits spent: 107.5** Higgsfield credits of the 200 allowed (balance 1,510 → 1,402.5 at this batch's last job). No Tripo credits were spent.
- No collision or sim size changed. `src/sim/sky.js` is untouched.

## Pipeline

1. **Concept art.**
   - Higgsfield `generate_image`, model `auto` (GPT Image 2.6), 2K, one image per asset.
   - Blank background, three-quarter view.
   - All 10 concepts passed on the first try, with no re-rolls.
   - Contact sheets: [`pipeline/concepts_a.jpg`](asset-qa-batch-4/pipeline/concepts_a.jpg) (obstacles) and [`pipeline/car_concept.jpg`](asset-qa-batch-4/pipeline/car_concept.jpg).
2. **3D.**
   - Every model went through Higgsfield `tripo_h3_1_image_to_3d` at **standard** (9 credits).
   - The squeeze wall's first job failed and was refunded. Its retry passed.
3. **Blender (5.2, headless).** The scripts are in `scripts/art/`.
   - **`refine-tripo.py`** cleans each raw mesh:
     1. Welds the seams.
     2. Decimates to the budget.
     3. Bakes the texture into four colour roles per face (light, mid, dark, glow, or for the car paint, trim, copper, glow), with a shade per face.
     4. Drops the texture.

     The game paints the roles, so one obstacle mesh takes every circuit's theme colours, as the old boxes did. Refined sheets: [`refined_sheet`](asset-qa-batch-4/pipeline/refined_sheet.jpg), [`refined_sheet2`](asset-qa-batch-4/pipeline/refined_sheet2.jpg).
   - **`build-sky-obstacles.py`** fits every part into the ±0.5 unit box that the game scales to the part's collision box, so no model can poke out of what it hits with. Debris is fitted inside a sphere of radius 0.5 instead, so its tumble stays inside its cube. The script also splits the fan into hub and blade and the split plate into plate and post, and keys each model's idle clip. All parts at game size: [`pipeline/layout.jpg`](asset-qa-batch-4/pipeline/layout.jpg).
   - **`build-spacetime-car.py`** fits the car to the stock chassis:
     - One scale puts the model's two wheel arches on the stock axles.
     - The width is narrowed so the outboard stock wheels clear the body.
     - The seat cushion is placed at the stock seat height.
     - The coil is lowered to half its height, and the car is squashed to 80 % height.
     - It marks the coil core and the dial as glowing, adds a dial hand, and makes the reduced distant body.
     - Render: [`pipeline/car_fitted.jpg`](asset-qa-batch-4/pipeline/car_fitted.jpg).
   - **`export-model-meshes.py`** writes the packed mesh JSON the game imports, in the same format as `circuit-meshes.json` (Int16 positions, Int8 normals, role colours, 16-bit indices). It also writes a GLB copy of each `.blend` to `art/models/` for viewing in other tools. The game does not load the GLBs.
4. **Game code.**
   - `src/model-meshes.js` unpacks a part, paints its roles, adds the glow shader and plays the idle clip.
   - `src/sky-visuals.js` uses the models in place of the boxes. The instancing per stretch is kept.
   - `src/spacetime-car.js` attaches the car's body.

## QA gates

| Gate | How it was checked | Result |
| --- | --- | --- |
| Concept | Contact sheets checked against each row of MISSING-MODELS.md | 10/10, no re-rolls |
| Model | Blender contact sheets; triangle counts read from the exported JSON | All within budget (table below) |
| Collision | `qa/sky-obstacle-models.test.js`: every part inside ±0.5, the fan hub at 48 angles, debris through its whole tumble | Pass. No sim size changed |
| Animation | Clip lengths and tracks read from the JSON; loop and glow range checked by `qa/sky-obstacle-models.test.js` and `qa/spacetime-car-model.test.js` | All loop. Every model has a clip |
| Car budget | `qa/kart-detail-levels.test.js` (distant ≤ 13,500 triangles and 10 draw calls; fleet mean ≤ 8,000 and 7) | Distant **4,596 triangles, 4 draw calls**. Fleet mean **7,369 triangles, 5.98 draw calls** (was 7,326 and 5.98) |
| Car hooks | `qa/spacetime-car-model.test.js`, `qa/exhaust-mounts.test.js`, `qa/kart-detail-levels.test.js` | Stock axles, driver mount, two exhausts and wings all work |
| In game | Dev server (`npm run dev:muted`, `?mute=1`; Settings showed Sound "Off" and "Enable sound") in the built-in browser. Test Drive on Test Track 01, start section "05 · Banked Dish" (the main Sky Lane), laps 1, 2 and 3, and the garage | Every model seen; no console errors |
| Repo checks | `npm test` (concept roster check, server-sim check, vitest, node tests), `npm run test:qa` (the `qa/*.mjs` asset and collision checks), `npm run build` | All pass: vitest 27 files and 416 tests, node 446 tests, every `qa/*.mjs` check, and the build. The test log also prints connection-refused and abort lines from tests that try a local server; they do not fail any test |

## Status

### Sky Lane obstacles

The triangle counts are per mesh. "Clip" is the looping idle clip from Blender, at 30 fps.

| Row | Model (`sky-obstacle-meshes.json`) | Tris | Clip | Fitted to (collision, `src/sim/sky.js`) | In game |
| --- | --- | --- | --- | --- | --- |
| Pylon | `pylon.body` | 899 | Glow bands pulse, 2.4 s | 2.6 × (ceiling − floor + 4) × 2.6 m | [pylon-lap1](asset-qa-batch-4/pylon-lap1.jpg) PASS |
| Squeeze walls | `squeeze.body`, one panel tiled across the wall | 1,399 a panel | Glow edges pulse, 1.8 s | Each wall's box: half-depth 6, width from the sim, cut into panels of about 12 m | [squeeze-lap1](asset-qa-batch-4/squeeze-lap1.jpg) PASS |
| Sweeper beam | `sweeper.body` | 1,199 | Glow strip pulses, 1.2 s. The sim moves the beam; the upright kind is the same model turned 90° | Lane width + 2 × 2 × 2.4, or 2.2 × full height × 2.4 | [sweeper-lap2](asset-qa-batch-4/sweeper-lap2.jpg) PASS |
| Shutter doors | `shutter.body`, the right leaf mirrored | 1,412 a leaf | Lights blink every 0.8 s while the doors close, and stay at a low glow otherwise. The sim slides the leaves | Each leaf's box from `partPose`, half-depth 0.8 | [shutter-doors-lap2](asset-qa-batch-4/shutter-doors-lap2.jpg) PASS |
| Fan gate | `fan.hub` + 3 × `fan.blade` | 748 + 3 × 180 | Hub ring pulses, 1.5 s. Blades and hub turn with the sim's `bladeAngle` | Blades: the sim's blade box. Hub: 2.8 × 2.8 × 2.0, checked at 48 angles | [fan-gate-lap3](asset-qa-batch-4/fan-gate-lap3.jpg) PASS |
| Drifting debris | `debris.rock` | 998 | Tumbles once round two axes every 9 s, each piece at its own phase. The sim drifts it | The 3.6 m cube, fitted inside its sphere so every angle stays inside | [debris-lap3](asset-qa-batch-4/debris-lap3.jpg) PASS |
| Split plate | `split.plate` per 8 m piece, `split.post` | 1,199 / 398 | Plate edge lights pulse, 2 s | Plate: 130 m × (lane + 2) × 1.6, cut into 8 m pieces. Posts: 2.6 × 12 × 2.6 | [split-plate-lap2](asset-qa-batch-4/split-plate-lap2.jpg) PASS |
| Catapult arch | `arch.body` | 1,998 | Chevrons pulse, 1 s | Posts at ± (entry half-width + 0.8), crossbar at the arch height | [catapult-arch](asset-qa-batch-4/catapult-arch.jpg) PASS |
| Sky Gate barrier | `barrier.body` | 898 | Warning lights blink, 0.7 s | Entry width × 2.6 × 0.4 at y 1.4, shown until the gate opens on lap 2 | [sky-gate-barrier-lap1](asset-qa-batch-4/sky-gate-barrier-lap1.jpg) PASS |

The catapult arch and Sky Gate barrier are one row in MISSING-MODELS.md.

All ten models together are 10,322 triangles before tiling.

In game, Test Track 01 builds the 11 model meshes once. The lap 1 lane showed 16 pylons, 6 squeeze panels, 2 arches and the barrier. Lap 2 showed 21 pylons, 17 split pieces, 5 posts, 4 shutter leaves and 2 sweepers. Lap 3 showed 9 fan blades, 3 hubs, 15 debris pieces, shutters, sweepers and squeeze panels.

### Space-Time Car

| Row | Model (`spacetime-car-meshes.json`) | Tris | Clip | In game |
| --- | --- | --- | --- | --- |
| Space-Time Car | `car.body` (shell, Yard Coupling collar, coil spring and hoop, chronometer case), `car.coil` (glowing core), `car.dial` (glowing face), `car.hand`; `car.low` for distant rivals | 8,635 + 117 + 248 + 24; low 2,400 | 4 s loop: the coil's core pulses twice (0.6 to 1.7), and the chronometer's hand goes round once | [garage](asset-qa-batch-4/spacetime-garage.jpg), [test-drive](asset-qa-batch-4/spacetime-test-drive.jpg), [front](asset-qa-batch-4/spacetime-front.jpg), [side](asset-qa-batch-4/spacetime-side.jpg), [chase view](asset-qa-batch-4/spacetime-chase-view.jpg), [exhaust](asset-qa-batch-4/spacetime-exhaust.jpg), [wings and distant build](asset-qa-batch-4/spacetime-wings-and-distant.jpg) PASS |

- **Full kart: 17,778 triangles** (was 8,982, the same as Relay). The pin in `qa/kart-detail-levels.test.js` was updated on purpose.
- **Distant build: 4,596 triangles and 4 draw calls** (limits 13,500 and 10). The full and distant builds have the same outline, within the test's 0.08 m.
- **Kept from the stock kart:**
  - the axles (z −1.10 and 1.03, half-track 1.015, radius 0.45) and their wheels
  - the driver mount (0, 0.80, 0.12)
  - the steering column, plate and timing lamps
  - the two exhausts and the "Afterimage Glider" wings
- **Changed:** the exhaust outlets moved back 5 cm to z 1.82 (`src/concepts/exhaust.json`), because the new tail reaches z 1.81 at the pipes. `qa/exhaust-mounts.test.js` checks that the flames leave from open outlets.

The front, side, chase, exhaust and wings shots are close-ups drawn in the running page with the game's own `makeKart` and a fixed camera, because the garage camera sits far back.

## Code changes

- **New files:**
  - `src/model-meshes.js`: part unpacking, role painting, the glow material, idle clips.
  - `src/spacetime-car.js`: the car's body, its driver mount and tail, and its idle animation.
  - `src/assets/sky-obstacle-meshes.json` and `src/assets/spacetime-car-meshes.json`.
  - `art/sky-obstacles.blend`, `art/spacetime-car.blend`, and their GLB copies in `art/models/`.
  - `scripts/art/refine-tripo.py`, `build-sky-obstacles.py`, `build-spacetime-car.py`, `export-model-meshes.py`.
  - Tests: `qa/sky-obstacle-models.test.js` (16 tests) and `qa/spacetime-car-model.test.js` (5 tests).
- **`src/sky-visuals.js`:**
  - Each obstacle part uses its model, in the theme's colours.
  - Static parts stay instanced per stretch.
  - Moving parts (sweeper, shutter leaves, debris, fan hub and blades) pose their model from the sim each frame.
  - Each model's glow follows its clip.
  - A part with no model falls back to the old box.
- **`src/kart-art.js`:** for `spacetime`, skip the stock shell and seat, use the car's tail and mount, attach the body, and animate it.
- **`qa/kart-detail-levels.test.js`:** the Space-Time Car's pin, 8,982 → 17,778.
- **`src/concepts/exhaust.json`:** the Space-Time Car's outlets, z 1.77 → 1.82.

## Credits

| Tool | Jobs | Credits |
| --- | --- | --- |
| Higgsfield `generate_image` auto (GPT Image 2.6), 2K | 10 | 17.5 |
| Higgsfield `tripo_h3_1_image_to_3d` standard | 11 (1 failed and refunded) | 90 |
| **Total** | | **107.5** of the 200 allowed |

Every job is in `~/games/.asset-ledger.csv` (game `sproto-racer`). The balance was read before each job, and it never went below 1,400 during this batch.

## Not checked

- Frame rate was not measured, on desktop or mobile. The models add triangles where there were boxes: about 900 to 2,000 per obstacle mesh.
- Circuits 02 to 09 were not opened in the browser. Their lanes use the same models; the unit test builds the first three circuits and checks that each paints them in its own colours.
- The Sky Gate on laps 2 and 3 was not looked at. It uses the same pylon, shutter, fan and debris models.
- The car was not flown through a Sky Lane in the browser. Its wings were checked in the page close-up (deployed, on the new body) and by the unit tests.
- The car was not seen as a rival at distance in a real race. Its distant build was drawn in the page close-up and checked by the unit tests.

## For the owner to decide

1. **No GLB compression.** No `gltfpack`, `gltf-transform`, meshopt or KTX2 tool is installed here, and nothing was downloaded.
   - The GLB copies in `art/models/` (738 KB and 459 KB) are uncompressed, but the game does not load them.
   - The game imports the packed JSON instead (437 KB and 388 KB, already quantised to 16 bits), which goes into the JS bundle.
   - The built `index` chunk is 1,682 kB (747 kB gzipped), and these two files are about 0.8 MB of it before gzip. If the bundle size matters, the JSON could be loaded on demand, or split into its own chunk as `circuit-meshes` is.
2. **Colour roles, not textures.**
   - The models keep the Tripo shapes but not their textures. Each face takes one of four colours from the circuit's theme, as the old boxes did. This keeps each circuit's look and costs no texture memory.
   - It also drops the fine print and panel lines of the concepts. The old painted canvas texture is now used only by the fallback boxes.
3. **Pylons are stretched.** A pylon's collision box is 2.6 m wide and about 28 m tall, and the model is stretched to fill it, so its bands are tall. The alternative is to stack two or three shorter pylons in the same box.
4. **Squeeze walls are tiled.** One panel model repeats across each wall's width, about every 12 m.
5. **Shutter doors.**
   - The model's slats came out see-through, so a solid backing panel was added. The door face now reads as a plain panel inside the frame.
   - The leaves stretch as they open, because they follow the sim's half-width.
6. **Space-Time Car proportions.**
   - The model is squashed to 80 % height.
   - The Launch Coil is lowered to half its height, so it stays under the driver's head in the chase view.
   - The body is narrowed so the stock wheels sit just outside it. The model's own wheel arches are decorative.
   - The stock driver, wheels and steering wheel are kept.
7. **One coil pulse for every Space-Time Car.** The glow material is shared, so two Space-Time Cars on screen pulse together. That only matters in a mirror match.
8. **Stale docs.** These still say the car has no unique mesh: `docs/cutscene-art/STYLE_GUIDE.md:137-139` and `docs/cutscene-art/README.md:49`. `README.md:108` still says "48 non-saucer karts" (from the audit). Neither was changed here.
9. **The wing profile still copies Apex's.** It mounts at x ±0.945, just outside the new body sides (±0.83), and looks attached in the close-up. A car-specific mount could sit tighter.
10. **Browser test state.** The built-in browser's profile for the dev origin `127.0.0.1:5191` now has the story flag `assembled_spacetime_car` set (to open the car in the garage). It is test-only local storage.

## Commits

On `claude/missing-models-3d-assets-6362dd`, after `023b552` (the audit):

1. Sky Lane obstacles and the Space-Time Car, with their Blender sources, scripts, tests, and this report with its screenshots.
