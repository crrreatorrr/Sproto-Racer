# Sound QA audit — Sproto Racer (2026-12-14)

Read-only audit of the game's audio before the overhaul (step A of the Sproto audio brief).
Line numbers are from HEAD `9c8883b`. Paths are relative to the repo root.

## 0. Summary

- **All sound effects are oscillator blips.** `src/race-fx.js` `createMotor()` (lines 7–111) has an
  engine drone made of two oscillators, a white-noise wind bed, and 11 one-shot tones. There are no
  sample files apart from the music.
- **Music:** 5 real songs in `public/music/` (kept). Circuits 06–09 borrow songs (RACE-009). Music is a
  bare `HTMLAudioElement` outside Web Audio: no buses, no ducking, no crossfade, no final-lap change, no
  menu or results music. All five songs fail the loop-seam check.
- **Only the player's kart is heard.** Rivals are silent; there is no spatial audio.
- **No surface, drift, item, landing, position, lap, UI-navigation or garage sounds.**
- **Determinism boundary:** audio code must not edit or be imported by anything bundled into the server
  sim (section 6). A changed bundle fails `npm run check:server-sim`, the first step of `npm test`.
- **No size budget covers `public/`.** `public/` is 16 MB today, 15 MB of it music.

## 1. Existing audio code

| Piece | File | Notes |
|---|---|---|
| Synth engine, tones, wind | `src/race-fx.js:7-111` (`createMotor`), exposed by `createRaceFX` `:113-269` | One Web Audio graph; `master` gain .34 (0 when muted) → destination. No compressor, limiter, panner or buses. |
| Event → tone router | `src/race-cues.js:16-54` (`createCuePlayer`) | No DOM. Calls `fx.tone(name)`, keeps the returned stop function for online rollback `cancel`. |
| Circuit → song | `src/race-music.js:5-21` | `CIRCUIT_SONGS`, `songFor(id)`. No tempo metadata. |
| Mute preference | `src/sound-pref.js` | `MUTE_KEY='sproto.mute'`, `muteFromSearch`, `startMuted(storage, search, forced)`, `saveMuted`, `soundLabel` (unused in `src/`, still tested). |
| Music player, mute wiring | `src/main.js:164-215` | `new Audio()`, `loop=true`, `volume=.35`; `syncMusic()` pauses under any modal, controller screen, hidden tab or feedback hold. |
| Feedback hold | `src/feedback.js:149-166`, `main.js:303` | Calls `fx.pause()` and `music.pause()`. |

### AudioContext life cycle
- Created lazily in `unlock()` (`race-fx.js:17-53`), only from `showRaceScreen()` (`main.js:342`) and
  `soundToggle()` (`main.js:206`). Paddock clicks are silent until the first race. Gamepad-only players
  may never unlock it.
- `resume()` is called on `suspended`; `interrupted` (iOS) is not handled. Never suspended when hidden.
- No `AudioContext` → silent no-op (happy-dom, remote desktop).

### Engine and wind (`race-fx.js:63-83`)
- Called every race frame from `main.js:1142` `fx.update(dt,state.actors,true,state.countdown>0,player)`,
  throttled to one write per 45 ms.
- Reads only the local player's `kart.speed` (clamped 0–65), `boost.tier`, `kart.flying`, `boost.skyTier`,
  `boost.rev` (countdown). Ignores throttle, drift, airborne, surface, reverse, stun.
- `gear=min(4,floor(speed/9))`; `rpmHz = 44 + gear*6 + (speed-gear*9)*2.6 + tier*5 (+ flight 26 + skyTier*11)`;
  ~44–153 Hz on the ground with a fake 17 Hz drop per "gear".
- Wind: only while flying, gain `.05 + .07*rush`, band-pass `500 + rush*1600` Hz.

### One-shot tones (`race-fx.js:11-16`, `tone()` `:84-109`)

