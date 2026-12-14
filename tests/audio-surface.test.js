import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {describe, it} from 'node:test';
import {fileURLToPath} from 'node:url';
import {CIRCUITS} from '../src/sim/track-core.js';
import {sectorFinishes} from '../src/sector-paving.js';
import {EDGE_SURFACE, SURFACES, SURFACE_TABLE, WP2_TRIGGERS, surfaceFor, surfaceTrigger} from '../src/audio/surface-table.js';
import {ENGINE_TRIGGERS} from '../src/audio/engine-families.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const triggers = new Set(manifest.sounds.flatMap(e => e.triggers ?? []));

describe('surface table', () => {
  it('covers every circuit with exactly 12 sectors', () => {
    assert.equal(CIRCUITS.length, 9);
    for (const {id, names} of CIRCUITS) {
      assert.equal(names.length, 12, id);
      assert.equal(SURFACE_TABLE[id]?.length, 12, id);
      for (let sector = 0; sector < 12; sector++) {
        assert.ok(SURFACES.includes(surfaceFor(id, sector, 0)), `${id} ${sector}`);
      }
    }
  });

  it('applies the flags first: offroad, then ice, then wet', () => {
    assert.equal(surfaceFor('track05', 3, 0, {offroad: true, ice: true, wet: true}), 'gravel');
    assert.equal(surfaceFor('track05', 3, 0, {ice: true, wet: true}), 'ice');
    assert.equal(surfaceFor('track05', 3, 0, {wet: true}), 'wet');
    assert.equal(surfaceFor('track05', 3, .95, {wet: true}), 'wet');
    assert.equal(surfaceFor('track05', 3, 0, {}), 'metal');
  });

  it('switches road edges on −1 paving sectors only', () => {
    for (const [track, edge] of Object.entries(EDGE_SURFACE)) {
      const finishes = sectorFinishes(track);
      for (let sector = 0; sector < 12; sector++) {
        const inside = surfaceFor(track, sector, .5);
        const outside = surfaceFor(track, sector, -.9);
        assert.equal(outside, finishes[sector] === -1 ? edge : inside, `${track} ${sector}`);
      }
    }
    assert.equal(surfaceFor('track02', 1, .83), 'gravel');
    assert.equal(surfaceFor('track02', 1, .81), 'asphalt');
    assert.equal(surfaceFor('track03', 2, -.95), 'cobble');
    assert.equal(surfaceFor('track04', 2, .95), 'cobble');
  });

  it('follows the circuit overrides', () => {
    assert.equal(surfaceFor('track01', 0, 0), 'concrete');
    assert.equal(surfaceFor('track01', 2, 0), 'metal');
    assert.equal(surfaceFor('track01', 9, 0), 'metal');
    assert.deepEqual([4, 6, 10].map(s => surfaceFor('track03', s, 0)), ['wood', 'wood', 'wood']);
    assert.equal(surfaceFor('track07', 7, 0), 'metal');
    assert.equal(surfaceFor('track09', 10, 0, {x: 3}), 'asphalt');
    assert.equal(surfaceFor('track09', 10, 0, {x: -11}), 'cobble');
    assert.equal(surfaceFor('track09', 4, 0, {x: -11}), 'concrete');
    assert.equal(surfaceFor('track01', 14, 0), 'metal');
    assert.equal(surfaceFor('nowhere', 0, 0), 'asphalt');
  });

  it('resolves every surface and every WP2 trigger to a manifest trigger', () => {
    for (const surface of SURFACES) assert.ok(triggers.has(surfaceTrigger(surface)), surface);
    assert.ok(triggers.has(surfaceTrigger('gravel', true)));
    for (const t of [...WP2_TRIGGERS, ...ENGINE_TRIGGERS]) assert.ok(triggers.has(t), t);
  });
});
