# Act 3 — Pieces of the escape

This is the circuit’s own act. Three wins knock three parts off one clock. Three secrets say what the parts are for. Rook bolts a car the list never had. The seat stays empty in the picture, because the player is not drawn, and because nobody has driven it yet.

No still in this file shows the player. What he would have touched is a coil on the asphalt, a plate in the snow, a tag on a rail, a collar under a porch.

---

## CS-15 — Every GO

**Act 3. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the Launch Coil.**

**Story beat.** First place on Test Track 01. The coil remembers every start. Plan: §5.6, C3, `launch_coil`. Pip’s “Did we already do this?” stays on the panel. He is not the lead. His still is CS-16.

**Where it is implemented.**

- Point: the finish overlay, Quick Race, track01, place 1, the first time.
- Trigger: `planFinish` grants `won_track01`, `has_launch_coil`, `c2_done`. Flash: “The starting lights have fired more times than any sproto can count. Every GO is a reset.”
- Hook: `finish` in `src/main.js`. The still plays once before the results card. The card keeps the time, the place, and the lines.
- Before: the dock approach. After: “Race complete” and the story block.
- Presentation: one still, then the panel. CONTINUE is the panel’s, not a second skip.
- Once, with the flag. Later wins on this track use the repeat lines and do not show the still.
- The coil sits left of center, on asphalt, so the card can cover the middle. Bottom 160 pixels are the road. No hands.

**Image spec.** `public/cutscenes/cs-15-coil.png`. 16:9, 1920×1080.

**Motif.** A copper-and-teal spring that has come off the light stack and lies on the grid stripe, still warm. The stack behind it is missing one coil. Blank boards.

**Shot.** Mint fog. The coil is the size of a helmet, metal, not a face, bands of `#ff7045` and `#7ef0e4`. It rests in the left third. The light stack is behind, one socket empty. Five rival karts are small and out of focus beyond the gantry. The near lane is empty. No one reaches for the part.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: the finish of Test Track 01, mint fog #b9d7d7. A metal coil, orange #ff7045 and teal #7ef0e4, lies on the asphalt under a light stack that is missing one socket. No hands. Blank gantry boards. The foreground lane is empty. Small rival karts are far beyond the line, out of focus. Motif: something fell off the lights. It remembers every start.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The door is CS-08. The coil is not inside the bay.

---

## CS-16 — For This Lap

**Act 3. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: Pip.**

**Story beat.** After the chronometer, Pip remembers the lights and still wants first. Plan: §5.10, R2. One still. He does not lead another.

**Where it is implemented.**

- Point: the next Quick Race grid where the field includes Pip, after `has_ridge_chronometer`, before `pip_awake`.
- Trigger: `dueWake` returns `r2`. Lines: “I remember the lights now. I still want first.” The grant `pip_awake` happens as the radio starts. The still is once, on that grid, before the line.
- Hook: `planStart`. Crestline light if the grid is track02; if the wake fires on another track, still use Crestline snow behind him so the memory has one place. The code can fire on any track. The picture is Crestline, because that win is what woke him.
- He sits in the Needle `#47a6ca`, goggles `#ffbe4f` pushed up, skin `#8bc9d2`, suit `#326179`, cap `#273d52`. Mouth closed. Eyes open, awake, not glowing. The box beside him is empty asphalt.

**Image spec.** `public/cutscenes/cs-16-pip.png`. 16:9, 1920×1080.

**Motif.** Goggles up. He can see the stack, and he still faces the road. Waking did not make him quit.

**Shot.** Pip in the left third, three-quarter, goggles on the cap, looking at a light stack. Snow and cold sun. Empty grid box in the foreground. No other named rival.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Pip on the Crestline grid, cold sun #f3f7ff, snow #cbdde3. A small gremlin, skin #8bc9d2, suit #326179, dark cap #273d52, amber goggles #ffbe4f pushed up, huge white eyes, mouth closed. He sits in a cyan kart #47a6ca and looks at a light stack. The foreground grid box is empty asphalt. Motif: he remembers the lights, and he is still here to race.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Do not reuse Pip as the face of another still. A cyan kart in the far background of CS-02 is not him if the goggles are absent.

---

## CS-17 — No Further

**Act 3. Must. Extends EX-14.**

**Player in frame: no.**

**Lead: the Survey Plate.**

**Story beat.** The ridge was measured as a wall. Plan: C6, `survey_plate`. The flash says someone wrote “no further.” The plate in the picture is blank. The words stay on the radio.

