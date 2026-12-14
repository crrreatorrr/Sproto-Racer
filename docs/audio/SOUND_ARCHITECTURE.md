# Sound architecture — Sproto Racer

How the game's sound works on branch `audio/immersive-sound`. This started as the build plan; it now describes the code as it is (2026-12-14). When this file and the code disagree, the code is right and this file is out of date.

- **Inputs:**
  - `docs/audio/SOUND_QA.md` — the audit, cited as QA §n.
  - `~/games/audio-overhaul/AUDIO_SPEC.md` — the shared spec, cited as SPEC §n. §19 lists where this game differs from SPEC §9 on purpose.
  - The repo `CLAUDE.md` (test with the sound off).
  - The manifest `src/audio/sound_manifest.json` (191 entries).
- **Line numbers** refer to the working tree on this branch.
- What is still missing is in §20.

---

## 0. Fixed decisions

### Module boundaries

- Audio code lives in `src/audio/`, plus the legacy synth `src/race-fx.js` and the song table `src/race-music.js`.
- Nothing bundled into the server sim (QA §6) imports it. `src/sim` makes no sound (a routing test checks this).
- Audio may import pure sim exports: `CRUISE_SPEED`, `createTrackSample`, `sectorFinishes`, `conceptCarById`, `pickupPreview`, `driftGrade`, `lapOf`.
- Only `audio.js` makes an AudioContext. Only `music-player.js` and `env.js` make media elements. Only `engines.js` and `race-fx.js` make oscillators (routing test in `tests/audio-coverage.test.js`).

### Manifest

- The manifest is `src/audio/sound_manifest.json`, owned by the lead.
- **Only `src/audio/audio.js` imports it** (and the asset index). Node tests read both with `fs`.
- **URLs:** `files` paths are relative to `public/`; each URL is `BASE_URL + file` (`env.js` `assetUrl`). The manifest's `basePath` is never used.

### Missing files and loading

- **Missing files are normal.** 54 of the 191 entries have files today (§20).
- The runtime only requests files listed in the generated **asset index** `src/audio/asset-index.json` (§5.3). Anything else is skipped silently: no fetch, no console error. It uses its `fallback` (§16).
- Nothing is fetched before an AudioContext exists (only after a gesture), and nothing is fetched while muted.
- happy-dom has no AudioContext, so the page smoke test (`qa/page-smoke.test.js`, which fails on any fetch) stays green.

### Music

- Music plays through Web Audio. A race song is decoded into an AudioBuffer and looped on the context clock, except on low-power or low-memory devices, which stream it through an `<audio>` element. The menu theme always streams. Details in §12.4.
- **The final lap does not swap songs.** It plays the shared percussion layer `mus_layer_final_lap_perc` (150 BPM, 32 bars) under the circuit song, on the song's bar grid, with a 3 % tempo lift (§12.2).

### Legacy synth

- `src/race-fx.js` keeps its motor and `tone()` as the fallback. It never makes a context: the runtime hands it the context and the mixer input `sfx.legacy` (`attach`), and every legacy tone and drone goes through the mixer and the limiter.
- The `createCuePlayer` contract and its tests stay. The sim still emits `['count','count','go']`.

### Mute and settings

- Mute is a master gain. While muted nothing loads, streams stay paused and the context clock is stopped.
- `startMuted` (`src/sound-pref.js`): `?mute=1` / `?mute=0` win, then `VITE_START_MUTED=1` (`npm run dev:muted`), then the saved `sproto.mute`.
- The Settings `#audio` row is unchanged. Three sliders follow it and persist to `sproto.vol.master|music|sfx`.

## 1. What the overhaul replaced

| Area | Before | Now | Section |
|---|---|---|---|
| SFX | 11 oscillator blips; `go` doubled as the finish | samples by trigger with variation; legacy tones only as fallback | §5, §8 |
| Engine | 2 oscillators, local kart only | family layer model with load, gears, boost, limiter, flight, reverse; rival engines in 3D | §9, §10 |
| Music | bare `HTMLAudioElement`, hard pauses, no menu/results/final-lap music | director with menu, pre-roll, bar-synced final-lap layer, stingers, filtered pause | §12 |
| Mixer | one gain | bus graph, limiter, keyed ducks, modifiers, sliders | §4, §13 |
| Context | unlocked on race start only; `interrupted` ignored | unlock on any gesture or pad press, resume from any non-running state, fade and suspend when hidden | §3.1 |
| Events | cues inside the tick, buzzing bumps, merged seats | queued per frame, gated for rollback, rate-limited per (sound, seat) | §14 |

## 2. Status at a glance

- Works end to end with the files that exist (54 entries): 9 circuit songs, the menu theme, the final-lap layer, 7 stingers, 16 engine loops, 2 wind loops, 17 item sounds and one kart bump (`sfx_kart_bonk_light`, 1 of its 3 variants). No UI, surface, drift, ambience or sky file exists yet.
- Everything without a file plays its legacy tone or stays silent, with no fetch.
- 136 planned entries wait for generation (§20). ElevenLabs hit its daily limit on 2026-12-14; `docs/audio/pending-generation.json` holds the queue.

---

## 3. Modules

```
src/audio/
  audio.js            facade createAudio(): context, gestures, pad unlock, hidden fade, queue, frame, subsystem order, audiolog
  env.js              assetUrl(), pickCodec(), hasWebAudio(), isDev(), audioLogOn()
  manifest.js         pure: indexManifest(), validateManifest(), resolveTrigger(), variantFiles(), filesFor(), isIndexed(), busPathOf()
  asset-index.json    GENERATED: manifest id → files present under public/ (§5.3)
  mixer.js            bus graph, limiter, keyed ducks (DUCKS table), modifiers, sliders, run state
  mixer-math.js       pure: dB math, slider curve, duck envelopes, voice policy, variation
  loader.js           scoped fetch + decode cache, asset-index gate, codec fallback, abort on release
  voices.js           one-shots and loops by trigger or id, caps/stealing, repeat gap, variation, legacy fallback
  spatial.js          listener from the camera, panner presets, HRTF budget, Doppler
  volume-pref.js      pure: DEFAULT_VOLUMES, loadVolumes(), saveVolume()
  engine-families.js  pure: car → family, layer points, ENGINE_LUFS, rate shapes, gears
  engine-model.js     pure: RPM/load model, equal-power layer mix
  engines.js          runtime: player engine (2D), nearest rival engines (3D), flame loop, limiter, reverse whine, backfire
  surface-table.js    pure: track × sector × lateral (+ice/wet/offroad) → surface
  tyres.js            runtime: surface roll, drift chirp/squeal/sparks, wall scrape, splash, nearest rival squeal
  wind.js             runtime: ground wind, Sky Lane stream
  music-director.js   pure: state machine → command list (fake-clock testable)
  music-player.js     runtime: two slots, decoded songs or media elements, anchors, rate, final-lap layer
  music.js            runtime glue: frame → battle detector + director → player and mixer; stingers; transition log
  battle.js           pure: close-battle detector
  ambience.js         runtime: circuit beds, track09 districts, track08 tunnel, crowd, emitters, flight filter
  event-map.js        pure: event/cue/notice/feedback → triggers; LEGACY_TONES; ignore lists; EMITTED; RESERVED
  event-gate.js       pure: cancel/late/once/rate-limit/online diff confirmation
  race-sfx.js         runtime: drained events + per-frame diffs → triggers; item, sky and state loops; ducks
  ui-sounds.js        runtime: delegated DOM listeners → ui.* triggers
  volume-ui.js        settings slider HTML + binding (+ volume-ui.css)
src/race-fx.js         legacy synth: tones and drones, attached to the runtime's context
src/race-music.js      CIRCUIT_SONGS, songId(), SONG_BARS, MENU_SONG, FINAL_LAP_LAYER
scripts/audio/build-asset-index.mjs   writes / --check asset-index.json
scripts/audio/check-assets.mjs        manual loudness/peak check through process-audio.mjs --check (needs ffmpeg)
```

Module rules:

- **Pure modules** import no DOM, no `three` and no JSON.
- **Runtime modules** get `core` and never write to sim objects.
- **Randomness** uses `Math.random` only (never the sim RNG).
- **Code plays triggers, not ids.** `core.play('kart.wall.heavy', opts)` resolves through the manifest `triggers`. Ids are used only where a system addresses one loop: engine layers, songs, the final-lap layer.
- **Per-frame code allocates nothing**: reused frame, scratch vectors, fixed slots, AudioParam writes skipped when the value moved less than .5 %.

### 3.1 Facade (`audio.js`)

```js
export function createAudio({ fx, storage = null, lowPower = false, ...testHooks }) → Audio
Audio = {
  unlock(),                        // gesture; also auto-installed
  setMuted(muted),                 // while muted nothing loads, streams stay paused, the clock is stopped
  volumes() → {master, music, sfx}, setVolume(bus, v01),   // persisted
  overlay({screen, modal, controller, hidden, feedback, online}),   // from main.js syncMusic()
  freeze(),                        // feedback hold; cleared once feedback is held and released (or after 1.5 s)
  menu(),                          // paddock
  race({runner, track, models, camera, mode, online}),             // end of raceReady()
  story(cutscene),                 // 'c3'|'c5'|'c7' → story.clockpart, 'c9' → story.spacetime
  tone(name, scale?),              // legacy names → LEGACY_TONE_TRIGGERS (fallback inside)
  events(list),                    // runner.drainEvents() fan-out; QUEUE ONLY (cap 128)
  cue(visual),                     // offline item cue → queued {type:'cue', seat, cue, tick}
  update(dt, frame:{view, controls, radio}),   // once per race frame after syncWorld
  result({place, racers, mode, record, flashes}),
  debug(),                         // {ctxState, muted, frozen, overlay, director, scopes, wanted, missing, loader, voices, modifiers, ducks, queued, unlockHint, audiolog}
  dispose(),                       // tests, hot reload
}
```

**Creation.** `createAudio` makes no AudioContext, no `<audio>`, no `canPlayType` call and no request. It installs:

- capture-phase listeners for `pointerdown`, `keydown`, `touchend` and `click` on `window`. They are never removed (until `dispose`) and call `unlock()` whenever the context is missing or its state is not `running` (iOS reports `interrupted`, not only `suspended`);
- a `visibilitychange` listener (→ `overlay({hidden})`);
- `gamepadconnected` / `gamepaddisconnected` listeners for the pad unlock (below).

**`unlock()` / boot.**

1. Make the context with `latencyHint:'interactive'` (retry without options), inside try/catch. A browser that refuses is asked at most 3 times (`BOOT_TRIES`), then the game stays silent.
2. Build: a hide/show fade gain after the limiter (`outFade` → `destination`), the mixer, the loader (`pickCodec()`), spatial, voices, and the legacy synth input (`fx.attach(ctx, fxIn)` into `sfx.legacy`, scaled so it is as loud as before at default sliders).
3. Create the subsystems (`engines`, `wind`, `tyres`, `music`, `ambience`, `raceSfx`, `ui`); one that throws at creation becomes `{}`.
4. Want the `boot` scope, plus `menu` in the paddock (and call `menu()` on the systems). Replay a stored `race()` setup.
5. If anything in the build throws, the half-built graph is torn down (context closed) and the page stays silent.
6. Resume only if the mixer wants the clock running (not muted, frozen or hidden).

**Gamepad-only players.** While sound is locked (no context yet, or not running) and a pad is connected, `audio.js` polls the pads once per animation frame. A new button press calls `unlock()`. While locked, unmuted and a pad is connected, a quiet hint "Press any button or click to enable sound" (`UNLOCK_HINT_TEXT`, `.audio-unlock-hint`, `role="status"`) sits at the bottom of the page. If the browser refuses to start from a pad press, the hint stays and the next press tries again.

**Context state changes we did not cause** (`statechange`): logged; `suspended` or `interrupted` resumes on the next gesture. A context the browser closes goes silent: `update()` does no work, the loader fetches nothing, gestures do not rebuild it.

**Hidden tab** (SPEC §9). Fade `outFade` to 0 over 50 ms, then tell the mixer (`hidden(true)`), which suspends the clock and the music player pauses its elements. On return: `hidden(false)`, resume, then fade in over 150 ms. This applies online too.

**Freeze** (feedback hold). `freeze()` stops the clock at once; the next `overlay({feedback:false})` after the hold was seen (or 1.5 s later) releases it.

**Muted.** Master gain to 0, streams paused, clock stopped, no scope loads. Scope and `want()` requests made while muted are kept and run on unmute.

**Early cues.** A sound played while `resume()` is pending (the first countdown beep) is held for at most 300 ms, at most 16 of them; older ones drop. Positions are copied so a caller's scratch vector can be reused.

**Event queue.** `events()` and `cue()` only enqueue (cap 128). When full, the least important queued event goes (priority finish 100, tone 95, cancel 92, cue 70, others 60), or the new one if it matters least. `update()` hands the subsystems the list and swaps to a spare list, so nothing is allocated per frame.

