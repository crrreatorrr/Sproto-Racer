# Audio: 44 more generated sounds (UI, sky, track beds)

## What changed
- **44 new ElevenLabs sounds**, each as `.ogg` and `.m4a`, generated in priority order on SPROTO RACING's generation turn:
  - **Vehicle:** `sfx_air_sloppy`, the last vehicle sound.
  - **UI, 19:** a second cursor-tick variant (`ui_focus_03`), confirm, back, panel open, toggle, circuit select, garage swap ×2, driver select, locked, start race, pause, resume, bind saved, notice, radio open and close, story advance and story unlock.
  - **Sky, all 18:** catapult, cell, mega, tier up and down, carve loop, roll, scrape, crash, ram, touchdown, crossing warning, the plane, flock and satellite flybys, and the fan, sweeper and shutter loops.
  - **Track beds, 6:** the 30-second ambience loops for tracks 01 to 06.
- **No code change.** These sounds already had triggers and fallbacks. Once their files are in the asset index, they play. Every sound that used to fall back to a legacy synth tone now has at least one file.
- **Manifest:** 42 more entries are `generated`, each with its source. `ui_focus` stays `new`, because 2 of its 3 variants have files.
- **Asset index:** 172 of 191 sounds now have files, up from 130.
- **Loops:** the shared script now pads loops to whole AAC frames. All 10 new loops passed the seam check at their default crossfade, with no rebuilds.
- **One unusable take:** `ui_focus_01` (generation `2NoLf4G6VqAwGSzu4YMW`, 1 credit) came back silent, peaking at -62.7 dBFS. It has no file and stays in the queue, with a note to change its prompt before running it again.
- **Tests:** every sound with a tone fallback now has a file, so the real index can no longer stand for "a sound with no file". `qa/audio-boot.test.js` case (d) and the loader test in `tests/audio-mixer.test.js` now give the audio code a copy of the index with a few sounds left out: `ui_confirm` and `sfx_sky_mega` in (d), `ui_confirm` in the loader test. They check the same behavior as before. The old comment in (d) named `ui_focus`, but the `click` tone fires `ui.confirm`, so the sound that matters is `ui_confirm`.
- **Docs:** `PENDING_GENERATION.md` covers this turn and explains how to spot a silent take.

## Spend
45 generations for 389 credits, logged in `docs/audio/generations.json` and the shared ledger. That includes the silent `ui_focus_01`. The ledger stands at 11,360 of 13,542. Generation stopped at the first `429 daily_generation_limit_reached`, which refused the whole next batch: `amb_track07_bed`, `amb_track08_bed`, and the rome, petra and agra beds. Those runs were not charged and were not retried.

## Still pending
- **20 sounds are not generated yet:** 19 ambience and `ui_focus_01`, estimated at about 453 credits. 12 of them have nodes, and 8 ambience prompts still need them.
- **Ambience emitters:** the six track ambience emitters still have no position source.
- **Not listened to by a person yet.** The files pass the automatic loudness, peak, silence and loop-seam checks.

## Checks
- `node scripts/audio/check-assets.mjs`: 374 of 374 files pass.
- `node scripts/audio/build-asset-index.mjs --check`: up to date.
- `npm test`: vitest 447/447, node 704/704. A first full run hit 60 s timeouts in four render and flight QA tests while the machine's load average was 20 to 28. Alone they passed (133/133 in 11 s), and the full rerun passed.
- `npm run test:qa` and `npm run build`: pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
