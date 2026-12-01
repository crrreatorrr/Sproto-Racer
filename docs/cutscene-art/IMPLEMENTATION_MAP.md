# Implementation map

Nothing in this table is wired. Paths are where a later change would point. The hooks already run. A still would play once, in front of the panel or the radio, and then the existing line would show. This PR does not add that player.

**CS-01** is the only pre-first-race still and may show High Sproto. Every other row is rivals, Nobu, karts that are not the player’s, and objects. No player figure. The player’s grid slot is empty track.

Save: `sproto.racer.progress` (`RECORD_KEY` in `src/hub/config.js`). Flags: `pageRecords.hasStory` / `grantStory` (`src/hub/records.js`). Campaign: `pageStory` in `src/story.js`, copy in `src/dialogue.js`.

Shared functions, already in the game:

- Paddock panel: `presentPaddock`, `openStory`, `storyMarkup` in `src/main.js`.
- Leave: `returnToHub`.
- Finish: `finish` → `pageStory.finishRace`.
- Radio: `pageStory.beginRace`, `frame`, `skip`; DOM `#radio` from `mountUI` in `src/ui.js`; `paintRadio` in `src/main.js`.
- Laps: `officialLaps` / `lapReadout` in `src/dialogue.js`; `setRaceLaps` in `src/sim/world.js`.

“New” means there is no story beat on that circuit yet, so the still would need a one-time flag beside the others. “Extend” means the brief is a picture for a beat that already speaks. Do not register a second cutscene on an extend hook.

Masters live in `public/cutscenes/` under the filenames in each brief. The game will not see them. There is no image loader for story art.

