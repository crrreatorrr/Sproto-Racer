// Friends and party trips on this page (src/hub/party.js): the way into the party's race room, the
// card when the party goes somewhere else, and a page that has nothing to do with either.
//
// The hub is the SDK's own mock with the real SDK in front of it. The room is the real match host, and
// the online screens are the real ones. Timers are the test's own.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mockArrival } from '@metaverse/hub-sdk/mock';

import { createParty, gameTitle, PARTY_VERSIONS, tripText } from '../src/hub/party.js';
import { createMatchHost } from '../src/net/match-host.js';
import { makeMatchLabel, NET_VERSION, RACER_SIM_VERSION } from '../src/net/protocol.js';
import { createOnlineFlow } from '../src/online/flow.js';
import { createRoomMemory } from '../src/online/room-memory.js';
import { createMockHub, openGame, signedOut } from './mock-visit.js';

const FRAME = 1 / 60;
const GAME = 'sproto-racer';
const settle = async (rounds = 12) => { for (let i = 0; i < rounds; i += 1) await new Promise((done) => setImmediate(done)); };
const tabStorage = (map = new Map()) => ({ map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, String(value)); }, removeItem: (key) => { map.delete(key); } });

function fakeClock() {
  let now = 0, next = 1;
  const due = new Map();
  const add = (fn, ms, every) => { due.set(next, { fn, at: now + ms, every }); return next++; };
  return {
    pending: () => due.size,
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const [id, timer] = [...due].sort((a, b) => a[1].at - b[1].at)[0] ?? [];
        if (!timer || timer.at > end) break;
        now = timer.at;
        if (timer.every) timer.at += timer.every; else due.delete(id);
        timer.fn();
      }
      now = end;
    },
    timers: { now: () => now, set: (fn, ms) => add(fn, ms, 0), clear: (id) => due.delete(id) },
    options: {
      now: () => now,
      setTimeout: (fn, ms) => add(fn, ms, 0), clearTimeout: (id) => due.delete(id),
      setInterval: (fn, ms) => add(fn, ms, ms), clearInterval: (id) => due.delete(id),
    },
  };
}

/** The hub's race room, on its realtime server. `refuse`: the next joins are answered with this. */
function raceRooms(hub, options = {}) {
  const rooms = { refuse: null, all: [], asked: [] };
  hub.realtime.registerMatch('sproto_racer', {
    init(params) {
      const state = { all: new Map(), d: null };
      state.host = createMatchHost({
        courseId: params.courseId ?? 'track02', laps: 1, seatCount: 3, minPlayers: 1, allowLateJoin: false, seed: 5, startDelayTicks: 6, awayTicks: 1e9,
        ...options, send: (user, op, data) => state.all.has(user) && state.d?.broadcast(op, data, [state.all.get(user)]),
      });
      rooms.all.push(state);
      return { state, label: makeMatchLabel({ open: false, players: 1 }) };
    },
    joinAttempt(state, who) {
      rooms.asked.push(who.userId);
      const reason = typeof rooms.refuse === 'function' ? rooms.refuse(who) : rooms.refuse;
      return reason ? { accept: false, reason } : { accept: true };
    },
    join(state, [who], d) { state.d = d; state.all.set(who.userId, who); state.host.join(who.userId, { name: who.username }); },
    leave(state, [who]) { state.all.delete(who.userId); state.host.leave(who.userId); },
    loop(state, messages) {
      for (const { sender, opCode, data } of messages) state.host.receive(sender.userId, opCode, data);
      state.host.tick();
    },
  });
  return rooms;
}

