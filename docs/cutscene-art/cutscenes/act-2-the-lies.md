# Act 2 — The lies

The lie in this game is that the circuit is a sport. Three laps, a door that opens “for the finish,” a ridge measured as a view, a station that calls itself a finish, a ghost the clock calls illegal. The real lies of the saga belong to Duel and Peoples Bitcoin. These stills stay on the asphalt.

No still in this file shows the player. The sixth grid box, when a grid is in frame, is empty track.

CS-29 through CS-34 are the six extra circuits. They grant no part. They show the same cage in another climate.

---

## CS-07 — Three, Then Dark

**Act 2. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: the lap tower.**

**Story beat.** Every official race is three laps, then a reset. Plan: the Pacekeeper, “THREE LAPS. NO MORE.” Live line on the final lap: “FINAL LAP. THEN RESET.” (`lap3-pk`).

**Where it is implemented.**

- Point: the moment lap becomes 3 in a Quick Race, any campaign track. The gantry is the same idea on each: start/finish, blank in the still.
- Trigger: `planObserve` when `snap.lap` goes from 2 to 3 and the once-key `lap3` is free. Flag is in the race memory, not a save flag, so the still should use a new save flag `seen_three_bulbs` if it must be once per save. Recommend once per save, first final lap, not every race.
- Hook: `pageStory.frame`. Still, then the radio.
- Before: lap 2. After: the final lap and the HUD “FINAL LAP”, which stays type.
- Presentation: one still, skippable.
- Text on the radio, top center. The tower is left. Bottom 160 pixels are empty asphalt.
- Existing lap hook.

**Image spec.** `public/cutscenes/cs-07-three-bulbs.png`. 16:9, 1920×1080.

**Motif.** A tower with three bulbs. Two are lit lime `#ddff53`. The third is dark. No digits. A horn with no mouth. The road beyond the gantry looks like it stops.

**Shot.** Low, under a blank gantry. Three round lamps stacked. Rival karts are small, beyond, plain caps. The near lane is empty. Warm or mint light depending is too vague: use Test Track mint `#b9d7d7` so the first time the player hears the line has a place. Pale ripple, no source.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a finish gantry on Test Track 01 in mint fog #b9d7d7. A tower holds exactly three round lamps. Two glow lime #ddff53. The top lamp is dark. No digits anywhere. A horn with no mouth sits on the mast. A pale ripple has no source. The near lane is empty asphalt. Two small rival karts are far past the gantry, drivers in plain caps seen from behind. Banners are blank. Motif: three, then dark.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** CS-26 is this gantry later, when it fails to close. Do not show a fourth bulb.

---

## CS-08 — Not a Finish

**Act 2. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: the dock door.**

**Story beat.** On Test Track 01 the loading door is shut on laps 1 and 2 and open on lap 3. The official story is that it opens for the finish. The plan’s secret says it is an exit they keep closed (Faded Grid Ticket, C4). Two panels: shut, then open. No ticket lettering.

**Where it is implemented.**

- Point: sector 11, Loading Dock Finish. `door.active = lap < 3` in `src/sim/track-core.js`. The mesh follows that flag in `src/track.js`. Dialogue reads `doorActive`.
- Trigger: first `door_closed_hit` or the first time the player is in sector 11 on lap 1 or 2, then `door_open_seen` on lap 3. The stills are once each.
- Hook: `planObserve` interrupt ids `door`. Radio: “DOCK CLOSED. LAPS ONE AND TWO.” and later “DOCK ACCESS. AUTHORIZED. LAP THREE ONLY.”
- Before: the ramp yard. After: the radio, then the race.
- Presentation: two stills, Skip each. Not a pan.
- Text on the radio. The door fills the left two-thirds. The near lane is empty.
- Existing door hook.

**Image spec.**

| Panel | File |
| --- | --- |
| Shut | `public/cutscenes/cs-08-door-shut.png` |
| Open | `public/cutscenes/cs-08-door-open.png` |

16:9, 1920×1080.

**Motif.** A slab the size of a finish, with a blank plate where a stamp would be. When it lifts, the space beyond is not a podium. It is a darker bay, and a blank faded card on the ground. No hand picks it up.

**Shot 1.** The door is down, steel `#7b9a96`, a blank plate, orange caution stripes with no words. Empty foreground lane.

**Shot 2.** The slab is up. Beyond it, a dim bay, not daylight glory. A blank faded card lies on the concrete, no type. Still no one in the near lane. One rival kart is far behind, not entering.

### Prompts

