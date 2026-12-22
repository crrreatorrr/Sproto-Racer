# Existing story presentation

Audit of every cutscene, intro, ending, paddock scene, radio beat, finish card, and story interstitial in this repo. Nothing here is wired to a change. Replacement lines are proposals for Ken. The pictures, when they are made, still contain no text.

Checked on `main` at `ae717bd`. The plan drafts (`games/sproto-racer.md`, the quest map, the dialogue draft) describe a game with no campaign. That note is stale. Pull request 42’s campaign is on this branch’s base: paddock scenes, radio, three clock parts, secrets, the Space-Time Car, and a fourth lap.

There is no story illustration. Verdicts below are about the surface that already plays. **EXTEND** means keep the hook and add a still in front of it. **KEEP** means leave the surface as UI or as a sim effect. **REPLACE** is not used on a whole scene, because there is no picture to throw out. Conflicting sentences get a proposed swap and the hook stays.

Shared facts:

- Save key `sproto.racer.progress` (`RECORD_KEY` in `src/hub/config.js`). Story flags live on `story.flags` beside time-trial rows (`src/hub/records.js` `hasStory` / `grantStory`). `pageStory` in `src/story.js` is the only caller.
- Flags only turn on (`src/story-flags.js`). Unknown ids are dropped.
- Overlay: `openStory` and `finish` in `src/main.js` fill `#overlay .panel` through `storyMarkup`. Speaker in Space Mono `#9ff7ff`, line in Barlow Condensed `#f4fff8`, knowledge in italic `#d5ee7a` (`.story-line`, `.story-flash` in `src/style.css`). One **CONTINUE** button. No timer. No skip on the panel. Closing the panel commits the cutscene id.
- Radio: `#radio` in `src/ui.js`, painted by `paintRadio` (`src/main.js`). Dwell 2.15 s, gap 0.4 s (`createRadio` in `src/dialogue.js`). Countdown lines hold about 0.82 s (`showCount` in `src/story.js`). **Skip** calls `pageStory.skip()`. Hidden while a modal is open.
- Spoken lines are already tested against `egregore|maker|printer|robot|upstairs|shadow sproto|client upstairs` (`tests/story.test.js`). None of those words are in the campaign copy. The mismatch that remains is **Switchyard / depot** against the live track name **Switchback Summit**.

**Who is drawn today.** Nobody, in a story picture. The 3D paddock shows whatever kart and driver the garage selected, which can be the player. That preview is not a cutscene. CS-01 is the only new still allowed to show High Sproto. From CS-02 on, the new picture is a rival, Nobu, a kart that is not his, or an object. The player’s grid box is empty track.

## EX-01 — Paddock (C1)

| | |
| --- | --- |
| Name | Paddock |
| Where it plays | Lobby. Not on the first paint of the menu. `presentPaddock` runs from `home()` and from the Set up race button (`src/main.js`). |
| Trigger | `planPaddock` returns `cutscene: 'c1'` while `c1_done` is off (`src/dialogue.js`). |
| Files | `planPaddock`, `C1`, `commitCutscene` in `src/dialogue.js`. `presentPaddock`, `openStory` in `src/main.js`. `pageStory.paddockPlan` / `commit` in `src/story.js`. |
| Art | No picture. A dark panel over the 3D paddock: mint fog `#b8d4d0`, checkered flags `#e76d4d` / `#d7e6a4` with no readable word in the mesh, a kart on the apron, the hub ring off to the side. The panel title is “Paddock”. |
| Duration / skip | Until CONTINUE. Not skippable as a cutscene. Once: CONTINUE grants `visited_paddock` and `c1_done`. |
| Story beat | Nobu says the road is stuck on the same second. High Sproto has started here before. The Pacekeeper calls three laps, six racers, stay on the line. Nobu has checked for cones. They will win. |
| Fit | This is the plan’s paddock intro (§5.1, quest-map `paddock`, dialogue draft C1). The lines match the locked premise: a loop, a faceless rule, a mechanical pet. They do not name a creator and they do not call anyone a robot. |
| Verdict | **EXTEND.** Brief CS-01. Same hook, first still, the only still with High Sproto. He is in the paddock before the first race, which is the exception. |

Lines, kept (no replacement):

- Nobu: “Road's stuck. Same second, over and over.”
- High Sproto: “Feels like I've started here.”
- Nobu: “You have. You just don't get to keep the lap.”
- Pacekeeper: “DEVELOPMENT CIRCUIT. THREE LAPS. SIX RACERS. STAY ON THE LINE.”
- Nobu: “I hate that voice. I checked for cones. You're welcome.”
- High Sproto: “Then we win.”

