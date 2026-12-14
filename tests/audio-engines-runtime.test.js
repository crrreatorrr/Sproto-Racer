// WP2 runtime systems (engines, wind, tyres) driven by a fake Web Audio graph and a fake core.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {createEngineSystem, engineLoadIds} from '../src/audio/engines.js';
import {createWindSystem, groundWind, skyWind} from '../src/audio/wind.js';
import {createTyreSystem, rollDb, rollTrigger} from '../src/audio/tyres.js';
import {createKart} from '../src/driving.js';
import {createBoost} from '../src/boost.js';

function param(value = 0) {
  return {
    value, writes: 0,
    setTargetAtTime(v) { this.value = v; this.writes++; },
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  };
}

function fakeContext() {
  const made = {sources: [], oscillators: [], panners: []};
  const node = extra => ({connect() {}, disconnect() {}, ...extra});
  const ctx = {
    currentTime: 0, made,
    createGain: () => node({gain: param(1)}),
    createBiquadFilter: () => node({type: 'lowpass', frequency: param(350), Q: param(1)}),
    createOscillator: () => { const o = node({type: 'sine', frequency: param(440), started: false, start() { this.started = true; }, stop() {}}); made.oscillators.push(o); return o; },
    createBufferSource: () => { const s = node({buffer: null, loop: false, playbackRate: param(1), started: false, start() { this.started = true; }, stop() { this.stopped = true; }}); made.sources.push(s); return s; },
    createPanner: () => { const p = node({positionX: param(), positionY: param(), positionZ: param(), refDistance: 1}); made.panners.push(p); return p; },
  };
  return ctx;
}

function fakeCore({ready = [], online = false} = {}) {
  const ctx = fakeContext();
  const readySet = new Set(ready);
  const calls = {synth: [], loops: [], plays: [], panners: 0};
  const core = {
    ctx, lowPower: false,
    mixer: {input: () => ({connect() {}, disconnect() {}})},
    loader: {
      status: id => (readySet.has(id) ? 'ready' : 'missing'),
      buffer: id => (readySet.has(id) ? {duration: 5.96} : null),
    },
    spatial: {
      listener: {x: 0, y: 0, z: 0},
      panner(preset) { calls.panners++; const p = ctx.createPanner(); return {input: p, output: p, panner: p, cfg: {refDistance: 8}, preset}; },
      place() {},
      dopplerRate: () => 1,
      distanceTo(x, y, z) { return Math.hypot(x - this.listener.x, y - this.listener.y, z - this.listener.z); },
    },
    fx: {setSynth: flags => calls.synth.push(flags)},
    loop(trigger, opts) {
      const h = {trigger, opts, gain: opts?.gainDb ?? 0, rate: 1, swaps: [], stopped: false,
        setGain(db) { this.gain = db; }, setRate(r) { this.rate = r; }, setFilter(hz) { this.hz = hz; },
        setPosition() {}, swap(t) { this.swaps.push(t); this.trigger = t; }, stop() { this.stopped = true; }};
      calls.loops.push(h);
      return h;
    },
    play(trigger, opts) { calls.plays.push({trigger, opts}); return null; },
    readySet, online,
  };
  return {core, calls, ctx};
}

function actor(id, car = 'apex', extra = {}) {
  const kart = {...createKart({id: car, speed: 1}), ...extra.kart};
  return {id, car, kart, boost: {...createBoost(), ...extra.boost}, finish: null};
}

function frameFor(actors, extra = {}) {
  const models = {};
  actors.forEach((a, i) => { models[a.id] = {position: {x: extra.positions?.[i] ?? i * 10, y: 0, z: 0}}; });
  return {
    dt: 1 / 60, now: 0, tick: 0, elapsed: 1, countdown: 0, done: false, mode: 'race', online: false,
    localSeat: 0, actors, local: actors[0], prevKart: seat => actors[seat]?.kart,
    controls: {throttle: 1, brake: 0}, models, camera: {position: {x: 0, y: 0, z: 0}}, battleSeat: -1, paused: false,
    ...extra,
  };
}

const run = (system, frame, n = 1) => { for (let i = 0; i < n; i++) { system.update(frame); frame.tick++; } };

