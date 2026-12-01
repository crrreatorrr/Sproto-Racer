# Act 1 — Waking up

Inside this circuit, waking is the feeling that the start has happened before. The saga’s Act 1 belongs to Fighter and Arcade. These stills are the first stir on the Development Circuit, before a part comes off the clock.

CS-01 is the only still with High Sproto. It plays before the first race. Every other prompt in this file refuses a player figure.

Shared presentation, unless a still says otherwise: one full-screen 16:9 picture, once, then the existing panel or radio. CONTINUE on a panel. Skip on the radio. Bottom 160 pixels are ground. The face sits in the left or right third so the center card can cover sky.

---

## CS-01 — Same Second

**Act 1. Must. Extends EX-01.**

**Player in frame: yes. This is the only still where that is allowed.**

**Lead: High Sproto.**

**Story beat.** He comes through the paddock already wearing the race cap. The road is stuck on the same second. Plan: story draft §5.1, dialogue draft C1, quest-map `paddock`. Nobu is the mechanical pet. The Pacekeeper is a horn, not a person.

**Where it is implemented.**

- Point in the game: the lobby, over the 3D paddock, before any race on this save.
- Trigger: `c1_done` is off. `presentPaddock` (`src/main.js`) calls `pageStory.paddockPlan()` → `planPaddock` (`src/dialogue.js`). It does not run on the first paint of the menu. It runs when Set up race is pressed, and when `home()` returns from a race. If the player only opens the garage, this still waits.
- Hook: `openStory('Paddock', lines)`. On CONTINUE, `pageStory.commit('c1')` grants `visited_paddock` and `c1_done` (`commitCutscene`).
- Before: the paddock apron, the selected kart, the portal ring. After: the circuit select, still in the lobby. The first Quick Race is later.
- Presentation: one full-screen still, then the existing text panel. Not a pan. Not a comic.
- Duration / skip: until CONTINUE. No skip control on this panel.
- Once. Later visits get the Nobu chip (EX-03), not this still.
- Later text sits in `#overlay .panel`, centered. Keep High Sproto and Nobu on the left. The right third can be the blank banner and the horn.
- Reuse of the C1 hook. New picture.

**Image spec.** `public/cutscenes/cs-01-same-second.png`. 16:9, 1920×1080. Nothing in `src/` loads it.

**Motif.** A start that has been used. The banner is already up, and it has no words. A horn on a mast has no mouth. The hub ring glows and is not the subject.

**Shot.** Paddock, late morning, sky `#b8d4d0`, fog `#cee0d5`, mountains `#77958c`. High Sproto stands on the apron left of center, small beside the Apex: skin `#a9c989`, suit `#354448`, cream cap `#f7eaca` with one stripe `#f7663f`, huge white eyes, mouth closed. Nobu, a mechanical hound of pale wood `#d5dde6` and iron joints, shoulder about 0.6 m, sniffs the Apex’s front tire. The Apex is `#f65a32` and `#fff1c9`, empty of a second driver. A blank checkered banner hangs, flags `#e76d4d` and `#d7e6a4`, no letters. A metal horn on a pole, no grille, with a thin ripple `#f4fff8` that has no source. The lime portal ring is small in the right background. No second person.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

High Sproto, when in frame: green-grey skin #a9c989, dark suit #354448, cream cap #f7eaca with one orange stripe #f7663f, huge white eyes, small dark mouth. Nobu beside him is a mechanical hound of pale wood #d5dde6 and iron joints, not a gremlin.

Scene: the paddock before the first race. High Sproto stands left of center beside an orange Apex kart #f65a32 with cream trim #fff1c9. A small mechanical hound, Nobu, sniffs the front tire. A blank racing banner hangs. A horn on a mast has no mouth, and a pale ripple hangs in the air with no source. A lime portal ring is far behind them. Mouths closed. Motif: this start has been taken before.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. High Sproto may be in frame, and only him. No second hero. Nobu is a mechanical hound, not a person. The Voice has no mouth and no mask. Banners are blank.

**Continuity.** He does not appear again. Nobu’s only lead still is CS-27, at the lane. The Apex in later stills, if any, is a rival’s or is empty.

---

## CS-02 — Empty Box

**Act 1. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: the start lights.**

**Story beat.** The first official grid. Six boxes, five karts, the sixth bare. Plan: §5.2 Test Track 01, “I’ve seen these lights.” The lights are the Voice’s instrument. They are not a face.

**Where it is implemented.**

