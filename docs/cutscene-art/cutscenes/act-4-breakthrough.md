# Act 4 — Breakthrough

The breakthrough in this game is local. The horn cannot call the start. A fourth lap happens. A lane that is not on the map feeds the hub ring. The real street, the Printer, and the creator are not this circuit. The ring’s far side is salt-colored light with nobody in it.

No still in this file shows the player. The Space-Time Car is not put in his grid box. That box is empty track. The shell was seen once, in the garage, in CS-22.

---

## CS-25 — It Can’t Call It

**Act 4. Must. Extends EX-09.**

**Player in frame: no.**

**Lead: the dead lights.**

**Story beat.** The first start after the car exists. The Pacekeeper breaks: “DEV— DEVELOPMENT—”, then a failed GO. Plan: P1. The car is selected in the garage. It is not drawn on this grid, because that slot is the player’s.

**Where it is implemented.**

- Point: Quick Race countdown, `carId === 'spacetime'`, `assembled_spacetime_car`, not yet `p1_done`.
- Trigger: `countLine` returns the broken count. `planGo` sets `sputter` and grants `p1_done`. The radio holds “ …GO—” for about 0.7 s (`src/story.js`).
- Hook: `pageStory.frame` during that countdown. One still, then the broken lines. `#announce` may still try to show GO. The still is the lamps, not the type.
- Once.
- Five rival karts in their boxes, plain caps or the named rivals only if they are small and not the subject. Pip, Miso, and Rook already have lead stills, so keep every driver a plain cap, seen from behind. The sixth box, nearest, is bare asphalt with a faint teal stain that is light on the ground, not a vehicle. The light stack is dark on the last lamp, the others flickering and uneven. A horn with no mouth. A ripple that snags and stops.

**Image spec.** `public/cutscenes/cs-25-dead-lights.png`. 16:9, 1920×1080.

**Motif.** A count that cannot finish. The empty box is not a tragedy. It is the slot the picture is not allowed to fill.

**Shot.** Same gantry as CS-02, later. Lamps irregular, top lamp dead. Teal dust on the empty foreground stripe, not a kart shape. Rivals waiting. No teal shell.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: the Test Track starting grid again. The light stack is failing. Lamps flicker, and the top lamp is dead. A horn has no mouth. A pale ripple snags and stops. Five rival karts wait in the far boxes, drivers plain caps from behind, no goggles, no scarf, no horns. The foreground grid box is bare asphalt with only a faint teal dusting, not a kart. Motif: the start cannot be called.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** CS-02 was this stack alive. Do not draw the `#7ef0e4` shell here.

---

## CS-26 — Keep Going

**Act 4. Must. Extends EX-12.**

**Player in frame: no.**

**Lead: the open finish.**

**Story beat.** After that start, the race can run a fourth lap. The HUD may say lap 4 of 3. That fraction is UI. The picture has no digits. The horn says “FIELD RESET.” Nobu says it cannot get a clean one. Plan: P5. Flag `fourth_lap_seen`.

**Where it is implemented.**

- Point: the frame the lap becomes 4, `carId === 'spacetime'`, in `planObserve`.
- Trigger: `snap.lap === 4` and the once-key, then the save flag.
- Hook: interrupt id `p5`. One still, then the two lines.
- The gantry from CS-07, but the road beyond it does not stop. The three bulbs are all dark. The asphalt continues into fog. Rival karts are still on the near side of the line, as if the race ended for them. The lane that continues is empty. No teal kart in that lane. A pale ripple frays over the gantry and does not follow the road.

**Image spec.** `public/cutscenes/cs-26-fourth.png`. 16:9, 1920×1080.

**Motif.** A finish that failed to close. The loop had a number, and the road ignored it.

**Shot.** Low, on the empty continuing lane. Rivals small, stopped or turning, on the other side of the stripe. Dark lamps. Fog ahead, not a new world, just more of the same circuit. Mint or summit light. Use Test Track so it matches the gantry stills.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a finish gantry on Test Track 01 whose three lamps are all dark. The road does not stop. It continues into mint fog. Rival karts are small on the near side of the stripe, as if they were done. The continuing lane in the foreground is empty asphalt. A pale ripple frays at the gantry and does not follow the road. Blank banners. Motif: the finish failed to close.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Not a portal. The ring is CS-28. This is still the test track.