describe('engine system', () => {
  it('keeps the legacy drone until two kart layers are decoded, then hands over', () => {
    const {core, calls, ctx} = fakeCore();
    const engines = createEngineSystem(core);
    engines.race({});
    const a = [actor(0, 'apex', {kart: {speed: 30}})];
    run(engines, frameFor(a), 5);
    assert.deepEqual(calls.synth, [{engine: true}]);
    assert.equal(ctx.made.sources.length, 0);
    core.readySet.add('eng_kart_low');
    run(engines, frameFor(a), 5);
    assert.deepEqual(calls.synth, [{engine: true}]);
    core.readySet.add('eng_kart_mid');
    run(engines, frameFor(a), 5);
    assert.deepEqual(calls.synth.at(-1), {engine: false});
    assert.ok(ctx.made.sources.length >= 1 && ctx.made.sources.every(s => s.loop && s.started));
    engines.dispose();
    assert.deepEqual(calls.synth.at(-1), {engine: true});
  });

  it('starts the limiter oscillator on a held over-rev in the countdown', () => {
    const {core, ctx} = fakeCore({ready: ['eng_kart_idle', 'eng_kart_low', 'eng_kart_mid', 'eng_kart_high']});
    const engines = createEngineSystem(core);
    engines.race({});
    const a = [actor(0, 'apex', {boost: {rev: 1, revThrottle: 1}})];
    run(engines, frameFor(a, {countdown: 2}), 3);
    assert.equal(ctx.made.oscillators.filter(o => o.type === 'square' && o.started).length, 1);
  });

  it('voices the four nearest rivals in range, with hysteresis', () => {
    const {core, calls} = fakeCore({ready: ['eng_kart_idle', 'eng_kart_low', 'eng_kart_mid', 'eng_kart_high']});
    const engines = createEngineSystem(core);
    engines.race({});
    const a = [0, 1, 2, 3, 4, 5].map(i => actor(i));
    const positions = [0, 10, 20, 30, 40, 200];
    run(engines, frameFor(a, {positions}), 2);
    assert.deepEqual(engines.debug().rivals.map(r => r.seat).sort(), [1, 2, 3, 4]);
    assert.equal(calls.panners, 4);
    // Seat 5 comes to 34.5 m: not 15 % closer than seat 4 at 40 m, so nothing changes.
    positions[5] = 34.5;
    run(engines, frameFor(a, {positions}), 12);
    assert.deepEqual(engines.debug().rivals.map(r => r.seat).sort(), [1, 2, 3, 4]);
    positions[5] = 30;
    run(engines, frameFor(a, {positions}), 12);
    assert.deepEqual(engines.debug().rivals.map(r => r.seat).sort(), [1, 2, 3, 5]);
    // Out of range: dropped.
    positions[1] = 500;
    run(engines, frameFor(a, {positions}), 12);
    assert.ok(!engines.debug().rivals.some(r => r.seat === 1));
  });

  it('plays the reverse whine on the engine bus and loads the player car first', () => {
    const {core, ctx} = fakeCore();
    const engines = createEngineSystem(core);
    engines.race({});
    const a = [actor(0, 'ironhide', {kart: {speed: 0, reverseSpeed: 4}})];
    run(engines, frameFor(a, {controls: {throttle: 0, brake: 1}}), 3);
    assert.ok(ctx.made.oscillators.some(o => o.type === 'triangle' && o.started && o.frequency.value > 600));
    assert.deepEqual(engineLoadIds('saucer', ['apex', 'apex']).slice(0, 4),
      ['eng_electric_low', 'eng_electric_mid', 'eng_electric_high', 'eng_hover_cushion']);
  });

  it('runs the flame loop while boosting', () => {
    const {core, calls} = fakeCore({ready: ['eng_kart_idle', 'eng_kart_low']});
    const engines = createEngineSystem(core);
    engines.race({});
    const a = [actor(0, 'apex', {kart: {speed: 60}, boost: {tier: 2, ignition: 1}})];
    run(engines, frameFor(a), 2);
    const flame = calls.loops.find(h => h.trigger === 'kart.boost.loop');
    assert.ok(flame);
    assert.equal(flame.opts.busPath, 'sfx.engine');
    assert.ok(flame.gain > -10);
  });
});

describe('wind system', () => {
  it('scales the ground wind with speed and hands the flight wind over when decoded', () => {
    assert.ok(groundWind(0).db <= -40 + 1e-9);
    assert.ok(Math.abs(groundWind(1.4).db - -6) < 1e-9);
    assert.ok(Math.abs(groundWind(1.4, {flight: 1}).db - -12) < 1e-9);
    assert.ok(Math.abs(skyWind(125, 3).db - -2) < 1e-9 && Math.abs(skyWind(125, 3).rate - 1.15) < 1e-9);
    const {core, calls} = fakeCore();
    const wind = createWindSystem(core);
    wind.race({});
    const a = [actor(0, 'apex', {kart: {speed: 70}})];
    run(wind, frameFor(a), 2);
    assert.deepEqual(calls.synth, [{wind: true}]);
    core.readySet.add('wind_sky_stream');
    run(wind, frameFor(a), 2);
    assert.deepEqual(calls.synth.at(-1), {wind: false});
    const ground = calls.loops.find(h => h.trigger === 'kart.wind.speed');
    const sky = calls.loops.find(h => h.trigger === 'sky.wind');
    assert.ok(ground.gain > -40 && sky.gain <= -80);
    a[0].kart.flying = true; a[0].kart.speed = 120;
    run(wind, frameFor(a), 40);
    assert.ok(sky.gain > -14);
  });
});

