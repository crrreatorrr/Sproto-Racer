// Coming back in the middle of a race: a phone that locks, a hidden tab, a connection that stops
// carrying anything while the server still believes in it. And what the server says a player owns.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CARS, DRIVERS } from '../src/roster.js';
import { RACER_SIM_VERSION, NET_VERSION } from '../src/net/protocol.js';
import { createMatchHost } from '../src/net/match-host.js';
import { NET_OP, encodeClientInput } from '../src/net/wire.js';
import { decodeKeyframe, encodeKeyframe } from '../src/net/keyframe.js';
import { stateHash } from '../src/sim/hash.js';
import { controlsToIntentFrame } from '../src/sim/intent.js';
import { applySnapshot, captureSnapshot } from '../src/sim/snapshot.js';
import { createSimWorld } from '../src/sim/world.js';
import { createTestMatch } from './net-harness.js';

const agree = (m) => {
  for (const p of m.players) {
    assert.equal(p.ep.client.stats.hashMismatches, 0, `${p.id}: the same race as the server`);
    assert.ok(p.hashChecks.length > 5);
  }
};

describe('a player who goes silent while still connected', () => {
  it('is driven by the computer after three seconds and gets the same kart back with the first input', () => {
    const m = createTestMatch({ humans: 2, seatCount: 6, conditions: { latencyMs: 60, jitterMs: 10 } });
    m.start();
    m.net.runFor(9000);
    const [locked, other] = m.players;
    const seat = locked.ep.client.localSeat;
    const kart = () => m.host.world.state.actors[seat].kart;

    // The phone locks: the page stops, the socket does not.
    locked.ep.frame.pause(12000);
    m.net.runFor(2500);
    assert.equal(m.host.seats[seat].human, true, 'a short pause is only a pause');
    m.net.runFor(1500);
    assert.equal(m.host.seats[seat].human, false, 'the computer drives');
    assert.equal(m.host.seats[seat].owner, locked.id, 'the seat stays theirs');
    assert.equal(m.host.seats[seat].connected, true);
    const from = kart().s;
    m.net.runFor(5000);
    assert.ok(kart().s > from + 100, 'and it races on instead of standing on the track');
    assert.equal(other.ep.client.world.state.actors[seat].kind, 'ai');

    // Unlocked.
    m.net.runFor(3000 + 4000);
    assert.equal(m.host.seats[seat].human, true, 'theirs again');
    assert.equal(locked.ep.client.localSeat, seat, 'the same kart');
    assert.equal(other.ep.client.world.state.actors[seat].kind, 'remote');
    assert.equal(m.host.playerCount, 2);
    m.net.runFor(4000);
    m.settle();
    agree(m);
  });

  it('leaves no input held: what they were pressing stops with them', () => {
    const held = [];
    const m = createTestMatch({
      humans: 2, seatCount: 6, conditions: { latencyMs: 60, jitterMs: 10 },
      onHostTick: (_tick, _events, inputs) => held.push(inputs[m.players[0].ep.client.localSeat] ?? null),
    });
    m.start();
    m.net.runFor(9000);
    const [locked] = m.players;
    const seat = locked.ep.client.localSeat;
    // Flat out, with a button going down on every tick they still send.
    locked.ep.controls = () => ({ throttle: 1, steer: 1, itemPressed: true });
    m.net.runFor(500);
    const presses = { ...m.hostPresses[seat] };
    locked.ep.frame.pause(10000);
    m.net.runFor(200);
    const settled = { ...m.hostPresses[seat] };
    assert.ok(settled.item >= presses.item);
    m.net.runFor(9000);
    assert.deepEqual(m.hostPresses[seat], settled, 'no press is made up while they are away');
    assert.ok(held.at(-6 * 60) === null && held.at(-1) === null, 'and nothing they held steers the kart any more');
  });

  it('is shown as away to everyone meanwhile', () => {
    const m = createTestMatch({ humans: 2, seatCount: 6, conditions: { latencyMs: 60, jitterMs: 10 } });
    m.start();
    m.net.runFor(9000);
    const [locked, other] = m.players;
    const seat = locked.ep.client.localSeat;
    const seen = [];
    other.ep.transport.onMessage(({ opCode, data }) => {
      if (opCode === NET_OP.LOBBY) seen.push(JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)).players[seat].connected);
    });
    locked.ep.frame.pause(8000);
    m.net.runFor(7000);
    assert.deepEqual(seen, [false]);
    m.net.runFor(3000);
    assert.deepEqual(seen, [false, true]);
    // A drop while away, and back: not away any more.
    locked.ep.frame.pause(6000);
    m.net.runFor(5000);
    locked.ep.disconnect();
    m.net.runFor(500);
    locked.ep.reconnect();
    m.net.runFor(3000);
    assert.equal(seen.at(-1), true);
  });

  it('does not take the kart from someone who is there and does nothing', () => {
    const m = createTestMatch({ humans: 2, seatCount: 6, conditions: { latencyMs: 60, jitterMs: 10 } });
    m.start();
    m.net.runFor(5000);
    for (const p of m.players) p.driver.state.quiet = true;
    m.net.runFor(10000);
    assert.deepEqual(m.host.seats.slice(0, 2).map((s) => s.human), [true, true]);
  });

  it('keeps the kart through the stalls of a bad line', () => {
    const m = createTestMatch({ humans: 2, seatCount: 6, conditions: { latencyMs: 250, jitterMs: 60, stallChance: 0.004, stallMinMs: 300, stallMaxMs: 1200 } });
    m.start();
    let switches = 0;
    let before = [true, true];
    for (let i = 0; i < 300; i++) {
      m.net.runFor(100);
      if (m.host.phase !== 'race') continue;
      const now = m.host.seats.slice(0, 2).map((s) => s.human);
      if (now.join() !== before.join()) switches++;
      before = now;
    }
    assert.equal(switches, 0);
    m.settle();
    agree(m);
  });

  /** One lap for two karts. `locked` is the player behind, 350 m from the line when the page stops. */
  function lastMetres(gone) {
    const m = createTestMatch({ humans: 2, seatCount: 2, laps: 1, conditions: { latencyMs: 40 } });
    m.start();
    m.net.runFor(5000);
    const at = (p) => m.host.world.state.actors[p.ep.client.localSeat].kart.s;
    while (Math.max(...m.players.map(at)) < m.host.world.track.length - 350) m.net.runFor(100);
    const locked = at(m.players[0]) < at(m.players[1]) ? m.players[0] : m.players[1];
    const other = m.players.find((p) => p !== locked);
    gone(m, locked);
    while (m.host.world.state.firstFinishAt === null) m.net.runFor(50);
    assert.notEqual(m.host.world.state.actors[other.ep.client.localSeat].finish, null, 'the other player is home first');
    return { m, locked, other, end: () => { assert.ok(m.runRace(60)); return m.host.world.state.elapsed - m.host.world.state.firstFinishAt; } };
  }

  it('is waited for at the finish, and gets their place with a time', () => {
    const { m, locked, other, end } = lastMetres((_, p) => p.ep.frame.pause(1e9));
    assert.equal(m.host.phase, 'race', 'the others are not sent to the results over their head');
    const waited = end();
    assert.ok(waited < 25, `not longer than for anyone else: ${waited}`);
    const seat = locked.ep.client.localSeat;
    const row = m.host.results.standings.find((r) => r.seat === seat);
    assert.notEqual(row.finishUs, null, 'the kart came home');
    assert.equal(row.human, false, 'the computer drove it home');
    agree({ players: [other] });
    assert.equal(other.ep.client.world.state.done, true, 'and the other page ended on the same tick');
    assert.equal(other.ep.client.world.state.tick, m.host.world.state.tick);
  });

  // Someone who comes back meanwhile is sent the state of the race. It has to say which karts are
  // waited for: otherwise that page ends the race while everybody else is still racing.
  it('is waited for on a page that gets the state of the race now, too', () => {
    const race = () => {
      const world = createSimWorld({ courseId: 'track01', seed: 7, laps: 1, finishRule: 'all_humans', seats: [{ kind: 'remote' }, { kind: 'ai' }] });
      world.state.countdown = 0;
      return world;
    };
    const sent = (world) => decodeKeyframe(encodeKeyframe(captureSnapshot(world)));
    const toTheEnd = (world) => {
      for (let i = 0; i < 60 * 30 && !world.state.done; i++) world.step({});
      assert.equal(world.state.done, true);
      return [world.state.tick, stateHash(world)];
    };
    const host = race();
    const [here, silent] = host.state.actors;
    silent.awaited = true;
    for (const [actor, metres] of [[here, 1], [silent, 60]]) Object.assign(actor.kart, { s: host.track.length - metres, x: 0, speed: 30 });
    while (here.finish === null) host.step({});
    assert.equal(host.state.done, false, 'the race waits');

    const page = race();
    applySnapshot(page, sent(host));
    const later = race();
    later.state.actors[1].awaited = true;
    silent.awaited = false; // Their connection went as well: nobody waits any more.
    applySnapshot(later, sent(host));
    silent.awaited = true;
    const end = toTheEnd(host);
    assert.notEqual(silent.finish, null, 'until that kart is home');
    assert.deepEqual(toTheEnd(page), end, 'and the page ends on the same tick');
    assert.ok(toTheEnd(later)[0] < end[0], 'a page that waited stops waiting when it is told so');
  });

  it('does not hold the race up once the connection is gone', () => {
    const { m, end } = lastMetres((match, p) => { p.ep.frame.pause(1e9); match.net.runFor(4000); p.ep.disconnect(); });
    m.net.runFor(500);
    assert.ok(end() < 1, 'the race is over with the last player who is there');
  });

  it('finishes a race that nobody drives any more', () => {
    // Both pages hidden for good: the race still ends with a result, and nobody is credited with it.
    const m = createTestMatch({ humans: 2, seatCount: 6, laps: 1, conditions: { latencyMs: 40 } });
    m.start();
    m.net.runFor(6000);
    for (const p of m.players) p.ep.frame.pause(1e9);
    assert.ok(m.runRace(240), 'the race ends');
    assert.ok(m.host.results.standings.every((row) => row.finishUs !== null), 'every kart came home');
    assert.ok(m.host.results.standings.every((row) => !row.human), 'the computer drove them');
  });
});

