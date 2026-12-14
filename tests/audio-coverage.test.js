// Every trigger the code can emit exists in the manifest, every sim event / cue / notice /
// feedback label is either mapped or deliberately ignored, and every manifest trigger is
// emitted by some code path or listed as reserved (docs/audio/SOUND_ARCHITECTURE.md §17).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { ITEMS } from '../src/items.js';
import { FLYING_TYPES, TRAP_TYPES } from '../src/sim/gameplay-core.js';
import {
  CUE_IGNORE, CUE_LAYERS, EMITTED, EVENT_TYPES, ITEM_MODELS, LEGACY_TONES, RESERVED, STORY,
  classifyFeedback, classifyNotice, cueTrigger,
} from '../src/audio/event-map.js';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const manifest = JSON.parse(read('../src/audio/sound_manifest.json'));
const triggers = new Map();
for (const entry of manifest.sounds) for (const t of entry.triggers ?? []) triggers.set(t, entry);
const resolves = (t) => triggers.has(t);

/**
 * Triggers other work packages emit (the music director, engines, tyres, wind, ambience).
 * Kept here so a manifest trigger nobody plays shows up as a failure.
 */
const ELSEWHERE = [
  /^music\./, /^engine\./, /^amb\./, /^kart\.surface\./,
  'race.lap.final', 'race.finish.cross', 'race.results.win', 'race.results.podium', 'race.results.other', 'race.record',
  'story.clockpart', 'story.spacetime', 'ui.story.flash', // music director (WP3)
  'kart.boost.loop', 'kart.engine.backfire', 'kart.reverse', // engines (WP2)
  'kart.offroad', 'kart.splash', 'kart.drift.start', 'kart.drift.loop', 'kart.drift.charge.loop', 'kart.wall.scrape', // tyres (WP2)
  'kart.wind.speed', 'sky.wind', // wind (WP2)
];
const elsewhere = (t) => ELSEWHERE.some((p) => (typeof p === 'string' ? p === t : p.test(t)));

// Every cue the simulation can produce (gameplay-core.js cue() call sites).
const HIT_EFFECTS = ['ball', 'disc', 'bolt', 'lightbolt', 'ring', 'cursor', 'rocket', 'slip', 'box', 'puck', 'lob', 'pulse', 'pop', 'obstacle', 'siphon'];
function producibleCues() {
  const pairs = [];
  for (const model of ITEMS.map((item) => item.model)) pairs.push(['use', model], ['miss', model]);
  for (const effect of HIT_EFFECTS) pairs.push(['hit', effect], ['block', effect]);
  for (const effect of ['pulse', 'lob', 'puck']) pairs.push(['blast', effect]);
  for (const type of FLYING_TYPES) pairs.push(['bounce', type], ['intercept', type]);
  for (const type of new Set([...FLYING_TYPES, ...TRAP_TYPES])) pairs.push(['clear', type]);
  pairs.push(['muzzle', 'lightbolt']);
  return pairs;
}

function cueTriggers() {
  const out = new Set();
  for (const [phase, type] of producibleCues()) {
    const t = cueTrigger(phase, type, resolves);
    if (t) out.add(t);
  }
  for (const layers of Object.values(CUE_LAYERS)) for (const t of layers) out.add(t);
  return out;
}

