# Cutscene artwork briefs — Sproto Racer

Artwork planning only. No gameplay code, no dialogue wired into the game, no captions inside pictures. Ken generates the stills in ChatGPT from these prompts. A later change can show them. This pull request does not.

This game is Act 3 of the saga, *Pieces of the escape*. The job Ken locked is to win each race and build the Space-Time Car. The index still sorts stills by the four saga themes, because a circuit can wake a mind, lie about the sport, hand over a part, and then fail to call the start. Later games own the real portal and the creator. Nothing here names or draws that.

## What this folder is

| File | Job |
| --- | --- |
| [STYLE_GUIDE.md](STYLE_GUIDE.md) | Measured look, palette, sheets, the style anchor |
| [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md) | Every story surface the game already plays, with KEEP / RE-ART / EXTEND / REPLACE, and a proposed line only where shipped text fights the live track or the story |
| [CUTSCENE_INDEX.md](CUTSCENE_INDEX.md) | The set, by saga act, with the lead, plus which theme each still carries |
| [IMPLEMENTATION_MAP.md](IMPLEMENTATION_MAP.md) | Hook, file, asset path, and whether it extends a surface or is new |
| [cutscenes/](cutscenes/) | One file per act. Every still has a shot, a hook, and a prompt |

`public/cutscenes/` is an empty inbox (`.gitkeep` only). Finished PNG masters go there, named as in each brief. The game’s served images already live under `public/` (`public/circuits/*.webp`, `public/music/`). Nothing in `src/` reads `public/cutscenes/`. Do not hotlink a chat image into the build.

## How to generate

1. Read [STYLE_GUIDE.md](STYLE_GUIDE.md). Generate the sheets first, one chat per sheet: Pip, Miso, Rook, Nobu, Apex, the Space-Time shell, the empty ghost kart, one unnamed gremlin. Generate the High Sproto sheet only for CS-01, and do not attach it to any later chat.
2. New chat per batch of one place (the paddock, Test Track 01, Crestline Ridge, Switchback Summit, the garage, then one extra circuit). Attach only the sheets for whoever is in frame. Paste the style anchor, then **one** scene prompt. Do not paste two scenes into the same message.
3. Ask for a single 16:9 picture, 1920×1080. The race view is the window (`src/main.js` sizes the canvas to `#race-canvas`). 1920×1080 is the master because the chase camera is a widescreen perspective at about 62°.
4. If a banner, a ticket, a plate, a tag, a chronometer, or a gantry comes back with writing, reject it and send the same prompt again with the negative block repeated. Do not paint the letters out by hand in a way that leaves a scar of text.
5. Save the PNG under `public/cutscenes/<id>-<slug>.png`. This PR does not add those PNGs and does not add an image to any screen.

The caption is not part of the picture. Today the line types in `#overlay .panel` (paddock, finish, leave) or in `#radio` at the top of the race (`src/ui.js`, `src/style.css`). Each brief keeps the face and the key prop out of the center card and out of the top-center radio band. Bottom 160 pixels are ground.

## Rules that bind every prompt

- Sprotos are consciousnesses trapped in a digital world. They are not robots. Draw the gremlin drivers already in `src/roster.js`. Nobu is a talking mechanical hound. The drum, the door, the bridge, and the light stack are equipment.
- Do not depict, name, or hint at a creator. No Egregore, no maker, no author at a desk, no face in the sky. Unease is a repeated puddle, a shut dock, three bulbs on a tower, or a horn with no mouth.
- The Voice is the Pacekeeper, unnamed and faceless. It is a sourceless pale ripple `#f4fff8`, or a horn with no grille. It has no body and no mask. It does not recolor anyone’s eyes.
- No text, letters, numbers, captions, bubbles, logos, watermarks, or UI in the picture. The live gantry and the dock stamp have words. The stills do not copy them.
- **No player character, no hero, no protagonist figure in frame.** That line is on every prompt except CS-01. No racer of the player’s, no driver, no hand, no shadow, no silhouette, no reflection, no over-the-shoulder view, and no likeness on a ticket or in a visor. The player’s grid box is empty track. An empty seat is allowed only on a kart that is clearly being built or that is the ghost shell with nobody in it.
- **Exception, before the first race only: CS-01 Same Second.** The first race is the first Quick Race after the paddock scene (`c1` in `planPaddock`). High Sproto may be in that still. No other still may show him. There is no “without the player” alternate. CS-01 is the picture with him. Every other picture is the picture without him.

