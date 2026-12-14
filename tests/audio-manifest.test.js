import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CIRCUITS } from '../src/sim/track-core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const manifest = read('src/audio/sound_manifest.json');
const index = read('src/audio/asset-index.json');
const generations = read('docs/audio/generations.json');
const BUSES = new Set(['music', 'ambience', 'sfx', 'ui', 'voice']);

describe('sound manifest', () => {
  it('has unique ids, known buses and well-formed entries', () => {
    const seen = new Set();
    for (const s of manifest.sounds) {
      assert.ok(/^[a-z0-9_]+$/.test(s.id), `bad id ${s.id}`);
      assert.ok(!seen.has(s.id), `duplicate id ${s.id}`);
      seen.add(s.id);
      assert.ok(BUSES.has(s.bus), `${s.id}: unknown bus ${s.bus}`);
      assert.ok(Array.isArray(s.files), `${s.id}: files`);
      assert.ok(Array.isArray(s.triggers), `${s.id}: triggers`);
      for (const f of s.files) assert.ok(!f.startsWith('/') && !f.startsWith('audio/audio/'), `${s.id}: bad path ${f}`);
    }
  });

  it('maps every trigger to exactly one sound', () => {
    const owner = new Map();
    for (const s of manifest.sounds) for (const t of s.triggers) {
      assert.ok(!owner.has(t), `trigger ${t} on both ${owner.get(t)} and ${s.id}`);
      owner.set(t, s.id);
    }
  });

  it('gives every circuit a race song and has the final-lap layer and finish stingers', () => {
    const triggers = new Set(manifest.sounds.flatMap((s) => s.triggers));
    for (const { id } of CIRCUITS) assert.ok(triggers.has(`music.race.${id}`), `no song trigger for ${id}`);
    for (const t of ['music.race.final_lap', 'race.lap.final']) assert.ok(triggers.has(t), `missing ${t}`);
  });

  it('records a generation for every generated sound, with no signed URLs anywhere', () => {
    const ids = new Set(generations.generations.filter((g) => g.status !== 'failed').map((g) => g.id));
    for (const s of manifest.sounds.filter((x) => x.status === 'generated')) {
      assert.ok(ids.has(s.id), `${s.id} is marked generated but has no record`);
      assert.ok(s.source?.generation_id, `${s.id}: source.generation_id`);
    }
    for (const p of ['src/audio/sound_manifest.json', 'docs/audio/generations.json']) {
      const text = fs.readFileSync(path.join(root, p), 'utf8');
      assert.ok(!/Signature=|oobCode|elevenlabsusercontent/.test(text), `${p} contains a signed URL`);
    }
  });
});

describe('audio asset index', () => {
  it('lists only files that exist, and every file of a sound that has them', () => {
    const byId = new Map(manifest.sounds.map((s) => [s.id, s]));
    for (const [id, files] of Object.entries(index)) {
      assert.ok(byId.has(id), `index has unknown id ${id}`);
      for (const f of files) assert.ok(fs.existsSync(path.join(root, 'public', f)), `missing ${f}`);
    }
    for (const s of manifest.sounds) {
      const have = s.files.filter((f) => fs.existsSync(path.join(root, 'public', f)));
      assert.deepEqual(index[s.id] ?? [], have, `${s.id}: index is stale (run node scripts/audio/build-asset-index.mjs)`);
    }
  });

  it('has files for every music entry and the engine loops', () => {
    const want = manifest.sounds.filter((s) => s.bus === 'music' || s.id.startsWith('eng_'));
    assert.deepEqual(want.filter((s) => !index[s.id]).map((s) => s.id), []);
  });
});