**Where it is implemented.**

- Point: Crestline, Survey Grid (sector 0, along 0.62, x 13.5) or Jump Calibration (sector 10, along 0.78, x 17). `SECRET_VOLUMES`.
- Trigger: `secretHere` and not `found_survey_plate`.
- Hook: `planObserve` interrupt `c6`. Lines include Nobu and the flash. The still is the plate in the snow, once.
- A round metal disc, blank, half buried, at the edge where the fog becomes a wall. No chisel marks that could be read as letters. Empty snow in the foreground.

**Image spec.** `public/cutscenes/cs-17-plate.png`. 16:9, 1920×1080.

**Motif.** A survey mark at the end of a measured world. The view was a limit.

**Shot.** Low, in the snow. The disc is steel and a little frost `#e1f5ff`. Behind it the fog is a flat wall, as in CS-10, but closer. No person. A blank stake. Cold sun.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: snow on Crestline Ridge, cold sun #f3f7ff, fog #b8cbdc. A blank round metal plate lies half buried at the edge of the road, no engraving. A blank stake stands beside it. Beyond the plate the fog is a flat wall. The foreground snow is empty. No tracks of a person. Motif: someone measured the edge and stopped.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The chronometer is a different disc, CS-18, and it has a rim like a clock with no numerals.

---

## CS-18 — Ticking Backward

**Act 3. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the Ridge Chronometer.**

**Story beat.** First on Crestline. The ghost is a lap the reset erased. Time here can be stolen back. Plan: C5, `ridge_chronometer`. Miso’s line about the ghost stays on the panel. She is not in this picture.

**Where it is implemented.**

- Point: finish overlay, Quick Race, track02, place 1, first time.
- Trigger: `planFinish` grants `won_track02`, `has_ridge_chronometer`, `c2_done`.
- Hook: `finish`. Still once, then the card.
- A brass disc with a blank face, no ticks, no hands that form a digit, sitting on a snowbank. A faint teal smear on the ice beside it, not a kart and not a person, just a stain of `#9ef2e4`. Empty foreground.

**Image spec.** `public/cutscenes/cs-18-chronometer.png`. 16:9, 1920×1080.

**Motif.** A clock that runs the wrong way, and a stain where a lap used to be. No portrait in the stain.

**Shot.** The disc is left of center, rim catching cold sun. Snow `#cbdde3`. The teal stain is a soft ellipse on the ice, empty of features. The road falls away. No kart close to the camera.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a snowbank on Crestline Ridge, cold sun #f3f7ff. A brass disc like a clock face sits in the snow with a completely blank face, no numerals and no hands. Beside it a faint teal stain #9ef2e4 lies on the ice, shapeless, not a person and not a kart. The foreground road is empty. Motif: time on this ridge can come back, and it does not have a face.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The empty teal kart is CS-14. This stain is not that kart. Do not promote it into a body.

---

## CS-19 — Not New

**Act 3. Must. Extends EX-13.**

**Player in frame: no.**

**Lead: Rook.**

**Story beat.** After the coil, Rook hears himself repeat a warning. Plan: R1. This is the before of his pair. CS-22 is the bolt.

**Where it is implemented.**

- Point: the next Quick Race grid that contains Rook, after `has_launch_coil`, before `rook_stirs`.
- Trigger: `dueWake` `r1`. Line: “Don't lift. I keep saying that like it's new.”
- Hook: `planStart`. One still, then the radio. Grant happens with the lines.
- Rook: skin `#b8a6cc`, suit `#46425b`, cap `#444b5b`, horn rods `#b5e0aa`. The horns are helmet, not metal skull. He is in a Relay `#ae81dc` or any stock kart that is not the Space-Time shell. Mouth closed. Eyes narrower than a looped rival, just starting to see. Empty box in the foreground. Test Track gantry behind him, because the coil was that track.

**Image spec.** `public/cutscenes/cs-19-rook.png`. 16:9, 1920×1080.

**Motif.** A warning he has already given. He looks at his own gloves, not at a hero.

**Shot.** Rook left of center, seated, looking down at cloth gloves the color of his accent. Light stack behind. Mint fog. No one in the near box.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Rook on the Test Track grid, mint fog. A small gremlin, skin #b8a6cc, suit #46425b, dark cap #444b5b, pale horn rods #b5e0aa on the helmet, huge white eyes, mouth closed. He looks down at his own cloth gloves. He sits in a purple kart #ae81dc. A pale ripple hangs near a horn that has no mouth. The foreground grid box is empty asphalt. Motif: the warning is not new to him.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Same helmet in CS-22, in the garage, not on a grid. Do not add a second Rook design.

