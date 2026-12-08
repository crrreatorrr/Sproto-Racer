import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CIRCUITS } from '../src/sim/track-core.js';
import { songFor } from '../src/race-music.js';

const music = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/music');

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
});
