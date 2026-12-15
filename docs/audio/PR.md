# Audio: 32 more generated sounds (items, crowd, surfaces, air)

## What changed
- **32 new ElevenLabs sounds** (`public/audio/sfx/`, `public/audio/ambience/`, `public/audio/ui/`), each as `.ogg` and `.m4a`, generated in priority order on SPROTO RACING's generation turn:
  - **Items, the last 15:** disc ricochet ×2, fan fire, candy hit, lob burst, ring loop, puck arm and zap, broom loop, siphon beam, rocket loop and blast, lightbolt fire ×2.
  - **Crowd:** the grandstand loop, the cheer and the finish roar.
  - **Surfaces, all 8:** asphalt, cobble, metal, wood, gravel, ice and water loops, plus the puddle splash.
  - **Air:** hop, trick, 3 light landings and the heavy landing.
  - **UI:** `ui_focus_02`, one of the 3 cursor-tick variants.
- **No code change.** These sounds already had triggers and fallbacks. Once their files are in the asset index, they play.
- **Manifest:** 27 more entries are `generated`, each with its source. `ui_focus` stays `new`, because it has 1 of its 3 variants. The loader plays the one it has.
- **Asset index:** 130 of 191 sounds now have files, up from 102.
- **Processing:** each sound is processed with the kind of its manifest bus. The shared script's limiter fix means the loops no longer need the 48 kHz re-encode. Two loops whose `.m4a` clicked at the seam were rebuilt from their raw downloads with a longer crossfade: `sfx_item_ring_loop` at 0.2 s and `sfx_surface_asphalt_loop` at 0.5 s.
- **Test:** in `tests/audio-mixer.test.js`, the loader test's example of a sound with no file is now `ui_confirm` instead of `ui_focus`, because `ui_focus` has one variant now.
- **Queue:** `pending-generation.json` is now sorted in priority order, as `PENDING_GENERATION.md` says. It used to be sorted by group.

## Spend
32 generations for 152 credits, logged in `docs/audio/generations.json` and the shared ledger. The ledger stands at 10,971 of 13,542. Generation stopped at the first `429 daily_generation_limit_reached`, which refused `sfx_air_sloppy`, `ui_focus_01` and `ui_focus_03` in the last batch. Those runs were not charged and were not retried.

## Still pending
- **64 sounds are not generated yet:** 25 ambience, 20 UI, 18 sky and 1 vehicle. The estimate is about 868 credits, and 37 of them already have nodes.
- **Ambience emitters:** the crowd and waterfall loops have files, but the six track ambience emitters still have no position source.
- **Not listened to by a person yet.** The files pass the automatic loudness, peak, silence and loop-seam checks.

## Checks
- `node scripts/audio/check-assets.mjs`: 286 of 286 files pass.
- `node scripts/audio/build-asset-index.mjs --check`: up to date.
- `npm test`: vitest 447/447, node 704/704, `check:server-sim` green.
- `npm run test:qa` and `npm run build`: pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
