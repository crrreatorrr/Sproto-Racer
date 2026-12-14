# Audio: 54 more generated sounds (race cues, collisions, drift, boost, first items)

## What changed
- **54 new ElevenLabs sounds** (`public/audio/sfx/`, `public/audio/ambience/`), each as `.ogg` and `.m4a`, generated in priority order on SPROTO RACING's generation turn:
  - **Race flow, all 9 cues:** countdown, GO, lap, split ahead and behind, position gained and lost, finish line, hazard warning.
  - **Collisions:** the two missing light kart bonks, a heavy bonk, 3 light wall thuds, a heavy thud, the wall-scrape loop and the fixture hit.
  - **Drift:** 2 start chirps, the squeal and sparks loops, good and perfect charge ticks, good and perfect releases, and fail.
  - **Boost:** pad, 2 soda bursts, super, flame and draft loops, slipstream release, perfect and over-revved launch, and backfire.
  - **Kart states:** air launch, spin-out, stun, fall and respawn.
  - **Items:** cursor launch and loop, spring and rocket launch, zap hit, speaker pulse, cable fire and reel loop, strip lay, disc throw and loop.
  - **Ambience:** the waterfall loop.
- **No code change.** These sounds already had triggers and fallbacks. Once their files are in the asset index, they play instead of the old synth tones.
- **Manifest:** 49 entries are now `generated`, each with its source: prompt, settings, generation id, node id and credits. The 4 multi-variant entries are complete: light kart bonk, light wall thud, drift start and soda boost.
- **Asset index:** 102 of 191 sounds now have files, up from 54.
- **Processing:**
  - Every loop's `.ogg` is re-encoded from a 48 kHz source, so no loop clicks at the seam.
  - The 6 race-flow cues on the UI bus are normalised to the UI peak target, −3 dBFS.
  - `sfx_item_speaker_pulse` also uses −3 dBFS. At −1, the AAC encode of its sub-bass drop overshot to +2.5 dBTP. The manifest notes this.
- **Test:** `qa/audio-boot.test.js` case (d) checks the fallback with `mega` (sky mega cell) instead of `count`, because the countdown beep now has a file.
- **Docs:** `PENDING_GENERATION.md` and `pending-generation.json` now show what is left.

## Spend
54 generations for 147 credits, logged in `docs/audio/generations.json` and the shared ledger. The ledger stands at 10,819 of 13,542. Generation stopped at the first `429 daily_generation_limit_reached`, on `sfx_item_disc_ricochet_01`. That run was not charged and was not retried.

## Still pending
- **96 sounds are not generated yet:** 28 ambience, 21 UI, 18 sky, 15 vehicle and 14 items. The estimate is about 1,040 credits, and 62 of them already have nodes.
- **The waterfall loop has a file, but nothing places it yet.** The waterfall is one of the six ambience emitters that still have no position source. It will play once one is added.
- **Not listened to by a person yet.** The files pass the automatic loudness, peak, silence and loop-seam checks.

## Checks
- `node scripts/audio/check-assets.mjs`: 222 of 222 files pass.
- `node scripts/audio/build-asset-index.mjs --check`: up to date.
- `npm test`: vitest 426/426, node 704/704, `check:server-sim` green.
- `npm run test:qa` and `npm run build`: pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
