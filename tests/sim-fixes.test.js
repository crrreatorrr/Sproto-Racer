// Regression tests for the simulation and match-host defects fixed together in one sim
// re-pin (December 2026 fix-everything pass). Each block names the bug it guards against.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createSimWorld, RACE_TIME_LIMIT_SECONDS, MAX_STEP_DT } from '../src/sim/world.js';
import { createMatchHost, HOST_DEFAULTS } from '../src/net/match-host.js';
import { NET_OP, decodeJson, encodeClientInput } from '../src/net/wire.js';
import { NET_VERSION, RACER_SIM_VERSION } from '../src/net/protocol.js';
import { BTN_ITEM_PRESSED, controlsToIntentFrame } from '../src/sim/intent.js';

const hello = (name) => JSON.stringify({ v: NET_VERSION, sim: RACER_SIM_VERSION, car: 'apex', driver: 'sproto', name });
const ready = JSON.stringify({ ready: true });

function host(options = {}) {
  const sent = [];
  const h = createMatchHost({ send: (id, op, data) => sent.push({ id, op, data }), ...options });
  return { h, sent, to: (id, op) => sent.filter((m) => m.id === id && (op == null || m.op === op)) };
}

function seatPlayers(h, ids) {
  for (const id of ids) {
    h.join(id);
    h.receive(id, NET_OP.HELLO, hello(id.toUpperCase()));
  }
  for (const id of ids) h.receive(id, NET_OP.READY, ready);
}

describe('race time limit', () => {
  // An online race where every seat is a human and nobody crosses the line never started
  // the finish grace, so it never ended: no results, only the hub's room timeout.
  it('ends an all-human race nobody finishes, with every kart unfinished', () => {
    const { h, to } = host({ seatCount: 2, raceTimeLimitSeconds: 4 });
    seatPlayers(h, ['a', 'b']);
    for (let i = 0; i < 60 * 30 && h.phase !== 'finished'; i++) h.tick();
    assert.equal(h.phase, 'finished', 'the race ended');
    assert.ok(h.world.state.elapsed >= 4 - 1e-6 && h.world.state.elapsed < 4.1, `ended at the limit (${h.world.state.elapsed})`);
    assert.ok(h.results.standings.every((row) => row.finishUs === null));
    assert.equal(to('a', NET_OP.RESULT).length, 1);
  });

  it('tells the clients the limit so their worlds end on the same tick', () => {
    const { h, to } = host({ seatCount: 2, raceTimeLimitSeconds: 4 });
    seatPlayers(h, ['a', 'b']);
    const start = decodeJson(to('a', NET_OP.START)[0].data);
    assert.equal(start.race.raceTimeLimitSeconds, 4);
  });

  it('has a default limit for online races that is shorter than the hub room timeout (900 s)', () => {
    assert.ok(Number.isFinite(HOST_DEFAULTS.raceTimeLimitSeconds));
    assert.ok(HOST_DEFAULTS.raceTimeLimitSeconds + 10 < 900);
    assert.equal(HOST_DEFAULTS.raceTimeLimitSeconds, RACE_TIME_LIMIT_SECONDS);
    const world = createSimWorld({ courseId: 'track01', seed: 1, finishRule: 'all_humans', seats: [{ kind: 'remote' }] });
    world.state.countdown = 0;
    world.state.elapsed = RACE_TIME_LIMIT_SECONDS - 1 / 120;
    world.step({});
    assert.equal(world.state.done, true, 'a multi-seat rule gets the limit by default');
  });

  it('puts no limit on a single-player (primary) race', () => {
    const world = createSimWorld({ courseId: 'track01', seed: 1, finishRule: 'primary' });
    world.state.countdown = 0;
    world.state.elapsed = RACE_TIME_LIMIT_SECONDS + 100;
    world.step({});
    assert.equal(world.state.done, false);
  });
});

describe('primary rule with no player', () => {
  // `state.player?.finish !== null` is true when there is no player, so a world with no
  // actors was done before its first tick.
  it('is not done just because it has no actors', () => {
    const world = createSimWorld({ courseId: 'track01', seed: 1, finishRule: 'primary', deferReset: true });
    world.state.countdown = 0;
    world.step({});
    assert.equal(world.state.done, false);
  });
});

