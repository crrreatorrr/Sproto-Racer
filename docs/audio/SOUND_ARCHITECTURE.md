# Sound architecture — Sproto Racer

This is the implementation blueprint for the audio overhaul (branch `audio/immersive-sound`).

- **Inputs:**
  - `docs/audio/SOUND_QA.md` — the audit, cited as QA §n.
  - `~/games/audio-overhaul/AUDIO_SPEC.md` — cited as SPEC §n.
  - The repo `CLAUDE.md`.
  - The final manifest `src/audio/sound_manifest.json` (191 entries).
- **Line numbers** refer to HEAD `9c8883b`.
- **Work split:** four parallel work packages (WP1–WP4) each own a separate set of files. A scaffold step (WP0) comes first and a single integration pass (WP-I) comes last (§18).

---

## 0. Fixed decisions

### Module boundaries

- New code lives in `src/audio/`.
- Nothing bundled into the server sim (QA §6) may import it.
- Audio may import pure sim exports: `CRUISE_SPEED`, `createTrackSample`, `sectorFinishes`, `conceptCarById`, `pickupPreview`, `driftGrade`, `lapOf`.

### Manifest

- The manifest is `src/audio/sound_manifest.json`. It is final and owned by the lead.
- **Only `src/audio/audio.js` imports it.** Node tests read it with `fs`, because Node 22 needs import attributes for JSON.
- **URLs:**
  - `files` paths are relative to `public/`.
  - Each URL is `((import.meta.env ?? {}).BASE_URL ?? '/') + file`.
  - **The manifest `basePath` is ignored** (never prepended).

### Missing files and loading

- **Missing files are normal.** About 154 entries have status `new` and no files yet.
- The runtime only requests files listed in the generated **asset index** `src/audio/asset-index.json` (§5.3).
- Anything not listed is skipped silently: no fetch, no console error. It falls back to the legacy race-fx tone named in the entry's `fallback`.
- Nothing is fetched before an AudioContext exists (that only happens after a gesture), and nothing is fetched while muted.
- happy-dom has no AudioContext, so it makes zero fetches. This keeps `qa/page-smoke.test.js` green; that test fails on any fetch.

### Music

- Music plays through Web Audio, via a `MediaElementAudioSourceNode` on two `<audio>` elements (ping-pong). Element `volume` stays 1, which also fixes iOS.
- **The final lap does not swap songs.** It plays a shared percussion layer `mus_layer_final_lap_perc` under the circuit song:
  - the layer is 150 BPM and 32 bars long;
  - it is synced to the song's bar lines;
  - its rate is scaled to the song's BPM;
  - there is a small tempo lift (§12).

### Legacy synth

- `src/race-fx.js` keeps its motor and `tone()` as the fallback.
- The `createCuePlayer` contract and its tests stay.
- The sim still emits `['count','count','go']`.

### Mute and settings

- Mute is one master gain.
- `startMuted`, `?mute=1` and `VITE_START_MUTED` are honoured.
- The Settings `#audio` row is unchanged.
- New sliders persist to `sproto.vol.master|music|sfx`.

## 1. Current state (short)

| Area | State | QA ref |
|---|---|---|
| SFX | 11 oscillator blips. No samples, no variation. `go` doubles as the finish sound. | §1, §8.1 |
| Engine | 2 oscillators with a fake 17 Hz gear drop. Local kart only. Ignores throttle, drift, air, surface and reverse. | §1, §8.2 |
| Spatial | None. Rivals are silent. | §0, §8.3 |
| Music | Bare `HTMLAudioElement` outside Web Audio. Hard pauses. Loops hiccup. No menu, results or final-lap music. iOS ignores `volume`. | §2, §8.5 |
| Mixer | One gain at .34. No buses, limiter or ducking. | §1, §8.4 |
| Context | Unlocked only on race start or sound toggle. `interrupted` is not handled. Not suspended when the tab is hidden. | §1, §8.6 |
| Events | Offline cues run inside the tick with no try/catch. `bump` buzzes at about 18 Hz. Throttling per name merges seats. Diff cues cannot be cancelled. | §4e, §8.7–9 |

What exists on disk today:

- 18 engine/wind loops;
- the menu theme;
- the final-lap layer;
- 7 stingers;
- 9 circuit songs (`.ogg` + `.mp3`; track06–09 are `neon-overdrive`, `harbor-slipstream`, `canopy-cascade` and `wonders-wide-open`).

Every other `new` entry has no file yet.

## 2. Problems this design fixes

| # | Problem | Section |
|---|---|---|
| 1 | Placeholder synth for every sound; `go` doubles as the finish. Fix: samples with variation, plus a distinct finish. | §5, §8, §12 |
| 2 | Toy engine. Fix: a family engine model with load, boost, limiter, flight, reverse and synth hand-off. | §10 |
| 3 | Silent rivals. Fix: rival engines and items in 3D around the camera listener. | §9 |
| 4 | No mixing. Fix: bus graph, limiter, ducking, sliders, and music inside Web Audio. | §4, §13 |
| 5 | Static music. Fix: a music director with menu, countdown pre-roll, bar-synced final-lap layer, battle lift, finish stingers, results, and a filtered (not stopped) pause. | §12 |
| 6 | Context handling. Fix: unlock on any gesture, handle `interrupted`, suspend when hidden (online too), keep the first count beep. | §3.1 |
| 7 | Retriggers and merged seats. Fix: per-(trigger, seat) rate limits, a scrape loop instead of the buzz, and latched diff signals. | §14 |
| 8 | Audio code inside the tick. Fix: try/catch on every entry point; queue events instead of playing them inside the tick. | §14 |
| 9 | Online rollback. Fix: cancel, late and debounce rules. | §14 |
| 10 | Missing assets. Fix: the asset index plus fallbacks, with no failed fetches. | §5.3, §6 |

---

## 3. Target architecture

```
src/audio/
  audio.js            WP1  facade createAudio(): AudioContext, queue, frame, subsystem order
  env.js              WP1  assetUrl(), pickCodec(), hasWebAudio()
  manifest.js         WP1  pure: indexManifest(), validateManifest(), resolveTrigger(), filesFor(), scopesOf()
  asset-index.json    WP1  GENERATED list of manifest files present under public/ (§5.3)
  mixer.js            WP1  bus graph, limiter, ducks, modifiers, sliders, freeze/hidden
  mixer-math.js       WP1  pure: dB math, slider curve, duck envelopes, voice policy, variation
  loader.js           WP1  scoped fetch+decode cache, asset-index gate, codec fallback, abort on release
  voices.js           WP1  one-shots + loops by trigger or id, caps/steal, variation, legacy fallback
  spatial.js          WP1  listener from camera, panner presets, place(), fake Doppler
  volume-pref.js      WP1  pure: DEFAULT_VOLUMES, loadVolumes(), saveVolume()
  engine-families.js  WP2  pure: car → family, layer points, LUFS table, semitone slopes, gears
  engine-model.js     WP2  pure: RPM/load model, equal-power layer mix
  engines.js          WP2  runtime: player engine (2D) + 4 nearest rival voices + flame loop + limiter + reverse synth
  surface-table.js    WP2  pure: track × sector × lateral (+ice/wet/offroad) → surface
  tyres.js            WP2  runtime: surface roll loops, splash, drift squeal/sparks, wall scrape
  wind.js             WP2  runtime: ground wind, sky stream
  music-director.js   WP3  pure: state machine → command list (fake-clock testable)
  music-player.js     WP3  runtime: two media elements, anchors, rate, final-lap layer, stingers
  music.js            WP3  runtime glue: frame → director → player; writes frame.battleSeat
  battle.js           WP3  pure: close-battle detector
  ambience.js         WP3  runtime: circuit beds, track09 districts, crowd, emitters, flight/tunnel filters
  event-map.js        WP4  pure: event/cue/notice/feedback/diff → TRIGGER strings; LEGACY_TONES; IGNORE; EMITTED
  event-gate.js       WP4  pure: cancel/late/dedupe/rate-limit/online debounce
  race-sfx.js         WP4  runtime: drained events + per-frame diffs → triggers; item/sky loops
  ui-sounds.js        WP4  runtime: delegated DOM listeners → ui.* triggers
  volume-ui.js        WP4  settings slider HTML + binding (+ volume-ui.css)
scripts/audio/build-asset-index.mjs   WP1  writes / --check asset-index.json
```

Module rules:

- **Pure modules** import no DOM, no `three` and no JSON.
- **Runtime modules** get `core` and never write to sim objects.
- **Randomness** uses `Math.random` only (never the sim RNG).
- **Code plays triggers, not ids.**
  - `core.play('kart.wall.heavy', opts)` resolves through the manifest `triggers` index.
  - Ids are used only where a system addresses one specific loop: engine layers and songs.

### 3.1 Facade (`audio.js`, WP1)

```js
export function createAudio({ fx, storage = null, lowPower = false }) → Audio
Audio = {
  unlock(),                        // gesture; also auto-installed
  setMuted(muted),                 // master gain; while muted nothing loads and streams stay paused
  volumes() → {master, music, sfx}, setVolume(bus, v01),   // persisted
  overlay({screen, modal, controller, hidden, feedback, online}),   // from main.js syncMusic()
  freeze(),                        // feedback hold; cleared by overlay({feedback:false})
  menu(),                          // paddock
  race({runner, track, models, camera, mode, online}),             // end of raceReady()
  story(cutscene),                 // paddock story panel: 'c3'|'c5'|'c7' → story.clockpart, 'c9' → story.spacetime
  tone(name, scale?),              // legacy names → LEGACY_TONES trigger (fallback inside)
  events(list),                    // runner.drainEvents() fan-out; QUEUE ONLY (cap 128)
  cue(visual),                     // offline item cue → queued {type:'cue', seat, cue, tick}
  update(dt, frame:{view, controls, radio}),   // once per race frame after syncWorld
  result({place, racers, mode, record, flashes}),
  debug(),                         // {ctxState, director, scopes, missing, voices}
}
```

**Life cycle.**

