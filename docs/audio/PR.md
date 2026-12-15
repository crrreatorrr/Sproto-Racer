# Audio: the last 20 generated sounds (ambience, ui_focus_01 retake)

## What changed
- **20 new ElevenLabs sounds**, each as `.ogg` and `.m4a`. This empties the generation queue:
  - **Track beds:** track07 (coastal harbor) and track08 (rainforest), 30-second loops.
  - **Track09 landmark beds, all 7:** rome, petra, agra, greatwall, machupicchu, chichenitza and rio, as 20-second loops.
  - **Spot sounds, 10:** the track01 drum loop, the track04 bells and watermill loop, the track05 habitat loop, the track06 monorail pass, the track07 surf loop, gulls ×2 and buoy bell, and the track08 tunnel loop.
  - **`ui_focus_01` retake:** the earlier take came back silent. Its prompt was rewritten from a "soft", "tiny", "very short" tick to a crisp, clear click, and the retake peaks at 0 dBFS raw. The silent take is kept in the manifest under `source.discarded`.
- **No code change.** These sounds already had triggers. Once their files are in the asset index, they play.
- **Manifest:** 19 more entries are `generated`, each with its source. `ui_focus` is now `generated` with all 3 variants.
- **Asset index:** 190 of 191 sounds now have files, up from 172. The last one, `syn_kart_reverse`, is played by the legacy synth by design.
- **Loops:** all 14 new loops passed the seam check at their default crossfade, with no rebuilds.
- **Queue and docs:** `pending-generation.json` is empty, and `PENDING_GENERATION.md` now records the four generation turns and explains how to queue a sound added later. `prompts-ui.json` has the new `ui_focus_01` prompt.

## Spend
20 generations for 436 credits, logged in `docs/audio/generations.json` and the shared ledger. No 429 this turn. The ledger stands at 11,796 of 13,542. Across the four generation turns, 151 generations cost 1,124 credits, counting the one silent take.

## Still pending
- **Ambience emitters:** the track spot sounds have files now, but the six track ambience emitters still have no position source. Until they get one, those sounds can't be placed in the world.
- **Not listened to by a person yet.** The files pass the automatic loudness, peak, silence and loop-seam checks.

## Checks
- `node scripts/audio/check-assets.mjs`: 414 of 414 files pass.
- `node scripts/audio/build-asset-index.mjs --check`: up to date.
- `npm test`: vitest 447/447, node 704/704.
- `npm run test:qa` and `npm run build`: pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
