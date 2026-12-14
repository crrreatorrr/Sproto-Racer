// Mixer pass 2: voice limits, stealing, variation and node pooling (SOUND_ARCHITECTURE.md §7, §8; AUDIO_SPEC.md §4).
import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import { createVariation, decideVoice, stealsBefore } from '../src/audio/mixer-math.js';
import { createMixer } from '../src/audio/mixer.js';
import { createSpatial } from '../src/audio/spatial.js';
import { createVoices, VOICE_CAPS } from '../src/audio/voices.js';
import { FakeAudioContext, FakeParam } from './audio-fake-context.js';

function rng(seed = 7) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const ENTRIES = [
  { id: 'bonk', bus: 'sfx', group: 'player', priority: 72, maxInstances: 4, variants: 3, triggers: ['kart.bonk.light'] },
  { id: 'wall', bus: 'sfx', group: 'player', priority: 72, maxInstances: 4, variants: 1, triggers: ['kart.wall.light'] },
  { id: 'boom', bus: 'sfx', group: 'player', priority: 90, maxInstances: 16, variants: 1, triggers: ['boss.boom'] },
  { id: 'blip', bus: 'sfx', group: 'player', priority: 50, maxInstances: 2, variants: 1, triggers: ['ui.blip'] },
  { id: 'skid', bus: 'sfx', group: 'player', priority: 60, maxInstances: 32, variants: 1, minGapMs: 0, triggers: ['kart.skid'] },
  { id: 'tick', bus: 'sfx', group: 'player', priority: 60, maxInstances: 8, variants: 1, minGapMs: 100, triggers: ['ui.tick'] },
  { id: 'hum', bus: 'sfx', group: 'player', priority: 60, loop: true, variants: 1, triggers: ['kart.hum'] },
  { id: 'sting', bus: 'music', kind: 'stinger', priority: 100, variants: 1, fallback: 'final', triggers: ['race.sting'] },
  { id: 'hum2', bus: 'sfx', group: 'player', priority: 60, loop: true, variants: 1, triggers: ['kart.hum2'] },
];

const live = [];
function rig({ ready = (e) => (e.id === 'sting' ? 0 : e.variants ?? 1), spatial = true } = {}) {
  const ctx = new FakeAudioContext();
  ctx.state = 'running';
  const byId = new Map(ENTRIES.map((e) => [e.id, e]));
  const byTrigger = new Map();
  for (const e of ENTRIES) for (const t of e.triggers) byTrigger.set(t, e);
  const index = { byId, byTrigger };
  const readyMap = new Map(ENTRIES.map((e) => [e.id, ready(e)]));
  const callbacks = new Map();
  const loader = {
    readyVariants: (id) => Array.from({ length: readyMap.get(id) ?? 0 }, (_, i) => i + 1),
    buffer: (id, v) => ((readyMap.get(id) ?? 0) >= v ? { id, v, duration: .5 } : null),
    status: (id) => ((readyMap.get(id) ?? 0) > 0 ? 'ready' : 'idle'),
    want() {},
    onReady: (id, cb) => { callbacks.set(id, cb); return () => callbacks.delete(id); },
    setReady(id, n) { readyMap.set(id, n); callbacks.get(id)?.(); },
  };
  const mixer = createMixer(ctx, {});
  live.push(mixer);
  const sp = spatial ? createSpatial(ctx) : null;
  const tones = [];
  const fx = { tone: (name) => { tones.push([name, ctx.currentTime]); return () => tones.push(['cancel', name]); } };
  const voices = createVoices({ ctx, mixer, loader, index, spatial: sp, fx, variation: createVariation(rng(5)) });
  const sources = () => ctx.nodes.filter((n) => n.kind === 'BufferSource');
  const sounding = () => sources().filter((s) => s.started && s.stopped == null);
  return { ctx, mixer, loader, voices, spatial: sp, sources, sounding, tones };
}

const far = (d) => ({ x: 0, y: 0, z: -d });