- At creation, `createAudio` does none of these: create an AudioContext, create an `Audio()`, call `canPlayType`, fetch anything.
- It installs capture-phase listeners for `pointerdown`, `keydown` and `touchend`. These call `unlock()` until the context state is `running`.
- It also installs a `visibilitychange` listener.
- `unlock()` steps:
  1. Create the context with `latencyHint:'interactive'`.
  2. Build the mixer.
  3. Call `fx.attach(ctx, mixer.input('sfx.player'))`.
  4. Call `resume()`.
  5. If unmuted, request the `boot` scope, plus `menu` on the lobby screen.
  6. On the lobby screen, call `director.menu()`.
  7. Replay any stored `race()` setup.
- **Context state changes we did not cause.** A `suspended` or `interrupted` state resumes on the next gesture.
- **Early tones.** A `tone()` call while `resume()` is pending is queued for at most 300 ms. This fixes the lost first beep.
- **Hidden tab.** Call `ctx.suspend()` and pause the stream elements. This also applies online.
- **Visible again.** Resume, unless frozen or muted.
- **Muted.** Master gain is 0, streams are paused, and no scope loads. Scope requests are remembered and run on unmute.
- **Error isolation.** Every public method is wrapped in `guard(name, fn)`: a try/catch that logs once per name, in DEV only.
- **No context.** Every method only stores state (setup, volumes, mute) and plays nothing.

**Update order (one frame):**

1. Build the frame.
2. `spatial.updateListener(camera)`.
3. `music.update` (writes `frame.battleSeat`).
4. `raceSfx.events(queue)`.
5. `raceSfx.update`.
6. `engines.update`.
7. `wind.update`.
8. `tyres.update`.
9. `ambience.update`.
10. `mixer.tick(now)`.

### 3.2 `core` and the subsystem interface

```js
core = { ctx, mixer, loader, voices, spatial, fx, manifest, lowPower,
         now: () => ctx.currentTime,
         play(trigger, opts) → Handle|null,     // trigger string (or 'id:<id>')
         loop(trigger, opts) → LoopHandle,
         has(trigger) → boolean,                // a file for it is in the asset index
         log(msg, data) }                       // ?audiolog=1 → console.debug('[audio]', …)
```

Subsystem factories return any subset of:

```js
{ race(setup), menu(), update(frame), events(list, frame), cue(visual), overlay(o), result(r), story(id), dispose() }
```

`audio.js` calls each method in try/catch.

Factory names (fixed by WP0):

- `createEngineSystem`, `createWindSystem`, `createTyreSystem`
- `createMusicSystem`, `createAmbienceSystem`
- `createRaceSfx`, `createUiSounds`

### 3.3 Frame (one reused object, built by audio.js)

```js
frame = { dt, now, tick: state.tick, elapsed, countdown, done, mode, online,
  localSeat, actors: state.actors, local: runner.localActor,
  prevKart: seat => runner.previousKart(seat),   // never read .fall from it
  view, controls, radio, track, models, camera,
  finalLap,     // mode!=='test' && laps>1 && view.lap===view.laps && countdown===0 && !done
  lastSector,   // finalLap && view.sector === track.sections.length-1
  paused, battleSeat: -1 /* written by music.js */ }
```

### 3.4 WP1 module APIs

```js
// env.js
assetUrl(file) → string              // BASE_URL guard; never manifest.basePath
pickCodec() → 'ogg'|'m4a'            // canPlayType('audio/ogg; codecs=opus') on a throwaway <audio>, only after unlock
hasWebAudio() → boolean

// manifest.js (pure)
indexManifest(json, assetIndex) → { entries, byId, byTrigger: Map<trigger, entry>, byScope: Map<scope, entry[]> }
scopesOf(entry) → string[]           // scope is string | string[]
filesFor(entry, codec, assetIndex) → string[]   // only files present in the index; order: codec ext, m4a, mp3
resolveTrigger(index, trigger) → entry|null
validateManifest(json) → string[]

// mixer-math.js (pure)
dbToGain, gainToDb, sliderGain(v)=v*v, duckLevelDb(env, now), composeDucks(envs, now, floor=-30) // deepest wins
decideVoice(active, req, caps) → {action:'start'|'steal'|'drop', victim?}
createVariation(rng) → { variant(id,n) /* shuffle-bag, no immediate repeat */, rate(entry, kind), gainDb(entry, kind) }

// mixer.js
createMixer(ctx, {volumes, muted}) → { input(path), setVolume, setMuted,
  duck(id, {music, ambience, sfx, rival}, {attack=.03, hold=.15, release=.3}),
  modifier(name, on), musicFilter(hz, tc), musicPresence(on, fadeS), freeze(on), hidden(on), tick(now) }
// paths: 'music.song' 'music.layer' 'music.stinger' 'ambience' 'sfx.player' 'sfx.engine' 'sfx.rival' 'sfx.world' 'sfx.items' 'ui' 'voice'

// loader.js
createLoader({ctx, index, codec, fetchImpl=fetch, concurrency=4}) → {
  request(scope, {ids?}), want(ids, scope), release(scope),
  buffer(id, variant=1) → AudioBuffer|null,
  status(id) → 'missing'|'idle'|'loading'|'ready'|'failed', onReady(id, cb) }
// 'missing' = no file in the asset index → never fetched, never logged (one DEV summary count under ?audiolog=1).
// The first .ogg decode failure switches the session to m4a and retries once; a second failure → 'failed', silent.

// voices.js
createVoices({ctx, mixer, loader, index, spatial, fx}) → {
  play(triggerOrId, opts) → Handle|null, loop(triggerOrId, opts) → LoopHandle, stopBus(path, fadeMs) }
opts = { seat, local, at:{x,y,z}|null, preset:'engine'|'item'|'world'|'flyby', gainDb, rate, when,
         fallbackScale, priority, busPath, event }
Handle = { id, startedAt, stop(fadeMs=25) }
LoopHandle = { setGain(db,tc), setRate(r,tc), setFilter(hz,tc), setPosition(x,y,z), swap(triggerOrId, fadeS), stop(fadeS), ready }
// Not ready/missing: one-shot → fx.tone(entry.fallback, fallbackScale) when fallback is a legacy tone
// (count, go, click, boost, bump, launch, cell, mega, tier, crash, final), else silent;
// loops → a silent handle that starts with a 60 ms fade-in if the buffer ever arrives.
// 'engine-synth' / 'wind-synth' fallbacks are handled by engines.js / wind.js (fx.setSynth).

// spatial.js
createSpatial(ctx) → { updateListener(camera), panner(preset), place(p, x,y,z), dopplerRate(memo, x,y,z, dt), distanceTo(x,y,z) }

// volume-pref.js (pure)
VOLUME_KEYS = {master:'sproto.vol.master', music:'sproto.vol.music', sfx:'sproto.vol.sfx'}
DEFAULT_VOLUMES = {master:.85, music:.7, sfx:.9}; loadVolumes(storage); saveVolume(storage, bus, v)
```

`src/race-fx.js` changes (WP1, additive only):

- `attach(ctx, destination)`: `unlock()` reuses this context and connects `master` to `destination`.
- `setSynth({engine, wind})`: holds the engine gain and/or the wind gain at 0. `update()` returns early when both are off.
- Unchanged: `tone()`, `pause()`, `mute()`, and the test stubs `{reset, tone}`.

---

## 4. Bus graph

```
stream A/B (MediaElementSource) ─► slotGain A/B ─┐
final-lap layer (AudioBuffer) ─► layerGain ──────┼► musicLP (20 kHz idle) ─► musicEQ (lowshelf 120 Hz, peaking 3 kHz; 0 dB idle)
                                                 │      ─► musicDuck ─► music.song ─┐
stingers (AudioBuffer) ───────────────────────────────────────────► music.stinger ─┤
                                                                                   ├► music (−6 dB × user music²) ─────────────┐
beds / districts / crowd / emitters ─► ambLP ─► ambDuck ─► ambience (−4 dB) ───────────────────────────────────────────────────┤
player one-shots, tyres, wind, race-fx synth ─► sfx.player (0)  ─┐                                                              │
player engine layers + flame loop ──────────► sfx.engine (−6)    ┤                                                              │
rival engines / rival one-shots (panners) ──► sfx.rival (−4)     ┼► sfxPause ─► sfxDuck ─► sfx (0 × user sfx²) ─────────────────┤
countdown, fixtures, crossings, flybys ─────► sfx.world (−2)     ┤                                                              │
item one-shots / item loops ────────────────► sfx.items (−2)    ─┘                                                              │
ui (menus, HUD stings) ─► ui (−6 dB × user sfx²; never ducked or paused) ──────────────────────────────────────────────────────┤
voice (unused) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
                                     master (user master² × mute) ─► limiter (DynamicsCompressor thr −6, knee 0, ratio 8,
                                                                     attack .003, release .25) ─► destination
```

Starting mix targets (to be tuned by ear):

| Layer | Target |
|---|---|
| Songs (files at −16 LUFS) | ≈ −22 LUFS in the mix |
| Engines | each loop gain-compensated to −18 LUFS, then the `sfx.engine` bus trim |
| Beds (files at −24 LUFS) | ≈ −28 LUFS |

---

## 5. Manifest (final, owned by the lead)

### 5.1 Fields used by the runtime

