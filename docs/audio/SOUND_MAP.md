# Sound map — Sproto Racer

Steps C and D of the Sproto audio overhaul. Source of truth for ids and settings:
[`src/audio/sound_manifest.json`](../../src/audio/sound_manifest.json). Prompts for the sounds still to
generate: [`prompts.json`](prompts.json) (and one `prompts-<group>.json` per group). The audit this maps
from is [`SOUND_QA.md`](SOUND_QA.md); signal names (`k.*`, `b.*`, `a.*`) are the ones listed there.

**Status:** `existing` = file ships today (the five songs); `new` = generated or to be generated with
ElevenLabs; `synth` = code only, no file. **Synth fallback** names the legacy `race-fx.js` tone
(`count`, `go`, `boost`, `bump`, `click`, `launch`, `cell`, `mega`, `tier`, `crash`, `final`) or synth
layer (`engine-synth`, `wind-synth`) that plays while the file is missing or not decoded yet.

## 1. Conventions for implementers

### Files and paths
- Every `files` path is relative to `public/` and is loaded as `import.meta.env.BASE_URL + file`
  (base is `/sproto-racer/` in production). New audio lives under `public/audio/{sfx,ui,ambience,music}`;
  the five existing songs stay in `public/music/`. `basePath: "audio/"` names the folder new files go in;
  do not prepend it to `files`.
- Each entry lists `.ogg` first, then `.m4a` (or `.mp3` for songs). Pick the first the browser can decode
  (`canPlayType('audio/ogg; codecs=opus')`, Safari takes `.m4a`).
- Variants are `_01`, `_02`, `_03` files; `files` lists every variant's pair in order. Round-robin without
  immediate repeats.
- `scope` is a string or a list of strings: `boot` (load at start), `menu`, `race` (all circuits; load when a
  race is chosen, before the countdown), `circuit:trackNN` (only that circuit). A list means "load for any of
  these circuits".
- `kind` on music entries: `song` (circuit loop), `layer` (the shared final-lap percussion layer), `stinger`.
- Engine loops carry `family`, `layer`, `rpmNative` (the normalised RPM the loop was recorded at) and `lufs`
  (measured after processing). Match loudness in code: `gain = 10^((-16 - lufs)/20)` before the mix gains.
- `eng_heavy_low` and `eng_cart_rattle` were generated (see `generations.json`) but have **no processed
  files or reports yet**. Until they exist: heavy low = `eng_heavy_idle` at playbackRate 1.25 crossfaded
  into `eng_heavy_mid`; cart = `sfx_surface_asphalt_loop` at +4 dB with playbackRate by speed.

### Trigger vocabulary
Dotted, lower case, `<domain>.<subject>.<event>[.<grade>]`. The audio layer maps game signals to these names;
nothing in the sim knows about them. Every trigger maps to exactly one manifest id.

| Domain | Pattern | Examples | Comes from |
|---|---|---|---|
| `race.*` | race clock and HUD | `race.countdown.3`, `race.go`, `race.lap`, `race.lap.final`, `race.split.ahead`, `race.position.gain`, `race.finish.cross`, `race.results.win`, `race.record`, `race.hazard.ice` | `{type:'tone'}` events, `runner.hud()` diffs, `finish()` |
| `kart.*` | the kart itself (any seat) | `kart.surface.cobble`, `kart.drift.start`, `kart.drift.release.perfect`, `kart.boost.pad`, `kart.launch.overrev`, `kart.air.land.heavy`, `kart.bonk.light`, `kart.wall.scrape`, `kart.fall`, `kart.respawn` | latched kart/boost state (section 4 of SOUND_QA) |
| `engine.*` | engine loops | `engine.kart.mid`, `engine.hover.cushion` | per-seat engine voice |
| `item.*` | item cues and objects | `item.<model>.use`, `item.<model>.loop`, `item.<type>.bounce`, `item.<effect>.hit`, `item.<effect>.blast`, `item.block`, `item.intercept`, `item.clear`, `item.pickup.smash`, `item.roulette.tick`, `item.shield.loop`, `item.incoming.rocket` | `onVisualCue` `phase:type` → `item.<type>.<phase>` (queued, never played mid-tick) |
| `sky.*` | Sky Lanes | `sky.catapult`, `sky.cell`, `sky.tier.up`, `sky.roll`, `sky.crash`, `sky.crossing.plane`, `sky.obstacle.fan` | `k.flying`, `b.skyCells`, notices, `track.sky` layouts |
| `amb.*` | beds and emitters | `amb.track04.bed`, `amb.track09.district.rome`, `amb.crowd.cheer`, `amb.track07.buoy` | circuit id, sector, emitter distance |
| `ui.*` | menus and HUD chrome | `ui.focus`, `ui.confirm`, `ui.garage.swap`, `ui.bind.saved`, `ui.radio.line`, `ui.story.unlock` | DOM handlers in `main.js` |
| `story.*` | story beats | `story.clockpart`, `story.spacetime` | story flags on results |
| `music.*` | music director states | `music.menu`, `music.race.track06`, `music.race.final_lap` | director |

Cue mapping rule for items: the cue `use:rocket` becomes `item.rocket.use`, `blast:pulse` → `item.pulse.blast`,
`hit:bolt` → `item.bolt.hit`, `bounce:disc` → `item.disc.bounce`, `muzzle:lightbolt` → `item.lightbolt.muzzle`.
`clear:<type>` and `intercept:<type>` collapse to `item.clear` / `item.intercept`; `block:<effect>` collapses to
`item.block` except `block:siphon`. Any `item.<effect>.hit` with no own entry falls back to `item.hit`.

### Who hears what
- Local player (`runner.localSeat`): everything, non-spatial (centre) except drift pan by `driftDirection`.
- Rivals: engine (nearest 5, priority −30), drift squeal, boost flame, bonks, item use/hits, box smash at
  −6 dB, all spatial (PannerNode, equalpower, rolloff 10–120 m). Rivals never trigger HUD/UI sounds,
  launch grades, drift charge ticks, sparks, draft, carve, roulette or incoming warnings.
- Time Trial ghost: silent.
- Online: play only events from `drainEvents()`; fade a cancelled voice in 20 ms; drop `late` events older
  than 100 ms; rate-limit per (trigger, seat) at 55 ms; state-diff one-shots need the state to hold 2 ticks.