describe('voice limits and stealing (§7)', () => {
  afterEach(() => { for (const m of live.splice(0)) m.dispose(); FakeAudioContext.reset(); });

  it('a burst of rival hits never sounds more than the bus cap', () => {
    const { ctx, voices, sounding } = rig();
    const cap = VOICE_CAPS.bus['sfx.rival'];
    // 30 rival collisions arrive within half a second (nothing ends meanwhile).
    for (let i = 0; i < 30; i++) {
      ctx.currentTime = i * .015;
      voices.play(i % 2 ? 'kart.bonk.light' : 'kart.wall.light', { local: false, at: far(10 + i) });
    }
    assert.ok(voices.counts().byBus['sfx.rival'] <= cap, JSON.stringify(voices.counts()));
    assert.ok(sounding().length <= cap, `${sounding().length} sources still sounding`);
  });

  it('caps one sound at maxInstances when many cars collide at once', () => {
    const { ctx, voices, sounding } = rig();
    for (let i = 0; i < 12; i++) { ctx.currentTime = i * .03; voices.play('kart.bonk.light', { local: true }); }
    assert.equal(sounding().length, 4);
    assert.equal(voices.counts().oneShots, 4);
  });

  it('the global cap holds across buses, and loops are never counted', () => {
    const { voices } = rig();
    voices.loop('kart.hum');
    for (let i = 0; i < 80; i++) voices.play('kart.skid', { local: true, busPath: ['sfx.player', 'sfx.engine', 'sfx.items', 'sfx.world'][i % 4] });
    const c = voices.counts();
    assert.ok(c.oneShots <= VOICE_CAPS.global, JSON.stringify(c));
    assert.equal(c.loops, 1);
  });

  it('never steals a voice of higher priority: the lower request is dropped', () => {
    const { ctx, voices, sources } = rig();
    for (let i = 0; i < 12; i++) { ctx.currentTime = i * .03; assert.ok(voices.play('boss.boom', { local: true })); }
    assert.equal(voices.play('kart.skid', { local: true }), null);
    assert.ok(sources().every((s) => s.stopped == null), 'nothing was stopped for it');
  });

  it('steals the lowest priority first, then the oldest, and fades it out in 15 ms', () => {
    const { ctx, voices, sources } = rig();
    const hs = [];
    for (let i = 0; i < 12; i++) {
      ctx.currentTime = i * .01;
      hs.push(voices.play('kart.skid', { local: true, priority: i === 7 ? 40 : 60 }));
    }
    ctx.currentTime = .2;
    voices.play('kart.skid', { local: true });
    const src7 = sources()[7];
    assert.ok(src7.stopped != null, 'the low-priority one went first, though newer');
    assert.ok(Math.abs(src7.stopped - (.2 + .015 + .02)) < 1e-9, `stop at ${src7.stopped}`);
    const g7 = [...src7.outputs][0];
    assert.equal(g7.gain.events.at(-1)[0], 'target', 'faded, not cut');
    assert.equal(hs[7].stopping, true);
    voices.play('kart.skid', { local: true });
    assert.ok(sources()[0].stopped != null, 'then the oldest');
  });

  it('stops victims only once the new voice is accepted (admit)', () => {
    const { ctx, voices, sources } = rig();
    voices.play('ui.blip', { local: true });
    ctx.currentTime = .1;
    voices.play('ui.blip', { local: true });
    ctx.currentTime = .2;
    const create = ctx.createBufferSource;
    ctx.createBufferSource = () => { throw new Error('closed'); };
    assert.equal(voices.play('ui.blip', { local: true }), null);
    ctx.createBufferSource = create;
    assert.ok(sources().every((s) => s.stopped == null), 'a sound that never started stole nothing');
    assert.equal(voices.counts().oneShots, 2);
  });

  it('keeps one sound from restarting within its repeat gap (minGapMs, default 25 ms)', () => {
    const { ctx, voices } = rig();
    ctx.currentTime = 1;
    assert.ok(voices.play('kart.bonk.light', { local: true }));
    ctx.currentTime = 1.02;
    assert.equal(voices.play('kart.bonk.light', { local: false, at: far(5) }), null, 'another car, same sound, 20 ms later');
    assert.ok(voices.play('kart.wall.light', { local: true }), 'a different sound is not held back');
    ctx.currentTime = 1.03;
    assert.ok(voices.play('kart.bonk.light', { local: true }));
    assert.ok(voices.play('ui.tick'));
    ctx.currentTime = 1.08;
    assert.equal(voices.play('ui.tick'), null, 'manifest minGapMs 100');
    ctx.currentTime = 1.14;
    assert.ok(voices.play('ui.tick'));
  });

  it('at maxInstances takes a rival instance before refusing a rival request', () => {
    const { ctx, voices, sources } = rig();
    ctx.currentTime = 0;
    voices.play('ui.blip', { local: true });                       // priority 50, oldest
    ctx.currentTime = .1;
    voices.play('ui.blip', { local: false, at: far(20) });         // rival seat: 30
    ctx.currentTime = .2;
    const h = voices.play('ui.blip', { local: false, at: far(20) });
    assert.ok(h, 'not dropped just because the oldest instance outranks it');
    assert.equal(sources()[0].stopped, null, 'the local instance keeps playing');
    assert.ok(sources()[1].stopped != null, 'the older rival instance made room');
  });

  it('ranks steal candidates by priority, then age (AUDIO_SPEC §9)', () => {
    const v = (priority, startedAt) => ({ priority, startedAt });
    assert.ok(stealsBefore(v(10, 5), v(20, 0)));
    assert.ok(stealsBefore(v(10, 0), v(10, 5)));
    assert.ok(!stealsBefore(v(10, 5), v(10, 0)));
  });

  it('decideVoice fills a reused result object, and still returns the old shapes without one', () => {
    const out = { action: '', victim: null, victims: [] };
    const active = [{ id: 'a', bus: 'ui', priority: 10, startedAt: 0 }];
    const req = { id: 'b', bus: 'ui', priority: 20, maxInstances: 4 };
    assert.equal(decideVoice(active, req, { bus: { ui: 1 } }, out), out);
    assert.equal(out.action, 'steal');
    assert.equal(out.victim, active[0]);
    assert.equal(decideVoice([], req, {}, out).action, 'start');
    assert.equal(out.victims.length, 0);
    assert.deepEqual(decideVoice([], req, {}), { action: 'start' });
  });

  it('stopBus and stopAll leave nothing counted', () => {
    const { voices } = rig();
    voices.play('kart.skid', { local: true });
    voices.play('kart.skid', { local: false, at: far(5) });
    voices.stopBus('sfx.rival');
    assert.equal(voices.counts().byBus['sfx.rival'] ?? 0, 0);
    voices.stopAll();
    assert.equal(voices.counts().oneShots, 0);
  });
});

