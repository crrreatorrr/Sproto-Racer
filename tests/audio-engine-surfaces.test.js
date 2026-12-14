// Tyres, surfaces and wind: loop choice when files are missing, the rival squeal hand-over, gated filter
// writes, and the per-frame helpers that must hand back reused objects.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {createTyreSystem, sparks} from '../src/audio/tyres.js';
import {createWindSystem, groundWind, skyWind} from '../src/audio/wind.js';
import {surfaceTrigger} from '../src/audio/surface-table.js';
import {createKart} from '../src/driving.js';
import {createBoost} from '../src/boost.js';

function fakeCore({has = null} = {}) {
  const loops = [];
  const core = {
    loader: {status: () => 'missing'},
    spatial: {distanceTo: (x, y, z) => Math.hypot(x, y, z)},
    fx: {setSynth() {}},
    loop(trigger, opts) {
      const h = {
        trigger, opts, gain: opts?.gainDb ?? 0, filters: 0, swaps: [], log: [], stopped: false,
        setGain(db, tc) { this.gain = db; this.log.push(['gain', db, tc]); },
        setRate(r) { this.rate = r; },
        setFilter(hz) { this.hz = hz; this.filters++; },
        setPosition(x, y, z) { this.log.push(['pos', x, y, z]); },
        swap(t) { this.swaps.push(t); this.trigger = t; },
        stop() { this.stopped = true; },
      };
      loops.push(h);
      return h;
    },
    play() { return null; },
  };
  if (has) core.has = has;
  return {core, loops};
}

function actor(id, car = 'apex', kart = {}, boost = {}) {
  return {id, car, kart: {...createKart({id: car, speed: 1}), ...kart}, boost: {...createBoost(), ...boost}, finish: null};
}

const track = {
  id: 'track04',   // cobble on every sector
  sampleInto(s, x, out) { out.section = Math.floor(s / 100) % 12; out.width = 16; return out; },
  distanceToIce: () => Infinity,
  wetAt: () => 0,
};

function frame(actors, positions = [], extra = {}) {
  const models = {};
  actors.forEach((a, i) => { models[a.id] = {position: positions[i] ?? {x: 0, y: 0, z: 0}}; });
  return {
    dt: 1 / 60, tick: 0, elapsed: 1, countdown: 0, online: false, localSeat: 0, actors, local: actors[0],
    models, track, paused: false, ...extra,
  };
}

const run = (sys, f, n = 1) => { for (let i = 0; i < n; i++) { sys.update(f); f.tick++; } };

describe('roll loop with missing files', () => {
  it('keeps rolling on asphalt when the surface loop has no file', () => {
    const {core, loops} = fakeCore({has: t => t === 'kart.surface.asphalt'});
    const tyres = createTyreSystem(core);
    tyres.race({track});
    run(tyres, frame([actor(0, 'apex', {speed: 30, s: 50})]), 3);
    assert.equal(loops.find(h => h.trigger.startsWith('kart.surface'))?.trigger, 'kart.surface.asphalt');
  });

  it('uses the wanted loop when it has a file, and gravel for off-road when only gravel has one', () => {
    const {core, loops} = fakeCore({has: t => t === 'kart.surface.cobble' || t === 'kart.surface.gravel'});
    const tyres = createTyreSystem(core);
    tyres.race({track});
    const a = [actor(0, 'apex', {speed: 30, s: 50})];
    run(tyres, frame(a), 3);
    const roll = loops.find(h => h.trigger.startsWith('kart.surface'));
    assert.equal(roll.trigger, 'kart.surface.cobble');
    a[0].kart.offroad = true;
    run(tyres, frame(a), 10);
    assert.deepEqual(roll.swaps, ['kart.surface.gravel']);
  });

  it('gives hover cars no roll, even with an asphalt fallback', () => {
    const {core, loops} = fakeCore({has: t => t === 'kart.surface.asphalt'});
    const tyres = createTyreSystem(core);
    tyres.race({track});
    run(tyres, frame([actor(0, 'saucer', {speed: 30, s: 50})]), 3);
    assert.ok(!loops.some(h => h.trigger.startsWith('kart.surface')));
  });
});

describe('rival squeal', () => {
  it('fades out before it moves to a nearer drifting rival', () => {
    const {core, loops} = fakeCore();
    const tyres = createTyreSystem(core);
    tyres.race({track});
    const drift = {speed: 30, sliding: true, grounded: true, slipAngle: .4};
    const a = [actor(0, 'apex', {speed: 30, s: 50}), actor(1, 'apex', drift), actor(2, 'apex', drift)];
    const pos = [{x: 0, y: 0, z: 0}, {x: 20, y: 0, z: 0}, {x: 35, y: 0, z: 0}];
    const f = frame(a, pos);
    run(tyres, f, 3);
    const rival = loops.find(h => h.opts?.local === false);
    assert.ok(rival && rival.gain > -30);
    assert.deepEqual(rival.log.filter(e => e[0] === 'pos').at(-1), ['pos', 20, 0, 0]);
    pos[2].x = 10;   // seat 2 is now the nearest
    rival.log.length = 0;
    run(tyres, f, 1);
    assert.deepEqual(rival.log.map(e => e[0]), ['gain'], 'fading, not moved yet');
    assert.ok(rival.gain <= -80);
    run(tyres, f, 6);
    const moved = rival.log.findIndex(e => e[0] === 'pos');
    assert.ok(moved > 0, 'moved after the fade');
    assert.deepEqual(rival.log[moved], ['pos', 10, 0, 0]);
    assert.ok(rival.gain > -30, 'and back up');
  });
});

describe('gated writes and reused objects', () => {
  it('writes the squeal lowpass once while the surface stays the same', () => {
    const {core, loops} = fakeCore();
    const tyres = createTyreSystem(core);
    tyres.race({track});
    run(tyres, frame([actor(0, 'apex', {speed: 30, s: 50, sliding: true, slideId: 1, grounded: true})]), 30);
    const squeal = loops.find(h => h.trigger === 'kart.drift.loop');
    assert.equal(squeal.filters, 1);
  });

  it('writes the ground wind lowpass only when it moves', () => {
    const {core, loops} = fakeCore();
    const wind = createWindSystem(core);
    wind.race({});
    const a = [actor(0, 'apex', {speed: 40})];
    run(wind, frame(a), 30);
    const ground = loops.find(h => h.trigger === 'kart.wind.speed');
    assert.equal(ground.filters, 1);
    a[0].kart.speed = 60;
    run(wind, frame(a), 1);
    assert.equal(ground.filters, 2);
  });

  it('hands back constant or caller-owned objects from the per-frame helpers', () => {
    assert.equal(sparks('GOOD'), sparks('GOOD'));
    assert.equal(sparks(null).db, -14);
    assert.equal(sparks('PERFECT').rate, 1.12);
    const out = {db: 0, hz: 0, rate: 1};
    assert.equal(groundWind(1, {}, out), out);
    assert.ok(Math.abs(out.db - groundWind(1).db) < 1e-12 && out.hz === groundWind(1).hz);
    const s = {db: 0, rate: 1};
    assert.equal(skyWind(125, 3, s), s);
    assert.ok(Math.abs(s.db - -2) < 1e-9);
    assert.equal(surfaceTrigger('metal'), 'kart.surface.metal');
    assert.equal(surfaceTrigger('lava'), 'kart.surface.asphalt');
    assert.equal(surfaceTrigger('toString'), 'kart.surface.asphalt');
    assert.equal(surfaceTrigger('gravel', true), 'kart.offroad');
  });
});
