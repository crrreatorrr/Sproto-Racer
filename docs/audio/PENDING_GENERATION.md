# Sounds still to generate

**The queue is empty.** Every sound in the manifest with a prompt has a file since 2026-12-15. The only sound without a file is `syn_kart_reverse`, which the legacy synth plays by design. This page records how the queue was worked through, and the steps below still apply to any sound added later.

On 2026-12-14 at about 05:35 UTC, ElevenLabs answered every run with `429 daily_generation_limit_reached`. The limit covers the whole account, and nothing was charged.

On SPROTO RACING's next generation turn (2026-12-14, about 17:13 to 17:16 UTC), 54 sounds were generated for 147 credits. They are, in priority order: all race-flow cues, collisions, drift, boost, air launch, spin-out, fall, respawn, the first item sounds and the waterfall. Then the limit came back with a 429 on `sfx_item_disc_ricochet_01`, which was not charged.

On the turn after that (2026-12-15, about 00:00 to 00:02 UTC), 32 more were generated for 152 credits: the remaining items, the crowd, all surface loops, the air hop, trick and landings, and `ui_focus_02`. The limit came back in the middle of a batch: `sfx_air_sloppy`, `ui_focus_01` and `ui_focus_03` were refused with a 429 and not charged.

On the turn after that (2026-12-15, about 14:13 to 14:17 UTC), 45 more were generated for 389 credits: `sfx_air_sloppy`, all the UI sounds, all 18 sky sounds and the six track beds for tracks 01 to 06. Then the whole next batch was refused with a 429: `amb_track07_bed`, `amb_track08_bed` and the rome, petra and agra beds. Nothing was charged for it.

One of the 45 was unusable. `ui_focus_01` (generation `2NoLf4G6VqAwGSzu4YMW`, 1 credit) came back silent, peaking at -62.7 dBFS, so it got no file.

On the last turn (2026-12-15, about 22:28 to 22:30 UTC), the remaining 20 were generated for 436 credits with no 429: the track07 and track08 beds, all seven track09 landmark beds, the track01 drum, the track04 bells and watermill, the track05 habitat, the track06 monorail, the track07 surf, gulls ×2 and buoy bell, and the track08 tunnel. `ui_focus_01` was retaken with a new prompt that asks for a crisp, clear click instead of a "soft", "tiny", "very short" one. The retake peaks at 0 dBFS. The manifest keeps the silent take under `source.discarded`.

In total, the four turns generated 151 sounds for 1,124 credits, counting the silent take.

How the game handles a sound with no file, for any sound added later:

- the asset index (`src/audio/asset-index.json`) leaves it out, so the loader never requests it;
- it either falls back to the old race-fx synth tone (its `fallback` in the manifest) or stays silent.

When a file lands and the index is rebuilt, the sound starts playing with no code change.

## What is queued

- `pending-generation.json` is empty (`rows: []`). Its `reason` field keeps the history of each turn. The flow is `pnHCtTh50rq6vxwflZwj`.
- For a new sound: add its prompt, with its settings, to `prompts-<group>.json` (the groups are ui, race_flow, vehicle, items, sky and ambience), add a row to `pending-generation.json` in priority order, and create its node on the flow.

## How to generate a queued sound

1. Check the budget: `node ~/games/audio-overhaul/scripts/ledger.mjs check --game sproto-racing --need <batch credits>`.
2. Make one `creative_run_flow_nodes` call per batch of 5 or fewer, with `generations_count: 1` set explicitly (the tool's default is 4 takes, at 4 times the cost). Create the missing nodes from the prompt files first. Stop at the first 429 and do not retry.
3. Right away, record each batch with `node scripts/audio/record.mjs <batch.json>`. This writes `generations.json` and the shared ledger.
4. Process the batch with `node scripts/audio/process-batch.mjs <batch.tsv> --raw <scratch>`. Keep the TSV outside the repo, because its URLs are signed. The output folder is the folder of the sound's files in the manifest. Process each sound with the kind that matches its bus in the manifest, which is the kind `check-assets.mjs` checks against: a sound on the `ui` bus is processed as `ui` (peak -3 dBFS), even when its prompt file says `sfx`. If a file fails, rebuild it from the kept raw download (`<scratch>/<id>.raw.mp3`); that costs nothing.
5. Check every loop's seam with `check-assets.mjs`, which checks both the `.ogg` and the `.m4a`. The shared script now compensates for its limiter's delay, so the old 48 kHz re-encode is no longer needed. If a loop still clicks, process it again from its raw download with a longer seam crossfade, for example `--xfade 0.2`, or `--xfade 0.5` for a 6-second loop. That costs nothing. On 2026-12-15, `sfx_item_ring_loop` needed 0.2 s and `sfx_surface_asphalt_loop` needed 0.5 s, because their `.m4a` clicked at 0.05 s. Since the shared script started padding loops to whole AAC frames, the 10 loops of the 2026-12-15 afternoon turn all passed at their default crossfade.
   A sound that comes back silent fails in processing with `Error opening output files: Invalid argument`, because trimming its silence leaves nothing. Check the raw file's peak with `ffmpeg -i <raw> -af volumedetect -f null -`. Leave the sound in the queue and change its prompt before running it again.
6. Set each sound's `status` to `generated` and fill in its `source` block from `generations.json`.
7. Run `node scripts/audio/build-asset-index.mjs`, `node scripts/audio/check-assets.mjs`, then `npm test`.
