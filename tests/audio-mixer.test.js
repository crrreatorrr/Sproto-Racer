import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  composeDucks, createVariation, dbToGain, decideVoice, duckAmount, duckLevelDb, gainToDb, jitterKind,
  refreshDuck, sliderGain,
} from '../src/audio/mixer-math.js';
import { DEFAULT_VOLUMES, loadVolumes, saveVolume, VOLUME_KEYS } from '../src/audio/volume-pref.js';
import { dopplerStep, createSpatial } from '../src/audio/spatial.js';
import { createMixer } from '../src/audio/mixer.js';
import { createLoader } from '../src/audio/loader.js';
import { createVoices } from '../src/audio/voices.js';
import { indexManifest } from '../src/audio/manifest.js';
import { FakeAudioContext, fakeFetch, settle } from './audio-fake-context.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const manifest = read('src/audio/sound_manifest.json');
const assetIndex = read('src/audio/asset-index.json');
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

/** A seeded generator so the variation tests are repeatable. */
function rng(seed = 7) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('mixer math', () => {
  it('converts dB and gain both ways', () => {
    assert.ok(near(dbToGain(0), 1));
    assert.ok(near(dbToGain(-6), .5011872336272722));
    assert.ok(near(dbToGain(20), 10));
    assert.equal(dbToGain(-Infinity), 0);
    assert.equal(gainToDb(0), -Infinity);
    for (const db of [-40, -12.5, -3, 0, 6]) assert.ok(near(gainToDb(dbToGain(db)), db, 1e-9));
  });

  it('squares the slider and clamps it', () => {
    assert.equal(sliderGain(0), 0);
    assert.equal(sliderGain(1), 1);
    assert.ok(near(sliderGain(.5), .25));
    assert.equal(sliderGain(2), 1);
    assert.equal(sliderGain(-1), 0);
    assert.equal(sliderGain('x'), 0);
  });

  it('follows the attack / hold / release envelope', () => {
    const env = { start: 10, attack: .1, hold: .5, release: .4, depth: { music: -8 } };
    assert.equal(duckAmount(env, 9.9), 0);
    assert.ok(near(duckAmount(env, 10.05), .5, 1e-9));
    assert.ok(near(duckAmount(env, 10.1), 1, 1e-9));
    assert.equal(duckAmount(env, 10.5), 1);
    assert.ok(near(duckAmount(env, 10.8), .5, 1e-9));
    assert.equal(duckAmount(env, 11.0), 0);
    assert.ok(near(duckLevelDb(env, 10.3, 'music'), -8));
    assert.equal(duckLevelDb(env, 10.3, 'sfx'), 0);
    // "While on": an infinite hold never releases by itself.
    assert.equal(duckAmount({ start: 0, attack: .1, hold: Infinity, release: .3 }, 1e6), 1);
  });

  it('lets the deepest duck win per target, floored at -30 dB', () => {
    const impact = { start: 0, attack: 0, hold: 1, release: 0, depth: { music: -4, ambience: -3 } };
    const gap = { start: 0, attack: 0, hold: 1, release: 0, depth: { music: -24, ambience: -10, sfx: -10, rival: -10 } };
    const huge = { start: 0, attack: 0, hold: 1, release: 0, depth: { music: -60 } };
    assert.deepEqual(composeDucks([impact], .5), { music: -4, ambience: -3, sfx: 0, rival: 0 });
    assert.deepEqual(composeDucks([impact, gap], .5), { music: -24, ambience: -10, sfx: -10, rival: -10 });
    assert.equal(composeDucks([huge], .5).music, -30);
    assert.deepEqual(composeDucks([impact, gap], 2), { music: 0, ambience: 0, sfx: 0, rival: 0 });
  });

  it('refreshes a running duck from its current depth instead of restarting the attack', () => {
    const first = { start: 0, attack: .1, hold: .15, release: .3, depth: { music: -4 } };
    const again = refreshDuck(first, { start: .2, attack: .1, hold: .15, release: .3, depth: { music: -4 } }, .2);
    assert.equal(duckAmount(again, .2), 1, 'already at full depth');
    assert.ok(duckAmount(first, .3) < 1 && duckAmount(again, .3) === 1, 'hold extended past the first envelope');
    const fresh = refreshDuck(first, { start: 5, attack: .1, hold: .15, release: .3, depth: { music: -4 } }, 5);
    assert.equal(fresh.start, 5, 'a finished duck starts over');
  });

  const v = (id, bus, priority, startedAt, extra = {}) => ({ id, bus, priority, startedAt, ...extra });
  it('starts a voice when there is room', () => {
    assert.deepEqual(decideVoice([], { id: 'a', bus: 'ui', priority: 50, maxInstances: 2 }, { bus: { ui: 4 }, global: 32 }), { action: 'start' });
  });
  it('steals the oldest instance of the same sound at maxInstances, unless it outranks the request', () => {
    const active = [v('a', 'sfx.player', 60, 1), v('a', 'sfx.player', 60, 2)];
    const d = decideVoice(active, { id: 'a', bus: 'sfx.player', priority: 60, maxInstances: 2 }, {});
    assert.equal(d.action, 'steal');
    assert.equal(d.victim, active[0]);
    const high = [v('a', 'sfx.player', 90, 1)];
    assert.equal(decideVoice(high, { id: 'a', bus: 'sfx.player', priority: 60, maxInstances: 1 }, {}).action, 'drop');
  });
  it('at the bus cap steals the lowest priority (oldest among equals), else drops', () => {
    const active = [v('a', 'ui', 50, 3), v('b', 'ui', 40, 5), v('c', 'ui', 40, 4), v('d', 'ui', 70, 1)];
    const d = decideVoice(active, { id: 'e', bus: 'ui', priority: 45, maxInstances: 2 }, { bus: { ui: 4 } });
    assert.equal(d.action, 'steal');
    assert.equal(d.victim.id, 'c');
    assert.equal(decideVoice(active, { id: 'e', bus: 'ui', priority: 30, maxInstances: 2 }, { bus: { ui: 4 } }).action, 'drop');
  });
  it('applies the global cap the same way and never counts or steals loops', () => {
    const active = [v('a', 'ui', 10, 1), v('b', 'sfx.player', 20, 2), v('loop', 'sfx.player', 0, 0, { loop: true })];
    const d = decideVoice(active, { id: 'z', bus: 'sfx.world', priority: 50, maxInstances: 4 }, { bus: {}, global: 2 });
    assert.equal(d.action, 'steal');
    assert.equal(d.victim.id, 'a');
    assert.equal(decideVoice(active, { id: 'z', bus: 'sfx.world', priority: 5, maxInstances: 4 }, { global: 2 }).action, 'drop');
    assert.equal(decideVoice(active, { id: 'z', bus: 'sfx.world', priority: 5, maxInstances: 4 }, { global: 3 }).action, 'start');
  });

  it('never plays the same variant twice in a row and uses every variant', () => {
    const variation = createVariation(rng(3));
    for (const n of [2, 3, 5]) {
      let last = null;
      const seen = new Set();
      for (let i = 0; i < 300; i++) {
        const k = variation.variant('snd' + n, n);
        assert.ok(k >= 1 && k <= n);
        assert.notEqual(k, last, `variant repeated for n=${n} at ${i}`);
        last = k; seen.add(k);
      }
      assert.equal(seen.size, n);
    }
    assert.equal(variation.variant('single', 1), 1);
    // Only ready variants are drawn.
    for (let i = 0; i < 20; i++) assert.ok([1, 3].includes(variation.variant('partial', 3, [1, 3])));
  });

  it('keeps pitch and gain jitter inside the §8 ranges', () => {
    const variation = createVariation(rng(11));
    const impact = { pitchJitter: undefined, gainDb: -2 };
    const ui = { bus: 'ui', gainDb: 0 };
    const set = { pitchJitter: .02, gainDb: 0 };
    for (let i = 0; i < 500; i++) {
      const r1 = variation.rate(impact, 'impact');
      assert.ok(r1 >= .94 && r1 <= 1.06);
      const r2 = variation.rate(ui, 'ui');
      assert.ok(r2 >= .99 && r2 <= 1.01);
      const r3 = variation.rate(set, 'impact');
      assert.ok(r3 >= .98 && r3 <= 1.02, 'manifest pitchJitter wins');
      assert.equal(variation.rate(set, 'loop'), 1);
      assert.equal(variation.rate(set, 'countdown'), 1);
      const g1 = variation.gainDb(impact, 'impact');
      assert.ok(g1 >= -3.5 && g1 <= -.5);
      const g2 = variation.gainDb(ui, 'ui');
      assert.ok(g2 >= -.5 && g2 <= .5);
      assert.equal(variation.gainDb({ gainDb: -3 }, 'music'), -3);
    }
  });

  it('classifies triggers for jitter', () => {
    assert.equal(jitterKind({ bus: 'sfx' }, 'kart.wall.heavy'), 'impact');
    assert.equal(jitterKind({ bus: 'sfx' }, 'item.pickup.smash'), 'impact');
    assert.equal(jitterKind({ bus: 'sfx' }, 'race.countdown.3'), 'countdown');
    assert.equal(jitterKind({ bus: 'ui' }, 'ui.focus'), 'ui');
    assert.equal(jitterKind({ bus: 'music' }, 'race.results.win'), 'music');
    assert.equal(jitterKind({ bus: 'sfx', loop: true }, 'kart.drift.loop'), 'loop');
    assert.equal(jitterKind({ bus: 'sfx' }, 'kart.drift.start'), 'default');
  });
});