## Story decisions

The writer drafts were read against an older tree. Where they differ from this repo, the still follows the repo, and the difference is named here.

Checked on `main` at `ae717bd`:

- The campaign is in the game. `src/dialogue.js`, `src/story.js`, and `src/story-flags.js` already speak the paddock scene, the radio, the three clock parts, the secrets, the garage assembly, the fourth lap, and the lane off the map. The plan’s “nothing is implemented” note is stale. The stills extend these hooks. They do not add a second story.
- There is no illustrated cutscene and no story-art folder. Story is an overlay panel and a radio chip. See [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md).
- Three circuits grant the car: Test Track 01 (Launch Coil), Crestline Ridge (Ridge Chronometer), Switchback Summit (Yard Coupling). The plan called the third track Switchyard GP, a freight yard. The live name is Switchback Summit, a granite and pine road (`src/sim/track-core.js`). Spoken lines still say SWITCHYARD and “depot”. The pictures use the mountain. The part keeps the id `yard_coupling`. Proposed line swaps are in the audit. This PR does not edit them.
- The Freight Tag volume is on Eagle Traverse, sector 9 of track 03, not Transfer Siding. A comment in `SECRET_VOLUMES` says so. The still stands on that traverse.
- Nine circuits exist. Tracks 04–09 (Crown & Cloister, Selene Station, Neon Grid, Breakwater Sound, Ceiba Run, Seven Wonders Rally) are playable and grant nothing. CS-29 through CS-34 are place stills only. `gridPack` in `src/dialogue.js` only special-cases track01 and track02. Every other id, including those six and the summit, currently gets the summit lines. The summit stills follow the mountain. The extra-circuit stills do not reuse the SWITCHYARD sentence.
- The Space-Time Car is roster id `spacetime`, paint `#7ef0e4`, locked until `assembled_spacetime_car` (`src/garage.js`). It uses the generic stock shell. It is drawn once, in the garage, with an empty seat, while Rook and Nobu bolt it. It is not drawn on a starting grid. That grid slot is the player’s.
- Nobu has no mesh. The pictures use the mechanical hound described in the style guide.
- `sprotel_hint_heard` is a flag and a remembered line. Nothing in `src/` grants it. Sprotel is not drawn. CS-28 stops at the portal ring and a salt-colored far side.
- The live time-trial ghost copies the player’s driver. CS-14 does not. The seat is empty. The teal is `#9ef2e4` at low opacity, which is the live material.
- Spoken lines already avoid “robot”, “maker”, and “Egregore” (`tests/story.test.js`). The mode blurb “rival gremlins” stays: it names the blob drivers. No replacement.
- High Sproto is the speaker in the radio even when the garage face is Pip, Miso, or Rook (`tests/story.test.js`). That is why he cannot be drawn after CS-01. The face on the grid is a costume.

## Theme coverage

A loop is a lap, a puddle that repeats, three bulbs, a door that waits. Waking is a rival whose eyes clear, or a part that remembers the lights. The Voice is a horn or a ripple. A knowledge object is a blank coil, plate, tag, or disc. The local exit is a teal lane that is not on the course map. The real world and the creator are not in this set.