## EX-02 — Sprotel’s remembered line (C1B)

| | |
| --- | --- |
| Name | Appended to C1 when `sprotel_hint_heard` is set |
| Trigger | Same overlay as EX-01. The flag is in `STORY_FLAGS`. Nothing in `src/` grants it. A hub save could. |
| Art | No picture. One extra paragraph in the same panel. |
| Story beat | “Win the three. Bring back what falls off. Don't ask me what they bolt to.” |
| Fit | Sprotel is a fellow sproto, off-site, not the creator. The line is a hint. Drawing him, or the bar, would leave this game. |
| Verdict | **KEEP** the line on the panel. Do not add a still of Sprotel. CS-01 does not show him. CS-28 stops at the ring. |

## EX-03 — Paddock note and clock-parts chip

| | |
| --- | --- |
| Name | `#paddock-note`, `#clock-parts` |
| Where | Lobby aside, only on the main view when the note or the parts list is visible (`src/race-menus.css`). |
| Trigger | After C1, `planPaddock` returns a Nobu one-liner from how many parts are held, and which secret is still missing. `presentPaddock` writes “Nobu: ” plus the line, and “Clock parts: ” plus names. |
| Art | Small text on `#10191cee`. Not a scene. |
| Duration | Stays until the next visit changes it. Replayable as a status line. |
| Fit | The one-liners match Nobu. One of them still says “siding” for a tag that the code placed on Eagle Traverse. |
| Verdict | **KEEP** as UI. No still on the chip. The siding sentence gets a proposal. The still for the tag is CS-20. |

**Proposed text replacement**

| Current | Replacement | Reason |
| --- | --- | --- |
| Siding still has a tag. Smells like the ocean. | Traverse still has a tag. Smells like the ocean. | `SECRET_VOLUMES` puts `freight_tag` on track03 sector 9, Eagle Traverse. The comment in that array says the old Transfer Siding is gone. |

Other notes can stay: “No cones. I checked.”, “Two to go. Don't ask the voice.”, “One more clock to crack.”, the dock and ridge reminders, and “Your other self is waiting in a time trial. Optional. Not a part.”

## EX-04 — Garage blurbs

| | |
| --- | --- |
| Name | `.garage-story` via `pageStory.note` |
| Where | Garage overlay, driver step and car step (`src/garage.js`). |
| Trigger | `garageNote`. Seeing “Faces are paint. Don't get lost in one.” grants `garage_faces` (`src/story.js` `sawGarageNote`). The Space-Time row is locked with the blurb “Win the three clocks” until `assembled_spacetime_car`. |
| Art | The 3D preview of the selected kart and driver. That preview can be the player. It is the garage, not a story still. |
| Fit | “Faces are paint” is the plan’s point that the four drivers are costumes. The radio speaker stays High Sproto either way. It does not call a sproto a robot. “Win the three clocks” matches Ken’s goal. |
| Verdict | **KEEP.** Do not add a garage portrait of the Sproto driver. CS-22 is the assembly, with Rook and Nobu, and the shell’s seat empty. |

## EX-05 — Garage (C9)

| | |
| --- | --- |
| Name | Garage |
| Where | Same overlay as C1, when the player next hits Set up race or returns home. |
| Trigger | `partsHeld === 3` and not `assembled_spacetime_car`. The three flags are `has_launch_coil`, `has_ridge_chronometer`, `has_yard_coupling`. |
| Files | `C9` in `src/dialogue.js`. On CONTINUE, `presentPaddock` grants the cutscene, calls `garage.chooseCar('spacetime')`, and `paddock.setUnmappedLane(true)`. |
| Art | No picture. Title “Garage”. The paddock behind the panel is the ordinary apron until the lane is switched on after the click. |
| Duration / skip | Until CONTINUE. Once. Grants `assembled_spacetime_car` and `rook_awake`. |
| Story beat | Rook, Nobu, a car that was never listed, the Pacekeeper failing to say GO, an exit. |
| Fit | Plan §5.7 and dialogue draft C9. Lines are clean. The picture must not add High Sproto, who speaks in the panel. Rook leads the still. The seat stays empty because the car is being bolted, not driven. |
| Verdict | **EXTEND.** Brief CS-22. |

## EX-06 — Return to hub (C10)