describe('volume preferences', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
  it('defaults, persists, clamps and survives blocked storage', () => {
    assert.deepEqual(loadVolumes(null), DEFAULT_VOLUMES);
    const s = store();
    assert.equal(saveVolume(s, 'music', .4), .4);
    assert.equal(saveVolume(s, 'sfx', 3), 1);
    assert.equal(saveVolume(s, 'nope', .5), null);
    assert.equal(s.m.get(VOLUME_KEYS.music), '0.4');
    assert.deepEqual(loadVolumes(s), { master: DEFAULT_VOLUMES.master, music: .4, sfx: 1 });
    s.setItem(VOLUME_KEYS.master, 'garbage');
    assert.equal(loadVolumes(s).master, DEFAULT_VOLUMES.master);
    const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    assert.deepEqual(loadVolumes(blocked), DEFAULT_VOLUMES);
    assert.equal(saveVolume(blocked, 'master', .5), .5);
  });
});

describe('spatial', () => {
  it('bends pitch with closing speed, clamped to ±6 %', () => {
    const memo = {};
    assert.equal(dopplerStep(memo, 100, 1 / 60), 1);
    let rate = 1;
    for (let i = 1; i <= 60; i++) rate = dopplerStep(memo, 100 - i * 1, 1 / 60);   // closing at 60 m/s
    assert.ok(rate > 1.05 && rate <= 1.06, `approaching ${rate}`);
    for (let i = 1; i <= 120; i++) rate = dopplerStep(memo, 40 + i * 1, 1 / 60);    // receding
    assert.ok(rate < .95 && rate >= .94, `receding ${rate}`);
  });

  it('points the listener along the camera and places panners with the engine lowpass', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    // Camera turned 90° left about +y: forward (0,0,-1) → (-1,0,0).
    const s = Math.SQRT1_2;
    spatial.updateListener({ position: { x: 1, y: 2, z: 3 }, quaternion: { x: 0, y: s, z: 0, w: s } });
    assert.equal(ctx.listener.positionX.value, 1);
    assert.ok(near(ctx.listener.forwardX.value, -1, 1e-9));
    assert.ok(near(ctx.listener.forwardZ.value, 0, 1e-9));
    assert.ok(near(ctx.listener.upY.value, 1, 1e-9));
    const p = spatial.panner('engine');
    assert.equal(p.panner.refDistance, 8);
    assert.ok(p.filter, 'engine preset has a lowpass');
    spatial.place(p, 1, 2, 3 + 150);
    assert.equal(p.panner.positionZ.value, 153);
    assert.ok(near(p.filter.frequency.value, 4000, 1));
    assert.equal(createSpatial(ctx, { lowPower: true }).dopplerRate({}, 0, 0, 0, 1 / 60), 1);
  });
});

