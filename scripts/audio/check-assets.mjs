#!/usr/bin/env node
// Checks every audio file in src/audio/asset-index.json against the loudness/peak/format targets,
// using the generator's own checker (process-audio.mjs --check, which needs ffmpeg). Manual QA step:
//   node scripts/audio/check-assets.mjs [--only <id-substring>]
// The checker lives outside this repo; point AUDIO_PROCESS at it if it is not in ~/games/audio-overhaul.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = process.env.AUDIO_PROCESS ?? path.join(os.homedir(), 'games/audio-overhaul/scripts/process-audio.mjs');
if (!fs.existsSync(checker)) {
  console.error(`check-assets: no checker at ${checker} (set AUDIO_PROCESS)`);
  process.exit(2);
}
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/asset-index.json'), 'utf8'));
const only = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? process.argv[i + 1] : null; })();

function kindOf(s) {
  if (s.bus === 'music') return s.kind === 'stinger' ? 'stinger' : 'music';
  if (s.bus === 'ambience') return 'ambience';
  if (s.bus === 'ui') return 'ui';
  return 'sfx';
}

let failed = 0, checked = 0;
for (const s of manifest.sounds) {
  if (only && !s.id.includes(only)) continue;
  for (const file of index[s.id] ?? []) {
    const args = [checker, '--check', path.join(root, 'public', file), '--kind', kindOf(s)];
    if (s.loop) args.push('--loop');
    const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
    checked++;
    if (r.status !== 0) {
      failed++;
      console.log(`FAIL ${s.id} ${file}\n${(r.stderr || r.stdout || '').trim()}`);
    } else {
      console.log(`ok   ${s.id} ${file}`);
    }
  }
}
console.log(`${checked - failed} of ${checked} files pass`);
process.exit(failed ? 1 : 0);
