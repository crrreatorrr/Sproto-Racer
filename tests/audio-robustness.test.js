// Robustness of the event path and the loader: aborted and failed fetches, a closed context,
// the rollback gate's diff detectors, race-sfx's voice budget for many cars and its
// allocation-free loops, and the legacy synth staying on the mixer's context.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { createEventGate } from '../src/audio/event-gate.js';
import { createLoader } from '../src/audio/loader.js';
import { indexManifest } from '../src/audio/manifest.js';
import { createRaceSfx } from '../src/audio/race-sfx.js';
import { FakeAudioContext, settle } from './audio-fake-context.js';

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const manifest = read('../src/audio/sound_manifest.json');
const assetIndex = read('../src/audio/asset-index.json');
const byTrigger = new Map();
for (const entry of manifest.sounds) for (const t of entry.triggers ?? []) byTrigger.set(t, entry);

function quietConsole(fn) {
  return async () => {
    const errors = [];
    const original = console.error;
    console.error = (...a) => errors.push(a);
    try { await fn(); } finally { console.error = original; }
    assert.deepEqual(errors, [], 'no console.error');
  };
}

// ---------------------------------------------------------------------------------------------
describe('loader robustness', () => {
  function rig({ fetchImpl, ctx = new FakeAudioContext() } = {}) {
    const index = indexManifest(manifest, assetIndex);
    const loader = createLoader({ ctx, index, codec: 'ogg', fetchImpl, urlOf: (f) => '/' + f });
    return { ctx, loader };
  }
  const id = 'eng_kart_idle';

  it('aborts an in-flight fetch when its scope is released and keeps no buffer', quietConsole(async () => {
    const signals = [];
    let answer;
    const fetchImpl = (url, init) => {
      signals.push(init?.signal);
      return new Promise((resolve, reject) => {
        answer = () => resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
        init?.signal?.addEventListener?.('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    };
    const { loader } = rig({ fetchImpl });
    loader.want([id], 'race');
    assert.equal(loader.status(id), 'loading');
    loader.release('race');
    assert.equal(signals[0].aborted, true, 'the request was aborted');
    answer();
    await settle();
    assert.equal(loader.buffer(id), null);
    assert.equal(loader.status(id), 'idle', 'idle again, so the next race asks for it afresh');
  }));

  it('does not retry a file that failed, however often its scope comes back (no retry storm)', quietConsole(async () => {
    const calls = [];
    const fetchImpl = async (url) => { calls.push(url); return { ok: false, status: 404 }; };
    const { loader } = rig({ fetchImpl });
    loader.want([id], 'race');
    await settle();
    assert.equal(loader.status(id), 'failed');
    const first = calls.length;
    assert.ok(first >= 1 && first <= 2, 'one file, plus at most one other codec');
    for (let i = 0; i < 5; i++) {
      loader.release('race');
      loader.want([id], 'race');
      loader.request('race');
      await settle();
    }
    assert.equal(calls.filter((u) => u.includes(id)).length, first, 'never fetched again');
    assert.equal(loader.codec, 'ogg', 'an http error is not a codec problem');
  }));

  it('fetches nothing for a context the browser closed', quietConsole(async () => {
    const calls = [];
    const fetchImpl = async (url) => { calls.push(url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; };
    const ctx = new FakeAudioContext();
    ctx.state = 'closed';
    const { loader } = rig({ fetchImpl, ctx });
    loader.request('boot');
    loader.request('race');
    await settle();
    assert.deepEqual(calls, []);
  }));

  it('does not switch codec because a closed context refused to decode', quietConsole(async () => {
    const ctx = new FakeAudioContext();
    const fetchImpl = async () => {
      ctx.state = 'closed'; // closed while the bytes were on their way
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    };
    ctx.decodeFails = () => true;
    const { loader } = rig({ fetchImpl, ctx });
    loader.want([id], 'race');
    await settle();
    assert.equal(loader.codec, 'ogg');
    assert.notEqual(loader.status(id), 'failed', 'not marked failed: it never got a fair try');
  }));

  it('a waiter that throws never throws into the caller', async () => {
    const fetchImpl = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    const { loader } = rig({ fetchImpl });
    loader.want([id], 'race');
    await settle();
    assert.equal(loader.status(id), 'ready');
    assert.doesNotThrow(() => loader.onReady(id, () => { throw new Error('waiter bug'); }));
  });
});

// ---------------------------------------------------------------------------------------------
describe('event gate diff detectors', () => {
  it('fire once per edge offline, need two ticks online, and re-arm when the condition drops', () => {
    const gate = createEventGate();
    assert.equal(gate.confirmDiff('a', true, 1), true);
    assert.equal(gate.confirmDiff('a', true, 2), false, 'once per edge');
    assert.equal(gate.confirmDiff('a', false, 3), false);
    assert.equal(gate.confirmDiff('a', true, 4), true, 're-armed');
    assert.equal(gate.confirmDiff('b', true, 10, true), false, 'online: first tick only');
    assert.equal(gate.confirmDiff('b', true, 10, true), false, 'same tick again');
    assert.equal(gate.confirmDiff('b', true, 11, true), true, 'held to a later tick');
    assert.equal(gate.confirmDiff('c', true, 20, true), false);
    assert.equal(gate.confirmDiff('c', false, 21, true), false, 'a rollback took it back');
    assert.equal(gate.confirmDiff('c', true, 22, true), false, 'a new edge starts over');
    gate.resetDiffs();
    assert.equal(gate.confirmDiff('a', true, 30), true, 'resetDiffs forgets fired edges');
  });

  it('cancel stops every handle of an event once, and an event that started nothing costs nothing', () => {
    const gate = createEventGate();
    const ev = { type: 'pickup' };
    let stops = 0;
    gate.remember(ev, { stop: () => stops++ }, 1);
    gate.remember(ev, { stop: () => { stops++; throw new Error('already ended'); } }, 1);
    assert.equal(gate.cancel({ type: 'cancel', event: ev }, 1.1), 1, 'counts the stops that worked');
    assert.equal(gate.cancel({ type: 'cancel', event: ev }, 1.2), 0, 'stops once');
    assert.equal(stops, 2);
    const silent = { type: 'bump' };
    gate.remember(silent, null, 1);
    assert.equal(gate.accept(silent, 0), false, 'remembered: never plays');
    assert.equal(gate.cancel(silent, 1.1), 0);
  });
});

// ---------------------------------------------------------------------------------------------
describe('race sfx under load', () => {
  function fakeCore() {
    const core = {
      time: 1, played: [], loopCalls: [], loops: new Map(), ducks: 0,
      manifest: { byTrigger },
      now: () => core.time,
      play(trigger, opts) {
        // Copy what voices.js reads at call time: a scratch `at` may be reused afterwards.
        const h = { trigger, opts: { ...opts, at: opts.at ? { ...opts.at } : null }, stopped: 0, stop() { h.stopped++; } };
        core.played.push(h);
        return h;
      },
      loop(trigger, opts) {
        const h = { trigger, opts: { ...opts, at: opts.at ? { ...opts.at } : null }, positions: 0, stopped: false, setGain() {}, setPosition(x, y, z) { h.positions++; h.at = { x, y, z }; }, stop() { h.stopped = true; } };
        core.loopCalls.push(h);
        return h;
      },
      duckIds: [],
      mixer: { duck: (id) => { core.ducks++; core.duckIds.push(id); } },
      spatial: { distanceTo: (x, y, z) => Math.hypot(x, z) },
    };
    return core;
  }
  const kart = (s = 0, x = 0) => ({ s, x, y: 0, vy: 0, speed: 30, grounded: true, flying: false, stunRemaining: 0, rescues: 0, wallCooldown: 0, suspensionVelocity: 0 });
  function rig({ seats = 2, mode = 'race' } = {}) {
    const core = fakeCore();
    const sfx = createRaceSfx(core);
    const actors = Array.from({ length: seats }, (_, id) => ({ id, kart: kart(id * 2), boost: { tier: 0, ignition: 0, feedbackTime: 0 }, noticeTime: 0, shield: 0, draft: 0 }));
    const track = { id: 'track01', length: 1000, sampleInto: (s, x, out) => { out.position = { x: s, y: 0, z: x }; return out; } };
    const objects = [];
    const frame = { tick: 100, elapsed: 5, countdown: 0, done: false, mode, online: false, localSeat: 0, actors, local: actors[0],
      view: { lap: 1, laps: 3, position: 4, split: null }, models: null, track, radio: '', battleSeat: -1 };
    sfx.race({ runner: { localSeat: 0, world: { play: { objects } } }, track, mode });
    sfx.update(frame);
    const step = (ticks = 1, dt = 1 / 60) => { frame.tick += ticks; frame.elapsed += ticks / 60; core.time += dt; };
    const names = () => core.played.map((h) => h.trigger);
    return { core, sfx, frame, actors, objects, step, names };
  }

  it('a rival bump that is the other half of the local contact is not played twice', () => {
    const { sfx, frame, actors, names, core } = rig({ seats: 3 });
    actors[1].kart.s = 3;           // touching the player
    actors[2].kart.s = 25;          // a separate bump down the road
    sfx.events([{ type: 'bump', seat: 1, tick: 100 }, { type: 'bump', seat: 0, tick: 100 }, { type: 'bump', seat: 2, tick: 100 }], frame);
    assert.deepEqual(names(), ['kart.bonk.light', 'kart.bonk.light']);
    assert.equal(core.played[0].opts.local, true, 'the local thud');
    assert.deepEqual([core.played[1].opts.local, core.played[1].opts.at?.x], [false, 25], 'the far rival, placed where it is');
  });

  it('many rivals bumping in one frame are rate-limited per car and stay placed in 3D', () => {
    const { sfx, frame, names, core, step } = rig({ seats: 8 });
    for (let round = 0; round < 3; round++) {
      const list = [];
      for (let seat = 1; seat < 8; seat++) list.push({ type: 'bump', seat, tick: frame.tick }, { type: 'bump', seat, tick: frame.tick });
      sfx.events(list, frame);
      step(1, 1 / 60);
    }
    assert.equal(names().length, 7, 'one per car inside the 120 ms impact window, not 42');
    assert.ok(core.played.every((h) => h.opts.local === false && h.opts.at), 'every rival one-shot is spatial');
  });

  it('dips the music under countdown beeps, GO and the lap chime (mixer table ducks)', () => {
    const { sfx, frame, core, step } = rig();
    sfx.events([{ type: 'tone', name: 'count', tick: 100 }], frame);
    step(30); sfx.events([{ type: 'tone', name: 'go', tick: 130 }], frame);
    assert.equal(core.duckIds.filter((id) => id === 'countdown').length, 2);
    step(60, 1); frame.view.lap = 2; sfx.update(frame);
    assert.ok(core.duckIds.includes('lap_sting'));
  });

  it('stings each held position change once, ignores flicker, and stays quiet outside Quick Race', () => {
    const { sfx, frame, names, step, core } = rig();
    const hold = (pos, frames, dt) => { frame.view.position = pos; for (let i = 0; i < frames; i++) { step(1, dt); sfx.update(frame); } };
    hold(3, 5, 0.01);              // 50 ms: a flicker
    hold(4, 5, 0.01);
    assert.deepEqual(names(), []);
    hold(3, 40, 0.02);             // held .8 s
    hold(3, 40, 0.02);
    assert.deepEqual(names(), ['race.position.gain']);
    hold(5, 40, 0.02);
    assert.deepEqual(names(), ['race.position.gain', 'race.position.lose']);
    // Music dips briefly under each sting.
    assert.equal(core.duckIds.filter((id) => id === 'position').length, 2);
    const trial = rig({ mode: 'trial' });
    trial.frame.view.position = 1;
    for (let i = 0; i < 60; i++) { trial.step(1, 0.02); trial.sfx.update(trial.frame); }
    assert.deepEqual(trial.names(), []);
  });

  it('loops the nearest three live objects, starts each loop once and moves it every frame', () => {
    const { sfx, frame, objects, core, step } = rig();
    const ball = (id, s) => ({ id, type: 'ball', s, x: 0, height: 1, life: 5 });
    objects.push(ball(1, 10), ball(2, 20), ball(3, 30), ball(4, 50), ball(5, 200));
    for (let i = 0; i < 30; i++) { step(1, 1 / 60); sfx.update(frame); }
    const live = () => core.loopCalls.filter((h) => !h.stopped);
    assert.equal(core.loopCalls.length, 3, 'three loops, each started once');
    assert.deepEqual(live().map((h) => h.opts.at.x).sort((a, b) => a - b), [10, 20, 30]);
    assert.ok(live().every((h) => h.positions >= 20), 'positions follow the objects every frame');
    objects[0].s = 12;
    step(1, 1 / 60); sfx.update(frame);
    assert.equal(live().find((h) => h.trigger === 'item.ball.loop' && h.at?.x === 12) != null, true, 'moved to the object');
    // The nearest dies: its loop stops and the fourth object takes the slot at the next scan.
    objects[0].life = 0;
    for (let i = 0; i < 10; i++) { step(1, 1 / 60); sfx.update(frame); }
    assert.equal(core.loopCalls[0].stopped, true);
    assert.deepEqual(live().map((h) => h.opts.at.x).sort((a, b) => a - b), [20, 30, 50]);
    // Leaving the race stops everything.
    sfx.menu();
    assert.equal(live().length, 0);
  });

  it('plays the team radio on the voice bus and ducks the music with the voice duck while a line is up', () => {
    const { sfx, frame, core, step, names } = rig();
    frame.radio = 'BOX THIS LAP';
    for (let i = 0; i < 3; i++) { step(1, 1 / 60); sfx.update(frame); }
    frame.radio = '';
    step(1, 1 / 60); sfx.update(frame);
    assert.deepEqual(names(), ['ui.radio.open', 'ui.radio.close']);
    assert.ok(core.played.every((h) => h.opts.busPath === 'voice'));
    assert.deepEqual([...new Set(core.duckIds)], ['voice']);
    assert.equal(core.duckIds.length, 3, 'held while the line is up, released after');
  });

  it('starts a held state loop once, not every frame', () => {
    const { sfx, frame, actors, core, step } = rig();
    actors[0].shield = 3;
    actors[0].draft = 0.6;
    actors[0].incoming = 'RELAY ROCKET INCOMING';
    for (let i = 0; i < 20; i++) { step(1, 1 / 60); sfx.update(frame); }
    const started = core.loopCalls.map((h) => h.trigger).sort();
    assert.deepEqual(started, ['item.incoming.rocket', 'item.shield.loop', 'kart.slipstream.loop']);
  });
});

// ---------------------------------------------------------------------------------------------
describe('legacy synth (race-fx) stays on the mixer', () => {
  async function makeFx() {
    const THREE = await import('three');
    const { createRaceFX } = await import('../src/race-fx.js');
    return createRaceFX(new THREE.Scene(), null);
  }

  it('makes no context of its own, even when unlocked before the runtime attaches it', async () => {
    FakeAudioContext.reset();
    const saved = globalThis.AudioContext;
    globalThis.AudioContext = FakeAudioContext;
    try {
      const fx = await makeFx();
      fx.unlock();
      fx.mute(false);
      assert.equal(fx.tone('click'), undefined);
      fx.pause();
      assert.equal(FakeAudioContext.instances.length, 0);
    } finally {
      globalThis.AudioContext = saved;
      FakeAudioContext.reset();
    }
  });

  it('moves to a new context when re-attached (hot reload), and goes quiet when detached', async () => {
    FakeAudioContext.reset();
    const fx = await makeFx();
    const a = new FakeAudioContext();
    a.state = 'running';
    fx.attach(a, a.createGain());
    fx.unlock();
    assert.equal(typeof fx.tone('click'), 'function');
    a.state = 'closed';
    const b = new FakeAudioContext();
    b.state = 'running';
    const dest = b.createGain();
    fx.attach(b, dest);
    fx.unlock();
    assert.ok(b.nodes.some((n) => n.kind === 'Gain' && n.outputs.has(dest)), 'the synth master now feeds the new input');
    const before = b.nodes.filter((n) => n.kind === 'Oscillator').length;
    assert.equal(typeof fx.tone('go'), 'function');
    assert.equal(b.nodes.filter((n) => n.kind === 'Oscillator').length, before + 1, 'tones play on the new context');
    assert.ok(a.nodes.filter((n) => n.kind === 'Oscillator').every((n) => n.stopped != null), 'the old drones were stopped');
    fx.attach(null);
    fx.unlock();
    assert.equal(fx.tone('go'), undefined, 'detached: silent');
    FakeAudioContext.reset();
  });
});