describe('mixer graph', () => {
  it('has every input, follows the sliders and mute, and composes ducks and modifiers', () => {
    const ctx = new FakeAudioContext();
    const mixer = createMixer(ctx, { volumes: { master: .5, music: 1, sfx: 1 }, muted: false });
    for (const path of ['music.song', 'music.layer', 'music.stinger', 'ambience', 'sfx.player', 'sfx.engine', 'sfx.rival', 'sfx.world', 'sfx.items', 'ui', 'voice', 'sfx.legacy']) {
      assert.ok(mixer.input(path), path);
    }
    const { master, limiter, musicDuck, sfxPause, eqPeak, modLP, musicLP } = mixer.nodes;
    assert.ok(!mixer.input('sfx.legacy').outputs.has(sfxPause), 'legacy clicks are not silenced by the pause');
    assert.ok(mixer.input('sfx.player').outputs.has(sfxPause));
    assert.ok(near(master.gain.value, .25));
    assert.equal(limiter.threshold.value, -6);
    assert.equal(limiter.ratio.value, 8);
    mixer.setVolume('master', 1);
    assert.equal(master.gain.value, 1);
    mixer.setMuted(true);
    assert.equal(master.gain.value, 0);
    mixer.setMuted(false);
    assert.equal(master.gain.value, 1);

    mixer.duck('impact', { music: -4, ambience: -3 }, { attack: 0, hold: 1, release: 0 });
    assert.ok(near(gainToDb(musicDuck.gain.value), -4, 1e-6));
    mixer.duck('finish_gap', { music: -24, ambience: -10, sfx: -10, rival: -10 }, { attack: 0, hold: 1, release: 0 });
    assert.ok(near(gainToDb(musicDuck.gain.value), -24, 1e-6));
    ctx.currentTime = 5;
    mixer.tick(5);
    assert.equal(musicDuck.gain.value, 1);
    mixer.dispose();

    mixer.modifier('paused', true);
    assert.ok(near(gainToDb(sfxPause.gain.value), -60, 1e-6));
    assert.equal(modLP.frequency.value, 900);
    mixer.modifier('onlineMenu', true);
    assert.equal(modLP.frequency.value, 900, 'lowest cut-off wins');
    mixer.modifier('paused', false);
    assert.equal(modLP.frequency.value, 2000);
    mixer.modifier('onlineMenu', false);
    assert.equal(sfxPause.gain.value, 1);
    mixer.modifier('battle', true);
    assert.equal(eqPeak.gain.value, 2.5);
    mixer.modifier('battle', false);
    mixer.musicPresence(true, .5);
    assert.equal(eqPeak.gain.value, 2.5);
    mixer.musicFilter(1200, .1);
    assert.equal(musicLP.frequency.value, 1200);
  });

  it('suspends the clock while muted, frozen or hidden and resumes when all clear', async () => {
    FakeAudioContext.startState = 'running';
    const ctx = new FakeAudioContext();
    const mixer = createMixer(ctx, {});
    mixer.freeze(true);
    assert.equal(ctx.state, 'suspended');
    mixer.hidden(true);
    mixer.freeze(false);
    assert.equal(ctx.state, 'suspended');
    mixer.hidden(false);
    assert.equal(ctx.state, 'running');
    mixer.setMuted(true);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(ctx.state, 'suspended');
    mixer.setMuted(false);
    assert.equal(ctx.state, 'running');
    FakeAudioContext.reset();
  });
});