- Point: race start, Test Track 01, Quick Race, the countdown.
- Trigger: `pageStory.beginRace` while `grid_track01` is off, then `countLine` for 3, 2, 1 (`src/story.js`, `src/dialogue.js`). The player’s seat is actor 0 and starts last. The still does not show that seat occupied.
- Hook: show the still once on that first countdown, then the radio line “TEST TRACK ZERO ONE. LIGHTS LIVE.”
- Before: the loading of the circuit. After: the radio, then GO! on `#announce`. The race is not this picture.
- Presentation: one still, full screen, about two seconds, Skip, then the radio. Not a replay on later grids.
- Once, with `grid_track01`.
- Later text is the radio at top center. The light stack is left of center. Bottom 160 pixels are the empty box.
- New picture on the existing countdown.

**Image spec.** `public/cutscenes/cs-02-empty-box.png`. 16:9, 1920×1080.

**Motif.** A stack of lights that has fired too many times, and one grid box with no kart. Five rival karts are present. None of them is in the near box.

**Shot.** Mint fog `#b9d7d7`, warm sun `#ffddb0`, greenbelt horizon. A gantry of blank milk boards. The light stack is four lamps, the lower two orange `#ff663e`, the upper two lime `#ddff53`, unlit on the top lamp. Five chunky karts sit in the far boxes: Needle `#47a6ca`, Pogo `#efa834`, Gecko `#99c84d`, Relay `#ae81dc`, Geep `#729749`. Drivers are seen from behind, plain caps, not Pip’s goggles, not Miso’s scarf, not Rook’s horns, not a cream stripe. The nearest box, the sixth, is empty asphalt and a white grid stripe. A horn under the gantry has no mouth. No one stands in the empty box.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Test Track 01 starting grid in mint fog #b9d7d7 and warm sun #ffddb0. A light stack, two orange lamps and two lime lamps, hangs over five occupied karts and one empty grid box in the foreground. The empty box is bare asphalt. Drivers are small gremlins seen from behind in plain dark caps, no goggles, no scarf, no horns, no cream stripe. A horn on the gantry has no mouth. Banners are blank. Motif: the lights have fired before, and one slot was left open.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** CS-25 is this stack again, later, with the lamps dead. Do not use the Space-Time paint here.

---

## CS-03 — Same Puddle

**Act 1. Should. New picture beside the first lap.**

**Player in frame: no.**

**Lead: the puddles.**

**Story beat.** The wet straight repeats. Plan: quest-map, the road as a loop you can see. Track 01’s `wet` spans are in `src/sim/track-core.js`. No new line.

**Where it is implemented.**

- Point: first time the pack reaches a wet patch on Test Track 01 (sector data `wet` around the early and late straights).
- Trigger: a new once-flag next to `said_t01_*`, set from `planObserve` when `trackId === 'track01'` and the kart is on a wet span. No grant, no part.
- Hook: `pageStory.frame` already sees the sector. A still would interrupt once, Skip, then the race continues with no new sentence.
- Before: the race. After: the same race.
- Presentation: one still, full screen, short, skippable.
- Once per save.
- No caption. Bottom 160 pixels are wet asphalt. No face needs the center.
- New picture. No existing sentence.

**Image spec.** `public/cutscenes/cs-03-same-puddle.png`. 16:9, 1920×1080.

**Motif.** Three puddles in a row, each holding the same cloud `#fff5e4`. The splash does not change. No driver is reflected as a person. The reflection is only sky and a blank gantry.

**Shot.** Low, near the road. Tarmac `#48535d`, three milk-bright puddles, greenbelt horizon `#d7ecdd`. A rival Geep `#729749` is far ahead, small, driver a plain cap from behind. The near lane is empty. No hands, no shadow of a kart in the foreground.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a wet straight on Test Track 01. Three puddles in a row reflect the same cream cloud #fff5e4 and a blank gantry. Tarmac #48535d, mint fog. One small green kart is far ahead. The near lane is empty asphalt. No reflection of a person. Motif: the same splash, every lap.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The ghost’s teal is not in this puddle. That is CS-14.

---

## CS-04 — In the Line

**Act 1. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: the rolling drum.**

**Story beat.** A machine occupies the racing line on every lap. Plan: quest-map `rollingDrum`. The Pacekeeper calls it in-book. The drum is equipment. It is not a sproto.

**Where it is implemented.**

