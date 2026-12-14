// Engine voices on the fake Web Audio graph (tests/audio-fake-context.js) with the real spatial module:
// the layer crossfade as written to AudioParams, write skipping, rival selection and fades, battle focus,
// Doppler while paused, the reverse whine's life, and the synth hand-off when files are missing.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {FakeAudioContext} from './audio-fake-context.js';
import {createSpatial} from '../src/audio/spatial.js';
import {
  createEngineSystem, RIVAL_FADE, RIVAL_RANGE, RIVAL_RANGE_OUT,
} from '../src/audio/engines.js';
import {compDb} from '../src/audio/engine-families.js';
import {createEngineModel} from '../src/audio/engine-model.js';
import {createKart} from '../src/driving.js';
import {createBoost} from '../src/boost.js';

const KART = ['eng_kart_idle', 'eng_kart_low', 'eng_kart_mid', 'eng_kart_high'];
const dbToGain = db => Math.pow(10, db / 20);

function rig({ready = KART, lowPower = false, fx} = {}) {
  const ctx = new FakeAudioContext();
  ctx.state = 'running';
  const spatial = createSpatial(ctx, {lowPower});
  const readySet = new Set(ready);
  const buses = {};
  const synth = [];
  const core = {
    ctx, lowPower, spatial,
    mixer: {input: path => (buses[path] ??= ctx.createGain())},
    loader: {
      status: id => (readySet.has(id) ? 'ready' : 'missing'),
      buffer: id => (readySet.has(id) ? {duration: 5.96, id} : null),
    },
    fx: fx === undefined ? {setSynth: flags => synth.push(flags)} : fx,
    loop: () => ({setGain() {}, setRate() {}, setFilter() {}, setPosition() {}, swap() {}, stop() {}}),
    play: () => null,
  };
  const engines = createEngineSystem(core);
  engines.race({});
  return {ctx, core, engines, spatial, readySet, buses, synth};
}

function actor(id, car = 'apex', kart = {}, boost = {}) {
  return {id, car, kart: {...createKart({id: car, speed: 1}), ...kart}, boost: {...createBoost(), ...boost}, finish: null};
}

function frame(actors, positions, extra = {}) {
  const models = {};
  actors.forEach((a, i) => { models[a.id] = {position: {x: positions[i] ?? 0, y: 0, z: 0}}; });
  return {
    dt: 1 / 60, tick: 0, elapsed: 1, countdown: 0, done: false, online: false, localSeat: 0,
    actors, local: actors[0], prevKart: seat => actors[seat]?.kart, controls: {throttle: 1, brake: 0},
    models, camera: {position: {x: 0, y: 0, z: 0}, quaternion: {x: 0, y: 0, z: 0, w: 1}}, battleSeat: -1, paused: false,
    ...extra,
  };
}

function step(r, f, n = 1) {
  for (let i = 0; i < n; i++) {
    r.spatial.updateListener(f.camera);
    r.engines.update(f);
    f.tick++; f.elapsed += f.dt; r.ctx.currentTime += f.dt;
  }
}

// Layer gain nodes: Gain nodes fed by a looping buffer source.
function layerNodes(ctx) {
  return ctx.nodes.filter(n => n.kind === 'BufferSource' && n.loop && n.stopped == null)
    .map(src => ({src, gain: [...src.outputs][0]}));
}

describe('engine voice graph', () => {
  it('writes an equal-power crossfade and per-layer pitch to the layer params', () => {
    const r = rig();
    const a = [actor(0, 'apex', {speed: 30})];
    step(r, frame(a, [0]), 120);
    const model = createEngineModel('kart');
    let out;
    for (let i = 0; i < 120; i++) out = model.step({speed: 30, cruise: 55, u: 30 / 55, load: 1, loadTau: .06}, 1 / 60);
    const live = out.layers.filter(l => l.gain > 1e-3);
    assert.equal(live.length, 2, 'two bracketing layers');
    let power = 0;
    for (const l of live) {
      const node = layerNodes(r.ctx).find(n => n.src.buffer.id === l.id);
      assert.ok(node, l.id);
      const g = node.gain.gain.value / dbToGain(compDb(l.id));
      power += g * g;
      assert.ok(Math.abs(node.src.playbackRate.value - l.rate) < .01, `${l.id} rate ${node.src.playbackRate.value} vs ${l.rate}`);
    }
    assert.ok(Math.abs(power - 1) < .02, `power ${power}`);
  });

  it('stops writing params once the engine is steady', () => {
    const r = rig();
    const a = [actor(0, 'apex', {speed: 30})];
    const f = frame(a, [0]);
    step(r, f, 180);
    const before = r.ctx.nodes.reduce((n, node) => n + (node.gain?.events?.length ?? 0) + (node.playbackRate?.events?.length ?? 0), 0);
    step(r, f, 60);
    const after = r.ctx.nodes.reduce((n, node) => n + (node.gain?.events?.length ?? 0) + (node.playbackRate?.events?.length ?? 0), 0);
    assert.equal(after, before, 'no writes while nothing changes');
  });

  it('smooths every layer write with a time constant (no zipper)', () => {
    const r = rig();
    const a = [actor(0, 'apex', {speed: 10})];
    const f = frame(a, [0]);
    for (let i = 0; i < 90; i++) { a[0].kart.speed = 10 + i * .6; step(r, f); }
    for (const {src, gain} of layerNodes(r.ctx)) {
      for (const p of [gain.gain, src.playbackRate]) {
        for (const e of p.events) assert.ok(e[0] === 'target' && e[3] >= .02, `event ${e}`);
      }
    }
  });
});