describe('tyre system', () => {
  const track = {
    id: 'track01',
    sampleInto(s, x, out) { out.section = Math.floor(s / 100) % 12; out.width = 16; return out; },
    distanceToIce: () => Infinity,
    wetAt: (s) => (s >= 1000 && s < 1100 ? .8 : 0),
  };

  it('rolls on the circuit surface and swaps loops on a change', () => {
    assert.equal(rollTrigger('concrete'), 'kart.surface.concrete');
    assert.equal(rollTrigger('gravel', {offroad: true}), 'kart.offroad');
    assert.equal(rollTrigger('asphalt', {hover: true}), null);
    assert.equal(rollTrigger('wet', {hover: true}), 'kart.surface.wet');
    assert.ok(rollDb(45) > rollDb(2));
    const {core, calls} = fakeCore();
    const tyres = createTyreSystem(core);
    tyres.race({track});
    const a = [actor(0, 'apex', {kart: {speed: 30, s: 50}})];
    run(tyres, frameFor(a, {track}), 3);
    const roll = calls.loops.find(h => h.trigger === 'kart.surface.concrete');
    assert.ok(roll && roll.gain > -30);
    a[0].kart.s = 250;   // sector 2: the drum floor
    run(tyres, frameFor(a, {track}), 8);
    assert.deepEqual(roll.swaps, ['kart.surface.metal']);
  });

  it('chirps once per slide and splashes on entering a puddle', () => {
    const {core, calls} = fakeCore();
    const tyres = createTyreSystem(core);
    tyres.race({track});
    const a = [actor(0, 'apex', {kart: {speed: 30, s: 950}})];
    run(tyres, frameFor(a, {track}), 2);
    a[0].kart.sliding = true; a[0].kart.slideId = 1;
    run(tyres, frameFor(a, {track}), 5);
    assert.equal(calls.plays.filter(p => p.trigger === 'kart.drift.start').length, 1);
    assert.ok(calls.loops.some(h => h.trigger === 'kart.drift.loop' && Math.abs(h.gain - -21) < 1e-9 && h.rate > 1.07));
    a[0].kart.s = 1010;
    run(tyres, frameFor(a, {track}), 8);
    assert.equal(calls.plays.filter(p => p.trigger === 'kart.splash').length, 1);
  });

  it('online, waits for a slide to hold two ticks and drops one that is taken back', () => {
    const {core, calls} = fakeCore();
    const tyres = createTyreSystem(core);
    tyres.race({track});
    const a = [actor(0, 'apex', {kart: {speed: 30, s: 50}})];
    const frame = frameFor(a, {track, online: true});
    run(tyres, frame, 2);
    a[0].kart.sliding = true; a[0].kart.slideId = 1;
    run(tyres, frame, 1);
    a[0].kart.sliding = false;
    run(tyres, frame, 3);
    assert.equal(calls.plays.filter(p => p.trigger === 'kart.drift.start').length, 0);
    a[0].kart.sliding = true; a[0].kart.slideId = 2;
    run(tyres, frame, 1);
    assert.equal(calls.plays.length, 0);
    run(tyres, frame, 2);
    assert.equal(calls.plays.filter(p => p.trigger === 'kart.drift.start').length, 1);
  });

  it('scrapes along a wall only while contacts keep re-arming', () => {
    const {core, calls} = fakeCore();
    const tyres = createTyreSystem(core);
    tyres.race({track});
    const a = [actor(0, 'apex', {kart: {speed: 30, s: 50}})];
    const frame = frameFor(a, {track});
    a[0].kart.wallCooldown = .3;
    run(tyres, frame, 1);
    assert.ok(!calls.loops.some(h => h.trigger === 'kart.wall.scrape'));
    a[0].kart.wallCooldown = .25;
    run(tyres, frame, 1);
    a[0].kart.wallCooldown = .3;
    run(tyres, frame, 1);
    const scrape = calls.loops.find(h => h.trigger === 'kart.wall.scrape');
    assert.ok(scrape && scrape.gain > -10);
  });
});