/** This game on one page of the mock hub, as main.js puts it together. */
function open(hub, page, { tab = tabStorage(), atMenu = true, change = () => {} } = {}) {
  const game = openGame(page);
  const clock = fakeClock();
  const p = { game, page, hub, tab, clock, atMenu, left: 0, held: [], screens: [], lines: [], match: null };
  const memory = createRoomMemory(tab);
  change(game);
  p.flow = createOnlineFlow({
    hub: game.handle, racer: () => ({ car: 'apex', driver: 'pip' }), courses: [{ id: 'track02', name: 'Crestline Ridge' }], courseId: () => 'track01',
    loadCourse() {}, memory, onMatch(match) { p.match = match; },
    onView(view) { const name = view?.screen ?? null; if (p.screens.at(-1) !== name) p.screens.push(name); },
    async connect() {
      const line = hub.realtime.connect({ userId: game.link.playerId, username: game.link.profile.name });
      p.lines.push(line);
      return line;
    },
    onAlone: () => p.party.playAlone(), ...clock.options,
  });
  p.memory = memory;
  p.party = createParty({
    hub: game.handle, visitKind: () => game.start.kind, kept: () => memory.read(), flow: p.flow, storage: tab,
    atMenu: () => p.atMenu, toMenu() { p.atMenu = true; }, leave() { p.left += 1; game.handle.leaveForHub(); },
    hold: (on) => p.held.push(on), timers: clock.timers,
  });
  void p.party.done.then(() => { p.done = true; });
  p.view = () => p.flow.view;
  return p;
}
/** Time goes by for the hub and all its pages. */
async function pass(seconds, ...pages) {
  const { hub } = pages[0];
  for (let i = 0; i < seconds * 10; i += 1) {
    hub.advance(100);
    hub.realtime.tick();
    for (const p of pages) { p.clock.advance(100); if (p.match) p.flow.frame(FRAME); }
    await settle(4);
  }
}
async function until(what, passed, ...pages) {
  for (let i = 0; i < 900; i += 1) {
    if (passed()) return;
    await pass(0.1, ...pages);
  }
  assert.fail(`never happened: ${what}. ${JSON.stringify(pages.map((p) => [p.view()?.screen, p.view()?.message]))}`);
}
const seatOf = async (hub, id) => (await hub.plaza('player-1').rpc('party.get')).party?.travel?.seats.find((seat) => seat.userId === id);
async function arrive(options, more) {
  const trip = await mockArrival({ game: GAME, size: 2, ...options });
  const rooms = raceRooms(trip.hub, more?.room);
  return { ...trip, rooms, p: open(trip.hub, trip.page, more) };
}