describe('rival voices', () => {
  it('keeps a voiced rival out to RIVAL_RANGE_OUT and does not voice a new one past RIVAL_RANGE', () => {
    assert.ok(RIVAL_RANGE_OUT > RIVAL_RANGE);
    const r = rig();
    const a = [actor(0), actor(1), actor(2)];
    const pos = [0, RIVAL_RANGE - 10, RIVAL_RANGE + 8];
    step(r, frame(a, pos), 12);
    assert.deepEqual(r.engines.debug().rivals.map(v => v.seat), [1]);
    pos[1] = RIVAL_RANGE + 8;   // drifts out a little: keeps its voice
    step(r, frame(a, pos), 12);
    assert.deepEqual(r.engines.debug().rivals.map(v => v.seat), [1]);
    pos[1] = RIVAL_RANGE_OUT + 5;
    step(r, frame(a, pos), 12);
    assert.deepEqual(r.engines.debug().rivals, []);
  });

  it('voices two rivals at most in low-power mode', () => {
    const r = rig({lowPower: true});
    const a = [0, 1, 2, 3, 4].map(i => actor(i));
    step(r, frame(a, [0, 10, 20, 30, 40]), 3);
    assert.deepEqual(r.engines.debug().rivals.map(v => v.seat).sort(), [1, 2]);
  });

  it('fades a rival in through a panner and fades it out and disconnects it when it leaves', async () => {
    const r = rig();
    const a = [actor(0), actor(1)];
    const pos = [0, 50];
    step(r, frame(a, pos), 3);
    const panner = r.ctx.nodes.find(n => n.kind === 'Panner');
    assert.ok(panner, 'rival goes through a panner');
    assert.equal(panner.positionX.value, 50);
    // The fade gain feeds the panner: it ramps to 1 with the 200 ms fade.
    const fade = r.ctx.nodes.find(n => n.kind === 'Gain' && [...n.outputs].some(o => o.kind === 'Panner'));
    assert.ok(fade.gain.events.some(e => e[0] === 'target' && e[1] === 1 && Math.abs(e[3] - RIVAL_FADE / 3) < 1e-9));
    pos[1] = 1000;
    step(r, frame(a, pos), 12);
    assert.equal(fade.gain.events.at(-1)[1], 0, 'faded out');
    assert.ok(fade.outputs.size > 0, 'still connected while it fades');
    await new Promise(res => setTimeout(res, (RIVAL_FADE + .3) * 1000));
    assert.equal(fade.outputs.size, 0, 'disconnected after the fade');
    assert.equal(panner.outputs.size, 0);
  });

  it('glides the battle-focus refDistance instead of jumping it', () => {
    const r = rig();
    const a = [actor(0), actor(1)];
    const f = frame(a, [0, 40]);
    step(r, f, 3);
    const panner = r.ctx.nodes.find(n => n.kind === 'Panner');
    assert.equal(panner.refDistance, 8);
    f.battleSeat = 1;
    const seen = [panner.refDistance];
    for (let i = 0; i < 120; i++) { step(r, f); seen.push(panner.refDistance); }
    assert.equal(seen.at(-1), 12);
    for (let i = 1; i < seen.length; i++) {
      assert.ok(seen[i] >= seen[i - 1], 'monotonic');
      assert.ok(seen[i] / seen[i - 1] <= 1.0101, `step ${seen[i - 1]} → ${seen[i]}`);
    }
    f.battleSeat = -1;
    step(r, f, 120);
    assert.equal(panner.refDistance, 8);
  });

  it('holds the Doppler pitch while paused instead of snapping it back', () => {
    const r = rig();
    const a = [actor(0, 'apex', {speed: 0}), actor(1, 'apex', {speed: 30})];
    const pos = [0, 120];
    const f = frame(a, pos);
    for (let i = 0; i < 40; i++) { pos[1] -= 1; step(r, f); }   // closing at 60 m/s
    const rates = () => layerNodes(r.ctx).map(n => n.src.playbackRate.value);
    const moving = rates();
    assert.ok(moving.length >= 3, 'player and rival layers');
    f.paused = true;
    step(r, f, 10);
    assert.deepEqual(rates(), moving);
  });
});