describe('large step dt', () => {
  // The kart step clamps dt to 0.12 s, but the race clock took the whole dt: a long frame
  // added time to the clock (and finish times) that no kart had driven.
  it('advances the race clock by no more than the karts move', () => {
    const world = createSimWorld({ courseId: 'track01', seed: 1, finishRule: 'primary' });
    world.state.countdown = 0;
    world.step({}, 1.5);
    assert.ok(Math.abs(world.state.elapsed - MAX_STEP_DT) < 1e-12, `elapsed ${world.state.elapsed}`);
    assert.equal(MAX_STEP_DT, 0.12);
  });
});

describe('results for a seat the AI took over', () => {
  // A player who left mid-race kept `human: true` and their name on the AI's finish, so the
  // results credited them with a finish they never drove.
  function nearTheLine(h, seat) {
    const k = h.world.state.actors[seat].kart;
    k.s = h.world.track.length * h.world.state.laps - 0.5;
    k.x = 0;
    k.speed = 30;
  }

  it('does not credit a player who left with the finish the AI drove', () => {
    const { h } = host({ seatCount: 2, laps: 1 });
    seatPlayers(h, ['a', 'b']);
    for (let i = 0; i < 400; i++) h.tick();
    assert.equal(h.phase, 'race');
    h.leave('a');
    h.tick();
    nearTheLine(h, 0);
    nearTheLine(h, 1);
    const pressing = (t) => encodeClientInput(1, [controlsToIntentFrame(t, { throttle: 1 })]);
    for (let i = 0; i < 600 && h.phase !== 'finished'; i++) {
      h.receive('b', NET_OP.INPUT, pressing(h.raceTick));
      h.tick();
    }
    assert.equal(h.phase, 'finished');
    const left = h.results.standings.find((r) => r.seat === 0);
    const stayed = h.results.standings.find((r) => r.seat === 1);
    assert.notEqual(left.finishUs, null, 'the AI finished the seat');
    assert.equal(left.human, false, 'the finish is not the player\'s');
    assert.notEqual(left.name, 'A', 'the row does not carry the player\'s name alone');
    assert.match(left.name, /CPU/);
    assert.notEqual(stayed.finishUs, null);
    assert.equal(stayed.human, true, 'a player who drove over the line is credited');
    assert.equal(stayed.name, 'B');
  });
});

describe('presses sent while the AI still drives a rejoined seat', () => {
  // On rejoin the AI keeps the seat until the first input arrives. Frames in that first
  // packet for ticks the AI already drove were queued as late presses and fired once the
  // human took over: an item thrown that the player pressed while not in control.
  it('drops presses for ticks before the takeover', () => {
    const used = [];
    const { h } = host({
      seatCount: 2,
      onTick: (tick, events, inputs) => { if (inputs[0]) used.push({ tick, buttons: inputs[0].buttons }); },
    });
    seatPlayers(h, ['a']);
    for (let i = 0; i < 400; i++) h.tick();
    assert.equal(h.phase, 'race');
    h.leave('a');
    for (let i = 0; i < 30; i++) h.tick();
    h.join('a');
    h.receive('a', NET_OP.HELLO, hello('A'));
    assert.equal(h.seats[0].pending, true);
    const now = h.raceTick;
    const frames = [
      controlsToIntentFrame(now + 2, { throttle: 1 }),
      controlsToIntentFrame(now - 3, { throttle: 1, itemPressed: true }),
    ];
    used.length = 0;
    h.receive('a', NET_OP.INPUT, encodeClientInput(0, frames));
    for (let i = 0; i < 10; i++) h.tick();
    assert.equal(h.seats[0].human, true, 'the player took over');
    assert.ok(used.length > 0);
    assert.ok(used.every((u) => (u.buttons & BTN_ITEM_PRESSED) === 0), 'no press from before the takeover fired');
  });

  it('still delivers a late press once the player is driving', () => {
    const used = [];
    const { h } = host({
      seatCount: 2,
      onTick: (tick, events, inputs) => { if (inputs[0]) used.push({ tick, buttons: inputs[0].buttons }); },
    });
    seatPlayers(h, ['a']);
    for (let i = 0; i < 400; i++) h.tick();
    const now = h.raceTick;
    used.length = 0;
    h.receive('a', NET_OP.INPUT, encodeClientInput(0, [controlsToIntentFrame(now - 2, { throttle: 1, itemPressed: true })]));
    h.tick();
    assert.ok(used.some((u) => u.buttons & BTN_ITEM_PRESSED), 'the late press is kept for a driving player');
  });
});
