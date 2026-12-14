// Spatial: the camera listener (AudioParams and the legacy setters), panner placement, and Doppler.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {FakeAudioContext} from './audio-fake-context.js';
import {createSpatial, dopplerStep, HRTF_MAX, PANNER_PRESETS} from '../src/audio/spatial.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const cam = (x, y, z, q = {x: 0, y: 0, z: 0, w: 1}) => ({position: {x, y, z}, quaternion: q});

describe('listener', () => {
  it('snaps on the first frame, then glides, and writes nothing while the camera is still', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    const L = ctx.listener;
    spatial.updateListener(cam(10, 2, -5));
    assert.equal(L.positionX.value, 10);
    assert.equal(L.positionX.events.length, 0, 'first write sets .value');
    ctx.currentTime = 1;
    spatial.updateListener(cam(11, 2, -5));
    const e = L.positionX.events.at(-1);
    assert.equal(e[0], 'target');
    assert.equal(e[1], 11);
    assert.equal(e[2], 1);
    assert.ok(e[3] > 0 && e[3] <= .02, 'about a frame');
    const count = () => ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']
      .reduce((n, k) => n + L[k].events.length, 0);
    const before = count();
    for (let i = 0; i < 10; i++) spatial.updateListener(cam(11, 2, -5));
    assert.equal(count(), before);
  });

  it('follows the camera orientation (forward and up from the quaternion)', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    // Pitched 90° down about +x: forward (0,0,-1) → (0,-1,0), up (0,1,0) → (0,0,-1).
    const s = Math.SQRT1_2;
    spatial.updateListener(cam(0, 0, 0, {x: -s, y: 0, z: 0, w: s}));
    assert.ok(near(ctx.listener.forwardY.value, -1) && near(ctx.listener.forwardZ.value, 0));
    assert.ok(near(ctx.listener.upZ.value, -1) && near(ctx.listener.upY.value, 0));
  });

  it('uses setPosition / setOrientation when the listener has no AudioParams', () => {
    const calls = [];
    const ctx = {
      currentTime: 0,
      listener: {
        setPosition: (...a) => calls.push(['pos', ...a]),
        setOrientation: (...a) => calls.push(['ori', ...a]),
      },
    };
    const spatial = createSpatial(ctx);
    spatial.updateListener(cam(1, 2, 3));
    assert.deepEqual(calls.map(c => c[0]), ['pos', 'ori']);
    assert.deepEqual(calls[0], ['pos', 1, 2, 3]);
    assert.ok(near(calls[1][3], -1) && near(calls[1][5], 1));
    calls.length = 0;
    spatial.updateListener(cam(1, 2, 3));
    assert.deepEqual(calls, [], 'nothing moved');
    const s = Math.SQRT1_2;
    spatial.updateListener(cam(1, 2, 3, {x: 0, y: s, z: 0, w: s}));
    assert.deepEqual(calls.map(c => c[0]), ['ori'], 'only the orientation moved');
  });

  it('ignores a camera without a position or with a non-finite one', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    spatial.updateListener(null);
    spatial.updateListener(cam(NaN, 0, 0));
    assert.equal(ctx.listener.positionX.value, 0);
    assert.ok(Number.isFinite(spatial.distanceTo(1, 0, 0)));
  });
});