**CS-08 panel 1**

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a loading-dock door shut across the finish of Test Track 01. Steel slab #7b9a96, a blank metal plate, orange stripes with no letters. Mint fog. The near lane is empty. A horn with no mouth is small on the wall. Motif: they keep the exit shut.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**CS-08 panel 2**

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: the same dock door now raised. Beyond it is a dim bay, not a podium. A blank faded card lies on the concrete, no writing, no hand. The near lane is empty. Motif: the door was an exit, not a finish.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The coil that falls off the lights is CS-15, at the finish panel, not inside the bay.

---

## CS-09 — While It Runs

**Act 2. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: the bridge.**

**Story beat.** Someone can change the road while the loop is still running. Plan: quest-map `bridgeSwitch`, S1. Rook’s line “Somebody can change the road” plays on the radio. He is not drawn here.

**Where it is implemented.**

- Point: Test Track 01, sector 9, Switch Bridge. A pad lifts the left span for about eight seconds. The main road stays a bypass.
- Trigger: `bridge_used`, when `planObserve` sees the bridge timer go from 0 to above 0.
- Hook: interrupt radio `bridge`. Still once, then Rook’s line and “BRIDGE SWITCH IS IN-BOOK.”
- Presentation: one still, skippable, once.
- The lifted span is the subject. A rival kart is on the bypass, small. The near lane is empty. The switch pad can be in frame, blank of labels.

**Image spec.** `public/cutscenes/cs-09-bridge.png`. 16:9, 1920×1080.

**Motif.** A span in the air, mid-race, with the rest of the road still continuous. The cage is editable.

**Shot.** Late sun on mint fog. The left span is raised, steel and orange. The bypass runs on, empty in the foreground. One Needle `#47a6ca` is on the bypass, mid-distance, plain-cap driver from behind.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a bridge span lifted into the air on Test Track 01 while the bypass road continues. Steel and orange. The foreground lane is empty. One small cyan kart is on the bypass, driver a plain cap from behind. No label on the switch pad. Motif: the road can change while the lap is still running.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Not the summit. Not Crestline.

---

## CS-10 — Painted On

**Act 2. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: the blind crest.**

**Story beat.** The ridge was surveyed as a wall and called a view. Plan: §5.2 Crestline, “That edge looks painted on.” The plate itself is CS-17. This still is the lie: a horizon you cannot see past.

**Where it is implemented.**

- Point: Crestline Ridge, sector 3, Blind Crest.
- Trigger: `said_t02_crest`. Radio is Rook: “Don't trust the horizon.” His body is not in frame.
- Hook: `sectorLine`. One still, then the line.
- Light: cold sun `#f3f7ff`, snow `#cbdde3`, fog `#b8cbdc`.
- The near lane over the crest is empty. One rival kart is already in the air beyond, small, so the drop exists. Driver plain cap, not Rook’s horns.

**Image spec.** `public/cutscenes/cs-10-crest.png`. 16:9, 1920×1080.

**Motif.** A crest that ends in a flat wall of fog, as if the country stops. Snow and a blank survey board.

**Shot.** The road rises and vanishes into a vertical bank of fog, brighter than the sky, like a painted cyclorama. Snowbanks. A blank board. Empty foreground. A small black vintage kart, Crestline Eight `#17181b` with cream trim `#eee4cd`, is a speck past the lip, driver not readable.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Blind Crest on Crestline Ridge. Cold sun #f3f7ff, snow #cbdde3, ice-blue fog #b8cbdc. The road rises into a flat wall of fog, like a painted backdrop. A blank board stands in the snow. The foreground lane is empty. One tiny black kart with cream trim is past the lip. Motif: the horizon was painted on. The country stops.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The blank plate in the snow at the survey mark is CS-17. Do not put the plate here.

---

## CS-11 — Keeping Her Busy

**Act 2. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: Miso.**

**Story beat.** She lives for item boxes. The boxes are toys, not knowledge. Plan: §3 Miso, §5.3. This is the before of her pair. CS-23 is the after.

**Where it is implemented.**

- Point: a Quick Race item chest, any campaign track, while Miso is in the field and `miso_awake` is off.
- Trigger: the first time a rival with `driver === 'miso'` is near a chest before she wakes. Her toy barks already exist (`Gift!`, the candy line). The still uses the first of those.
- Hook: `planObserve` taunt path. One still, then her line.
- She is in a Pogo `#efa834`, scarf `#fae5ad`, ears, cap `#bb5659`, skin `#e8ac89`, suit `#773c50`. Mouth closed. Eyes wide, not yet clear in the way CS-23 will show. A gold chest `#ffc455` with no label.
- The other lane is empty. No second named rival.

**Image spec.** `public/cutscenes/cs-11-boxes.png`. 16:9, 1920×1080.