function makeLoader(opts = {}) {
  const ctx = new FakeAudioContext();
  const index = indexManifest(manifest, opts.assetIndex ?? assetIndex);
  const fetch = fakeFetch();
  const loader = createLoader({ ctx, index, codec: opts.codec ?? 'ogg', fetchImpl: fetch, urlOf: (f) => '/' + f });
  return { ctx, index, fetch, loader };
}

describe('loader', () => {
  it('fetches only indexed files of a scope, never songs, and never more than one codec per file', async () => {
    // ui_confirm is left out of the index to stand for a boot sound with no file yet.
    const partial = Object.fromEntries(Object.entries(assetIndex).filter(([id]) => id !== 'ui_confirm'));
    const { fetch, loader } = makeLoader({ assetIndex: partial });
    loader.request('boot');
    loader.request('menu');
    await settle();
    const indexed = new Set(Object.values(partial).flat().map((f) => '/' + f));
    assert.ok(fetch.calls.length > 0);
    for (const url of fetch.calls) assert.ok(indexed.has(url), `fetched an unindexed ${url}`);
    assert.ok(!fetch.calls.some((u) => /mus_menu_paddock|^\/music\//.test(u)), 'songs stream; they are not fetched');
    assert.ok(fetch.calls.every((u) => u.endsWith('.ogg')), 'the preferred codec only');
    assert.equal(loader.status('stg_finish_win'), 'ready');
    assert.ok(loader.buffer('stg_finish_win'));
    assert.equal(loader.status('ui_confirm'), 'missing');
    assert.equal(loader.status('mus_menu_paddock'), 'idle');
  });

  it('never fetches a sound with no indexed file', async () => {
    const { fetch, loader } = makeLoader({ assetIndex: {} });
    for (const s of ['boot', 'menu', 'race', 'circuit:track01']) loader.request(s);
    loader.want(['eng_kart_idle', 'ui_focus'], 'race');
    await settle();
    assert.deepEqual(fetch.calls, []);
    assert.equal(loader.status('eng_kart_idle'), 'missing');
    assert.equal(loader.stats().missing > 0, true);
  });

  it('loads the race scope engines first, and want() jumps the queue', async () => {
    const { fetch, loader } = makeLoader();
    loader.request('race');
    loader.want(['eng_marine_high'], 'race');
    await settle(20);
    const marine = fetch.calls.findIndex((u) => /eng_marine_high/.test(u));
    assert.ok(marine >= 0 && marine <= 4, `want() should run next, ran at ${marine}`);
    const firstLayer = fetch.calls.findIndex((u) => /mus_layer_final_lap_perc/.test(u));
    const lastEngine = Math.max(...fetch.calls.map((u, i) => (/\/eng_/.test(u) ? i : -1)));
    assert.ok(firstLayer > lastEngine, 'the big layer buffer comes after the engines');
  });

  it('switches the session to m4a after an .ogg decode failure and retries once', async () => {
    FakeAudioContext.decodeFails = () => true;
    const { ctx, fetch, loader } = makeLoader();
    loader.want(['eng_kart_idle'], 'race');
    await settle();
    assert.deepEqual(fetch.calls, ['/audio/sfx/eng_kart_idle.ogg', '/audio/sfx/eng_kart_idle.m4a']);
    assert.equal(loader.status('eng_kart_idle'), 'failed');
    assert.equal(loader.codec, 'm4a');
    ctx.decodeFails = null;
    loader.want(['eng_kart_low'], 'race');
    await settle();
    assert.equal(fetch.calls.at(-1), '/audio/sfx/eng_kart_low.m4a', 'later sounds go straight to m4a');
    assert.equal(loader.status('eng_kart_low'), 'ready');
    FakeAudioContext.reset();
  });

  it('reference-counts scopes and drops buffers on release', async () => {
    const { loader } = makeLoader();
    loader.request('race');
    loader.want(['stg_final_lap'], 'other');
    await settle(20);
    assert.equal(loader.status('stg_final_lap'), 'ready');
    loader.release('race');
    assert.equal(loader.status('eng_kart_idle'), 'idle');
    assert.equal(loader.status('stg_final_lap'), 'ready', 'still held by the other scope');
    let woke = 0;
    loader.onReady('eng_kart_idle', () => woke++);
    loader.request('race');
    await settle(20);
    assert.equal(woke, 1);
  });
});

describe('voices', () => {
  function rig({ indexOverride } = {}) {
    const { ctx, index, fetch, loader } = makeLoader(indexOverride ? { assetIndex: indexOverride } : {});
    ctx.state = 'running';
    const mixer = createMixer(ctx, {});
    const tones = [];
    const fx = { tone: (name, scale) => { tones.push([name, scale]); return () => tones.push(['cancel', name]); } };
    const voices = createVoices({ ctx, mixer, loader, index, spatial: createSpatial(ctx), fx, variation: createVariation(rng(5)) });
    return { ctx, index, fetch, loader, mixer, voices, tones };
  }

  it('falls back to the legacy tone for a sound with no file, and never fetches it', async () => {
    // An empty asset index: no sound has a file (the real index gains files as they are generated).
    const { voices, tones, fetch } = rig({ indexOverride: {} });
    const h = voices.play('ui.confirm', { fallbackScale: 1 });
    assert.deepEqual(tones, [['click', 1]]);
    h.stop();
    assert.deepEqual(tones.at(-1), ['cancel', 'click']);
    voices.play('sky.cell', { fallbackScale: 1.3 });
    assert.deepEqual(tones.at(-1), ['cell', 1.3]);
    assert.equal(voices.play('item.pickup.smash', { local: false }), null, 'rival seats never beep');
    assert.equal(voices.play('no.such.trigger'), null);
    await settle();
    assert.deepEqual(fetch.calls, []);
  });

  it('plays a ready buffer on the right bus with caps, and loops start when their buffer arrives', async () => {
    const { voices, loader, ctx, mixer } = rig();
    const loop = voices.loop('engine.kart.idle');
    assert.equal(loop.ready, false);
    loader.request('boot');
    loader.request('race');
    await settle(30);
    assert.equal(loop.ready, true, 'the loop started once its buffer loaded');
    const src = ctx.started.find((n) => n.loop);
    assert.ok(src, 'a looping source started');
    loop.setRate(1.2);
    assert.equal(src.playbackRate.value, 1.2);
    const h = voices.play('race.results.win');
    assert.ok(h && h.id === 'stg_finish_win');
    // The stinger lands on the stinger input.
    const sources = ctx.started.filter((n) => n.kind === 'BufferSource' && !n.loop);
    const gainNode = [...sources.at(-1).outputs][0];
    assert.ok(gainNode.outputs.has(mixer.input('music.stinger')));
    // maxInstances 1: a second copy (past the 25 ms repeat gap) steals the first.
    ctx.currentTime += .05;
    const h2 = voices.play('race.results.win');
    assert.ok(h2);
    assert.ok(sources.at(-1).stopped != null, 'the older instance was stopped');
    loop.swap('engine.kart.low', .1);
    loop.stop(.05);
    assert.equal(voices.counts().loops, 0);
  });

  it('a loop for a sound with no file stays silent and never throws', () => {
    const { voices } = rig({ indexOverride: {} });
    const loop = voices.loop('kart.drift.loop');
    for (const m of ['setGain', 'setRate', 'setFilter', 'setPosition', 'swap', 'stop']) loop[m](1, 1, 1);
    assert.equal(loop.ready, false);
    const none = voices.loop('no.such.loop');
    none.setGain(-6); none.stop();
  });
});

describe('race-fx hand-over (attach / setSynth)', () => {
  it('builds the legacy synth on the given context and destination, leaves run state alone, and holds drones at 0', async () => {
    const THREE = await import('three');
    const { createRaceFX } = await import('../src/race-fx.js');
    FakeAudioContext.reset();
    const ctx = new FakeAudioContext();
    const dest = ctx.createGain();
    const fx = createRaceFX(new THREE.Scene(), null);
    fx.attach(ctx, dest);
    fx.unlock();
    assert.equal(FakeAudioContext.instances.length, 1, 'no context of its own');
    assert.equal(ctx.resumeCalls ?? 0, 0, 'the audio runtime owns resume/suspend');
    const masterNode = ctx.nodes.find((n) => n.kind === 'Gain' && n.outputs.has(dest));
    assert.ok(masterNode, 'the synth master feeds the given destination');
    ctx.state = 'running';
    const actor = { isPlayer: true, car: 'apex', kart: { speed: 30, grounded: true, sliding: false, offroad: false, flying: false }, boost: { tier: 0, rev: 0 } };
    const engineGain = () => ctx.nodes.filter((n) => n.kind === 'Gain').map((n) => n.gain.value);
    fx.update(1, [actor], true, false, actor);
    const drone = ctx.nodes.find((n) => n.kind === 'Gain' && Math.abs(n.gain.value - (.045 + 30 * .0012)) < 1e-9);
    assert.ok(drone, 'the engine drone follows the kart');
    fx.setSynth({ engine: false, wind: false });
    assert.equal(drone.gain.value, 0, 'drone held at 0');
    const off = engineGain();
    fx.update(1, [actor], true, false, actor);
    assert.deepEqual(engineGain(), off, 'update() leaves the motor alone while both drones are off');
    fx.setSynth({ engine: true });
    fx.update(1, [actor], true, false, actor);
    assert.notDeepEqual(engineGain(), off, 'the drone comes back when the samples are not ready');
    assert.equal(typeof fx.tone, 'function');
    FakeAudioContext.reset();
  });
});