| ID | Kind | Trigger | Hook | Asset | Beside |
| --- | --- | --- | --- | --- | --- |
| CS-01 | Extend EX-01 | `!c1_done` | `presentPaddock` → `planPaddock` → `openStory('Paddock')` | `public/cutscenes/cs-01-same-second.png` | `C1` lines |
| CS-02 | Extend EX-07 | First Quick Race, track01, countdown | `beginRace` → `countLine` | `public/cutscenes/cs-02-empty-box.png` | `g-t01-pk` |
| CS-03 | New picture, same race | First wet sector on track01 | `planObserve` lap/sector | `public/cutscenes/cs-03-same-puddle.png` | No new line |
| CS-04 | Extend EX-07 | track01 sector 2, `!said_t01_drum` | `sectorLine` | `public/cutscenes/cs-04-drum.png` | `s-drum` |
| CS-05 | Extend EX-07 | track01 sector 3, `!said_t01_spiral` | `sectorLine` | `public/cutscenes/cs-05-spiral.png` | `s-spiral` |
| CS-06 | Extend EX-07 | First off-track rescue | `planObserve` off-track | `public/cutscenes/cs-06-put-back.png` | `off_course_heard` lines |
| CS-07 | Extend EX-07 | Lap becomes 3 in a Quick Race | `planObserve` lap change | `public/cutscenes/cs-07-three-bulbs.png` | `lap3-pk` |
| CS-08 | Extend EX-07 | track01 door, laps 1–2 and lap 3 | `planObserve` door | `public/cutscenes/cs-08-door-shut.png`, `cs-08-door-open.png` | `door_closed_hit`, `door_open_seen` |
| CS-09 | Extend EX-07 | Bridge timer starts | `planObserve` bridge | `public/cutscenes/cs-09-bridge.png` | `bridge_used` |
| CS-10 | Extend EX-07 | track02 sector 3 | `sectorLine` | `public/cutscenes/cs-10-crest.png` | `s-crest` |
| CS-11 | Extend EX-07 | Item chest, Miso in the field, `!miso_awake` | Radio, before `r3` | `public/cutscenes/cs-11-boxes.png` | Miso toy barks |
| CS-12 | Extend EX-07 | track03 sector 5 | `sectorLine` | `public/cutscenes/cs-12-gates.png` | `s-cones` |
| CS-13 | Extend EX-07 | track03 sector 11, `!has_yard_coupling` | `sectorLine` | `public/cutscenes/cs-13-station.png` | `s-depot` |
| CS-14 | Extend EX-10 | Time Trial, ghost exists, `!ghost_intro` | `planStart` trial branch | `public/cutscenes/cs-14-empty-seat.png` | `tt-nobu` |
| CS-15 | Extend EX-08 | Quick Race, track01, place 1, `!has_launch_coil` | `finish` → `planFinish` | `public/cutscenes/cs-15-coil.png` | `c3-*`, `FLASH.launch_coil` |
| CS-16 | Extend EX-07 | Next Quick Race grid with Pip after the chronometer | `dueWake` `r2` | `public/cutscenes/cs-16-pip.png` | `r2-a` |
| CS-17 | Extend EX-14 | `secretHere` survey plate | `planObserve` | `public/cutscenes/cs-17-plate.png` | `c6-*` |
| CS-18 | Extend EX-08 | Quick Race, track02, place 1 | `planFinish` | `public/cutscenes/cs-18-chronometer.png` | `c5-*` |
| CS-19 | Extend EX-13 | Next grid with Rook after the coil | `dueWake` `r1` | `public/cutscenes/cs-19-rook.png` | `r1-a` |
| CS-20 | Extend EX-14 | `secretHere` freight tag, sector 9 | `planObserve` | `public/cutscenes/cs-20-tag.png` | `c8-*` |
| CS-21 | Extend EX-08 | Quick Race, track03, place 1 | `planFinish` | `public/cutscenes/cs-21-coupling.png` | `c7-*` |
| CS-22 | Extend EX-05 | Three parts, `!assembled_spacetime_car` | `presentPaddock` → `c9` | `public/cutscenes/cs-22-shell.png` | `C9` |
| CS-23 | Extend EX-13 | `dueWake` `r3` | `planStart` | `public/cutscenes/cs-23-miso.png` | `r3-a` |
| CS-24 | Extend EX-08 | All three `beat_ghost_track*` | `planFinish` trial branch | `public/cutscenes/cs-24-frame.png` | `g5-*`, `FLASH.loop_ghost_frame` |
| CS-25 | Extend EX-09 | First Quick Race in `spacetime` after assembly | `countLine` / `planGo` sputter | `public/cutscenes/cs-25-dead-lights.png` | `p1-count-*` |
| CS-26 | Extend EX-12 | Lap 4, `spacetime` | `planObserve` | `public/cutscenes/cs-26-fourth.png` | `p5` lines |
| CS-27 | Extend EX-06 | `confirmLeave` | `returnToHub` → `openStory` | `public/cutscenes/cs-27-lane.png` | `LEAVE_COPY`, `C10` |
| CS-28 | Extend EX-06 | Same leave, second still | same | `public/cutscenes/cs-28-ring.png` | Nobu’s portal line |
| CS-29 | New | First Quick Race grid on track04 | New flag, `planStart` default branch | `public/cutscenes/cs-29-gargoyle.png` | No grant |
| CS-30 | New | First grid on track05 | same | `public/cutscenes/cs-30-airlock.png` | No grant |
| CS-31 | New | First grid on track06 | same | `public/cutscenes/cs-31-billboard.png` | No grant |
| CS-32 | New | First grid on track07 | same | `public/cutscenes/cs-32-berth.png` | No grant |
| CS-33 | New | First grid on track08 | same | `public/cutscenes/cs-33-camp.png` | No grant |
| CS-34 | New | First grid on track09 | same | `public/cutscenes/cs-34-wall.png` | No grant |

Neighbouring dialogue is the line already in `src/dialogue.js`, quoted in [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md). Tracks 04–09 have no campaign strings. Their stills do not invent a part.

Order on track 03, if someone wins the summit first: `planFinish` uses `FLASH.yard_partial` until the other two parts exist. CS-21 still shows the coupling under the station. The full sentence waits. That is the live branch (`full` vs partial in `planFinish`).