| Field | Use |
|---|---|
| `id` | Engine layers, songs, the final-lap layer and stingers are addressed by id. |
| `bus` / `group` | Mixer input: `music/music` → `music.song` (songs), `music.layer` (kind `layer`), `music.stinger` (kind `stinger`). `sfx/engine` → `sfx.engine` for the local seat, `sfx.rival` otherwise. `sfx/player`, `sfx/world`, `sfx/items`, `ui/ui`, `ambience/ambience` map to the same-named input. Any sfx entry played for a non-local seat → `sfx.rival` at −20 priority. |
| `files` | Paths relative to `public/`, filtered by the asset index. Variants k > 1 are named `<id>_0k.<ext>`, in file order. |
| `variants`, `loop`, `priority`, `maxInstances`, `gainDb`, `pitchJitter` | As in SPEC §7. Missing `pitchJitter` → the §8 defaults. |
| `scope` | String or array: `boot`, `menu`, `race`, `circuit:trackXX`. |
| `triggers` | **The contract between code and manifest.** Code emits these strings. |
| `fallback` | Legacy race-fx tone name (`count go click boost bump launch cell mega tier crash final`), `engine-synth`, `wind-synth`, or absent (silent). |
| `family`, `layer`, `rpmNative` | Engine layers (§10). |
| `lufs` | Measured loudness. For engines, `ENGINE_LUFS` in `engine-families.js` takes precedence, because the manifest has nulls (§10.1). |
| `kind`, `bpm`, `beatsPerBar`, `bars`, `circuit` | Music. `kind`: `song` is streamed, `layer` is a buffer, `stinger` is a buffer. |
| `status` | `existing` / `generated` (files on disk), `new` (planned, maybe no file), `synth` (code-only, e.g. `syn_kart_reverse`). **The runtime ignores `status`; only the asset index decides whether to fetch.** |

### 5.2 Trigger families

The manifest is authoritative. These are the families the code emits:

| Family | Triggers (examples) | Emitted by |
|---|---|---|
| `ui.*` | `ui.focus`, `ui.slider`, `ui.results.row`, `ui.confirm`, `ui.back`, `ui.panel.open`, `ui.panel.close`, `ui.toggle.on`/`.off`, `ui.circuit.select`, `ui.garage.swap`, `ui.garage.view`, `ui.driver.select`, `ui.locked`, `ui.race.start`, `ui.pause`, `ui.resume`, `ui.bind.capture`/`.saved`/`.swapped`/`.timeout`, `ui.notice`, `ui.radio.open`/`.line`/`.close`, `ui.story.advance`, `ui.story.unlock`/`.flash`, `ui.car.unlock` | ui-sounds.js |
| `race.*` | `race.countdown.3/2/1`, `race.go`, `race.lap`, `race.lap.final`, `race.split.ahead`/`.behind`, `race.position.gain`/`.lose`, `race.finish.cross`, `race.hazard.ice`/`.wet`, `race.results.win`/`.podium`/`.other`, `race.record` | race-sfx.js, music director |
| `kart.*` | `kart.surface.<asphalt\|concrete\|cobble\|metal\|wood\|gravel\|ice\|wet>`, `kart.offroad`, `kart.splash`, `kart.drift.start`/`.loop`/`.charge.loop`/`.charge.good`/`.charge.perfect`/`.release.good`/`.release.perfect`/`.fail`, `kart.launch.good`/`.perfect`/`.overrev`, `kart.boost.pad`/`.strip`/`.super`/`.loop`/`.air`/`.trick`, `kart.slipstream.loop`/`.release`, `kart.engine.backfire`, `kart.air.launch`/`.hop`/`.trick`/`.land.light`/`.land.heavy`/`.sloppy`, `kart.bonk.light`/`.heavy`, `kart.wall.light`/`.heavy`/`.scrape`, `kart.fixture.hit`, `kart.spinout`, `kart.stun`, `kart.fall`, `kart.respawn`, `kart.wind.speed`, `kart.reverse` | race-sfx, tyres, engines, wind |
| `engine.<family>.<layer>` | `engine.kart.idle` … `engine.steam.chuff` | engines.js (by id) |
| `item.*` | `item.<type>.<phase>` with a generic fallback `item.<phase>` (§14.3); plus `item.pickup.smash`, `item.skybox.smash`, `item.roulette.tick`/`.reveal`, `item.incoming.rocket`/`.cursor`, `item.<type>.loop`, `item.shield.loop`, `item.shield.pop`, `item.box.shake`, `item.puck.arm` | race-sfx.js |
| `sky.*` | `sky.catapult`, `sky.cell`, `sky.mega`, `sky.tier.up`/`.down`, `sky.carve`, `sky.roll`, `sky.scrape`, `sky.clipped`, `sky.crash`, `sky.rammed`, `sky.ram`, `sky.touchdown`, `sky.crossing.warn`/`.plane`/`.birds`/`.satellite`, `sky.obstacle.fan`/`.sweeper`/`.shutter`, `sky.wind` | race-sfx, wind |
| `amb.*` | `amb.trackXX.bed`, `amb.track09.district.<rome\|petra\|agra\|greatwall\|machupicchu\|chichenitza\|rio>`, `amb.crowd.grandstand`/`.cheer`/`.finish`, `amb.track01.drum`, `amb.track04.bells`/`.watermill`, `amb.track05.habitat`, `amb.track06.monorail`, `amb.track07.surf`/`.gulls`/`.buoy`, `amb.track09.rio.gulls`, `amb.track03.waterfall`, `amb.track08.waterfall`/`.tunnel` | ambience.js |
| `music.*`, `story.*` | `music.menu`, `music.race.trackXX`, `music.race.final_lap`, `story.clockpart`, `story.spacetime` | music director |

**Legacy tone map** (`event-map.js` `LEGACY_TONES`, used by `audio.tone()`):

| Tone | Trigger |
|---|---|
| `count` | `race.countdown.3` |
| `go` | `race.go` |
| `click` | `ui.confirm` |
| `boost` | `kart.drift.release.good` |
| `bump` | `kart.wall.heavy` |
| `launch` | `sky.catapult` |
| `cell` | `sky.cell` |
| `mega` | `sky.mega` |
| `tier` | `sky.tier.up` |
| `crash` | `sky.crash` |
| `final` | `race.lap.final` |

### 5.3 Asset index (WP1)

- **Script:** `scripts/audio/build-asset-index.mjs` scans every `files` entry of the manifest and keeps those that exist under `public/`.
- **Output:** `src/audio/asset-index.json`:
  ```json
  { "files": ["audio/music/mus_menu_paddock.m4a", "…"] }
  ```
  Sorted, and with no timestamp, so the output is deterministic.
- **`--check`:** exits non-zero if the file is stale.
- **Test:** `tests/audio-manifest.test.js` asserts the index equals the disk state, so `npm test` catches a stale index.
- **When to re-run:** the lead re-runs the script whenever generated files land.
- **Runtime:** only `audio.js` imports the index (statically) and passes it to `indexManifest` and `createLoader`.
- **Effect:** an id with no indexed file is `missing`. It is never fetched, logs nothing, and uses its fallback.

---

## 6. Loading scopes

| Scope | Requested when | Notable content | Released |
|---|---|---|---|
| `boot` | `unlock()`, if unmuted (else on first unmute) | `ui_*`, `sfx_race_count`, `sfx_race_go`, finish/record stingers | never |
| `menu` | unlock on the lobby screen; `menu()` | `stg_clock_part`, `stg_spacetime_car`. The menu theme streams; it is not decoded. | kept |
| `race` | `race()` | Loaded in this order: player engine family, wind, surface asphalt loop, countdown/impacts/boosts, other families present (`want`), items, sky, `stg_final_lap`, `mus_layer_final_lap_perc` (decoded buffer, ~20 MB stereo) | on `menu()` only if `lowPower` or `navigator.deviceMemory ≤ 4` |
| `circuit:<id>` (array scopes match any member) | `race()` | beds, districts, crowd, emitters. The circuit song is preloaded on the idle element. | on `menu()` or another circuit |

Loader rules:

- At most 4 fetches run at once.
- Each scope has its own `AbortController`.
- Buffers are reference-counted across scopes.
- **A race never waits on loading:**
  - one-shots fall back to their legacy tone;
  - loop handles start silently when their buffer arrives;
  - the engine and wind systems keep `fx.setSynth` on until their layers are ready (§10).
- Nothing is requested while muted or without a context (§0).

## 7. Voice limits and priority

| Bus | One-shot cap | Loops (managed by their own system) |
|---|---|---|
| `sfx.player` | 12 | surface A/B, squeal, sparks, scrape, splash spray, wind ×2, draft, shield, carve |
| `sfx.engine` | — | player: up to 4 layers + cushion + flame loop + reverse synth |
| `sfx.rival` | 8 | 4 rival voices × 2 layers (2 voices when `lowPower`) |
| `sfx.world` | 6 | crossings, flybys, sky obstacle loops ≤ 2 |
| `sfx.items` | 10 | item loops ≤ 3, incoming 1 |
| `ui` | 4 | — |
| `ambience` | — | bed/district 1 (+1 while crossfading), crowd 1, emitters ≤ 2 |
| music | stingers 2 | streams 2, layer 1 |
| global one-shots | 32 | — |

- **Priorities** come from the manifest: engines 95, stingers/music 100, and so on.
- **Rival seats** get −20.
- **`decideVoice` (steal rule):**
  1. If the id is at `maxInstances`, steal its oldest instance when that instance's priority ≤ the request's; otherwise drop the request.
  2. If the bus cap is reached, steal the lowest-priority voice (oldest among equals) with priority ≤ the request's; otherwise drop.
  3. Apply the same rule to the global cap.
- Stolen voices fade out in 15 ms. Loops are never stolen.

## 8. Variation rules

- **Variants:** a shuffle-bag per id; the same variant never plays twice in a row.
- **Pitch jitter** (`rate = 1 + U(−j, j)`):
  - `j = entry.pitchJitter` when the manifest sets it;
  - otherwise .03 by default;
  - .06 for impacts (`kart.wall.*`, `kart.bonk.*`, `kart.air.land.*`, `item.*.bounce`, `*.smash`, `kart.splash`, `kart.air.hop`);
  - .01 for `ui.*`;
  - 0 for countdown, music, stingers and every loop.
- **Gain jitter:** ±1.5 dB by default; ±.5 dB for UI; 0 for countdown, music and loops.
- **Intensity** (applied before jitter):
  - Impacts: gainDb = −12 + 12·clamp(v/8). `v` is the closing speed or `−suspensionVelocity`. When v > 5, use the `.heavy` trigger.
  - Landings: scale by `lastAirTime`.
  - Splash: scale by speed.
- **Chain pitch** (as the synth did):
  - `sky.cell`: 1 + .06·min(10, skyChain);
  - `sky.tier.up`: 1 + .06·skyTier.
  - The same scale is passed to the legacy fallback as `fallbackScale`.