| Id | Lead | Waking | Loop | Voice | Knowledge | Wall / exit | Printer, Hatchery, or hollow echo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CS-01 | High Sproto | the start feels used | the same second | a horn, no mouth | | the ring is behind him | |
| CS-02 | the start lights | | five karts, one empty box | the stack | | | |
| CS-03 | the puddles | | the same splash | | | | |
| CS-04 | the rolling drum | | a machine in the line, every lap | | | | the drum is equipment |
| CS-05 | the spiral | | a climb built to repeat | | | | |
| CS-06 | the drop edge | | put back on the line | a ripple over the gap | | off the road is not out | |
| CS-07 | the lap tower | | three bulbs, then dark | the horn | | | |
| CS-08 | the dock door | | shut for two laps | | a blank ticket past the slab | the door is an exit they time | |
| CS-09 | the bridge | | the road can be rewritten mid-lap | | | | |
| CS-10 | the blind crest | | | | | the horizon is a wall | |
| CS-11 | Miso | | the chests keep her busy | | a toy chest, not lore | | |
| CS-12 | the avalanche gates | | the legal line is fenced | | | | |
| CS-13 | the ranger station | | a finish that is a building | | | the station is not an exit | |
| CS-14 | the Grid Ghost | | a lap the reset kept | the horn calls it illegal | an empty teal seat | | no face in the seat; not a hollow person |
| CS-15 | the Launch Coil | the lights have a memory | every GO | | the coil | | |
| CS-16 | Pip | he remembers the lights | he still wants the lap | | | | |
| CS-17 | the Survey Plate | | | | a blank plate | the ridge was measured as a wall | |
| CS-18 | the Ridge Chronometer | time can be stolen back | | | a disc with no numerals | | |
| CS-19 | Rook | the warning is not new | | a ripple, he does not answer it | | | |
| CS-20 | the Freight Tag | | | | a blank tag, salt on the wind | a way out was shipped, not cargo | |
| CS-21 | the Yard Coupling | | three roads, one clock | | the collar | | |
| CS-22 | Rook | | | the horn fails | three parts, one unlisted shell | the seat is empty because it is being bolted | the teal echo is paint, not a person |
| CS-23 | Miso | she is awake while she throws | | | the chest is still a toy | | |
| CS-24 | the Loop Ghost Frame | the afterimage is memory | three faint loops | | a blank frame, no portrait | | |
| CS-25 | the dead lights | | the count will not finish | the horn breaks | | | |
| CS-26 | the open finish | | a fourth lap the tower cannot name | | | the gantry does not close | |
| CS-27 | Nobu | he already knows a door | | | | a lane that is not on the map | he is a machine; the lane is not |
| CS-28 | the hub ring | | | the ripple cannot cross the ring | | salt light, nobody in it | |
| CS-29 | the gargoyle | | a gate that opens on a later lap | | | | |
| CS-30 | the airlock | | quarantine is another shut door | | | | a visor on a rack, empty, not a mind |
| CS-31 | the blank billboard | | the same boulevard | | a sign with nothing on it | | |
| CS-32 | the empty berth | | the tide comes back | | | a pier, not a door | |
| CS-33 | the research camp | | the facility followed the trees | | | | tents, not a hatchery |
| CS-34 | the stone wall | | the road turns back | | | a wall that is still a circuit | |

Counts: Act 1, 6. Act 2, 14. Act 3, 10. Act 4, 4. 34 stills. 17 must, 12 should, 5 nice. All of them are new pictures. Several extend a panel or a radio beat. None replace a picture, because the game has no story pictures. CS-29 through CS-34 do not grant a part.

Player in frame: **CS-01 only.**

## Leads

One lead each, except pairs tied to one beat: Miso before and after the boxes (CS-11, CS-23), Rook from the first stir to the bolt (CS-19, CS-22), the start lights alive and then dead (CS-02, CS-25), and the lap tower before and after it fails to close (CS-07, CS-26). Pip leads only CS-16. Nobu leads only CS-27. High Sproto leads only CS-01. The Pacekeeper is never a person and is never the lead. A horn or a ripple may sit in another still as weather.
