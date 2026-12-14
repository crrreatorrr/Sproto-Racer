// race-sfx.js against a fake core: what plays for drained events, cues and state diffs, and
// that online rollback never plays a cancelled event or plays a re-simulated one twice.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { createRaceSfx } from '../src/audio/race-sfx.js';

const manifest = JSON.parse(fs.readFileSync(new URL('../src/audio/sound_manifest.json', import.meta.url), 'utf8'));
const byTrigger = new Map();
for (const entry of manifest.sounds) for (const t of entry.triggers ?? []) byTrigger.set(t, entry);

function fakeCore() {
  const core = {
    time: 1,
    played: [],
    loops: new Map(),
    ducks: [],
    manifest: { byTrigger },
    now: () => core.time,
    play(trigger, opts) {
      const h = { trigger, opts, stopped: 0, stop() { h.stopped++; } };
      core.played.push(h);
      return h;
    },
    loop(trigger, opts) {
      const h = { trigger, opts, stopped: false, gain: opts.gainDb, setGain(db) { h.gain = db; }, setPosition() {}, stop() { h.stopped = true; } };
      core.loops.set(trigger, h);
      return h;
    },
    mixer: { duck: (id) => core.ducks.push(id) },
    spatial: { distanceTo: (x) => Math.abs(x) },
  };
  return core;
}

function kart(over = {}) {
  return {
    s: 0, x: 0, y: 0, vy: 0, speed: 30, grounded: true, hopping: false, lastAirTime: 0, sliding: false, flying: false,
    stunRemaining: 0, fall: null, rescues: 0, wallCooldown: 0, suspensionVelocity: 0, bumpVelocityX: 0, bumpVelocityS: 0,
    rollTime: 0, skyScrape: 0, skyCarve: false, skyLane: -1, ...over,
  };
}

function world({ online = false } = {}) {
  const actors = [0, 1].map((id) => ({
    id, kart: kart(), boost: { tier: 0, ignition: 0, feedback: '', feedbackTime: 0, skyCells: 0, skyTier: 0, pips: 0 },
    notice: '', noticeTime: 0, roulette: null, incoming: '', shield: 0, draft: 0,
  }));
  const models = { 0: { position: { x: 0, y: 0, z: 0 } }, 1: { position: { x: 30, y: 0, z: 0 } } };
  const track = { id: 'track01', length: 1000, sampleInto: (s, x, out) => ((out.position = { x: s, y: 0, z: x }), out) };
  const frame = {
    tick: 100, elapsed: 5, countdown: 0, done: false, mode: 'race', online, localSeat: 0, actors, local: actors[0],
    view: { lap: 1, laps: 3, position: 3, split: null }, models, track, radio: '', battleSeat: -1,
  };
  return { frame, actors };
}

function setup(opts) {
  const core = fakeCore();
  const sfx = createRaceSfx(core);
  const w = world(opts);
  sfx.race({ runner: { localSeat: 0, world: { play: { objects: [] } } }, track: w.frame.track, mode: 'race', online: !!opts?.online });
  sfx.update(w.frame); // first sight of every latched value
  const step = (ticks = 1, dt = 1 / 60) => {
    w.frame.tick += ticks;
    w.frame.elapsed += ticks / 60;
    core.time += dt;
  };
  const names = () => core.played.map((h) => h.trigger);
  return { core, sfx, ...w, step, names };
}