**Error isolation.** Every public method is wrapped in `guard(name, fn)`; every subsystem call in its own try/catch. Each failure is reported once per name, in DEV or with `?audiolog=1`.

**No context** (happy-dom, old browsers): every method only stores state and plays nothing.

**Update order (one frame):**

1. Build the frame (§3.3). Skip everything if there is no core or no race, or the context is closed.
2. `spatial.updateListener(camera)`.
3. `music.update` (writes `frame.battleSeat`).
4. `raceSfx.events(queue)`, then `events` on the other systems (music and ambience look for the local `finish`).
5. `raceSfx.update`, `engines.update`, `wind.update`, `tyres.update`, `ambience.update`, `ui.update`.
6. `mixer.tick(now)`.

### 3.2 `core` and the subsystem interface

```js
core = { ctx, mixer, loader /* mute-gated */, voices, spatial, fx, manifest, lowPower,
         now: () => ctx.currentTime,
         play(trigger, opts) → Handle|null,     // trigger string, 'id:<id>' or a bare id; held briefly while resuming
         loop(trigger, opts) → LoopHandle,
         has(trigger) → boolean,                // a file for it is in the asset index
         audiolog(from, to, reason),            // §18
         fetch,                                 // injected fetch (tests) or null; music decode uses it
         log(msg, data), assetUrl, urls(id),    // urls: [] while muted
         muted, overlay, setup }                // getters
```

Subsystem factories return any subset of `{ race(setup), menu(), update(frame), events(list, frame), overlay(o), result(r), story(id), dispose(), debug() }`. `audio.js` calls them in the order `music, ambience, engines, wind, tyres, raceSfx, ui`, each in try/catch.

### 3.3 Frame (one reused object, built by audio.js)

```js
frame = { dt, now, tick: state.tick, elapsed, countdown, done, mode, online,
  localSeat, actors: state.actors, local: runner.localActor,
  prevKart: seat => runner.previousKart(seat),   // never read .fall from it
  view, controls, radio, track, models, camera,
  finalLap,     // mode!=='test' && laps>1 && view.lap===laps && countdown===0 && !done
  lastSector,   // finalLap && view.sector === track.sections.length-1
  paused,       // offline race with a pause modal or the controller open
  battleSeat: -1 /* written by music.js */ }
```

### 3.4 Module APIs

```js
// env.js
assetUrl(file) → string              // BASE_URL + file; never manifest.basePath
pickCodec() → 'ogg'|'m4a'            // canPlayType('audio/ogg; codecs=opus') on a throwaway <audio>, only after unlock
hasWebAudio(), isDev(), audioLogOn() // audioLogOn: ?audiolog=1

// manifest.js (pure)
indexManifest(json, assetIndex) → { entries, byId, byTrigger, byScope, assetFiles }
scopesOf(entry), variantFiles(entry, codec, assetIndex) → string[][]   // per variant, indexed files only, best codec first
filesFor(entry, codec, assetIndex), isIndexed(entry, assetIndex), busPathOf(entry, local)
resolveTrigger(index, trigger)       // trigger, 'id:<id>' or bare id
validateManifest(json) → string[]
LEGACY_TONE_TRIGGERS                 // same table as event-map LEGACY_TONES

// mixer-math.js (pure)
dbToGain, gainToDb, sliderGain(v) = v²
duckAmount(env, now), duckLevelDb(env, now, target), composeDucks(envs, now, floor=-30, out)   // deepest wins per target
retriggerDuck(env, depths, attack, hold, release, now), releaseDuck(env, now), duckDone(env, now)
stealsBefore(a, b)                                     // lower priority first, then older
decideVoice(active, req, caps, out) → {action:'start'|'steal'|'drop', victim, victims}
jitterKind(entry, trigger), createVariation(rng) → { variant(id, n, allowed), rate(entry, kind), gainDb(entry, kind) }

// mixer.js
createMixer(ctx, {volumes, muted, destination}) → { input(path), setVolume(bus, v), setMuted(m),
  duck(id, depths?, {attack, hold, release}?), modifier(name, on), musicFilter(hz, tc), musicPresence(on, fadeS),
  freeze(on), hidden(on), syncRun(), tick(now), dispose(), shouldRun, modifiers, ducks, nodes }
DUCKS, DUCK_FLOOR_DB = -30, MODIFIER_NAMES
// inputs: 'music.song' 'music.layer' 'music.stinger' 'ambience' 'sfx.player' 'sfx.engine' 'sfx.rival'
//         'sfx.world' 'sfx.items' 'sfx.legacy' 'ui' 'voice' (unknown paths → 'sfx.player')

// voices.js
createVoices({ctx, mixer, loader, index, spatial, fx, variation, canPlay, canLoad, log}) → {
  play(triggerOrId, opts) → Handle|null, loop(triggerOrId, opts) → LoopHandle, stopBus(path, fadeMs), stopAll(fadeMs), counts() }
opts = { seat, local, at:{x,y,z}|null, preset:'engine'|'item'|'world'|'flyby', gainDb, rate, when,
         fallbackScale, priority, busPath, offset }
Handle = { id, startedAt, stop(fadeMs=25) }
LoopHandle = { id, ready, bus, panner, setGain(db,tc), setRate(r,tc), setFilter(hz,tc), setPosition(x,y,z),
               swap(triggerOrId, fadeS=.15), stop(fadeS=.1) }
VOICE_CAPS, DEFAULT_MIN_GAP_MS = 25, POOL_MAX = {gain: 48, panner: 12}

// loader.js
createLoader({ctx, index, codec, fetchImpl, concurrency=4, log}) → {
  request(scope, {ids?}), want(ids, scope), release(scope),
  buffer(id, variant=1), readyVariants(id), status(id) → 'missing'|'idle'|'loading'|'ready'|'failed',
  onReady(id, cb), urls(id), scopes(), stats(), dispose(), codec }

// spatial.js
createSpatial(ctx, {lowPower}) → { updateListener(camera), panner(preset), place(node, x,y,z),
  dopplerRate(memo, x,y,z, dt), distanceTo(x,y,z), setHrtf(node, on), releasePanner(node), hrtfCount }

// volume-pref.js (pure)
VOLUME_KEYS = {master:'sproto.vol.master', music:'sproto.vol.music', sfx:'sproto.vol.sfx'}
DEFAULT_VOLUMES = {master:.85, music:.7, sfx:.9}; loadVolumes(storage); saveVolume(storage, bus, v)
```

`src/race-fx.js` (legacy synth):

- `attach(ctx, destination)`: uses that context and connects its master to `destination`. Re-attaching to a new context drops the old nodes and rebuilds on the next `unlock()`; `attach(null)` lets go.
- `setSynth({engine, wind})`: holds the engine drone and/or the flight wind at 0 while sampled loops play.
- Unchanged: `tone()` (55 ms per-tone limit), `pause()`, `mute()`, `update()` (skid marks and the drones), the test stubs `{reset, tone}`.

---

## 4. Bus graph (`mixer.js`)

```
song A/B (decoded buffer or MediaElementSource) ─► slot gain ─► music.song ─┐
final-lap layer (AudioBuffer) ───────────────────────────────► music.layer ─┤
   ┌────────────────────────────────────────────────────────────────────────┘
   └► musicLP (director: 1.2 kHz in the countdown, else 20 kHz) ─► modLP (modifiers)
      ─► EQ (lowshelf 120 Hz, peaking 3 kHz Q .8; 0 dB idle) ─► musicDuck ─► musicMod ─┐
stingers (AudioBuffer) ─► music.stinger ────────────────────────────────────────────────┤
                                                                                        ├► music (−6 dB × music²) ─────────┐
beds / districts / crowd / emitters ─► ambience ─► ambLP ─► ambDuck ─► ambMod ─► −4 dB ─────────────────────────────────────┤
player one-shots, tyres, wind ──────► sfx.player (0) ──┐                                                                   │
player engine, flame, reverse whine ► sfx.engine (−6) ─┤                                                                   │
rival engines and sounds ► sfx.rival (−4) ► rivalDuck ► rivalMod ┼► sfxPause ─► sfxDuck ─► sfx (sfx²) ─────────────────────┤
world one-shots, flybys ────────────► sfx.world (−2) ──┤                          ▲                                        │
item one-shots and loops ───────────► sfx.items (−2) ──┘                          │                                        │
legacy race-fx tones and drones ────► sfx.legacy ─────────────────────────────────┘ (after the pause gain)                 │
ui (menus, HUD) ─► ui (−6 dB × sfx²; never ducked or paused) ──────────────────────────────────────────────────────────────┤
radio squelches ─► voice (0 dB; master slider only) ───────────────────────────────────────────────────────────────────────┤
        master (master² × mute) ─► limiter (DynamicsCompressor: threshold −6 dB, knee 0, ratio 8, attack 3 ms, release 250 ms)
        ─► outFade (audio.js: the hidden-tab fade) ─► destination
```

- **Sliders:** v² curve, ramped over ~30 ms. Master scales everything; music scales the music bus; effects scale `sfx` and `ui`. Ambience and voice follow the master slider only.
- **Mute:** the master gain ramps to 0 (τ 18 ms); the clock is suspended 80 ms later. Frozen and hidden suspend at once (the facade has already run the hide fade).
- **Run state:** the context runs only while unmuted, not frozen and visible (`shouldRun`); `syncRun()` resumes or suspends to match.
- **Legacy synth:** `sfx.legacy` joins after the pause gain, so menu clicks still sound in the pause panel (`main.js` silences the drone with `fx.pause()`); ducks, the effects slider, master and the limiter still apply. `audio.js` scales its input by 1/(master² × sfx²) at the default sliders, so it is exactly as loud as before at the defaults.

Starting mix targets (to be tuned by ear):

| Layer | Target |
|---|---|
| Songs (files at −16 LUFS) | ≈ −22 LUFS in the mix |
| Engines | each loop gain-compensated to −18 LUFS, then the `sfx.engine` trim |
| Beds (files at −24 LUFS) | ≈ −28 LUFS |

---

## 5. Manifest (owned by the lead)

### 5.1 Fields used by the runtime

| Field | Use |
|---|---|
| `id` | Engine layers, songs, the final-lap layer and stingers are addressed by id. |
| `bus` / `group` | Mixer input (`busPathOf`): `music` → `music.song`, or `music.layer` (kind `layer`), or `music.stinger` (kind `stinger`). `sfx/<group>` → `sfx.<group>` (player, engine, world, items) for the local seat, `sfx.rival` for any other seat. `ambience`, `ui`, `voice` map to the same-named input. |
| `files` | Paths relative to `public/`, filtered by the asset index. Variants are the distinct file stems in file order (`<id>_01`, `<id>_02`, …). |
| `variants`, `loop`, `priority`, `maxInstances`, `gainDb`, `pitchJitter` | As in SPEC §7. `pitchJitter` is set on every entry. |
| `scope` | String or array: `boot`, `menu`, `race`, `circuit:trackXX`. |
| `triggers` | **The contract between code and manifest.** Code emits these strings. A trigger belongs to exactly one entry. |
| `fallback` | Legacy race-fx tone name (`count go click boost bump launch cell mega tier crash final`), `engine-synth`, `wind-synth`, or absent (silent). |
| `family`, `layer`, `rpmNative` | Engine layers (§10). |
| `lufs` | Measured loudness, set on 14 engine loops and the 2 wind loops. For engines the code uses `ENGINE_LUFS` in `engine-families.js` (which also has `eng_heavy_low` and `eng_cart_rattle`). |
| `kind`, `bpm`, `beatsPerBar`, `bars`, `circuit` | Music. `kind`: `song` (decoded or streamed, never through the loader), `layer` (loader buffer), `stinger` (loader buffer). `bars` is set on the newer songs and the layer; for circuits 01–05 the count comes from `SONG_BARS` in `race-music.js`. |
| `status` | `existing` (kept file), `generated` (generated file on disk), `new` (planned; no file yet, or only some variants), `synth` (code only: `syn_kart_reverse`). **The runtime ignores `status`; only the asset index decides what to fetch.** |
| `source`, `notes` | Generation record and notes; not read at runtime. |

### 5.2 Trigger families

The manifest is authoritative. These are the families the code emits:

| Family | Triggers (examples) | Emitted by |
|---|---|---|
| `ui.*` | `ui.focus`, `ui.slider`, `ui.results.row`, `ui.confirm`, `ui.back`, `ui.panel.open`/`.close`, `ui.toggle.on`/`.off`, `ui.circuit.select`, `ui.garage.swap`, `ui.garage.view`, `ui.driver.select`, `ui.locked`, `ui.race.start`, `ui.pause`, `ui.resume`, `ui.bind.capture`/`.saved`/`.swapped`/`.timeout`, `ui.notice`, `ui.radio.open`/`.line`/`.close`, `ui.story.advance`, `ui.story.unlock`/`.flash` | ui-sounds.js, race-sfx (radio), director (flash) |
| `race.*` | `race.countdown.3/2/1`, `race.go`, `race.lap`, `race.lap.final`, `race.split.ahead`/`.behind`, `race.position.gain`/`.lose`, `race.finish.cross`, `race.hazard.ice`/`.wet`, `race.results.win`/`.podium`/`.other`, `race.record` | race-sfx.js, music director |
| `kart.*` | `kart.surface.<asphalt\|concrete\|cobble\|metal\|wood\|gravel\|ice\|wet>`, `kart.offroad`, `kart.splash`, `kart.drift.start`/`.loop`/`.charge.loop`/`.charge.good`/`.charge.perfect`/`.release.good`/`.release.perfect`/`.fail`, `kart.launch.good`/`.perfect`/`.overrev`, `kart.boost.pad`/`.strip`/`.super`/`.loop`/`.air`/`.trick`, `kart.slipstream.loop`/`.release`, `kart.engine.backfire`, `kart.air.launch`/`.hop`/`.trick`/`.land.light`/`.land.heavy`/`.sloppy`, `kart.bonk.light`/`.heavy`, `kart.wall.light`/`.heavy`/`.scrape`, `kart.fixture.hit`, `kart.spinout`, `kart.stun`, `kart.fall`, `kart.respawn`, `kart.wind.speed`, `kart.reverse` | race-sfx, tyres, engines, wind |
| `engine.<family>.<layer>` | `engine.kart.idle` … `engine.steam.chuff` | engines.js (by id) |
| `item.*` | `item.<type>.<phase>` with the generic fallback `item.<phase>` (§14.3); `item.pickup.smash`, `item.skybox.smash`, `item.roulette.tick`/`.reveal`, `item.incoming.rocket`/`.cursor`, `item.<type>.loop`, `item.shield.loop`/`.pop`, `item.box.shake`, `item.puck.arm`, `item.cable.hook` | race-sfx.js |
| `sky.*` | `sky.catapult`, `sky.cell`, `sky.mega`, `sky.tier.up`/`.down`, `sky.carve`, `sky.roll`, `sky.scrape`, `sky.clipped`, `sky.crash`, `sky.rammed`, `sky.ram`, `sky.touchdown`, `sky.crossing.warn`/`.plane`/`.birds`/`.satellite`, `sky.obstacle.fan`/`.sweeper`/`.shutter`, `sky.wind` | race-sfx, wind |
| `amb.*` | `amb.track01`–`08.bed`, `amb.track09.district.<rome\|petra\|agra\|greatwall\|machupicchu\|chichenitza\|rio>`, `amb.track08.tunnel`, `amb.crowd.grandstand`/`.cheer`/`.finish`, `amb.track01.drum`, `amb.track04.bells`, `amb.track07.gulls`, `amb.track09.rio.gulls`, `amb.track08.waterfall` | ambience.js. The manifest also has `amb.track03.waterfall`, `amb.track04.watermill`, `amb.track05.habitat`, `amb.track06.monorail`, `amb.track07.surf`/`.buoy`, which nothing plays yet (§20). |
| `music.*`, `story.*` | `music.menu`, `music.race.trackXX`, `music.race.final_lap`, `story.clockpart`, `story.spacetime` | music director (songs by id) |

**Legacy tone map** (`event-map.js` `LEGACY_TONES` = `manifest.js` `LEGACY_TONE_TRIGGERS`, used by `audio.tone()`):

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

### 5.3 Asset index

- **Script:** `node scripts/audio/build-asset-index.mjs` keeps, for each manifest sound, the files that exist under `public/` and are not empty (an interrupted copy would fail to decode and switch the session to m4a).
- **Output:** `src/audio/asset-index.json`, an object `{ "<id>": ["<file>", …] }` with only the ids that have files, in manifest order. No timestamp, so the output is deterministic.
- **`--check`:** exits 1 if the file is stale. `tests/audio-manifest.test.js` runs the same comparison, so `npm test` catches a stale index.
- **When to re-run:** whenever generated files land.
- **Runtime:** only `audio.js` imports the index and passes it to `indexManifest`. An id with no indexed file is `missing`: never fetched, nothing logged (one count under `?audiolog=1`), and it uses its fallback.

---

## 6. Loading scopes

| Scope | Requested when | Notable content | Released |
|---|---|---|---|
| `boot` | first unlock, if unmuted (else on unmute) | `ui_*`, countdown and GO, finish and record stingers | never |
| `menu` | unlock in the paddock; `menu()`; any overlay change off the race screen | `stg_clock_part`, `stg_spacetime_car`. The menu theme streams; it is not decoded. | never |
| `race` | `race()` | The engine loops of the player's car, then each rival car (`engineLoadIds` → `want`, ahead of the queue); then the scope in this order: engines, wind, asphalt/concrete roll, countdown/impacts/boosts, the rest, items, sky, stingers, the final-lap layer last | on `menu()`, only when `lowPower` or `navigator.deviceMemory ≤ 4` |
| `circuit:<id>` (array scopes match any member) | `race()` | beds, districts, crowd, emitters | on `menu()`, or on a race at another circuit |

The race song is not in any scope: the music player fetches and decodes it itself (§12.4).

Loader rules:

- At most 4 fetches run at once. Each sound record has its own `AbortController`; releasing its last scope aborts a fetch in flight and drops the buffer.
- Buffers are reference-counted across scopes.
- One fetch per variant, plus one retry in another codec. The first `.ogg` decode failure switches the session to m4a. A failed file is not retried when its scope comes back (no retry storm).
- A closed context fetches nothing and does not switch codec.
- **A race never waits on loading:** one-shots fall back to their legacy tone; loop handles start when their buffer arrives; the engine and wind systems keep the synth drones on until their loops are ready (§10, §11.3).

## 7. Voice limits and priority (`voices.js`, `mixer-math.js`)

| Mixer input | One-shot cap | Loops (started by their own systems; never counted or stolen) |
|---|---|---|
| `sfx.player` | 12 | surface roll, drift squeal, sparks, scrape, ground wind, sky stream, and the player's state loops by manifest group |
| `sfx.engine` | — | player engine voice (built in `engines.js`), flame loop, reverse oscillator |
| `sfx.rival` | 8 | up to 4 rival engine voices (2 when `lowPower`), the rival squeal |
| `sfx.world` | 6 | sky obstacle loops ≤ 2 |
| `sfx.items` | 10 | live object loops ≤ 3, shield, incoming |
| `ui` | 4 | — |
| `music.stinger` | 2 | — |
| `ambience`, `voice`, `sfx.legacy` | — | bed (+1 while crossfading), crowd, drum, waterfalls ≤ 3 |
| all one-shots | 32 (global) | — |

- **Per sound:** `maxInstances` from the manifest (default 4).
- **Priorities** come from the manifest (music 100, engines 95, …). Sounds of other seats get −20.
- **`decideVoice` (steal rule, SPEC §9):**
  1. At `maxInstances`, steal that sound's instance with the lowest priority (oldest among equals) whose priority ≤ the request's; if there is none, drop the request.
  2. At the bus cap, the same rule over the bus.
  3. At the global cap (32), the same rule over every one-shot.
- **Admit:** the victims are chosen first and stopped (15 ms fade) only once the new voice is built and started. A build that fails steals nothing. A stopped or stolen voice leaves the allocator's list at once, so a burst in one frame cannot pile past the caps.
- **Repeat gap:** one sound does not start again within 25 ms (`DEFAULT_MIN_GAP_MS`; a manifest `minGapMs` would override it, no entry sets one). The event rate limits per (sound, seat) come on top (§14.2), and UI triggers have their own 40 ms gap (§15.1).
- **Not ready:** a one-shot whose buffer is not decoded asks the loader for it (scope `lazy`, if it has an indexed file and is idle) and plays its legacy tone this time, local seat only. A rival's sound with no buffer is silent.
- **Node reuse:** up to 48 gain nodes and 12 panner chains per preset are pooled. A pooled panner forgets its last position (the next first placement snaps) and goes back to equal-power, freeing its HRTF slot.

## 8. Variation rules