| Name | Synth `[Hz, s, wave, vol]` | Trigger | Notes |
|---|---|---|---|
| `count` | 435, .10, sine, .13 | `main.js:332` (first beep), sim `world.js:692` (2, 1), online `main.js:1136` | First beep can be lost while `resume()` is pending |
| `go` | 820, .23, triangle, .16 | `world.js:692`; also reused as the finish sound `main.js:518`, `:652` | No finish fanfare |
| `boost` | 330, .12, triangle, .10, ×1.65 sweep | `world.js:734` on `boost.pips` increase (local seat) | Same for GOOD/PERFECT, pips 1–3 |
| `bump` | 96, .085, triangle, .24 | `world.js:651` when `kartImpact>3 \|\| wallImpact>.15` (local seat) | Retriggers every 55 ms while scraping (~18 Hz buzz) |
| `click` | 660, .045, sine, .08 | mode buttons `main.js:204`, unmute `:206`, radio Skip `:411`, online Ready `:623` | |
| `launch` | 180, .42, saw | `main.js:966` Sky Lane flight start | |
| `cell` | 880, .09, sine, pitch up with chain | `main.js:967` | Only pitch variation in the game |
| `mega` | 523, .32, triangle | `main.js:967` | |
| `tier` | 660, .22, square | `main.js:968` sky tier up | |
| `crash` | 70, .24, square | `main.js:969-970` notice CRASH/RAMMED | Silent when the same notice repeats |
| `final` | 988, .5, triangle | `main.js:971` entering the last lap | Only final-lap audio |

`tone()` throttles per **name** (55 ms, merges different seats), allocates 2 nodes per call and returns a
cancel closure.

## 2. Music

| File (circuits) | Duration | LUFS-I | True peak | Real seam jump | Size | BPM (est.) | Bars |
|---|---|---|---|---|---|---|---|
| green-light-shuffle (01) | 132.29 s | −15.9 | −1.5 | 13.7 dB | 3.18 MB | **154.0** (high conf.) | 84.86 |
| black-ice-relay (02, 07) | 135.19 s | −15.5 | −1.7 | 13.1 dB | 3.25 MB | **150.0** (high) | 84.50 |
| granite-hairpin (03, 08) | 131.85 s | −16.0 | −1.5 | 19.2 dB | 3.17 MB | **157.0** (high) | 86.25 |
| gargoyle-gallop (04, 09) | 134.60 s | −15.8 | −1.6 | 11.8 dB | 3.23 MB | **150.0** (high) | 84.13 |
| low-gravity-pocket (05, 06) | 135.66 s | −15.9 | −1.6 | 18.5 dB | 3.26 MB | **≈148** (low conf.) | ≈83.5 |

- All MP3 192 kbps, 44.1 kHz stereo. Loudness and peak meet the −16 LUFS / −1.5 dBTP target.
- Every song ends on a decaying tail into a hard downbeat at t=0, and none is a whole number of bars:
  the loop hiccups every ~2:13. `HTMLAudio` MP3 looping adds encoder padding on top.
  (`process-audio --check` over-reports the seam on MP3 because of an `-ss` seek artefact; the "real"
  column is a sample-accurate measurement.)
- Downbeat at t≈0 on all five; tempos steady across both halves (fixed grid) → tempo-locked layers are
  feasible for the four high-confidence tracks.
- Selection: `selectRaceSong(id)` (`main.js:178-183`) sets `src = BASE_URL + 'music/' + songFor(id) + '.mp3'`
  in `raceReady()` (`main.js:349`), so it starts in the countdown. Restart restarts the song from 0.
  `home()` stops it. On iOS `music.volume` is ignored (music ~9 dB hotter than SFX).

## 3. What makes no sound today

Pickups (`world.js:545`), sky boxes (`world.js:529`, not even routed), the `finish` event, every item cue
(`gameplay-core.js`: `muzzle`, `block`, `hit`, `blast`, `use`/`miss`, `bounce`, `clear`, `intercept`), launch
grade at GO, air/trick/pad boosts, TOO EARLY/LATE, drift start, tyre slide, gravel, ice, puddles, ramp
launch, landings, stun/spin-out, item roulette, lap complete, sector split, position change (visual pop only,
`main.js:973-981`), rescue/respawn, Barrage blasters, track fixtures (drum, door, bridge), crossings,
rivals' engines, every menu (focus, back, confirm, panel, garage swaps, locked, story, toasts).

## 4. Gameplay state and events available to audio

All reads are from live sim objects and must be **read-only**. `k = actor.kart`, `b = actor.boost`.
Use `runner.localSeat`, not `a.isPlayer`.

### 4a. Continuous states