| | |
| --- | --- |
| Name | Return to hub? |
| Where | `returnToHub` in `src/main.js`, only from the lobby when no modal is open. |
| Trigger | `confirmLeave`: `assembled_spacetime_car` and not `left_via_unmapped_lane`. |
| Art | No picture. Title from `LEAVE_COPY`. Body: “A lane that isn't on the course map feeds the ring. The barman is that way.” Buttons KEEP RACING and RETURN TO HUB. The 3D lane is six emissive slabs `#9ef0e4` (`src/paddock.js`, mesh name `unmapped-lane`), visible once the car exists. The portal ring is lime `#d5ee7a` (`src/hub/portal-mesh.js`). |
| Duration / skip | Stay closes the panel and does not commit. Leave grants `left_via_unmapped_lane` and exits. Once. |
| Fit | Plan §5.8 and C10. The barman is Sprotel, not a creator. The picture stops at Nobu, the lane, and the ring. |
| Verdict | **EXTEND.** Briefs CS-27 and CS-28. Nobu leads the first. The ring leads the second. No face in the salt light. |

## EX-07 — Campaign radio

| | |
| --- | --- |
| Name | Race radio |
| Where | In a race, `#radio`, top center. Not on the menu. |
| Trigger | `pageStory.beginRace` → `planStart`. Each frame `pageStory.frame` → `planObserve` and the countdown. `paintRadio` shows `speaker` and `text`. |
| Files | `src/story.js`, `src/dialogue.js` (`planStart`, `planGo`, `countLine`, `planObserve`, `sectorLine`, `secretScript`). Skip button `#radio-skip`. |
| Art | A translucent plate `#122429`, cyan edge `#7ef0e4`. No portrait. |
| Duration / skip | 2.15 s per line, Skip advances. Countdown overrides the queue for about 0.82 s. Lines with ids starting `door`, `bridge`, `c4`, `c6`, `c8`, or `p5` interrupt. |
| Once vs replay | Grid packs set `grid_track01` / `02` / `03` and then repeat only the Pacekeeper line. Wake beats set `rook_stirs`, `pip_awake`, `miso_awake`, `awakened_pack`, `r4_grid` and do not repeat. Sector barks set `said_t0X_*`. |
| Story beat | The whole mid-race campaign: lights, laps, the dock, the bridge, the ridge, the summit, secrets, rival taunts, the ghost, the sputter before the first Space-Time start. |
| Fit | Cadence matches the plan (one short line). Most lines match the waking arc. The track-03 pack still uses the plan’s yard names. See the proposal. “Rival gremlins” is the mode blurb in `src/ui.js`, not a radio line. It names the blob drivers. No swap. |
| Verdict | **EXTEND** the channel with stills CS-02 through CS-14, CS-16, CS-17, CS-19, CS-20, CS-23, CS-25. Do not replace the radio with a picture. The picture plays once, then the line. |

**Proposed text replacement**

The live circuit is Switchback Summit: Trailhead Grid through Ranger Station Finish (`src/sim/track-core.js`, track03). The plan’s Switchyard GP is not in the track list. These lines still say the old place. The part id `yard_coupling` stays. In-game object names are not renamed. Only the place-words that now point at the wrong scenery should change.

| Id | Current | Replacement | Reason |
| --- | --- | --- | --- |
| `g-t03-pk` (before the part) | SWITCHYARD. PACK RULES. NO EARLY EXITS. | SWITCHBACK SUMMIT. PACK RULES. NO EARLY EXITS. | The selector, the music, and the spline all say Switchback Summit. |
| `g-t03-pk` (after the part) | SWITCHYARD. PACK RULES. DO NOT ASSEMBLE. | SWITCHBACK SUMMIT. PACK RULES. DO NOT ASSEMBLE. | Same call, after the coupling exists. |
| `g-t03-rook` | Depot's not a finish. Not really. | Station's not a finish. Not really. | Sector 12 is Ranger Station Finish. |
| `s-depot` | Depot's not a finish. Not really. | The station's not a finish. Not really. | Same sector, mid-race, flag `said_t03_depot`. |
| `s-freight` | Don't treat freight like scenery. | Don't treat the pines like scenery. | Sector 0 is Trailhead Grid, pines and granite, not a freight grid. |
| `tt-t03` | A yard built for a pack. A memory running it alone. | A summit built for a pack. A memory running it alone. | Time-trial intro on track03. |
| `c7-rook2` | Coupling's under the depot. Bolt it and the clock lets go. | Coupling's under the station. Bolt it and the clock lets go. | Said on the finish panel, not the radio, but it is the same wrong building. Listed here so the set is one list. |