describe('rival panning model', () => {
  const models = r => r.ctx.nodes.filter(n => n.kind === 'Panner').map(n => n.panningModel);

  it('uses HRTF for the nearest rival and equal-power for the rest, with hysteresis', () => {
    const r = rig();
    const a = [0, 1, 2, 3].map(i => actor(i));
    const pos = [0, 20, 40, 60];
    step(r, frame(a, pos), 3);
    assert.equal(r.engines.debug().nearest, 1);
    assert.deepEqual(models(r), ['HRTF', 'equalpower', 'equalpower']);
    pos[2] = 18;   // a little nearer than seat 1, not 15 % nearer: no switch
    step(r, frame(a, pos), 12);
    assert.equal(r.engines.debug().nearest, 1);
    pos[2] = 10;
    step(r, frame(a, pos), 12);
    assert.equal(r.engines.debug().nearest, 2);
    assert.deepEqual(models(r), ['equalpower', 'HRTF', 'equalpower']);
    assert.equal(r.spatial.hrtfCount, 1);
  });

  it('gives the battle-focus rival HRTF too, and none at all in low-power mode', () => {
    const r = rig();
    const a = [0, 1, 2].map(i => actor(i));
    const f = frame(a, [0, 20, 40], {battleSeat: 2});
    step(r, f, 3);
    assert.deepEqual(models(r), ['HRTF', 'HRTF']);
    f.battleSeat = -1;
    step(r, f, 2);
    assert.deepEqual(models(r), ['HRTF', 'equalpower']);
    const low = rig({lowPower: true});
    step(low, frame(a, [0, 20, 40], {battleSeat: 2}), 3);
    assert.ok(models(low).every(m => m === 'equalpower'));
    assert.equal(low.spatial.hrtfCount, 0);
  });

  it('switches the model only on a change, and frees the HRTF slot once a voice is gone', async () => {
    const r = rig();
    const a = [actor(0), actor(1)];
    const pos = [0, 20];
    step(r, frame(a, pos), 3);
    const panner = r.ctx.nodes.find(n => n.kind === 'Panner');
    let writes = 0;
    let model = panner.panningModel;
    Object.defineProperty(panner, 'panningModel', {get: () => model, set: v => { writes++; model = v; }, configurable: true});
    step(r, frame(a, pos), 60);
    assert.equal(writes, 0, 'not rewritten every frame');
    pos[1] = 1000;
    step(r, frame(a, pos), 12);
    assert.equal(r.spatial.hrtfCount, 1, 'held while the voice fades');
    await new Promise(res => setTimeout(res, (RIVAL_FADE + .3) * 1000));
    assert.equal(r.spatial.hrtfCount, 0);
  });
});

describe('player voice', () => {
  it('stops the reverse whine oscillator a moment after reversing ends', () => {
    const r = rig();
    const a = [actor(0, 'ironhide', {speed: 0, reverseSpeed: 4})];
    const f = frame(a, [0], {controls: {throttle: 0, brake: 1}});
    step(r, f, 5);
    const osc = r.ctx.nodes.find(n => n.kind === 'Oscillator' && n.type === 'triangle');
    assert.ok(osc?.started && osc.stopped == null);
    a[0].kart.reverseSpeed = 0;
    step(r, f, 10);
    assert.equal(osc.stopped, null, 'still fading');
    step(r, f, 30);
    assert.ok(osc.stopped != null, 'stopped');
  });

  it('keeps the synth drone and builds no sources when the family has no files', () => {
    const r = rig({ready: []});
    const a = [actor(0, 'apex', {speed: 40})];
    step(r, frame(a, [0]), 30);
    assert.deepEqual(r.synth, [{engine: true}]);
    assert.equal(r.ctx.nodes.filter(n => n.kind === 'BufferSource').length, 0);
  });

  it('hands over per car: back to the synth for a family with no files, and back again', () => {
    const r = rig({ready: KART});
    const a = [actor(0, 'apex', {speed: 40})];
    step(r, frame(a, [0]), 5);
    assert.deepEqual(r.synth.at(-1), {engine: false});
    a[0].car = 'skipper';   // marine: no decoded layers here
    step(r, frame(a, [0]), 5);
    assert.deepEqual(r.synth.at(-1), {engine: true});
    a[0].car = 'needle';    // kart again
    step(r, frame(a, [0]), 5);
    assert.deepEqual(r.synth.at(-1), {engine: false});
    r.engines.menu();
    r.engines.dispose();
    assert.deepEqual(r.synth.at(-1), {engine: true});
  });

  it('never throws when the legacy fx has no setSynth, or its setSynth throws', () => {
    for (const fx of [null, {}, {setSynth() { throw new Error('old fx'); }}]) {
      const r = rig({fx});
      const a = [actor(0, 'apex', {speed: 40})];
      assert.doesNotThrow(() => step(r, frame(a, [0]), 5));
      assert.doesNotThrow(() => r.engines.dispose());
    }
  });
});