describe('race sfx: events', () => {
  it('plays the sim countdown as 2, 1, GO', () => {
    const core = fakeCore();
    const sfx = createRaceSfx(core);
    const { frame } = world();
    sfx.race({ track: frame.track, mode: 'race' });
    const names = () => core.played.map((h) => h.trigger);
    const step = () => { frame.tick += 60; core.time += 1; };
    // As the facade runs a frame: the queue first, then the diffs (the first frame builds the memo).
    for (const ev of [{ type: 'tone', name: 'count', tick: 1 }, { type: 'tone', name: 'count', tick: 61 }, { type: 'tone', name: 'go', tick: 121 }]) {
      sfx.events([ev], frame);
      sfx.update(frame);
      step();
    }
    assert.deepEqual(names(), ['race.countdown.2', 'race.countdown.1', 'race.go']);
  });

  it('online: never plays a cancelled event, stops a just-played one once, never plays one twice', () => {
    const { core, sfx, frame, names, step } = setup({ online: true });
    const a = { type: 'pickup', seat: 0, pickupIndex: 1, tick: 100 };
    sfx.events([a, { type: 'cancel', event: a }], frame);
    assert.deepEqual(names(), [], 'cancelled in the same drain');

    const b = { type: 'skyBox', seat: 0, tick: 100 };
    sfx.events([b], frame);
    assert.deepEqual(names(), ['item.skybox.smash']);
    step(6, 0.1);
    sfx.events([{ type: 'cancel', event: b }], frame);
    assert.equal(core.played[0].stopped, 1);
    sfx.events([{ type: 'cancel', event: b }], frame);
    assert.equal(core.played[0].stopped, 1, 'stops once');

    step(30, 0.5);
    sfx.events([b], frame); // the same object delivered again
    assert.equal(names().length, 1, 'not played twice');

    const late = { type: 'pickup', seat: 0, tick: frame.tick - 12, late: true };
    sfx.events([late], frame);
    assert.equal(names().length, 1, 'late by 200 ms: dropped');
    const fresh = { type: 'pickup', seat: 0, tick: frame.tick - 3, late: true };
    sfx.events([fresh], frame);
    assert.deepEqual(names().slice(1), ['item.pickup.smash']);
  });

  it('plays the local bump by kind in 2D and a near rival bump in 3D, a far one not at all', () => {
    const { core, sfx, frame, actors, names, step } = setup();
    actors[0].kart.wallCooldown = 0.3;
    actors[0].kart.suspensionVelocity = -0.9;
    sfx.events([{ type: 'bump', seat: 0, tick: 100 }], frame);
    assert.equal(names()[0], 'kart.wall.light');
    assert.equal(core.played[0].opts.at, null);
    step(30, 0.5);
    sfx.events([{ type: 'bump', seat: 1, tick: 130 }], frame); // rival 30 m away
    assert.equal(names()[1], 'kart.bonk.light');
    assert.deepEqual(core.played[1].opts.at, { x: 30, y: 0.6, z: 0 });
    assert.equal(core.played[1].opts.local, false);
    frame.models[1].position.x = 90;
    step(30, 0.5);
    sfx.events([{ type: 'bump', seat: 1, tick: 160 }], frame);
    assert.equal(names().length, 2, 'beyond 40 m');
  });

  it('places rival item cues, keeps the local one 2D, and layers Comet Candy', () => {
    const { core, sfx, frame, names } = setup();
    sfx.events([
      { type: 'cue', seat: 1, cue: { phase: 'use', type: 'ball', seat: 1, isPlayer: true, s: 40, x: 2, height: 1 } },
      { type: 'cue', seat: 0, cue: { phase: 'use', type: 'comet', seat: 0, isPlayer: false, s: 0, x: 0, height: 1 } },
      { type: 'cue', seat: 0, cue: { phase: 'use', type: 'broom', seat: 0, s: 0, x: 0, height: 1 } },
    ], frame);
    assert.deepEqual(names(), ['item.ball.use', 'item.comet.use', 'item.bubble.use']);
    assert.equal(core.played[0].opts.local, false);
    assert.ok(core.played[0].opts.at);
    assert.equal(core.played[1].opts.at, null);
    // My own disc bouncing off a barrier down the road is panned there, on my items bus.
    sfx.events([{ type: 'cue', seat: 0, cue: { phase: 'bounce', type: 'disc', seat: 0, s: 60, x: -4, height: 0.5 } }], frame);
    const bounce = core.played.at(-1);
    assert.equal(bounce.trigger, 'item.disc.bounce');
    assert.deepEqual([bounce.opts.local, bounce.opts.busPath, bounce.opts.priority], [false, 'sfx.items', byTrigger.get('item.disc.bounce').priority]);
    assert.deepEqual(bounce.opts.at, { x: 60, y: 0.5, z: -4 });
  });
});

describe('race sfx: diffs', () => {
  it('online: a one-tick catapult a rollback undoes is silent; a held one plays once', () => {
    const { sfx, frame, actors, names, step } = setup({ online: true });
    const k = actors[0].kart;
    k.flying = true;
    step();
    sfx.update(frame);
    k.flying = false; // the rollback says it never happened
    step();
    sfx.update(frame);
    assert.deepEqual(names(), []);
    k.flying = true;
    step();
    sfx.update(frame);
    step();
    sfx.update(frame);
    step();
    sfx.update(frame);
    assert.deepEqual(names(), ['sky.catapult']);
  });

  it('plays a repeated CRASH notice each time noticeTime rises', () => {
    const { sfx, frame, actors, names, step } = setup();
    const a = actors[0];
    a.kart.flying = true;
    step();
    sfx.update(frame);
    a.notice = 'CRASH';
    a.noticeTime = 1.3;
    step();
    sfx.update(frame);
    a.noticeTime = 1.0;
    step(18, 0.3);
    sfx.update(frame);
    a.noticeTime = 1.3;
    step();
    sfx.update(frame);
    assert.deepEqual(names().filter((n) => n === 'sky.crash').length, 2);
  });

  it('runs the shield loop while it is up and pops it when it goes', () => {
    const { core, sfx, frame, actors, names, step } = setup();
    actors[0].shield = 3;
    step();
    sfx.update(frame);
    assert.ok(core.loops.get('item.shield.loop'));
    actors[0].shield = 0;
    step();
    sfx.update(frame);
    assert.equal(core.loops.get('item.shield.loop').stopped, true);
    assert.deepEqual(names(), ['item.shield.pop']);
  });

  it('chimes a lap, not the final lap, and stings a held position change once', () => {
    const { sfx, frame, names, step } = setup();
    frame.view.lap = 2;
    step();
    sfx.update(frame);
    frame.view.lap = 3; // final lap: the director plays race.lap.final
    step();
    sfx.update(frame);
    assert.deepEqual(names(), ['race.lap']);
    frame.view.position = 2;
    step();
    sfx.update(frame);
    assert.equal(names().length, 1, 'not held for .25 s yet');
    step(18, 0.3);
    sfx.update(frame);
    step(18, 0.3);
    sfx.update(frame);
    assert.deepEqual(names().slice(1), ['race.position.gain']);
  });

  it('plays a boost pad only when nothing else explains the boost', () => {
    const { sfx, frame, actors, names, step } = setup();
    const b = actors[0].boost;
    b.ignition = 1;
    step();
    sfx.update(frame);
    assert.deepEqual(names(), ['kart.boost.pad']);
    b.ignition = 0.2;
    step(30, 0.5);
    sfx.update(frame);
    sfx.events([{ type: 'boost', seat: 0, tick: frame.tick }], frame);
    b.ignition = 1;
    sfx.update(frame);
    assert.deepEqual(names().slice(1), ['kart.drift.release.good']);
  });
});