describe('variation (§8)', () => {
  it('never repeats a variant back to back, even as more variants finish loading', () => {
    const variation = createVariation(rng(9));
    let last = null;
    for (const ready of [[1], [1, 2], [1, 2], [1, 2, 3], [1, 2, 3], [2, 3]]) {
      for (let i = 0; i < 40; i++) {
        const v = variation.variant('x', 3, ready);
        assert.ok(ready.includes(v));
        if (ready.length > 1) assert.notEqual(v, last, `repeat ${v} from ${ready}`);
        last = v;
      }
    }
  });

  it('uses the manifest gainJitter when set, and plays exact values with jitter 0', () => {
    const variation = createVariation(rng(4));
    for (let i = 0; i < 200; i++) {
      const g = variation.gainDb({ gainDb: -2, gainJitter: .5 }, 'default');
      assert.ok(g >= -2.5 && g <= -1.5);
    }
    assert.equal(variation.gainDb({ gainDb: -2, gainJitter: 0 }, 'impact'), -2);
    assert.equal(variation.rate({ pitchJitter: 0 }, 'impact'), 1);
  });

  it('plays every variant of a sound through voices, with per-play pitch jitter', () => {
    const { voices, sources, ctx } = rig();
    const seen = new Set();
    const rates = new Set();
    for (let i = 0; i < 9; i++) {
      ctx.currentTime = i;
      voices.play('kart.bonk.light', { local: true });
      const s = sources().at(-1);
      seen.add(s.buffer.v);
      rates.add(s.playbackRate.value);
      assert.ok(s.playbackRate.value >= .94 && s.playbackRate.value <= 1.06);
    }
    assert.deepEqual([...seen].sort(), [1, 2, 3]);
    assert.ok(rates.size > 1);
  });
});