Lines that can stay, even on track 03: “Then why does it say finish?”, “Hairpin's a trap. Good.”, “Those weave gates look like cones.”, “HOLD YOUR LINE.” The hairpin and the gates are still in the sector list (Granite Hairpin, Avalanche Gates).

## EX-08 — Finish panel

| | |
| --- | --- |
| Name | Race complete / Time trial complete |
| Where | Full-screen `#overlay` at the end of a run. `finish` in `src/main.js` calls `pageStory.finishRace`. |
| Trigger | The sim reaches `track.length * laps` (`src/sim/world.js`). Quick Race place comes from `view.position`. |
| Art | Course photo behind a timing card when the overlay is in the timing style; the story block is `.story-panel` under the place and the time. No character art. |
| Duration / skip | Until the player picks Race again, Return to paddock, or Return to hub. The grants happen when the panel opens, not when it closes. |
| What it grants | 1st, Quick Race, track01: `won_track01`, `has_launch_coil`, `c2_done`. Track02: `won_track02`, `has_ridge_chronometer`. Track03: `won_track03`, `has_yard_coupling`, and `rook_awake` if the other two parts already exist. A loss before `c2_done` grants only `c2_done`. Time Trial never grants a clock part. Beating the ghost sets `beat_ghost_track01/02/03`. All three set `has_loop_ghost_frame`. |
| Fit | Plan §5.6. The knowledge flashes are the right lessons. `yard_partial` still says “depot clock”. |
| Verdict | **EXTEND** with CS-15, CS-18, CS-21, CS-24. The results card stays. The still is in front of it, once. |

**Proposed text replacement**

| Current | Replacement | Reason |
| --- | --- | --- |
| A coupling came off the depot clock. It wants the other parts before it will say what it opens. | A coupling came off the station clock. It wants the other parts before it will say what it opens. | Shown when track03 is won before the other two parts (`FLASH.yard_partial`). The building on that finish is the ranger station. |

Flashes that stay: the Launch Coil (“Every GO is a reset”), the Ridge Chronometer, the full Yard Coupling (“The three tracks share one clock”), the dock ticket, the survey plate, the freight tag, and the Loop Ghost Frame. “I feel… borrowed” on the frame beat is the locked line. It is a mind that does not belong to the program. No swap.

## EX-09 — Countdown and the GO bug

| | |
| --- | --- |
| Name | Pacekeeper count, plus `#announce` |
| Where | Radio for THREE / TWO / ONE. `#announce` shows GO! for the first 0.7 s, and FINAL LAP in `#ffd34a` for about 2.4 s. |
| Trigger | `countLine`. On the first Space-Time start the count breaks: “DEV— DEVELOPMENT—”, “ …GO—”, “ …”. `planGo` can add “Again.” after a win. |
| Art | Huge italic display type. Not a scene. |
| Fit | The count is the Voice. The broken count is the plan’s failed start (P1). The still is the lights, not a redraw of the type. |
| Verdict | **KEEP** the HUD type. **EXTEND** the moment with CS-25 (dead lights, empty sixth box). Do not draw the Space-Time Car in that box. |

## EX-10 — Time-trial ghost

| | |
| --- | --- |
| Name | Ghost kart |
| Where | In a Time Trial, once a personal best exists. Also a parked echo when the paddock previews `spacetime`. |
| Files | `src/main.js` builds `ghostPaint` `#9ef2e4`, opacity 0.28, `MeshBasicMaterial`, `depthWrite: false`. The mesh is the record’s car and driver. `src/paddock.js` does the same for the echo. Ghosts do not cast shadows (`src/circuit-lighting.js`). |
| Art | A teal, barely-there copy of whoever set the time, including the driver’s face and cap. |
| Fit | The story wants “yesterday’s you”. The player rule forbids drawing that face in a story still, because the player can be any driver. The sim can keep copying the record. The new picture cannot. |
| Verdict | **KEEP** the sim ghost. It is a race effect, not a card. **EXTEND** the first sight of it with CS-14: an empty teal shell, no driver. No text proposal. Nobu’s “That’s you. Yesterday’s you.” stays on the radio. |

## EX-11 — Unmapped lane mesh

| | |
| --- | --- |
| Name | `unmapped-lane` |
| Where | Paddock, in front of the apron, hidden until `setUnmappedLane(true)`. |
| Art | Six small slabs, `#9ef0e4`, emissive `#14584e`, running toward the portal. Easy to miss at paddock scale. |
| Fit | The plan’s “lane that is not on any course map”. The mesh is the right idea and the right color. It is not yet a readable picture. |
| Verdict | **KEEP** the mesh. CS-27 is the readable still. Do not replace the slabs with a new runtime object in this PR. |