---

## CS-20 — Salt on the Wind

**Act 3. Must. Extends EX-14.**

**Player in frame: no.**

**Lead: the Freight Tag.**

**Story beat.** A tag on Eagle Traverse, not a freight siding. Someone was shipping a way out. Plan: C8, `freight_tag`. The live volume is track03 sector 9, along 0.24, x −13, reach 3. The flash may name Club HPOS10I. The tag in the picture is blank.

**Where it is implemented.**

- Point: mid-race, Eagle Traverse, when `secretHere` hits.
- Trigger: not `found_freight_tag`.
- Hook: `planObserve` interrupt `c8`. Still once, then Nobu’s line about the ocean.
- A blank luggage tag tied to a rail on a cliff road. Pines, granite, warm fog. A thread of sea-colored air `#7da59d` in the wind, not a beach and not a bar. Empty lane. No hand on the string.

**Image spec.** `public/cutscenes/cs-20-tag.png`. 16:9, 1920×1080.

**Motif.** Cargo that was never cargo, on a mountain. The ocean is only a color in the air.

**Shot.** The tag is cream paper, blank, wire through a blank eye, knotted on a steel rail. Cliff drop. One far kart. Foreground empty.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Eagle Traverse on Switchback Summit, late sun #ffca8c, pines and granite #788477, warm fog. A blank cream luggage tag is tied to a rail at the cliff, no writing. A thin sea-colored haze #7da59d moves in the wind. The foreground lane is empty. No hand. Motif: something was sent toward salt water, and it is not cargo.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Not a container yard. The station is CS-13. The bar is not in frame.

---

## CS-21 — One Clock

**Act 3. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the Yard Coupling.**

**Story beat.** First on the summit. A collar that can join three tracks to one clock. The part keeps the name Yard Coupling. The building is the ranger station. Plan: C7. If this win is first, the live flash is the partial one. The picture is the same object either way.

**Where it is implemented.**

- Point: finish overlay, Quick Race, track03, place 1, first time.
- Trigger: `planFinish` grants `won_track03`, `has_yard_coupling`, `c2_done`, and `rook_awake` only when the other two parts already exist.
- Hook: `finish`. Still once, then the card. Rook’s bolt line may play. He is not in this picture. He is in CS-22.
- The coupling is a metal collar, teal and ink `#7ef0e4` / `#10282c`, lying under the station porch, not yet bolted to a car. Empty foreground. Log wall, blank board, warm fog.

**Image spec.** `public/cutscenes/cs-21-coupling.png`. 16:9, 1920×1080.

**Motif.** One ring that belongs to three roads. It is under a porch, not in a depot.

**Shot.** Low, under the eaves. The collar is the bright object. Pine needles on the step. No hands. The road in the background bends away, empty in the near lane.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: under the porch of a log ranger station, warm fog #e5c1a8. A metal coupling collar, teal #7ef0e4 and ink #10282c, lies on the step, not attached to a car. Blank board on the wall. Pine needles. The foreground road is empty. No hands. Motif: three tracks, one collar, one clock.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** CS-22 shows this collar on the shell, with Rook. Do not put Rook here.

---

## CS-22 — Never Listed

**Act 3. Must. Extends EX-05.**

**Player in frame: no.**

**Lead: Rook.**

**Story beat.** Three parts, one car the list never had. The horn tries to say GO and fails. Plan: §5.7, C9. Nobu helps. He does not lead. The shell’s seat is empty because they are bolting it, not because the camera is the driver’s.

**Where it is implemented.**

- Point: paddock overlay, title “Garage”, when all three part flags are on and `assembled_spacetime_car` is off.
- Trigger: `planPaddock` returns `c9`. CONTINUE grants `assembled_spacetime_car` and `rook_awake`, selects `spacetime`, and shows the lane mesh.
- Hook: `presentPaddock` → `openStory`. The still is before the lines.
- Once.
- Garage light is the paddock: sky `#b8d4d0`, fog `#cee0d5`. On the floor: the coil, the blank chronometer disc, the coupling, and a stock-shaped shell painted `#7ef0e4` with trim `#10282c`. A teal echo of the same shell, empty, opacity like 0.28, sits beside it. Rook kneels at the collar. Nobu, the hound, sits at his elbow. No third person. A horn on the wall is dark. A ripple breaks apart.

