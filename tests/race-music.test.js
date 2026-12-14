import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CIRCUITS } from '../src/sim/track-core.js';
import { CIRCUIT_SONGS, FINAL_LAP_LAYER, MENU_SONG, SONG_BARS, songBars, songFor, songId, songIdFor } from '../src/race-music.js';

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

  it('every circuit .ogg is a whole-bar loop of SONG_BARS bars (the bar grid source), agreeing with the manifest', () => {
    // Ogg Opus length: last page granule position minus the OpusHead pre-skip, at 48 kHz.
    const oggSeconds = (file) => {
      const b = fs.readFileSync(file);
      const head = b.indexOf('OpusHead');
      const preSkip = b.readUInt16LE(head + 10);
      const last = b.lastIndexOf('OggS');
      return (Number(b.readBigInt64LE(last + 6)) - preSkip) / 48000;
    };
    for (const song of Object.values(CIRCUIT_SONGS)) {
      const entry = byId.get(songId(song));
      const bars = SONG_BARS[song];
      assert.ok(bars > 0, song);
      assert.equal(songBars(entry.id), bars);
      if (entry.bars) assert.equal(entry.bars, bars, `${song}: manifest bars`);
      const len = oggSeconds(path.join(music, song + '.ogg'));
      const nominal = (entry.beatsPerBar * 60) / entry.bpm;
      // Whole bars within a quarter bar of the manifest tempo; all but low-gravity-pocket within 1 ms.
      assert.ok(Math.abs(len - bars * nominal) <= 0.25 * nominal, `${song}: ${len} s is not ${bars} bars`);
      if (song !== 'low-gravity-pocket') assert.ok(Math.abs(len - bars * nominal) < 0.001, `${song}: ${len} s`);
    }
  });
});