describe('arriving with the party', () => {
  it('tells the hub both versions, under the names its race room compares', async () => {
    assert.deepEqual(PARTY_VERSIONS, { version: NET_VERSION, simVersion: RACER_SIM_VERSION });
    for (const value of Object.values(PARTY_VERSIONS)) assert.equal(typeof value, 'string');
    const { hub, p } = await arrive();
    await until('in the lobby', () => p.done, p);
    assert.deepEqual(hub.calls('party.arrival').map((call) => call.body), [{ versions: { version: NET_VERSION, simVersion: RACER_SIM_VERSION } }]);
  });

  it('two pages meet in one room, and the course is the hub’s', async () => {
    const { hub, p, others, rooms, travelId } = await arrive();
    const friend = open(hub, others[0]);
    await until('both in the lobby', () => p.done && friend.done && [p, friend].every((one) => one.view()?.players?.length === 2), p, friend);
    assert.equal(rooms.all.length, 1);
    for (const one of [p, friend]) {
      assert.deepEqual(one.screens, ['party', 'lobby']);
      assert.deepEqual([one.view().kind, one.view().room.courseName], ['party', 'Crestline Ridge']);
      assert.deepEqual([one.party.arriving, one.party.card], [false, null]);
    }
    assert.deepEqual(hub.calls('party.arrived').map((call) => call.body), [{ travelId, ok: true }, { travelId, ok: true }]);
    assert.equal((await seatOf(hub, 'player-2')).state, 'joined');
  });

  it('holds the title only until the hub has answered', async () => {
    const { p } = await arrive({ state: 'wait' });
    await settle(40);
    assert.deepEqual(p.held, [true, false]);
    assert.deepEqual([p.view().screen, p.party.arriving, p.done], ['party', true, undefined], 'and shows the waiting line meanwhile');
    await until('in the lobby', () => p.done, p);
    assert.deepEqual([p.screens, p.held], [['party', 'lobby'], [true, false]]);
  });

  it('says nothing about parties when everyone just plays, or when there is no trip', async () => {
    const solo = await arrive({ state: 'solo' });
    await settle(40);
    assert.deepEqual([solo.p.done, solo.p.screens, solo.p.held], [true, [], [true, false]]);

    const hub = createMockHub();
    const none = open(hub, hub.page(GAME, { hash: await hub.enter(GAME) }));
    await settle(40);
    assert.deepEqual([none.done, none.screens, none.held, none.party.arriving], [true, [], [true, false], false]);
  });

  it('says why when the trip is over, or the account may not race online', async () => {
    const over = await arrive({ state: 'ended' });
    await settle(40);
    assert.deepEqual([over.p.done, over.p.screens, over.p.view().message.code], [true, ['blocked'], 'room_ended']);

    const { hub, p, travelId } = await arrive();
    hub.fail('party.arrival', 'offline', 0);
    p.game.api.rpc = ((rpc) => (id, body) => (id === 'party.arrival'
      ? Promise.resolve({ arrival: { travelId, game: GAME, room: 'private', state: 'ended', code: 'not_open', leaderId: 'player-1', seats: [], options: {} } }) : rpc(id, body)))(p.game.api.rpc);
    await settle(40);
    assert.equal(p.view().message.title, 'Online racing is not open for you yet');
    p.flow.back();
    assert.equal(p.view(), null, 'then the title');
    assert.equal(p.party.arriving, false);
  });

  it('gives the reason of the room, and leaves nothing open', async () => {
    const { hub, p, rooms } = await arrive();
    rooms.refuse = 'race_started';
    await until('the reason', () => p.done, p);
    assert.deepEqual([p.screens, p.view().message.code], [['party', 'blocked'], 'race_started']);
    assert.deepEqual(p.lines.map((line) => line.state), ['closed']);
    assert.deepEqual(await seatOf(hub, 'player-1').then(({ state, code }) => [state, code]), ['failed', 'race_started']);
  });

  it('a page that is out of date says so, and asks again after the reload', async () => {
    const { hub, page, p, rooms } = await arrive();
    rooms.refuse = 'version';
    await until('the reason', () => p.done, p);
    assert.deepEqual([p.view().message.code, p.view().message.action], ['version_mismatch', 'reload']);
    rooms.refuse = null;
    const again = open(hub, page.reload(), { tab: p.tab });
    await until('in the lobby', () => again.view()?.screen === 'lobby', again);
  });

  it('tries again after a lost connection and while the last race still holds the place', async () => {
    for (const reason of ['rt_connect_failed', 'already_in_match']) {
      const { p, rooms } = await arrive();
      const { joinParty } = p.flow;
      let tries = 0;
      p.flow.joinParty = (matchId) => (++tries < 3 ? Promise.reject(Object.assign(new Error(reason), { code: reason })) : joinParty(matchId));
      await until('in the lobby', () => p.done, p);
      assert.deepEqual([tries, p.screens, rooms.all.length], [3, ['party', 'lobby'], 1], reason);
    }
  });

  it('asks the hub for another room when this one ended on the way in', async () => {
    const { hub, p, rooms } = await arrive();
    rooms.refuse = () => { rooms.refuse = null; return 'ended'; };
    await until('in the lobby', () => p.done, p);
    assert.equal(hub.calls('party.arrival').length, 2);
    assert.deepEqual(p.screens, ['party', 'lobby']);
  });

  it('says that it did not work when the hub has a trip and never a room', async () => {
    const { hub, p } = await arrive();
    hub.fail('party.arrival', { error: 'room_failed', status: 500 }, 1000);
    await settle(40);
    assert.deepEqual([p.view()?.screen, p.held.at(-1)], ['party', false], 'the trip is known');
    await until('the reason', () => p.done, p);
    assert.deepEqual([p.screens, p.view().message.code], [['party', 'blocked'], 'room_failed']);
  });

  it('never speaks of a party to a player when the hub does not answer at all', async () => {
    const hub = createMockHub();
    const page = hub.page(GAME, { hash: await hub.enter(GAME) });
    hub.fail('party.arrival', 'timeout', 1000);
    const p = open(hub, page);
    await until('given up', () => p.done, p);
    assert.deepEqual([p.screens, p.view(), p.held], [[], null, [true, false]]);
  });
});