describe('node reuse and cleanup', () => {
  afterEach(() => { for (const m of live.splice(0)) m.dispose(); FakeAudioContext.reset(); });

  it('disconnects every node when a one-shot ends, and the next one-shot reuses its gain node', () => {
    const { ctx, voices, sources } = rig();
    voices.play('kart.skid', { local: true });
    const src = sources()[0];
    const g = [...src.outputs][0];
    src.onended();
    assert.equal(src.outputs.size, 0);
    assert.equal(g.outputs.size, 0);
    assert.equal(voices.counts().oneShots, 0);
    const before = ctx.nodes.length;
    voices.play('kart.skid', { local: true });
    assert.equal(ctx.nodes.length, before + 1, 'only the AudioBufferSourceNode is new');
    assert.equal([...sources().at(-1).outputs][0], g, 'the gain node came back from the pool');
  });

  it('reuses a placed voice\'s panner, and its first placement snaps instead of gliding', () => {
    const { ctx, voices, sources } = rig();
    voices.play('kart.skid', { local: false, at: { x: 100, y: 0, z: 0 } });
    const g = [...sources()[0].outputs][0];
    const panner = [...g.outputs][0];
    assert.equal(panner.kind, 'Panner');
    sources()[0].onended();
    assert.equal(panner.outputs.size, 0, 'off the bus');
    const before = ctx.nodes.length;
    const targets = panner.positionX.events.filter((e) => e[0] === 'target').length;
    voices.play('kart.skid', { local: false, at: { x: -50, y: 0, z: 0 } });
    assert.equal(ctx.nodes.length, before + 1, 'no new gain or panner');
    assert.equal([...[...sources().at(-1).outputs][0].outputs][0], panner);
    assert.equal(panner.positionX.value, -50);
    assert.equal(panner.positionX.events.filter((e) => e[0] === 'target').length, targets, 'snapped, no glide across the track');
  });

  it('a stolen voice frees its nodes when its fade ends, and never touches a reused node afterwards', () => {
    const { voices, sources } = rig();
    const h = voices.play('kart.skid', { local: true });
    h.stop(10);
    const src = sources()[0];
    const g = [...src.outputs][0];
    src.onended();
    voices.play('kart.skid', { local: true });
    const events = g.gain.events.length;
    h.stop(10);
    assert.equal(g.gain.events.length, events, 'a late stop() on an old handle is a no-op');
  });

  it('never throws on junk options, a failing start, or a loop whose buffer arrives into a broken context', () => {
    const { ctx, voices, loader, sources } = rig({ ready: (e) => (e.id === 'hum' ? 0 : e.variants ?? 1) });
    const h = voices.play('kart.skid', { local: true, gainDb: NaN, rate: NaN, when: NaN });
    assert.ok(h);
    assert.ok(Number.isFinite(sources().at(-1).playbackRate.value));
    assert.ok(Number.isFinite([...sources().at(-1).outputs][0].gain.value));
    const loop = voices.loop('kart.hum', { gainDb: NaN, rate: Infinity });
    loop.setGain(NaN); loop.setFilter(NaN); loop.setRate(Infinity);
    const create = ctx.createBufferSource;
    ctx.createBufferSource = () => { throw new Error('closed'); };
    assert.doesNotThrow(() => loader.setReady('hum', 1));
    assert.equal(loop.ready, false);
    assert.equal(voices.play('kart.skid', { local: true }), null);
    assert.equal(voices.counts().oneShots, 1, 'the failed play left nothing behind');
    ctx.createBufferSource = create;
    loop.stop(0);
  });
});