| State | Source | Range | Use |
|---|---|---|---|
| `k.speed` | `driving.js:306` | m/s 0..140; ground cruise 55 × `tuning.speed`, top ×1.0/1.2/1.4 by `b.tier`; flight ≤ ~121 | engine RPM/load, wind, tyre roll |
| `k.reverseSpeed` | `driving.js:277-288` | 0..5 m/s (`speed` is 0 then) | reverse whine |
| throttle (local) | `c.throttle` / `c.brake` / `c.reverse`, `main.js:1116` | 0..1 | engine load |
| throttle (rivals) | not exposed; derive from `k.speed − runner.previousKart(seat).speed` | | rival load |
| countdown revs | `b.rev`, `b.revThrottle` (`boost.js:114-119`), all seats while `state.countdown>0` | 0..1; GOOD ≥.70, PERFECT ≥.90, OVER-REV at 1 | grid revving, limiter |
| car | `a.car` → `carById` (`roster.js`), class (`car-classes.js`), `conceptCarById(id).hover`, `exhaustSpec(carId)` (`kart-exhaust.js:125`) | | engine family |
| boost | `b.tier` 0/1/2, `b.reserve`, `b.plume`, `b.flameTier`; `b.ignition` → 1 on any boost grant, decays `exp(-8dt)` (`boost.js:108,135`) | | turbo layer; **ignition jump = generic "boost started"** |
| drift | `k.sliding`, `k.driftDirection` ±1, `k.slideId`, `k.slipAngle`, `k.regripTime` (`driving.js:94-98,156-161,669-681`) | | squeal, pan |
| drift hop | `k.hopping`, `k.hopLift` | | hop |
| drift charge | `b.meter` 0..1; `driftGrade(b,k)` → null/GOOD/PERFECT (`boost.js:100-103`); `b.pips` 0..3 | | charge tone, tier ticks |
| airborne | `k.grounded`, `k.y`, `k.vy`, `k.airtime`, `k.lastAirTime`, `k.landed` (one tick only) | | landing scaled by `lastAirTime` |
| suspension | `k.suspensionVelocity` (kicked negative on landing, wall, kart hit) | m/s | frame-safe impact intensity |
| tricks | `k.trickCount` 1..3, `k.trickKind` | | trick whoosh |
| grip | `track.sampleInto(s,x,scratch).grip` = `1 − .30·ice − .18·wet` | | surface blend |
| ice | `track.distanceToIce(s)` (0 = on ice), `track.icePatches` | m | ice hiss, warning at <60 m |
| puddles | `track.wetAt(s,x)` 0..1, `track.distanceToWet(s)`; circuits 01, 03, 06, 07, 08, 09 | | splash, spray |
| off-road | `k.offroad` (`driving.js:267`) | bool | gravel |
| paving | render-only; `sectorFinishes(track.id)[sector]` (`sector-paving.js:12`), per-circuit `routeLook` (`track.js:32-39`, not exported): 04 setts, 05 alloy deck, 06 circuit, 07 quay, 08 forest, 09 wonders; 03 has a plank bridge deck | | audio-side surface table by `track.id` × sector |
| walls | `k.wallImpact` (resets each tick), `k.wallCooldown` → .3 on impact (frame-safe); `b.feedback==='RAIL HIT'` when hard | 0..1 | wall thud |
| kart contact | `k.kartImpact` (closing m/s, per tick), `k.bumpVelocityX/S` (decaying, frame-safe) | | bonk |
| fall | `k.fall` object for 1.25 s, then `k.rescues++` | | fall whoosh, respawn chime |
| stun | `k.stunRemaining` 0.9 s | | spin-out |
| slipstream | `a.draft` 0..1; release → notice `SLIPSTREAM` | | draft hum |
| shield | `a.shield` seconds left | | shimmer loop |
| incoming | `a.incoming` = `RELAY INCOMING` / `CURSOR INCOMING` | | lock-on warning |
| roulette | `a.roulette` for 1.5 s; `pickupPreview(a.roulette, state.elapsed)` changes per spin step | | ticks, reveal |
| Sky Lane | `k.flying`, `k.skyLaunch`, `k.skyCarve`, `k.rollTime`/`rollDir`, `k.tumble`, `k.skyScrape`, `k.skyCarry`; `b.skyCells`, `b.skyTier` 0..3, `b.skyTimer` | | wind, carve, roll, chain |
| sky obstacles | `track.sky.lanes[i].layouts[lap-1].obstacles` (pylons, squeeze, sweeper, split, shutter, fan, debris, crossing plane/birds/satellite) | | spatial loops, flybys |
| fixtures (01) | `track.getFixtureState()` → `{bridgeAngle, bridgeTimer, drumX, doorActive}` | | drum rumble, hydraulics |
| Orchid tunnel (08) | `orchidTunnelSpan(track.sections)` → `{start,end}` | s range | waterfall wash, tunnel reverb |
| race clock | `state.countdown`, `state.elapsed`, `state.done`, `state.mode` | | |

