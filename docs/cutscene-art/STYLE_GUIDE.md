# Sproto Racer style guide

Measured from the repo on 1 Dec 2026, commit `ae717bd`. Every ChatGPT prompt in `cutscenes/` pastes the style anchor from the bottom of this file, unchanged, so a new chat still matches the game.

The look to match is the **live race**, not a new illustration style. The game is a low-poly Three.js kart racer: faceted `MeshStandardMaterial` bodies, flat shading, ACES filmic tone, saturated kart paint, small gremlin drivers, and a chase camera a little above the asphalt. There is no shipped story illustration. Do not invent pixel art, toon outlines, or a painterly sky.

## Frame

| Fact | Value | Source |
| --- | --- | --- |
| Canvas | The window. No fixed 1280×720 buffer. | `index.html` viewport; `renderer.setSize` from `#hero-canvas` or `#race-canvas` in `src/main.js` |
| Tone | `ACESFilmicToneMapping`, exposure `1.12`, output `SRGBColorSpace` | `src/main.js` |
| Race camera | `PerspectiveCamera` created at 62°. The chase pass overwrites FOV each frame from about 61° upward with speed. | `src/main.js`; `src/chase-camera.js` |
| Chase | Third person, behind the kart. Distance springs around 8.5 m (10.7 m wide). Height at least `floor.y + 1.25`. Pitch about −6.8°. | `src/chase-camera.js` |
| Paddock camera | `PerspectiveCamera` 35°. Garage previews use 16.6°–27°. | `src/paddock.js` |
| Shadows | `PCFShadowMap` when the quality tier allows it. | `src/circuit-lighting.js` |
| Type in the UI (never inside the picture) | Barlow Condensed for display, Space Mono for labels | `src/style.css` `--display`, `--mono`; `src/fonts.css` |
| Master size for these stills | **16:9, 1920×1080** | Same widescreen the chase camera fills. Drop PNG masters in `public/cutscenes/`. Nothing loads them. |

**Safe area.** A later change would type lines in the existing chrome, not on the picture.

- Paddock and finish panels: `#overlay` is a centered card, about 470px wide, paper text on `#182326` (`src/style.css`). Put the face and the one important prop in the left or right third. The middle can be road, sky, or a blank banner.
- In-race radio: `#radio` sits top-center (`top` about 78–118px, max width 520px, border-left `#7ef0e4`). Keep heads out of that band if the still is meant to sit under the radio.
- Bottom 160 pixels are asphalt, gravel, or paddock concrete. Buttons live in the panel, not in the picture.

## Palette pulled from code

UI (`src/style.css`):

| Hex | Role |
| --- | --- |
| `#10191c` | Page background, `--bg`. Also `theme-color` `#11191b` in `index.html` |
| `#192226` | `--surface` |
| `#344044` | `--line` |
| `#f4f2e8` | `--paper` |
| `#a7b2b1` | `--soft` |
| `#ff7045` | `--orange` |
| `#d5ee7a` | `--lime` |
| `#182326` | Story panel fill |
| `#f4fff8` | Story line and radio line |
| `#9ff7ff` | Speaker label |
| `#122429` | Radio plate, with a `#7ef0e4` left edge |

Paddock (`src/paddock.js`):

| Hex | Role |
| --- | --- |
| `#b8d4d0` | Sky background |
| `#cee0d5` | Linear fog, 35–112 |
| `#f8faff` / `#b4aaa0` | Hemisphere sky / ground |
| `#ffe7bd` | Sun |
| `#696e70` | Apron |
| `#eee8ce` | Grid stripes |
| `#e86241` / `#e7e4cc` | Pit stripes |
| `#e76d4d` / `#d7e6a4` | Banner flags. The cloth is blank in new art |
| `#77958c`, `#697f74`, `#8d9f86` | Mountains |
| `#9ef0e4` emissive `#14584e` | Unmapped lane slabs |
| `#d5ee7a` on `#163028` | Hub portal ring (`src/hub/portal-mesh.js`). Disc `#b8fff0` at opacity 0.42 |

