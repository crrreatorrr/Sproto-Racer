# Immersive sound: Web Audio mixer, engines, music director, event sounds

## What changed
- **Audio engine** (`src/audio/`): a facade over one AudioContext, a bus graph (music / ambience / sfx / ui / voice) with a master limiter and keyed ducks, voice limits with priority and stealing, round-robin variants with pitch and gain jitter, and pooled nodes. Values follow AUDIO_SPEC §9.
- **Engines:** loops crossfaded by RPM and load per car family. The 4 nearest rivals are placed in 3D with Doppler, and HRTF is used for the battle-focus and nearest rival. Drift, boost, surface and wind sounds are included.
- **Music director:**
  - menu → countdown → race → final lap → finish → results;
  - GO lands on a downbeat;
  - the final lap adds a stinger, a percussion layer synced to the bar, and a 3 % tempo lift;
  - close battles lift the mix;
  - results play a win, podium or other stinger.
  - Race songs are decoded so the song and the layer share one clock.
- **Four new circuit songs** for circuits 06–09. The existing 5 songs are kept.
- **Event sounds** for items, collisions, the sky course and the UI. Online events go through a rollback gate (cancel, late, dedupe).
- **Settings:** Master, Music and Effects sliders. The Sound mute row is unchanged.
- **Robustness:**
  - Nothing is fetched or created while muted.
  - First-gesture unlock, plus a gamepad unlock with a quiet hint.
  - Tab hide and show fades; iOS `interrupted` state handled.
  - Missing files fall back to the old synth tones or to silence.
  - Audio never writes to the sim (`check:server-sim` green).
- **Docs:** `docs/audio/SOUND_ARCHITECTURE.md` is the design as built, including deviations from AUDIO_SPEC §9 and what is not built yet.

## Still pending
- **150 sounds are not generated yet,** mostly race one-shots, UI, sky, the remaining items and ambience. ElevenLabs hit its daily limit before they could be made. Until they are, those sounds fall back to the old tones or stay silent. The queue is in `docs/audio/pending-generation.json`, and the steps to finish are in `docs/audio/PENDING_GENERATION.md`.
- **Six ambience emitters have no position source yet:** watermill, habitat, monorail, surf, buoy and waterfall.
- **No Ambience volume slider.**
- **Not tested on iOS hardware.**

## Checks
- `npm test` passes:
  - `check:server-sim` up to date;
  - vitest 426/426;
  - node 704/704.
- `npm run test:qa` and `npm run build` pass.
- Muted browser playtest:
  - Settings shows Sound "Off" / "Enable sound", and nothing was fetched while muted;
  - a race ran through pause, resume and leave;
  - the console was clean.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