### 4b. Discrete events

Sim events come from `runner.drainEvents()`. Offline the session drains them **inside each tick**
(`session.js:137-138`); online `main.js:1133` drains them once per frame. Item cues come from
`hooks.onVisualCue` (`gameplay-core.js:411-416`) **mid-tick** — queue them, never play synchronously.
"Diff" = compared frame to frame against a per-seat memo, reset when `state.elapsed` goes backwards.

| Event | Where | Payload | Sound |
|---|---|---|---|
| countdown 3 / 2 / 1 / GO | `main.js:332`, `:1136`; `world.js:690-693` `{type:'tone', name:'count'|'go'}` | | 3-2-1-GO |
| launch grade | `b.feedback` `PERFECT LAUNCH`/`GOOD LAUNCH`/`OVER-REV` (`boost.js:121-131`) | | launch burst / cough |
| lap completed | diff `runner.hud().lap` | lap, laps | lap chime |
| final lap | `main.js:971` | | final-lap sting + music intensity |
| sector split | `runner.hud().split.at` changes | sector, seconds | split blip |
| position change | diff `view.position` (`main.js:973-980`) | old/new | overtake / overtaken |
| finish | `world.js:662-667` `{type:'finish', seat}`; online only when `confirmed` | | finish horn |
| results | `finish()` `main.js:507`, `onlineResults()` `:649` | place | win / podium / other jingle |
| personal best | `main.js:511` (`beat`) | | record fanfare |
| wrong way | **not implemented** | | (skipped) |
| fall / respawn | diff `k.fall`, `k.rescues` | | whoosh, chime |
| wall / kart bump | `{type:'bump', seat}` (`world.js:651-653`), no intensity; split with `wallCooldown` vs `bumpVelocity*`, size from `suspensionVelocity` | | thud / bonk by intensity |
| fixture hit | notice `DRUM HIT`/`DOOR HIT`/`OBSTACLE HIT` + cue `hit:obstacle` | | heavy impact |
| ramp launch / hop / landing | diff `grounded`, `hopping`, `lastAirTime` | | whoosh, hop, thump |
| trick / sloppy / air boost | `b.feedback` `TRICK…`, `SLOPPY LANDING`, `AIR BOOST` | | |
| drift start / tiers | diff `k.sliding`/`slideId`; `driftGrade` null→GOOD→PERFECT | | squeal attack, ticks |
| mini-turbo | `{type:'boost', seat}` on `b.pips` increase; grade in `b.feedback` | | boost by grade |
| drift fail | `b.feedback` `TOO EARLY`/`TOO LATE` | | fizzle |
| pad / strip / soda / slipstream | no event; `b.ignition` jump | | zap |
| item box | `{type:'pickup', seat, pickupIndex}`; `{type:'skyBox', seat}` | position | box smash |
| item cues | `use:<model>`, `miss:`, `hit:<effect>`, `block:`, `blast:pulse|lob|puck`, `bounce:`, `clear:`, `intercept:`, `muzzle:lightbolt` | type, seat, s/x/height | per item |
| catapult / sky cell / tier / crash / roll / landing | diff `k.flying`, `b.skyCells`, `b.skyTier`, notices `CRASH`/`CLIPPED`/`RAMMED`/`RAM!`, `k.rollTime` | | |
| crossing warning | obstacle `{type:'crossing', variant, warn}` | variant | flyby |
| ice / wet ahead | `distanceToIce<60`, `distanceToWet<48` | | warning chirp |
| radio line | `pageStory.frame()` line change (`main.js:595-602`) | speaker | radio squelch |

New notice detection: `a.noticeTime` rising (every `notify()` sets it to 1.3).

### 4c. Items (`ITEMS`, `items.js:2-23`)

Soda Turbo `soda`, Bumper Ball `ball`, Bubble Wrap `bubble` (shield), Sticky Blob `slip`, Pop-Up Box `box`,
Homing Cursor `cursor`, Bass Speaker `speaker` (`blast:pulse`), Tow Cable `spool` (`cable`), Triple Soda
`triple`, Express Lane `strip`, Ricochet Disc `disc`, Confetti Fan `fan` (3 `bolt`s), Jelly Lob `lob`,
Return Ring `ring`, Static Puck `puck`, Broom Bot `broom`, Spring Shoes `spring`, Soda Siphon `siphon`
(`beam`), Relay Rocket `rocket`, Comet Candy `comet` (super turbo + shield). Barrage car blasters fire
`lightbolt` ×2. Live objects in `play.objects` (`{id,type,owner,s,x,y,height,life}`) drive spatial loops.