- Point: Test Track 01, sector 2, Rolling Drum Floor.
- Trigger: `sectorLine` when sector `=== 2` and `said_t01_drum` is off. Line `s-drum`: “HAZARD IN-BOOK. HOLD THE LINE.”
- Hook: `planObserve` → radio. The still plays once before that line.
- Before: the feeder. After: the radio, then the drum is still in the road.
- Presentation: one still. Skip. Once, with the flag.
- Text stays on the radio. The drum is the center-left mass. Bottom 160 pixels are the bypass, empty.
- Existing hook.

**Image spec.** `public/cutscenes/cs-04-drum.png`. 16:9, 1920×1080.

**Motif.** A striped drum in the lane, too large to be scenery, with nobody driving it. The campus is a lab.

**Shot.** The drum is a faceted cylinder, hazard orange `#ff663e` and milk `#f1f1da`, sitting in the racing line. Steel supports `#7b9a96`. The near lane splits around it and is empty. A rival kart is tiny beyond the drum. No pit crew. A horn is not needed. No face on the drum.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Rolling Drum Floor on Test Track 01, mint fog. A huge faceted drum, orange #ff663e and cream #f1f1da, sits in the racing line with no driver and no face. The near lane around it is empty. A tiny rival kart is beyond it. Motif: the road is a machine.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The dock door is CS-08. Do not put the door in this frame.

---

## CS-05 — Built to Repeat

**Act 1. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: the spiral.**

**Story beat.** The uphill drift spiral is a test they can run again. Rook’s line is “Repeatable. That's the point.” He is not in this picture. He leads CS-19 and CS-22. Plan: quest-map `uphill-spiral`.

**Where it is implemented.**

- Point: Test Track 01, sector 3, Uphill Drift Spiral.
- Trigger: `said_t01_spiral` off. `sectorLine` returns `s-spiral`.
- Hook: still once, then the radio. Rook’s voice plays. His body does not.
- Before / after: the climb continues.
- Presentation: one still, skippable, once.
- The quarter-turn boards in the mesh have degree marks. The still’s boards are blank.
- Existing hook.

**Image spec.** `public/cutscenes/cs-05-spiral.png`. 16:9, 1920×1080.

**Motif.** A helix of asphalt climbing through the same turn, blank boards at each quarter, no digits. One rival kart high on the spiral, small. The foreground road is empty.

**Shot.** Camera low on the first bend, looking up the helix. Fog `#b9d7d7`. Blank milk boards on posts. A Gecko `#99c84d` far up the slope, driver a plain cap. No cream stripe. The near asphalt is empty.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: an uphill helix of asphalt in mint fog, the same bend repeating as it climbs. Blank cream boards on posts, no marks. One small green kart high on the spiral, driver a plain dark cap. The foreground road is empty. Motif: a climb built so it can be run again.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Rook is not on this bend. His stills are the grid after the coil, and the garage.

---

## CS-06 — Put Back

**Act 1. Nice. Extends EX-07.**

**Player in frame: no.**

**Lead: the drop edge.**

**Story beat.** Leaving the line is a fault, then a rescue back onto the road. Plan: quest-map `drop-edges`. Being put back feels like help and like a reset.

**Where it is implemented.**

- Point: an open edge on Test Track 01 (`drops` in `track-core.js`). The HUD already says off track. That type stays UI.
- Trigger: first time `off_course_heard` would be set from `planObserve` when `offTrack` is true. The still is the edge, not the rescued kart if that kart would be the player’s.
- Hook: one still, then the Pacekeeper line already in the off-track branch (“STAY ON THE LINE.” / “OFF-COURSE. CORRECT.”).
- Presentation: one still, skippable, once.
- The player’s lane is the empty lip of the road. A rival kart is already back on the asphalt, small, plain cap.
- Existing radio hook.

**Image spec.** `public/cutscenes/cs-06-put-back.png`. 16:9, 1920×1080.

**Motif.** A gap in the deck, a blank yellow board where a warning would be, and the road continuing as if the gap were a mistake. A pale ripple over the hole, no source.

**Shot.** The near edge is empty. Below it, fog, not a reward. A blank board, milk and orange, no letters. Farther along, one rival kart is back on the tarmac. No crane with a person in it. No hand reaching down.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: an open edge on Test Track 01. The near lane ends in a gap and fog. A blank warning board stands with no letters. A pale ripple hangs over the gap with no source. Farther up the road, one small rival kart is back on the asphalt, plain cap, seen from behind. The foreground is empty. Motif: off the road is not a way out. The road takes you back.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Crestline’s edge is a surveyed wall, CS-10 and CS-17. This gap is only a hole in the test track.
