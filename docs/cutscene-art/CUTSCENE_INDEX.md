# Cutscene index

34 stills. All of them are new pictures. The game has panels and a radio, and no story art. Acts are the saga’s themes inside this circuit. The circuit itself is Act 3 of the saga. Later games own the real portal and the creator. Theme coverage is in [README.md](README.md).

Priority: **must** is the spine (the paddock, the three wins, the three secrets that teach, the ghost, the build, the failed start, the fourth lap, the lane). **should** is the set a full pass wants. **nice** is a strong beat that can wait.

**Before the first race:** CS-01 only. The first race is the first Quick Race after `c1` (`planPaddock` in `src/dialogue.js`, opened by `presentPaddock` in `src/main.js`). High Sproto may be in CS-01. Every other row is a rival, Nobu, a kart that is not his, or an object. No player, no hand, no shadow, no silhouette.

| ID | Player in frame |
| --- | --- |
| CS-01 | yes, High Sproto, before the first race |
| CS-02 through CS-34 | no |

**Leads.** One lead each, except pairs the plan ties to one beat: Miso before and after the boxes (CS-11, CS-23), Rook from the stir to the bolt (CS-19, CS-22), the start lights alive and then dead (CS-02, CS-25), and the lap tower before and after it fails to close (CS-07, CS-26). Pip leads only CS-16. Nobu leads only CS-27. The empty teal kart is an object, not a portrait of the player.