### 4d. Rivals and listener

Quick Race 6 karts (player + 5 AI); Time Trial 1 (ghost is not an actor — keep it silent); Test Drive 1–6;
online up to 12. Poses: `models[a.id].position` after `syncWorld`. Listener: `camera` (`main.js:88`), set by
`followKart` at `main.js:875`. Rivals always use the 14 stock cars.

### 4e. Online rollback rules

Events are announced once; a replay that no longer produces an event sends `{type:'cancel', event}` with the
same object; replayed-first events carry `late:true`; `finish` waits for `confirmed`. Audio must: consume
online events only through `drainEvents()`; fade cancelled voices in 10–40 ms; drop `late` events older than
~100 ms; rate-limit per (name, seat); debounce state-diff one-shots (≥2 ticks, per-seat cooldowns); never
sample per tick online. Per-tick flags (`landed`, `wallImpact`, `kartImpact`, `skyScraped`) miss under
multi-tick frames — use latched signals (`wallCooldown`, `suspensionVelocity`, `lastAirTime`, `ignition`,
`noticeTime`, `stunRemaining`).

## 5. Circuits, set pieces and menus

| # | id | Name | Theme / time | Song | Set pieces for ambience and one-shots |
|---|---|---|---|---|---|
| 01 | track01 | Test Track 01 | training campus, warm day | green-light-shuffle | grandstand crowd (01–03), control booth, Rolling Drum, Switch Bridge, Loading Dock door (lap 3), 3 puddles |
| 02 | track02 | Crestline Ridge | snow, black ice, cold day | black-ice-relay | 3 ice stretches, igloos, snow rescue station, wind monitors, flock crossing |
| 03 | track03 | Switchback Summit | granite pass, late afternoon | granite-hairpin | log cabins, ranger station, waterfall, runoff pools, plank bridge deck |
| 04 | track04 | Crown & Cloister | medieval, golden afternoon | gargoyle-gallop | abbey bells/choir, bell tower, windmill, watermill wheel, market, river, Gargoyle Gorge |
| 05 | track05 | Selene Station | lunar, space | low-gravity-pocket | habitats, antenna dishes, mining cranes, debris field — habitat hum |
| 06 | track06 | Neon Grid | night city | **reused** (05) | monorail shuttles, power rings, beacons, 2 wet patches |
| 07 | track07 | Breakwater Sound | harbor, bright coast | **reused** (02) | surf, lighthouse, sailboats, bell buoys, gulls, lock chamber |
| 08 | track08 | Ceiba Run | rainforest, humid day | **reused** (03) | two-tier waterfall, water curtain, 180 m Orchid Falls tunnel, birds, 4 wet patches |
| 09 | track09 | Seven Wonders Rally | world tour, 7 districts | **reused** (04) | Rome swallows, Petra sand, Agra, Great Wall kites, condors, Chichén Itzá, Rio gulls, fountains |

Every circuit has a Sky Lane with a catapult, themed obstacles by lap and a timed crossing (plane, flock or
satellite). There is no falling rain or snow anywhere.

**Menus:** title/paddock → circuit select (focus moves select) → mode → garage (4 drivers, 51 cars, locked
cars, rear/front view) → race; pause (resume, settings, controls, test tools, restart/leave confirms);
settings (`#audio` Sound row); results (RACE AGAIN, paddock, hub; story flashes); story panels (text only,
`public/cutscenes/` is empty); controller setup (capture, saved, swapped, timeout); online lobby (dev);
feedback overlay. **No menu plays music.**

**Story moments for stingers:** clock-part wins on 01–03 (C3/C5/C7), Space-Time Car assembled (C9), leave to
hub (C10), Pacekeeper's broken countdown (P1), "FIELD RESET" lap 4 (P5), secrets found, rival wakes, ghost
encounters. No boss races: the tension moments are the final lap, close battles and the finish.