describe('how much of the race a player drove', () => {
  /** One lap with two players and a computer kart. `during(m, p, seat)` is what happens to one of them, whose row it returns. */
  function lap(during) {
    const m = createTestMatch({ humans: 2, seatCount: 3, laps: 1, conditions: { latencyMs: 40, jitterMs: 10 } });
    m.start();
    const [p, other] = m.players;
    while (m.host.phase === 'lobby') m.net.runFor(1000 / 60);
    const seatOf = (id) => m.host.seats.find((s) => s.owner === id).id;
    during(m, p, seatOf(p.id));
    assert.ok(m.runRace(240));
    const row = (id) => m.host.results.standings.find((r) => r.seat === seatOf(id));
    for (const { finishUs, raceTicks } of m.host.results.standings) {
      const ticks = finishUs === null ? m.host.world.state.elapsed * 60 : Math.ceil(finishUs * 60 / 1e6);
      assert.equal(raceTicks, Math.round(ticks), 'from GO to the line, or to the end of the race');
    }
    agree({ players: [other] });
    assert.deepEqual([row(other.id).human, row(other.id).drivenTicks], [true, row(other.id).raceTicks], 'the other player drove all of it');
    assert.deepEqual([row(null).human, row(null).drivenTicks], [false, 0], 'nobody drove the computer kart');
    return row(p.id);
  }
  const missed = (row) => (row.raceTicks - row.drivenTicks) / 60;

  it('is almost nothing when the computer drove and one input came just before the line', () => {
    const row = lap((m, p, seat) => {
      p.ep.frame.pause(1e9);
      const { state, track } = m.host.world;
      while (state.actors[seat].kart.s < track.length - 5) m.net.runFor(1000 / 60);
      m.host.receive(p.id, NET_OP.INPUT, encodeClientInput(seat, [controlsToIntentFrame(m.host.raceTick, { throttle: 1 })]));
    });
    assert.equal(row.human, true, 'they were at the wheel at the line');
    assert.ok(row.drivenTicks > 0 && row.drivenTicks < 30, `${row.drivenTicks} of ${row.raceTicks}`);
  });

  it('leaves out the time a phone was locked, also while the kart only rolled on', () => {
    const row = lap((m, p) => { m.net.runFor(20000); p.ep.frame.pause(6000); });
    assert.equal(row.human, true);
    assert.ok(missed(row) > 5 && missed(row) < 6.5, `${missed(row)} s`);
  });

  it('goes on counting for a player who comes back after a reload', () => {
    const row = lap((m, p) => {
      m.net.runFor(20000);
      p.ep.disconnect();
      p.ep.frame.stop();
      m.net.runFor(5000);
      m.match.connect(p.id, { latencyMs: 40 }, { hello: { car: 'apex', driver: 'sproto', name: 'Player 0' }, controls: p.driver.controls });
    });
    assert.equal(row.human, true);
    assert.ok(row.drivenTicks > 60 * 60, 'before and after');
    assert.ok(missed(row) > 4.5 && missed(row) < 7, `${missed(row)} s`);
  });

  it('is nothing for a player who was ready and never drove', () => {
    const row = lap((m, p) => p.ep.frame.pause(1e9));
    assert.deepEqual([row.human, row.name, row.drivenTicks], [false, 'Player 0 (CPU)', 0]);
  });
});