## 9. Spatial model

**Listener.**

- The listener is the camera, updated once per frame right after `syncWorld`.
- Position comes from `camera.position`.
- Forward is (0,0,−1) rotated by `camera.quaternion`, and up is (0,1,0) rotated the same way. Do not use `matrixWorld`; it is stale until render.
- Prefer the AudioParam API; fall back to `setPosition`/`setOrientation` on Firefox.

**Local player sounds are 2D** (no panner).

**Panner presets** (all `equalpower`, `inverse` distance model):

| Preset | refDistance | rolloff | maxDistance | Extras |
|---|---|---|---|---|
| `engine` | 8 | 1.0 | 300 | lowpass after the panner: 18 kHz − 14 kHz·clamp(d/150) |
| `item` | 5 | 1.3 | 200 | — |
| `world` | 10 | 1.0 | 400 | — |
| `flyby` | 40 | .6 | 900 | Doppler on |

**Positions.**

| Source | Position |
|---|---|
| Rival engines | `models[actor.id].position` (already interpolated by `syncWorld`) |
| Cues with s/x/height | `track.sampleInto(s, x, ownScratch).position`, with `height` added to y |
| Crossings | the lane frame at the obstacle's `s` |

**Rival voices.**

- Every 150 ms, rank rivals by distance. Ghosts are not actors and are never voiced.
- Voice at most 4 rivals (2 when `lowPower`) within 160 m.
- Hysteresis: a new rival replaces a voiced one only if it is ≥ 15 % closer.
- Fade voices in/out over 200 ms. When a voice moves to a rival of another family, use `swap` (.15 s).

**Doppler.**

- rate × c/(c + v_r), with c = 171.5 (343 × .5).
- v_r is the smoothed rate of change of distance, with a time constant of .15 s.
- Clamp the result to ±6 %. Doppler is off when `lowPower`.

**Battle focus.** The rival at `frame.battleSeat` gets +3 dB and its refDistance ×1.5.

---

## 10. Engine model (`engine-families.js` and `engine-model.js` pure; `engines.js` runtime)

### 10.1 Families, layer points and loudness

Layer points are each entry's `rpmNative`.

| Family | Cars (QA §5) | Layers @ rpmNative | `ENGINE_LUFS` | S (semitones per 1.0 r) | Rate clamp | Audio gears |
|---|---|---|---|---|---|---|
| kart | apex, needle, pogo, gecko, relay, geep, barrage, track-formula, track-rally, track-prototype, track-drift, ringrunner, sunny-sidecar, amber-beetle, groove-racer, bumper-bolt, tiki-barrel, bamboo-trike, bone-wyrm, spacetime, bronze-bell | idle .12, low .35, mid .60, high .85 | −18.6 / −20.4 / −16.9 / −16.7 | 14 | .78–1.30 | 3; u edges [0, .42, .80, 1.45] |
| heavy | ironhide, crestline, track-hot-rod, market-dragster, mud-marauder, ice-cream-van, ramp-tug, tarmac-press, quarry-dumper, vermilion-loader, sky-mixer, boom-crane, mint-digger, forklift-rat | idle .12, low .35, mid .60, high .85 | −15.7 / −17.4 / −15.5 / −16.0 | 12 | .80–1.25 | 4; [0, .30, .58, .90, 1.45] |
| electric | saucer, violet-orbit, arctic-skip, volt-fork, rail-ghost, solar-cushion, hexshift, manta, track-electric, twin-current, violet-marble | low .35, mid .60, high .85 | −17.1 / −19.8 / −15.6 | 16 | .75–1.35 | gearless |
| hover (extra layer) | saucer + `conceptCarById(id).hover` (arctic-skip, violet-orbit, volt-fork, rail-ghost, solar-cushion, reed-skimmer) | cushion | −15.3 | — | — | — |
| marine | skipper, reed-skimmer | low .35, high .85 | −19.9 / −14.8 | 13 | .78–1.30 | gearless |
| cart | shopping-cart | rattle | −21.4 | — | — | — |
| steam | steam-sprint | chuff | −18.3 | — | — | — |
| sail | windskiff | (no motor) | — | — | — | — |

Single-loop families and the hover layer:

- **cart:** rate .55 + .75·min(u, 1.4); gain ramps −40 → 0 dB over u = 0 → .3.
- **steam:** rate .5 + 1.1·min(u, 1.2), plus the kart family at −12 dB.
- **sail:** the hover cushion at −8 dB with rate .8 + .3·u, plus wind +3 dB.
- **hover cushion:** gain = −6 + 20·log10(.5 + .5·(1 − min(u, 1))) dB, a further −4 dB when airborne; rate .9 + .25·min(u, 1.4).

General rules:

- **Unknown car → kart.**
- **Loudness compensation:** each loop gets `−18 − ENGINE_LUFS[id]` dB.
- **Missing layers:** a layer that is `missing` or not ready drops out of the point list.
- **Fallback:** while the player's family has fewer than 2 ready layers (1 for single-loop families), `fx.setSynth({engine:true})` keeps the old drone. Once enough layers are ready, set `{engine:false}` with a .3 s crossfade.

### 10.2 RPM r ∈ [0,1] and load L ∈ [0,1]

```
cruise = CRUISE_SPEED * (k.tuning?.speed ?? 1);  u = k.speed / cruise      // ground ≤ ~1.45, flight ≤ 2.2
Geared:   gear g with hysteresis (up at edge[g+1], down at edge[g+1] − .06)
          x = clamp((u − edge[g]) / (edge[g+1] − edge[g]));  rG = g===0 ? lerp(.12,.92,x) : lerp(.50,.92,x)
Gearless: rG = .12 + .83 * clamp(u/1.4) ** .85
r* = rG + .05*b.tier + (k.sliding ? .04 : 0) + (!k.grounded && !k.flying ? .10*L : 0)
Flight:          r* = .62 + .08*b.skyTier + .10*clamp((k.speed − 1.6*cruise)/(.6*cruise))
Countdown:       r* = .12 + .85*b.rev ; limiter = b.rev >= .995 (OVER-REV)
Reverse:         r* = .18 + .20*k.reverseSpeed/5 ; plus syn_kart_reverse (code oscillator whine 600→900 Hz, −18 dB; status synth)
Stun:            r* *= .7 ;  Fall (k.fall): r* = .12, voice −12 dB ;  Finished: r* → .25, L → .2
Smoothing:       r += (r* − r)(1 − e^(−dt·k)), k = 10 up / 6 down; on upshift k = 25 for 60 ms
L local  = countdown ? b.revThrottle : (controls?.brake ? 0 : (controls?.throttle ?? 0))    (τ 60 ms)
L rival  = clamp(.5 + ((k.speed − prev.speed)·60)/12, 0, 1)                                 (τ 120 ms)
```

All fields read are latched or interpolated. Nothing is ever written back to `k` or `b`.

### 10.3 Mix and shaping

**Layer crossfade.**

- Find the bracketing points p_i ≤ r ≤ p_{i+1} and let x = (r − p_i)/(p_{i+1} − p_i).
- Gains: g_i = cos(xπ/2) and g_{i+1} = sin(xπ/2) (equal power).
- Outside the range, the end layer plays at gain 1.

**Rate:** rate_i = clamp(2^((r − p_i)·S/12)).

**Rivals:** only the bracketing pair plays. When the bracket changes, `swap` with an 80 ms fade.

**Voice gain and tone.**

- gain (dB) = comp − 9 + 6·L + 3·r.
- Voice lowpass: 1800 + 9000·(.35 + .65·L)·r Hz.
- In flight the engine drops −4 dB.

**Flame loop** (`kart.boost.loop`, `sfx_boost_flame_loop`):

| b.tier | Gain |
|---|---|
| 0 | off |
| 1 | −6 dB |
| 2 | 0 dB |

- Plus `b.ignition`·4 dB on top.
- Rate 1 + .05·tier, 120 ms fades.

**Rev limiter.**

- A square LFO at 13 Hz feeds a depth gain (0 or .35), which is summed into the voice gain AudioParam.
- While the limiter is active, r is pinned at .97.
- `kart.launch.overrev` plays on the OVER-REV feedback.

**Backfire (P2).**

- Trigger `kart.engine.backfire`, local seat only.
- Fires when L drops from > .7 to < .15 while r > .7.
- Cooldown .8 s.

**API:**

```js
createEngineModel(family) → { step(input, dt) → {r, gear, limiter, layers:[{id, gain, rate}], flameDb, cushionDb, cutoffHz, voiceDb} }
layerMix(points, r, S, clamp, out); familyOf(carId); ENGINE_LUFS; FAMILY_LAYERS
```

---

## 11. Surfaces, tyres, wind

### 11.1 `surface-table.js` (pure)

```js
SURFACES = ['asphalt','concrete','cobble','metal','wood','gravel','ice','wet']   // = kart.surface.<s>
surfaceFor(trackId, sector, lateralFrac, {ice, wet, offroad}) → surface
```

Precedence, first match wins:

1. `offroad` → `gravel` (also emits `kart.offroad`).
2. On ice (`distanceToIce(s) === 0`) → `ice`.
3. Wet (`wetAt(s, x) > .025`) → `wet`.
4. Edge: |lateralFrac| > .82 on a sector whose `sectorFinishes` weight is −1 → `cobble`.
5. The table below.

Sampling: every 100 ms, using our own `createTrackSample()`.

| Circuit | Default | Overrides (sector: surface) |
|---|---|---|
| track01 | concrete | 2: metal (drum floor), 9: metal (Switch Bridge) |
| track02 | asphalt | edges → gravel |
| track03 | asphalt | +1 sectors (4, 6, 10): wood; −1 edges: cobble |
| track04 | cobble | — |
| track05 | metal | — |
| track06 | asphalt | verify the deck sectors in the track06 art → metal |
| track07 | concrete | 7: metal (Lock Chamber); verify the pier sectors 1/11 → wood |
| track08 | asphalt | verify sector 5 (Canopy Traverse) → wood |
| track09 | per district | 0–1, 5–8: cobble; 2–3, 9: gravel; 4: concrete; 10–11: asphalt (verify against `wonders-road.js`) |