**Motif.** A row of identical gold chests receding down the road, and one gremlin who only looks at the nearest. The chests keep the lap busy.

**Shot.** Miso three-quarter, in the kart, one hand toward a chest, the hand hers, not the player’s. Chests have brass bands and no writing. Test Track light, so the first boxes she loves have a place.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Miso, a small gremlin with skin #e8ac89, plum suit #773c50, cream scarf #fae5ad, pointed ears, small red cap #bb5659, drives an amber kart #efa834. She leans toward a gold item chest #ffc455 with brass bands and no label. More identical chests recede down the road. Her mouth is closed. The near lane beside her is empty asphalt. Mint fog. Motif: the boxes are a job, and she does not know it yet.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** CS-23 is the same gremlin, scarf and ears, eyes changed, one chest, no row. Do not give her horns or goggles.

---

## CS-12 — The Legal Line

**Act 2. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: the avalanche gates.**

**Story beat.** The legal line is fenced. Plan: weave gates, now Avalanche Gates on Switchback Summit, sector 5. Nobu’s line about cones plays. He is not in this still. He leads CS-27.

**Where it is implemented.**

- Point: track03, sector 5. `gates` in the track03 record include several posts in that sector.
- Trigger: `said_t03_gates`.
- Hook: `sectorLine` → `s-cones`.
- Light: late sun `#ffca8c`, pine and granite `#788477`, fog `#e5c1a8`.
- Orange gates in the lane. One rival Barrage `#ed6327` threading them, driver a plain cap, not Miso. Foreground lane empty. Gates have no words.

**Image spec.** `public/cutscenes/cs-12-gates.png`. 16:9, 1920×1080.

**Motif.** A corridor of orange gates on a mountain road, too regular to be rocks. The pack is a compliance test.

**Shot.** Gates recede. Granite wall on one side, pines on the other. Empty near lane. One orange kart mid-corridor. A pale ripple between two gates, no source.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: Avalanche Gates on Switchback Summit. Late sun #ffca8c, granite and pine #788477, warm fog #e5c1a8. A corridor of plain orange gates stands in the lane, no words. One orange kart threads them, driver a plain dark cap from behind. The foreground lane is empty. A pale ripple hangs between two gates with no source. Motif: the legal line is a fence.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** This is not a freight yard. No containers. The station is CS-13.

---

## CS-13 — A Station

**Act 2. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: the ranger station.**

**Story beat.** The last sector is a station, and the gantry still behaves like a finish. Plan said “depot.” The live sector is Ranger Station Finish. The proposed line is in the audit. The picture follows the mountain.

**Where it is implemented.**

- Point: track03, sector 11.
- Trigger: `said_t03_depot` while `has_yard_coupling` is off.
- Hook: `sectorLine`. One still, then the radio.
- A log building, blank signboard, a finish gantry in front of it that does not open onto a road out. The road loops. Empty foreground. No Rook. He leads the stir and the bolt.

**Image spec.** `public/cutscenes/cs-13-station.png`. 16:9, 1920×1080.

**Motif.** A cabin pretending to be a finish line. Smoke from a stack. The road in front of the door turns away.

**Shot.** Warm fog, pines, a log station, blank board over the door. Gantry with no words. The near lane is empty. One small kart is leaving along the loop, not through the door.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a log ranger station at the finish of a mountain circuit, warm fog #e5c1a8, pines. A blank board hangs over the door. A racing gantry stands in front of the cabin with blank banners. The road turns away from the door. The foreground lane is empty. One small kart follows the turn, not the door. Motif: the finish is a building. It is not an exit.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The coupling under the porch is CS-21. Do not show the part yet.

---

## CS-14 — Empty Seat

**Act 2. Must. Extends EX-10.**

**Player in frame: no.**

**Lead: the Grid Ghost, as an empty kart.**

**Story beat.** The teal afterimage is a past lap, not a recording and not a person you may draw. The live mesh copies the player’s driver. This still does not. Plan: §5.4, G1. Nobu says “That’s you. Yesterday’s you.” on the radio. He is not in the picture.

**Where it is implemented.**

- Point: Time Trial grid or the first seconds, any of track01–03, once a ghost exists and `ghost_intro` is off.
- Trigger: `planStart` trial branch. Lines: Pacekeeper “NO ILLEGAL ENTRIES.”, Nobu, High Sproto. The still replaces none of them.
- Hook: before the radio, once. Grants stay `ghost_intro` and `ghost_seen`.
- Presentation: one still. The ghost is Apex-shaped, `#9ef2e4`, about 28% solid, seat empty, no hands on the wheel, no face in the paint. A horn on the gantry has no mouth. The other grid boxes are empty too, because Time Trial is one racer, and that racer is not drawn. Show the ghost shell in a side box, not in the foreground slot. The foreground slot is bare.
- This is the important composition: the empty teal kart is clearly a leftover, off to the side, not a hero shot from behind.

