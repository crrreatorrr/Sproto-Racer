# Sounds still to generate

On 2026-12-14 at about 05:35 UTC, ElevenLabs answered every run with `429 daily_generation_limit_reached`. The limit covers the whole account, and nothing was charged.

On SPROTO RACING's next generation turn (2026-12-14, about 17:13 to 17:16 UTC), 54 sounds were generated for 147 credits. They are, in priority order: all race-flow cues, collisions, drift, boost, air launch, spin-out, fall, respawn, the first item sounds and the waterfall. Then the limit came back with a 429 on `sfx_item_disc_ricochet_01`, which was not charged.

So **96 sounds** still have prompts but no files: 28 ambience, 21 UI, 18 sky, 15 vehicle and 14 items. They are estimated at 1,040 credits.

The game already handles their absence:

- the asset index (`src/audio/asset-index.json`) leaves these sounds out, so the loader never requests them;
- each one either falls back to the old race-fx synth tone (its `fallback` in the manifest) or stays silent, as it was before.

When a file lands and the index is rebuilt, the sound starts playing with no code change.

## What is queued

- `pending-generation.json` lists every id with its group, estimated credits and ElevenLabs node id. The flow is `pnHCtTh50rq6vxwflZwj`.
- 62 nodes already exist on the flow with their prompts set. None of them has ever produced a generation, so running them is a first run, not a retry. That includes `sfx_item_disc_ricochet_01`, whose run was refused.
- The other 34 prompts still need nodes.
- Run them in the order of `pending-generation.json`, which is the priority order.
- The prompts, with their settings, are in `prompts-<group>.json`. The groups are ui, race_flow, vehicle, items, sky and ambience.

## To finish once generation is allowed again

1. Check the budget: `node ~/games/audio-overhaul/scripts/ledger.mjs check --game sproto-racing --need <batch credits>`.
2. Make one `creative_run_flow_nodes` call per batch of 5 or fewer, with `generations_count: 1` set explicitly (the tool's default is 4 takes, at 4 times the cost). Create the missing nodes from the prompt files first. Stop at the first 429 and do not retry.
3. Right away, record each batch with `node scripts/audio/record.mjs <batch.json>`. This writes `generations.json` and the shared ledger.
4. Process the batch with `node scripts/audio/process-batch.mjs <batch.tsv> --raw <scratch>`. Keep the TSV outside the repo, because its URLs are signed. The output folder is the folder of the sound's files in the manifest. Process each sound with the kind that matches its bus in the manifest, which is the kind `check-assets.mjs` checks against: a sound on the `ui` bus is processed as `ui` (peak -3 dBFS), even when its prompt file says `sfx`. If a file fails, rebuild it from the kept raw download (`<scratch>/<id>.raw.mp3`); that costs nothing.
5. For every loop, re-encode the `.ogg` from a 48 kHz source. The shared script's Opus step currently trims about 2 ms off the end, which makes some loops click at the seam:
   `ffmpeg -i <id>.m4a -ar 48000 -c:a pcm_f32le t.wav && ffmpeg -y -i t.wav -c:a libopus -b:a <rate> -vbr on <id>.ogg`
6. Set each sound's `status` to `generated` and fill in its `source` block from `generations.json`.
7. Run `node scripts/audio/build-asset-index.mjs`, `node scripts/audio/check-assets.mjs`, then `npm test`.