| ID | Title | Act | Lead | Where | Trigger | Priority | Hook |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CS-01 | Same Second | 1 Waking | High Sproto | Paddock | `!c1_done`, `presentPaddock` | must | EXTEND EX-01. Player allowed |
| CS-02 | Empty Box | 1 Waking | the start lights | Test Track 01 grid | First Quick Race countdown | must | EXTEND EX-07 |
| CS-03 | Same Puddle | 1 Waking | the puddles | Test Track 01, wet straight | First time on the wet sectors | should | NEW, beside the lap |
| CS-04 | In the Line | 1 Waking | the rolling drum | Rolling Drum Floor | `said_t01_drum` | should | EXTEND EX-07 |
| CS-05 | Built to Repeat | 1 Waking | the spiral | Uphill Drift Spiral | `said_t01_spiral` | should | EXTEND EX-07 |
| CS-06 | Put Back | 1 Waking | the drop edge | Open edge, Test Track 01 | `off_course_heard` | nice | EXTEND EX-07 |
| CS-07 | Three, Then Dark | 2 The lies | the lap tower | Any campaign finish gantry | Lap 3 radio, `FINAL LAP. THEN RESET.` | must | EXTEND EX-07 |
| CS-08 | Not a Finish | 2 The lies | the dock door | Loading Dock Finish | Door shut, then lap 3 | must | EXTEND EX-07 |
| CS-09 | While It Runs | 2 The lies | the bridge | Switch Bridge | `bridge_used` | should | EXTEND EX-07 |
| CS-10 | Painted On | 2 The lies | the blind crest | Crestline, Blind Crest | `said_t02_crest` | must | EXTEND EX-07 |
| CS-11 | Keeping Her Busy | 2 The lies | Miso | Any Quick Race, item chest | Before `miso_awake` | should | EXTEND EX-07 |
| CS-12 | The Legal Line | 2 The lies | the avalanche gates | Switchback Summit, sector 5 | `said_t03_gates` | should | EXTEND EX-07 |
| CS-13 | A Station | 2 The lies | the ranger station | Ranger Station Finish | `said_t03_depot` | should | EXTEND EX-07 |
| CS-14 | Empty Seat | 2 The lies | the Grid Ghost | Time Trial, any campaign track | `ghost_intro` | must | EXTEND EX-10 |
| CS-15 | Every GO | 3 Escape pieces | the Launch Coil | Test Track 01 finish | Quick Race 1st, `has_launch_coil` | must | EXTEND EX-08 |
| CS-16 | For This Lap | 3 Escape pieces | Pip | Next grid after Crestline | `pip_awake` | must | EXTEND EX-07 |
| CS-17 | No Further | 3 Escape pieces | the Survey Plate | Crestline, Survey Grid or Jump Calibration | `found_survey_plate` | must | EXTEND EX-07 |
| CS-18 | Ticking Backward | 3 Escape pieces | the Ridge Chronometer | Crestline finish | Quick Race 1st, `has_ridge_chronometer` | must | EXTEND EX-08 |
| CS-19 | Not New | 3 Escape pieces | Rook | Next grid after the coil | `rook_stirs` | must | EXTEND EX-07 |
| CS-20 | Salt on the Wind | 3 Escape pieces | the Freight Tag | Eagle Traverse | `found_freight_tag` | must | EXTEND EX-07 |
| CS-21 | One Clock | 3 Escape pieces | the Yard Coupling | Ranger station porch | Quick Race 1st on the summit | must | EXTEND EX-08 |
| CS-22 | Never Listed | 3 Escape pieces | Rook | Paddock garage | Three parts, `c9` | must | EXTEND EX-05 |
| CS-23 | Awake When I Throw | 3 Escape pieces | Miso | Next grid after she notices | `miso_awake` | should | EXTEND EX-07 |
| CS-24 | Not Paint | 3 Escape pieces | the Loop Ghost Frame | Paddock floor, after three ghosts | `has_loop_ghost_frame` | should | EXTEND EX-08 |
| CS-25 | It Can’t Call It | 4 Breakthrough | the dead lights | Grid, Space-Time Car selected in the garage only | First start, `p1_done` | must | EXTEND EX-07 |
| CS-26 | Keep Going | 4 Breakthrough | the open finish | Past the three-lap line | `fourth_lap_seen` | must | EXTEND EX-12 |
| CS-27 | Honest Today | 4 Breakthrough | Nobu | Paddock, unmapped lane | `c10` / `left_via_unmapped_lane` | must | EXTEND EX-06 |
| CS-28 | That Way | 4 Breakthrough | the hub ring | Paddock portal | Same leave, second still | should | EXTEND EX-06 |
| CS-29 | Opens Late | 2 The lies | the gargoyle | Crown & Cloister | First grid on track04 | nice | NEW |
| CS-30 | Another Shut Door | 2 The lies | the airlock | Selene Station | First grid on track05 | nice | NEW |
| CS-31 | Nothing Written | 2 The lies | the blank billboard | Neon Grid | First grid on track06 | nice | NEW |
| CS-32 | The Berth | 2 The lies | the empty berth | Breakwater Sound | First grid on track07 | nice | NEW |
| CS-33 | The Camp | 2 The lies | the research camp | Ceiba Run | First grid on track08 | should | NEW |
| CS-34 | It Turns Back | 2 The lies | the stone wall | Seven Wonders Rally | First grid on track09 | should | NEW |

Counts: Act 1, 6. Act 2, 14. Act 3, 10. Act 4, 4.

Must: 17. Should: 12. Nice: 5.

CS-29 through CS-34 sit in Act 2 with the other cages. The table is grouped by id. The act column is the sort that matters.

Files: [act-1-waking.md](cutscenes/act-1-waking.md), [act-2-the-lies.md](cutscenes/act-2-the-lies.md), [act-3-escape-pieces.md](cutscenes/act-3-escape-pieces.md), [act-4-breakthrough.md](cutscenes/act-4-breakthrough.md).

Not illustrated, on purpose:

- Title, garage stat bars, minimap, item roulette, boost meter, pause, online test lobby. They stay UI.
- Test Drive as a grant. It warns and gives nothing (`test_drive_warned`). No still, so a practice lap cannot look like a win.
- A portrait of Sprotel, the inside of HUB Bar, the Egregore, a press, a hatchery room. CS-28 stops at the ring and salt light.
- The Space-Time Car on a grid, or any kart in the player’s box, outside the garage shell in CS-22.
- One still per weapon item. The chests in CS-11 are toys.
