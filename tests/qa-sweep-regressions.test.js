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