Notes:

- `concrete` resolves to the asphalt loop through the manifest triggers.
- Each table row has exactly 12 sectors (tested).
- WP2 resolves the "verify" cells against the art files.

### 11.2 `tyres.js` (local kart)

**Roll.**

- Two loop slots, A and B. A surface change crossfades them over .15 s (equal power).
- Gain (dB) = −30 + 24·smoothstep(2, 45, speed), only while grounded; fade out over 80 ms when airborne.
- Rate .8 + .35·min(u, 1.4).
- Hover cars have no roll and no squeal, but on wet they get the wet loop.

**Drift.**

- `kart.drift.start` plays on `k.sliding` rising or a `slideId` change.
- `kart.drift.loop` (squeal) runs while sliding, grounded and above 6 m/s:
  - gain (dB) = −18 + 12·clamp(|slipAngle|/.5);
  - rate 1 + .03·pips;
  - surface tweaks: on gravel, the roll gets +6 dB instead; on ice, the ice loop gets +4 dB; on wood or metal, rate ×1.08 and −3 dB.
- `kart.drift.charge.loop` (sparks) runs while charging:
  - gain −14 dB, plus 3 dB at GOOD and 6 dB at PERFECT;
  - rate 1 at none, 1.06 at GOOD, 1.12 at PERFECT.

**Scrape.** `kart.wall.scrape` loops while `wallCooldown > 0`, speed > 5, and contact is retriggered within .3 s. Thuds get a 250 ms per-seat cooldown, which ends the 18 Hz buzz.

**Splash.** `kart.splash` plays on a dry → wet change above 8 m/s, with gain scaled by speed.

### 11.3 `wind.js`

**Ground** (`kart.wind.speed`):

| Parameter | Value |
|---|---|
| Gain | −40 + 34·smoothstep(.35, 1.4, u) dB |
| Lowpass | 600 + 7000·clamp(u/1.4) Hz |
| Rate | .9 + .2·clamp(u/1.4) |
| Off a ramp | +3 dB while airborne |

**Flight** (`sky.wind`):

- Gain (dB) = −14 + 12·rush, where rush = clamp((speed − 80)/45).
- Rate .9 + .25·skyTier/3.
- The ground loop drops −6 dB; transitions take .4 s.

**Fallback:** `fx.setSynth({wind:true})` until these loops are ready.

---

## 12. Music director (`music-director.js` pure; `music-player.js`, `music.js` runtime)

### 12.1 API

```js
createMusicDirector({ meta, position }) → {
  menu(now), race({trackId, songId, laps, mode}, now),
  frame({now, countdown, finalLap, lastSector, done, paused, onlineMenu, panel, battle}),
  finishLine(now), result({place, racers, mode, record, flashes}, now), story(id, now),
  advance(now), nextDue(), drain() → Command[], get state, get modifiers }
meta(id) → {bpm, beatsPerBar, bars, kind, durationS?}     // from the manifest
position(slot) → {pos, rate}|null                         // song position from the player's anchor

Command =
  {cmd:'stream', slot, id, at, offset, gainDb, fadeS, lpHz?} | {cmd:'fade', slot, gainDb, fadeS, at}
| {cmd:'stop', slot, fadeS, at} | {cmd:'preload', slot, id} | {cmd:'rate', slot, rate, at}
| {cmd:'layer', id, at, offset, rate, gainDb, fadeS} | {cmd:'layerStop', fadeS, at}
| {cmd:'filter', hz, tcS} | {cmd:'presence', on, fadeS} | {cmd:'duck', id, db, attack, hold, release}
| {cmd:'stinger', id, at} | {cmd:'bed', trigger, gainDb, fadeS}
```

**Glue (`music.js`):**

- Feeds the frame into the director.
- Executes the commands through `music-player` and the mixer.
- Calls `setTimeout(advance, nextDue)`, so transitions also run in menus, where there is no race frame.

**`race-music.js` (WP3):**

- `CIRCUIT_SONGS` maps track06–09 to `neon-overdrive`, `harbor-slipstream`, `canopy-cascade` and `wonders-wide-open`. Their `.mp3` files exist, so the `race-music` test passes.
- Adds `songId(song) → 'mus_song_' + snake(song)`.
- Adds `MENU_SONG = 'mus_menu_paddock'` and `FINAL_LAP_LAYER = 'mus_layer_final_lap_perc'`.

The bar length is `bar = beatsPerBar·60/bpm` at song rate 1.

### 12.2 States and transitions

| From → To | Trigger | Timing / quantisation | Fades |
|---|---|---|---|
| silent → `menu` | `unlock()` on the lobby, or `menu()` | immediate | menu theme (140 BPM, 40 bars) fades in over 2.0 s |
| `menu` → `loading` | `race()` | immediate | menu fades out over 1.0 s; the idle slot `preload`s the circuit song |
| `loading` → `countdown` | first frame with countdown C > 0 | the song starts at offset p0 = ceil(C/bar)·bar − C, so **GO lands on a downbeat** | fade in over .8 s to −14 dB, lowpass 1.2 kHz |
| `loading` → `race` | first frame with countdown 0 (Test Drive section start) | song plays from 0 | fade in over .8 s to 0 dB |
| `countdown` → `race` | countdown reaches 0 | immediate | lowpass → 20 kHz (τ .12 s); gain → 0 dB over .6 s |
| `race` → `final_lap` | `frame.finalLap` rising edge (also emits `race.lap.final`) | see the steps below this table | — |
| race states → `finish_hold` | `finishLine()` (local `actor.finish` becomes set) | `duck finish_gap` (music −24, sfx −10, ambience −10; attack .02 / hold .15 / release .25); `race.finish.cross` at t + .15; then music at −10 dB; layer stops over .4 s | — |
| race states → `finish_win` / `finish_podium` / `finish_other` | `result()` | song and layer fade out over .4 s, then the stinger. Quick Race: place 1 → `race.results.win`, places 2–3 → `.podium`, else `.other`. Time Trial: `.other`. | — |
| … + `new_record` | `result({record:true})` (trial personal best) | `race.record` (`stg_new_record`) at the end of the result stinger + .2 s | — |
| `finish_*` → `results` | last stinger end + .5 s | timer | menu theme starts from 0, fades in over 2.0 s to −3 dB |
| `results` → `menu` | `menu()` | immediate | −3 → 0 dB over 1.0 s, same element, no restart |
| any → `countdown` (restart) | `race()` | the current slot fades out over .3 s, song rate resets to 1, layer stops; the song restarts with the p0 rule | — |
| race states → `menu` (leave the race) | `menu()` | crossfade 1.5 s; menu theme from 0; layer stops | — |
| `menu` + story | `story(c3\|c5\|c7\|c9)` | `story.clockpart` / `story.spacetime` stinger, with menu music ducked −6 dB for the stinger length | — |
| `results` + flashes | `result({flashes})` | `ui.story.flash` after the stingers | — |

Steps for `race` → `final_lap`, where t0 is the detection time:

1. At t0, play `stg_final_lap` and duck the song −8 dB (attack .05 s, held for the stinger length, released over .4 s).
2. T = the first song bar line ≥ t0 + .5 s.
3. At T, set the song's `rate` to **1.03**, with `preservesPitch=false` for a slight lift.
4. At T, start the `layer` `mus_layer_final_lap_perc` at offset 0, with rate = songBpm/150 × 1.03 and gain −3 dB, fading in over 1 bar.
5. The layer loops for its 32 bars and is re-synced every 8 bars (§12.4).

Mode exceptions:

- **Test Drive** has no `final_lap` and no `finish_*` states.
- **Online:** while `runner.phase==='waiting'`, the director stays in `loading`.

### 12.3 Modifiers (stack on any state)

| Modifier | When | Treatment | In / out |
|---|---|---|---|
| `paused` | offline race with a modal open (pause, settings, driving, tools, race-exit, restart, hub-exit, story) or the controller open | music: lowpass 900 Hz and −8 dB, layer included; sfx player/engine/rival/world/items → −60 dB (sfxPause); ambience −12 dB with lowpass 1.2 kHz; ui untouched | .25 / .35 s |
| `onlineMenu` | online, same modals (the race continues) | music: lowpass 2 kHz and −4 dB; sfx −6 dB | .25 / .35 s |
| `panel` | lobby modals | music −3 dB | .3 s |
| `battle` | `battle.js` reports on | presence EQ (peaking +2.5 dB @ 3 kHz, Q .8; lowshelf +1.5 dB @ 120 Hz); music +1 dB; crowd +3 dB (01–03); the battling rival's engine +3 dB | 1.0 / 2.0 s |
| `finalPush` | `frame.lastSector` | presence EQ; `sfx.rival` +2 dB; crowd +6 dB | 1.5 s |
| `flight` | local `k.flying` | ambience lowpass 1.5 kHz and −6 dB | .4 s |
| frozen / hidden | `freeze()` / `visibilitychange` | `ctx.suspend()` and pause the streams | immediate |

### 12.4 Player mechanics (`music-player.js`)

**Elements.**

- Elements A and B are created once, after unlock, with `preload='auto'`, `loop=true`, `crossOrigin` unset (same origin), and `preservesPitch=false` (plus the `moz`/`webkit` variants).
- Each gets one `createMediaElementSource` → `slotGain` → `musicLP`.

**src choice.**

- Use the indexed files in this preference order: `.ogg` (when Opus is supported), then `.m4a`, then `.mp3`.
- Songs ship as `.ogg` + `.mp3`; the menu theme ships as `.ogg` + `.m4a`.

**Anchor.**

- The anchor is `{ctxT, pos, rate}`. It is set on `playing`, on every `rate` change, and every 2 s (smoothed, α .2).
- Song position = pos + (ctx.currentTime − ctxT)·rate.
- When `currentTime` goes backwards (a loop wrap), re-anchor immediately. The bar grid restarts at each wrap, because the downbeat is at t = 0 and the `.ogg` loops are whole bars.

**Scheduled start** at context time T, from offset p:

1. Call `play()` at T − .15 s, with gain 0 and `currentTime = p − .15`.
2. At T, correct once if the error is over 40 ms.
3. Ramp the gain from T.

**Rate change at T.** Set `el.playbackRate` from a callback scheduled .02 s early, then re-anchor.

**Final-lap layer.**

- An `AudioBufferSourceNode` (`loop=true`) started at exactly T into `music.layer`, with `playbackRate` = songBpm/150 × 1.03.
- **Drift check every 8 bars.** Compare the song's bar phase with the layer's phase, (ctx.currentTime − startT)·layerRate mod bar150. If the error is over 30 ms, start a fresh source at the next bar line with the corrected offset and crossfade it in over 20 ms.

**Stingers.** Buffers started at exact context times into `music.stinger`. They are never ducked by song ducks.

### 12.5 Battle detector (`battle.js`, pure)

```js
createBattleDetector({near=12, far=18, onAfter=1.5, offAfter=2.0}) → { update(dt, input) → {on, seat}, reset() }
input = {localS, rivals:[{seat, s, out}], finalLap, position, racing}   // s = cumulative k.s; out = finished || fall
```

- **Turns on** when a rival stays within `near` metres along s for ≥ 1.5 s, while racing and (on the final lap or in position ≤ 3).
- **Turns off** after no rival within `far` for ≥ 2.0 s, or when the conditions stay false for 2 s.
- The tracked seat is sticky; it switches only if another rival is ≥ 30 % closer.
- During a battle, position stings play +2 dB.

### 12.6 Tension plan

| Moment | Treatment |
|---|---|
| Grid | Muffled song pre-roll, with GO on the downbeat. The rev limiter, and rivals revving (every seat has `b.rev`). |
| Final lap | Stinger, then on the next bar line a tempo lift (1.03) plus the shared percussion layer, bar-synced. |
| Last sector of the final lap | `finalPush`: presence lift, rivals forward, crowd swell. |
| Close battle | Presence EQ, the battling rival's engine forward and wider, crowd lift, louder position stings. |
| Finish | A 150 ms near-silence gap, the finish-cross hit, the place stinger, and the record stinger if any. |
| Results | The menu theme returns softly; story flash sting. |

---

## 13. Ducking table (`mixer.duck`; the deepest duck wins; floor −30 dB)

| id | Trigger | music | ambience | sfx | rival | attack / hold / release |
|---|---|---|---|---|---|---|
| `impact` | `kart.wall.heavy`, `kart.bonk.heavy`, `kart.spinout`, `kart.fixture.hit`, `kart.air.land.heavy`, `sky.crash`, item hit on the local seat | −4 | −3 | — | — | .03 / .15 / .30 |
| `final_sting` | `stg_final_lap` | −8 (song only) | — | — | — | .05 / stinger length / .4 |
| `finish_gap` | local finish cross | −24 | −10 | −10 | −10 | .02 / .15 / .25 |
| `finish_sting` | result stinger | song out | −6 | −6 | −6 | .1 / length / .8 |
| `story_sting` | story stinger in the menu | −6 | — | — | — | .1 / length / .6 |
| `radio` | `frame.radio` non-empty | −3 | — | — | — | .1 / while on / .4 |
| `incoming` | `a.incoming` on the local seat | −3 | −3 | — | — | .05 / while on / .3 |

The countdown pre-roll is director gain, not a duck. Modifiers are in §12.3. UI is never ducked.

---

## 14. Events, diffs, rollback and dedupe

### 14.1 Flow

**Offline:**

- `session.js` `onAfterTick` drains once per tick.
- The cue player gets the list for visuals only (its tones are silenced, §16) and `audio.events(list)` gets the same list.
- Item visuals reach `audio.cue(visual)` through `coreCue`.

**Online:**

- `main.js` drains once per frame and sends the list to both the cue player and `audio.events`.
- Item cues arrive as `{type:'cue'}` events.

**Queue:**

- `events` and `cue` only enqueue.
- Cap 128: on overflow, drop the oldest entry with priority < 90.
- `race-sfx.events(queue, frame)` runs inside `audio.update`, so nothing plays inside a sim tick.

### 14.2 `event-gate.js` (pure)

```js
createEventGate({simDt = 1/60, lateMs = 100}) → { accept(ev, nowTick) , remember(ev, handle), cancel(ev),
  rateLimit(key, nowS, cooldownMs), confirmDiff(key, cond, tick, online), reset() }
```

| Rule | Detail |
|---|---|
| cancel | If the event is still queued, skip it (WeakSet). If it already played with a handle ≤ 400 ms old, `stop(25)`. Otherwise let it ring. |
| late | When `ev.late && (nowTick − ev.tick)/60 > .1`, drop it. Exceptions: `finish` is never dropped; `tone:go` is dropped only after .25 s. |
| finish | Final when delivered. Acted on only for `ev.seat === localSeat`. |
| rate limit | Keyed on `${trigger}:${seat}`. Default 60 ms; 120 ms for impacts, 80 ms for pickups, 50 ms for bounces, 250 ms for wall thuds. |
| diffs | Read once per frame, from latched signals only (QA §4e). Online one-shots also need `confirmDiff` (≥ 2 ticks). The per-seat memo resets when elapsed decreases, on `race()`, or when the actor count changes. |
| isolation | Never write sim objects. No `kartFootprint`/`laneBounds`. Use our own track-sample scratch. Never sample per tick online. |
| errors | Every handler is guarded. Audio errors never reach `runner.advance` or the session tick. |

### 14.3 Routing (`event-map.js`)

```js
EVENTS: tone:count → 'race.countdown.3' (sim beeps 2,1 → .2/.1 by order since race start), tone:go → 'race.go',
        pickup → 'item.pickup.smash', skyBox → 'item.skybox.smash',
        bump → classify (14.4), boost → b.feedback /PERFECT \+/ ? 'kart.drift.release.perfect' : 'kart.drift.release.good',
        finish → director
CUES:   cueTrigger(phase, type) → first of [`item.${type}.${phase}`, `item.${phase}`] that the manifest resolves,
        with phase aliases muzzle→'muzzle', blast→'blast', bounce→'bounce'; 'hit:obstacle' → 'item.obstacle.hit';
        'block:siphon' → 'item.siphon.block'; unresolved → IGNORE (must be listed, coverage test)
NOTICES (noticeTime rising): CRASH → flying ? 'sky.crash' : 'kart.wall.heavy'; RAMMED → flying ? 'sky.rammed' : 'kart.bonk.heavy';
        'RAM!' → flying ? 'sky.ram' : 'kart.bonk.heavy'; CLIPPED → 'sky.clipped'; 'DRUM HIT'|'DOOR HIT' → 'kart.fixture.hit';
        SLIPSTREAM → 'kart.slipstream.release'; 'BOX SHAKEN OFF' → 'item.box.shake'
FEEDBACK (b.feedback change with feedbackTime rising): PERFECT LAUNCH → 'kart.launch.perfect'; GOOD LAUNCH → 'kart.launch.good';
        OVER-REV → 'kart.launch.overrev'; TOO EARLY|TOO LATE → 'kart.drift.fail'; TRICK… → 'kart.air.trick' + 'kart.boost.trick';
        SLOPPY LANDING → 'kart.air.sloppy'; AIR BOOST → 'kart.boost.air'
IGNORE: notices ITEM HIT, SHIELD BLOCK, SODA SIPHONED, BASS BUMP, SLIPPERY!, HOP TWICE!, LAND TO USE SPRINGS, *INCOMING (state-driven);
        feedback GO, RAIL HIT (wall diff), mini-turbo labels (boost event)
LEGACY_TONES (§5.2); STORY = {c3:'story.clockpart', c5:'story.clockpart', c7:'story.clockpart', c9:'story.spacetime'}
EMITTED: the full list of trigger strings code can produce (for the coverage test)
routeEvent(ev, localSeat) → {trigger, local, at:'kart'|'road'|null, priority}|null
```

Seat routing:

- The local seat plays 2D.
- Other seats play spatially (`item`/`engine` preset) on `sfx.rival` / `sfx.items`, at −20 priority.
- `ev.cue.isPlayer` is never trusted; compare `seat === localSeat`.
- A notice and a cue for the same thing in the same frame are merged by the rate limit.

### 14.4 Per-frame diff detectors (`race-sfx.js`; local seat unless noted)

| Detect | Signal (latched) | Trigger |
|---|---|---|
| bump class | A `bump` event on the local seat. If `k.wallCooldown ≥ .28` it hit a wall, else a kart. Strength = max(−suspensionVelocity, \|bumpVelocityX/S\|). | `kart.wall.light`/`.heavy` (`RAIL HIT` → heavy); `kart.bonk.light`/`.heavy` |
| rival bumps | `bump` for other seats within 40 m | `kart.bonk.light`, spatial, −6 dB |
| air | `grounded` true → false, not hopping, `vy > 2` | `kart.air.launch` |
| hop | `hopping` rises | `kart.air.hop` |
| landing | `lastAirTime` changed while grounded | `kart.air.land.light` (< .35 s) / `.heavy` |
| drift grade | `driftGrade` null → GOOD → PERFECT while charging | `kart.drift.charge.good` / `.perfect` |
| boosts | `b.ignition` jumps > .3 with no boost event → `kart.boost.pad`; `b.tier` → 2 → `kart.boost.super` | |
| stun / fall / respawn | `stunRemaining` rises (> .5 → `kart.spinout`, else `kart.stun`); `k.fall` rises; `k.rescues` increments | `kart.fall`, `kart.respawn` |
| roulette | `a.roulette` starts; `pickupPreview` step changes; it ends | `item.roulette.tick` / `.reveal` |
| state loops | `a.incoming` (RELAY → `item.incoming.rocket`, CURSOR → `.cursor`); `a.shield > 0` → `item.shield.loop` (end with the shield still up → `item.shield.pop`); `a.draft > .2` → `kart.slipstream.loop` (gain = draft); live `play.objects` near the listener → `item.<type>.loop` (P2) | |
| lap | `view.lap` increments and it is not the final lap (the director emits `race.lap.final`) | `race.lap` |
| split | `view.split.at` changes; ahead if seconds ≤ the session best for that sector (or there is none yet) | `race.split.ahead` / `.behind` |
| position | `view.position` stable for ≥ .25 s and ≥ .4 s since the last sting; Quick Race mode only | `race.position.gain` / `.lose` |
| sky | `k.flying` rises → `sky.catapult`; `b.skyCells` increments → `sky.cell` (MEGA → `sky.mega`); `b.skyTier` ↑ / ↓ → `sky.tier.up` / `.down`; `k.rollTime` rises → `sky.roll`; `k.skyCarve` → `sky.carve` loop; flying true → false → `sky.touchdown` | |
| crossings | Lane obstacle `crossing` with `laneS ≥ ob.warn`, once per (lane, lap, index): `sky.crossing.warn` (ui), then the flyby by variant (`flyby` preset) | |
| sky obstacles | fan / sweeper / shutter within 80 m in the current lap's layout | `sky.obstacle.*` spatial loops (P2) |
| hazards | `distanceToIce` crossing 60 m / `distanceToWet` crossing 48 m, once per patch | `race.hazard.ice` / `.wet` |
| radio | `frame.radio` empty → text → `ui.radio.open`; text changed → `ui.radio.line`; text → empty → `ui.radio.close`; plus the `radio` duck | |
| finish | `local.finish` becomes set | director `finishLine` |

