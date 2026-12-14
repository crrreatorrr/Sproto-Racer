# Sounds still to generate

On 2026-12-14 at about 05:35 UTC, ElevenLabs answered every run with `429 daily_generation_limit_reached`. The limit covers the whole account, and nothing was charged. So **171 SFX, UI and ambience sounds** have prompts but no files yet. They are estimated at 1,277 credits.

The game already handles their absence:

- the asset index (`src/audio/asset-index.json`) leaves these sounds out, so the loader never requests them;
- each one either falls back to the old race-fx synth tone (its `fallback` in the manifest) or stays silent, as it was before.

When a file lands and the index is rebuilt, the sound starts playing with no code change.

## What is queued

- `pending-generation.json` lists every id with its group, estimated credits and ElevenLabs node id. The flow is `pnHCtTh50rq6vxwflZwj`.
- 80 nodes already exist on the flow with their prompts set. None of them has ever produced a generation, so running them is a first run, not a retry.
- The other 91 prompts still need nodes.
- The prompts, with their settings, are in `prompts-<group>.json`. The groups are ui, race_flow, vehicle, items, sky and ambience.

## To finish once generation is allowed again

1. Check the budget: `node ~/games/audio-overhaul/scripts/ledger.mjs check --game sproto-racing --need <batch credits>`.
2. Make one `creative_run_flow_nodes` call per batch of 20 or fewer. Create the missing nodes from the prompt files first.
3. Right away, record each batch with `node scripts/audio/record.mjs <batch.json>`. This writes `generations.json` and the shared ledger.
4. Process the batch with `node scripts/audio/process-batch.mjs <batch.tsv> --raw <scratch>`. Keep the TSV outside the repo, because its URLs are signed. The output folder is the folder of the sound's files in the manifest.
5. For every loop, re-encode the `.ogg` from a 48 kHz source. The shared script's Opus step currently trims about 2 ms off the end, which makes some loops click at the seam:
   `ffmpeg -i <id>.m4a -ar 48000 -c:a pcm_f32le t.wav && ffmpeg -y -i t.wav -c:a libopus -b:a <rate> -vbr on <id>.ogg`
6. Set each sound's `status` to `generated` and fill in its `source` block from `generations.json`.
7. Run `node scripts/audio/build-asset-index.mjs`, `node scripts/audio/check-assets.mjs`, then `npm test`.