Race fog and sun, campaign tracks (`src/circuit-skyline.js`, `src/circuit-lighting.js`):

| Track | Clear / fog | Sun | Notes |
| --- | --- | --- | --- |
| Test Track 01 | `#b9d7d7` / `#b9d4ca` | `#ffddb0` | Greenbelt sky: zenith `#418ebd`, horizon `#d7ecdd`, clouds `#fff5e4` |
| Crestline Ridge | `#aebed3` / `#b8cbdc` | `#f3f7ff` | Snow floor `#cbdde3`, tarmac `#384553`, foam `#e1f5ff` (`track-core.js` colors) |
| Switchback Summit | `#e5c1a8` / `#d1beac` | `#ffca8c` | Granite floor `#788477`, tarmac `#394052`, foam `#e9dfc4` |

Road defaults (`src/track.js`): tarmac `#48535d`, milk `#f1f1da`, orange `#ff663e`, lime `#ddff53`, dark `#24333c`, steel `#7b9a96`, floor `#8fb198`, super `#6cebdc`.

Ghost and the story car:

| Use | Hex | Material |
| --- | --- | --- |
| Time-trial ghost and paddock echo | `#9ef2e4` at opacity **0.28** | `MeshBasicMaterial`, no shadow (`src/main.js`, `src/paddock.js`) |
| Space-Time Car body | `#7ef0e4` | trim `#10282c` (`src/roster.js`) |
| Wing gliders on that car | `#7ef0e4` / `#d7fff8` | `src/kart-wings.js` |

Stock karts use `paint()` roughness 0.65, `flatShading: true` (`src/kart-art.js`). Tires are ink `#202c32`. There is no `MeshToonMaterial`. Concept cars add a clearcoat. Match the faceted stock look unless a prompt names one hero kart.

## What a sproto is, in the picture

Sprotos are minds in a digital world. In this game they are the four seated gremlins in `src/roster.js` and `buildDriver` (`src/kart-art.js`): a sphere head, stubby suited body, huge white eyes, a small dark mouth (`#534538`), cloth, and no joints of metal.

Do not draw antennae, visors, panel lines, robot teeth, or a driver who is a machine. The UI calls the field “rival gremlins” (`src/ui.js`). That word is the blob shape. It is not a license to make them robots.

These are machines, and they may look mechanical when a prompt names them:

- **Nobu** is not meshed. Dialogue is his only presence (`src/dialogue.js`). Draw a small mechanical hound: pale wood `#d5dde6`, quiet iron at the joints, soft ears, no screen, no collar tag, shoulder about 0.6 m so he can stand under a kart. He is the same pet the other games use, built in this faceted renderer. He is not a gremlin and not a frog.
- The rolling drum, the dock door, the bridge, the start-light stack, and the item chests are course equipment.
- Barrage’s pulse blasters are a weapon on a kart, not a person.
- A hollow echo is not a second driver. The Grid Ghost still is an empty teal kart. See the player rule.

The Voice is the Pacekeeper: Race Control, a loudspeaker, not a person in a tower. If it is in frame at all, it is a pale ripple `#f4fff8` with no source, or a horn with no mouth and no grille. It does not recolor anyone’s eyes. Magenta eyes belong to Sproto Arena, not this circuit.

No creator, no Egregore, no maker, no face in the sky, no one standing outside the track. Unease is a repeated puddle, a door that waits for lap 3, a lap tower that only has three bulbs, or a finish that is a station.

## Who may be in the picture

**CS-01 only.** It is the paddock scene before the first race (`planPaddock` while `c1_done` is off, `presentPaddock` in `src/main.js`). High Sproto may be in that still, in the stock Sproto rig below. Nobu may stand next to him. No other still may show High Sproto, the Sproto driver, the player’s kart, the player’s hands, shadow, silhouette, reflection, or an over-the-shoulder view.

**Every other still.** Rivals, Nobu, pit equipment, karts that are clearly not the player’s, empty grid boxes, and empty driver seats only when the seat belongs to a kart someone else is working on (the shell in the garage, before anyone sits in it). The player’s grid slot is bare asphalt. The player can be any of the four faces, so none of those faces may stand in for “the hero” outside CS-01. Pip, Miso, and Rook may appear only as rivals, and each leads at most the stills named in the index.