describe('loops', () => {
  afterEach(() => { for (const m of live.splice(0)) m.dispose(); FakeAudioContext.reset(); });

  it('swap() crossfades with equal power: sin in, cos out, constant summed power', () => {
    const { voices } = rig();
    const calls = [];
    const orig = FakeParam.prototype.setValueCurveAtTime;
    FakeParam.prototype.setValueCurveAtTime = function (curve, t, d) { calls.push({ curve: Array.from(curve), t, d }); return orig.call(this, curve, t); };
    try {
      const loop = voices.loop('kart.hum');
      assert.equal(loop.ready, true);
      loop.swap('kart.hum2', .2);
      assert.equal(calls.length, 2, 'one curve out, one in');
      const [out, inn] = calls[0].curve[0] > calls[1].curve[0] ? calls : [calls[1], calls[0]];
      assert.ok(Math.abs(out.d - .2) < 1e-9 && Math.abs(inn.d - .2) < 1e-9);
      assert.ok(Math.abs(out.curve[0] - 1) < 1e-6 && Math.abs(out.curve.at(-1)) < 1e-6);
      assert.ok(Math.abs(inn.curve[0]) < 1e-6 && Math.abs(inn.curve.at(-1) - 1) < 1e-6);
      for (let i = 0; i < out.curve.length; i++) {
        const power = out.curve[i] ** 2 + inn.curve[i] ** 2;
        assert.ok(Math.abs(power - 1) < 1e-5, `power ${power} at ${i}`);
      }
      loop.stop(0);
    } finally {
      FakeParam.prototype.setValueCurveAtTime = orig;
    }
  });

  it('setFilter skips changes under 0.5 % and writes larger ones', () => {
    const { ctx, voices } = rig();
    const loop = voices.loop('kart.hum');
    const writes = () => ctx.nodes.filter((n) => n.kind === 'BiquadFilter')
      .reduce((a, n) => a + n.frequency.events.filter((e) => e[0] === 'target').length, 0);
    const base = writes();
    loop.setFilter(1000);
    assert.equal(writes(), base + 1);
    loop.setFilter(1004);
    assert.equal(writes(), base + 1, '0.4 % change: no write');
    loop.setFilter(1010);
    assert.equal(writes(), base + 2);
    loop.stop(0);
  });

  it('stop() takes a placed loop\'s whole spatial chain off the graph and frees its HRTF slot', async () => {
    const { voices, spatial } = rig();
    const released = [];
    const rel = spatial.releasePanner;
    spatial.releasePanner = (node) => { released.push(node); return rel(node); };
    const loop = voices.loop('kart.hum', { local: false, preset: 'engine', at: { x: 5, y: 0, z: 0 } });
    const place = loop.panner;
    assert.ok(place && place.input !== place.output, 'the engine preset is panner → lowpass');
    spatial.setHrtf(place, true);
    loop.stop(0);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(place.input.outputs.size, 0, 'panner → filter link cut');
    assert.equal(place.output.outputs.size, 0, 'off the bus');
    assert.deepEqual(released, [place]);
    assert.equal(spatial.hrtfCount, 0);
  });

  it('a pooled one-shot panner gives back its HRTF slot and returns to equal-power', () => {
    const { voices, spatial, sources } = rig();
    const h = voices.play('kart.skid', { local: false, at: { x: 3, y: 0, z: 0 } });
    const chain = h.place;
    assert.equal(spatial.setHrtf(chain, true), true);
    assert.equal(spatial.hrtfCount, 1);
    sources()[0].onended();
    assert.equal(spatial.hrtfCount, 0);
    assert.equal(chain.panner.panningModel, 'equalpower');
  });
});

describe('legacy tone fallback timing', () => {
  afterEach(() => { for (const m of live.splice(0)) m.dispose(); FakeAudioContext.reset(); });

  it('honours `when`: a stinger with no file plays its legacy tone on time, and stop() first cancels it', async () => {
    const { voices, tones } = rig();
    const h = voices.play('race.sting', { when: .06 });
    assert.equal(h.startedAt, .06);
    assert.deepEqual(tones, [], 'not at once');
    await new Promise((r) => setTimeout(r, 120));
    assert.deepEqual(tones.map((t) => t[0]), ['final']);
    const late = voices.play('race.sting', { when: 1 });
    late.stop();
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(tones.map((t) => t[0]), ['final'], 'cancelled before it sounded');
    voices.play('race.sting');
    assert.equal(tones.at(-1)[0], 'final', 'no `when`: at once');
  });
});