---

## 15. UI and settings (WP4)

### 15.1 `ui-sounds.js`

Listeners (all delegated on `document`):

| Listener | Note |
|---|---|
| `click` | bubble phase, so it fires after `soundToggle` has unmuted |
| `focusin` | — |
| `change` (select) | — |
| `input` (range) | — |
| `overlay()` changes | forwarded by the facade |

| Source | Trigger |
|---|---|
| `[data-locked="true"]`, `[aria-disabled="true"]` | `ui.locked` |
| `[data-choice]` (driver step / car step, from the garage DOM) | `ui.driver.select` / `ui.garage.swap` |
| garage front/rear view button | `ui.garage.view` |
| `[data-track]` | `ui.circuit.select` |
| `#audio`, `#motion-setting` (after the click, read `aria-pressed`) | `ui.toggle.on` / `.off` |
| `#circuits-back, #modes-back, .garage-back, #cancel-panel, #stay-racing, #driving-back, #graphics-done, #online-leave, #back-home` | `ui.back` |
| `#garage-next` (launching), `#apply-test`, `#again`, `#confirm-restart` | `ui.race.start` |
| `#story-next` | `ui.story.advance` |
| other `button` | `ui.confirm` |
| `focusin` inside `#lobby` / `#overlay` (40 ms limit; skipped within 150 ms of a panel opening or 100 ms of a pointer click); in results lists → `ui.results.row` | `ui.focus` |
| select `change` / range `input` (60 ms limit) | `ui.focus` / `ui.slider` |
| overlay: modal `''` → `pause` in game | `ui.pause` |
| overlay: `pause` → `''` | `ui.resume` |
| overlay: other `''` → X | `ui.panel.open` (finish → none; story → none, the story trigger plays) |
| overlay: X → `''` | `ui.panel.close` |
| `#paddock-note` shown, `.save-warning` present | `ui.notice` |
| controller setup capture / saved / swapped / timeout | `ui.bind.*` (P2: needs a small hook in `src/controller.js`, owned by WP4) |

### 15.2 `volume-ui.js`

```js
volumeRowsHtml({master, music, sfx}) → string
// three <label class="setting-row volume-row" for="vol-<bus>">Master volume|Music volume|Effects volume
//   <input type="range" id="vol-<bus>" min="0" max="100" step="5" value="…" aria-valuetext="85 %"></label>
bindVolumeRows(root, audio)   // input → audio.setVolume(bus, v/100) + ui.slider; 'change' on the sfx slider → ui.confirm preview
```

- Styles live in `volume-ui.css` (imported by the module), which reuses `.setting-row`.
- The `#audio` row is untouched; the sliders go right after it.
- On a focused range, Left/Right adjust the value and Up/Down move focus (§16 E25–E27).

---

## 16. Integration (WP-I: the lead, one pass after WP1–4 merge)

### 16.1 `src/session.js`

```js
export function createSession(track, play, fx, records = pageRecords, onVisualCue, onEvents) {   // line 40
…
function onAfterTick() {                                                                       // line 137
  const events = runner.drainEvents();
  cues.playAll(events);
  if (onEvents) { try { onEvents(events); } catch { /* audio never breaks a tick */ } }
```

The 6th argument is optional, and the fx stubs still see `count,count,go`.

### 16.2 `src/main.js` (HEAD line numbers)

| # | Line | Edit |
|---|---|---|
| E1 | 41 | Replace `import {songFor} from './race-music.js';` with `import {createAudio} from './audio/audio.js';` + `import {volumeRowsHtml,bindVolumeRows} from './audio/volume-ui.js';` |
| E2 | 105 | `function coreCue(cue){if(online)runner.noteEvent(cueEvent(cue));else{itemFx.cue(cue);audio.cue(cue);}}` |
| E3 | after 106 | `const audio=createAudio({fx,storage,lowPower:gfx.id==='low'});` `const cueTones={reset(){fx.reset();},tone(){return null;}};` `const audioEvents=list=>audio.events(list);` `const audioFrame={view:null,controls:null,radio:''};` — this must come before line 108 (TDZ). In DEV with `?perf=1`, also set `window.__sprotoAudio=audio`. |
| E4 | 108 | `createSession(track,play,cueTones,undefined,itemFx.cue,audioEvents)` |
| E5 | 166–185 | `fx.mute(muted);` → `audio.setMuted(muted);`. Delete lines 167–170. Make `syncMusic` read `function syncMusic(){audio.overlay({screen,modal,controller:controllerOpen,hidden:document.hidden,feedback:feedbackHold.held(),online:!!online});}`. Delete `selectRaceSong` (178–183) and the two listeners (184–185). |
| E6 | 204 | drop `;fx.tone('click')` |
| E7 | 206 | `audio.unlock();audio.setMuted(muted);syncMusic();updateSound();` |
| E8 | 271 | `selectRaceSong(null);` → `audio.menu();` |
| E9 | 303 | `pauseAudio:()=>{fx.pause();audio.freeze();}` (the hold calls `pauseAudio` before `held()` turns true) |
| E10 | 332 | `fx.tone('count')` → `audio.tone('count')` |
| E11 | 342 | `fx.unlock();fx.mute(muted);` → `audio.unlock();` |
| E12 | 349 / 366 | delete `selectRaceSong(track.id);`; at the end of `raceReady`, after `warmRaceShaders`, add `audio.race({runner,track,models,camera,mode:state.mode,online:!!online});` |
| E13 | 376 | same as E4 |
| E14 | 411 | drop `fx.tone('click');` |
| E15 | 445 / 459 | insert `${volumeRowsHtml(audio.volumes())}` after `<button id="audio">Sound<strong></strong></button>`; after `$('audio').onclick=soundToggle;updateSound();` add `bindVolumeRows($('overlay'),audio);` |
| E16 | 518 | `fx.tone('go');` → `audio.result({place:view.position,racers:view.racers,mode:state.mode,record:state.mode==='trial'&&(raceBest==null||state.elapsed<raceBest),flashes:told.flashes});` |
| E17 | 556 (`presentPaddock`, after `if(!plan.cutscene)return;`) | `audio.story(plan.cutscene);` |
| E18 | 595 (first line of `paintRadio`) | `audioFrame.radio=spoken&&screen==='game'&&!modal?spoken.speaker+':'+spoken.text:'';` |
| E19 | 623 | drop `fx.tone('click');` |
| E20 | 652 | `fx.tone('go');` → `audio.result({place:mine?.place??results.standings.length,racers:results.standings.length,mode:'race',record:false});` |
| E21 | 966–971 | Line 966 becomes `if(k.flying&&!lastCue.flying)flightStartedAt=state.elapsed;`. Delete lines 967–970. On line 971, remove `fx.tone('final');` and keep `finalLapAt` and the plate pulse. |
| E22 | 1112 | `createCuePlayer({fx:cueTones,cue:itemFx.cue,cancelCue:cancelItemCue,…})` |
| E23 | 1133 | `{const evs=runner.drainEvents();onlineCues.playAll(evs);audio.events(evs);}` |
| E24 | 1136 / 1142 | `fx.tone('count')` → `audio.tone('count')`; after `syncWorld(dt);` add `audioFrame.view=view;audioFrame.controls=c;audio.update(dt,audioFrame);` |
| E25 | 244 | `availableControls` selector adds `,input[type=range]:not(:disabled)` |
| E26 | ~800 (`menuPad` select branch) | `if(current.tagName==='INPUT'){action.direction>0?current.stepUp():current.stepDown();current.dispatchEvent(new Event('input',{bubbles:true}));current.dispatchEvent(new Event('change',{bubbles:true}));}else{…existing…}` |
| E27 | 821 | the arrow focus condition adds `&&!(document.activeElement?.type==='range'&&(e.key==='ArrowLeft'||e.key==='ArrowRight'))` |

Lines that stay as they are:

- 834 (`visibilitychange` → `syncMusic`; the facade also suspends on its own);
- `fx.pause()` at 258 and 271;
- `fx.update(...)` at 1142 (skid marks; its motor is gated by `setSynth`);
- `fx.setTrack` at 375.

`tests/hub-portal.test.js` needs these strings to remain in `main.js`: `hub.leaveForHub()`, `id="pause-hub"`, `id="finish-hub"`.

### 16.3 `src/hub/portal.js` (WP4)

In `modalPadAction` (line 64), change the condition to:

```js
(tagName === 'SELECT' || tagName === 'INPUT') && (left || right) → {type:'select', direction}
```

Add one matching case to `tests/hub-portal.test.js`.

---

## 17. Tests

