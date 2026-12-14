import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CIRCUITS, createTrackCore } from '../src/sim/track-core.js';
import { AMBIENCE_TRIGGERS, bedTriggerAt, createAmbienceSystem, DISTRICTS, orchidTunnel } from '../src/audio/ambience.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const triggers = new Set(manifest.sounds.flatMap((s) => s.triggers));

describe('ambience', () => {
  it('only plays triggers the manifest knows', () => {
    for (const t of AMBIENCE_TRIGGERS) assert.ok(triggers.has(t), t);
  });

  it('gives every circuit a bed, and every Seven Wonders sector a district', () => {
    for (const { id } of CIRCUITS) {
      const core = createTrackCore(CIRCUITS.find((c) => c.id === id));
      for (let i = 0; i < core.sections.length; i++) {
        const t = bedTriggerAt(id, i, core.sections[i].start + 1, core.sections);
        assert.ok(triggers.has(t), `${id} sector ${i}: ${t}`);
      }
    }
    assert.equal(DISTRICTS.length, 12);
    assert.equal(bedTriggerAt('track09', 0), 'amb.track09.district.rome');
    assert.equal(bedTriggerAt('track09', 11), 'amb.track09.district.rio');
    assert.equal(bedTriggerAt('track99', 0), '');
  });

  it('switches Ceiba Run to the tunnel bed inside the Orchid Falls span only', () => {
    const core = createTrackCore(CIRCUITS.find((c) => c.id === 'track08'));
    const span = orchidTunnel(core.sections);
    const shelf = core.sections[9];
    assert.ok(span.start > shelf.start && span.end < shelf.end);
    const mid = (span.start + span.end) / 2;
    assert.equal(bedTriggerAt('track08', 9, mid, core.sections), 'amb.track08.tunnel');
    assert.equal(bedTriggerAt('track08', 9, span.start - 1, core.sections), 'amb.track08.bed');
    assert.equal(bedTriggerAt('track08', 9, span.end + 1, core.sections), 'amb.track08.bed');
  });

  it('is inert without an audio context', () => {
    assert.deepEqual(createAmbienceSystem(null), {});
    assert.deepEqual(createAmbienceSystem({ ctx: null }), {});
  });
});