- **Variants:** a shuffle-bag per id over the variants decoded so far; the same variant never plays twice in a row.
- **Pitch** (`rate = 1 + U(−j, j)`, times the caller's `rate`):
  - `j = entry.pitchJitter`, which every manifest entry sets;
  - without it: .06 for impacts (`kart.wall.*`, `kart.bonk.*`, `kart.air.land.*`, `kart.splash`, `kart.air.hop`, `item.*.bounce`, `*.smash`), .01 for UI, .03 otherwise;
  - always 0 for loops, the music bus, countdown beeps and GO.
- **Gain:** the entry's `gainDb` ± `gainJitter` dB (an optional manifest field; no entry sets it), else ±1.5 dB, ±.5 dB for UI; none for loops, music and the countdown. The caller's `gainDb` adds on top.
- **Intensity** (applied by the callers): bumps −12 + 12·clamp(strength) (§14.4); landings by air time; splash by speed; rival pickups and bumps −6 dB.
- **Chain pitch:** `sky.cell` rate min(1.6, 1 + .06·skyChain), `sky.tier.up` 1 + .06·skyTier; the same scale goes to the legacy fallback as `fallbackScale`.
- **Loops** start at a random point of their buffer, so several copies of one loop do not phase. A loop's level is the entry's `gainDb` plus the handle's `setGain`. `swap()` crossfades with equal power (sin in, cos out); a buffer that arrives late fades in over 60 ms. `setGain`, `setRate` and `setFilter` skip changes under .05 dB, .2 % and .5 %.

## 9. Spatial model (`spatial.js`)

**Listener.**

- The listener follows the camera, updated once per frame before the subsystems run.
- Position from `camera.position`; forward (0,0,−1) and up (0,1,0) rotated by `camera.quaternion` (not `matrixWorld`, which is stale until render).
- The first write snaps; later writes glide with `setTargetAtTime` (time constant 12 ms) and are skipped when nothing moved. A camera with a non-finite position is ignored.
- Firefox and older Safari (no AudioParams on the listener): `setPosition` / `setOrientation`.

**Local player sounds are 2D** (no panner). A local sound that happens somewhere on the road (a bounce, blast, flyby, live object) is placed but keeps its own bus and priority.

**Panner presets** (all `inverse` distance model; equal-power unless given HRTF):

| Preset | refDistance | rolloff | maxDistance | Extras |
|---|---|---|---|---|
| `engine` | 8 | 1.0 | 300 | lowpass after the panner: 18 kHz − 14 kHz·clamp(d/150) |
| `item` | 5 | 1.3 | 200 | — |
| `world` | 10 | 1.0 | 400 | — |
| `flyby` | 40 | .6 | 900 | — |

- `place()` snaps the first placement, glides later ones (12 ms) and skips moves under 1 cm. The distance lowpass is written only on a > .5 % change.

**HRTF** (SPEC §9). At most 8 HRTF panners at once (`HRTF_MAX`), equal-power for the rest, none when `lowPower`. Engines give HRTF to the battle-focus rival and to the nearest voiced rival (it keeps it until another voiced rival is ≥ 15 % closer). The model is switched only when the wish changes, and the slot is freed when the panner leaves the graph.

**Positions.**

| Source | Position |
|---|---|
| Rival engines, rival squeal | `models[actor.id].position` (already interpolated by `syncWorld`) |
| Rival karts (bumps, pickups) | the model position + .6 m, else the road sample at the kart |
| Cues with s/x/height | `track.sampleInto(s, x, scratch).position`, with `height` added to y |
| Crossings | the lane frame at the obstacle's middle, 4 m above the kart |

**Rival voices** (`engines.js`).

- Every 150 ms, rank rivals by distance to the listener (insertion sort into scratch arrays). Ghosts are not actors and are never voiced.
- Voice at most 4 rivals (2 when `lowPower`). A new rival needs to be within 160 m; a voiced one keeps its voice out to 176 m.
- When full, the farthest voiced rival gives way only to one ≥ 15 % closer.
- Voices fade in and out over 200 ms. A rival that changes car loses its voice and gets a new one (200 ms out, 200 ms in).

**Doppler** (rival engines only).

- rate × c/(c + v_r), with c = 171.5 (343 × .5). v_r is the smoothed rate of change of distance (time constant .15 s).
- Clamped to ±6 %. Off when `lowPower`.
- dt 0 (paused) holds the last rate. A distance change faster than 300 m/s (respawn, camera cut) re-bases instead of bending the pitch.

**Battle focus.** The rival at `frame.battleSeat` gets +3 dB and its refDistance ×1.5. refDistance is a plain attribute, so it glides there at most 60 % of itself per second instead of jumping (a jump is a ≈ 3.5 dB click).

---

## 10. Engine model (`engine-families.js` and `engine-model.js` pure; `engines.js` runtime)

### 10.1 Families, layer points and loudness

Layer points are each entry's `rpmNative`.

| Family | Cars (QA §5) | Layers @ rpmNative | `ENGINE_LUFS` | S (semitones per 1.0 r) | Rate clamp | Audio gears |
|---|---|---|---|---|---|---|
| kart | apex, needle, pogo, gecko, relay, geep, barrage, track-formula, track-rally, track-prototype, track-drift, ringrunner, sunny-sidecar, amber-beetle, groove-racer, bumper-bolt, tiki-barrel, bamboo-trike, bone-wyrm, spacetime, bronze-bell | idle .12, low .35, mid .60, high .85 | −18.6 / −20.4 / −16.9 / −16.7 | 14 | .78–1.30 | 3; u edges [0, .42, .80, 1.45] |
| heavy | ironhide, crestline, track-hot-rod, market-dragster, mud-marauder, ice-cream-van, ramp-tug, tarmac-press, quarry-dumper, vermilion-loader, sky-mixer, boom-crane, mint-digger, forklift-rat | idle .12, low .35, mid .60, high .85 | −15.7 / −17.4 / −15.5 / −16.0 | 12 | .80–1.25 | 4; [0, .30, .58, .90, 1.45] |
| electric | saucer, violet-orbit, arctic-skip, volt-fork, rail-ghost, solar-cushion, hexshift, manta, track-electric, twin-current, violet-marble | low .35, mid .60, high .85 | −17.1 / −19.8 / −15.6 | 16 | .75–1.35 | gearless |
| hover (extra layer) | saucer + every car with `conceptCarById(id).hover` | cushion | −15.3 | — | — | — |
| marine | skipper, reed-skimmer | low .35, high .85 | −19.9 / −14.8 | 13 | .78–1.30 | gearless |
| cart | shopping-cart | rattle | −21.4 | — | .5–1.6 | — |
| steam | steam-sprint | chuff (+ kart layers) | −18.3 | 14 (kart gears) | .78–1.30 | kart gears |
| sail | windskiff | (no motor; hover cushion) | — | — | — | — |

Single-loop families and the hover layer:

- **cart:** rate .55 + .75·min(u, 1.4); gain −40 + 40·clamp(u/.3) dB.
- **steam:** chuff rate .5 + 1.1·min(u, 1.2), plus the kart family's layers at −12 dB (r from the kart gears).
- **sail:** the hover cushion at −8 dB, rate .8 + .3·min(u, 1.4), plus ground wind +3 dB.
- **hover cushion:** gain −6 + 20·log10(.5 + .5·(1 − min(u, 1))) dB, a further −4 dB when not on the ground; rate .9 + .25·min(u, 1.4).

General rules:

- **Unknown car → kart.**
- **Loudness compensation:** each loop gets `−18 − ENGINE_LUFS[id]` dB.
- **Missing layers:** a layer that is `missing` or not decoded drops out of the point list.
- **Hand-off:** while the player's family has fewer than 2 decoded primary layers (1 for single-loop families), `fx.setSynth({engine:true})` keeps the old drone and the loops stay at 0. Once enough are ready, the loops fade in (≈ .3 s) and the drone is held at 0. This is decided per car, every frame, so a car change can go back to the drone.

### 10.2 RPM r ∈ [0,1] and load L ∈ [0,1]

```
cruise = CRUISE_SPEED * (k.tuning?.speed ?? 1);  u = k.speed / cruise      // ground ≤ ~1.45, flight ≤ 2.2
Geared:   gear g with hysteresis (up at edge[g+1], down below edge[g] − .06)
          x = clamp((u − edge[g]) / (edge[g+1] − edge[g]));  rG = g===0 ? lerp(.12,.92,x) : lerp(.50,.92,x)
Gearless: rG = .12 + .83 * clamp(u/1.4) ** .85
r* = rG + .05*b.tier + (k.sliding ? .04 : 0) + (!k.grounded && !k.flying ? .10*L : 0)
Flight:          r* = .62 + .08*b.skyTier + .10*clamp((k.speed − 1.6*cruise)/(.6*cruise))
Countdown:       r* = .12 + .85*b.rev ; limiter = b.rev >= .995 (r pinned at .97)
Reverse:         reverseSpeed > .05 and speed < .5: r* = .18 + .20*clamp(reverseSpeed/5)
Stun:            r* *= .7 ;  Fall (k.fall): r* = .12, voice −12 dB ;  Finished: r* = .25, L → .2
Smoothing:       r += (r* − r)(1 − e^(−dt·k)), k = 10 up / 6 down; for 60 ms after an upshift k = 25
L local  = countdown ? b.revThrottle : (controls.brake ? 0 : controls.throttle)   (τ 60 ms; no controls → as rival)
L rival  = clamp(.5 + ((k.speed − prev.speed)·60)/12, 0, 1)                      (τ 120 ms)
```

All fields read are latched or interpolated. Nothing is written back to `k` or `b`. While paused the model steps with dt 0; a restart (elapsed goes back) resets every model.

### 10.3 Mix and shaping

**Layer crossfade** (`layerMix`).

- Find the bracketing points p_i ≤ r ≤ p_{i+1} and let x = (r − p_i)/(p_{i+1} − p_i).
- Gains: g_i = cos(xπ/2) and g_{i+1} = sin(xπ/2) (equal power). Outside the range, the end layer plays at gain 1.
- Rate: rate_i = clamp(2^((r − p_i)·S/12)).

**Voice graph** (one per engine): each layer is a looping AudioBufferSource (random start point, so copies of one loop do not phase) → its gain → voice gain (+ limiter LFO) → voice lowpass → fade gain → `sfx.engine` (local) or `engine` panner → `sfx.rival`. Player and rivals use the same model. A layer whose gain falls to 0 keeps its source for .3 s, then stops; layer gains glide with τ ≈ 27 ms (≈ 80 ms to settle), so a bracket change is a short crossfade.

**Voice gain and tone.**

- voice gain (dB) = −9 + 6·L + 3·r, −4 dB in flight, −12 dB while falling.
- Voice lowpass: 1800 + 9000·(.35 + .65·L)·r Hz.
- Every AudioParam write is skipped when the value moved less than .5 %.

**Flame loop** (`kart.boost.loop`, on `sfx.engine`): off at tier 0, −6 dB at tier 1, 0 dB at tier 2+, plus 4·`b.ignition` dB; rate 1 + .05·tier.

**Rev limiter** (local only): a 13 Hz square LFO feeds a depth gain (0 or .35) summed into the voice gain AudioParam. `kart.launch.overrev` plays on the OVER-REV feedback (§14.3).

**Reverse whine** (`kart.reverse`, status `synth`): a triangle oscillator on `sfx.engine`, 600 + 300·amount Hz, −18 dB × (.6 + .4·amount); stopped .5 s after reversing ends.

**Backfire** (`kart.engine.backfire`, local seat, kart and heavy families, after the hand-off): fires when the target load drops from > .7 to < .15 within .2 s while r > .7; cooldown .8 s.

**API:**

```js
createEngineModel(family, {hover}) → { step(input, dt) → {r, L, gear, limiter, layers:[{id, gain, rate, db}], flameDb, flameRate, cushionDb, cutoffHz, voiceDb, backfire, reverse}, reset() }
layerMix(points, r, S, clamp, out); familyOf(carId); hasHover(carId); requiredReady(family); voiceLayerIds(carId)
engineLoadIds(localCar, rivalCars)   // engines.js: loop ids to load, player first
```

---

## 11. Surfaces, tyres, wind

### 11.1 `surface-table.js` (pure)

```js
SURFACES = ['asphalt','concrete','cobble','metal','wood','gravel','ice','wet']   // = kart.surface.<s>
surfaceFor(trackId, sector, lateralFrac, {ice, wet, offroad, x}) → surface
```

Precedence, first match wins:

1. `offroad` → `gravel` (the roll plays `kart.offroad`).
2. On ice (`distanceToIce(s) === 0`) → `ice`.
3. Wet (`wetAt(s, x) > .025`) → `wet`.
4. Edge: |lateralFrac| > .82 on a sector whose `sectorFinishes` weight is −1 → track02 `gravel`, track03 `cobble`.
5. track09 sectors 10–11 beyond 10.65 m from the centre line → `cobble` (Rio's calçada shoulders).
6. The table below.

Sampling: every 100 ms (not while flying or falling), using its own `createTrackSample()`.

| Circuit | Default | Overrides (sector: surface) |
|---|---|---|
| track01 | concrete | 2: metal (drum floor), 9: metal (Switch Bridge) |
| track02 | asphalt | (edges → gravel) |
| track03 | asphalt | 4, 6, 10: wood; (−1 edges → cobble) |
| track04 | cobble | — |
| track05 | metal | — |
| track06 | asphalt | — (the art has no deck plates) |
| track07 | concrete | 7: metal (Lock Chamber); the pier is scenery |
| track08 | asphalt | — (the footbridge is scenery) |
| track09 | per district | 0–1, 5–8: cobble; 2–4, 9: concrete; 10–11: asphalt |

`concrete` resolves to the asphalt loop through the manifest triggers. Each row has exactly 12 sectors (tested).

### 11.2 `tyres.js` (local kart, plus the nearest drifting rival)

All loops are `core.loop` handles on `sfx.player` (silent until their file exists).

**Roll.**

- One loop; a surface change swaps it with a .15 s equal-power crossfade.
- A surface whose loop has no file falls back: off-road → gravel → asphalt (checked once per race).
- Gain (dB) = −30 + 24·smoothstep(2, 45, speed) on the ground; silent in the air.
- Rate .8 + .35·min(u, 1.4).
- Hover cars have no roll and no squeal; on wet they get the wet loop.

**Drift.**

- `kart.drift.start` (chirp) on `k.sliding` rising or a `slideId` change, grounded, not hover. Online it must hold for 2 ticks.
- `kart.drift.loop` (squeal) while sliding, grounded and above 6 m/s, except on gravel and ice, where the roll takes +6 / +4 dB instead:
  - gain (dB) = −18 + 12·clamp(|slipAngle|/.5); −6 dB and a 1.5 kHz lowpass on wet; −3 dB and rate ×1.08 on wood or metal;
  - rate 1 + .03·pips.
- `kart.drift.charge.loop` (sparks) while charging: −14 / −11 / −8 dB and rate 1 / 1.06 / 1.12 at no grade / GOOD / PERFECT.

**Scrape.** `kart.wall.scrape` loops while wall contacts keep re-arming within .3 s, `wallCooldown > 0`, speed > 5 and not flying; gain −6 + 6·clamp(speed/40) dB. Single wall thuds are rate-limited to one per 250 ms per seat (§14.2), which ends the old 18 Hz buzz.

**Splash.** `kart.splash` on a dry → wet change above 8 m/s on the ground; gain −12 + 12·clamp((speed − 8)/40) dB. Online it must hold for 2 ticks.

**Rival squeal.** The nearest drifting rival within 40 m (grounded, above 6 m/s, not hover) squeals through one `engine`-preset loop on `sfx.rival` at squeal − 6 dB. When another rival becomes the nearest, the loop fades out over 60 ms before it moves (a pan jump would click).

### 11.3 `wind.js`

**Ground** (`kart.wind.speed`):

| Parameter | Value |
|---|---|
| Gain | −40 + 34·smoothstep(.35, 1.4, u) dB; silent while falling |
| Lowpass | 600 + 7000·clamp(u/1.4) Hz (written on a > .5 % change) |
| Rate | .9 + .2·clamp(u/1.4) |
| Off a ramp | +3 dB while airborne (not flying) |
| Sail car | +3 dB |
| In flight | −6 dB, blended over .4 s |

**Flight** (`sky.wind`): gain (dB) = −14 + 12·rush, where rush = clamp((speed − 80)/45), blended in over .4 s; rate .9 + .25·clamp(skyTier/3).

**Fallback:** the legacy wind is a flight sound only, so `fx.setSynth({wind:true})` stays on until `wind_sky_stream` is decoded.

---

## 12. Music director (`music-director.js` pure; `music-player.js`, `music.js` runtime)

### 12.1 API

```js
createMusicDirector({ meta, position, onState }) → {
  menu(now), race({trackId, songId, mode, online}, now),
  frame({now, countdown, finalLap, lastSector, done, waiting, paused, onlineMenu, panel, battle}),
  finalLap(now), finishLine(now), result({place, racers, mode, record, flashes}, now), story(id, now),
  overlay({paused, onlineMenu, panel}), advance(now), nextDue(), drain() → Command[],
  state, modifiers, active, songId, debug() }
meta(id) → {bpm, beatsPerBar, bars, kind, durationS, loopS}   // loopS: the loaded loop length (element or buffer)
position(slot) → {pos, rate, len}|null                        // song position on a slot; len: where it wraps
onState(from, to, reason)                                      // every state change (§18)

Command =
  {cmd:'stream', slot, id, at, offset, gainDb, fadeS} | {cmd:'fade', slot, gainDb, fadeS, at}
| {cmd:'stop', slot, fadeS, at} | {cmd:'preload', slot, id} | {cmd:'rate', slot, rate, at}
| {cmd:'layer', id, slot, at, offset, rate, gainDb, fadeS, songBar, layerBar, layerLoop} | {cmd:'layerStop', fadeS, at}
| {cmd:'filter', hz, tcS} | {cmd:'presence', on, fadeS} | {cmd:'modifier', name, on}
| {cmd:'duck', id, levels:{music?, ambience?, sfx?, rival?}, attack, hold, release}
| {cmd:'stinger', id, trigger, at} | {cmd:'sfx', trigger, at}
```

Pure helpers: `barSeconds(meta)`, `loopGrid(meta, lenS)`, `preRollOffset(countdown, bar)`, `nextBarLine(now, pos, rate, bar, lead, len)`.

**Bar grid** (SPEC §9: the real loop length is the source of truth). `loopGrid` takes the loaded length and the bar count: a loop within ¼ bar of `bars` whole bars gets bar = length / bars, so bar lines stay on the music across every wrap even when the manifest bpm is rounded. Within 20 ms of the manifest figure the manifest tempo is kept (the rest is codec padding). With no bar count or no whole-bar fit, the manifest tempo is used. A loop wrap counts as a downbeat. Example: `low-gravity-pocket` is 133.153 s = 82 bars, so ≈ 147.8 BPM, not the manifest's 148.

**Glue (`music.js`):**

- Builds `meta` from the manifest, `SONG_BARS` and the loaded lengths; runs the battle detector; feeds the frame into the director; runs the commands (`filter`, `presence`, `modifier`, `duck` → mixer; `stinger`, `sfx` → `core.play` with `when`; the rest → player).
- Keeps stinger handles so a restart fades a ringing result stinger over 300 ms.
- Arms one `setTimeout` for `director.nextDue()`, so timed transitions also run in menus. While the context clock is stopped it re-checks every 250 ms instead of spinning.
- Offline the local finish counts the moment `local.finish` is set; online it waits for the `finish` event (a cancelled one is ignored).

**`race-music.js`:** `CIRCUIT_SONGS` (track06–09: `neon-overdrive`, `harbor-slipstream`, `canopy-cascade`, `wonders-wide-open`), `songFor`, `songId(song) → 'mus_song_' + snake(song)`, `songIdFor`, `SONG_BARS` (83/83/85/83/82 for 01–05, 48 for 06–09), `songBars(id)`, `MENU_SONG = 'mus_menu_paddock'`, `FINAL_LAP_LAYER = 'mus_layer_final_lap_perc'`.

### 12.2 States and transitions

| From → To | Trigger | Timing / quantisation | Fades |
|---|---|---|---|
| silent → `menu` | first `menu()` (unlock in the paddock) | immediate | menu theme (140 BPM, 40 bars) fades in over 2.0 s |
| `menu` / `results` → `loading` | `race()` | immediate | menu fades out over 1.0 s; the idle slot `preload`s the circuit song (decode, or element preload) |
| `loading` → `countdown` | first frame with countdown C > 0 | the song starts at offset p0 = ceil(C/bar)·bar − C, so **GO lands on a downbeat** | fade in over .8 s to −14 dB, lowpass 1.2 kHz |
| `loading` → `race` | first frame with countdown 0 (Test Drive section start) | song from 0 | fade in over .8 s to 0 dB |
| `countdown` → `race` | countdown reaches 0 | immediate | lowpass → 20 kHz (τ .12 s); gain → 0 dB over .6 s |
| `race` → `final_lap` | `frame.finalLap` rising edge (not Test Drive) | see the steps below | — |
| racing → `finish_hold` | the local finish | `finish_gap` duck (music −24, ambience/sfx/rival −10; .02 / .15 / .25); `race.finish.cross` at t + .15; song to −10 dB and layer out over .4 s | — |
| in race → `finish_win` / `finish_podium` / `finish_other` | `result()` | song and layer fade out over .4 s, then the stinger at t + .4, with the `finish_sting` duck (ambience/sfx/rival −6; .1 / .4 + stinger length / .8). Quick Race: place 1 → `race.results.win`, 2–3 → `.podium`, else `.other`. Time Trial: `.other`. | — |
| … + new record | `result({record:true})` | `race.record` at the end of the result stinger + .2 s | — |
| … + flashes | `result({flashes})` | `ui.story.flash` after the stingers | — |
| `finish_*` → `results` | last stinger end + .5 s (timer) | menu theme from 0 on the other slot | fades in over 2.0 s to −3 dB |
| `results` → `menu` | `menu()` | immediate | −3 → 0 dB over 1.0 s, same element, no restart |
| any race state → `loading` (restart) | `race()` | the current slot fades out over .3 s, the layer stops, held stingers are cancelled; the song restarts with the p0 rule | — |
| race states → `menu` (leave) | `menu()` | crossfade 1.5 s to the menu theme from 0; layer stops; the decoded song is released once silent | — |
| `menu` + story | `story(c3\|c5\|c7\|c9)` | `story.clockpart` / `story.spacetime` stinger, `story_sting` duck: music −8 dB, .05 / stinger length / .5 | — |

Stingers and one-shots due more than .5 s later are held on director timers and emitted .25 s before they are due, so a restart or leaving the race cancels the ones that have not started. Stinger length is the decoded buffer's duration, else the generation record's `duration_seconds`, else 4 s.

Steps for `race` → `final_lap`, where t0 is the detection time:

1. At t0, play `stg_final_lap` (trigger `race.lap.final`) and the `final_sting` duck: music −8 dB, attack 50 ms, held for the stinger, released over 500 ms.
2. T = the first song bar line at least .1 s after t0 (on the real bar grid). If that is more than 2.5 s away, the next beat instead.
3. At T, set the song rate to **1.03** (`preservesPitch=false`: a slight lift).
4. At T, start the layer at offset 0 with rate = layerBar/songBar × 1.03 (songBpm/150 × 1.03 for two 4/4 loops) and gain −3 dB, fading in over one bar.
5. The layer loops exactly its 32 bars (loopEnd 51.2 s, codec padding cut off) and is checked against the song every 8 bars (§12.4).

Mode exceptions:

- **Test Drive** has no `final_lap` and no `finish_*` states.
- **Online:** while `runner.phase==='waiting'`, the director stays in `loading`.

### 12.3 Modifiers (`mixer.js` `MODIFIERS`; stack on any state)

dB offsets add up; lowpass cut-offs take the lowest; the presence EQ is on if anything asks for it. Each change ramps with a time constant of a third of its in/out time.

| Modifier | When | Treatment | In / out |
|---|---|---|---|
| `paused` | offline race with a pause modal open (pause, settings, driving, tools, race-exit, restart, hub-exit, story) or the controller panel | music −8 dB with a 900 Hz lowpass (layer included); `sfx.player`/`engine`/`rival`/`world`/`items` −60 dB; ambience −10 dB with a 1.2 kHz lowpass; UI, voice and the legacy synth untouched | .25 / .35 s |
| `onlineMenu` | online, same modals (the race goes on) | music −4 dB with a 2 kHz lowpass; sfx −6 dB | .25 / .35 s |
| `panel` | a modal in the paddock | music −3 dB | .3 s |
| `battle` | the battle detector is on (§12.5) | presence EQ (peaking +2.5 dB @ 3 kHz, lowshelf +1.5 dB @ 120 Hz) and music +1 dB | 1.0 / 2.0 s |
| `finalPush` | `frame.lastSector` on the final lap | presence EQ; `sfx.rival` +2 dB | 1.5 s |
| `flight` | the local kart flies (`ambience.js`) | ambience −6 dB with a 1.5 kHz lowpass | .4 s |
| frozen / hidden / muted | `freeze()` / `visibilitychange` / mute | the context is suspended (§3.1, §4) | — |

The facade sets `paused`, `onlineMenu` and `panel` from `overlay()`; the director also sends them, and `battle`/`finalPush` with the `presence` command. The battling rival's engine (+3 dB) and the crowd (+3 / +6 dB) are lifted by their own systems.

### 12.4 Player mechanics (`music-player.js`)

**Slots.** Two slots, A and B (ping-pong). A slot's level is a GainNode into `music.song`. Each slot keeps a schedule `{id, startAt, at, offset, rate, preRate, gainDb, fadeS}`; while playback is blocked (muted, frozen, hidden) nothing is fetched and no element is made or played, and `position()` answers from the schedule, so the bar maths keeps working. When unblocked, each slot starts where the schedule says it is.

**Decoded race songs** (`decodeSongs`: not `lowPower` and `deviceMemory > 4`).

- On `preload`, the player fetches the song's indexed URLs (best codec first, the injected `core.fetch` in tests) and decodes it. Only the latest race song is kept (~25–50 MB of float samples); `release()` on `menu()` drops it once nothing plays it.
- A decoded song loops sample-accurately on the context clock (loopEnd at its whole-bar length when the buffer holds a little codec padding). It shares the clock with the final-lap layer, so the two cannot drift, and a suspend (hidden, freeze, mute) stops both on the same sample.
- If the decode is not ready when the song must start, the slot streams through its element; when the buffer lands, it hands over on the next bar line at least .1 s ahead, with a 30 ms crossfade (1.5 s if the element was playing a different file).

**Elements** (low power, the menu theme, and a race song until its decode lands).

- One `<audio>` per slot, made on first need after unlock, never while blocked: `preload='auto'`, `loop=true`, `preservesPitch=false` (plus `moz`/`webkit`), one `createMediaElementSource` → element gain → slot gain. Element `volume` stays 1 (iOS ignores it).
- src: indexed files, best codec first (`.ogg` when Opus is supported, then `.m4a`, then `.mp3`). Songs ship `.ogg` + `.mp3`; the menu theme `.ogg` + `.m4a`.
- Robustness: every `play()` promise is handled; `NotAllowedError` is retried on the next gesture (`prime()`); a codec error moves to the next file (never while blocked); `ended` (despite `loop`) restarts where the schedule is; `waiting`/`stalled` hold the song clock until `playing`.
- **Anchor** `{ctxT, pos, rate}`: set on `playing` and on rate changes, refreshed every 2 s (smoothed, α .2). Song position = pos + (ctx.currentTime − ctxT)·rate. A loop wrap (currentTime goes back) re-anchors at once and triggers a layer check.
- **Scheduled start** at T from offset p: `play()` at T − .15 s with the slot gain held at 0; one seek if the element is more than 40 ms off once it plays; the gain ramps from T.
- **Rate change at T:** `playbackRate` is set from a timer .02 s early, then re-anchored. On a decoded song it is `playbackRate.setValueAtTime(rate, T)`.
- A quick restart on a slot that is still sounding fades out over 30 ms first.

**Fades.** A fade of .5 s or more to or from silence follows an equal-power curve (cos out, sin in); shorter fades and fades between two levels are linear. Blocked slots come back with a .3 s fade-in.

**Final-lap layer.**

- An `AudioBufferSourceNode` (`loop=true`, loopEnd at its 32 whole bars) started at exactly T into `music.layer`.
- **Drift check every 8 song bars.** Compare the song's bar phase with the layer's. If the error is over 10 ms against a decoded song (`DRIFT_S`), or 30 ms against an element (`DRIFT_ELEMENT_S`, whose `currentTime` jitters 10–20 ms), start a fresh source at the next bar line with the corrected offset and crossfade over 20 ms.
- While blocked against an element, the layer stops and comes back on the bar grid. Against a decoded song it simply waits with the clock.

**Stingers** are loader buffers played through `core.play(trigger, {when})` at exact context times on `music.stinger`. The song ducks do not touch them.

### 12.5 Battle detector (`battle.js`, pure)

```js
createBattleDetector({near=12, far=18, onAfter=1.5, offAfter=2.0, switchRatio=.7}) → { update(dt, input) → {on, seat}, reset() }
input = {localS, rivals:[{seat, s, out}], finalLap, position, racing}   // s = cumulative k.s; out = finished || fall
```

- **Turns on** when a rival stays within `near` metres along s for ≥ 1.5 s, while racing and (on the final lap or in position ≤ 3).
- **Turns off** when no rival is within `far` for ≥ 2.0 s, or the conditions stay false for 2 s.
- The tracked seat is sticky; it switches only if another rival is ≥ 30 % closer.
- Effects: presence modifier (§12.3), the rival's engine +3 dB and wider (§9), crowd +3 dB (§12.7), position stings +2 dB (§14.4).

### 12.6 Tension plan

| Moment | Treatment |
|---|---|
| Grid | Muffled song pre-roll with GO on the downbeat; the rev limiter; rivals revving (every seat has `b.rev`); music dips 3 dB under each beep |
| Final lap | Stinger, then on the next bar line a tempo lift (1.03) plus the shared percussion layer, bar-synced |
| Last sector of the final lap | `finalPush`: presence lift, rivals forward, crowd +6 dB |
| Close battle | Presence EQ, the battling rival's engine forward and in HRTF, crowd lift, louder position stings |
| Finish | A 150 ms near-silence gap, the finish-cross hit, the place stinger, and the record stinger if any; grandstand roar on 01–03 |
| Results | The menu theme returns softly; story flash sting |

### 12.7 Ambience (`ambience.js`)

Everything here is a `core.loop` / `core.play` on the `ambience` bus. Nothing starts for a trigger without an indexed file (checked once per trigger per race).

- **Beds.** `amb.track01`–`08.bed` per circuit. Seven Wonders (track09): one bed per district by sector (`DISTRICTS`), crossfaded over 3 s. Ceiba Run (track08): the Orchid Falls tunnel bed inside sector 9 from 34 % to 68 % of its length, crossfaded over .8 s. The first bed fades in from −40 dB (τ .6 s, ≈ 2 s) on the first race frame. A place whose bed has no file keeps the bed that is playing; a first bed that turns up mid-race fades in over the crossfade. Leaving the race fades everything out over 1.5 s.
- **Grandstand crowd** (track01–03): one 3D loop (`world` preset) that follows the nearest stand point along the start straight (s 31–139 every 9 m, 29.5 m left, 3 m up). +3 dB in a close battle, +6 dB on the final push. `amb.crowd.cheer` when the listener comes within 40 m of a stand after the countdown (re-armed beyond 60 m, at most every 6 s). `amb.crowd.finish` on the local finish (offline the moment `local.finish` is set, online on the `finish` event; a cancelled finish does nothing).
- **Emitters.** track01: the rolling drum, a 3D loop following the fixture across the road. track08: three waterfall emitters (`amb.track08.waterfall`) that start within 260 m and stop beyond 300 m. track07, and track09 in the Rio district: gulls every 8–20 s, 3D, 25–50 m around and 18 m above the listener. track04: abbey bells every 40–70 s (first after 10–30 s), 2D at −6 dB.
- **Flight.** While the local kart flies, the `flight` modifier muffles the ambience (§12.3).

---

## 13. Ducking table (`mixer.js` `DUCKS`; the deepest duck wins per target; floor −30 dB)

Ducks are keyed by id in code; the manifest has no `duck` field (§19). `mixer.duck(id)` with no depths uses the table; the director passes its own depths and the stinger length as the hold.

| id | Called by | music (song + layer) | ambience | sfx | rival | attack / hold / release (s) |
|---|---|---|---|---|---|---|
| `impact` | race-sfx, local seat: `kart.wall.heavy`, `kart.bonk.heavy`, `kart.spinout`, `kart.fixture.hit`, `item.obstacle.hit`, `kart.air.land.heavy`, `sky.crash`, and an item hit that stuns the local kart | −4 | −3 | — | — | .03 / .15 / .30 |
| `countdown` | race-sfx: each sim countdown beep (2, 1) and GO that played | −3 | — | — | — | .01 / .15 / .25 |
| `lap_sting` | race-sfx: the `race.lap` chime | −8 | — | — | — | .05 / .5 / .5 |
| `final_sting` | director: final-lap stinger | −8 | — | — | — | .05 / stinger length / .5 |
| `finish_gap` | director: local finish cross | −24 | −10 | −10 | −10 | .02 / .15 / .25 |
| `finish_sting` | director: result stinger (the song is faded out by the director, not ducked) | — | −6 | −6 | −6 | .1 / .4 + stinger length / .8 |
| `story_sting` | director: paddock story stinger | −8 | — | — | — | .05 / stinger length / .5 |
| `incoming` | race-sfx: incoming warning on the local seat, re-triggered every frame while on | −3 | −3 | — | — | .05 / .2 while on / .3 |
| `position` | race-sfx: `race.position.gain` / `.lose` | −3 | — | — | — | .03 / .3 / .3 |
| `voice` | race-sfx: a radio line is up, re-triggered every frame while on | −6 | — | — | — | .03 / .5 while on / .3 |

How a duck moves:

- The envelope is computed in JS on every `mixer.tick` (each race frame) and by a 30 ms pump that runs only while a duck is live (menus have no race frame). Each duck gain follows it with `setTargetAtTime`, aimed one tick ahead, so the attack starts at once and nothing steps or clicks. Changes under .05 dB are not written; a duck that ends lands exactly on 0 dB.
- Re-triggering a running id continues from the depth it has reached (a repeated impact extends the hold instead of pumping). `duck(id, null)` releases from the reached depth.
- `sfx` ducks the whole effects bus (legacy synth included); `rival` ducks rival sounds only. Rival sounds pass through both, so a duck with both targets applies twice to them (only `finish_gap` and `finish_sting` set both).
- Stingers, UI and voice are never ducked. The countdown pre-roll level is director gain, not a duck. Modifiers are in §12.3.

---

## 14. Events, diffs, rollback and dedupe

### 14.1 Flow

**Offline:** `session.js` `onAfterTick` drains once per tick. The cue player gets the list for visuals only (its tones are silenced by the `cueTones` stub) and `audio.events(list)` gets the same list. Item visuals reach `audio.cue(visual)` through `coreCue`.

**Online:** `main.js` drains once per frame and sends the list to both the cue player and `audio.events`. Item cues arrive as `{type:'cue'}` events.

**Queue:** `events` and `cue` only enqueue (§3.1). `race-sfx.events(queue, frame)` runs inside `audio.update`, so nothing plays inside a sim tick.

### 14.2 `event-gate.js` (pure)

```js
createEventGate({simDt = 1/60, lateMs = 100, goLateMs = 250, stopWindowMs = 400}) →
  { scan(list), accept(ev, nowTick), remember(ev, handle, nowS), cancel(ev, nowS),
    rateLimit(key, nowS, ms), confirmDiff(key, cond, tick, online), reset(), resetDiffs() }
RATE_LIMITS_MS = { default: 60, impact: 120, pickup: 80, bounce: 50, wall: 250 }
```

| Rule | Detail |
|---|---|
| cancel | `scan()` first marks every event cancelled in the same list. A cancelled event never plays. One that already played with a handle ≤ 400 ms old is stopped once (25 ms fade); older sounds ring out. |
| once | An event object plays at most once (WeakMap). |
| late | `ev.late` older than 100 ms is dropped. `finish` is never dropped; `tone:go` gets 250 ms. |
| finish | Acted on only for the local seat (music director, crowd roar). |
| rate limit | Keyed on `${id}:${seat}` (`l` for the local seat), so seats never merge. Classes: `kart.wall.*` 250 ms; `*.bounce` 50 ms; `*.smash` 80 ms; impacts (`kart.bonk.*`, `kart.fixture.hit`, `item.obstacle.hit`, `kart.air.land.*`, `sky.crash`, `sky.rammed`, `sky.ram`) 120 ms; everything else 60 ms. Roulette steps use 30 ms. |
| diffs | Read once per frame, from latched signals only (QA §4e). Online a diff must hold on two ticks (`confirmDiff`, or a held rise for timers like `noticeTime`), so a prediction a rollback undoes stays silent. The memo resets on `race()`, when elapsed goes back, when the actor count changes, or the local seat changes. |
| isolation | Never write sim objects. No `kartFootprint`/`laneBounds`. Own track-sample scratch. Never sample per tick. |
| errors | Every handler and diff group is guarded. Audio errors never reach `runner.advance` or the session tick. |

### 14.3 Routing (`event-map.js`)

```js
EVENTS: tone:count → 'race.countdown.2' then '.1' (main.js plays .3 through audio.tone('count')), tone:go → 'race.go',
        pickup → 'item.pickup.smash', skyBox → 'item.skybox.smash' (rate 1.15); rivals −6 dB, placed at the kart,
        bump → local: bumpTrigger(k) (14.4); rival: 'kart.bonk.light' −6 dB, placed,
        boost (local only) → boost.feedback /PERFECT \+/ ? 'kart.drift.release.perfect' : '.good', rate 1 + .06·(pips − 1),
        finish → director and ambience; cancel → gate
CUES:   cueTrigger(phase, type) → `item.${type}.${phase}` if the manifest has it, else `item.${phase}`;
        aliases 'hit:obstacle' → 'item.obstacle.hit', 'block:siphon' → 'item.siphon.block';
        CUE_IGNORE lists the silent ones with reasons; 'use:comet' also layers 'item.bubble.use'
NOTICES (noticeTime rising, local): CRASH → flying ? 'sky.crash' : 'kart.wall.heavy'; RAMMED → flying ? 'sky.rammed' : 'kart.bonk.heavy';
        'RAM!' → flying ? 'sky.ram' : 'kart.bonk.heavy'; CLIPPED → 'sky.clipped'; 'DRUM HIT'|'DOOR HIT' → 'kart.fixture.hit';
        SLIPSTREAM → 'kart.slipstream.release'; 'BOX SHAKEN OFF' → 'item.box.shake'
FEEDBACK (feedbackTime rising, local): PERFECT LAUNCH → 'kart.launch.perfect'; GOOD LAUNCH → 'kart.launch.good';
        OVER-REV → 'kart.launch.overrev'; TOO EARLY|TOO LATE → 'kart.drift.fail'; TRICK… → 'kart.air.trick' + 'kart.boost.trick'
        (rate up with the trick count); SLOPPY LANDING → 'kart.air.sloppy'; AIR BOOST → 'kart.boost.air'
IGNORE: NOTICE_IGNORE (item hit labels, SHIELD BLOCK, *INCOMING, item names …), FEEDBACK_IGNORE (GO, RAIL HIT, mini-turbo, cells)
STORY = {c3:'story.clockpart', c5:'story.clockpart', c7:'story.clockpart', c9:'story.spacetime'}
EMITTED: every trigger string the code can produce (coverage test); RESERVED: manifest triggers nothing emits, with reasons
routeEvent(ev, localSeat, {resolves, actor, countOrder}) → {trigger, local, at:'kart'|'cue'|null, gainDb?, rate?, layers?, kind}|null
```

Seat routing:

- The local seat plays 2D; `ev.cue.isPlayer` is never trusted (compare `seat === localSeat`).
- Other seats play placed (`item` preset) on `sfx.rival` at −20 priority, only within range: 40 m for bumps, 120 m for everything else.
- A rival bump within .12 s and 6 m of the local kart's own bump is the other half of that contact and is not played.
- A local bounce, blast, clear or intercept cue is placed where it happens but stays on its own bus.
- A notice and a cue for the same thing in the same frame are merged by the rate limit.

### 14.4 Per-frame diff detectors (`race-sfx.js`; local seat)

Notices, feedback and radio run every frame; the rest only after the countdown.

| Detect | Signal (latched) | Trigger |
|---|---|---|
| bump class | `bump` event on the local seat. `k.wallCooldown ≥ .28` → wall, severity = −suspensionVelocity/2.4, heavy from .5; else kart, closing = \|bumpVelocity\|/.53, heavy above 5 m/s. Gain −12 + 12·clamp(strength). | `kart.wall.light`/`.heavy`; `kart.bonk.light`/`.heavy` |
| air | `grounded` true → false, not hopping, not flying, `vy > 2` | `kart.air.launch` |
| hop | `hopping` rises | `kart.air.hop` |
| landing | `lastAirTime` changed while grounded, ≥ .2 s, not within .6 s of a Sky Lane touchdown | `kart.air.land.light` (< .35 s, −9…0 dB) / `.heavy` (−6…0 dB by air time up to 1.2 s) |
| drift grade | `driftGrade` null → GOOD → PERFECT while sliding | `kart.drift.charge.good` / `.perfect` |
| boosts | `b.tier` reaches 2 (not within .3 s of an item use) → `kart.boost.super`; `b.ignition` jumps > .3 with nothing explaining it in the last .15 s → `kart.boost.strip` on an Express Lane strip, else `kart.boost.pad` | |
| stun / fall / respawn | `stunRemaining` rises: > .5 → `kart.spinout` + `kart.stun` −6 dB, else `kart.stun`; `k.fall` rises; `k.rescues` increments | `kart.fall`, `kart.respawn` |
| roulette | `a.roulette` starts → tick; each `pickupPreview` step → tick at rate 1 + .3·progress; it ends → reveal | `item.roulette.tick` / `.reveal` |
| state loops | `a.incoming` (RELAY → `item.incoming.rocket`, CURSOR → `item.incoming.cursor` at rate .85) with the `incoming` duck; `a.shield > 0` → `item.shield.loop` −3 dB, its end → `item.shield.pop`; `a.draft > .2` on the ground → `kart.slipstream.loop` at −12 + 12·draft dB | |
| live objects | the nearest 3 live ball/cursor/disc/ring/rocket/cable/broom objects within 60 m (scan every .1 s) → `item.<type>.loop`, placed, −4 dB; a puck .45 s after it appears → `item.puck.arm`; a new cable → `item.cable.hook` (rate 1.2) | |
| lap | `view.lap` increments and it is not the final lap (the director plays `race.lap.final`) | `race.lap` + `lap_sting` duck |
| split | `view.split.at` changes; ahead if the time is at or under this session's best for that sector (or there is none yet) | `race.split.ahead` / `.behind` |
| position | Quick Race only; `view.position` held ≥ .25 s and ≥ .4 s since the last sting; +2 dB in a close battle | `race.position.gain` / `.lose` + `position` duck. Only race-sfx plays these (a test checks the director never does). |
| sky | `k.flying` rises → `sky.catapult`; `b.skyCells` increments → `sky.cell` (rate min(1.6, 1 + .06·skyChain)) or `sky.mega`; `b.skyTier` ↑ / ↓ → `sky.tier.up` (rate 1 + .06·tier) / `.down`; `k.rollTime` rises → `sky.roll`; `k.skyScrape > .2` → `sky.scrape`; `k.skyCarve` → `sky.carve` loop −6 dB; flying true → false → `sky.touchdown` | |
| crossings | lane obstacle `crossing`, once per (lane, lap, index): `sky.crossing.warn` at `ob.warn`, then the flyby `sky.crossing.<variant>` (`flyby` preset) 30 m before it | |
| sky obstacles | the nearest 2 fans / sweepers / shutters within 80 m of the lap's layout (scan every 150 ms) | `sky.obstacle.*` placed loops |
| hazards | `distanceToIce` crossing 60 m / `distanceToWet` crossing 48 m | `race.hazard.ice` / `.wet` |
| radio | `frame.radio` empty → text → `ui.radio.open`; text changed → `ui.radio.line`; text → empty → `ui.radio.close`; all on the `voice` bus, with the `voice` duck while a line is up | |
| finish | `local.finish` becomes set | director `finishLine`, crowd roar |

Chain pitch for the legacy fallback: `sky.cell` passes `fallbackScale` 1 + .06·min(10, skyChain); `sky.tier.up` 1 + .06·skyTier.

---

## 15. UI and settings

### 15.1 `ui-sounds.js`

Listeners, all delegated on `document`:

| Listener | Note |
|---|---|
| `pointerdown` (capture) | remembers the pointer time (focus sounds stay quiet right after a click) |
| `click` (capture) | classifies the target before its handler re-renders it |
| `click` (bubble) | plays the click, after `soundToggle` has unmuted and after the handler opened or closed a panel |
| `focusin`, `change` (select), `input` (range) | focus and slider sounds |
| `sproto:ui-sound` | `src/controller.js` asks for `ui.bind.*` this way (it has no facade) |
| MutationObserver on `#paddock-note[hidden]` | `ui.notice` when the note appears |
| `overlay()` changes | forwarded by the facade |

| Source | Trigger |
|---|---|
| `[data-locked="true"]`, `[aria-disabled="true"]` | `ui.locked` |
| `[data-choice]` | `ui.garage.swap` inside `.garage-car-choices`, else `ui.driver.select` |
| `#turn-model` | `ui.garage.view` |
| `[data-track]` | `ui.circuit.select` |
| `#audio`, `#motion-setting` (reads `aria-pressed` after the click) | `ui.toggle.on` / `.off` (off at rate .85) |
| `#circuits-back, #modes-back, .garage-back, #cancel-panel, #stay-racing, #driving-back, #graphics-done, #online-leave, #back-home` | `ui.back` |
| `#garage-next` on the car step (not SAVE SETUP or LOCKED), `#apply-test`, `#again`, `#confirm-restart` | `ui.race.start` |
| `#story-next` | `ui.story.advance` |
| other `button` | `ui.confirm` |
| `focusin` inside `#lobby` / `#overlay` (40 ms gap; quiet within 150 ms of a panel opening or 100 ms of a pointer click); in results lists or the finish panel | `ui.focus` / `ui.results.row` |
| select `change` / range `input` (60 ms gap) | `ui.focus` / `ui.slider` |
| overlay: modal `''` → `pause` in game | `ui.pause` |
| overlay: `pause` → `''` | `ui.resume` |
| overlay: other `''` → X | `ui.panel.open`; `finish` → `ui.notice` only if `.save-warning` shows; `story` → `ui.story.unlock` unless `story()` was called in the last second |
| overlay: X → `''` (not finish or story) | `ui.panel.close` |
| controller panel open / close | `ui.panel.open` / `.close` |
| controller setup capture / saved / swapped / timeout | `ui.bind.*` |

A panel sound within 60 ms answers the click that caused it (no double sound), except for `ui.race.start` and `ui.locked`. Every trigger has a 40 ms repeat gap of its own. Every listener is wrapped, so a sound problem never surfaces in the page's own event dispatch.

### 15.2 `volume-ui.js`

```js
volumeRowsHtml({master, music, sfx}) → string
// three <label class="setting-row volume-row" for="vol-<bus>">Master volume|Music volume|Effects volume
//   <input type="range" id="vol-<bus>" data-volume="<bus>" min="0" max="100" step="5" value="…" aria-valuetext="85 %">
//   <span class="volume-value" aria-hidden="true">85</span></label>
bindVolumeRows(root, audio)   // input → audio.setVolume(bus, v/100); 'change' on the effects slider → audio.tone('click') preview; binds once
```

- Styles live in `volume-ui.css` (imported by the module), reusing `.setting-row`.
- The `#audio` row is untouched; the sliders go right after it.
- On a focused slider, Left/Right change the value and Up/Down move between rows (`main.js` and `src/hub/portal.js` `modalPadAction`).

---

## 16. Game wiring and fallbacks

### 16.1 `src/session.js`

`createSession(track, play, fx, records, onVisualCue, onEvents)` (line 44). `onAfterTick` drains once per tick, plays the cue player, then `onEvents(events)` in try/catch (line 144). The fx stub still sees `count,count,go`.

### 16.2 `src/main.js`

| Line | What |
|---|---|
| 41–42 | imports `createAudio`, `volumeRowsHtml`, `bindVolumeRows` |
| 106 | `coreCue`: online → `runner.noteEvent`; offline → `itemFx.cue` + `audio.cue` |
| 110–114 | `createAudio({fx, storage, lowPower: gfx.id==='low'})`; the `cueTones` stub (tones silenced); `audioEvents`; the reused `audioFrame`; `window.__sprotoAudio` in DEV with `?perf=1` |
| 116, 367 | `createSession(…, itemFx.cue, audioEvents)` |
| 174, 176 | `audio.setMuted(muted)`; `syncMusic()` → `audio.overlay({screen, modal, controller, hidden, feedback, online})` |
| 197 | `soundToggle`: `audio.unlock(); audio.setMuted(muted)` |
| 262 | `audio.menu()` on the way back to the paddock |
| 294 | the feedback hold's `pauseAudio`: `fx.pause(); audio.freeze()` |
| 323, 1130 | `audio.tone('count')` for the first beep (offline / online) |
| 333 | `audio.unlock()` when the race view opens |
| 357 | `audio.race({runner, track, models, camera, mode, online})` at the end of `raceReady` |
| 436, 450 | volume rows after the Sound button; `bindVolumeRows($('overlay'), audio)` |
| 509, 645 | `audio.result(…)` offline and online |
| 548 | `audio.story(plan.cutscene)` |
| 588 | `audioFrame.radio` from the radio line |
| 832 | `visibilitychange` → `syncMusic()` (the facade also listens itself) |
| 1106, 1127 | online cue player with `cueTones`; online drain → `audio.events(evs)` |
| 1136–1137 | `fx.update(…)` (skid marks; drones gated by `setSynth`), then `audio.update(dt, audioFrame)` after `syncWorld` |
| 235, 784, 818 | range sliders in the menu focus list; pad left/right steps them; arrow keys leave them alone |

`tests/hub-portal.test.js` needs `hub.leaveForHub()`, `id="pause-hub"` and `id="finish-hub"` to remain in `main.js`.

### 16.3 Fallbacks

| Situation | What plays |
|---|---|
| A one-shot with no indexed file, or not decoded yet | its legacy race-fx tone (`fallback`), scaled by `fallbackScale` and honouring `when`; else silence |
| A loop with no file | a silent handle; it starts with a short fade-in if the buffer ever arrives |
| The player's engine family not decoded | the race-fx drone (`engine-synth`) |
| `wind_sky_stream` not decoded | the race-fx flight wind (`wind-synth`) |
| A roll surface with no file | off-road → gravel → asphalt |
| A bed with no file | the bed that is playing stays |
| A race song not decoded | the element streams it; on low-power devices always |
| `.ogg` decode fails | the session switches to `.m4a`; songs move to the next file |
| No AudioContext, or the browser refuses one | silence; every method stores state only |

The legacy tones and drones are mixed into `sfx.legacy` (§4), so mute, sliders, ducks and the limiter apply to them.

---

## 17. Tests

| File | What it asserts |
|---|---|
| `tests/audio-manifest.test.js` | Unique snake_case ids, known buses/groups/scopes/fallbacks, one entry per trigger; every circuit has a song; generation records with no signed URLs; the asset index lists only existing files and agrees with the script; music and engine files are indexed; helpers (`validateManifest`, `resolveTrigger`, `variantFiles`, `busPathOf`). |
| `tests/audio-mixer.test.js` | dB↔gain, slider curve, duck envelopes, deepest-wins, `decideVoice`, variation; volume prefs; spatial basics; mixer graph and run state; loader (index gate, race order, codec switch, ref counts); voices (fallback tone, caps, loops); race-fx `attach`/`setSynth`. |
| `tests/audio-mixer-ducks.test.js` | Bus graph into the limiter; limiter values; sliders; pause modifier values; hidden/frozen/mute run state; the duck table (explicit depths and times, no jumps, deepest wins, floor −30 dB, no pumping, re-attack from the reached depth, release, reuse). |
| `tests/audio-mixer-voices.test.js` | Bus, per-sound and global caps; priority-then-age stealing with a 15 ms fade; admit stops victims only after acceptance; `minGapMs` repeat gap; variation; node reuse and cleanup; loop swap equal-power; filter write gate; HRTF slots; legacy tone `when`. |
| `tests/audio-spatial.test.js` | Listener snap/glide/orientation/legacy setters/bad camera; panner presets and distance lowpass; HRTF cap 8; Doppler hold, cut and clamp. |
| `tests/audio-engine-model.test.js` | Families for all 51 cars; hover; `ENGINE_LUFS` and layer points match the manifest; equal power; rate clamps; gears and hysteresis; countdown and limiter; flight; reverse; stun/fall/finish; flame; single-loop families; backfire; no per-step allocation. |
| `tests/audio-engine-voices.test.js`, `tests/audio-engines-runtime.test.js` | Engine voice graph writes and smoothing; rival range in/out, low-power cap, fades, focus glide, Doppler hold; HRTF nearest/focus/low-power; reverse stop; synth hand-off per car; flame; wind hand-off; tyres roll/chirp/splash/scrape, online two-tick rule. |
| `tests/audio-engine-surfaces.test.js`, `tests/audio-surface.test.js` | Roll fallbacks with missing files; rival squeal move fade; write gates; 9 circuits × 12 sectors; flag precedence; edge overrides; every surface resolves. |
| `tests/audio-director.test.js` | Fake clock: menu → loading → countdown → race → final lap → finish → results → menu, with the pre-roll offset, −14 dB, lowpass 1200, final-lap stinger/duck, rate 1.03 and layer rate; podium/other; trial record; flashes; Test Drive; online waiting; restart; leaving; modifiers; story stingers. |
| `tests/audio-music-timing.test.js` | Bar grid from the real loop length; wrap is a downbeat; decoded song and layer stay in phase over many wraps (< 1 ms over 10 minutes) with no re-sync; element → buffer hand-over on a bar line; hide → freeze → resume keeps the grid (decoded and streamed); nothing made or fetched while muted; held stingers cancelled on restart; transition log; element robustness; equal-power fades; ambience missing-file rules. |
| `tests/audio-music-runtime.test.js` | Music glue with a fake context: menu theme, circuit song, final lap and finish; mute; pause modifiers; ambience beds and crowd; layer start and re-sync. |
| `tests/audio-ambience.test.js` | Only manifest triggers; every circuit has a bed and every track09 sector a district; tunnel span; inert without a context. |
| `tests/audio-battle.test.js` | On/off hysteresis, sticky seat, gating, cumulative distance. |
| `tests/audio-event-map.test.js` | Gate cancel/once/late/rate limit/`confirmDiff`; tone, cue, bump, boost, notice and feedback routing. |
| `tests/audio-race-sfx.test.js`, `tests/audio-robustness.test.js` | Countdown 2/1/GO; online cancel; local vs rival bumps; placed rival cues; Comet Candy layer; one-tick rollback is silent; repeated notices; shield; lap and position stings; pad boosts; loader abort, no retry storm, closed context; same-contact suppression; table ducks under beeps, GO and the lap chime; object loops; radio on the voice bus; race-fx makes no context. |
| `tests/audio-coverage.test.js` | Every emitted trigger, legacy tone and story stinger exists; every sim cue, notice, feedback label and event type is mapped or ignored; every manifest trigger is emitted or `RESERVED` (except `music.*`, `engine.*`, `amb.*` and surfaces, which are matched elsewhere); no loop played as a one-shot; routing rules (who may make contexts, elements and oscillators; race-fx; only race-sfx plays position stings). |
| `tests/race-music.test.js` | Every circuit song ships in `public/music` with an `.mp3`; manifest entries with a tempo; menu and layer ids; every circuit `.ogg` is a whole-bar loop of `SONG_BARS` bars. |
| `qa/audio-boot.test.js` | happy-dom + a fake AudioContext + a fetch spy: no context/element/request before a gesture; `?mute=1` fetches nothing until unmuted; only indexed boot/menu URLs under BASE_URL; ids without files fetch nothing and log no error; no AudioContext → nothing fetched, nothing throws; the first beep survives resume; hidden tab and freeze suspend. |
| `qa/audio-robust.test.js` | Refused context; half-built graph torn down; a throwing subsystem stays contained; a closed context; early-cue cap; OS suspension resumes on a gesture; pause; event flood; dispose; §9 hide/show fades; gamepad hint and retry, no hint while muted or without a pad; `?audiolog=1` entries. |
| `qa/audio-ui.test.js` | Click classification and ordering; panel sounds answering clicks; pause/resume/finish/story; focus rules; controller event; paddock note; volume rows and binding. |
| existing | `npm test`: concept roster, `check:server-sim`, vitest (page smoke included), `node --test`. |
| asset QA | `node scripts/audio/check-assets.mjs` runs `process-audio.mjs --check` over the indexed files. Manual: needs ffmpeg. |
| playtest | `npm run dev:muted`; unmute only for the sound test; `?audiolog=1` should show menu → loading → countdown → race → final_lap → finish_* → results; no console errors. |

## 18. Logging and debugging

- `?audiolog=1` turns on:
  - `window.__audioLog`: `{t, from, to, reason}` entries (SPEC §9), at most 500. `t` is page seconds. The facade logs context state changes as `ctx:<from>` → `ctx:<to>` with the cause (gesture, gamepad, hidden, visible, freeze, unfreeze, mute, unmute, dispose, browser); the music director logs every state change through `core.audiolog`.
  - `console.debug('[audio]', …)` traces (loads, codec switch, music hand-over and re-syncs, missing-file counts).
  - one `console.warn` per failing method or subsystem (also in DEV without the flag).
- `audio.debug()` returns the context state, mute/freeze, overlay, director state and player slots, scopes, loader stats, voice counts, modifiers, ducks, queue length, whether the unlock hint shows, and the last 20 log entries. In DEV, `?perf=1` exposes it as `window.__sprotoAudio`.

## 19. Deviations from AUDIO_SPEC §9

Everything else in SPEC §9 is followed as written: gameplay never reads the audio clock; the context is made in try/catch inside the first gesture; the four gesture listeners stay and resume from any non-running state; pad poll and hint; every sound (synth fallbacks included) goes through the mixer and the limiter; admit-then-stop voices with a global cap of 32 and lowest-priority-oldest stealing; the limiter values; keyed deepest-wins ducks; the stinger duck on `final_sting` and `story_sting`; the pause values for music and ambience; the 15 ms steal fade; the 25 ms default repeat gap; the hidden-tab fades; v² sliders with mute apart from master; at most 8 HRTF panners; the iOS silent switch respected (no `navigator.audioSession`); next bar ≥ .1 s with the next-beat fallback past 2.5 s; the real loop length as the bar grid; `?audiolog=1`.

### 19.1 Race states instead of boss states

A racing game has no boss and no health. The race states stand in for SPEC §5's boss states, as the architecture review agreed:

| SPEC state or moment | Sproto Racer | Notes |
|---|---|---|
| `menu` | `menu`, `results` | results is the menu theme at −3 dB |
| `explore` / `stage` | `race` | the circuit song |
| `combat` | `battle` modifier | a close battle lifts the presence EQ, the rival's engine and the crowd; no music change |
| `boss_intro` | `countdown` | the song is muffled (−14 dB, 1.2 kHz) instead of dipping to −18 dB, and starts so GO lands on a downbeat; the countdown beeps are the stings |
| `boss_p1` → `boss_p2` | `race` → `final_lap` (+ `finalPush` in the last sector) | a stinger, then on the next bar a 3 % tempo lift and the shared percussion layer, instead of a crossfade to a second theme (one layer serves nine songs; no p2 themes to generate) |
| final blow near-silence | `finish_hold` (`finish_gap` duck + `race.finish.cross`) | values in 19.2 |
| `victory` / `defeat` | `finish_win` / `finish_podium` / `finish_other` (+ `race.record`) | a placing, not win/lose; Time Trial always takes `other` |
| `low_health` | none | no health; nothing plays a heartbeat. The nearest moment, a spin-out or stun, gets the `impact` duck. |

### 19.2 Values

| §9 says | The code does | Why |
|---|---|---|
| Final-blow near-silence: music and ambience −30 dB, non-player sfx −12 dB; 10 ms attack, 220 ms hold, 300 ms release | `finish_gap`: music −24, ambience −10, all sfx −10, rival −10; 20 / 150 / 250 ms | The finish is not a kill: the player keeps driving across the line, so engines and the crowd stay present rather than vanish, and the finish-cross hit lands at +150 ms, which ends the gap. The values come from the original design (they predate §9). |
| Stinger duck on every stinger | `finish_sting` ducks ambience and sfx −6 dB and leaves music alone; `lap_sting` (a chime, not a music stinger) uses −8 dB with a fixed .5 s hold | Before a result stinger the director fades the race song out completely (.4 s), so there is no song left to duck. |
| Pause: music −8 dB + 900 Hz, ambience −10 dB | the same, plus a 1.2 kHz lowpass on the ambience and −60 dB on the race effects | An offline pause freezes the race; its engines and tyres should not keep sounding under the menu. UI and the legacy menu clicks stay audible. |
| Repeat gap 25 ms (`minGapMs`) | 25 ms in `voices.js`, and on top per-(sound, seat) event limits in `event-gate.js` (`RATE_LIMITS_MS`): 60 ms default, 120 impacts, 80 pickups (`*.smash`), 50 bounces, 250 wall thuds; UI 40 ms per trigger (60 ms for select/slider, 30 ms for roulette steps) | Sim events arrive per tick (16.7 ms) and a wall contact re-fires every tick, which made the old 18 Hz buzz; per-seat keys keep many karts from merging into one sound (QA §8.7–9). |
| Layer re-sync (implied one clock) | 10 ms on the decoded song (`DRIFT_S`); 30 ms against an `<audio>` element (`DRIFT_ELEMENT_S`) | An element's `currentTime` jitters 10–20 ms; a 10 ms threshold would re-sync on noise. Only low-power devices (and a song still decoding) use the element path. |
| Transitions on the next bar | the final-lap layer and the decoded-song hand-over are bar-quantised; song changes at race start, finish and leaving are not | Those happen at moments the game sets (a menu click, the line). The race start is aligned instead: the pre-roll offset puts GO on a downbeat. Leaving the race is a 1.5 s equal-power crossfade. |
| Boss p1 → p2: 0.4 s equal-power crossfade, offset carried | no second theme; the layer fades in over one bar at the bar line and the song keeps playing | See 19.1. |
| Sliders: master + music + sfx (+ voice where present) | master, music, effects; no voice slider; ambience follows master only | The voice bus carries only radio squelches today. An ambience slider is not in §3 (§20 lists it as a wish). |
| HRTF for boss and nearby combat | HRTF for the battle-focus rival and the nearest voiced rival; never when `lowPower` | The racing equivalents of "boss" and "nearby combat"; low power keeps the CPU budget. |

### 19.3 Manifest fields and meanings

| §9 / SPEC §7 says | The manifest has | Why |
|---|---|---|
| `music: { bpm, beatsPerBar, bars, loopSeconds }` | `bpm`, `beatsPerBar`, `bars` at the top level of the entry (with `kind`); `bars` only on songs 06–09, the menu theme and the layer; no `loopSeconds` | The runtime takes the loop length from the loaded file (§12.1), which is what §9 asks to trust; `SONG_BARS` in `race-music.js` gives the bar count of songs 01–05 and `tests/race-music.test.js` checks every `.ogg` is a whole-bar loop of that many bars. Renaming would touch every music entry, the validator and the tests for no runtime change. |
| `duck: "impact" \| "voice" \| { db, holdMs }` | no `duck` field; ducks are code ids in `mixer.js` `DUCKS`, called by race-sfx and the director | Our ducks belong to moments (a finish, a lap, a radio line, an incoming warning) and several of them have no file of their own, or must also fire when a sound falls back to a legacy tone. One table keeps depths and times in one place. |
| `spatial: false \| "2d" \| "3d"` | no `spatial` field | Placement depends on who makes the sound, not on the file: the local seat plays 2D, other seats and world positions are placed with a panner preset chosen by the caller. |
| `fallback: "synth:<name>" \| "legacy:<name>" \| null` | bare legacy tone names (`go`, `bump`, `count`, …), `engine-synth`, `wind-synth`, or no field | Older than §9; `validateManifest` and the tests check these names. |
| `minGapMs` | supported by `voices.js`, not set on any entry (default 25 ms) | The default is enough; the longer per-seat limits live in code (19.2). |
| — | extra fields `kind`, `lufs`, `family`, `layer`, `rpmNative`, `circuit`, `notes`, and the optional `gainJitter` (read by the variation code, set on no entry) | Engine and music data the runtime needs. All names are camelCase. |
| `status: new` = generated (SPEC §7) | `generated` = a generated file is on disk; `new` = planned and not generated yet (or only some variants: `sfx_kart_bonk_light` has 1 of 3); `existing` = kept file; `synth` = code only | "new" meaning "generated" read as "not there yet" in reports. The runtime ignores `status`; only the asset index decides what is fetched. |

### 19.4 Loudness

`stg_finish_other` has `gainDb` +4 (≈ −23 → ≈ −19 LUFS), at the edge of §9's ±3 LU around −16 on purpose: it stays graded below the win and podium stingers. The manifest has no measured `lufs` for the stingers, so the ±3 LU rule is not checked by a test.

## 20. Not built yet

### 20.1 Sounds waiting for generation

- **136 manifest entries have no file** (status `new`): every UI sound (18 entries), the race one-shots (countdown, GO, lap, splits, positions, finish cross, hazards, result jingles: 9), surfaces (8), drift (8), boosts (8), air (6), other kart events, walls and fixtures (9), the backfire (1), sky (18), the rest of the items (23), and every ambience bed, district, crowd and emitter (28). They play their legacy tone or nothing until generated.
- `sfx_kart_bonk_light` has 1 of its 3 variants; the shuffle-bag uses what is there.
- The queue is `docs/audio/pending-generation.json` (150 rows, one per variant file). Generation stopped on ElevenLabs' daily limit on 2026-12-14; nothing was charged for the refused requests.
- After files land: re-run `node scripts/audio/build-asset-index.mjs`, then listen. The mix targets in §4 and the levels in this document have not been tuned by ear with the real one-shots.

### 20.2 Code gaps

| Gap | Detail |
|---|---|
| Positionless emitters | `amb.track03.waterfall`, `amb.track04.watermill`, `amb.track05.habitat`, `amb.track06.monorail`, `amb.track07.surf`, `amb.track07.buoy` are in the manifest (no files) but `ambience.js` has no position or trigger for them. `tests/audio-coverage.test.js` excuses every `amb.*` trigger, so the test does not catch this. |
| Reserved triggers | `item.rocket.blast`, `item.bolt.hit.zap`, `item.broom.use`, `ui.car.unlock`, `item.hit` are in the manifest and listed in `RESERVED` (event-map.js): nothing emits them yet. |
| Ambience slider | none; ambience follows the master slider only. No voice slider either (the voice bus only carries radio squelches). |
| Rival car change | the rival's engine voice is dropped and rebuilt (200 ms out, 200 ms in) instead of the spec's in-place layer swap; a short dip in that rival's engine. |
| iOS and Safari | not tested on a device: unlock from a touch, `interrupted` recovery, the silent switch, Opus decode and the m4a switch, `preservesPitch`. |
| Back/forward cache | no `pageshow` handling in the audio code; a page restored from the bfcache relies on the next gesture to resume. |
| Asset QA | `scripts/audio/check-assets.mjs` (loudness and peaks) needs ffmpeg and is manual, not part of `npm test`. The stingers have no measured `lufs`, so §9's ±3 LU rule is unchecked (§19.4). |
| Manifest extras | no entry sets `minGapMs` or `gainJitter`; both work if added. |
| Not applicable | heartbeat / low-health music, boss phase-2 themes, the shared generic pack (riser, phase hit, intro impact): racing has no matching moment (§19.1). |

## 21. Risks and mitigations

| Risk | Mitigation |
|---|---|
| A failed fetch or console noise while 136 sounds are pending | Only asset-indexed files are requested; `missing` is silent; a test checks the index against disk (§5.3) |
| page-smoke fails on any fetch | No AudioContext in happy-dom; nothing loads while muted or before a gesture (`qa/audio-boot.test.js`) |
| Safari: Opus decode fails despite `canPlayType` | The session switches to m4a on the first failure |
| Memory: a decoded song (~25–50 MB), the layer (~20 MB) and engine families (~30 MB) | Songs decoded only off low-power/low-memory devices, one at a time; engine loops only for cars in the race; the race scope is released on low-memory devices |
| CPU on the low tier | `lowPower`: 2 rival voices, no Doppler, no HRTF, songs streamed; AudioParam writes only on a > .5 % change; no per-frame allocation |
| `preservesPitch` support for the tempo lift | Standard and prefixed properties are set. If unsupported on an element, the lift is pitch-preserved, still acceptable at 3 %. Decoded songs always lift the pitch. |
| iOS ringer switch silences Web Audio | Respected on purpose (SPEC §9); untested on a device (§20) |