There is no “without the player” alternate of CS-01, and no “with the player” alternate of anything else.

## Character and kart sheets

Generate these **before** the scene batches. One chat per sheet. Then attach only the sheets for whoever is in that still. Plain backdrop `#10191c`. Same faceted 3D. No names, no arrows, no numbers, no floor text.

Turnaround ask: three views on one 1920×1080 sheet (front three-quarter, side, back three-quarter) plus three small heads (looped, stirring, awake). Mouths closed.

### High Sproto, stock rig — CS-01 only

Do not attach this sheet to any later chat.

`buildDriver` when `id === 'sproto'` (`src/kart-art.js`) and the roster row (`src/roster.js`): skin `#a9c989`, suit `#354448`, cap `#f7eaca` with one accent stripe `#f7663f`, white eyes `#ffffff`, ink pupils, small mouth `#534538`. Big round head, short body, seated height well under a metre of torso, head almost as wide as the kart’s nose. Cream cap, not a helmet. He is a mind. He is not the greener concept-car rig in `src/concept-driver.js` (`#769e21` and scarf `#c62524`). That second rig is for concept karts. CS-01 uses the stock paddock driver.

### Pip

Roster: skin `#8bc9d2`, suit `#326179`, cap `#273d52`, goggles `#ffbe4f`, lens glints `#88d6e3` (`src/kart-art.js`). Pointed ears. Garage blurb “Rally goggles” (`src/garage.js`). Smug when looped, goggles up when awake. One sheet. He leads CS-16 only. He may be small and not the subject in CS-11’s background, but do not attach him to other batches.

### Miso

Roster: skin `#e8ac89`, suit `#773c50`, scarf `#fae5ad`, small cap `#bb5659`. Cone tufts of the same skin color, not horns of metal (`src/kart-art.js`). She leads CS-11 and CS-23, the before/after the plan ties to her item boxes. Do not attach her sheet elsewhere.

### Rook

Roster: skin `#b8a6cc`, suit `#46425b`, cap `#444b5b`, horn rods `#b5e0aa`. The horns are cloth-and-resin on a helmet, not a machine skull. He leads CS-19 and CS-22, the stir and the bolt. Do not attach him elsewhere.

### Nobu

No file to trace. Pale wood `#d5dde6`, iron pins a shade darker than `#6a625c`, soft ears, visible peg joints, no screen, no tag, shoulder about 0.6 m. Faceted, same renderer as the karts. He leads CS-27 only. He may stand in CS-01 beside High Sproto, and he may sit at Rook’s elbow in CS-22. Those are not extra Nobu portraits: do not generate a second hound design.

### Apex

Default kart. Body `#f65a32`, trim `#fff1c9`, chunky stock shell, open cockpit, faceted, roughness 0.65 (`src/roster.js`, `src/kart-art.js`). This is the paddock hero in CS-01. Outside CS-01, if an Apex is in frame it is a rival’s, with Pip, Miso, Rook, or no driver. Never the player’s.

### Space-Time Car

Roster id `spacetime`. No unique mesh: the generic stock shell painted `#7ef0e4`, trim `#10282c` (`src/kart-art.js` fallback, `src/roster.js`). It leaves a teal echo `#9ef2e4` at opacity 0.28 even when parked (`src/paddock.js`). Draw it only in CS-22, on the garage floor, seat empty, because Rook and Nobu are bolting it and nobody is driving. Do not put it on a grid. The player’s lane stays empty track.

### Grid Ghost

Not a person and not a second coat of the player. An Apex-shaped shell in `#9ef2e4`, opacity about 0.28, **empty seat**, no face, no hands on a wheel. The live ghost copies the record’s driver (`src/main.js`). The still does not, because that driver is the player.

### Unnamed gremlin