## EX-12 — Fourth lap

| | |
| --- | --- |
| Name | Unofficial fourth lap |
| Where | A Quick Race in the Space-Time Car after `p1_done`. `officialLaps` returns 4. The HUD can read `LAP 4 / 3` (`lapReadout`). `src/sim/world.js` `setRaceLaps` accepts 4. |
| Radio | On lap 4, the Pacekeeper says “FIELD RESET.” and Nobu says “It can't get a clean one. Keep going.” Flag `fourth_lap_seen`. |
| Art | The same circuit. The lie is only in the lap plate. |
| Fit | Plan P5. The HUD fraction is the joke and the truth. It is UI, so it may contain the digits. The still may not. |
| Verdict | **KEEP** the HUD. **EXTEND** with CS-26: the gantry does not close, the player’s lane is empty, rivals are still in their lanes. |

## EX-13 — Awakened pack and the other grids

| | |
| --- | --- |
| Name | R1–R5, r4 |
| Where | `dueWake` inside `planStart`, before the per-track grid pack. |
| Art | Radio only. |
| Fit | Rook stirs after the coil, wakes fully when the car is bolted, and says the Voice’s line back as a warning (“You shouldn't be awake. They'll say that.”). Pip wakes after the chronometer and still wants first. Miso wakes after she has been beaten and has noticed the boxes. The pack, once all three are awake, refuses the reset. None of this names a maker. |
| Verdict | **EXTEND** with CS-19 (Rook stirs), CS-22 (Rook bolts; this is also EX-05), CS-16 (Pip), CS-23 (Miso). No separate still for the five-line pack speech. Putting all three in one more portrait would make them lead again. Their lines stay on the radio. |

## EX-14 — Secrets on the road

| | |
| --- | --- |
| Name | Faded Grid Ticket, Survey Plate, Freight Tag |
| Where | `secretHere` during `planObserve`. Not an item box. |
| Volumes | Ticket: track01 sector 11, along 0.84, x −14, reach 2.5 (the left-hand edge only), lap ≥ 3. Plate: track02 sector 0 along 0.62, x 13.5, or sector 10 along 0.78, x 17, both reach 2.5 (the right-hand edge only). Tag: track03 sector 9 (Eagle Traverse), along 0.24, x −13, reach 3 (the left-hand edge only). Test Drive never fires them. |
| Art | No pickup mesh of their own. The radio speaks, and the same sentence can repeat on the finish card as `.story-flash`. |
| Fit | Plan §5.5. The ticket and the plate match the live tracks. The tag’s place moved; the words “this isn’t cargo” still work if the picture is a tag on a mountain traverse, not a loading dock. The flash still says “Freight for Club HPOS10I, Nassau.” That is a place name in a knowledge line, not a caption in the art. No swap. The siding note is the line that should change (EX-03). |
| Verdict | **EXTEND.** CS-08 (the door the ticket is past), CS-17, CS-20. |

## EX-15 — Test Drive warning

| | |
| --- | --- |
| Name | Toy box |
| Trigger | First Test Drive after C1. Nobu: “This one's a toy box. The clock doesn't drop parts in here.” Flag `test_drive_warned`. |
| Verdict | **KEEP.** No still. A picture would make the sandbox look like a campaign beat. The plan says Test Drive grants nothing. |

## EX-16 — Title, menus, gantries

| | |
| --- | --- |
| Name | Front end and trackside type |
| What you see | Title “SPROTO RACING” (`src/ui.js`). Mode card “Three laps against five rival gremlins.” Course photos in `public/circuits/track0N.webp`. In the world, gantries can carry “SPROTO RACING” and the dock stamp (`src/track.js`). |
| Fit | Menu type is the sport. “Gremlins” is the driver shape, reviewed against the robot ban, and kept. Gantries are environmental type. New stills leave boards blank so ChatGPT is not asked to render words. |
| Verdict | **KEEP.** No story still of the title screen. |

## What this audit did not find

- No file under `src/` draws a cutscene image.
- No use of “robot”, “maker”, or “Egregore” in campaign copy. The test would fail if one landed.
- No creator figure, no Printer, no Hatchery room.
- Nobu is never a mesh.
- The player’s own kart is never singled out by a story camera. The chase camera is gameplay. The stills do not copy that view, because an over-the-shoulder shot would be the player.