describe('what the server says a player owns', () => {
  const car = CARS[1].id;
  const driver = DRIVERS[1].id;
  const unlockTable = [
    { relic: 'cones_tip', kind: 'car', id: car },
    { relic: 'dragon_scale', kind: 'character', id: driver },
  ];
  const free = { car: CARS[0].id, driver: DRIVERS[0].id };

  function room(options = {}) {
    const sent = [];
    const host = createMatchHost({ courseId: 'track01', unlockTable, send: (id, op, data) => sent.push([id, op, data]), ...options });
    const hello = (id, choice) => {
      sent.length = 0;
      host.receive(id, NET_OP.HELLO, JSON.stringify({ v: NET_VERSION, sim: RACER_SIM_VERSION, ...free, ...choice }));
      const answer = sent.find(([to, op]) => to === id && (op === NET_OP.WELCOME || op === NET_OP.ERROR));
      return answer[1] === NET_OP.WELCOME ? 'welcome' : JSON.parse(answer[2]).error;
    };
    return { host, hello };
  }

  it('lets the owner race a locked car and driver, and nobody else', () => {
    const { host, hello } = room();
    host.join('owner', { name: 'Owner', relics: ['dragon_scale', 'cones_tip'] });
    host.join('half', { name: 'Half', relics: ['cones_tip'] });
    host.join('none', { name: 'None', relics: [] });
    host.join('unsaid', { name: 'Unsaid' });
    assert.equal(hello('owner', { car, driver }), 'welcome');
    assert.equal(hello('half', { car }), 'welcome');
    assert.equal(hello('half', { driver }), 'locked_driver');
    assert.equal(hello('none', { car }), 'locked_car');
    assert.equal(hello('unsaid', { car }), 'locked_car');
    assert.equal(hello('none', {}), 'welcome', 'the free ones stay free');
  });

  it('never takes the player at their word', () => {
    const { host, hello } = room();
    host.join('p', { name: 'P', relics: [] });
    assert.equal(hello('p', { car, relics: ['cones_tip'] }), 'locked_car');
    assert.equal(hello('p', { car, ownedRelics: ['cones_tip'] }), 'locked_car');
  });

  it('survives a list that is not one', () => {
    const { host, hello } = room();
    for (const [i, relics] of [null, 'cones_tip', { 0: 'cones_tip' }, [null, 7, {}]].entries()) {
      host.join('p' + i, { relics });
      assert.equal(hello('p' + i, { car }), 'locked_car');
    }
  });

  it('lets an owner whose connection dropped back into the race in that car', () => {
    const { host, hello } = room();
    host.join('owner', { relics: ['cones_tip'] });
    assert.equal(hello('owner', { car }), 'welcome');
    host.receive('owner', NET_OP.READY, '{"ready":true}');
    for (let i = 0; i < 300; i++) host.tick();
    assert.equal(host.phase, 'race');
    host.leave('owner');
    // The car was checked when it was chosen. Coming back does not ask again.
    host.join('owner');
    assert.equal(hello('owner', { car }), 'welcome');
    assert.equal(host.seats[0].car, car);
  });

  it('checks against the shipped table, where nothing is locked yet', () => {
    const { host, hello } = room({ unlockTable: undefined });
    host.join('p');
    assert.equal(hello('p', { car, driver }), 'welcome');
  });
});

describe('a lobby that waits for a group', () => {
  it('does not take somebody else for the one who is missing', () => {
    const sent = [];
    const host = createMatchHost({ courseId: 'track01', minPlayers: 2, expected: ['a', 'b'], send: (id, op, data) => sent.push([id, op, data]) });
    const come = (id) => {
      host.join(id, { name: id });
      host.receive(id, NET_OP.HELLO, JSON.stringify({ v: NET_VERSION, sim: RACER_SIM_VERSION, car: CARS[0].id, driver: DRIVERS[0].id }));
      host.receive(id, NET_OP.READY, '{"ready":true}');
    };
    come('a');
    come('late');
    assert.equal(host.phase, 'lobby', 'two are ready, but one of the group is on the way');
    come('b');
    assert.equal(host.phase, 'starting');
  });
});
