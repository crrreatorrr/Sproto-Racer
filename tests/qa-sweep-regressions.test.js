// Regression tests for defects found in the December 2026 QA sweep. Each block names the
// bug it guards against.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createSimWorld } from '../src/sim/world.js';
import { lapOf } from '../src/sim/sky.js';
import { courseById, createTrackCore } from '../src/sim/track-core.js';
import { createLocalRaceRunner, createSeatView } from '../src/race-runner.js';
import { createMatchHost } from '../src/net/match-host.js';
import { NET_OP } from '../src/net/wire.js';
import { NET_VERSION, RACER_SIM_VERSION } from '../src/net/protocol.js';

describe('catapult launch after kart contact', () => {
  // A kart shoved over the catapult line by a rival never launched: it rolled on into the
  // missing road and was rescued at the far end of the lane, skipping the whole flight.
  for (const courseId of ['track01', 'track02', 'track03']) {
    it(`launches a kart pushed past the catapult on ${courseId} instead of skipping the lane`, () => {
      const world = createSimWorld({ courseId, seed: 1, seats: [{ kind: 'local' }, { kind: 'local' }] });
      world.state.countdown = 0;
      const lane = world.track.sky.lanes.find((l) => !l.optional);
      const [a, b] = world.state.actors;
      b.kart.s = lane.start - 0.3; b.kart.x = 0; b.kart.speed = 0;
      a.kart.s = lane.start - 2.9; a.kart.x = 0; a.kart.speed = 20;
      let launched = false;
      let skipped = false;
      for (let t = 0; t < 600 && !launched && !skipped; t++) {
        world.step({ 0: { throttle: t < 2 ? 1 : 0, brake: t < 2 ? 0 : 1 }, 1: { throttle: t < 10 ? 0 : 1 } });
        if (b.kart.flying) launched = true;
        if (b.kart.fall) skipped = true;
      }
      assert.equal(skipped, false, 'the pushed kart fell into the lane void');
      assert.equal(launched, true, 'the pushed kart never launched');
    });
  }
});

describe('race position ties', () => {
  // Karts side by side on the grid share a distance; both were counted as behind the
  // other, so nobody was P1 and the HUD disagreed with the standings.
  it('gives every kart a distinct place that matches the standings', () => {
    const world = createSimWorld({
      courseId: 'track01', seed: 1, finishRule: 'all_humans',
      seats: [{ kind: 'local', gridIndex: 0 }, { kind: 'remote', gridIndex: 1 }, { kind: 'remote', gridIndex: 2 }],
    });
    const places = world.state.actors.map((a) => world.positionOf(a.id));
    const standings = world.standings();
    assert.deepEqual([...places].sort(), [1, 2, 3]);
    for (const row of standings) assert.equal(places[row.seat], row.place);
  });

  it('does not tie a Test Drive rival alongside', () => {
    const world = createSimWorld({ courseId: 'track01', mode: 'test', settings: { rivals: 'alongside', sector: 2 } });
    assert.deepEqual(world.state.actors.map((a) => world.positionOf(a.id)).sort(), [1, 2]);
  });
});

describe('sector splits', () => {
  // Reversing over a sector boundary reported a split for a sector that was never driven.
  it('does not report a split when the kart reverses into the previous sector', () => {
    const runner = createLocalRaceRunner({ courseId: 'track01', mode: 'test', settings: { sector: 3, lap: 1, speed: 'standstill' } });
    const world = runner.world;
    const k = runner.localActor.kart;
    const startSector = runner.hud().sector;
    const sectionStart = world.track.sections[startSector].start;
    // Just inside the sector, facing backwards into the previous one.
    k.s = sectionStart + 1; k.x = 0; k.speed = 0;
    runner.tick({});
    const before = runner.hud().split;
    k.s = sectionStart - 2;
    runner.tick({});
    const hud = runner.hud();
    assert.equal(hud.sector, startSector - 1, 'the HUD follows the kart back');
    assert.equal(hud.split, before, 'no split for reversing');
  });

  it('still reports a split when the kart drives forward into the next sector', () => {
    const view = createSeatView();
    const runner = createLocalRaceRunner({ courseId: 'track01', mode: 'test', settings: { sector: 3, lap: 1 } });
    const world = runner.world;
    const k = runner.localActor.kart;
    view.read(world, 0);
    const next = world.track.sections[4].start;
    k.s = next + 1;
    world.state.elapsed += 2;
    const out = view.read(world, 0);
    assert.equal(out.sector, 4);
    assert.equal(out.split?.sector, 3);
  });
});

describe('Test Drive after the lap counter wraps', () => {
  // The Sky Lane collides with lapOf(s) (clamped to lap 3) but was drawn for the wrapped
  // HUD lap, so after a wrap the drawn obstacles were not the ones that hit the kart.
  it('draws the Sky Lane layout the simulation collides with', async () => {
    const { createSession } = await import('../src/session.js');
    const track = createTrackCore(courseById('track01'));
    let drawnLap = null;
    track.setViewLap = (lap) => { drawnLap = lap; };
    const fx = { reset() {}, tone() {}, pause() {} };
    const records = { get: () => null, set() {}, subscribe() {} };
    const session = createSession(track, undefined, fx, records);
    session.start('test', { sector: 3, lap: 3, speed: 'cruise' });
    const k = session.runner.localActor.kart;
    const lane = track.sky.lanes.find((l) => !l.optional);
    // One lap on from a lap-3 start: the HUD has wrapped to lap 1.
    k.s = 3 * track.length + lane.start + 40;
    session.runner.tick({ throttle: 1 });
    assert.equal(session.runner.hud().lap, 1);
    assert.equal(drawnLap, lapOf(k.s, track.length), 'the drawn lane is the one the kart hits');
  });
});

