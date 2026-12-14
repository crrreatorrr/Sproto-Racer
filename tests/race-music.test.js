import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CIRCUITS } from '../src/sim/track-core.js';
import { FINAL_LAP_LAYER, MENU_SONG, songFor, songId, songIdFor } from '../src/race-music.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const music = path.join(root, 'public/music');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const byId = new Map(manifest.sounds.map((s) => [s.id, s]));

describe('race music', () => {
  it('gives every circuit a song that ships in public/music', () => {
    const missing = [];
    for (const { id } of CIRCUITS) {
      const song = songFor(id);
      if (!song || !fs.existsSync(path.join(music, song + '.mp3'))) missing.push(`${id}: ${song || 'no song'}`);
    }
    assert.deepEqual(missing, []);
  });

  it('has no song for an unknown id', () => {
    assert.equal(songFor('track99'), '');
    assert.equal(songFor('toString'), '');
  });

  it('maps every circuit song to a manifest song entry with a tempo', () => {
    for (const { id } of CIRCUITS) {
      const entry = byId.get(songIdFor(id));
      assert.ok(entry, `${id}: no manifest entry ${songIdFor(id)}`);
      assert.equal(entry.kind, 'song');
      assert.equal(entry.circuit, id);
      assert.ok(entry.bpm > 0 && entry.beatsPerBar > 0, `${entry.id}: bpm/beatsPerBar`);
      assert.ok(entry.files.includes(`music/${songFor(id)}.mp3`), `${entry.id}: mp3 file`);
    }
  });

  it('names the menu theme and the final-lap layer by manifest id', () => {
    assert.equal(songId('green-light-shuffle'), 'mus_song_green_light_shuffle');
    assert.equal(songId(''), '');
    assert.equal(songIdFor('track99'), '');
    assert.equal(byId.get(MENU_SONG)?.kind, 'song');
    const layer = byId.get(FINAL_LAP_LAYER);
    assert.equal(layer?.kind, 'layer');
    assert.equal(layer.bpm, 150);
    assert.equal(layer.bars, 32);
  });
});