**Engine families** (51 cars → 5 timbres):
- **kart** — small combustion: apex, needle, pogo, gecko, relay, geep, barrage, track-formula/rally/prototype/drift, ringrunner, sunny-sidecar, amber-beetle, groove-racer, bumper-bolt, tiki-barrel, bamboo-trike, bone-wyrm, spacetime.
- **heavy** — V8 / diesel: ironhide, crestline, track-hot-rod, market-dragster, mud-marauder, ice-cream-van, ramp-tug, tarmac-press, quarry-dumper, vermilion-loader, sky-mixer, boom-crane, mint-digger, forklift-rat.
- **electric / hover** — whine, air cushion: saucer, violet-orbit, arctic-skip, volt-fork, rail-ghost, solar-cushion (hover), hexshift, manta, track-electric, twin-current, violet-marble.
- **marine** — outboard: skipper, reed-skimmer.
- **novelty** — shopping-cart (caster rattle), steam-sprint (chuff), windskiff (sail/wind), bronze-bell.

## 6. Pinned files and determinism

The server-sim bundle (`build/racer-sim.js`) is built from `src/sim/*` plus `driving.js`, `boost.js`,
`items.js`, `kart-contact.js`, `projectile-contact.js`, `kart-footprint.js`, `steering.js`, `roster.js`,
`car-classes.js`, `concept-roster.js`, `race-results.js`, `hub/unlocks.js`, `net/match-host.js`,
`net/keyframe.js`, `net/protocol.js`, `net/wire.js` and every `*-layout.js`. **Audio must not edit these or be
imported by them.** Importing their pure exports from audio code is fine. Pinned: `build/racer-sim.js`,
`build/racer-sim.pin.json`, `src/sim/version.js`. Do not call `kartFootprint`/`laneBounds` on live karts
(they cache on the kart); pass your own `createTrackSample()` scratch to `track.sampleInto`.

## 7. Budgets and test constraints

| Item | Value | Enforced by |
|---|---|---|
| Size of `public/` / `dist/` | **none** | — |
| Song files | every circuit's song must exist at `public/music/<song>.mp3` | `tests/race-music.test.js` |
| JS chunk warning | 650 KB | `vite.config.js:24` (warning only) |
| Frame budget | 1000/60 ms | `tests/quality.test.js:9` |
| Page smoke | boots `main.js` in happy-dom at `?mute=1`; **any fetch/XHR/WebSocket fails it**; asserts Settings `#audio` shows `Off` with aria-label `Enable sound`; stubs `HTMLMediaElement.play/pause` | `qa/page-smoke.test.js` |
| fx stubs | `createSession` fx stubs are `{reset, tone}` (+`pause`); the sim must emit exactly `['count','count','go']` on start | `tests/session-engine.test.js`, `ghost-storage`, `qa-sweep-regressions`, `scripts/bench/sim-hashes.mjs` |
| Cue player contract | bump/boost local seat only; tones in order; cancel calls stop once | `tests/race-cues.test.js` |

Public sizes: `public/` 16 MB, `public/music` 15 MB. Files in `public/` referenced from JS need
`import.meta.env.BASE_URL` (base `/sproto-racer/` in production). Node tests have no `import.meta.env`
(use `import.meta.env ?? {}`). DOM tests go in `qa/*.test.js` (vitest + happy-dom, no `AudioContext`,
60 s timeouts required); pure tests in `tests/*.test.js` (`node:test`).

## 8. Weak and broken points (priority order)

1. Placeholder synth for every sound; no samples, layering or variation; `go` doubles as the finish.
2. Engine: two oscillators, fake gear steps, ignores throttle/drift/air/surface/reverse; listener only.
3. No rivals' engines, no spatial audio, no surface/tyre audio, no item audio.
4. No bus structure or limiter; music outside Web Audio (no ducking, no fades, iOS volume ignored).
5. Music: four circuits borrow songs; all five loops hiccup at the seam; no final-lap intensity; no menu or results music; hard cuts on pause.
6. Context only unlocked on race start/sound toggle; first `count` and paddock clicks get lost; `interrupted` not resumed; online + hidden tab leaves the engine droning.
7. `bump` retriggers every 55 ms while scraping; `crash` silent on repeated notices; per-name throttle merges seats.
8. Offline cues run inside the fixed-step tick without try/catch — an audio throw could abort a tick's bookkeeping. Audio never feeds back into the sim today; keep it that way.
9. Online: menu opens leave the race running while music pauses; `main.js` state-diff cues are not cancellable on rollback.
10. Hygiene: stale comment `main.js:207`, unused `soundLabel` and sound icons, `syncMusic` ↔ `feedbackHold` TDZ ordering.
