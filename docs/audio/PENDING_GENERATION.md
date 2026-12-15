# Sounds still to generate

On 2026-12-14 at about 05:35 UTC, ElevenLabs answered every run with `429 daily_generation_limit_reached`. The limit covers the whole account, and nothing was charged.

On SPROTO RACING's next generation turn (2026-12-14, about 17:13 to 17:16 UTC), 54 sounds were generated for 147 credits. They are, in priority order: all race-flow cues, collisions, drift, boost, air launch, spin-out, fall, respawn, the first item sounds and the waterfall. Then the limit came back with a 429 on `sfx_item_disc_ricochet_01`, which was not charged.

On the turn after that (2026-12-15, about 00:00 to 00:02 UTC), 32 more were generated for 152 credits: the remaining items, the crowd, all surface loops, the air hop, trick and landings, and `ui_focus_02`. The limit came back in the middle of a batch: `sfx_air_sloppy`, `ui_focus_01` and `ui_focus_03` were refused with a 429 and not charged.

On the turn after that (2026-12-15, about 14:13 to 14:17 UTC), 45 more were generated for 389 credits: `sfx_air_sloppy`, all the UI sounds, all 18 sky sounds and the six track beds for tracks 01 to 06. Then the whole next batch was refused with a 429: `amb_track07_bed`, `amb_track08_bed` and the rome, petra and agra beds. Nothing was charged for it.

One of the 45 is unusable. `ui_focus_01` (generation `2NoLf4G6VqAwGSzu4YMW`, 1 credit) came back silent, peaking at -62.7 dBFS, so it has no file. Its node has now run once, so its prompt must change before it runs again (see its `note` in `pending-generation.json`). The game plays the other two cursor-tick variants meanwhile.

So **20 sounds** still have prompts but no files: 19 ambience and `ui_focus_01`. They are estimated at 453 credits.

The game already handles their absence:

- the asset index (`src/audio/asset-index.json`) leaves these sounds out, so the loader never requests them;
- each one either falls back to the old race-fx synth tone (its `fallback` in the manifest) or stays silent, as it was before. Every sound with a tone fallback now has at least one file, so all 19 sounds left are ambience that stays silent until it lands.

When a file lands and the index is rebuilt, the sound starts playing with no code change.

## What is queued

- `pending-generation.json` lists every id with its group, estimated credits and ElevenLabs node id. The flow is `pnHCtTh50rq6vxwflZwj`.
- 12 rows have nodes on the flow with their prompts set. The 11 ambience nodes have never produced a generation, so running them is a first run, not a retry. That includes the five whose runs were refused. `ui_focus_01` is the exception: change its prompt first.
- The other 8 ambience prompts still need nodes: the track04 watermill, track05 habitat, track06 monorail, track07 surf, gulls ×2 and buoy bell, and the track08 tunnel.
- Run them in the order of `pending-generation.json`, which is the priority order: the remaining track beds, the track09 landmark beds, then the spot sounds. Before 2026-12-15 the file was sorted by group instead.
- The prompts, with their settings, are in `prompts-<group>.json`. The groups are ui, race_flow, vehicle, items, sky and ambience.

## To finish once generation is allowed again

1. Check the budget: `node ~/games/audio-overhaul/scripts/ledger.mjs check --game sproto-racing --need <batch credits>`.
2. Make one `creative_run_flow_nodes` call per batch of 5 or fewer, with `generations_count: 1` set explicitly (the tool's default is 4 takes, at 4 times the cost). Create the missing nodes from the prompt files first. Stop at the first 429 and do not retry.
3. Right away, record each batch with `node scripts/audio/record.mjs <batch.json>`. This writes `generations.json` and the shared ledger.
4. Process the batch with `node scripts/audio/process-batch.mjs <batch.tsv> --raw <scratch>`. Keep the TSV outside the repo, because its URLs are signed. The output folder is the folder of the sound's files in the manifest. Process each sound with the kind that matches its bus in the manifest, which is the kind `check-assets.mjs` checks against: a sound on the `ui` bus is processed as `ui` (peak -3 dBFS), even when its prompt file says `sfx`. If a file fails, rebuild it from the kept raw download (`<scratch>/<id>.raw.mp3`); that costs nothing.
5. Check every loop's seam with `check-assets.mjs`, which checks both the `.ogg` and the `.m4a`. The shared script now compensates for its limiter's delay, so the old 48 kHz re-encode is no longer needed. If a loop still clicks, process it again from its raw download with a longer seam crossfade, for example `--xfade 0.2`, or `--xfade 0.5` for a 6-second loop. That costs nothing. On 2026-12-15, `sfx_item_ring_loop` needed 0.2 s and `sfx_surface_asphalt_loop` needed 0.5 s, because their `.m4a` clicked at 0.05 s. Since the shared script started padding loops to whole AAC frames, the 10 loops of the 2026-12-15 afternoon turn all passed at their default crossfade.
   A sound that comes back silent fails in processing with `Error opening output files: Invalid argument`, because trimming its silence leaves nothing. Check the raw file's peak with `ffmpeg -i <raw> -af volumedetect -f null -`. Leave the sound in the queue and change its prompt before running it again.
6. Set each sound's `status` to `generated` and fill in its `source` block from `generations.json`.
7. Run `node scripts/audio/build-asset-index.mjs`, `node scripts/audio/check-assets.mjs`, then `npm test`.