**Image spec.** `public/cutscenes/cs-14-empty-seat.png`. 16:9, 1920×1080.

**Motif.** A lap the reset was supposed to erase, sitting in a grid box with nobody in it. Memory, not a rival.

**Shot.** Cold or mint light, a quiet grid. One translucent teal kart, empty cockpit, no driver, no helmet on the seat. Foreground box empty. Horn. Ripple. No second ghost.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a quiet starting grid. In a side box sits a translucent teal kart #9ef2e4, barely solid, Apex-shaped, cockpit empty, no driver, no hands, no helmet. The foreground grid box is bare asphalt. A horn with no mouth hangs on a blank gantry. A pale ripple has no source. Motif: a lap that was not allowed to stay, and no one is in the seat.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** The frame that proves it is CS-24. The chronometer is CS-18. Do not put a face in the teal.

---

## CS-29 — Opens Late

**Act 2. Nice. New.**

**Player in frame: no.**

**Lead: the gargoyle.**

**Story beat.** Crown & Cloister is another three-lap cage, dressed as a courtyard. A sky-lane gate on this track opens on a later lap (`openLap: 2` in `src/sim/track04-layout.js`). No part falls off here.

**Where it is implemented.**

- Point: first Quick Race grid on track04, before the countdown radio. There is no campaign pack for this id. `planStart` falls through to the track03 pack today if the id is not 01 or 02 (`gridPack` treats every other id as the summit). A later change should not reuse the SWITCHYARD line. The still needs a new flag `seen_track04` and no spoken yard line.
- Hook: `beginRace` when `trackId === 'track04'` and the flag is off. One still, no new lore sentence.
- Light: sun `#ffcb8b`, stone floor `#8b9964`, gold `#f0c068`.
- A stone gargoyle on a gate, mouth closed, not a sproto. The gate is shut. Blank banners. Empty foreground. One rival kart far inside the courtyard, plain cap.

**Image spec.** `public/cutscenes/cs-29-gargoyle.png`. 16:9, 1920×1080.

**Motif.** A gate that is part of the lap, not a door out. It will open because the lap says so.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a castle gate on a race circuit, warm stone #8b9964, gold light #f0c068, sun #ffcb8b. A stone gargoyle sits on the arch, mouth closed, not alive. The gate is shut. Blank banners. The foreground lane is empty. One small rival kart is inside the courtyard, plain cap. Motif: the gate opens when the lap says, not when someone leaves.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Not a church service. No crowd with signs.

---

## CS-30 — Another Shut Door

**Act 2. Nice. New.**

**Player in frame: no.**

**Lead: the airlock.**

**Story beat.** Selene Station ends at Quarantine Return. Another door that puts you back. No part. Night circuit, clear color `#080f28`, sun `#d5e8ff`.

**Where it is implemented.**

- Point: first grid on track05. New flag `seen_track05`. No grant. `beginRace`.
- A closed airlock in a lunar gantry. A helmet on a rack is empty machinery, visor dark, no face. It is not a sproto. The foreground pad is empty. One rival kart, Silver Saucer colors `#bec4c8` and `#63f3e8`, sits in a far lock, driver not visible, canopy closed and dark.

**Image spec.** `public/cutscenes/cs-30-airlock.png`. 16:9, 1920×1080.

**Motif.** Quarantine. You return. The visor has nobody in it.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a lunar circuit at night, sky #080f28, cold light #d5e8ff. A closed airlock door, blank plate. An empty helmet sits on a rack, dark visor, no face inside, machinery not a person. The near pad is empty. One silver kart with a dark closed canopy waits in a far lock. Motif: quarantine sends you back.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Not a hatchery. No eggs. No operator.

---

## CS-31 — Nothing Written

**Act 2. Nice. New.**

**Player in frame: no.**

**Lead: the blank billboard.**

**Story beat.** Neon Grid is a night city that still runs three laps. The biggest sign has nothing on it. Theme `neon` in `src/sky-visuals.js`: trim `#74e1ce`, moving coral `#fc8468`, night `#151f49`.

**Where it is implemented.**

- Point: first grid on track06. New flag `seen_track06`. No grant.
- A tower-sized billboard, blank, cyan edge light, coral arrow that is only a shape, not a letter. Wet street. One rival kart far down the boulevard. Foreground lane empty.

