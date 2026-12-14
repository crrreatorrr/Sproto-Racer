#!/usr/bin/env node
// Writes src/audio/asset-index.json: for each manifest sound, the files that really exist under public/.
// The game loads only what is listed here, so a sound whose files are not generated yet is never fetched
// and plays its synth fallback instead. Run after adding or removing audio files:
//   node scripts/audio/build-asset-index.mjs          (write)
//   node scripts/audio/build-asset-index.mjs --check  (exit 1 when the index is stale)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const out = path.join(root, 'src/audio/asset-index.json');

const index = {};
for (const s of manifest.sounds) {
  // An empty file (an interrupted copy) is not there: fetched, it would fail to decode and, for an .ogg,
  // switch the whole session to .m4a.
  const have = s.files.filter((f) => { try { return fs.statSync(path.join(root, 'public', f)).size > 0; } catch { return false; } });
  if (have.length) index[s.id] = have;
}
const text = JSON.stringify(index, null, 1) + '\n';

if (process.argv.includes('--check')) {
  const now = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (now !== text) {
    console.error('src/audio/asset-index.json is stale: run node scripts/audio/build-asset-index.mjs');
    process.exit(1);
  }
  console.log('asset index up to date:', Object.keys(index).length, 'of', manifest.sounds.length, 'sounds have files');
} else {
  fs.writeFileSync(out, text);
  console.log('wrote', path.relative(root, out) + ':', Object.keys(index).length, 'of', manifest.sounds.length, 'sounds have files');
}