---

## CS-27 — Honest Today

**Act 4. Must. Extends EX-06.**

**Player in frame: no.**

**Lead: Nobu.**

**Story beat.** The portal is honest. A lane that is not on the course map feeds the ring. Plan: §5.8, C10. Nobu’s only lead still. He is a machine. The lane is not.

**Where it is implemented.**

- Point: lobby, `returnToHub`, when `confirmLeave` is true.
- Trigger: `assembled_spacetime_car` and not `left_via_unmapped_lane`.
- Hook: `openStory` with `LEAVE_COPY` and `C10`. Stay does not commit. Leave grants the flag. The still plays once, the first time this panel opens.
- Before: the paddock with the lane mesh already visible. After: the panel’s buttons, then either the lobby or the hub.
- Presentation: one still, then the panel. The panel has KEEP RACING and RETURN TO HUB. No CONTINUE.
- Nobu, pale wood `#d5dde6`, iron joints, shoulder about 0.6 m, sits where the teal slabs begin. The slabs are `#9ef0e4`, emissive, a short path of six-or-so plates peeling off the apron. They do not yet reach the ring. That is CS-28. He looks along the slabs, mouth closed, no screen. The apron is otherwise empty. No kart in the foreground. The Apex may be far, unoccupied, small, or absent. Prefer absent, so the frame is the hound and the lane.

**Image spec.** `public/cutscenes/cs-27-lane.png`. 16:9, 1920×1080.

**Motif.** A path the map does not have, and a mechanical pet who already treats it as a door. Blank banners behind him.

**Shot.** Paddock sky and fog. Nobu left of center. Slabs running toward the right, not all the way to a ring. Mountains. No person.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: the paddock, sky #b8d4d0, fog #cee0d5. Nobu, a small mechanical hound, pale wood #d5dde6, iron joints, soft ears, no screen, no collar tag, sits at the start of a short path of teal slabs #9ef0e4 that are not on the painted grid. He looks along the slabs. His mouth is closed. The apron around him is empty. Blank banners. Mountains behind. Motif: he knows a lane the course map does not have. He is a machine. The lane is not.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Same hound as CS-01 and CS-22. The ring is the next still. Do not put the ring in this one, or the lane has already arrived.

---

## CS-28 — That Way

**Act 4. Should. Extends EX-06.**

**Player in frame: no.**

**Lead: the hub ring.**

**Story beat.** The barman is that way. Sprotel is not drawn. The far side of the ring is salt light and nothing else: no stools, no face, no street sign. Plan: the handoff to HUB Bar, without the bar. The Voice does not cross. A ripple stops at the ring.

**Where it is implemented.**

- Point: the same leave panel as CS-27, second still, before the buttons.
- Trigger: same `confirmLeave`. Two stills, then the copy. Leaving still grants `left_via_unmapped_lane` only when the player chooses RETURN TO HUB.
- Hook: `returnToHub`. The ring is the live portal: lime `#d5ee7a` on a dark base `#163028`, disc `#b8fff0` (`src/hub/portal-mesh.js`). The teal slabs now reach it.
- No Nobu. He led the previous still. An empty ring is the subject. Salt-colored brightness inside, no architecture. The ripple `#f4fff8` frays on the near side of the ring and is gone inside.

**Image spec.** `public/cutscenes/cs-28-ring.png`. 16:9, 1920×1080.

**Motif.** A door the course did not draw. The light beyond is not a creator and not a room. It is only the way.

**Shot.** The ring fills the right half, low enough that the bottom is apron. Slabs enter from the left. Nothing stands in them. Inside the ring: pale salt light, no figure, no horizon line of a city.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: the paddock portal, a ring of lime light #d5ee7a on a dark base #163028, inner disc a pale #b8fff0. Teal slabs #9ef0e4 run up to it across empty apron. Inside the ring is only salt-colored brightness, no person, no room, no skyline. A pale ripple frays on the near side and does not enter. Motif: the way out of this circuit is a ring, and no one is standing in the light.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Do not show Sprotel, a bar, a Nassau street, or a face in the brightness. Those are other games, after Ken says so.