describe('Play alone', () => {
  it('ends the waiting, and the friends do not wait either', async () => {
    // With only two of them, the trip itself would be over.
    const { hub, p, rooms } = await arrive({ state: 'wait', size: 3 });
    await settle(40);
    p.flow.cancel();
    assert.deepEqual([p.view(), p.party.arriving], [null, false], 'at once');
    await settle(40);
    assert.equal((await seatOf(hub, 'player-1')).state, 'declined');
    await until('the SDK has ended', () => p.done, p);
    assert.deepEqual([p.screens, rooms.asked, p.lines.length], [['party', null], [], 0]);
  });

  /** From now on the first `times` that the page says "Stay here" fail with `code`. Returns how often the page has tried. */
  function deaf(p, times, code = 'offline') {
    const { rpc } = p.game.api;
    let tries = 0;
    p.game.api.rpc = (id, body) => (id === 'party.stay' && ++tries <= times
      ? Promise.reject(Object.assign(new Error(code), { code })) : rpc(id, body));
    return () => tries;
  }

  it('tells the hub again by itself when that was lost, so the friends do not wait', async () => {
    const { hub, p } = await arrive({ state: 'wait', size: 3 });
    await settle(40);
    const tries = deaf(p, 1);
    p.flow.cancel();
    await settle(40);
    assert.deepEqual([tries(), (await seatOf(hub, 'player-1')).state], [1, 'entered']);
    await pass(6, p);
    assert.deepEqual([tries(), (await seatOf(hub, 'player-1')).state], [2, 'declined']);
    await pass(60, p);
    assert.equal(tries(), 2, 'and then no more');
  });

  it('stops telling a hub that does not answer, or that has given the place away', async () => {
    for (const [code, times] of [['offline', 4], ['not_on_travel', 1]]) {
      const { p } = await arrive({ state: 'wait', size: 3 });
      await settle(40);
      const tries = deaf(p, 1000, code);
      p.flow.cancel();
      await pass(200, p);
      assert.equal(tries(), times, code);
      assert.equal(p.clock.pending(), 1, 'one timer, the SDK’s own');
    }
  });

  it('pressed just as the room answers, leaves that room again', async () => {
    const { hub, p, rooms } = await arrive();
    await until('on the way in', () => p.lines.length === 1, p);
    // The answer to "Stay here" takes a while: only then does the hub hear that the page is not in the room.
    const { rpc } = p.game.api;
    let answer;
    p.game.api.rpc = (id, body) => (id === 'party.stay' ? new Promise((done) => { answer = () => done(rpc(id, body)); }) : rpc(id, body));
    p.flow.cancel();
    await settle(40);
    assert.equal(hub.calls('party.arrived').length, 0);
    answer();
    await until('ended', () => p.done, p);
    await pass(3, p);
    assert.deepEqual([p.view(), p.screens.at(-1), p.lines.map((line) => line.state)], [null, null, ['closed']]);
    assert.equal(rooms.all[0]?.all.size ?? 0, 0, 'nobody is left in the room');
    assert.equal((await seatOf(hub, 'player-1')).state, 'declined');
    assert.equal(p.memory.read(), null);
  });

  it('holds after a reload, and the next visit from the plaza asks again', async () => {
    const { hub, page, p } = await arrive({ state: 'wait' });
    await settle(40);
    p.flow.cancel();
    await settle(40);
    const asked = hub.calls('party.arrival').length;
    const again = open(hub, page.reload(), { tab: p.tab });
    await settle(40);
    assert.equal(again.game.start.kind, 'resume');
    assert.deepEqual([again.done, again.held, hub.calls('party.arrival').length], [true, [], asked]);
    const later = open(hub, page.reload(await hub.enter(GAME, { player: 'player-1', confirm: true })), { tab: p.tab });
    await settle(40);
    assert.deepEqual([later.game.start.kind, later.held], ['portal', [true, false]]);
    // From then on a reload asks again, too.
    const reloaded = open(hub, later.page.reload(), { tab: p.tab });
    await settle(40);
    assert.deepEqual([reloaded.game.start.kind, reloaded.held], ['resume', [true, false]]);
  });
});