**Image spec.** `public/cutscenes/cs-31-billboard.png`. 16:9, 1920×1080.

**Motif.** A sign built to shout, with nothing to say. The boulevard repeats.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a night city circuit, sky #151f49. A huge blank billboard, edged in cyan #74e1ce, with one coral shape #fc8468 that is not a letter. Wet asphalt. The foreground lane is empty. One small rival kart is far down the boulevard. Motif: the sign has nothing written on it, and the street still loops.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** No brand. No neon words. No QR mark.

---

## CS-32 — The Berth

**Act 2. Nice. New.**

**Player in frame: no.**

**Lead: the empty berth.**

**Story beat.** Breakwater Sound ends at Home Pier. An empty berth is a door that was not taken. Sea floor `#327e85`, sun `#ffdeb1`, foam `#fcf2d5`. No marina relic, no name.

**Where it is implemented.**

- Point: first grid on track07. New flag `seen_track07`. No grant.
- A pier, a dark lighthouse beam, an empty slip. One Skipper-colored kart `#193754` with cream `#f1dfbc` is on the quay, driver a plain cap, not the subject. The slip has no boat and no person. Foreground planks empty.

**Image spec.** `public/cutscenes/cs-32-berth.png`. 16:9, 1920×1080.

**Motif.** The tide comes back. The berth stays empty. Leaving by water is not this lap.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a harbor circuit, water #327e85, sun #ffdeb1, foam #fcf2d5. An empty boat berth beside a race pier. A lighthouse throws one beam. The near planks are empty. One dark-blue kart with cream trim sits on the quay, driver a plain cap, small. No boat. Motif: the tide returns. The berth does not.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Not Nassau. No bar. Salt light without a room is CS-28.

---

## CS-33 — The Camp

**Act 2. Should. New.**

**Player in frame: no.**

**Lead: the research camp.**

**Story beat.** Ceiba Run’s last sector is Research Camp Return. The test facility followed the trees. Floor `#466748`, sun `#ffe2ac`. Tents, a blank board, a waterfall behind. No eggs, no press. The camp is the same campus as the paddock, wearing leaves.

**Where it is implemented.**

- Point: first grid on track08, or the first time the player reaches the return sector. Prefer the first grid, flag `seen_track08`, so it matches the other extra circuits. No grant.
- Hook: `beginRace`. One still, no new sentence.
- Tents in leaf-green and cream, a blank board, mist. One rival kart on a later bend. Foreground mud empty. A horn on a pole, no mouth, so the Voice reached the forest and still has no face.

**Image spec.** `public/cutscenes/cs-33-camp.png`. 16:9, 1920×1080.

**Motif.** The same three-lap rule, in a clearing. The return is in the name of the place, not in a caption.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a research camp in a rainforest circuit, leaves #466748, warm sun #ffe2ac, mist. Canvas tents, a blank board, a horn on a pole with no mouth. A waterfall is behind the tents. The foreground track is empty mud and asphalt. One small rival kart is on a later bend. Motif: the test facility followed the trees. This is not a nursery.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** No eggs, no pods, no scientist.

---

## CS-34 — It Turns Back

**Act 2. Should. New.**

**Player in frame: no.**

**Lead: the stone wall.**

**Story beat.** Seven Wonders Rally runs a wall and then turns back (Mutianyu Ascent, then the road continues the lap). The wall is a monument inside a circuit, not the way out of the valley in Open World, and not a door. Dust `#8e9a73`, sun `#ffdfa9`. No part.

**Where it is implemented.**

- Point: first grid is wrong for a wall that sits mid-lap. Use the first time sector “Mutianyu Ascent” is entered, flag `seen_track09_wall`, from `planObserve` when `trackId === 'track09'` and the sector index is 5 (`names[5]` is Mutianyu Ascent). No grant, no new line.
- A stone wall crossing the view, the race road running along it and then bending back toward the camera’s far side. Foreground lane empty. One rival kart small on the bend. No one climbing out.

**Image spec.** `public/cutscenes/cs-34-wall.png`. 16:9, 1920×1080.

**Motif.** A wall you race beside. The lap turns around. Beyond the stones is only more circuit haze, not a real country.

### Prompt

Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.

Scene: a race road running along a huge stone wall, dust colors #8e9a73, sun #ffdfa9. The road bends back on itself. Beyond the wall is only haze, not a city and not daylight of another world. The foreground lane is empty. One small rival kart takes the bend. No one is climbing the stones. Motif: the wall is still part of the lap.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.

**Continuity.** Crestline’s painted horizon is CS-10. This wall is masonry. Do not open a gate in it.