**Image spec.** `public/cutscenes/cs-22-shell.png`. 16:9, 1920×1080.

**Motif.** A car that leaves a ghost while it is standing still, and a start-call that cannot finish. The seat has no driver.

**Shot.** Wide enough to see the three parts and the shell. Rook on the left, tools that are blank metal. Nobu small. The cockpit is obviously empty, seen from the side, not from behind a shoulder. The echo is a second shell, also empty.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: the paddock garage, sky #b8d4d0. Rook, skin #b8a6cc, horned helmet #b5e0aa, suit #46425b, kneels beside a chunky kart shell painted #7ef0e4 with ink trim #10282c. The cockpit is empty, seen from the side. A faint second shell in teal #9ef2e4 stands beside it, also empty. On the floor: a metal coil, a blank brass disc, and a coupling collar. A small mechanical hound of pale wood #d5dde6 sits at Rook’s elbow. A wall horn is dark, and a pale ripple is breaking up. Motif: a car they never listed, and a start the horn cannot call.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Do not put this shell on a grid in CS-25. The player’s box there is empty track. Nobu’s lead still is CS-27.

---

## CS-23 — Awake When I Throw

**Act 3. Should. Extends EX-13.**

**Player in frame: no.**

**Lead: Miso.**

**Story beat.** The boxes were keeping her busy. She can still throw them. She is awake when she does. Plan: R3. The after of CS-11.

**Where it is implemented.**

- Point: the next Quick Race grid that includes Miso, after `miso_beaten` and `miso_exchange`, and after the chronometer or the coupling, before `miso_awake`.
- Trigger: `dueWake` `r3`.
- Hook: `planStart`. One still, then her line.
- Same body as CS-11. One chest, closed, in her kart, not a row of them. Eyes clearer. Scarf the same. She looks at the chest like she has noticed it, mouth closed. Empty lane beside her.

**Image spec.** `public/cutscenes/cs-23-miso.png`. 16:9, 1920×1080.

**Motif.** One toy, and a face that is no longer only the toy. The chest is still a chest. It did not become a book.

**Shot.** Miso three-quarter, amber kart, one gold chest on the seat beside her or in her hands. Not a speech. Grid or pit, mint or summit light. Prefer the paddock apron so this reads as between races, not as another box run.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Miso in the paddock, the same gremlin as before: skin #e8ac89, plum suit #773c50, cream scarf #fae5ad, pointed ears, red cap #bb5659, mouth closed, eyes open and steady. She holds one closed gold chest with no label. Her amber kart is behind her. The apron beside her is empty. Motif: the box is still a toy, and she is awake while she holds it.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Do not add Pip or Rook. This pair is hers.

---

## CS-24 — Not Paint

**Act 3. Should. Extends EX-08.**

**Player in frame: no.**

**Lead: the Loop Ghost Frame.**

**Story beat.** Optional. Beat the time-trial ghost on all three campaign tracks. The afterimage is memory, not paint. Plan: G5, `loop_ghost_frame`. The frame in the picture is blank. No portrait, because a portrait would be the player.

**Where it is implemented.**

- Point: the finish panel of the third ghost win, Time Trial.
- Trigger: `beat_ghost_track01`, `02`, and `03` all become true in `planFinish`. Flash and the Grid Ghost’s lines. The ghost is not drawn as a person.
- Hook: `finish`. One still, then the card.
- Once, with `has_loop_ghost_frame`.
- A simple frame leaning on the paddock pit wall, the opening empty, no photo, no glass reflection of a face. Three faint teal loops on the concrete in front of it, like tire marks that do not close into a picture.

**Image spec.** `public/cutscenes/cs-24-frame.png`. 16:9, 1920×1080.

**Motif.** A frame with nothing in it, and three laps that would not stay erased.

**Shot.** Paddock wall `#dad4b4` if needed, or the pit wall from `src/paddock.js`. The frame is wood and a blank void. Teal marks `#9ef2e4` on the apron. No one standing there.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: the paddock apron, sky #b8d4d0. An empty picture frame leans on the pit wall. The opening is blank, no portrait, no reflection of a face. Three faint teal loops #9ef2e4 mark the concrete in front of it. No person. Motif: the afterimage was memory, and it is not a picture of anyone.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** CS-14 is the empty kart. This is the proof, after all three, and it is only a frame.