describe('a page that is loaded again', () => {
  it('goes back into its room by the room it remembers, not by the trip', async () => {
    const { hub, page, p } = await arrive();
    await until('in the lobby', () => p.done, p);
    const asked = hub.calls('party.arrival').length;
    const again = open(hub, page.reload(), { tab: p.tab });
    await settle(40);
    assert.deepEqual([again.party.goesFirst(), again.done, again.screens], [false, true, []], 'src/online/offered.js resumes it');
    assert.equal(hub.calls('party.arrival').length, asked);
  });

  it('goes back into another race that the player has begun since', async () => {
    const { hub, page, p, rooms } = await arrive();
    rooms.refuse = 'version';
    await until('the reason', () => p.done, p);
    // The hub keeps the place on the trip.
    const asked = hub.calls('party.arrival').length;
    p.flow.close();
    p.memory.write({ matchId: 'a-quick-race', code: null, kind: 'quick', inRace: true });
    const again = open(hub, page.reload(), { tab: p.tab });
    await settle(40);
    assert.deepEqual([again.done, again.held, hub.calls('party.arrival').length], [true, [], asked]);
  });

  it('stays out of a room that the player has left', async () => {
    const { hub, page, p } = await arrive();
    await until('in the lobby', () => p.done, p);
    p.flow.close();
    const asked = hub.calls('party.arrival').length;
    const again = open(hub, page.reload(), { tab: p.tab });
    await settle(40);
    assert.deepEqual([again.done, again.screens, hub.calls('party.arrival').length], [true, [], asked]);
  });

  it('puts the trip before a room from an earlier visit, and that room before nothing', async () => {
    const { p } = await arrive({ state: 'wait' }, { tab: remembering() });
    await settle(40);
    assert.deepEqual([p.party.goesFirst(), p.view().screen], [true, 'party']);

    const hub = createMockHub();
    const none = open(hub, hub.page(GAME, { hash: await hub.enter(GAME) }), { tab: remembering() });
    await settle(40);
    assert.deepEqual([none.party.goesFirst(), none.screens[0]], [true, 'checking'], 'no trip: back to the race it was in');
  });
  // The words themselves say "Reload the page", and a phone loads a page again by itself.
  it('asks for the trip again, and does not go into a room from an earlier visit', async () => {
    const cases = {
      'at the waiting line': { state: 'wait' },
      'the room says that the page is out of date': { refuse: 'version' },
      'the hub says that the page is out of date': { ask: { error: 'version_mismatch', status: 409 } },
      'the hub has no room yet': { ask: { error: 'room_failed', status: 500 } },
      'in a race of their own': { atMenu: false },
    };
    for (const [name, { state = 'ready', refuse = null, ask = null, atMenu = true }] of Object.entries(cases)) {
      const trip = await mockArrival({ game: GAME, size: 2, state });
      const rooms = raceRooms(trip.hub);
      rooms.refuse = refuse;
      if (ask) trip.hub.fail('party.arrival', ask, 1000);
      const p = open(trip.hub, trip.page, { tab: remembering(), atMenu });
      await settle(40);
      if (refuse) await until('the reason', () => p.done, p);
      assert.equal(p.memory.read(), null, name);
      rooms.refuse = null;
      if (ask) trip.hub.fail('party.arrival', ask, 0);
      const again = open(trip.hub, trip.page.reload(), { tab: p.tab });
      assert.equal(again.game.start.kind, 'resume');
      await until('in the lobby', () => again.done && again.view()?.screen === 'lobby', again);
      assert.deepEqual([again.screens, again.view().kind], [['party', 'lobby'], 'party'], name);
      assert.equal((await seatOf(trip.hub, 'player-1')).state, 'joined', name);
    }
  });

  it('keeps the room of a race that the player has begun before the hub answered', async () => {
    let answer;
    const { hub, page, p } = await arrive({}, {
      atMenu: false,
      change: ({ api }) => {
        const { rpc } = api;
        api.rpc = async (id, body) => { if (id === 'party.arrival') await new Promise((done) => { answer = done; }); return rpc(id, body); };
      },
    });
    await settle(40);
    p.flow.open();
    const place = { matchId: 'my-race', code: null, kind: 'quick', inRace: true };
    await settle(40);
    p.memory.write(place);
    answer();
    await settle(40);
    assert.equal(p.party.card?.here, true);
    assert.deepEqual(p.memory.read(), place);
    const asked = hub.calls('party.arrival').length;
    const again = open(hub, page.reload(), { tab: p.tab });
    await settle(40);
    assert.deepEqual([again.done, hub.calls('party.arrival').length], [true, asked]);
  });

  it('goes back into the room from the earlier visit when the trip is called off while it waits', async () => {
    const { p } = await arrive({ state: 'wait' }, { tab: remembering() });
    await settle(40);
    assert.equal(p.view().screen, 'party');
    p.game.api.rpc = ((rpc) => (id, body) => (id === 'party.arrival' ? Promise.resolve({ arrival: null }) : rpc(id, body)))(p.game.api.rpc);
    await until('over', () => p.done, p);
    await settle(40);
    assert.deepEqual(p.screens.slice(0, 3), ['party', null, 'checking']);
  });

  it('forgets that room when the player would rather play alone', async () => {
    const { p } = await arrive({ state: 'wait' }, { tab: remembering() });
    await settle(40);
    p.flow.cancel();
    await until('ended', () => p.done, p);
    assert.deepEqual([p.memory.read(), p.flow.resume(), p.view()], [null, false, null]);
  });

  function remembering() {
    const tab = tabStorage();
    createRoomMemory(tab, () => 0).write({ matchId: 'old', code: null, kind: 'quick', inRace: true });
    // The memory of the page under test runs on the real clock.
    createRoomMemory(tab).write({ matchId: 'old', code: null, kind: 'quick', inRace: true });
    return tab;
  }
});

