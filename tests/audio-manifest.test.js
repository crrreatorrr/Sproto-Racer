import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CIRCUITS } from '../src/sim/track-core.js';
import {
  busPathOf, filesFor, GROUPS, indexManifest, isIndexed, LEGACY_TONE_NAMES, LEGACY_TONE_TRIGGERS,
  resolveTrigger, scopesOf, SYNTH_FALLBACKS, validateManifest, variantFiles,
} from '../src/audio/manifest.js';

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
      // A sound with variants is recorded per variant file stem (<id>_01, <id>_02, …).
      const stems = [...new Set(s.files.map((f) => f.split('/').pop().replace(/\.[^.]+$/, '')))];
      const recorded = ids.has(s.id) || stems.every((st) => ids.has(st));
      assert.ok(recorded, `${s.id} is marked generated but has no record`);
      const g = s.source?.generations;
      const hasIds = s.source?.generation_id || (g && stems.every((st) => g[st]?.generation_id));
      assert.ok(hasIds, `${s.id}: source.generation_id (or source.generations per variant)`);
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

describe('manifest helpers (src/audio/manifest.js)', () => {
  const idx = indexManifest(manifest, index);

  it('validateManifest finds nothing wrong, and catches a broken entry', () => {
    assert.deepEqual(validateManifest(manifest), []);
    const broken = { sounds: [
      { id: 'Bad-Id', bus: 'sfx', group: 'player', files: [], triggers: [], scope: 'race', variants: 1, priority: 1, maxInstances: 1, gainDb: 0 },
      { id: 'a', bus: 'sfx', group: 'music', files: ['/abs.ogg'], triggers: ['x'], scope: 'nowhere', variants: 1, priority: 1, maxInstances: 1, gainDb: 0, fallback: 'kazoo' },
      { id: 'b', bus: 'music', group: 'music', kind: 'song', files: ['m/b.ogg'], triggers: ['x'], scope: 'menu', variants: 2, priority: 1, maxInstances: 1, gainDb: 0 },
    ] };
    const problems = validateManifest(broken).join('\n');
    for (const want of ['bad id Bad-Id', 'group music is not on bus sfx', 'bad file /abs.ogg', 'bad scope nowhere',
      'unknown fallback kazoo', 'trigger x on both a and b', '2 variants but 1 distinct', 'needs bpm']) {
      assert.ok(problems.includes(want), `expected "${want}" in:\n${problems}`);
    }
  });

  it('uses only known buses, groups, scopes and fallbacks', () => {
    for (const s of manifest.sounds) {
      assert.ok(GROUPS[s.bus]?.includes(s.group), `${s.id}: ${s.bus}/${s.group}`);
      for (const sc of scopesOf(s)) assert.match(sc, /^(boot|menu|race|circuit:track0[1-9])$/, `${s.id}: scope ${sc}`);
      if (s.fallback != null) assert.ok([...LEGACY_TONE_NAMES, ...SYNTH_FALLBACKS].includes(s.fallback), `${s.id}: fallback ${s.fallback}`);
    }
  });

  it('indexes every file of each existing or generated sound', () => {
    for (const s of manifest.sounds.filter((x) => x.status === 'existing' || x.status === 'generated')) {
      assert.deepEqual([...(index[s.id] ?? [])].sort(), [...s.files].sort(), `${s.id}: not every file is indexed`);
    }
  });

  it('gives every circuit song an indexed .mp3, songs and the layer a tempo, engine loops their layer data', () => {
    for (const s of manifest.sounds) {
      if (s.kind === 'song' && s.circuit) assert.ok((index[s.id] ?? []).some((f) => f.endsWith('.mp3')), `${s.id}: no indexed .mp3`);
      if (s.kind === 'song' || s.kind === 'layer') assert.ok(s.bpm > 0 && s.beatsPerBar > 0, `${s.id}: bpm/beatsPerBar`);
      if (s.id.startsWith('eng_')) assert.ok(s.family && s.layer && typeof s.rpmNative === 'number', `${s.id}: family/layer/rpmNative`);
    }
  });

  it('resolves triggers, ids and id: prefixes', () => {
    assert.equal(resolveTrigger(idx, 'engine.kart.idle')?.id, 'eng_kart_idle');
    assert.equal(resolveTrigger(idx, 'id:eng_kart_idle')?.id, 'eng_kart_idle');
    assert.equal(resolveTrigger(idx, 'eng_kart_idle')?.id, 'eng_kart_idle');
    assert.equal(resolveTrigger(idx, 'no.such.trigger'), null);
    for (const t of Object.values(LEGACY_TONE_TRIGGERS)) assert.ok(resolveTrigger(idx, t), `legacy tone trigger ${t}`);
    assert.deepEqual(Object.keys(LEGACY_TONE_TRIGGERS).sort(), [...LEGACY_TONE_NAMES].sort());
  });

  it('lists only indexed files, best codec first, one list per variant', () => {
    const song = idx.byId.get('mus_song_neon_overdrive');
    assert.deepEqual(filesFor(song, 'ogg', index), ['music/neon-overdrive.ogg', 'music/neon-overdrive.mp3']);
    assert.deepEqual(filesFor(song, 'm4a', index), ['music/neon-overdrive.mp3', 'music/neon-overdrive.ogg']);
    const ui = idx.byId.get('ui_focus');
    assert.equal(variantFiles(ui, 'ogg', index).length, ui.variants);
    // A sound whose files are not generated yet has nothing to fetch.
    for (const s of manifest.sounds) {
      const files = filesFor(s, 'ogg', index);
      assert.equal(isIndexed(s, idx.assetFiles), files.length > 0, s.id);
      for (const f of files) assert.ok((index[s.id] ?? []).includes(f), `${s.id}: ${f} is not indexed`);
    }
    // Both index shapes are accepted.
    assert.deepEqual(filesFor(song, 'ogg', { files: ['music/neon-overdrive.mp3'] }), ['music/neon-overdrive.mp3']);
  });

  it('maps entries to mixer inputs', () => {
    const by = (id) => idx.byId.get(id);
    assert.equal(busPathOf(by('mus_song_neon_overdrive')), 'music.song');
    assert.equal(busPathOf(by('mus_layer_final_lap_perc')), 'music.layer');
    assert.equal(busPathOf(by('stg_final_lap')), 'music.stinger');
    assert.equal(busPathOf(by('eng_kart_idle')), 'sfx.engine');
    assert.equal(busPathOf(by('eng_kart_idle'), false), 'sfx.rival');
    assert.equal(busPathOf(by('ui_focus')), 'ui');
    const amb = manifest.sounds.find((s) => s.bus === 'ambience');
    assert.equal(busPathOf(amb), 'ambience');
  });

  it('the index script agrees with the committed index', async () => {
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/audio/build-asset-index.mjs'), '--check'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
  });
});