For a rival who is not Pip, Miso, or Rook: one of the four bodies is not allowed to stand in, so use a plain round head in suit `#354448` and cap `#273d52`, no horns, no scarf, no cream stripe, no goggles. One per still at most, and never the lead of two stills. Prefer a kart with an empty seat when the lead is an object.

## Per-circuit light, for the scene line

Use the row for the track in frame. Extra circuits are in `src/circuit-lighting.js` and each layout’s `colors`.

| Circuit | Light to name in the prompt |
| --- | --- |
| Test Track 01 | Mint fog `#b9d7d7`, warm sun `#ffddb0`, greenbelt horizon `#d7ecdd` |
| Crestline Ridge | Cold sun `#f3f7ff`, snow `#cbdde3`, ice-blue fog `#b8cbdc` |
| Switchback Summit | Late sun `#ffca8c`, pine and granite `#788477`, warm fog `#e5c1a8` |
| Crown & Cloister | Stone `#8b9964`, gold accent `#f0c068`, sun `#ffcb8b` |
| Selene Station | Night `#080f28`, cold sun `#d5e8ff`, steel blue |
| Neon Grid | Night `#151f49`, trim cyan `#74e1ce`, moving coral `#fc8468` (`src/sky-visuals.js` theme `neon`) |
| Breakwater Sound | Sea `#327e85`, sun `#ffdeb1`, foam `#fcf2d5` |
| Ceiba Run | Leaf `#466748`, warm sun `#ffe2ac`, mist |
| Seven Wonders Rally | Dust `#8e9a73`, sun `#ffdfa9`, stone |

Item chests, if a prompt needs one: gold `#ffc455`, brass `#ad641e`, plum `#52213b`, jade lamp `#60ffdd` (`src/pickup-chest.js`). They are toys. No labels.

## Signs

The live gantry can read “SPROTO RACING”, and Test Track’s door is stamped in the mesh as dock access (`src/track.js`). New art does not copy that lettering. Boards are blank milk `#f1f1da` or blank metal. A ticket is a blank faded card. A plate is a blank disc. A tag is a blank luggage tag. A chronometer has no numerals.

## Style anchor (paste into every prompt)

```
Low-poly 3D story still for Sproto Racer, matching the live Three.js game. Faceted MeshStandard surfaces, flat shading, visible polygon edges, ACES filmic tone, no toon ink, no pixel art, no photograph, no soft painterly blur. Wide 16:9, 1920×1080. Camera about 1.25 m above the road, a few metres back, a slight downward pitch, horizon in the upper third, asphalt filling the lower half. Sprotos are small gremlin minds: oversized sphere heads, stubby bodies, huge white eyes with dark pupils, cloth caps and scarves. They are not machines. Kart bodies are chunky, flat, saturated. Colors to hold: night UI #10191c, paper #f4f2e8, orange #ff7045, lime #d5ee7a, tarmac #48535d, milk #f1f1da, curb orange #ff663e, ghost teal #9ef2e4, Space-Time paint #7ef0e4 on ink #10282c, paddock sky #b8d4d0 and fog #cee0d5. Banners, signs, plates, and tickets are blank. The Voice has no body and no mouth: a pale ripple #f4fff8, or a horn with no grille.
```

Add this sentence only inside CS-01 prompts, after the anchor: “High Sproto, when in frame: green-grey skin #a9c989, dark suit #354448, cream cap #f7eaca with one orange stripe #f7663f, huge white eyes, small dark mouth. Nobu beside him is a mechanical hound of pale wood #d5dde6 and iron joints, not a gremlin.”

## Negative block

Every prompt except CS-01 ends with:

```
NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no lap counter, no timer, no minimap, no position readout. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist figure in frame. No player's racer, no driver in the player's seat, no hands of the player, no shadow, no silhouette, no reflection, and no over-the-shoulder view. The player's grid slot is empty track. The Voice has no mouth and no mask.
```

CS-01, and only CS-01, ends with:

```
NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD. Do not depict sprotos as robots, androids, cyborgs, or metal people. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. High Sproto may be in frame, and only him. No second hero. Nobu is a mechanical hound, not a person. The Voice has no mouth and no mask. Banners are blank.
```