### Layering done in code (not in prompts)
| Moment | Layers |
|---|---|
| Engine (per kart) | 2 adjacent RPM loops crossfaded by normalised RPM (equal-power), playbackRate = rpm / rpmNative clamped 0.8–1.25, + `sfx_boost_flame_loop` while boosting, + `sfx_engine_backfire` on lift-off |
| Hover cars | `eng_electric_*` loops + `eng_hover_cushion` at constant pitch (gain by speed 0.4–1.0) |
| Rolling | engine + one surface loop (crossfaded 120 ms on surface change) + `wind_speed_loop` above 15 m/s |
| Drift | `sfx_drift_start` → `sfx_drift_squeal_loop` + `sfx_drift_sparks_loop` (local) → tick `charge_good`/`charge_perfect` → `release_good`/`release_perfect` or `sfx_drift_fail` |
| Launch at GO | `sfx_race_go` + (`sfx_boost_launch_perfect` / `sfx_drift_release_good` / `sfx_boost_launch_overrev`) |
| Heavy hit | `sfx_kart_bonk_heavy` or `sfx_wall_thud_heavy` + music duck −4 dB for 250 ms |
| Item hit with stun | `sfx_item_hit` (or the item's own hit) + `sfx_kart_spinout` + `sfx_kart_stun` |
| Comet Candy | `sfx_boost_super` + `sfx_item_shield_up` → `sfx_item_shield_loop` |
| Shield block | `sfx_item_block` + `sfx_item_shield_pop` |
| Catapult | `sfx_sky_catapult` + wind crossfade `wind_speed_loop` → `wind_sky_stream` (1.2 s) |
| Touchdown | `sfx_sky_touchdown` + wind crossfade back + `sfx_air_land_heavy` if the drop was long |
| Finish (01–03) | `sfx_race_finish_line` + `amb_crowd_finish_roar`, then the results stinger on the results screen |
| Final lap | `stg_final_lap` (song ducked −8 dB) → song returns at a slight tempo lift with `mus_layer_final_lap_perc` added from the next bar (playbackRate = songBpm/150) |
| Orchid tunnel (08) | bed crossfades to `amb_track08_tunnel_loop`; engine + tyres get a 1.2 s convolver send |
| Sky box | `sfx_item_box_smash` at playbackRate 1.15 with a 400 Hz high-pass |

## 2. Engine and vehicle (per family)

| Loop id | Family | Layer | rpmNative | LUFS (processed) | Trigger |
|---|---|---|---|---|---|
| `eng_kart_idle` | kart | idle | 0.12 | -18.6 | `engine.kart.idle` |
| `eng_kart_low` | kart | low | 0.35 | -20.4 | `engine.kart.low` |
| `eng_kart_mid` | kart | mid | 0.6 | -16.9 | `engine.kart.mid` |
| `eng_kart_high` | kart | high | 0.85 | -16.7 | `engine.kart.high` |
| `eng_heavy_idle` | heavy | idle | 0.12 | -15.7 | `engine.heavy.idle` |
| `eng_heavy_low` | heavy | low | 0.35 | **file missing** | `engine.heavy.low` |
| `eng_heavy_mid` | heavy | mid | 0.6 | -15.5 | `engine.heavy.mid` |
| `eng_heavy_high` | heavy | high | 0.85 | -16 | `engine.heavy.high` |
| `eng_electric_low` | electric | low | 0.35 | -17.1 | `engine.electric.low` |
| `eng_electric_mid` | electric | mid | 0.6 | -19.8 | `engine.electric.mid` |
| `eng_electric_high` | electric | high | 0.85 | -15.6 | `engine.electric.high` |
| `eng_hover_cushion` | hover | cushion | 0.6 | -15.3 | `engine.hover.cushion` |
| `eng_marine_low` | marine | low | 0.35 | -19.9 | `engine.marine.low` |
| `eng_marine_high` | marine | high | 0.85 | -14.8 | `engine.marine.high` |
| `eng_cart_rattle` | cart | rattle | 0.6 | **file missing** | `engine.cart.rattle` |
| `eng_steam_chuff` | steam | chuff | 0.6 | -18.3 | `engine.steam.chuff` |

**Car → family** (51 cars; from SOUND_QA section 5):
- **kart** (`eng_kart_idle/low/mid/high`): apex, needle, pogo, gecko, relay, geep, barrage, track-formula, track-rally,
  track-prototype, track-drift, ringrunner, sunny-sidecar, amber-beetle, groove-racer, bumper-bolt, tiki-barrel,
  bamboo-trike, bone-wyrm, spacetime, bronze-bell.
- **heavy** (`eng_heavy_*`): ironhide, crestline, track-hot-rod, market-dragster, mud-marauder, ice-cream-van, ramp-tug,
  tarmac-press, quarry-dumper, vermilion-loader, sky-mixer, boom-crane, mint-digger, forklift-rat.
- **electric** (`eng_electric_low/mid/high`; idle = `eng_electric_low` at playbackRate 0.8, gain 0.5): saucer,
  violet-orbit, arctic-skip, volt-fork, rail-ghost, hexshift, manta, track-electric, twin-current, violet-marble.
- **hover** (electric loops + `eng_hover_cushion`): solar-cushion and every car with `conceptCarById(id).hover`.
- **marine** (`eng_marine_low/high`, crossfaded; idle = low at playbackRate 0.8): skipper, reed-skimmer.
- **novelty**: shopping-cart → `eng_cart_rattle` (rate by speed, no RPM); steam-sprint → `eng_steam_chuff`
  (playbackRate 0.7–1.6 by speed so the chuff tempo rises); windskiff → no motor: `wind_speed_loop` from
  0 m/s at +4 dB plus `eng_electric_low` at −12 dB.

Normalised RPM: `rpm = clamp(speed / topSpeed(tier), 0, 1)` plus `0.15 × throttle` load, with the countdown using
`b.rev`. Do not copy the old fake gear steps. Reverse uses the synth entry below.

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `engine.kart.idle` | `eng_kart_idle` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.kart.low` | `eng_kart_low` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.kart.mid` | `eng_kart_mid` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.kart.high` | `eng_kart_high` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.heavy.idle` | `eng_heavy_idle` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.heavy.low` | `eng_heavy_low` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.heavy.mid` | `eng_heavy_mid` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.heavy.high` | `eng_heavy_high` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.electric.low` | `eng_electric_low` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.electric.mid` | `eng_electric_mid` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.electric.high` | `eng_electric_high` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.hover.cushion` | `eng_hover_cushion` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.marine.low` | `eng_marine_low` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.marine.high` | `eng_marine_high` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.cart.rattle` | `eng_cart_rattle` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `engine.steam.chuff` | `eng_steam_chuff` | sfx | engine | 1 | loop | 95 | 6 | race | new | `engine-synth` |
| `kart.wind.speed` | `wind_speed_loop` | sfx | player | 1 | loop | 70 | 1 | race | new | `wind-synth` |
| `kart.engine.backfire` | `sfx_engine_backfire` | sfx | engine | 1 | - | 60 | 3 | race | new | - |
| `kart.reverse` | `syn_kart_reverse` | sfx | engine | 1 | loop | 60 | 1 | race | synth | - |

- `wind_speed_loop`: Local player only; gain and bandpass follow k.speed (silent below 15 m/s).
- `sfx_engine_backfire`: Throttle lift above 70% speed, kart and heavy families only, 1.5 s cooldown per seat.
- `syn_kart_reverse`: No file: reverse = the family idle/low loop at playbackRate 0.8 plus a quiet 1.2 kHz sine beeper (0.4 s on/off), local player only.

## 3. Tyres and surfaces

Surface comes from an audio-side table keyed by `track.id` × sector (`sectorFinishes`, `routeLook`), with
`k.offroad` → gravel, `distanceToIce == 0` → ice and `wetAt > 0.3` → water overriding it.

| Surface | Circuits / where | Loop |
|---|---|---|
| asphalt / concrete | default everywhere | `sfx_surface_asphalt_loop` |
| cobble / setts | 04 setts sectors, 09 calçada shoulder (Rio) and old-town sectors | `sfx_surface_cobble_loop` |
| metal deck plates | 05 alloy deck, 06 circuit plates, 07 quay and lock chamber, 01 Switch Bridge | `sfx_surface_metal_loop` |
| wood planks | 03 plank bridge deck, 08 forest boardwalk | `sfx_surface_wood_loop` |
| dirt / gravel shoulder | `k.offroad` anywhere | `sfx_surface_gravel_loop` |
| ice | 02 ice stretches | `sfx_surface_ice_loop` |
| puddle / water | 01, 03, 06, 07, 08, 09 wet patches | `sfx_surface_water_loop` + `sfx_surface_splash` on entry |

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `kart.surface.asphalt` | `sfx_surface_asphalt_loop` | sfx | player | 1 | loop | 70 | 6 | race | new | - |
| `kart.surface.concrete` | `sfx_surface_asphalt_loop` | sfx | player | 1 | loop | 70 | 6 | race | new | - |
| `kart.surface.cobble` | `sfx_surface_cobble_loop` | sfx | player | 1 | loop | 70 | 6 | race | new | - |
| `kart.surface.metal` | `sfx_surface_metal_loop` | sfx | player | 1 | loop | 70 | 6 | race | new | - |
| `kart.surface.wood` | `sfx_surface_wood_loop` | sfx | player | 1 | loop | 70 | 6 | race | new | - |
| `kart.surface.gravel` | `sfx_surface_gravel_loop` | sfx | player | 1 | loop | 75 | 6 | race | new | - |
| `kart.offroad` | `sfx_surface_gravel_loop` | sfx | player | 1 | loop | 75 | 6 | race | new | - |
| `kart.surface.ice` | `sfx_surface_ice_loop` | sfx | player | 1 | loop | 70 | 6 | race | new | - |
| `kart.surface.wet` | `sfx_surface_water_loop` | sfx | player | 1 | loop | 70 | 6 | race | new | - |
| `kart.splash` | `sfx_surface_splash` | sfx | player | 1 | - | 72 | 3 | race | new | - |

- `sfx_surface_asphalt_loop`: Gain and playbackRate follow k.speed; crossfade with the other surface loops over 120 ms.
- `sfx_surface_cobble_loop`: Circuit 04 setts sectors, 09 calcada.
- `sfx_surface_metal_loop`: Circuit 05 alloy deck, 06 circuit plates, 07 quay steel.
- `sfx_surface_wood_loop`: Circuit 03 plank bridge deck, 08 forest boardwalks.
- `sfx_surface_gravel_loop`: k.offroad on any circuit.
- `sfx_surface_ice_loop`: Gain = 1 - clamp(distanceToIce/4). Circuit 02.
- `sfx_surface_water_loop`: Gain = track.wetAt(s,x). Circuits 01, 03, 06, 07, 08, 09.
- `sfx_surface_splash`: When wetAt rises above 0.3; scale gain by speed.

## 4. Drift

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `kart.drift.start` | `sfx_drift_start` | sfx | player | 2 | - | 80 | 3 | race | new | - |
| `kart.drift.loop` | `sfx_drift_squeal_loop` | sfx | player | 1 | loop | 78 | 4 | race | new | - |
| `kart.drift.charge.loop` | `sfx_drift_sparks_loop` | sfx | player | 1 | loop | 74 | 2 | race | new | - |
| `kart.drift.charge.good` | `sfx_drift_charge_good` | sfx | player | 1 | - | 82 | 1 | race | new | `boost` |
| `kart.drift.charge.perfect` | `sfx_drift_charge_perfect` | sfx | player | 1 | - | 84 | 1 | race | new | `boost` |
| `kart.drift.release.good` | `sfx_drift_release_good` | sfx | player | 1 | - | 85 | 3 | race | new | `boost` |
| `kart.launch.good` | `sfx_drift_release_good` | sfx | player | 1 | - | 85 | 3 | race | new | `boost` |
| `kart.boost.air` | `sfx_drift_release_good` | sfx | player | 1 | - | 85 | 3 | race | new | `boost` |
| `kart.boost.trick` | `sfx_drift_release_good` | sfx | player | 1 | - | 85 | 3 | race | new | `boost` |
| `kart.drift.release.perfect` | `sfx_drift_release_perfect` | sfx | player | 1 | - | 88 | 3 | race | new | `boost` |
| `kart.drift.fail` | `sfx_drift_fail` | sfx | player | 1 | - | 75 | 2 | race | new | - |
| `item.miss` | `sfx_drift_fail` | sfx | player | 1 | - | 75 | 2 | race | new | - |

- `sfx_drift_start`: On k.slideId change. Pan by driftDirection (local player only).
- `sfx_drift_squeal_loop`: While k.sliding. Gain by |slipAngle|; on ice/gravel/wet lowpass 1.5 kHz and -6 dB (surface loop carries it).
- `sfx_drift_sparks_loop`: Local player only. Gain by b.meter; playbackRate 1.0 / 1.12 / 1.25 for none / GOOD / PERFECT.
- `sfx_drift_release_good`: Pips 1-3: playbackRate 1.0 / 1.06 / 1.12.
- `sfx_drift_fail`: TOO EARLY / TOO LATE feedback, and item "miss:" cues (e.g. Soda Siphon with no target).

## 5. Boost

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `kart.boost.pad` | `sfx_boost_pad` | sfx | player | 1 | - | 85 | 3 | race | new | `boost` |
| `kart.boost.strip` | `sfx_boost_pad` | sfx | player | 1 | - | 85 | 3 | race | new | `boost` |
| `item.soda.use` | `sfx_boost_soda` | sfx | player | 2 | - | 85 | 3 | race | new | - |
| `item.triple.use` | `sfx_boost_soda` | sfx | player | 2 | - | 85 | 3 | race | new | - |
| `item.comet.use` | `sfx_boost_super` | sfx | player | 1 | - | 90 | 2 | race | new | - |
| `kart.boost.super` | `sfx_boost_super` | sfx | player | 1 | - | 90 | 2 | race | new | - |
| `kart.boost.loop` | `sfx_boost_flame_loop` | sfx | player | 1 | loop | 80 | 6 | race | new | - |
| `kart.slipstream.loop` | `sfx_boost_draft_loop` | sfx | player | 1 | loop | 65 | 1 | race | new | - |
| `kart.slipstream.release` | `sfx_boost_slipstream_release` | sfx | player | 1 | - | 82 | 2 | race | new | - |
| `kart.launch.perfect` | `sfx_boost_launch_perfect` | sfx | player | 1 | - | 92 | 2 | race | new | - |
| `kart.launch.overrev` | `sfx_boost_launch_overrev` | sfx | player | 1 | - | 90 | 2 | race | new | - |

- `sfx_boost_pad`: Detected by b.ignition jumping with no other boost event that tick. Express Lane strips too.
- `sfx_boost_soda`: Triple Soda: one per charge, round-robin.
- `sfx_boost_super`: Comet Candy. Layer sfx_item_shield_up + sfx_item_shield_loop.
- `sfx_boost_flame_loop`: While b.tier > 0 (or b.plume): gain 0.6 / 1.0 for tier 1 / 2, release 250 ms.
- `sfx_boost_draft_loop`: Local player only; gain = a.draft.
- `sfx_boost_slipstream_release`: Notice SLIPSTREAM.
- `sfx_boost_launch_perfect`: GOOD LAUNCH uses sfx_drift_release_good.

## 6. Air

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `kart.air.launch` | `sfx_air_launch` | sfx | player | 1 | - | 76 | 3 | race | new | - |
| `kart.air.hop` | `sfx_air_hop` | sfx | player | 1 | - | 70 | 3 | race | new | - |
| `item.box.shake` | `sfx_air_hop` | sfx | player | 1 | - | 70 | 3 | race | new | - |
| `kart.air.trick` | `sfx_air_trick` | sfx | player | 1 | - | 80 | 2 | race | new | - |
| `kart.air.land.light` | `sfx_air_land_light` | sfx | player | 3 | - | 75 | 4 | race | new | - |
| `kart.air.land.heavy` | `sfx_air_land_heavy` | sfx | player | 1 | - | 85 | 3 | race | new | `bump` |
| `kart.air.sloppy` | `sfx_air_sloppy` | sfx | player | 1 | - | 80 | 2 | race | new | - |

- `sfx_air_launch`: grounded -> airborne with vy > 2 (not a drift hop).
- `sfx_air_hop`: k.hopping rising edge; Pop-Up Box shake-off hops.
- `sfx_air_trick`: Per trick; playbackRate 1.0 / 1.08 / 1.16 for trickCount 1..3.
- `sfx_air_land_light`: lastAirTime < 0.6 s; gain by min(1, lastAirTime/0.6).
- `sfx_air_land_heavy`: lastAirTime >= 0.6 s. Duck music -4 dB.
- `sfx_air_sloppy`: SLOPPY LANDING feedback; layer with land_heavy.

## 7. Collisions, by intensity

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `kart.bonk.light` | `sfx_kart_bonk_light` | sfx | player | 3 | - | 72 | 4 | race | new | `bump` |
| `kart.bonk.heavy` | `sfx_kart_bonk_heavy` | sfx | player | 1 | - | 84 | 3 | race | new | `bump` |
| `kart.wall.light` | `sfx_wall_thud_light` | sfx | player | 3 | - | 72 | 3 | race | new | `bump` |
| `kart.wall.heavy` | `sfx_wall_thud_heavy` | sfx | player | 1 | - | 86 | 2 | race | new | `bump` |
| `kart.wall.scrape` | `sfx_wall_scrape_loop` | sfx | player | 1 | loop | 74 | 3 | race | new | - |
| `kart.fixture.hit` | `sfx_fixture_hit` | sfx | player | 1 | - | 86 | 2 | race | new | `bump` |
| `item.obstacle.hit` | `sfx_fixture_hit` | sfx | player | 1 | - | 86 | 2 | race | new | `bump` |
| `kart.spinout` | `sfx_kart_spinout` | sfx | player | 1 | - | 84 | 3 | race | new | - |
| `kart.stun` | `sfx_kart_stun` | sfx | player | 1 | - | 70 | 2 | race | new | - |
| `kart.fall` | `sfx_kart_fall` | sfx | player | 1 | - | 85 | 2 | race | new | - |
| `kart.respawn` | `sfx_kart_respawn` | sfx | player | 1 | - | 80 | 2 | race | new | - |

- `sfx_kart_bonk_light`: kartImpact/bumpVelocity closing speed < 6 m/s. Per-pair cooldown 0.25 s.
- `sfx_kart_bonk_heavy`: Closing speed >= 6 m/s. Duck music -4 dB.
- `sfx_wall_thud_light`: wallCooldown rising edge with wallImpact < 0.5. Replaces the 18 Hz bump buzz.
- `sfx_wall_thud_heavy`: RAIL HIT feedback or wallImpact >= 0.5. Duck music -4 dB.
- `sfx_wall_scrape_loop`: While wallCooldown re-arms on 2+ consecutive impacts; fade out 120 ms after the last.
- `sfx_fixture_hit`: DRUM HIT / DOOR HIT / OBSTACLE HIT notices and cue hit:obstacle.
- `sfx_kart_spinout`: stunRemaining rising edge; layer sfx_kart_stun.
- `sfx_kart_fall`: k.fall appears.
- `sfx_kart_respawn`: k.rescues increments.

## 8. Items

Per item (all 20 plus the Barrage blasters). "—" means no sound of its own beyond the shared ones.

| Item (model) | Use | Flight / live loop | Bounce | Hit on a rival | Other |
|---|---|---|---|---|---|
| Soda Turbo (`soda`) | `sfx_boost_soda` | — | — | — | `sfx_boost_flame_loop` while boosting |
| Bumper Ball (`ball`) | `sfx_item_throw` | `sfx_item_ball_roll_loop` | `sfx_item_ball_bounce` | `sfx_item_hit` | |
| Bubble Wrap (`bubble`) | `sfx_item_shield_up` | `sfx_item_shield_loop` | — | — | block `sfx_item_block`, end `sfx_item_shield_pop` |
| Sticky Blob (`slip`) | `sfx_item_slip_drop` | — | — | `sfx_item_slip_hit` | |
| Pop-Up Box (`box`) | `sfx_item_drop` | — | — | `sfx_item_popbox_attach` | shake hops `sfx_air_hop`, release (`hit:pop`) `sfx_item_shield_pop` |
| Homing Cursor (`cursor`) | `sfx_item_cursor_launch` | `sfx_item_cursor_loop` | — | `sfx_item_zap_hit` | target hears `sfx_item_incoming_loop` (rate 0.85) |
| Bass Speaker (`speaker`) | `sfx_item_speaker_pulse` | — | — | same (`blast:pulse`) | music duck −4 dB |
| Tow Cable (`spool`) | `sfx_item_cable_fire` | `sfx_item_cable_reel_loop` | — | — | hook latch = `cable_fire` at rate 1.2 |
| Triple Soda (`triple`) | `sfx_boost_soda` ×3 (round-robin) | — | — | — | |
| Express Lane (`strip`) | `sfx_item_strip_lay` | — | — | — | driving over = `sfx_boost_pad` |
| Ricochet Disc (`disc`) | `sfx_item_disc_throw` | `sfx_item_disc_loop` | `sfx_item_disc_ricochet` | `sfx_item_hit` | |
| Confetti Fan (`fan`, 3 `bolt`s) | `sfx_item_fan_fire` | — | — | `sfx_item_candy_hit` | |
| Jelly Lob (`lob`) | `sfx_item_throw` | — | — | `sfx_item_lob_burst` | `blast:lob` = `sfx_item_lob_burst` |
| Return Ring (`ring`) | `sfx_item_throw` | `sfx_item_ring_loop` | — | `sfx_item_hit` | |
| Static Puck (`puck`) | `sfx_item_drop` | — | — | `sfx_item_puck_zap` | arms `sfx_item_puck_arm`; `blast:puck` = zap |
| Broom Bot (`broom`) | `sfx_item_broom_loop` (fade-in) | same, 2.8 s | — | — | sweeps (`clear:`) `sfx_item_intercept` |
| Spring Shoes (`spring`) | `sfx_item_spring_launch` | — | — | — | landing uses the air landings |
| Soda Siphon (`siphon`) | `sfx_item_siphon_beam` | — | — | same | no target (`miss:`) `sfx_drift_fail`; blocked `sfx_item_block` |
| Relay Rocket (`rocket`) | `sfx_item_rocket_launch` | `sfx_item_rocket_loop` | — | `sfx_item_rocket_blast` | target hears `sfx_item_incoming_loop` |
| Comet Candy (`comet`) | `sfx_boost_super` + `sfx_item_shield_up` | `sfx_item_shield_loop` | — | — | |
| Barrage blasters (`lightbolt`) | `sfx_item_lightbolt_fire` ×2 | — | — | `sfx_item_zap_hit` | |
| Item box / sky box | `sfx_item_box_smash` | — | — | — | roulette `sfx_item_roulette_tick` → `sfx_item_roulette_reveal` |
| Track obstacle (`hit:obstacle`) | — | — | — | `sfx_fixture_hit` | |

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `item.ball.bounce` | `sfx_item_ball_bounce` | sfx | items | 2 | - | 65 | 4 | race | new | - |
| `item.ball.hit` | `sfx_item_hit` | sfx | items | 1 | - | 85 | 3 | race | new | - |
| `item.ball.loop` | `sfx_item_ball_roll_loop` | sfx | items | 1 | loop | 55 | 4 | race | new | - |
| `item.ball.use` | `sfx_item_throw` | sfx | items | 1 | - | 75 | 3 | race | new | - |
| `item.block` | `sfx_item_block` | sfx | items | 1 | - | 85 | 2 | race | new | - |
| `item.bolt.hit` | `sfx_item_candy_hit` | sfx | items | 1 | - | 82 | 3 | race | new | - |
| `item.bolt.hit.zap` | `sfx_item_zap_hit` | sfx | items | 1 | - | 85 | 3 | race | new | - |
| `item.box.hit` | `sfx_item_popbox_attach` | sfx | items | 1 | - | 82 | 2 | race | new | - |
| `item.box.shake` | `sfx_air_hop` | sfx | player | 1 | - | 70 | 3 | race | new | - |
| `item.box.use` | `sfx_item_drop` | sfx | items | 1 | - | 70 | 3 | race | new | - |
| `item.broom.loop` | `sfx_item_broom_loop` | sfx | items | 1 | loop | 65 | 2 | race | new | - |
| `item.broom.use` | `sfx_item_broom_loop` | sfx | items | 1 | loop | 65 | 2 | race | new | - |
| `item.bubble.use` | `sfx_item_shield_up` | sfx | items | 1 | - | 80 | 2 | race | new | - |
| `item.cable.hook` | `sfx_item_cable_fire` | sfx | items | 1 | - | 80 | 2 | race | new | - |
| `item.cable.loop` | `sfx_item_cable_reel_loop` | sfx | items | 1 | loop | 65 | 2 | race | new | - |
| `item.clear` | `sfx_item_intercept` | sfx | items | 1 | - | 72 | 3 | race | new | - |
| `item.comet.use` | `sfx_boost_super` | sfx | player | 1 | - | 90 | 2 | race | new | - |
| `item.cursor.hit` | `sfx_item_zap_hit` | sfx | items | 1 | - | 85 | 3 | race | new | - |
| `item.cursor.loop` | `sfx_item_cursor_loop` | sfx | items | 1 | loop | 65 | 4 | race | new | - |
| `item.cursor.use` | `sfx_item_cursor_launch` | sfx | items | 1 | - | 80 | 2 | race | new | - |
| `item.disc.bounce` | `sfx_item_disc_ricochet` | sfx | items | 2 | - | 68 | 4 | race | new | - |
| `item.disc.hit` | `sfx_item_hit` | sfx | items | 1 | - | 85 | 3 | race | new | - |
| `item.disc.loop` | `sfx_item_disc_loop` | sfx | items | 1 | loop | 60 | 4 | race | new | - |
| `item.disc.use` | `sfx_item_disc_throw` | sfx | items | 1 | - | 75 | 2 | race | new | - |
| `item.fan.use` | `sfx_item_fan_fire` | sfx | items | 1 | - | 80 | 2 | race | new | - |
| `item.hit` | `sfx_item_hit` | sfx | items | 1 | - | 85 | 3 | race | new | - |
| `item.incoming.cursor` | `sfx_item_incoming_loop` | sfx | items | 1 | loop | 92 | 1 | race | new | - |
| `item.incoming.rocket` | `sfx_item_incoming_loop` | sfx | items | 1 | loop | 92 | 1 | race | new | - |
| `item.intercept` | `sfx_item_intercept` | sfx | items | 1 | - | 72 | 3 | race | new | - |
| `item.lightbolt.hit` | `sfx_item_zap_hit` | sfx | items | 1 | - | 85 | 3 | race | new | - |
| `item.lightbolt.muzzle` | `sfx_item_lightbolt_fire` | sfx | items | 2 | - | 78 | 4 | race | new | - |
| `item.lob.blast` | `sfx_item_lob_burst` | sfx | items | 1 | - | 84 | 2 | race | new | - |
| `item.lob.hit` | `sfx_item_lob_burst` | sfx | items | 1 | - | 84 | 2 | race | new | - |
| `item.lob.use` | `sfx_item_throw` | sfx | items | 1 | - | 75 | 3 | race | new | - |
| `item.miss` | `sfx_drift_fail` | sfx | player | 1 | - | 75 | 2 | race | new | - |
| `item.obstacle.hit` | `sfx_fixture_hit` | sfx | player | 1 | - | 86 | 2 | race | new | `bump` |
| `item.pickup.smash` | `sfx_item_box_smash` | sfx | items | 3 | - | 78 | 4 | race | new | - |
| `item.pop.hit` | `sfx_item_shield_pop` | sfx | items | 1 | - | 80 | 3 | race | new | - |
| `item.puck.arm` | `sfx_item_puck_arm` | sfx | items | 1 | - | 70 | 3 | race | new | - |
| `item.puck.blast` | `sfx_item_puck_zap` | sfx | items | 1 | - | 86 | 2 | race | new | - |
| `item.puck.hit` | `sfx_item_puck_zap` | sfx | items | 1 | - | 86 | 2 | race | new | - |
| `item.puck.use` | `sfx_item_drop` | sfx | items | 1 | - | 70 | 3 | race | new | - |
| `item.pulse.blast` | `sfx_item_speaker_pulse` | sfx | items | 1 | - | 88 | 2 | race | new | - |
| `item.pulse.hit` | `sfx_item_speaker_pulse` | sfx | items | 1 | - | 88 | 2 | race | new | - |
| `item.ring.hit` | `sfx_item_hit` | sfx | items | 1 | - | 85 | 3 | race | new | - |
| `item.ring.loop` | `sfx_item_ring_loop` | sfx | items | 1 | loop | 62 | 3 | race | new | - |
| `item.ring.use` | `sfx_item_throw` | sfx | items | 1 | - | 75 | 3 | race | new | - |
| `item.rocket.blast` | `sfx_item_rocket_blast` | sfx | items | 1 | - | 90 | 2 | race | new | - |
| `item.rocket.hit` | `sfx_item_rocket_blast` | sfx | items | 1 | - | 90 | 2 | race | new | - |
| `item.rocket.loop` | `sfx_item_rocket_loop` | sfx | items | 1 | loop | 75 | 2 | race | new | - |
| `item.rocket.use` | `sfx_item_rocket_launch` | sfx | items | 1 | - | 86 | 2 | race | new | - |
| `item.roulette.reveal` | `sfx_item_roulette_reveal` | sfx | items | 1 | - | 70 | 1 | race | new | - |
| `item.roulette.tick` | `sfx_item_roulette_tick` | sfx | items | 1 | - | 60 | 2 | race | new | - |
| `item.shield.loop` | `sfx_item_shield_loop` | sfx | items | 1 | loop | 60 | 4 | race | new | - |
| `item.shield.pop` | `sfx_item_shield_pop` | sfx | items | 1 | - | 80 | 3 | race | new | - |
| `item.siphon.block` | `sfx_item_block` | sfx | items | 1 | - | 85 | 2 | race | new | - |
| `item.siphon.hit` | `sfx_item_siphon_beam` | sfx | items | 1 | - | 82 | 2 | race | new | - |
| `item.siphon.use` | `sfx_item_siphon_beam` | sfx | items | 1 | - | 82 | 2 | race | new | - |
| `item.skybox.smash` | `sfx_item_box_smash` | sfx | items | 3 | - | 78 | 4 | race | new | - |
| `item.slip.hit` | `sfx_item_slip_hit` | sfx | items | 1 | - | 82 | 3 | race | new | - |
| `item.slip.use` | `sfx_item_slip_drop` | sfx | items | 1 | - | 70 | 3 | race | new | - |
| `item.soda.use` | `sfx_boost_soda` | sfx | player | 2 | - | 85 | 3 | race | new | - |
| `item.speaker.use` | `sfx_item_speaker_pulse` | sfx | items | 1 | - | 88 | 2 | race | new | - |
| `item.spool.use` | `sfx_item_cable_fire` | sfx | items | 1 | - | 80 | 2 | race | new | - |
| `item.spring.use` | `sfx_item_spring_launch` | sfx | items | 1 | - | 82 | 2 | race | new | - |
| `item.strip.use` | `sfx_item_strip_lay` | sfx | items | 1 | - | 75 | 2 | race | new | - |
| `item.triple.use` | `sfx_boost_soda` | sfx | player | 2 | - | 85 | 3 | race | new | - |
| `kart.air.hop` | `sfx_air_hop` | sfx | player | 1 | - | 70 | 3 | race | new | - |
| `kart.boost.super` | `sfx_boost_super` | sfx | player | 1 | - | 90 | 2 | race | new | - |
| `kart.drift.fail` | `sfx_drift_fail` | sfx | player | 1 | - | 75 | 2 | race | new | - |
| `kart.fixture.hit` | `sfx_fixture_hit` | sfx | player | 1 | - | 86 | 2 | race | new | `bump` |

- `sfx_item_box_smash`: {type:"pickup"} and {type:"skyBox"} (sky box at playbackRate 1.15 + highpass 400 Hz). Rivals at -6 dB.
- `sfx_item_roulette_tick`: Local player only; on each pickupPreview change; playbackRate rises 1.0 -> 1.3 over the 1.5 s spin.
- `sfx_item_incoming_loop`: While a.incoming is set (local player). Cursor: playbackRate 0.85.
- `sfx_item_hit`: Generic item hit. Layer sfx_kart_spinout when stunned.
- `sfx_item_block`: cue block:<effect>. Then sfx_item_shield_pop.
- `sfx_item_intercept`: cue intercept:<type> and clear:<type> (Broom Bot sweeps).
- `sfx_item_ball_roll_loop`: Spatial, per live ball object.
- `sfx_item_ball_bounce`: cue bounce:ball. Spatial.
- `sfx_item_shield_loop`: While a.shield > 0. Spatial for rivals.
- `sfx_item_shield_pop`: Shield ends (blocked or timed out) and hit:pop (BOX POP).
- `sfx_item_popbox_attach`: hit:box (HOP TWICE!). Shake-off hops use sfx_air_hop; release uses sfx_item_shield_pop.
- `sfx_item_cursor_loop`: Spatial, per live cursor object.
- `sfx_item_speaker_pulse`: blast:pulse. Duck music -4 dB.
- `sfx_item_cable_fire`: Hook latch = same sample at playbackRate 1.2.
- `sfx_item_cable_reel_loop`: While the cable object lives.
- `sfx_item_strip_lay`: Driving over a strip plays sfx_boost_pad.
- `sfx_item_disc_loop`: Spatial, per live disc.
- `sfx_item_lob_burst`: blast:lob, spatial.
- `sfx_item_ring_loop`: Spatial, per live ring.
- `sfx_item_puck_arm`: When the puck arms (object state); spatial.
- `sfx_item_puck_zap`: blast:puck.
- `sfx_item_broom_loop`: 2.8 s; 150 ms fade-in acts as the deploy sound.
- `sfx_item_rocket_loop`: Spatial, per live rocket.
- `sfx_item_rocket_blast`: Duck music -4 dB.
- `sfx_item_lightbolt_fire`: muzzle:lightbolt fires twice: round-robin.

## 9. Sky Lanes

Flight wind is `wind_sky_stream` (generated). Obstacle loops are spatial emitters on the obstacle objects of the
current lap's layout (`track.sky.lanes[i].layouts[lap-1].obstacles`), nearest 3 per type. Pylons, squeeze,
split and debris have no loop; hitting them plays `sfx_sky_scrape` or `sfx_sky_crash`.

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `sky.wind` | `wind_sky_stream` | sfx | player | 1 | loop | 70 | 1 | race | new | `wind-synth` |
| `sky.catapult` | `sfx_sky_catapult` | sfx | player | 1 | - | 92 | 2 | race | new | `launch` |
| `sky.cell` | `sfx_sky_cell` | sfx | player | 1 | - | 75 | 3 | race | new | `cell` |
| `sky.mega` | `sfx_sky_mega` | sfx | player | 1 | - | 82 | 1 | race | new | `mega` |
| `sky.tier.up` | `sfx_sky_tier_up` | sfx | player | 1 | - | 84 | 1 | race | new | `tier` |
| `sky.tier.down` | `sfx_sky_tier_down` | sfx | player | 1 | - | 80 | 1 | race | new | - |
| `sky.carve` | `sfx_sky_carve_loop` | sfx | player | 1 | loop | 70 | 1 | race | new | - |
| `sky.roll` | `sfx_sky_roll` | sfx | player | 1 | - | 80 | 2 | race | new | - |
| `sky.scrape` | `sfx_sky_scrape` | sfx | player | 1 | - | 80 | 2 | race | new | - |
| `sky.clipped` | `sfx_sky_scrape` | sfx | player | 1 | - | 80 | 2 | race | new | - |
| `sky.crash` | `sfx_sky_crash` | sfx | player | 1 | - | 90 | 2 | race | new | `crash` |
| `sky.rammed` | `sfx_sky_ram` | sfx | player | 1 | - | 84 | 2 | race | new | `crash` |
| `sky.ram` | `sfx_sky_ram` | sfx | player | 1 | - | 84 | 2 | race | new | `crash` |
| `sky.touchdown` | `sfx_sky_touchdown` | sfx | player | 1 | - | 84 | 2 | race | new | - |
| `sky.crossing.warn` | `sfx_sky_crossing_warn` | sfx | world | 1 | - | 82 | 1 | race | new | - |
| `sky.crossing.plane` | `sfx_sky_flyby_plane` | sfx | world | 1 | - | 70 | 1 | race | new | - |
| `sky.crossing.birds` | `sfx_sky_flyby_flock` | sfx | world | 1 | - | 70 | 1 | race | new | - |
| `sky.crossing.satellite` | `sfx_sky_flyby_satellite` | sfx | world | 1 | - | 70 | 1 | race | new | - |
| `sky.obstacle.fan` | `sfx_sky_fan_loop` | sfx | world | 1 | loop | 50 | 3 | race | new | - |
| `sky.obstacle.sweeper` | `sfx_sky_sweeper_loop` | sfx | world | 1 | loop | 50 | 3 | race | new | - |
| `sky.obstacle.shutter` | `sfx_sky_shutter_loop` | sfx | world | 1 | loop | 50 | 3 | race | new | - |

- `wind_sky_stream`: Local player while k.flying; gain .5 + .5 x rush, playbackRate 0.9-1.15 by b.skyTier.
- `sfx_sky_catapult`: k.flying rising edge. Crossfade wind_speed_loop -> wind_sky_stream.
- `sfx_sky_cell`: b.skyCells rises; playbackRate 1 + 0.06 x chain (cap 1.6).
- `sfx_sky_carve_loop`: Local player; gain by |k.skyCarve|.
- `sfx_sky_roll`: k.rollTime rising edge; pan sweeps with rollDir.
- `sfx_sky_scrape`: k.skyScrape latch and notice CLIPPED.
- `sfx_sky_crash`: Notice CRASH, and item hits in flight (tumble). Duck music -4 dB.
- `sfx_sky_touchdown`: k.flying falling edge. Crossfade wind back to wind_speed_loop.
- `sfx_sky_crossing_warn`: When the player passes the crossing warn s.
- `sfx_sky_flyby_plane`: Spatial on the crossing part.
- `sfx_sky_fan_loop`: Spatial emitter per fan obstacle.

## 10. Race flow

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `race.lap.final` | `stg_final_lap` | music | music | 1 | - | 100 | 1 | race | new | `final` |
| `race.results.win` | `stg_finish_win` | music | music | 1 | - | 100 | 1 | boot | new | `go` |
| `race.results.podium` | `stg_finish_podium` | music | music | 1 | - | 100 | 1 | boot | new | `go` |
| `race.results.other` | `stg_finish_other` | music | music | 1 | - | 100 | 1 | boot | new | `go` |
| `race.record` | `stg_new_record` | music | music | 1 | - | 100 | 1 | boot | new | - |
| `race.countdown.3` | `sfx_race_count` | sfx | world | 1 | - | 90 | 1 | boot | new | `count` |
| `race.countdown.2` | `sfx_race_count` | sfx | world | 1 | - | 90 | 1 | boot | new | `count` |
| `race.countdown.1` | `sfx_race_count` | sfx | world | 1 | - | 90 | 1 | boot | new | `count` |
| `race.go` | `sfx_race_go` | sfx | world | 1 | - | 95 | 1 | boot | new | `go` |
| `race.lap` | `sfx_race_lap` | ui | ui | 1 | - | 70 | 1 | race | new | `go` |
| `race.split.ahead` | `sfx_race_split_ahead` | ui | ui | 1 | - | 55 | 1 | race | new | - |
| `race.split.behind` | `sfx_race_split_behind` | ui | ui | 1 | - | 55 | 1 | race | new | - |
| `race.position.gain` | `sfx_race_position_gain` | ui | ui | 1 | - | 65 | 1 | race | new | - |
| `race.position.lose` | `sfx_race_position_lose` | ui | ui | 1 | - | 60 | 1 | race | new | - |
| `race.finish.cross` | `sfx_race_finish_line` | sfx | world | 1 | - | 95 | 1 | race | new | `go` |
| `race.hazard.ice` | `sfx_race_hazard_warning` | ui | ui | 1 | - | 55 | 1 | race | new | - |
| `race.hazard.wet` | `sfx_race_hazard_warning` | ui | ui | 1 | - | 55 | 1 | race | new | - |
| `amb.crowd.finish` | `amb_crowd_finish_roar` | ambience | ambience | 1 | - | 70 | 1 | track01, track02, track03 | new | - |

- `stg_final_lap`: Final lap sting; ducks the song -8 dB, then the final-lap percussion layer joins the song on the next bar.
- `stg_finish_win`: Results, 1st place.
- `stg_finish_podium`: Results, 2nd-3rd place.
- `stg_finish_other`: Results, 4th and below; also Time Trial finish without a record.
- `stg_new_record`: Personal best (main.js "beat"); plays after the result stinger.
- `sfx_race_count`: Same sample for 3, 2 and 1. Preload in boot scope so the first beep is never lost.
- `sfx_race_position_gain`: Debounce: one per 0.6 s, and only after the new position holds for 2 ticks.
- `sfx_race_position_lose`: Same debounce as position_gain.
- `sfx_race_finish_line`: Online: only on the confirmed finish. Layer amb_crowd_finish_roar on 01-03.
- `sfx_race_hazard_warning`: Once per hazard: distanceToIce < 60 m or distanceToWet < 48 m, local player only.

Results: 1st → `stg_finish_win`, 2nd–3rd → `stg_finish_podium`, else `stg_finish_other`; Time Trial uses
`stg_finish_other` and `stg_new_record` when `beat`. After the stinger the director goes to `music.menu`.

## 11. Ambience per circuit

One bed per circuit (Seven Wonders: one per district, crossfaded 3 s on district change) on the ambience bus at
−24 LUFS, plus spatial emitters. Beds start at the countdown with a 2 s fade-in and stop on leaving the race.

| Circuit | Bed | Emitters / one-shots |
|---|---|---|
| 01 Test Track 01 | `amb_track01_bed` | `amb_crowd_grandstand_loop`, `amb_crowd_cheer`, `amb_crowd_finish_roar`, `amb_track01_drum_loop` (Rolling Drum) |
| 02 Crestline Ridge | `amb_track02_bed` | grandstand crowd set; flock crossing (`sfx_sky_flyby_flock`) |
| 03 Switchback Summit | `amb_track03_bed` | grandstand crowd set; `amb_waterfall_loop` |
| 04 Crown & Cloister | `amb_track04_bed` | `amb_track04_bells` (abbey), `amb_track04_watermill_loop` |
| 05 Selene Station | `amb_track05_bed` | `amb_track05_habitat_loop` (lunar habitat hum) |
| 06 Neon Grid | `amb_track06_bed` (city hum) | `amb_track06_monorail_pass` |
| 07 Breakwater Sound | `amb_track07_bed` | `amb_track07_surf_loop`, `amb_track07_gulls`, `amb_track07_buoy_bell` |
| 08 Ceiba Run | `amb_track08_bed` | `amb_waterfall_loop` (two-tier fall), `amb_track08_tunnel_loop` (Orchid Falls tunnel) |
| 09 Seven Wonders Rally | `amb_track09_rome` / `_petra` / `_agra` / `_greatwall` / `_machupicchu` / `_chichenitza` / `_rio` | `amb_track07_gulls` in the Rio district |

Switch Bridge hydraulics and the Loading Dock door (01) have no sounds of their own in this pass; hitting
them plays `sfx_fixture_hit`.

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `amb.track01.bed` | `amb_track01_bed` | ambience | ambience | 1 | loop | 30 | 1 | track01 | new | - |
| `amb.track02.bed` | `amb_track02_bed` | ambience | ambience | 1 | loop | 30 | 1 | track02 | new | - |
| `amb.track03.bed` | `amb_track03_bed` | ambience | ambience | 1 | loop | 30 | 1 | track03 | new | - |
| `amb.track04.bed` | `amb_track04_bed` | ambience | ambience | 1 | loop | 30 | 1 | track04 | new | - |
| `amb.track05.bed` | `amb_track05_bed` | ambience | ambience | 1 | loop | 30 | 1 | track05 | new | - |
| `amb.track06.bed` | `amb_track06_bed` | ambience | ambience | 1 | loop | 30 | 1 | track06 | new | - |
| `amb.track07.bed` | `amb_track07_bed` | ambience | ambience | 1 | loop | 30 | 1 | track07 | new | - |
| `amb.track08.bed` | `amb_track08_bed` | ambience | ambience | 1 | loop | 30 | 1 | track08 | new | - |
| `amb.track09.district.rome` | `amb_track09_rome` | ambience | ambience | 1 | loop | 30 | 1 | track09 | new | - |
| `amb.track09.district.petra` | `amb_track09_petra` | ambience | ambience | 1 | loop | 30 | 1 | track09 | new | - |
| `amb.track09.district.agra` | `amb_track09_agra` | ambience | ambience | 1 | loop | 30 | 1 | track09 | new | - |
| `amb.track09.district.greatwall` | `amb_track09_greatwall` | ambience | ambience | 1 | loop | 30 | 1 | track09 | new | - |
| `amb.track09.district.machupicchu` | `amb_track09_machupicchu` | ambience | ambience | 1 | loop | 30 | 1 | track09 | new | - |
| `amb.track09.district.chichenitza` | `amb_track09_chichenitza` | ambience | ambience | 1 | loop | 30 | 1 | track09 | new | - |
| `amb.track09.district.rio` | `amb_track09_rio` | ambience | ambience | 1 | loop | 30 | 1 | track09 | new | - |
| `amb.crowd.grandstand` | `amb_crowd_grandstand_loop` | ambience | ambience | 1 | loop | 40 | 1 | track01, track02, track03 | new | - |
| `amb.crowd.cheer` | `amb_crowd_cheer` | ambience | ambience | 1 | - | 55 | 2 | track01, track02, track03 | new | - |
| `amb.crowd.finish` | `amb_crowd_finish_roar` | ambience | ambience | 1 | - | 70 | 1 | track01, track02, track03 | new | - |
| `amb.track01.drum` | `amb_track01_drum_loop` | ambience | ambience | 1 | loop | 45 | 1 | track01 | new | - |
| `amb.track04.bells` | `amb_track04_bells` | ambience | ambience | 1 | - | 45 | 1 | track04 | new | - |
| `amb.track04.watermill` | `amb_track04_watermill_loop` | ambience | ambience | 1 | loop | 40 | 1 | track04 | new | - |
| `amb.track05.habitat` | `amb_track05_habitat_loop` | ambience | ambience | 1 | loop | 40 | 1 | track05 | new | - |
| `amb.track06.monorail` | `amb_track06_monorail_pass` | ambience | ambience | 1 | - | 50 | 2 | track06 | new | - |
| `amb.track07.surf` | `amb_track07_surf_loop` | ambience | ambience | 1 | loop | 40 | 1 | track07 | new | - |
| `amb.track07.gulls` | `amb_track07_gulls` | ambience | ambience | 2 | - | 35 | 2 | track07, track09 | new | - |
| `amb.track09.rio.gulls` | `amb_track07_gulls` | ambience | ambience | 2 | - | 35 | 2 | track07, track09 | new | - |
| `amb.track07.buoy` | `amb_track07_buoy_bell` | ambience | ambience | 1 | - | 40 | 2 | track07 | new | - |
| `amb.track03.waterfall` | `amb_waterfall_loop` | ambience | ambience | 1 | loop | 45 | 2 | track03, track08 | new | - |
| `amb.track08.waterfall` | `amb_waterfall_loop` | ambience | ambience | 1 | loop | 45 | 2 | track03, track08 | new | - |
| `amb.track08.tunnel` | `amb_track08_tunnel_loop` | ambience | ambience | 1 | loop | 50 | 1 | track08 | new | - |

- `amb_track06_bed`: The "neon city hum" bed.
- `amb_track09_rome`: District bed: Colosseum. Two beds at most play at once (crossfade 3 s).
- `amb_track09_petra`: District bed: Petra. Two beds at most play at once (crossfade 3 s).
- `amb_track09_agra`: District bed: Taj Mahal. Two beds at most play at once (crossfade 3 s).
- `amb_track09_greatwall`: District bed: Great Wall at Mutianyu. Two beds at most play at once (crossfade 3 s).
- `amb_track09_machupicchu`: District bed: Machu Picchu. Two beds at most play at once (crossfade 3 s).
- `amb_track09_chichenitza`: District bed: Chichen Itza. Two beds at most play at once (crossfade 3 s).
- `amb_track09_rio`: District bed: Christ the Redeemer / Rio. Two beds at most play at once (crossfade 3 s).
- `amb_crowd_grandstand_loop`: Spatial emitter at each grandstand (01-03); distance rolloff 15-120 m.
- `amb_crowd_cheer`: When the player passes a grandstand within 40 m, or overtakes there. 6 s cooldown.
- `amb_crowd_finish_roar`: Fire together with race.finish.cross on 01-03 (layered under sfx_race_finish_line).
- `amb_track01_drum_loop`: Spatial at getFixtureState().drumX.
- `amb_track04_bells`: Spatial at the bell tower; once per lap as the player passes, plus every 40-70 s at random.
- `amb_track04_watermill_loop`: Spatial at the watermill wheel.
- `amb_track05_habitat_loop`: Spatial at each habitat (nearest 2).
- `amb_track06_monorail_pass`: Spatial on each shuttle when it comes within 60 m.
- `amb_track07_surf_loop`: Spatial along the breakwater (nearest point).
- `amb_track07_gulls`: Random every 8-20 s at a random position near the player.
- `amb_track07_buoy_bell`: Spatial at each bell buoy, every 4-9 s.
- `amb_waterfall_loop`: Spatial at the waterfall(s) on 03 and 08 (two-tier fall on 08).
- `amb_track08_tunnel_loop`: Inside orchidTunnelSpan: crossfade the bed to this and send engine/tyres to a short reverb (1.2 s).

## 12. UI and menus

UI sounds load in `boot` and need the AudioContext unlocked on the first pointer or key event anywhere
(including the gamepad's first button press), not only on race start.

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `ui.focus` | `ui_focus` | ui | ui | 3 | - | 40 | 2 | boot | new | `click` |
| `ui.slider` | `ui_focus` | ui | ui | 3 | - | 40 | 2 | boot | new | `click` |
| `ui.results.row` | `ui_focus` | ui | ui | 3 | - | 40 | 2 | boot | new | `click` |
| `ui.bind.capture` | `ui_focus` | ui | ui | 3 | - | 40 | 2 | boot | new | `click` |
| `ui.confirm` | `ui_confirm` | ui | ui | 1 | - | 55 | 2 | boot | new | `click` |
| `ui.back` | `ui_back` | ui | ui | 1 | - | 50 | 2 | boot | new | `click` |
| `ui.panel.close` | `ui_back` | ui | ui | 1 | - | 50 | 2 | boot | new | `click` |
| `ui.panel.open` | `ui_panel_open` | ui | ui | 1 | - | 45 | 2 | boot | new | - |
| `ui.toggle.on` | `ui_toggle` | ui | ui | 1 | - | 50 | 2 | boot | new | `click` |
| `ui.toggle.off` | `ui_toggle` | ui | ui | 1 | - | 50 | 2 | boot | new | `click` |
| `ui.circuit.select` | `ui_circuit_select` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.garage.swap` | `ui_garage_swap` | ui | ui | 2 | - | 50 | 2 | boot | new | - |
| `ui.garage.view` | `ui_garage_swap` | ui | ui | 2 | - | 50 | 2 | boot | new | - |
| `ui.driver.select` | `ui_driver_select` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.locked` | `ui_locked` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.bind.timeout` | `ui_locked` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.race.start` | `ui_start_race` | ui | ui | 1 | - | 60 | 2 | boot | new | - |
| `ui.pause` | `ui_pause` | ui | ui | 1 | - | 60 | 2 | boot | new | - |
| `ui.resume` | `ui_resume` | ui | ui | 1 | - | 60 | 2 | boot | new | - |
| `ui.bind.saved` | `ui_bind_saved` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.bind.swapped` | `ui_bind_saved` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.notice` | `ui_notice` | ui | ui | 1 | - | 45 | 2 | boot | new | - |
| `ui.radio.open` | `ui_radio_open` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.radio.line` | `ui_radio_open` | ui | ui | 1 | - | 55 | 2 | boot | new | - |
| `ui.radio.close` | `ui_radio_close` | ui | ui | 1 | - | 50 | 2 | boot | new | - |
| `ui.story.advance` | `ui_story_advance` | ui | ui | 1 | - | 45 | 2 | boot | new | - |
| `ui.story.unlock` | `ui_story_unlock` | ui | ui | 1 | - | 65 | 2 | boot | new | - |
| `ui.story.flash` | `ui_story_unlock` | ui | ui | 1 | - | 65 | 2 | boot | new | - |
| `ui.car.unlock` | `ui_story_unlock` | ui | ui | 1 | - | 65 | 2 | boot | new | - |

- `ui_focus`: Round-robin; also used for volume-slider notches, results rows and the controller-capture prompt.
- `ui_back`: Also closes panels (no separate close sound).
- `ui_toggle`: Off = same sample at playbackRate 0.85.
- `ui_garage_swap`: Cycling 51 cars repeats this often: round-robin.
- `ui_radio_open`: Plays on each new radio line (pageStory line change).

## 13. Story stingers

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `story.clockpart` | `stg_clock_part` | music | music | 1 | - | 100 | 1 | menu | new | - |
| `story.spacetime` | `stg_spacetime_car` | music | music | 1 | - | 100 | 1 | menu | new | - |

## 14. Music

Songs, the final-lap layer and the menu theme are on the music bus inside Web Audio (no more bare
`HTMLAudioElement`). Transitions quantise to the next bar using `bpm` and `beatsPerBar`.

| Event (trigger) | Sound id | Bus | Group | Var | Loop | Pri | Max | Scope | Status | Synth fallback |
|---|---|---|---|---|---|---|---|---|---|---|
| `music.race.track01` | `mus_song_green_light_shuffle` | music | music | 1 | loop | 100 | 1 | track01 | existing | - |
| `music.race.track02` | `mus_song_black_ice_relay` | music | music | 1 | loop | 100 | 1 | track02 | existing | - |
| `music.race.track03` | `mus_song_granite_hairpin` | music | music | 1 | loop | 100 | 1 | track03 | existing | - |
| `music.race.track04` | `mus_song_gargoyle_gallop` | music | music | 1 | loop | 100 | 1 | track04 | existing | - |
| `music.race.track05` | `mus_song_low_gravity_pocket` | music | music | 1 | loop | 100 | 1 | track05 | existing | - |
| `music.race.track06` | `mus_song_neon_overdrive` | music | music | 1 | loop | 100 | 1 | track06 | new | - |
| `music.race.track07` | `mus_song_harbor_slipstream` | music | music | 1 | loop | 100 | 1 | track07 | new | - |
| `music.race.track08` | `mus_song_canopy_cascade` | music | music | 1 | loop | 100 | 1 | track08 | new | - |
| `music.race.track09` | `mus_song_wonders_wide_open` | music | music | 1 | loop | 100 | 1 | track09 | new | - |
| `music.race.final_lap` | `mus_layer_final_lap_perc` | music | music | 1 | loop | 95 | 1 | race | generated | - |
| `music.menu` | `mus_menu_paddock` | music | music | 1 | loop | 100 | 1 | menu | new | - |

## 15. Synth tones that remain as fallbacks

| Legacy tone (`race-fx.js`) | Still used for | Replaced by (when loaded) |
|---|---|---|
| engine drone (2 oscillators) | any engine family whose loops are not decoded yet | `eng_*` loops |
| wind (white noise) | flight/speed wind before decode | `wind_speed_loop`, `wind_sky_stream` |
| `count` | countdown 3/2/1 | `sfx_race_count` |
| `go` | GO, lap chime, finish, results | `sfx_race_go`, `sfx_race_lap`, `sfx_race_finish_line`, `stg_finish_*` |
| `boost` | drift ticks and mini-turbos, pads | `sfx_drift_charge_*`, `sfx_drift_release_*`, `sfx_boost_pad` |
| `bump` | bonks, wall thuds, heavy landings, fixtures | `sfx_kart_bonk_*`, `sfx_wall_thud_*`, `sfx_air_land_heavy`, `sfx_fixture_hit` |
| `click` | UI focus, confirm, back, toggle | `ui_*` |
| `launch` | Sky Lane catapult | `sfx_sky_catapult` |
| `cell` | sky cell (keeps the chain pitch rise) | `sfx_sky_cell` |
| `mega` | mega cell | `sfx_sky_mega` |
| `tier` | sky tier up | `sfx_sky_tier_up` |
| `crash` | sky crash and ram | `sfx_sky_crash`, `sfx_sky_ram` |
| `final` | final lap | `stg_final_lap` |

Kept as synth with no file: `syn_kart_reverse` (reverse beeper). The `fx.tone()` stubs and the sim's
`['count','count','go']` contract stay untouched; the new player maps tone names to ids and falls back to
the synth tone when the id has no decoded buffer.

## 16. Generation budget (SFX, UI, ambience)

| Group | Prompts | Audio | Est. credits |
|---|---|---|---|
| ui | 21 | 13.7 s | 35 |
| race_flow | 9 | 7.1 s | 17 |
| vehicle | 49 | 101.9 s | 203 |
| items | 45 | 67.3 s | 137 |
| sky | 18 | 38.7 s | 74 |
| ambience | 29 | 473 s | 811 |
| **total** | **171** | | **1277** |

Estimate = ceil(seconds × 1.7) per take, 1 take each. Engine loops and wind are already generated
(186 credits, see `generations.json`); music and stingers are budgeted by the lead.