describe('panners', () => {
  it('has sensible rolloff per preset: equalpower, inverse, nearer sources louder', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    for (const [name, cfg] of Object.entries(PANNER_PRESETS)) {
      const p = spatial.panner(name);
      assert.equal(p.panner.panningModel, 'equalpower', name);
      assert.equal(p.panner.distanceModel, 'inverse', name);
      assert.ok(cfg.refDistance > 0 && cfg.rolloffFactor > 0 && cfg.maxDistance > cfg.refDistance, name);
    }
    // Rivals are voiced to 160 m: the engine preset is still audible there (≈ −26 dB), not gone.
    const {refDistance: ref, rolloffFactor: k} = PANNER_PRESETS.engine;
    const at160 = ref / (ref + k * (160 - ref));
    assert.ok(at160 > .03 && at160 < .1, `engine gain at 160 m ${at160}`);
  });

  it('snaps the first placement, glides later ones, and skips sub-centimetre moves', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    spatial.updateListener(cam(0, 0, 0));
    const p = spatial.panner('engine');
    spatial.place(p, 5, 0, 0);
    assert.equal(p.panner.positionX.value, 5);
    assert.equal(p.panner.positionX.events.length, 0);
    assert.equal(p.filter.frequency.events.length, 0);
    spatial.place(p, 6, 0, 0);
    assert.equal(p.panner.positionX.events.at(-1)[0], 'target');
    assert.equal(p.panner.positionX.value, 6);
    const n = p.panner.positionX.events.length;
    spatial.place(p, 6.001, 0, 0);
    assert.equal(p.panner.positionX.events.length, n);
    spatial.place(p, 6, NaN, 0);
    assert.equal(p.panner.positionY.value, 0, 'non-finite positions are ignored');
  });

  it('dulls far rival engines with the distance lowpass', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    spatial.updateListener(cam(0, 0, 0));
    const p = spatial.panner('engine');
    spatial.place(p, 0, 0, 10);
    const nearHz = p.filter.frequency.value;
    spatial.place(p, 0, 0, 150);
    assert.ok(nearHz > 16000 && near(p.filter.frequency.value, 4000, 1));
  });
});

describe('HRTF budget', () => {
  it('switches live panners, caps HRTF at 8, and frees slots on release', () => {
    const ctx = new FakeAudioContext();
    const spatial = createSpatial(ctx);
    const nodes = Array.from({length: 10}, () => spatial.panner('engine'));
    const got = nodes.map(n => spatial.setHrtf(n, true));
    assert.equal(got.filter(Boolean).length, HRTF_MAX);
    assert.equal(spatial.hrtfCount, 8);
    assert.equal(nodes[9].panner.panningModel, 'equalpower');
    assert.equal(spatial.setHrtf(nodes[0], true), true, 'idempotent');
    assert.equal(spatial.hrtfCount, 8);
    spatial.setHrtf(nodes[0], false);
    assert.equal(nodes[0].panner.panningModel, 'equalpower');
    spatial.releasePanner(nodes[1]);
    assert.equal(spatial.hrtfCount, 6);
    assert.equal(spatial.setHrtf(nodes[9], true), true);
    const low = createSpatial(new FakeAudioContext(), {lowPower: true});
    const p = low.panner('engine');
    assert.equal(low.setHrtf(p, true), false);
    assert.equal(p.panner.panningModel, 'equalpower');
  });
});

describe('Doppler', () => {
  it('holds the last rate while paused (dt 0) instead of snapping to 1', () => {
    const memo = {};
    dopplerStep(memo, 100, 1 / 60);
    let rate = 1;
    for (let i = 1; i <= 30; i++) rate = dopplerStep(memo, 100 - i, 1 / 60);
    assert.ok(rate > 1.03);
    assert.equal(dopplerStep(memo, 70, 0), rate);
    assert.equal(dopplerStep(memo, 69, 0), rate, 'distance moves while paused: still held');
    // Resuming from where it was paused: no jump from the paused distance change.
    const next = dopplerStep(memo, 68, 1 / 60);
    assert.ok(Math.abs(next - rate) < .01);
  });

  it('treats a jump (respawn, camera cut) as a cut, not as motion', () => {
    const memo = {};
    dopplerStep(memo, 50, 1 / 60);
    for (let i = 0; i < 10; i++) dopplerStep(memo, 50, 1 / 60);
    assert.equal(dopplerStep(memo, 150, 1 / 60), 1, 'a 100 m jump in one frame bends nothing');
    assert.equal(dopplerStep(memo, 150, 1 / 60), 1);
  });

  it('is clamped to ±6 % and off in low-power mode', () => {
    const memo = {};
    dopplerStep(memo, 300, 1 / 60);
    let rate = 1;
    for (let i = 1; i <= 120; i++) rate = dopplerStep(memo, 300 - i * 2, 1 / 60);   // 120 m/s closing
    assert.ok(near(rate, 1.06, 1e-9));
    const ctx = new FakeAudioContext();
    assert.equal(createSpatial(ctx, {lowPower: true}).dopplerRate({}, 0, 0, 0, 1 / 60), 1);
  });
});