| File | Owner | What it asserts |
|---|---|---|
| `tests/audio-manifest.test.js` | WP1 | `validateManifest` is clean. Ids are unique snake_case. Bus/group/scope values are valid. `fallback` values are legacy tone names or `engine-synth`/`wind-synth`. **`asset-index.json` equals the manifest files present on disk.** Every indexed file exists. Every `existing`/`generated` entry has all its files indexed. Every circuit song has an indexed `.mp3`. Songs and the layer have `bpm` + `beatsPerBar`. Every engine entry has `family`, `layer` and `rpmNative`. |
| `tests/audio-mixer.test.js` | WP1 | dB↔gain; `sliderGain`; the deepest duck wins and the same id refreshes; envelope points; `decideVoice` caps, priority and oldest; variation never repeats and stays within its range. |
| `qa/audio-boot.test.js` | WP1 | happy-dom + a fake AudioContext + a fetch spy, with 60 s timeouts. (a) No fetch before a gesture. (b) `?mute=1` → no fetch after a gesture. (c) Unmuted gesture → only indexed `boot`/`menu` URLs, all BASE_URL-prefixed, never `basePath`. (d) Ids with no indexed file → zero fetches and zero `console.error`. (e) No AudioContext → zero fetches and no throws from any facade method. |
| `tests/audio-engine-model.test.js` | WP2 | r is monotonic within each gear; equal power (Σg² ≈ 1); rates stay inside the clamp; countdown follows `rev` and the limiter engages at ≥ .995; flight band; reverse; missing-layer reduction; `familyOf` covers all 51 `CARS`; `ENGINE_LUFS` covers every engine id. |
| `tests/audio-surface.test.js` | WP2 | 9 circuits × 12 sectors; flag precedence; edge override; every surface resolves to a manifest trigger. |
| `tests/audio-director.test.js` | WP3 | Fake clock: `menu → race(track01, 154 BPM, bar 1.5584) → countdown C=3` → stream offset .1169, −14 dB, lowpass 1200. GO → filter 20000, fade 0. final_lap at songPos 10.0 → stinger at t0 with an −8 dB duck; then at t0 + .909 (bar line 10.909) `rate 1.03` and `layer` at rate 1.0575 (154/150 × 1.03), fading in over 1 bar. `finishLine` → `finish_gap` and `layerStop`. `result` place 1 → `race.results.win`. Trial with a record → `.other` then `race.record`. Then `advance` → `results` with the menu theme at −3 dB → `menu`. Paused modifier. Test Drive skips the final lap. `story('c9')` → `story.spacetime`. |
| `tests/audio-battle.test.js` | WP3 | onAfter/offAfter hysteresis, the sticky seat, gating. |
| `tests/race-music.test.js` | WP3 (extend) | The existing `.mp3` check (now including the four new songs); every circuit song maps to a manifest `song` entry (`songId`). |
| `tests/audio-event-map.test.js` | WP4 | Cancel before play; cancel after play stops once; late > 100 ms dropped, finish kept; per-(trigger, seat) rate limit; `confirmDiff` needs 2 ticks online; local vs rival routing; cue resolution falls back to `item.<phase>`. |
| `tests/audio-coverage.test.js` | WP4 | Every string in `EMITTED`, `LEGACY_TONES`, `STORY`, the surfaces and director constants resolves to a manifest trigger, or is in `IGNORE`. Every sim producible item is mapped or ignored: all `cue` phase × type pairs (use/miss × 20 models; hit/block effects; blast pulse/lob/puck; bounce/clear/intercept × projectile types; muzzle:lightbolt), every notice string, every event type. Every manifest trigger is emitted somewhere or listed in `RESERVED` (with a reason). |
| existing | — | `npm test`: concept roster, `check:server-sim`, vitest (page-smoke included), `node --test`. |
| asset QA | WP1 | `scripts/audio/check-assets.mjs` runs `~/games/audio-overhaul/scripts/process-audio.mjs --check` over the indexed files. Manual: it needs ffmpeg. |
| playtest | lead | `npm run dev:muted`; unmute only for the sound test; `?audiolog=1` should show menu → loading → countdown → race → final_lap → finish_* → results; no console errors. |

---

## 18. Work packages

All WPs code against §3. Pure modules are unit-tested on their own. Runtime behaviour is verified after WP-I.

### WP0 — scaffold (the lead, before dispatch)

- Create every `src/audio/*.js` in §3:
  - runtime factories return `{}`;
  - pure modules export their names with neutral behaviour.
- Create `asset-index.json` by running the WP1 script, or with `{"files":[]}`.
- Commit.

### WP1 — core runtime, mixer, loader, asset index

- **Owns:**
  - `src/audio/{audio.js, env.js, manifest.js, asset-index.json, mixer.js, mixer-math.js, loader.js, voices.js, spatial.js, volume-pref.js}`
  - `src/race-fx.js` (`attach` / `setSynth` only)
  - `scripts/audio/{build-asset-index.mjs, check-assets.mjs}`
  - `tests/audio-manifest.test.js`, `tests/audio-mixer.test.js`, `qa/audio-boot.test.js`
- **P0:**
  - facade life cycle (unlock, interrupted, hidden, freeze, mute deferral);
  - asset-index gate (never fetch a missing file);
  - bus graph and limiter;
  - loader with scopes and the codec fallback;
  - voices: caps, steal, variation, trigger resolution, legacy fallback;
  - race-fx `attach`.
- **P1:** spatial; duck envelopes and modifiers; volume persistence.
- **P2:** `debug()`, audiolog, the asset-check script.
- **Done when:** `npm test` is green; the fake-context qa test proves there are no early or missing fetches; with an empty index the game sounds exactly as it does today.

### WP2 — engines, surfaces, wind, rival spatial voices

- **Owns:**
  - `src/audio/{engine-families.js, engine-model.js, engines.js, surface-table.js, tyres.js, wind.js}`
  - `tests/audio-engine-model.test.js`, `tests/audio-surface.test.js`
- **P0:**
  - the player engine: layer crossfade, RPM/load, synth hand-off;
  - countdown revs and the limiter LFO;
  - ground and flight wind with the `wind-synth` hand-off.
- **P1:**
  - 4 nearest rival voices (spatial, Doppler, battle focus);
  - flame loop and hover cushion;
  - surface roll, drift squeal and sparks, scrape, splash;
  - reverse synth (`syn_kart_reverse`).
- **P2:** backfire; nearest-rival squeal; the "verify" surface cells.

### WP3 — music director, music wiring, stingers, ambience

- **Owns:**
  - `src/audio/{music-director.js, music-player.js, music.js, battle.js, ambience.js}`
  - `src/race-music.js`
  - `tests/audio-director.test.js`, `tests/audio-battle.test.js`, `tests/race-music.test.js`
- **P0:**
  - the director states (§12.2);
  - the player: two elements, anchors, scheduled starts, stingers;
  - paused, onlineMenu and panel modifiers;
  - the menu theme on unlock;
  - `CIRCUIT_SONGS` 06–09 switched to the new songs.
- **P1:**
  - final-lap stinger, tempo lift and bar-synced percussion layer with drift correction;
  - battle detector and modifier;
  - `finalPush`;
  - circuit beds and track09 districts (by sector);
  - flight filter;
  - story stingers.
- **P2:** crowd loop/cheer/finish roar, waterfall, tunnel (`orchidTunnelSpan`), and the fixture/landmark emitters.

### WP4 — event → SFX mapping, items, UI, menus, story, settings sliders

- **Owns:**
  - `src/audio/{event-map.js, event-gate.js, race-sfx.js, ui-sounds.js, volume-ui.js, volume-ui.css}`
  - `src/hub/portal.js` (one line)
  - `src/controller.js` (P2 hook only)
  - `tests/audio-event-map.test.js`, `tests/audio-coverage.test.js`, `tests/hub-portal.test.js` (one case)
- **P0:**
  - the gate;
  - `LEGACY_TONES` and the countdown;
  - event routing (bump split, boost by grade, pickups);
  - impacts, landings, drift ticks, feedback, notices;
  - UI delegation;
  - the volume sliders.
- **P1:** all item cues (including spatial rival items); roulette, shield, incoming, slipstream; lap, split and position stings; sky diffs; crossings; hazards; radio.
- **P2:** item and sky-obstacle loops; rival bumps; `ui.bind.*`.

### WP-I — integration (the lead, after the merge)

- **Owns:** `src/main.js` (E1–E27) and `src/session.js` (§16.1).
- **Then:**
  1. `npm test`;
  2. `npm run build`;
  3. a muted smoke test;
  4. one unmuted playtest.
- **File locks:**
  - Nobody else edits `main.js`, `session.js` or `sound_manifest.json`.
  - If a WP needs a manifest change (a new trigger, say), it goes in that WP's hand-off for the lead to apply.

## 19. Risks and mitigations

| Risk | Mitigation |
|---|---|
| A failed fetch or console noise while ~154 files are pending | Only asset-indexed files are ever requested; `missing` is silent; a test checks the index against disk (§5.3) |
| page-smoke fails on any fetch | No AudioContext in happy-dom; also nothing loads while muted or before a gesture (`qa/audio-boot.test.js`) |
| Safari: Opus decode fails despite `canPlayType` | The session switches to m4a on the first failure |
| Media element start latency breaks bar sync | Pre-roll at T − .15 plus one correction; the stinger masks the seam; the layer is a sample-accurate buffer that re-syncs every 8 bars |
| `preservesPitch` support for the tempo lift | Set the standard and prefixed properties. If unsupported, the lift is pitch-preserved, which is still acceptable at 3 %. |
| Memory: the layer (~20 MB) plus engine families (~30 MB) | Engine loops only for families present (`want`); race scope released on low-memory devices |
| CPU on the low tier | `lowPower`: 2 rival voices, no Doppler; AudioParam writes only on a > .5 % change |
| TDZ: `audio` used at line 108 | E3 places `createAudio` right after `fx` at line 106 |
| iOS ringer switch silences Web Audio | Platform behaviour; note it in the report |

### Critical files for implementation

- `src/main.js`
- `src/audio/audio.js`
- `src/audio/sound_manifest.json`
- `src/audio/asset-index.json`
- `src/audio/music-director.js`
- `src/audio/engine-model.js`
- `src/session.js`
- `src/race-fx.js`