describe('audio trigger coverage', () => {
  it('names the same 20 item models as the game', () => {
    assert.deepEqual([...ITEM_MODELS], ITEMS.map((item) => item.model));
  });

  it('every emitted trigger, legacy tone and story stinger exists in the manifest', () => {
    const missing = [...EMITTED, ...Object.values(LEGACY_TONES), ...Object.values(STORY)].filter((t) => !resolves(t));
    assert.deepEqual(missing, []);
  });

  it('every surface the tyre system can name exists in the manifest', async () => {
    let surfaces = [];
    try {
      surfaces = (await import('../src/audio/surface-table.js')).SURFACES ?? [];
    } catch {
      surfaces = []; // WP2 owns the table; checked once it exists
    }
    assert.deepEqual(surfaces.map((s) => 'kart.surface.' + s).filter((t) => !resolves(t)), []);
  });

  it('maps or ignores every item cue the simulation can produce', () => {
    const silent = [];
    for (const [phase, type] of producibleCues()) {
      const key = phase + ':' + type;
      const t = cueTrigger(phase, type, resolves);
      if (t) assert.ok(resolves(t), key + ' → ' + t);
      else if (!CUE_IGNORE[key]) silent.push(key);
    }
    assert.deepEqual(silent, [], 'cues with no trigger must be listed in CUE_IGNORE');
    for (const key of Object.keys(CUE_IGNORE)) assert.ok(CUE_IGNORE[key].length > 10, 'reason for ' + key);
  });

  it('maps or ignores every notice the simulation shows', () => {
    const source = read('../src/sim/gameplay-core.js');
    const texts = new Set();
    for (const m of source.matchAll(/notify\([^,]+,\s*'([^']+)'\)/g)) texts.add(m[1]);
    for (const m of source.matchAll(/message = '([^']+)';/g)) texts.add(m[1]);
    const labels = /const hitLabels = \{([\s\S]*?)\};/.exec(source)[1];
    for (const m of labels.matchAll(/:\s*'([^']+)'/g)) texts.add(m[1]);
    texts.add('ITEM HIT');
    texts.add('SODA ×2');
    texts.add('DRUM HIT').add('DOOR HIT').add('OBSTACLE HIT'); // hitHazard labels
    const names = new Set(ITEMS.map((item) => item.name.toUpperCase()));
    for (const name of names) texts.add(name);
    assert.ok(texts.size > 30, 'found the notices in gameplay-core.js');
    const unknown = [...texts].filter((text) => classifyNotice(text, false, names) == null || classifyNotice(text, true, names) == null);
    assert.deepEqual(unknown, []);
    for (const text of texts) {
      const t = classifyNotice(text, true, names).trigger;
      if (t) assert.ok(resolves(t), text + ' → ' + t);
    }
  });

  it('maps or ignores every boost feedback label', () => {
    const source = read('../src/boost.js');
    const labels = new Set();
    for (const m of source.matchAll(/report\(boost,\s*'([^']+)'\)/g)) labels.add(m[1]);
    for (const m of source.matchAll(/interruptBoost\(boost,kart,'([^']+)'\)/g)) labels.add(m[1]);
    // Template labels, as the game formats them.
    for (const l of ['TRICK +0.6s', 'TRICK ×2 +1.2s', 'GOOD +0.5s', 'PERFECT +0.9s', 'COMBO ×3 · PERFECT +0.9s', 'CELL +0.35s', 'MEGA CELL +1.0s']) labels.add(l);
    assert.ok(labels.has('OVER-REV') && labels.has('TOO LATE') && labels.has('RAIL HIT'), 'found the labels in boost.js');
    const unknown = [...labels].filter((l) => classifyFeedback(l) == null);
    assert.deepEqual(unknown, []);
    for (const l of labels) for (const t of classifyFeedback(l).triggers ?? []) assert.ok(resolves(t), l + ' → ' + t);
  });

  it('handles every event type the runner delivers', () => {
    const types = new Set(['cue', 'cancel']);
    for (const m of read('../src/sim/world.js').matchAll(/events\.push\(\{\s*type:\s*'(\w+)'/g)) types.add(m[1]);
    assert.ok(types.has('bump') && types.has('finish'));
    assert.deepEqual([...types].filter((type) => !EVENT_TYPES[type]), []);
  });

  it('every manifest trigger is emitted somewhere or reserved with a reason', () => {
    const emitted = new Set([...EMITTED, ...cueTriggers()]);
    const orphans = [...triggers.keys()].filter((t) => !emitted.has(t) && !elsewhere(t) && !RESERVED[t]);
    assert.deepEqual(orphans, []);
    for (const [t, why] of Object.entries(RESERVED)) {
      assert.ok(resolves(t), 'reserved trigger exists: ' + t);
      assert.ok(!emitted.has(t), 'reserved but emitted: ' + t);
      assert.ok(why.length > 10, 'reason for ' + t);
    }
  });

  it('never plays a loop entry as a one-shot from an event', () => {
    const loops = [...cueTriggers(), ...EMITTED].filter((t) => triggers.get(t)?.loop);
    const allowed = new Set(['item.incoming.rocket', 'item.incoming.cursor', 'item.shield.loop', 'kart.slipstream.loop', 'sky.carve',
      'item.ball.loop', 'item.cursor.loop', 'item.disc.loop', 'item.ring.loop', 'item.rocket.loop', 'item.cable.loop', 'item.broom.loop',
      'sky.obstacle.fan', 'sky.obstacle.sweeper', 'sky.obstacle.shutter']);
    assert.deepEqual(loops.filter((t) => !allowed.has(t)), [], 'loops are started by race-sfx state loops only');
  });
});