describe('the card when the party goes somewhere else', () => {
  /** Two friends who play Racer by themselves, on a hub where they are in one party. */
  async function apart(options) {
    const { hub, p, others } = await arrive({ state: 'solo' }, options);
    await settle(40);
    await hub.plaza('player-1').rpc('party.travel', { cancel: true });
    const friend = open(hub, others[0]);
    await settle(40);
    return { hub, p, friend };
  }
  const travel = (hub, game = 'nobu') => hub.plaza('player-1').rpc('party.travel', { game }).then(({ party }) => party.travel.travelId);
  const beat = (p) => pass(50, p);

  it('comes with the next heartbeat and names the game', async () => {
    const { hub, friend } = await apart();
    assert.equal(friend.party.card, null);
    const travelId = await travel(hub);
    await beat(friend);
    assert.deepEqual(friend.party.card, { travelId, game: 'nobu', here: false });
    assert.equal(gameTitle('nobu'), 'NOBU: Saviour Dog');
    assert.equal(gameTitle('a-new-one'), 'another game');
    assert.equal(gameTitle('constructor'), 'another game');
    assert.equal(tripText(friend.party.card), 'Your party is going to NOBU: Saviour Dog.');
    assert.equal(tripText({ game: GAME, here: false }), 'Your party starts another race.', 'it is in this game already');
    assert.equal(tripText({ game: GAME, here: true }, true), 'Your party races here now. This race ends if you go.');
  });

  it('Stay here gives the place back, and the card does not return', async () => {
    const { hub, friend } = await apart();
    await travel(hub);
    await beat(friend);
    friend.party.stay();
    assert.equal(friend.party.card, null);
    await settle(20);
    assert.equal((await seatOf(hub, 'player-2')).state, 'declined');
    await beat(friend);
    assert.equal(friend.party.card, null);
    assert.equal(friend.left, 0);
  });

  it('tells the hub once more when the first word was lost', async () => {
    const { hub, friend } = await apart();
    await travel(hub);
    await beat(friend);
    hub.fail('party.stay', 'offline', 1000);
    friend.party.stay();
    // The page has given up telling it by itself.
    await pass(60, friend);
    hub.fail('party.stay', 'offline', 0);
    // Any news of the party.
    for (const open of ['friends', 'invite', 'friends']) {
      assert.deepEqual([(await seatOf(hub, 'player-2')).state, friend.party.card], ['held', null]);
      await hub.plaza('player-1').rpc('party.set', { open });
      await beat(friend);
      if ((await seatOf(hub, 'player-2')).state !== 'held') break;
    }
    assert.equal((await seatOf(hub, 'player-2')).state, 'declined');
    assert.equal(friend.party.card, null);
  });

  it('tells it once and not twice when news of the party come before the next try', async () => {
    const { hub, friend } = await apart();
    await travel(hub);
    await beat(friend);
    // The heartbeat brings the news 2 seconds from now, the next try would be in 5.
    const beats = () => hub.calls('social.beat').length;
    for (const before = beats(); beats() === before;) await pass(0.1, friend);
    await pass(43, friend);
    const { rpc } = friend.game.api;
    let tries = 0;
    friend.game.api.rpc = (id, body) => (id === 'party.stay' && ++tries === 1
      ? Promise.reject(Object.assign(new Error('offline'), { code: 'offline' })) : rpc(id, body));
    friend.party.stay();
    await hub.plaza('player-1').rpc('party.set', { open: 'friends' });
    await pass(3, friend);
    assert.deepEqual([tries, (await seatOf(hub, 'player-2')).state], [2, 'declined']);
    await pass(20, friend);
    assert.equal(tries, 2);
  });

  it('Go leaves by the way out of the game, which saves first', async () => {
    const { hub, friend } = await apart();
    await travel(hub);
    await beat(friend);
    friend.party.go();
    assert.equal(friend.left, 1);
    await settle(40);
    assert.match(friend.page.left(), /#from=sproto-racer/);
    assert.equal((await seatOf(hub, 'player-2')).state, 'held', 'the plaza goes on with it');
  });

  it('is gone when the session is over or the trip is called off', async () => {
    const { hub, friend } = await apart();
    await travel(hub);
    await beat(friend);
    friend.game.link.ended = 'session_closed';
    assert.equal(friend.party.card, null);
    friend.game.link.ended = null;
    assert.ok(friend.party.card);
    await hub.plaza('player-1').rpc('party.travel', { cancel: true });
    await beat(friend);
    assert.equal(friend.party.card, null);
  });

  it('asks a player who has begun a race of their own instead of taking them out of it', async () => {
    const { hub, p, travelId } = await arrive({}, { atMenu: false });
    await settle(40);
    assert.deepEqual([p.done, p.screens, p.party.card], [true, [], { travelId, game: GAME, here: true }]);
    p.party.go();
    assert.equal(p.left, 0);
    await until('in the lobby', () => p.view()?.screen === 'lobby', p);
    assert.deepEqual([p.atMenu, p.party.card], [true, null]);

    const other = await arrive({}, { atMenu: false });
    await settle(40);
    other.p.party.stay();
    await settle(20);
    assert.deepEqual([other.p.party.card, (await seatOf(other.hub, 'player-1')).state], [null, 'declined']);
    assert.ok(hub);
  });
});

describe('a page without parties', () => {
  it('asks a hub with the switches off for nothing, and holds nothing', async () => {
    const hub = createMockHub({ features: ['identity.v1', 'items.v1'] });
    const p = open(hub, hub.page(GAME, { hash: await hub.enter(GAME) }));
    await p.game.ready;
    assert.deepEqual([p.held, p.party.arriving, p.party.goesFirst()], [[], false, false]);
    await pass(100, p);
    assert.deepEqual([p.done, p.held, p.screens, p.party.card], [true, [], [], null]);
    // One question, which the SDK asks in case the list is from a bad moment. Nothing waits for it.
    assert.ok(hub.calls('party.arrival').length <= 1);
    for (const rpc of ['social.beat', 'party.get', 'party.arrived', 'party.stay']) assert.equal(hub.calls(rpc).length, 0, rpc);
  });

  it('is what a guest, a page opened directly and one without a network have', async () => {
    const hub = createMockHub();
    hub.player('visitor').guest = true;
    const guest = open(hub, hub.page(GAME, { hash: await hub.enter(GAME, { player: 'visitor' }) }));
    const direct = open(hub, hub.page(GAME));
    for (const p of [guest, direct]) {
      await pass(100, p);
      assert.deepEqual([p.done, p.held, p.screens, p.party.card, p.party.arriving, p.party.goesFirst()], [true, [], [], null, false, false], p.game.link.status);
      assert.equal(p.clock.pending(), 0, 'and no timer');
    }
    assert.equal(guest.game.link.status, 'guest');
    assert.deepEqual(hub.calls().filter(({ rpc }) => /^(party|social|friends)\./.test(rpc)), []);

    let held = 0;
    const link = signedOut();
    const offline = createParty({
      hub: { link, ready: Promise.resolve(link) }, visitKind: () => 'none', kept: () => null, flow: {}, storage: null,
      atMenu: () => true, toMenu() {}, leave() {}, hold: () => { held += 1; },
    });
    await offline.done;
    assert.deepEqual([held, offline.card, offline.arriving], [0, null, false]);
  });

  it('friends see a signed-in player here while the page is open', async () => {
    const hub = createMockHub();
    const p = open(hub, hub.page(GAME, { hash: await hub.enter(GAME) }));
    await settle(40);
    assert.ok(hub.calls('social.beat').length >= 1);
    const before = hub.calls('social.beat').length;
    await pass(100, p);
    assert.equal(hub.calls('social.beat').length, before + 2, 'every 45 seconds');
    assert.equal(p.clock.pending(), 1, 'one timer, the SDK’s own');
  });
});
