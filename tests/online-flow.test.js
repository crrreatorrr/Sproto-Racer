// What the online screens are told (src/online/flow.js), who is in the room (src/online/live-match.js)
// and what it says when it goes wrong (src/online/messages.js).
//
// The hub here is a fake that answers when the test says so. Its rooms run the real match host, and
// this player's side is the real lobby client, runner and simulation. Time is the test's own: nothing
// waits for a real clock.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createMockRealtimeServer } from '@metaverse/hub-sdk/mock';

import { createMatchHost } from '../src/net/match-host.js';
import { makeMatchLabel, NET_VERSION, RACER_SIM_VERSION, RPC_IDS } from '../src/net/protocol.js';
import { VERSION_RPC } from '../src/net/hub-lobby.js';
import { encodeJson, NET_OP } from '../src/net/wire.js';
import { createOnlineFlow } from '../src/online/flow.js';
import { createRoster } from '../src/online/live-match.js';
import { createRoomMemory } from '../src/online/room-memory.js';
import { codeOf, messageFor, partyMessageFor } from '../src/online/messages.js';
import { createRng } from '../src/sim/rng.js';

const FRAME = 1 / 60;
const settle = () => new Promise((resolve) => setImmediate(resolve));
const failing = (code) => Object.assign(new Error(code), { code });
const bytes = (data) => (typeof data === 'string' ? new TextEncoder().encode(data) : data);
const hello = (car = 'pogo', driver = 'rook') => encodeJson({ v: NET_VERSION, sim: RACER_SIM_VERSION, car, driver });
const COURSES = [{ id: 'track01', name: 'Test Track 01' }, { id: 'track02', name: 'Crestline Ridge' }, { id: 'track99', name: 'Not on the server' }];

function listeners() {
  const set = new Set();
  return {
    on: (cb) => { set.add(cb); return () => set.delete(cb); },
    emit: (value) => { for (const cb of [...set]) cb(value); },
    get size() { return set.size; },
  };
}

function fakeClock() {
  let now = 0;
  let next = 1;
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
        if (timer.every) timer.at += timer.every;
        else due.delete(id);
        timer.fn();
      }
      now = end;
    },
    options: {
      now: () => now,
      setTimeout: (fn, ms) => add(fn, ms, 0),
      clearTimeout: (id) => due.delete(id),
      setInterval: (fn, ms) => add(fn, ms, ms),
      clearInterval: (id) => due.delete(id),
    },
  };
}

/** The hub as this account ('me', called Nova) meets it. Everything asked of it is in `log`. */
function fakeHub() {
  const gates = new Map();
  let wire = [];
  let seq = 0;
  const hub = {
    status: { enabled: true, version: NET_VERSION, simVersion: RACER_SIM_VERSION, courses: ['track01', 'track02'], seats: 3, maxSeats: 6, laps: 1 },
    online: 7,
    log: [],
    lines: [],
    rooms: [],
    tickets: new Set(),
    refuse: new Map(), // name of a call -> code
    listed: null, // the open room the match list shows
    catches: false,
    names: () => hub.log.map(([name]) => name),
    details: (name) => hub.log.filter((entry) => entry[0] === name).map((entry) => entry[1]),
    /** Answers to `name` wait until the returned function is called. */
    hold(name) {
      let open = null;
      gates.set(name, new Promise((resolve) => { open = resolve; }));
      return async () => { gates.delete(name); open(); await settle(); };
    },
    async call(name, detail, answer) {
      hub.log.push([name, detail]);
      await gates.get(name);
      if (hub.refuse.has(name)) throw failing(hub.refuse.get(name));
      return answer();
    },
    /** One server tick, and everything that was on its way arrives. */
    tick() {
      const arriving = wire;
      wire = [];
      for (const deliver of arriving) deliver();
      for (const room of hub.rooms) if (!room.gone) room.host.tick();
    },
    room(options = {}) {
      const room = fakeRoom(options);
      hub.rooms.push(room);
      return room;
    },
    /** The queue has a group: `room` or, without one, only a relay token. */
    async match(room) {
      const [ticket] = hub.tickets;
      hub.tickets.delete(ticket);
      hub.lines.at(-1).matched.emit({ ticket, matchId: room?.matchId ?? null, token: room ? null : 'relay' });
      await settle();
    },
    connect() {
      const line = fakeLine();
      hub.lines.push(line);
      return line;
    },
  };

  function fakeRoom({ code = null, silent = false, crowded = false, ...options }) {
    const host = createMatchHost({
      courseId: 'track01', laps: 1, seatCount: 3, minPlayers: 2, allowLateJoin: false, seed: 11,
      startDelayTicks: 6, raceTimeLimitSeconds: 0.5,
      // The guests here never send an input, and are not away for it.
      awayTicks: 1e9,
      ...options,
      send(user, op, data) {
        const { handle } = room;
        if (user === 'me' && handle && !room.dead) wire.push(() => handle.arrive(op, bytes(data)));
      },
    });
    const room = {
      matchId: 'room-' + ++seq,
      code,
      host,
      gone: false,
      dead: false, // still there, but nobody hears from it
      handle: null, // the place of this account: a handle of this page, or `elsewhere`
      handles: [], // every handle this page ever had
      asks: 0, // how often this page asked to race again
      /** matchJoinAttempt and matchJoin of the hub: a second socket of the account takes its place over. */
      enter(handle) {
        if (room.gone) throw failing('match_not_found');
        const seated = host.seats.some((seat) => seat.owner === 'me');
        if (host.phase !== 'lobby' && !seated) throw failing('match_rejected:race_started');
        if (crowded) throw failing('match_rejected:match_full');
        if (!room.handle) host.join('me', { name: 'Nova' });
        room.handle = handle;
      },
      /** The hub has noticed that this handle's socket is gone. The place it lost before is not its to give up. */
      miss(handle) {
        if (room.handle !== handle) return;
        room.handle = null;
        host.leave('me');
      },
      guest(name, car, driver) {
        host.join(name, { name });
        host.receive(name, NET_OP.HELLO, hello(car, driver));
        return {
          ready: (ready = true) => host.receive(name, NET_OP.READY, encodeJson({ ready })),
          leave: () => host.leave(name),
          back() { host.join(name, { name }); host.receive(name, NET_OP.HELLO, hello(car, driver)); },
        };
      },
      /** The server's last word to this player, then the end of the match. */
      end(error) {
        const { handle } = room;
        room.gone = true;
        if (error) room.tell(NET_OP.ERROR, { error });
        wire.push(() => handle.shut('ended'));
      },
      /** Another tab of the account joins. Nakama tells this one nothing. */
      takeOver() { room.handle = elsewhere; },
      kick() { const { handle } = room; room.takeOver(); handle.shut('kicked'); },
      tell(op, value) { const { handle } = room; wire.push(() => handle.arrive(op, bytes(encodeJson(value)))); },
      get inside() { return room.handles.some((handle) => handle.state !== 'closed'); },
      get count() { return host.lobby().length; },
    };
    const elsewhere = { arrive() {} };
    room.join = (line) => {
      const on = { message: listeners(), presence: listeners(), rejoin: listeners(), close: listeners() };
      const handle = {
        matchId: room.matchId, label: null, self: { userId: 'me' }, presences: [], state: 'open',
        send(op, data) {
          if (handle.state !== 'open') return false;
          if (op === NET_OP.REMATCH) wire.push(() => { room.asks++; });
          wire.push(() => { if (room.handle === handle && !silent && !room.dead) host.receive('me', op, bytes(data)); });
          return true;
        },
        onMessage: on.message.on, onPresence: on.presence.on, onRejoin: on.rejoin.on, onClose: on.close.on,
        async leave() {
          if (handle.state === 'closed') return;
          hub.log.push(['leave', room.matchId]);
          handle.shut('left');
          room.miss(handle);
        },
        arrive(op, data) {
          if (handle.state !== 'open') return;
          try {
            on.message.emit({ opCode: op, data });
          } catch (err) {
            // The SDK keeps going too, but here it is a fault unless the test asked for it.
            if (!hub.catches) throw err;
          }
        },
        /** The SDK's re-join. `slow`: the hub lets the player in, but its answer comes too late. */
        rejoin(slow) {
          try {
            room.enter(handle);
            if (slow) throw failing('rt_timeout');
          } catch {
            handle.shut('rejoin_failed');
            return;
          }
          handle.state = 'open';
          on.rejoin.emit();
        },
        shut(reason) {
          handle.state = 'closed';
          line.handles.delete(handle);
          on.close.emit(reason);
        },
        miss: () => room.miss(handle),
        listening: () => on.message.size + on.presence.size + on.rejoin.size + on.close.size,
      };
      room.enter(handle);
      room.handles.push(handle);
      line.handles.add(handle);
      return handle;
    };
    return room;
  }

  function fakeLine() {
    const state = listeners();
    const error = listeners();
    const matched = listeners();
    const set = (next) => { line.state = next; state.emit(next); };
    let hungUp = 0;
    const byId = (id) => {
      const room = hub.rooms.find((entry) => entry.matchId === id);
      if (!room) throw failing('match_not_found');
      return room.join(line);
    };
    const rpcs = {
      [VERSION_RPC]: () => ({ ...hub.status }),
      [RPC_IDS.ONLINE_COUNT]: () => ({ count: hub.online }),
      [RPC_IDS.ROOM_CREATE]: ({ courseId }) => {
        const { matchId, code } = hub.room({ code: 'ABC234', courseId });
        return { matchId, code };
      },
      [RPC_IDS.ROOM_JOIN]: ({ code }) => {
        const room = hub.rooms.find((entry) => entry.code === code);
        if (!room) throw failing('room_not_found');
        return { matchId: room.matchId };
      },
    };
    const line = {
      state: 'idle',
      handles: new Set(),
      matched,
      connect() {
        const before = hungUp;
        return hub.call('connect', undefined, () => {
          if (before !== hungUp) throw failing('rt_closed');
          set('open');
        });
      },
      disconnect() {
        hungUp++;
        for (const handle of [...line.handles]) { handle.shut('left'); handle.miss(); }
        hub.tickets.clear();
        set('closed');
      },
      rpc: (id, body) => hub.call(id, body, () => rpcs[id](body)),
      joinMatch: ({ matchId }) => hub.call('join', matchId, () => byId(matchId)),
      joinMatchByQuery: () => hub.call('list', undefined, () => hub.listed?.join(line) ?? null),
      addMatchmaker: (request) => hub.call('queue', request, () => {
        const ticket = 'ticket-' + ++seq;
        hub.tickets.add(ticket);
        return { ticket };
      }),
      async removeMatchmaker(ticket) { hub.tickets.delete(ticket); },
      onState: state.on, onError: error.on, onMatchmakerMatched: matched.on,
      listening: () => state.size + error.size + matched.size,
      /** `noticed`: whether the hub knows that this socket is gone. It can take a while. */
      drop({ noticed = true } = {}) {
        for (const handle of line.handles) {
          handle.state = 'reconnecting';
          if (noticed) handle.miss();
        }
        set('reconnecting');
      },
      // In the SDK's order: matches are back before 'open', and closed only after 'closed'.
      back({ slow = false } = {}) { for (const handle of [...line.handles]) handle.rejoin(slow); set('open'); },
      giveUp() { const lost = [...line.handles]; set('closed'); for (const handle of lost) handle.shut('rejoin_failed'); },
    };
    return line;
  }
  return hub;
}

/** The flow on a page: what it showed, what it was given to drive, and the page's frames. */
function page(options = {}) {
  const hub = options.hub ?? fakeHub();
  const clock = fakeClock();
  const link = { status: 'connected', failure: '', ...options.link };
  const racer = { car: 'apex', driver: 'pip' };
  const t = {
    hub, clock, link, racer,
    views: [],
    match: null,
    order: [],
    loads: [],
    loadCourse: options.loadCourse ?? (() => {}),
    get line() { return hub.lines.at(-1); },
    get room() { return hub.rooms.at(-1); },
    get view() { return t.flow.view; },
    get screens() { return t.views.map((view) => view?.screen ?? null).filter((name, i, all) => name !== all[i - 1]); },
    frame() {
      clock.advance(1000 * FRAME);
      hub.tick();
      if (!t.match) return;
      // As main.js does it: the race is moved on by the page, the lobby by the flow.
      if (t.view?.screen === 'race') t.match.runner.advance(FRAME, () => ({ steer: 0, throttle: 1 }));
      t.flow.frame(FRAME);
    },
    async play(seconds) {
      for (let i = 0; i < seconds * 60; i++) { t.frame(); await settle(); }
    },
    async until(what, passed, seconds = 20) {
      for (let i = 0; i < seconds * 60; i++) {
        if (passed()) return;
        t.frame();
        await settle();
      }
      assert.fail(`never happened: ${what}. The screen is ${t.view?.screen}, ${JSON.stringify(t.view?.message ?? t.view?.note)}`);
    },
    on: (screen) => t.until(screen, () => t.view?.screen === screen),
  };
  t.flow = createOnlineFlow({
    hub: { ready: options.ready ?? Promise.resolve(), link },
    racer: () => ({ ...racer }),
    title: options.title,
    courses: COURSES,
    courseId: () => options.courseId ?? 'track02',
    loadCourse: (id) => { t.loads.push(id); return t.loadCourse(id); },
    createWorld: options.createWorld,
    memory: options.memory,
    onWin: options.onWin,
    onAlone: options.onAlone,
    onView(view) { t.views.push(view); t.order.push(view ? view.screen : 'closed'); },
    onMatch(match) { t.match = match; t.order.push(match ? 'match' : 'no match'); },
    connect: options.connect ?? (() => hub.call('sign in', undefined, () => hub.connect())),
    ...clock.options,
  });
  return t;
}

async function openMenu(options) {
  const t = page(options);
  t.flow.open();
  await settle();
  assert.equal(t.view.screen, 'menu');
  return t;
}
/** In a private room of this player's own, with Rook in it. */
async function inRoom(options) {
  const t = await openMenu(options);
  t.flow.create('track01');
  await t.on('lobby');
  t.rook = t.room.guest('Rook');
  await t.until('both are in the lobby with the circuit loaded', () => t.view.players.length === 2 && t.view.courseReady);
  return t;
}
/** Found by the queue: a public room that Rook is in already. */
async function inQuickRoom(options, room) {
  const t = await openMenu(options);
  t.flow.find();
  await settle();
  const found = t.hub.room(room);
  t.rook = found.guest('Rook');
  await t.hub.match(found);
  await t.until('both are in the lobby with the circuit loaded', () => t.view.players.length === 2 && t.view.courseReady);
  return t;
}
async function start(t) {
  t.rook.ready();
  t.flow.ready(true);
  await t.on('race');
  return t;
}
const names = (view) => view.players.map((player) => player.name);
const mine = (view) => view.players.find((player) => player.me);

/** Nothing of an online visit may outlive it. */
function assertNothingLeft(t, when) {
  assert.equal(t.view, null, when);
  assert.equal(t.views.at(-1), null, when);
  assert.equal(t.match, null, `${when}: a match is still being driven`);
  assert.equal(t.clock.pending(), 0, `${when}: a timer is still running`);
  assert.equal(t.hub.tickets.size, 0, `${when}: still in the queue`);
  for (const line of t.hub.lines) {
    assert.equal(line.state, 'closed', `${when}: still connected`);
    assert.equal(line.listening(), 0, `${when}: still listening to the connection`);
  }
  for (const room of t.hub.rooms) {
    assert.equal(room.inside, false, `${when}: still in ${room.matchId}`);
    for (const handle of room.handles) assert.equal(handle.listening(), 0, `${when}: still listening to ${room.matchId}`);
  }
}

describe('opening the online menu', () => {
  it('sends a player without a hub session to sign in, and connects to nothing', async () => {
    for (const status of ['offline', 'connecting']) {
      const t = page({ link: { status } });
      t.flow.open();
      await settle();
      assert.equal(t.view.screen, 'blocked');
      assert.equal(t.view.message.code, 'not_signed_in');
      assert.equal(t.view.message.action, 'signin');
      assert.deepEqual(t.hub.log, []);
      t.flow.close();
      assertNothingLeft(t, status);
    }
  });

  it('says what went wrong with a visit that failed', async () => {
    for (const [failure, code] of [['session', 'signin_session'], ['link', 'signin_link'], ['offline', 'signin_offline'], ['new kind', 'signin_other'], ['', 'signin_other']]) {
      const t = page({ link: { status: 'error', failure } });
      t.flow.open();
      await settle();
      assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['blocked', code, 'signin']);
    }
  });

  it('asks for a new sign-in when the session has ended, also while saves go on', async () => {
    const t = page({ link: { status: 'connected', ended: { reason: 'superseded', savesContinue: true } } });
    t.flow.open();
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['blocked', 'session_closed', 'signin']);
    assert.deepEqual(t.hub.log, []);
  });

  it('waits for the sign-in that is under way', async () => {
    let signedIn = null;
    const t = page({ link: { status: 'connecting' }, ready: new Promise((resolve) => { signedIn = resolve; }) });
    t.flow.open();
    await settle();
    assert.equal(t.view.screen, 'checking');
    t.link.status = 'guest';
    signedIn();
    await settle();
    assert.deepEqual(t.screens, ['checking', 'menu']);
  });

  it('takes a session that is gone as not signed in', async () => {
    const t = page({ connect: async () => null });
    t.flow.open();
    await settle();
    assert.equal(t.view.message.code, 'not_signed_in');
  });

  it('shows the racer, the circuits the server has, and how many are online', async () => {
    const t = await openMenu();
    assert.deepEqual(t.view.racer, { car: 'Apex', driver: 'Pip' });
    assert.deepEqual(t.view.courses.map((course) => course.id), ['track01', 'track02']);
    assert.equal(t.view.courseId, 'track02');
    assert.equal(t.view.playersOnline, 7);
    assert.equal(t.view.message, null);

    t.hub.online = 9;
    t.clock.advance(15000);
    await settle();
    assert.equal(t.view.playersOnline, 9);
    t.hub.refuse.set(RPC_IDS.ONLINE_COUNT, 'rpc_failed');
    t.clock.advance(15000);
    await settle();
    assert.equal(t.view.screen, 'menu', 'a number that cannot be read is not a problem');
    assert.equal(t.view.playersOnline, 9);

    const asked = t.hub.names().filter((name) => name === RPC_IDS.ONLINE_COUNT).length;
    t.flow.showCreate();
    t.clock.advance(60000);
    await settle();
    assert.equal(t.hub.names().filter((name) => name === RPC_IDS.ONLINE_COUNT).length, asked, 'only the menu asks');
  });

  it('picks a circuit the server has when the one on the page is not there', async () => {
    const t = await openMenu({ courseId: 'track99' });
    assert.equal(t.view.courseId, 'track01');
  });

  it('shows the new racer after the garage, without asking the hub again', async () => {
    const t = await openMenu();
    const asked = t.hub.log.length;
    t.racer.car = 'gecko';
    t.flow.open();
    assert.deepEqual([t.view.screen, t.view.racer.car], ['menu', 'Gecko']);
    assert.equal(t.hub.log.length, asked);
    assert.equal(t.hub.lines.length, 1);
  });
});

describe('when there is no online racing', () => {
  it('asks nothing but the version when the switch is off, and looks again on request', async () => {
    const t = page();
    t.hub.status.enabled = false;
    t.flow.open();
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code], ['blocked', 'online_off']);
    assert.deepEqual(t.hub.names(), ['sign in', 'connect', VERSION_RPC]);
    assert.equal(t.line.state, 'closed');
    assert.equal(t.clock.pending(), 0);

    for (const press of ['find', 'showCreate', 'create', 'showCode', 'join', 'again', 'leave', 'ready']) t.flow[press]('ABC234');
    await settle();
    assert.equal(t.view.screen, 'blocked', 'nothing starts from here');
    assert.equal(t.hub.log.length, 3);

    t.hub.status.enabled = true;
    t.flow.retry();
    await settle();
    assert.deepEqual(t.screens, ['checking', 'blocked', 'checking', 'menu']);
  });

  it('tells an old page from an old server', async () => {
    const [newer, older] = [1, -1].map((step) => String(Number(NET_VERSION) + step));
    for (const [status, code, action] of [
      [{ version: newer }, 'version_mismatch', 'reload'],
      [{ version: older }, 'server_older', 'retry'],
      [{ simVersion: 'another' }, 'sim_version_mismatch', 'reload'],
    ]) {
      const t = page();
      Object.assign(t.hub.status, status);
      t.flow.open();
      await settle();
      assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['blocked', code, action]);
      assert.equal(t.hub.log.at(-1)[0], VERSION_RPC);
    }
  });

  it('does not send a player to reload for a server that disagrees with itself', async () => {
    const t = page();
    t.hub.refuse.set(VERSION_RPC, 'version_mismatch');
    t.flow.open();
    await settle();
    assert.deepEqual([t.view.message.code, t.view.message.action], ['version', 'retry']);
  });

  it('offers to try again when the server cannot be reached', async () => {
    const t = page();
    t.hub.refuse.set('connect', 'rt_connect_failed');
    t.flow.open();
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['blocked', 'rt_connect_failed', 'retry']);
    t.hub.refuse.clear();
    t.flow.retry();
    await settle();
    assert.equal(t.view.screen, 'menu');
  });

  it('looks at the switch again before a search from a menu that has been open for long', async () => {
    const t = await openMenu();
    t.hub.status.enabled = false;
    t.flow.find();
    await settle();
    assert.equal(t.view.screen, 'searching', 'asked a moment ago');
    t.flow.cancel();
    t.clock.advance(61000);
    await settle();
    const before = t.hub.log.length;
    t.flow.join('ABC234');
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code], ['blocked', 'online_off']);
    assert.deepEqual(t.hub.names().slice(before), [VERSION_RPC], 'the hub does not check the switch for a code');
  });

  it('stops everything when the hub says the switch went off meanwhile', async () => {
    const t = await openMenu();
    t.hub.refuse.set(RPC_IDS.ROOM_CREATE, 'online_off');
    t.flow.create('track01');
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code], ['blocked', 'online_off']);
    assert.equal(t.line.state, 'closed');
  });
});

describe('finding a race', () => {
  it('counts the seconds and goes back to the menu on cancel, out of the queue', async () => {
    const t = await openMenu();
    t.flow.find();
    await settle();
    assert.deepEqual([t.view.screen, t.view.kind, t.view.seconds], ['searching', 'quick', 0]);
    assert.equal(t.hub.tickets.size, 1);
    t.clock.advance(3200);
    assert.equal(t.view.seconds, 3);
    t.flow.cancel();
    await settle();
    assert.equal(t.view.screen, 'menu');
    assert.equal(t.hub.tickets.size, 0);
    const shown = t.views.length;
    t.clock.advance(3000);
    assert.equal(t.views.length, shown, 'the clock stopped');
  });

  it('goes from the queue into the room', async () => {
    const t = await openMenu();
    t.flow.find();
    await settle();
    const release = t.hub.hold('join');
    const room = t.hub.room();
    room.guest('Rook');
    await t.hub.match(room);
    assert.deepEqual([t.view.screen, t.view.kind], ['connecting', 'quick']);
    await release();
    await t.on('lobby');
    assert.deepEqual(t.view.room, { code: null, courseId: 'track01', courseName: 'Test Track 01', laps: 1, seats: 3 });
    assert.deepEqual(names(t.view), ['Rook', 'Nova']);
    assert.deepEqual(t.screens, ['checking', 'menu', 'searching', 'connecting', 'lobby']);
    // The page has the match in hand before a screen speaks of it.
    assert.ok(t.order.indexOf('match') < t.order.indexOf('lobby'));
  });

  it('goes straight into an open room', async () => {
    const t = await openMenu();
    t.hub.listed = t.hub.room();
    t.flow.find();
    await t.on('lobby');
    assert.ok(!t.hub.names().includes('queue'));
  });

  it('gives back whatever a cancelled search still gets', async () => {
    for (const late of ['list', 'queue', 'join']) {
      const t = await openMenu();
      const room = t.hub.room();
      if (late === 'list') t.hub.listed = room;
      const release = t.hub.hold(late);
      t.flow.find();
      await settle();
      if (late === 'join') await t.hub.match(room);
      t.flow.cancel();
      assert.equal(t.view.screen, 'menu', late);
      const shown = t.views.length;
      await release();
      await t.play(0.2);
      assert.equal(t.view.screen, 'menu', late);
      assert.ok(t.views.slice(shown).every((view) => view.screen === 'menu'), late);
      assert.equal(t.match, null, late);
      assert.equal(room.inside, false, `${late}: still in the room`);
      assert.equal(room.count, 0, late);
      assert.equal(t.hub.tickets.size, 0, late);
      // And the next search is not disturbed by it.
      t.hub.listed = room;
      t.flow.find();
      await t.on('lobby');
    }
  });

  it('says so when the server had no room for the group, and searches again', async () => {
    const t = await openMenu();
    t.flow.find();
    await settle();
    await t.hub.match(null);
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'NO_ROOM', 'retry']);
    assert.equal(t.clock.pending(), 0);
    t.flow.retry();
    await settle();
    assert.equal(t.view.screen, 'searching');
    t.flow.back();
    assert.equal(t.view.screen, 'menu');
  });

  it('keeps searching through a short drop, and says so', async () => {
    const t = await openMenu();
    t.flow.find();
    await settle();
    t.line.drop();
    assert.equal(t.view.connection, 'reconnecting');
    t.line.back();
    assert.deepEqual([t.view.screen, t.view.connection, t.view.note], ['searching', 'ok', '']);
    t.line.drop();
    t.line.giveUp();
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'rt_closed', 'retry']);
    t.flow.retry();
    await settle();
    assert.equal(t.line.state, 'open', 'trying again connects again');
    assert.equal(t.view.screen, 'searching');
  });

  it('offers another search when the room it was given is full', async () => {
    const t = await openMenu();
    t.flow.find();
    await settle();
    await t.hub.match(t.hub.room({ crowded: true }));
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'match_full', 'retry']);
    t.flow.retry();
    await settle();
    assert.equal(t.view.screen, 'searching');
  });
});

describe('a private room', () => {
  it('makes one on the chosen circuit and shows its code', async () => {
    const t = page();
    t.hub.status.maxSeats = 4;
    t.flow.open();
    await settle();
    t.flow.showCreate();
    assert.equal(t.view.screen, 'create');
    t.flow.create('track01');
    assert.deepEqual([t.view.screen, t.view.kind], ['connecting', 'private']);
    await t.on('lobby');
    const [asked] = t.hub.details(RPC_IDS.ROOM_CREATE);
    assert.deepEqual([asked.courseId, asked.maxSeats, asked.version, asked.simVersion], ['track01', 4, NET_VERSION, RACER_SIM_VERSION]);
    assert.deepEqual([t.view.kind, t.view.room.code, t.view.room.courseName], ['private', 'ABC234', 'Test Track 01']);
    t.flow.leave();
    t.flow.showCreate();
    assert.equal(t.view.courseId, 'track01', 'the choice is kept');
  });

  it('keeps the player on the form when no room can be made', async () => {
    const t = await openMenu();
    t.flow.showCreate();
    for (const code of ['busy', 'room_code_busy', 'room_failed', 'rate_limited', 'invalid_course']) {
      t.hub.refuse.set(RPC_IDS.ROOM_CREATE, code);
      t.flow.create('track01');
      await settle();
      assert.deepEqual([t.view.screen, t.view.message.code, t.view.courseId], ['create', code, 'track01']);
    }
    t.hub.refuse.clear();
    t.flow.create('track01');
    await t.on('lobby');
  });

  it('leaves a room that was made after the player gave up on it', async () => {
    for (const late of [RPC_IDS.ROOM_CREATE, 'join']) {
      const t = await openMenu();
      t.flow.showCreate();
      const release = t.hub.hold(late);
      t.flow.create('track01');
      await settle();
      t.flow.cancel();
      assert.equal(t.view.screen, 'create', late);
      await release();
      await t.play(0.1);
      assert.equal(t.view.screen, 'create', late);
      assert.equal(t.room.inside, false, late);
      assert.equal(t.match, null, late);
    }
  });

  it('joins by code, however it is typed', async () => {
    const t = await openMenu();
    const room = t.hub.room({ code: 'ABC234' });
    room.guest('Rook');
    t.flow.showCode();
    assert.deepEqual([t.view.screen, t.view.codeText, t.view.message], ['code', '', null]);
    t.flow.join(' abc-234 ');
    await t.on('lobby');
    assert.equal(t.hub.details(RPC_IDS.ROOM_JOIN)[0].code, 'ABC234');
    assert.deepEqual([t.view.kind, t.view.room.code, names(t.view)], ['private', 'ABC234', ['Rook', 'Nova']]);
  });

  it('does not ask the hub about something that cannot be a code', async () => {
    const t = await openMenu();
    t.flow.showCode();
    for (const text of ['', 'abc', 'ABC10O', undefined]) {
      t.flow.join(text);
      await settle();
      assert.deepEqual([t.view.screen, t.view.message.code, t.view.codeText], ['code', 'INVALID_ROOM_CODE', text ?? '']);
    }
    assert.ok(!t.hub.names().includes(RPC_IDS.ROOM_JOIN));
  });

  it('says next to the code what is wrong with the room, and keeps the code', async () => {
    const started = (hub) => {
      const room = hub.room({ code: 'ABC234', minPlayers: 1 });
      room.guest('Rook').ready();
    };
    for (const [code, prepare] of [
      ['room_not_found', () => {}],
      ['match_not_found', (hub) => { hub.room({ code: 'ABC234' }).gone = true; }],
      ['match_full', (hub) => { hub.room({ code: 'ABC234', crowded: true }); }],
      ['race_started', started],
      // Let in by the hub, then told by the room itself.
      ['room_full', (hub) => { hub.room({ code: 'ABC234', maxHumans: 1 }).guest('Rook'); }],
    ]) {
      const t = await openMenu();
      prepare(t.hub);
      t.flow.showCode();
      t.flow.join('abc234');
      await t.until(code, () => t.view.message);
      assert.deepEqual([t.view.screen, t.view.message.code, t.view.codeText], ['code', code, 'abc234']);
      assert.equal(t.match, null, code);
      assert.equal(t.room?.inside ?? false, false, `${code}: still in the room`);
      assert.equal(t.clock.pending(), 0, code);
      t.flow.back();
      assert.equal(t.view.screen, 'menu', code);
    }
  });

  it('leaves a room it was let into after a cancel', async () => {
    for (const late of [RPC_IDS.ROOM_JOIN, 'join']) {
      const t = await openMenu();
      t.hub.room({ code: 'ABC234' });
      t.flow.showCode();
      const release = t.hub.hold(late);
      t.flow.join('ABC234');
      await settle();
      assert.equal(t.view.screen, 'connecting');
      t.flow.cancel();
      assert.deepEqual([t.view.screen, t.view.codeText, t.view.message], ['code', 'ABC234', null], late);
      await release();
      await t.play(0.1);
      assert.equal(t.view.screen, 'code', late);
      assert.equal(t.room.inside, false, late);
    }
  });

  it('says which part of the racer the server refused', async () => {
    for (const code of ['locked_car', 'locked_driver', 'invalid_car']) {
      const t = await openMenu();
      t.hub.room({ code: 'ABC234', validateHello: () => ({ ok: false, error: code }) });
      t.flow.showCode();
      t.flow.join('ABC234');
      await t.on('error');
      assert.deepEqual([t.view.message.code, t.view.message.action], [code, null]);
      assert.equal(t.room.inside, false);
    }
  });

  it('does not wait for ever for a room that says nothing', async () => {
    const t = await openMenu();
    t.hub.room({ code: 'ABC234', silent: true });
    t.flow.join('ABC234');
    await t.play(14);
    assert.equal(t.view.screen, 'connecting');
    await t.play(2);
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'timeout', 'retry']);
    assert.equal(t.room.inside, false);
  });
});

describe('the lobby', () => {
  it('shows the room before the circuit loads, and takes Ready only after', async () => {
    let loaded = null;
    const t = await openMenu({ loadCourse: () => new Promise((resolve) => { loaded = resolve; }) });
    t.flow.create('track01');
    await t.on('lobby');
    assert.deepEqual(t.loads, [], 'the lobby is drawn first');
    await t.play(0.1);
    assert.deepEqual(t.loads, ['track01']);
    t.flow.ready(true);
    await t.play(0.1);
    assert.deepEqual([t.view.courseReady, t.view.saidReady], [false, false]);
    loaded();
    await settle();
    assert.equal(t.view.courseReady, true);

    t.flow.ready(true);
    assert.equal(t.view.saidReady, false, 'not before the server has it');
    await t.play(0.1);
    assert.deepEqual([t.view.saidReady, mine(t.view).ready], [true, true]);
    t.flow.ready(false);
    await t.play(0.1);
    assert.equal(t.view.saidReady, false);
    assert.deepEqual(t.loads, ['track01'], 'once');
  });

  it('shows the cars people came in, and who is this player', async () => {
    const t = await inQuickRoom();
    const [rook, nova] = t.view.players;
    assert.deepEqual([rook.name, rook.car, rook.driver, rook.me], ['Rook', 'Pogo', 'Rook', false]);
    assert.deepEqual([nova.name, nova.car, nova.driver, nova.me], ['Nova', 'Apex', 'Pip', true]);
    assert.notEqual(rook.key, nova.key);
  });

  it('says for a moment who left, and still knows this player’s own row', async () => {
    const t = await inQuickRoom();
    t.flow.ready(true);
    await t.play(0.1);
    const { key } = mine(t.view);
    t.rook.leave();
    await t.play(0.1);
    assert.deepEqual([names(t.view), t.view.note], [['Nova'], 'Rook left the room.']);
    assert.deepEqual([mine(t.view).key, t.view.saidReady], [key, true]);
    await t.play(5);
    assert.equal(t.view.note, '');
  });

  it('says who came in after this player, and nobody else', async () => {
    const t = await inRoom();
    assert.equal(t.view.note, 'Rook joined.');
    t.room.guest('Wren');
    await t.play(0.1);
    assert.equal(t.view.note, 'Wren joined.');
    await t.play(5);
    assert.equal(t.view.note, '');
    assert.ok(t.views.every((view) => !/Nova/.test(view?.note ?? '')));

    const later = await inQuickRoom();
    assert.ok(later.views.every((view) => !view.note), 'Rook was there first');
  });

  it('does not tell a player about people who left before they came', async () => {
    const t = await openMenu();
    const room = t.hub.room({ code: 'ABC234' });
    const rook = room.guest('Rook');
    rook.leave();
    t.flow.join('ABC234');
    await t.on('lobby');
    await t.play(0.2);
    assert.ok(t.views.every((view) => !view.note));

    // Nor about who came or went before the room was on their screen.
    const early = await openMenu();
    const other = early.hub.room({ code: 'ABC234' });
    const moss = other.guest('Moss');
    early.flow.join('ABC234');
    await settle();
    for (let i = 0; i < 3; i++) early.hub.tick();
    assert.equal(early.match.roster.people().length, 2, 'welcomed, though no frame has drawn it');
    moss.leave();
    other.guest('Wren');
    early.hub.tick();
    await early.on('lobby');
    await early.play(0.2);
    assert.deepEqual([names(early.view).sort(), early.view.note], [['Nova', 'Wren'], '']);
    other.guest('Finn');
    await early.play(0.2);
    assert.deepEqual([...new Set(early.views.map((view) => view.note).filter(Boolean))], ['Finn joined.']);
  });

  it('leaves on request, and the others see it', async () => {
    const t = await inRoom();
    t.flow.leave();
    assert.equal(t.view.screen, 'menu');
    assert.deepEqual(t.room.host.lobby().map((row) => row.name), ['Rook']);
    assert.equal(t.match, null);
    assert.ok(t.order.lastIndexOf('no match') < t.order.lastIndexOf('menu'), 'the page lets go of the match before the screen changes');
  });

  it('tries a circuit that did not load again, in the same room', async (test) => {
    test.mock.method(console, 'warn', () => {});
    let fails = true;
    const t = await openMenu({ loadCourse: () => { if (fails) throw new Error('offline'); } });
    t.flow.create('track01');
    await t.on('error');
    assert.deepEqual([t.view.message.code, t.view.message.action], ['course_failed', 'retry']);
    assert.equal(t.room.inside, false);
    fails = false;
    t.flow.retry();
    await t.until('ready to race', () => t.view.screen === 'lobby' && t.view.courseReady);
    assert.equal(t.hub.rooms.length, 1);
    assert.equal(t.view.room.code, 'ABC234', 'the code is not lost');
  });

  it('stops when the same account joins from another tab', async () => {
    for (const enter of [inRoom, inQuickRoom]) {
      const t = await enter();
      t.room.kick();
      assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'match_kicked', null]);
      assert.equal(t.match, null);
      t.flow.retry();
      assert.equal(t.view.screen, 'error', 'two tabs must not throw each other out in turn');
      t.flow.back();
      assert.equal(t.view.screen, 'menu');
    }
  });

  it('offers another search, not the same room, when the server closes it', async () => {
    const quick = await inQuickRoom();
    quick.room.end('lobby_timeout');
    await quick.on('error');
    assert.deepEqual([quick.view.message.code, quick.view.message.action], ['lobby_timeout', 'retry']);
    quick.flow.retry();
    await settle();
    assert.equal(quick.view.screen, 'searching');

    const own = await inRoom();
    own.room.end();
    await own.on('error');
    assert.deepEqual([own.view.message.code, own.view.message.action], ['match_ended', null]);

    // Joined by code. Once inside, a problem is not about the code any more.
    const guest = await openMenu();
    guest.hub.room({ code: 'ABC234' });
    guest.flow.join('ABC234');
    await guest.on('lobby');
    guest.room.end('room_closed');
    await guest.on('error');
    assert.deepEqual([guest.view.message.code, guest.view.message.action], ['room_closed', null]);
  });
});

describe('losing the connection in the lobby', () => {
  it('comes back by itself and asks for Ready again', async () => {
    const t = await inRoom();
    t.flow.ready(true);
    await t.play(6);
    t.line.drop();
    assert.deepEqual([t.view.connection, t.view.note], ['reconnecting', ''], 'nobody knows yet whether Ready will hold');
    const asked = t.room.host.lobby().length;
    t.flow.ready(true);
    await t.play(20);
    assert.deepEqual([t.view.screen, t.view.connection, t.view.note, t.room.host.lobby().length], ['lobby', 'reconnecting', '', asked]);
    t.line.back();
    assert.equal(t.view.connection, 'reconnecting', 'connected, but not in the room yet');
    // The hub took this player off the list. Rook's row is all it has until this page has said hello.
    t.rook.ready();
    await t.play(0.2);
    assert.deepEqual([t.view.screen, t.view.connection, t.view.note], ['lobby', 'ok', 'You are back. Press Ready again.']);
    assert.deepEqual(t.view.players.map((p) => [p.name, p.me, p.ready]), [['Rook', false, true], ['Nova', true, false]]);
    assert.ok(t.views.every((view) => !view?.players.length || mine(view)?.name === 'Nova'), 'nobody else’s row is ever shown as this player’s');
    assert.equal(t.view.saidReady, false);
    t.flow.ready(true);
    await t.on('race');
  });

  it('does not ask for Ready when the hub never missed this player', async () => {
    const t = await inRoom();
    t.flow.ready(true);
    await t.play(0.1);
    t.line.drop({ noticed: false });
    await t.play(1);
    t.line.back();
    await t.play(0.2);
    assert.deepEqual([t.view.connection, t.view.note, t.view.saidReady, mine(t.view).ready], ['ok', 'You are back.', true, true]);
    assert.ok(t.views.every((view) => !/Ready/.test(view?.note ?? '')));

    // Nor when this player had not pressed it.
    const other = await inRoom();
    other.line.drop();
    other.line.back();
    await other.play(0.2);
    assert.deepEqual([other.view.note, other.view.saidReady], ['You are back.', false]);
  });

  it('asks once more when the answer to the re-join was too slow', async () => {
    const t = await inRoom();
    t.line.drop();
    t.line.back({ slow: true });
    assert.equal(t.view.screen, 'connecting');
    await t.on('lobby');
    assert.deepEqual([t.view.connection, t.view.room.code, names(t.view)], ['ok', 'ABC234', ['Rook', 'Nova']]);
    assert.ok(!t.screens.includes('error'));
    t.flow.leave();
    assert.deepEqual(t.room.host.lobby().map((row) => row.name), ['Rook'], 'in the room once, not twice');
  });

  it('goes back into the same room by hand when it was away for too long', async () => {
    const t = await inRoom();
    t.line.drop();
    t.line.giveUp();
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'connection_lost', 'retry']);
    assert.equal(t.match, null);
    assert.equal(t.clock.pending(), 0);
    t.flow.retry();
    await t.on('lobby');
    assert.deepEqual([t.hub.rooms.length, t.view.kind, t.view.room.code], [1, 'private', 'ABC234']);
    assert.deepEqual(names(t.view), ['Rook', 'Nova']);
  });

  it('gets in though the connection drops on the way', async () => {
    const t = await openMenu();
    t.flow.create('track01');
    await settle();
    t.line.drop();
    assert.deepEqual([t.view.screen, t.view.connection], ['connecting', 'reconnecting']);
    await t.play(20);
    t.line.back();
    await t.on('lobby');
    assert.equal(t.view.connection, 'ok');

    const lost = await openMenu();
    lost.flow.create('track01');
    await settle();
    lost.line.drop();
    lost.line.giveUp();
    assert.deepEqual([lost.view.screen, lost.view.message.code, lost.view.message.action], ['error', 'connection_lost', 'retry']);
    lost.flow.retry();
    await lost.on('lobby');
    assert.deepEqual([lost.hub.rooms.length, lost.view.room.code], [1, 'ABC234']);
  });

  it('says it is too late when the race started or the room closed meanwhile', async () => {
    for (const [enter, action] of [[inRoom, null], [inQuickRoom, 'retry']]) {
      // The connection is back in time, the room is not.
      const soon = await enter();
      soon.line.drop();
      soon.room.gone = true;
      soon.line.back();
      await settle();
      assert.deepEqual([soon.view.screen, soon.view.message.code, soon.view.message.action], ['error', 'lobby_gone', action]);

      const late = await enter();
      late.line.drop();
      late.line.giveUp();
      late.room.guest('Wren').ready();
      late.rook.ready();
      late.flow.retry();
      await late.until('an answer', () => late.view.screen !== 'connecting');
      assert.deepEqual([late.view.screen, late.view.message.code, late.view.message.action], ['error', 'lobby_gone', action]);
      if (!action) continue;
      late.flow.retry();
      await settle();
      assert.equal(late.view.screen, 'searching', 'another race, not the one that is gone');
    }
  });
});

describe('the race', () => {
  it('starts when all are ready and ends with the server’s result', async () => {
    const t = await start(await inRoom());
    assert.deepEqual([t.view.kind, t.view.note, t.view.connection], ['private', '', 'ok']);
    assert.deepEqual(t.view.players.map((p) => [p.name, p.me, p.connected]), [['Nova', true, true], ['Rook', false, true]], 'the computer’s kart is not a person');
    assert.ok(t.match.runner.world, 'the page has a race to draw');
    assert.equal(t.match.live, true);
    await t.on('results');
    const { results, room } = t.view;
    const { standings } = t.room.host.results;
    assert.deepEqual(results.rows.map((row) => [row.place, row.name, row.me, row.cpu]), standings.map((row) => [row.place, row.name, row.seat === 0, !row.human]));
    assert.deepEqual([results.racers, results.laps, room.code], [3, 1, 'ABC234']);
    assert.equal(results.place, standings.find((row) => row.seat === 0).place);
    // Half a second is too short for anyone to finish.
    assert.equal(results.time, null);
    assert.ok(results.rows.every((row) => row.time === null));
    assert.ok(t.match, 'the race stays on screen behind the result');
    assert.equal(t.clock.pending(), 0);
    const shown = t.views.length;
    t.rook.leave();
    t.room.end();
    await t.play(0.5);
    t.line.drop();
    t.line.giveUp();
    assert.equal(t.views.length, shown, 'with the result shown, the room may go');

    t.flow.again();
    assert.deepEqual([t.view.screen, t.match], ['create', null]);
  });

  it('has the title with the name of this player, and with nobody else’s', async () => {
    let title = 'Duelist';
    const t = await start(await inRoom({ title: () => title }));
    const titles = (rows) => rows.map((row) => [row.name, row.title]);
    assert.deepEqual(titles(t.view.players), [['Nova', 'Duelist'], ['Rook', undefined]]);
    await t.on('results');
    assert.deepEqual(titles(t.view.results.rows.filter((row) => row.title)), [['Nova', 'Duelist']]);
    title = '';
    const bare = await inRoom({ title: () => title });
    assert.ok(bare.view.players.every((player) => !('title' in player)));
  });

  it('says once that this player has won, and shows what that earned on the result', async () => {
    const line = 'You earned Racing Stripes.';
    const row = (place, seat, finishUs) => ({ place, seat, car: 'gecko', driver: 'miso', finishUs, human: seat < 2, name: seat ? 'Rook' : 'Nova' });
    for (const [standings, wins] of [
      [[row(1, 0, 83456700), row(2, 1, 90000000)], 1],
      [[row(1, 1, 83456700), row(2, 0, 90000000)], 0],
      // First because nobody got to the finish.
      [[row(1, 0, null), row(2, 1, null)], 0],
    ]) {
      let won = 0;
      const t = await start(await inRoom({ onWin() { won += 1; } }));
      assert.equal(t.flow.earned(line), false, 'not during the race');
      t.room.tell(NET_OP.RESULT, { tick: 6000, hash: '00', standings });
      await t.on('results');
      await t.play(1);
      assert.equal(won, wins);
      assert.equal(t.view.earned, '');
      assert.equal(t.flow.earned(line), true);
      assert.equal(t.view.earned, line);
      assert.equal(t.flow.earned('You earned something else.'), false);
      assert.equal(t.view.earned, line);
      t.flow.again();
      assert.equal(t.view.earned, '');
      assert.equal(t.flow.earned(line), false, 'the result is gone');
    }
  });

  it('shows the times, and does not wait for ever for its own copy of the race', async () => {
    const t = await start(await inQuickRoom({}, { raceTimeLimitSeconds: 30 }));
    const row = (place, seat, name, finishUs, human = true) => ({ place, seat, car: 'gecko', driver: 'miso', finishUs, human, name });
    const standings = [row(1, 1, 'Nova', 83456700), row(2, 0, 'Rook (CPU)', 90000000, false), row(3, 2, 'CPU', null, false)];
    t.room.tell(NET_OP.RESULT, { tick: 6000, hash: '00', standings });
    await t.play(2);
    assert.equal(t.view.screen, 'race');
    await t.play(1.5);
    assert.deepEqual(t.view.results, {
      place: 1, racers: 3, time: '01:23.456', laps: 1,
      rows: [
        { place: 1, name: 'Nova', car: 'Gecko', time: '01:23.456', me: true, cpu: false },
        { place: 2, name: 'Rook (CPU)', car: 'Gecko', time: '01:30.000', me: false, cpu: true },
        { place: 3, name: 'CPU', car: 'Gecko', time: null, me: false, cpu: true },
      ],
    });
  });

  it('goes from the result to another search, a code, or the menu', async () => {
    const t = await start(await inQuickRoom());
    await t.on('results');
    t.flow.again();
    await settle();
    assert.deepEqual([t.view.screen, t.match], ['searching', null]);
    assert.equal(t.hub.details('leave').length, 1);

    for (const [press, screen] of [['leave', 'menu'], ['back', 'menu'], ['showCode', 'code'], ['showCreate', 'create']]) {
      t.flow.leave();
      t.flow.find();
      await settle();
      const room = t.hub.room();
      t.rook = room.guest('Rook');
      await t.hub.match(room);
      await t.until('the lobby', () => t.view.courseReady);
      await start(t);
      await t.on('results');
      t.flow[press]();
      assert.deepEqual([t.view.screen, t.view.results, t.match, room.inside], [screen, null, null, false], press);
    }
  });

  it('says who dropped out and who came back', async () => {
    const t = await start(await inQuickRoom({}, { raceTimeLimitSeconds: 30 }));
    t.rook.leave();
    await t.play(0.1);
    assert.equal(t.view.note, 'Rook dropped out. The computer drives on.');
    assert.deepEqual(t.view.players.map((p) => [p.name, p.connected]), [['Rook', false], ['Nova', true]]);
    await t.play(5);
    assert.equal(t.view.note, '');
    t.rook.back();
    await t.play(0.1);
    assert.equal(t.view.note, 'Rook is back.');
    assert.ok(t.view.players.every((p) => p.connected));
  });

  it('says that the computer drove while the page was asleep', async () => {
    const t = await start(await inQuickRoom({}, { raceTimeLimitSeconds: 30, awayTicks: 180 }));
    await t.play(1);
    // Locked: no frames, but the line is open and the race goes on.
    for (let i = 0; i < 300; i++) { t.clock.advance(1000 * FRAME); t.hub.tick(); }
    assert.equal(t.room.host.seats[1].human, false);
    await t.play(0.5);
    assert.equal(t.room.host.seats[1].human, true);
    assert.equal(t.match.runner.localSeat, 1);
    assert.equal(t.view.note, 'You are back. The computer drove for you.');
  });

  it('comes back into the race after a short drop, on the same seat', async () => {
    const t = await start(await inQuickRoom({}, { raceTimeLimitSeconds: 4 }));
    await t.play(1);
    t.line.drop();
    assert.deepEqual([t.view.screen, t.view.connection, t.view.note], ['race', 'reconnecting', 'Connection lost. Reconnecting.']);
    await t.play(1);
    t.line.back();
    await t.play(0.2);
    assert.deepEqual([t.view.screen, t.view.connection, t.view.note], ['race', 'ok', 'You are back.']);
    assert.equal(t.match.runner.localSeat, 1);
    assert.equal(t.view.players.find((p) => p.me).connected, true);
    assert.ok(t.views.every((view) => !/Nova/.test(view?.note ?? '')), 'nobody is told about themselves');
    await t.on('results');
    assert.equal(t.view.results.rows.find((row) => row.me).cpu, false);
  });

  it('gets the result of a race that ended while it was away', async () => {
    const t = await start(await inQuickRoom());
    t.line.drop();
    await t.until('the race is over', () => t.room.host.phase === 'finished');
    t.line.back();
    await t.on('results');
    assert.equal(t.view.results.rows.length, 3);
  });

  it('goes back in by hand after a long drop, as long as there is a race', async () => {
    const t = await start(await inQuickRoom({}, { raceTimeLimitSeconds: 30 }));
    t.line.drop();
    t.line.giveUp();
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action, t.match], ['error', 'connection_lost', 'retry', null]);
    // Switched off since: that is about new rooms, not about this one.
    t.clock.advance(61000);
    t.hub.status.enabled = false;
    t.flow.retry();
    await t.on('race');
    assert.equal(t.match.runner.localSeat, 1);
    assert.deepEqual(t.view.players.map((p) => [p.name, p.me]), [['Rook', false], ['Nova', true]]);

    t.line.drop();
    t.line.giveUp();
    t.room.gone = true;
    t.flow.retry();
    await t.until('an answer', () => t.view.screen !== 'connecting');
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'race_gone', 'retry']);
    t.hub.status.enabled = true;
    t.flow.retry();
    await settle();
    assert.equal(t.view.screen, 'searching');
  });

  it('goes back to its seat when the answer to the re-join was too slow', async () => {
    const memory = { place: null, read: () => memory.place, write(value) { memory.place = value; }, clear() { memory.place = null; } };
    const t = await start(await inQuickRoom({ memory }, { raceTimeLimitSeconds: 30 }));
    await t.play(1);
    t.line.drop();
    await t.play(0.5);
    t.hub.refuse.set('join', 'rt_timeout');
    t.line.back({ slow: true });
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['error', 'rt_timeout', 'retry'], 'slow again: not a word about the race being over');
    assert.deepEqual(memory.place, { matchId: t.room.matchId, code: null, kind: 'quick', inRace: true }, 'a reload would find the race too');
    t.hub.refuse.clear();
    t.flow.retry();
    await t.on('race');
    assert.equal(t.match.runner.localSeat, 1);

    t.line.drop();
    t.line.back({ slow: true });
    await t.on('race');
    assert.equal(t.view.connection, 'ok');
    await t.play(1);
    assert.equal(t.room.host.seats[1].human, true, 'this player drives again');
    assert.equal(t.screens.filter((screen) => screen === 'error').length, 1);
  });

  it('stops for another tab, a closed room and a word from the server', async () => {
    const long = { raceTimeLimitSeconds: 30 };
    const kicked = await start(await inQuickRoom({}, long));
    kicked.room.kick();
    assert.deepEqual([kicked.view.screen, kicked.view.message.code, kicked.view.message.action, kicked.match], ['error', 'match_kicked', null, null]);

    const ended = await start(await inQuickRoom({}, long));
    ended.room.end();
    await ended.on('error');
    assert.deepEqual([ended.view.message.code, ended.view.message.action], ['match_ended', 'retry']);

    const told = await start(await inQuickRoom({}, long));
    told.room.end('server_shutdown');
    await told.on('error');
    assert.equal(told.view.message.code, 'server_shutdown', 'the reason counts, not that the room closed');

    const away = await start(await inQuickRoom({}, long));
    away.line.drop();
    away.room.gone = true;
    away.line.back();
    await settle();
    assert.deepEqual([away.view.screen, away.view.message.code], ['error', 'race_gone']);
  });

  it('shows a result it already has, though the room closed or the connection went', async () => {
    for (const end of [(t) => t.room.kick(), (t) => { t.line.drop(); t.line.giveUp(); }]) {
      const t = await start(await inQuickRoom());
      // The page draws nothing while it is hidden; messages still arrive.
      for (let i = 0; i < 1200 && !t.match.runner.client.results; i++) { t.clock.advance(1000 * FRAME); t.hub.tick(); }
      assert.ok(t.match.runner.client.results);
      end(t);
      assert.equal(t.view.screen, 'race');
      await t.on('results');
      assert.equal(t.view.results.rows.length, 3);
    }
  });

  it('says that the race could not be set up, and tries again on request', async (test) => {
    test.mock.method(console, 'warn', () => {});
    const t = await inQuickRoom({ createWorld: () => { throw new Error('no memory'); } }, { raceTimeLimitSeconds: 30 });
    t.hub.catches = true;
    t.rook.ready();
    t.flow.ready(true);
    await t.on('error');
    assert.deepEqual([t.view.message.code, t.view.message.action], ['world_failed', 'retry']);
    assert.ok(!t.screens.includes('race'));
    assert.equal(t.room.inside, false);
    t.flow.retry();
    await t.on('error');
    assert.equal(t.view.message.code, 'world_failed');
    assert.equal(t.hub.details('join').length, 2);
  });
});

describe('racing the same group again', () => {
  const say = (t, state, room = t.room) => room.tell(NET_OP.REMATCH_STATE, state);
  const soon = (t) => t.play(0.05);
  /** At the result of a private race with Rook, with the offer to race again on screen. */
  async function atOffer(make = inRoom, options) {
    const t = await start(await make(options));
    await t.on('results');
    assert.equal(t.view.rematch, null, 'nothing is offered before the hub offers it');
    say(t, { phase: 'open', waitS: 60 });
    await soon(t);
    assert.deepEqual(t.view.rematch, { state: 'open', text: '' });
    return t;
  }
  /** The hub makes the next room, under the same code. */
  function nextRoom(t, options) {
    const old = t.room;
    const next = t.hub.room({ code: old.code, ...options });
    old.code = null;
    t.rook = next.guest('Rook');
    return { old, next };
  }

  it('asks once and goes into the next room by itself, with the same racer and code', async () => {
    const t = await atOffer();
    t.racer.car = 'gecko';
    t.flow.raceAgain();
    t.flow.raceAgain();
    await soon(t);
    assert.deepEqual([t.view.screen, t.view.rematch.state, t.room.asks], ['results', 'asked', 1]);
    const { old, next } = nextRoom(t);
    say(t, { phase: 'started', waitS: 0, matchId: next.matchId, name: 'Nova' }, old);
    await t.on('lobby');
    assert.deepEqual([t.view.kind, t.view.room.code, t.view.room.again, t.match.matchId], ['private', 'ABC234', true, next.matchId]);
    assert.equal(mine(t.view).car, 'Gecko', 'the racer chosen meanwhile');
    assert.equal(old.inside, false);
    assert.equal(t.hub.details(RPC_IDS.ROOM_CREATE).length, 1, 'no room of its own making');
    assert.equal(t.hub.details(RPC_IDS.ROOM_JOIN).length, 0);
    await t.until('the circuit', () => t.view.courseReady);
    await start(t);
    await t.on('results');
    assert.equal(t.view.results.rows.length, 3);
    assert.equal(t.view.rematch, null, 'the next offer is the next room’s');
  });

  it('says who wants to race again, and goes along only when this player presses', async () => {
    const t = await atOffer(inQuickRoom);
    const { old, next } = nextRoom(t);
    say(t, { phase: 'started', waitS: 0, matchId: next.matchId, name: 'Rook' }, old);
    await t.play(1);
    assert.deepEqual([t.view.screen, t.view.rematch], ['results', { state: 'started', text: 'Rook wants to race again.' }]);
    // The old room closes. The next one is still there.
    old.end();
    await soon(t);
    assert.equal(t.view.rematch.state, 'started');
    t.flow.raceAgain();
    await t.on('lobby');
    assert.deepEqual([t.view.kind, t.match.matchId, old.asks], ['quick', next.matchId, 0]);
  });

  it('knows about an offer that came before the result was on screen', async () => {
    const t = await start(await inRoom());
    say(t, { phase: 'open', waitS: 60 });
    await t.on('results');
    assert.equal(t.view.rematch.state, 'open');
  });

  it('says why there is no next race, and leaves the other ways on', async () => {
    for (const [reason, text] of [['timeout', /closed/], ['online_off', /switched off/]]) {
      const t = await atOffer();
      t.flow.raceAgain();
      await soon(t);
      say(t, { phase: 'closed', waitS: 0, reason });
      await soon(t);
      assert.equal(t.view.screen, 'results');
      assert.equal(t.view.rematch.state, 'closed');
      assert.match(t.view.rematch.text, text);
      assert.equal(!!t.view.rematch.off, reason === 'online_off', 'whether a new room is worth a word');
      t.flow.raceAgain();
      assert.equal(t.view.rematch.state, 'closed', 'nothing to press any more');
      t.flow.again();
      assert.equal(t.view.screen, 'create');
    }
  });

  it('keeps the button when only this request failed, for as long as the room offers it', async () => {
    for (const [reason, text] of [['maintenance', /few minutes/], ['room_failed', /could not open a room/]]) {
      const t = await atOffer();
      t.flow.raceAgain();
      await soon(t);
      say(t, { phase: 'closed', waitS: 0, reason });
      await soon(t);
      assert.equal(t.view.rematch.state, 'open', reason);
      assert.match(t.view.rematch.text, text);
      t.flow.raceAgain();
      await soon(t);
      assert.deepEqual([t.view.rematch.state, t.room.asks], ['asked', 2]);
      const { old, next } = nextRoom(t);
      say(t, { phase: 'started', waitS: 0, matchId: next.matchId, name: 'Nova' }, old);
      await t.on('lobby');
      assert.equal(t.match.matchId, next.matchId);

      const closing = await atOffer();
      say(closing, { phase: 'closed', waitS: 0, reason });
      await soon(closing);
      closing.room.end();
      await soon(closing);
      assert.equal(closing.view.rematch.state, 'closed', 'until the room is gone');
    }
  });

  it('keeps the next room through a reload while the way into it fails', async () => {
    const memory = { place: null, read: () => memory.place, write(value) { memory.place = value; }, clear() { memory.place = null; } };
    const t = await atOffer(inRoom, { memory });
    const { old, next } = nextRoom(t);
    say(t, { phase: 'started', waitS: 0, matchId: next.matchId, name: 'Rook' }, old);
    await soon(t);
    t.hub.refuse.set('join', 'rt_timeout');
    t.flow.raceAgain();
    await t.on('error');
    assert.deepEqual(memory.place, { matchId: next.matchId, code: 'ABC234', kind: 'private', inRace: false });
  });

  it('stops offering when the room closes, the connection is given up or another tab takes over', async () => {
    for (const end of [(t) => t.room.end(), (t) => { t.line.drop(); t.line.giveUp(); }, (t) => t.room.kick()]) {
      const t = await atOffer();
      end(t);
      await soon(t);
      assert.deepEqual([t.view.screen, t.view.rematch.state], ['results', 'closed']);
      assert.ok(t.view.rematch.text);
      assert.equal(t.clock.pending(), 0);
    }
  });

  it('does not wait for ever for an answer', async () => {
    const t = await atOffer();
    t.flow.raceAgain();
    t.room.dead = true;
    await t.play(11);
    assert.equal(t.view.rematch.state, 'closed');
    assert.match(t.view.rematch.text, /did not answer/);
  });

  it('asks again after a drop, in case the first time was lost', async () => {
    const t = await atOffer();
    t.line.drop();
    t.flow.raceAgain();
    assert.equal(t.view.rematch.state, 'asked');
    await t.play(1);
    t.line.back();
    say(t, { phase: 'open', waitS: 50 });
    await soon(t);
    assert.deepEqual([t.view.rematch.state, t.room.asks], ['asked', 1]);
    const { old, next } = nextRoom(t);
    say(t, { phase: 'started', waitS: 0, matchId: next.matchId, name: 'Nova' }, old);
    await t.on('lobby');
    assert.equal(t.match.matchId, next.matchId);
  });

  it('says when it is too late for the next race', async () => {
    for (const [make, action] of [[inRoom, null], [inQuickRoom, 'retry']]) {
      const t = await atOffer(make);
      const { old, next } = nextRoom(t);
      next.host.start();
      say(t, { phase: 'started', waitS: 0, matchId: next.matchId, name: 'Rook' }, old);
      await soon(t);
      t.flow.raceAgain();
      await t.on('error');
      assert.deepEqual([t.view.message.code, t.view.message.action], ['race_started', action]);
    }
  });

  it('tries the same room again when only the connection was the trouble', async () => {
    const t = await atOffer();
    const { old, next } = nextRoom(t);
    say(t, { phase: 'started', waitS: 0, matchId: next.matchId, name: 'Rook' }, old);
    await soon(t);
    t.hub.refuse.set('join', 'rt_timeout');
    t.flow.raceAgain();
    await t.on('error');
    t.hub.refuse.clear();
    t.flow.retry();
    await t.on('lobby');
    assert.deepEqual([t.match.matchId, t.view.room.code], [next.matchId, 'ABC234']);
  });

  it('leaves nothing behind when the player closes while asking', async () => {
    const t = await atOffer();
    t.flow.raceAgain();
    t.flow.close();
    const { old, next } = nextRoom(t);
    await t.play(1);
    assert.equal(next.inside, false);
    assert.equal(old.inside, false);
    assertNothingLeft(t, 'closed while asking');
  });
});

describe('a page that was loaded again', () => {
  /** What the tab keeps through a reload. */
  function tabMemory(place = null) {
    const memory = { place, read: () => memory.place, write(value) { memory.place = value; }, clear() { memory.place = null; } };
    return memory;
  }

  it('remembers the room and then the race, until it is over or left', async () => {
    const memory = tabMemory();
    const t = await inRoom({ memory });
    const place = { matchId: t.room.matchId, code: 'ABC234', kind: 'private' };
    assert.deepEqual(memory.place, { ...place, inRace: false });
    await start(t);
    assert.deepEqual(memory.place, { ...place, inRace: true });
    await t.on('results');
    assert.equal(memory.place, null);

    const left = await start(await inRoom({ memory }));
    left.flow.leave();
    assert.equal(memory.place, null);
    const closed = await start(await inRoom({ memory }));
    closed.flow.close();
    assert.equal(memory.place, null);
  });

  it('keeps it while the player looks at a lost connection', async () => {
    const memory = tabMemory();
    const t = await start(await inQuickRoom({ memory }, { raceTimeLimitSeconds: 30 }));
    t.line.drop();
    t.line.giveUp();
    assert.equal(t.view.message.code, 'connection_lost');
    assert.deepEqual(memory.place, { matchId: t.room.matchId, code: null, kind: 'quick', inRace: true });
    t.flow.back();
    assert.equal(memory.place, null);
  });

  /** A page that starts with `place` from before the reload, on a hub that has that race. */
  async function reloaded(change = () => {}) {
    const memory = tabMemory();
    const t = page({ memory });
    const race = t.hub.room({ raceTimeLimitSeconds: 30 });
    const rook = race.guest('Rook');
    race.host.join('me', { name: 'Nova' });
    race.host.receive('me', NET_OP.HELLO, hello());
    race.host.receive('me', NET_OP.READY, encodeJson({ ready: true }));
    rook.ready();
    for (let i = 0; i < 60; i++) race.host.tick();
    assert.equal(race.host.phase, 'race');
    race.host.leave('me');
    memory.place = { matchId: race.matchId, code: 'ABC234', kind: 'private', inRace: true };
    change(t, race);
    assert.equal(t.flow.resume(), true);
    return { t, race, memory };
  }

  it('goes straight back to the same kart, also with online racing switched off since', async () => {
    const { t, race } = await reloaded((page_) => { page_.hub.status.enabled = false; });
    await t.on('race');
    assert.equal(t.match.runner.localSeat, 1);
    assert.equal(t.view.note, 'You are back.');
    await t.play(1);
    assert.equal(race.host.seats[1].human, true);
    assert.equal(t.view.room.code, 'ABC234');
    assert.deepEqual(t.screens, ['checking', 'connecting', 'race']);
  });

  it('tries the same race again when the hub could not be reached at first', async () => {
    const { t, race } = await reloaded((page_) => { page_.hub.refuse.set('sign in', 'rt_connect_failed'); });
    await t.until('the refusal', () => t.view.screen === 'blocked');
    t.hub.refuse.clear();
    t.flow.retry();
    await t.on('race');
    assert.equal(t.match.matchId, race.matchId);
  });

  it('goes back too when the hub session ended meanwhile, for as long as the hub knows the player', async () => {
    const { t } = await reloaded((page_) => { page_.link.ended = { reason: 'superseded', savesContinue: true }; });
    await t.on('race');
    assert.equal(t.view.note, 'You are back.');
    // Another race needs a new sign-in all the same.
    t.flow.close();
    t.flow.open();
    await settle();
    assert.deepEqual([t.view.screen, t.view.message.code], ['blocked', 'session_closed']);
  });

  it('says that the player is signed out instead of trying', async () => {
    const { t } = await reloaded((page_) => { Object.assign(page_.link, { status: 'error', ended: { reason: 'signed_out', savesContinue: false } }); });
    await t.on('blocked');
    assert.deepEqual([t.view.message.code, t.view.message.action], ['session_closed', 'signin']);
    assert.deepEqual(t.hub.log, []);
  });

  it('does not go back into that race later, when something else needs another try', async () => {
    const { t, race } = await reloaded();
    await t.on('race');
    t.flow.leave();
    await t.on('menu');
    const joins = race.host.playerCount;
    t.hub.refuse.set(RPC_IDS.ROOM_CREATE, 'maintenance');
    t.flow.create('track01');
    await t.on('blocked');
    t.hub.refuse.clear();
    t.flow.retry();
    await t.on('menu');
    assert.equal(race.host.playerCount, joins, 'the old race is left alone');
  });

  it('asks whether online racing is on before it shows the menu', async () => {
    const { t } = await reloaded((page_) => { page_.hub.status.enabled = false; });
    await t.on('race');
    t.flow.leave();
    await t.on('blocked');
    assert.equal(t.view.message.code, 'online_off');
    assert.ok(!t.screens.includes('menu'), t.screens.join());
  });

  it('still has the race when the way back fails after a lost connection', async () => {
    const memory = tabMemory();
    const t = await start(await inRoom({ memory }, { raceTimeLimitSeconds: 60 }));
    const place = { matchId: t.room.matchId, code: 'ABC234', kind: 'private', inRace: true };
    t.line.drop();
    t.line.giveUp();
    assert.equal(t.view.message.code, 'connection_lost');
    t.hub.refuse.set('join', 'rt_timeout');
    for (let i = 0; i < 2; i++) {
      t.flow.retry();
      await t.until('the refusal', () => t.view.message?.code === 'rt_timeout' || t.view.screen === 'error');
      await t.play(0.2);
      assert.deepEqual(memory.place, place, 'for a reload');
    }
    t.hub.refuse.clear();
    t.flow.retry();
    await t.on('race');
    assert.equal(t.match.matchId, place.matchId);
  });

  it('forgets the race when the player goes somewhere else', async () => {
    const memory = tabMemory();
    const t = await start(await inRoom({ memory }));
    t.flow.forget();
    assert.equal(memory.place, null);
  });

  it('says so when the race is over', async () => {
    const { t, memory } = await reloaded((_, race) => { race.gone = true; });
    await t.on('error');
    assert.deepEqual([t.view.message.code, memory.place], ['race_gone', null]);
    t.flow.back();
    await t.on('menu');
  });

  it('does nothing without a race to go back to, or with the menu open', async () => {
    assert.equal(page().flow.resume(), false);
    const t = await openMenu({ memory: tabMemory({ matchId: 'x', code: null, kind: 'quick', inRace: true }) });
    assert.equal(t.flow.resume(), false);
    assert.equal(t.view.screen, 'menu');
  });
});

describe('a room that goes silent', () => {
  const asked = (t) => t.hub.details(VERSION_RPC).length;
  const long = { raceTimeLimitSeconds: 60 };
  const racing = async () => start(await inQuickRoom({}, long));

  it('leaves when another tab has taken the place, and tells the player where they may be', async () => {
    for (const [enter, screen] of [[inRoom, 'lobby'], [inQuickRoom, 'lobby'], [racing, 'race']]) {
      const t = await enter();
      await t.play(6);
      t.room.takeOver();
      t.flow.ready(true);
      await t.play(2);
      assert.deepEqual([t.view.screen, t.view.note], [screen, ''], 'a hiccup is not worth a word');
      await t.play(2);
      assert.deepEqual([t.view.screen, t.view.note], [screen, 'Waiting for the race server.']);
      await t.play(5);
      assert.equal(t.view.screen, screen);
      await t.play(2);
      assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action, t.match], ['error', 'match_silent', 'retry', null]);
      assert.equal(t.line.handles.size, 0, 'the SDK has no match left to join again');
      t.line.drop();
      t.line.back();
      await t.play(1);
      const { host } = t.room;
      assert.ok(host.phase === 'lobby' ? host.lobby().some((row) => row.name === 'Nova') : host.seats[1].connected, 'the other tab keeps the place');
      assert.equal(t.view.screen, 'error');

      t.flow.retry();
      await t.on(screen);
      await t.play(12);
      assert.deepEqual([t.view.screen, t.view.connection, t.view.note], [screen, 'ok', ''], 'and here it goes on');
    }
  });

  it('leaves a room that died without a word, also when it dies while this player is away', async () => {
    const t = await racing();
    t.room.dead = true;
    await t.play(11);
    assert.equal(t.view.message?.code, 'match_silent');
    t.room.gone = true;
    t.flow.retry();
    await settle();
    assert.equal(t.view.message.code, 'race_gone');

    const away = await inRoom();
    away.line.drop();
    away.room.dead = true;
    away.line.back();
    await away.play(9);
    assert.deepEqual([away.view.screen, away.view.connection], ['lobby', 'reconnecting']);
    await away.play(2);
    assert.equal(away.view.message?.code, 'match_silent');
  });

  it('takes a refusal as a sign that only the room is silent', async () => {
    const t = await inRoom();
    t.hub.refuse.set(VERSION_RPC, 'version_mismatch');
    t.room.dead = true;
    await t.play(11);
    assert.equal(t.view.message?.code, 'match_silent');
  });

  it('never takes a quiet but healthy room for a silent one', async () => {
    const t = await inRoom();
    await t.play(6);
    const before = asked(t);
    const shown = t.views.length;
    await t.play(60);
    // A hidden tab draws no frames, so it sends no pings and hears nothing back.
    t.clock.advance(120000);
    await t.play(1);
    // Timers and frames slowed to one a second; the page passes at most a tenth of a second.
    for (let i = 0; i < 40; i++) { t.clock.advance(1000); t.hub.tick(); t.flow.frame(0.1); t.hub.tick(); }
    // Frames that hang, whatever length the page says they had.
    for (let i = 0; i < 5; i++) { t.clock.advance(12000); t.flow.frame(12); t.frame(); t.frame(); }
    await settle();
    assert.deepEqual([t.view.screen, t.view.connection, t.view.note], ['lobby', 'ok', '']);
    assert.deepEqual([t.views.length, asked(t)], [shown, before], 'nothing shown, nothing asked');
  });

  it('does not count the time without a connection', async () => {
    const t = await racing();
    const before = asked(t);
    await t.play(1);
    t.line.drop();
    await t.play(20);
    assert.deepEqual([t.view.screen, t.view.note], ['race', 'Connection lost. Reconnecting.']);
    t.line.back();
    await t.play(3);
    assert.deepEqual([t.view.screen, t.view.connection, asked(t)], ['race', 'ok', before]);
  });

  it('keeps the place when the whole connection is dead and the SDK has yet to notice', async () => {
    const t = await racing();
    const release = t.hub.hold(VERSION_RPC);
    const once = asked(t) + 1;
    t.room.dead = true;
    await t.play(20);
    assert.deepEqual([t.view.screen, t.view.note, asked(t)], ['race', 'Waiting for the race server.', once]);
    t.hub.refuse.set(VERSION_RPC, 'rt_disconnected');
    t.line.drop({ noticed: false });
    await release();
    assert.deepEqual([t.view.screen, t.view.note], ['race', 'Connection lost. Reconnecting.']);
    t.room.dead = false;
    t.hub.refuse.clear();
    t.line.back();
    await t.play(1);
    assert.deepEqual([t.view.screen, t.view.connection, t.view.note], ['race', 'ok', 'You are back.']);

    // Asked, no answer in time, still silent: it asks again, and does not take the line off the screen.
    const slow = await racing();
    slow.hub.refuse.set(VERSION_RPC, 'rt_timeout');
    slow.room.dead = true;
    const before = asked(slow);
    await slow.play(11);
    assert.deepEqual([slow.view.screen, slow.view.note, asked(slow)], ['race', 'Waiting for the race server.', before + 1]);
    await slow.play(8);
    assert.deepEqual([slow.view.screen, slow.view.note, asked(slow)], ['race', 'Waiting for the race server.', before + 2]);
    slow.room.dead = false;
    await slow.play(0.5);
    assert.deepEqual([slow.view.screen, slow.view.note], ['race', '']);
  });

  it('stays when the room speaks again before the answer', async () => {
    const t = await inRoom();
    const release = t.hub.hold(VERSION_RPC);
    t.room.dead = true;
    await t.play(11);
    t.room.dead = false;
    await t.play(1.5);
    await release();
    await t.play(1);
    assert.deepEqual([t.view.screen, t.view.note], ['lobby', '']);
  });
});

describe('closing', () => {
  const pending = (name) => (t) => { t.release = t.hub.hold(name); };
  /** How to get to each screen, and the answer that is still on its way when it closes. */
  const ways = {
    'checking, signing in': ['checking', async (t) => { pending('sign in')(t); t.flow.open(); await settle(); }],
    'checking, connecting': ['checking', async (t) => { pending('connect')(t); t.flow.open(); await settle(); }],
    'checking, asking': ['checking', async (t) => { pending(VERSION_RPC)(t); t.flow.open(); await settle(); }],
    blocked: ['blocked', async (t) => { t.hub.status.enabled = false; t.flow.open(); await settle(); }],
    menu: ['menu', async (t) => { t.flow.open(); await settle(); }],
    'menu, counting': ['menu', async (t) => { pending(RPC_IDS.ONLINE_COUNT)(t); t.flow.open(); await settle(); }],
    create: ['create', async (t) => { t.flow.open(); await settle(); t.flow.showCreate(); }],
    code: ['code', async (t) => { t.flow.open(); await settle(); t.flow.join('nope'); }],
    'searching, reading the list': ['searching', async (t) => {
      t.flow.open(); await settle(); pending('list')(t); t.hub.listed = t.hub.room(); t.flow.find(); await settle();
    }],
    'searching, queueing': ['searching', async (t) => { t.flow.open(); await settle(); pending('queue')(t); t.flow.find(); await settle(); }],
    'searching, in the queue': ['searching', async (t) => { t.flow.open(); await settle(); t.flow.find(); await settle(); t.clock.advance(2000); }],
    'connecting, making': ['connecting', async (t) => { t.flow.open(); await settle(); pending(RPC_IDS.ROOM_CREATE)(t); t.flow.create('track01'); await settle(); }],
    'connecting, joining': ['connecting', async (t) => { t.flow.open(); await settle(); pending('join')(t); t.flow.create('track01'); await settle(); }],
    'connecting, before the welcome': ['connecting', async (t) => { t.flow.open(); await settle(); t.flow.create('track01'); await settle(); assert.ok(t.match); }],
    lobby: ['lobby', async (t) => { t.flow.open(); await settle(); t.flow.create('track01'); await t.on('lobby'); }],
    'lobby, with a note and a circuit on its way': ['lobby', async (t) => {
      t.loadCourse = () => new Promise((resolve) => { t.release = async () => { resolve(); await settle(); }; });
      t.flow.open(); await settle(); t.flow.create('track01'); await t.on('lobby');
      const rook = t.room.guest('Rook');
      await t.play(0.1);
      rook.leave();
      await t.play(0.1);
      assert.ok(t.view.note);
    }],
    'lobby, away': ['lobby', async (t) => { t.flow.open(); await settle(); t.flow.create('track01'); await t.on('lobby'); t.line.drop(); }],
    race: ['race', async (t) => {
      t.flow.open(); await settle(); t.flow.create('track01'); await settle(); t.rook = t.room.guest('Rook');
      await t.until('the lobby', () => t.view.courseReady); await start(t); t.rook.leave(); await t.play(0.1);
      assert.ok(t.view.note);
    }],
    'race, away': ['race', async (t) => { await ways.race[1](t); t.line.drop(); }],
    'race, asking about the silence': ['race', async (t) => {
      await ways.race[1](t);
      pending(VERSION_RPC)(t);
      t.room.takeOver();
      await t.play(11);
      assert.equal(t.view.note, 'Waiting for the race server.');
    }],
    results: ['results', async (t) => { await ways.race[1](t); await t.on('results'); }],
    error: ['error', async (t) => { t.flow.open(); await settle(); t.flow.find(); await settle(); await t.hub.match(null); }],
  };

  for (const [name, [screen, reach]] of Object.entries(ways)) {
    it(`leaves nothing open from: ${name}`, async () => {
      const t = page();
      await reach(t);
      assert.equal(t.view.screen, screen);
      t.flow.close();
      // One turn for the tickets and matches that are given back.
      await settle();
      if (!t.release) assertNothingLeft(t, 'closed');
      const shown = t.views.length;
      t.flow.close();
      await t.release?.();
      t.clock.advance(60000);
      for (let i = 0; i < 30; i++) t.frame();
      await settle();
      assertNothingLeft(t, 'later');
      assert.equal(t.views.length, shown, 'a closed menu says nothing more');

      t.hub.status.enabled = true;
      t.hub.listed = null;
      t.release = null;
      t.flow.open();
      await settle();
      assert.equal(t.view.screen, 'menu', 'and it opens again');
      t.flow.back();
      assertNothingLeft(t, 'closed with Back');
    });
  }

  it('closes from the check, a refusal and the menu with Back, and steps back elsewhere', async () => {
    const t = page();
    const release = t.hub.hold('connect');
    t.flow.open();
    await settle();
    t.flow.cancel();
    await release();
    await settle();
    assertNothingLeft(t, 'cancelled while checking');

    t.flow.open();
    await settle();
    for (const [press, screen] of [['showCreate', 'create'], ['showCode', 'code'], ['find', 'searching']]) {
      t.flow[press]();
      assert.equal(t.view.screen, screen);
      t.flow.back();
      assert.equal(t.view.screen, 'menu', screen);
    }
    t.flow.back();
    await settle();
    assertNothingLeft(t, 'Back in the menu');
  });

  it('takes any press while closed', () => {
    const t = page();
    for (const press of ['close', 'find', 'showCreate', 'create', 'showCode', 'join', 'cancel', 'ready', 'leave', 'back', 'retry', 'again']) t.flow[press]();
    t.flow.frame(FRAME);
    assert.deepEqual([t.view, t.views, t.hub.log], [null, [], []]);
  });
});

describe('with the party into its room', () => {
  const fakeStorage = (map = new Map()) => ({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); }, removeItem: (key) => { map.delete(key); } });
  /** The page as src/hub/party.js drives it. `alone` counts "Play alone", `came` is how the way in ended. */
  function partyPage(options = {}) {
    const t = page({ onAlone: () => { t.alone += 1; }, ...options });
    Object.assign(t, { alone: 0, came: 'waiting' });
    t.goWith = (matchId) => {
      t.came = 'waiting';
      return t.flow.joinParty(matchId).then(() => { t.came = 'in'; }, (err) => { t.came = err.code; });
    };
    return t;
  }
  const partyRoom = (t, room) => t.hub.room({ minPlayers: 1, ...room });

  it('shows one waiting line until the lobby is there, then the lobby of the party', async () => {
    const memory = createRoomMemory(fakeStorage());
    const t = partyPage({ memory });
    const room = partyRoom(t);
    room.guest('Rook');
    t.flow.waitForParty();
    assert.deepEqual([t.view.screen, t.view.kind], ['party', 'party']);
    const way = t.goWith(room.matchId);
    await settle();
    assert.equal(memory.read(), null, 'not in the room yet, so a reload asks the hub');
    await t.until('in the lobby', () => t.came === 'in');
    await way;
    assert.deepEqual(t.screens, ['party', 'lobby'], 'nothing flashes past in between');
    assert.deepEqual([t.view.kind, names(t.view)], ['party', ['Rook', 'Nova']]);
    const { matchId, kind, inRace } = memory.read();
    assert.deepEqual([matchId, kind, inRace], [room.matchId, 'party', false], 'a later reload goes back by itself');
    assert.equal(t.hub.names().includes(VERSION_RPC), false, 'the hub has compared the versions before it named the room');
    t.flow.close();
    await settle();
    assertNothingLeft(t, 'left the lobby');
  });

  it('goes straight into the race for a player who was in it', async () => {
    const t = partyPage();
    const room = partyRoom(t, { raceTimeLimitSeconds: 60 });
    const rook = room.guest('Rook');
    room.host.join('me', { name: 'Nova' });
    room.host.receive('me', NET_OP.HELLO, hello());
    rook.ready();
    room.host.receive('me', NET_OP.READY, encodeJson({ ready: true }));
    for (let i = 0; i < 30; i += 1) t.hub.tick();
    room.host.leave('me');
    t.flow.waitForParty();
    void t.goWith(room.matchId);
    await t.until('in the race', () => t.came === 'in');
    assert.deepEqual(t.screens, ['party', 'race']);
  });

  it('gets there without a single frame, for a page that is hidden', async () => {
    const t = partyPage();
    const room = partyRoom(t);
    t.flow.waitForParty();
    void t.goWith(room.matchId);
    for (let i = 0; i < 40 && t.came === 'waiting'; i += 1) { t.hub.tick(); await settle(); }
    assert.equal(t.came, 'in');
    assert.equal(t.view.screen, 'lobby');
  });

  it('tells who asked why it did not work, in the words of the hub, and the player nothing', async () => {
    const REASONS = {
      match_not_found: 'match_not_found', 'match_rejected:ended': 'match_ended', 'match_rejected:race_started': 'race_started',
      'match_rejected:online_off': 'not_open', 'match_rejected:not_admitted': 'removed', 'match_rejected:version': 'version_mismatch',
      'match_rejected:match_full': 'match_full', already_in_match: 'already_in_match', rt_connect_failed: 'rt_connect_failed',
    };
    for (const [refused, told] of Object.entries(REASONS)) {
      const t = partyPage();
      const room = partyRoom(t);
      t.hub.refuse.set('join', refused);
      t.flow.waitForParty();
      await t.goWith(room.matchId);
      assert.equal(t.came, told, refused);
      assert.deepEqual(t.screens, ['party'], refused);
      assert.equal(t.line.state, 'closed', refused);
    }
  });

  it('hears the end of the room and a lost connection on the way in', async () => {
    for (const [what, told] of [
      [(t) => t.room.end('match_ended'), 'match_ended'],
      [(t) => t.room.end('not_admitted'), 'removed'],
      [(t) => { t.line.drop(); t.line.giveUp(); }, 'rt_disconnected'],
    ]) {
      const t = partyPage();
      const room = partyRoom(t, { silent: true });
      t.flow.waitForParty();
      void t.goWith(room.matchId);
      await settle();
      assert.ok(t.match, 'inside, and the server has not said welcome yet');
      what(t);
      await t.until('an answer', () => t.came !== 'waiting', 40);
      assert.equal(t.came, told, String(what));
      assert.equal(t.view.screen, 'party', 'the line stays: the SDK tries again');
      assert.equal(room.inside, false);
      // On a connection of its own.
      const again = partyRoom(t);
      void t.goWith(again.matchId);
      await t.until('in the second room', () => t.came === 'in');
      assert.equal(t.hub.lines.length, 2);
    }
  });

  it('stays on its way while the connection comes back by itself', async () => {
    const t = partyPage();
    const room = partyRoom(t);
    t.flow.waitForParty();
    void t.goWith(room.matchId);
    await settle();
    t.line.drop();
    assert.deepEqual([t.view.screen, t.view.connection, t.came], ['party', 'reconnecting', 'waiting']);
    t.line.back();
    await t.until('in the lobby', () => t.came === 'in');
    assert.deepEqual([t.screens, t.hub.lines.length], [['party', 'lobby'], 1]);
  });

  it('Play alone ends it at once, wherever the way in is', async () => {
    for (const held of ['sign in', 'connect', 'join', null]) {
      const t = partyPage();
      const room = partyRoom(t, { silent: true });
      t.flow.waitForParty();
      const release = held && t.hub.hold(held);
      void t.goWith(room.matchId);
      await settle();
      t.flow.cancel();
      assert.deepEqual([t.view, t.alone], [null, 1], String(held));
      await settle();
      assert.equal(t.came, 'play_alone', String(held));
      await release?.();
      await settle();
      // A room that answers now is left again.
      assertNothingLeft(t, `Play alone during ${held}`);
      await t.goWith(room.matchId);
      assert.equal(t.came, 'play_alone', 'and a later try is not made');
      assert.equal(t.hub.details('join').length <= 1, true);
    }
  });

  it('says why there is no race with the party, and Back leads to the title', async () => {
    const t = partyPage();
    t.flow.waitForParty();
    t.flow.partyOver('not_open');
    assert.deepEqual([t.view.screen, t.view.message.code, t.view.message.action], ['blocked', 'not_open', null]);
    t.flow.back();
    assert.deepEqual([t.view, t.alone], [null, 0]);
    // Without a word when there was nothing to wait for.
    t.flow.waitForParty();
    t.flow.partyOver();
    assert.deepEqual([t.view, t.alone], [null, 0]);
    // The SDK gives up after a minute, this page's own try is still under way then.
    const room = partyRoom(t, { silent: true });
    t.flow.waitForParty();
    void t.goWith(room.matchId);
    await settle();
    t.flow.partyOver('timeout');
    await settle();
    assert.equal(room.inside, false);
    assert.equal(t.view.screen, 'blocked');
    t.flow.back();
    await settle();
    assertNothingLeft(t, 'after the reason');
  });

  it('leaves another online screen for the party, and nothing of it stays behind', async () => {
    const t = partyPage();
    t.flow.open();
    await settle();
    t.flow.find();
    await settle();
    t.flow.waitForParty();
    assert.equal(t.view.screen, 'party');
    assert.deepEqual([t.hub.tickets.size, t.line.state], [0, 'closed']);
    // What the player opened themselves is not closed because no party waits.
    t.flow.partyOver();
    t.flow.open();
    await settle();
    t.flow.partyOver('room_ended');
    assert.equal(t.view.screen, 'menu');
  });

  it('comes back into the room by itself after the lobby, as from any other room', async () => {
    const memory = createRoomMemory(fakeStorage());
    const t = partyPage({ memory });
    const room = partyRoom(t);
    t.flow.waitForParty();
    void t.goWith(room.matchId);
    await t.until('in the lobby', () => t.came === 'in');
    const later = page({ memory, hub: t.hub });
    assert.equal(later.flow.resume(), true);
    await later.on('lobby');
    assert.equal(later.view.kind, 'party');
  });
});

describe('two players over the SDK’s own mock server', () => {
  it('meet by code, race and get the same result', async () => {
    const server = createMockRealtimeServer();
    server.registerMatch('sproto_racer', {
      init() {
        const state = { all: new Map(), d: null };
        state.host = createMatchHost({
          courseId: 'track02', laps: 1, seatCount: 2, minPlayers: 2, allowLateJoin: false, seed: 5, startDelayTicks: 30, raceTimeLimitSeconds: 0.5,
          send: (user, op, data) => state.d?.broadcast(op, data, [state.all.get(user)]),
        });
        return { state, label: makeMatchLabel({ open: false, players: 1 }) };
      },
      join(state, [who], d) { state.d = d; state.all.set(who.userId, who); state.host.join(who.userId, { name: who.username }); },
      leave(state, [who]) { state.host.leave(who.userId); },
      loop(state, messages) {
        for (const { sender, opCode, data } of messages) state.host.receive(sender.userId, opCode, data);
        state.host.tick();
      },
    });
    let matchId = null;
    server.registerRpc(VERSION_RPC, () => ({ enabled: true, version: NET_VERSION, simVersion: RACER_SIM_VERSION, courses: ['track02'], seats: 2, maxSeats: 6, laps: 1 }));
    server.registerRpc(RPC_IDS.ONLINE_COUNT, () => ({ count: 2 }));
    server.registerRpc(RPC_IDS.ROOM_CREATE, () => { matchId = server.createMatch('sproto_racer', {}); return { matchId, code: 'ABC234' }; });
    server.registerRpc(RPC_IDS.ROOM_JOIN, (_ctx, { code }) => (code === 'ABC234' ? { matchId } : { error: 'room_not_found' }));

    const clock = fakeClock();
    const seat = (username) => {
      const line = server.connect({ userId: username.toLowerCase(), username });
      const p = { line, match: null };
      p.flow = createOnlineFlow({
        hub: { ready: Promise.resolve(), link: { status: 'connected' } }, racer: () => ({ car: 'apex', driver: 'sproto' }),
        courses: COURSES, courseId: () => 'track02', loadCourse() {}, onView() {}, onMatch(match) { p.match = match; },
        connect: async () => line, ...clock.options,
      });
      return p;
    };
    const [nova, rook] = ['Nova', 'Rook'].map(seat);
    const until = async (what, passed) => {
      for (let i = 0; i < 3000; i++) {
        if (passed()) return;
        clock.advance(1000 * FRAME);
        server.tick();
        await new Promise((resolve) => setTimeout(resolve, 0));
        for (const { flow, match } of [nova, rook]) {
          if (!match) continue;
          if (flow.view?.screen === 'race') match.runner.advance(FRAME, () => ({ steer: 0, throttle: 1 }));
          flow.frame(FRAME);
        }
      }
      assert.fail(`never happened: ${what}. ${JSON.stringify([nova.flow.view, rook.flow.view].map((view) => [view?.screen, view?.message]))}`);
    };
    const both = (passed) => () => [nova, rook].every(({ flow }) => passed(flow.view));

    for (const { flow } of [nova, rook]) flow.open();
    await until('two menus', both((view) => view.screen === 'menu'));
    nova.flow.create('track02');
    await until('a room', () => nova.flow.view.screen === 'lobby');
    rook.flow.join('zzz999');
    await until('no such room', () => rook.flow.view.message);
    assert.deepEqual([rook.flow.view.screen, rook.flow.view.message.code], ['code', 'room_not_found']);
    rook.flow.join(nova.flow.view.room.code);
    await until('both in the lobby', both((view) => view.screen === 'lobby' && view.players.length === 2 && view.courseReady));
    assert.deepEqual([nova, rook].map(({ flow }) => mine(flow.view).name), ['Nova', 'Rook']);

    server.drop('rook');
    await until('Nova hears of it', () => nova.flow.view.note === 'Rook left the room.');
    await until('Rook is back', both((view) => view.connection === 'ok' && view.players.length === 2));
    for (const { flow } of [nova, rook]) flow.ready(true);
    await until('two results', both((view) => view.screen === 'results'));
    const [a, b] = [nova, rook].map(({ flow }) => flow.view.results);
    assert.deepEqual(a.rows.map((row) => [row.place, row.name]), b.rows.map((row) => [row.place, row.name]));
    assert.deepEqual(a.rows.map((row) => row.me), b.rows.map((row) => !row.me));

    for (const { flow } of [nova, rook]) flow.close();
    await server.flush();
    assert.deepEqual([nova.line.state, rook.line.state, clock.pending()], ['closed', 'closed', 0]);
    assert.deepEqual(server.matchesByLabel().map((match) => match.size), [0]);
  });
});

describe('who is in the room', () => {
  const row = (name, ready = false, car = 'apex') => ({ name, car, driver: 'sproto', ready });
  /** A roster told what the server would tell it. `asked` counts the extra hellos. */
  function follow() {
    const f = { asked: 0 };
    f.roster = createRoster({ askAgain: () => { f.asked++; } });
    f.welcome = (players, you) => f.roster.receive(NET_OP.WELCOME, encodeJson({ phase: 'lobby', you, players, race: null }));
    f.lobby = (...players) => f.roster.receive(NET_OP.LOBBY, encodeJson({ phase: 'lobby', players }));
    f.start = (you, ...seats) => f.roster.receive(NET_OP.START, encodeJson({ you, race: { seats } }));
    f.race = (phase, ...players) => f.roster.receive(NET_OP.LOBBY, encodeJson({ phase, players }));
    f.names = () => f.roster.people().map((p) => (p.me ? `[${p.name}]` : p.name));
    f.keys = () => f.roster.people().map((p) => p.key);
    f.news = () => f.roster.takeNews().map(({ type, name }) => `${name} ${type}`);
    return f;
  }
  const seat = (name, human = true, connected = human) => ({ name, car: 'apex', driver: 'sproto', human, connected });
  const kart = (name, kind = 'remote') => ({ name, car: 'apex', driver: 'sproto', kind });

  it('moves this player up when someone in front leaves, and not for someone behind', () => {
    const f = follow();
    f.lobby(row('Ash'));
    f.welcome([row('Ash'), row('Nova')], 1);
    assert.deepEqual(f.news(), [], 'Ash was there first');
    f.lobby(row('Ash'), row('Nova'), row('Wren'));
    assert.deepEqual(f.names(), ['Ash', '[Nova]', 'Wren']);
    const [, nova, wren] = f.keys();
    f.lobby(row('Nova'), row('Wren'));
    assert.deepEqual([f.names(), f.keys(), f.news()], [['[Nova]', 'Wren'], [nova, wren], ['Wren joined', 'Ash left']]);
    f.lobby(row('Nova'));
    assert.deepEqual([f.names(), f.keys(), f.news()], [['[Nova]'], [nova], ['Wren left']]);
    assert.equal(f.asked, 0);
  });

  it('waits for the welcome after the connection was away', () => {
    const f = follow();
    f.welcome([row('Nova'), row('Ash')], 0);
    f.lobby(row('Nova', true), row('Ash'));
    f.roster.rejoined();
    assert.equal(f.roster.waiting, true);
    const { version } = f.roster;
    // The hub took Nova off the list, so there is nobody of this page on it.
    f.lobby(row('Ash'));
    f.lobby(row('Ash'), row('Wren'));
    assert.deepEqual([f.names(), f.news(), f.roster.version, f.asked], [['[Nova]', 'Ash'], [], version, 0]);
    f.welcome([row('Ash'), row('Wren'), row('Nova')], 2);
    assert.deepEqual([f.names(), f.news(), f.roster.waiting], [['Ash', 'Wren', '[Nova]'], [], false]);
    f.lobby(row('Ash'), row('Wren'), row('Nova'), row('Moss'));
    assert.deepEqual(f.news(), ['Moss joined']);
  });

  it('keeps rows and their keys through Ready and a change of car', () => {
    const f = follow();
    f.welcome([row('Ash'), row('Nova')], 1);
    const keys = f.keys();
    const { version } = f.roster;
    f.lobby(row('Ash', true), row('Nova'));
    f.lobby(row('Ash', true, 'gecko'), row('Nova', true));
    assert.deepEqual([f.keys(), f.names(), f.news()], [keys, ['Ash', '[Nova]'], []]);
    assert.deepEqual(f.roster.people().map((p) => p.ready), [true, true]);
    assert.equal(f.roster.version, version + 2);
  });

  it('tells people of one name apart when it can', () => {
    const f = follow();
    f.welcome([row('Nova'), row('Nova')], 1);
    f.lobby(row('Nova', true), row('Nova'));
    f.lobby(row('Nova'));
    assert.deepEqual([f.names(), f.roster.me, f.news(), f.asked], [['[Nova]'], 0, ['Nova left'], 0]);
    // Two alike, but both behind this player: it does not matter which one it was.
    const g = follow();
    g.welcome([row('Nova')], 0);
    g.lobby(row('Nova'), row('Nova'));
    g.lobby(row('Nova'), row('Nova'), row('Nova'));
    g.lobby(row('Nova'), row('Nova'));
    assert.deepEqual([g.roster.me, g.asked], [0, 0]);
  });

  it('asks the server once when the rows cannot say who left', () => {
    const f = follow();
    f.welcome([row('Nova'), row('Nova')], 1);
    f.lobby(row('Nova'), row('Nova'), row('Nova'));
    f.lobby(row('Nova'), row('Nova'));
    assert.equal(f.asked, 1, 'one in front and one behind look the same');
    f.lobby(row('Nova'));
    assert.equal(f.asked, 1, 'the answer is on its way already');
    f.welcome([row('Nova')], 0);
    assert.deepEqual([f.names(), f.roster.me], [['[Nova]'], 0]);
    f.welcome([row('Nova'), row('Nova'), row('Nova')], 1);
    f.lobby(row('Nova'), row('Nova'));
    assert.equal(f.asked, 2, 'and it may ask again after an answer');
  });

  it('always knows its own row, whoever comes, goes and is called the same', () => {
    const rng = createRng(20261223);
    const pick = (n) => rng.nextInt(n);
    let left = 0;
    for (let round = 0; round < 60; round++) {
      const f = follow();
      const me = row(['Nova', 'Ash'][pick(2)]);
      let queue = Array.from({ length: pick(4) }, () => row(['Nova', 'Ash'][pick(2)]));
      queue.push(me);
      f.welcome(queue, queue.length - 1);
      let answered = 0;
      for (let step = 0; step < 40; step++) {
        const what = pick(3);
        const others = queue.filter((one) => one !== me);
        if (what === 0 && queue.length < 6) queue = [...queue, row(['Nova', 'Ash'][pick(2)])];
        else if (what === 1 && others.length) { const gone = others[pick(others.length)]; queue = queue.filter((one) => one !== gone); left++; }
        else { const one = queue[pick(queue.length)]; one.ready = !one.ready; }
        f.lobby(...queue);
        // The answer can come a few changes later.
        if (f.asked > answered && pick(2)) { answered = f.asked; f.welcome(queue, queue.indexOf(me)); }
        if (f.asked === answered) assert.equal(f.roster.me, queue.indexOf(me), `round ${round}, step ${step}`);
        const keys = f.keys();
        assert.equal(new Set(keys).size, queue.length, 'every row has a key of its own');
      }
    }
    assert.ok(left > 300, `only ${left} departures`);
  });

  it('shows people in the race, never the computer’s karts', () => {
    const f = follow();
    f.welcome([row('Ash'), row('Nova')], 1);
    const keys = f.keys();
    f.start(1, kart('Ash'), kart('Nova'), kart('CPU', 'ai'));
    assert.deepEqual([f.names(), f.keys(), f.news()], [['Ash', '[Nova]'], keys, []]);
    assert.ok(f.roster.people().every((p) => p.ready && p.connected));
    f.race('race', seat('Ash', false, false), seat('Nova'), seat('CPU', false));
    assert.deepEqual([f.names(), f.news()], [['Ash', '[Nova]'], ['Ash dropped']]);
    assert.deepEqual(f.roster.people().map((p) => p.connected), [false, true]);
    // Back, with the computer still at the wheel until the first input.
    f.race('race', seat('Ash', false, true), seat('Nova'), seat('CPU', false));
    f.race('race', seat('Ash'), seat('Nova'), seat('CPU', false));
    assert.deepEqual(f.news(), ['Ash back'], 'said once');
  });

  it('tells this player only that they drive again, and nobody about people leaving after the finish', () => {
    const f = follow();
    f.welcome([row('Ash'), row('Nova')], 1);
    f.start(1, kart('Ash'), kart('Nova'));
    f.race('race', seat('Ash'), seat('Nova', false, false));
    f.race('race', seat('Ash'), seat('Nova'));
    f.race('finished', seat('Ash', false, false), seat('Nova'));
    assert.deepEqual(f.news(), ['Nova driving']);
  });

  it('keeps someone who dropped out before this player came back', () => {
    const f = follow();
    const players = [seat('Ash', false, false), seat('Nova'), seat('CPU', false)];
    f.roster.receive(NET_OP.WELCOME, encodeJson({ phase: 'race', you: 1, players, race: { seats: [] } }));
    assert.deepEqual([f.names(), f.news()], [['Ash', '[Nova]'], []]);
    assert.equal(f.roster.people()[0].connected, false);
  });

  it('hears on coming back what changed meanwhile', () => {
    const f = follow();
    f.welcome([row('Ash'), row('Nova'), row('Wren')], 1);
    f.start(1, kart('Ash'), kart('Nova'), kart('Wren'));
    const players = [seat('Ash', false, false), seat('Nova', false, true), seat('Wren')];
    f.roster.receive(NET_OP.WELCOME, encodeJson({ phase: 'race', you: 1, players, race: { seats: [] } }));
    assert.deepEqual(f.news(), ['Ash dropped']);
  });

  it('is not upset by messages that say nothing', () => {
    const f = follow();
    f.welcome([row('Nova')], 0);
    const { version } = f.roster;
    for (const data of ['', 'nonsense', '[]', '{}', new Uint8Array(3)]) {
      for (const op of [NET_OP.LOBBY, NET_OP.WELCOME, NET_OP.START]) f.roster.receive(op, data);
    }
    f.roster.receive(NET_OP.INPUTS, new Uint8Array(3));
    assert.deepEqual([f.names(), f.roster.version], [['[Nova]'], version]);
  });
});

describe('what it says', () => {
  // Everything the hub's race module, its match host, the SDK and this game answer "no" with.
  const CODES = `not_signed_in signin_link signin_session signin_offline signin_hub signin_other no_session session_closed
    session_expired session_superseded not_game_session unauthorized wrong_scope online_off maintenance version_mismatch version
    sim_version_mismatch server_older busy NO_ROOM room_code_busy room_failed ROOM_CREATE_FAILED rate_limited invalid_course
    INVALID_ROOM_CODE room_not_found ROOM_NOT_FOUND room_closed match_not_found ended match_full room_full race_started
    not_admitted rejected bad_mode bad_json bad_game malformed bad_hello locked_car locked_driver invalid_car invalid_driver
    invalid_choice empty lobby_timeout race_timeout abandoned race_over server_error server_shutdown match_ended match_kicked
    match_silent lobby_gone race_gone world_failed course_failed connection_lost rt_connect_failed rt_disconnected rt_closed timeout
    rt_timeout rest_failed rpc_failed rt_unavailable`.trim().split(/\s+/);

  it('has plain words for every reason', (test) => {
    const warn = test.mock.method(console, 'warn', () => {});
    for (const code of CODES) {
      const { title, text, action, ...rest } = messageFor(failing(code));
      assert.deepEqual(rest, { code });
      assert.ok([null, 'signin', 'reload', 'retry'].includes(action), code);
      for (const words of [title, text]) {
        assert.ok(words.length > 5, code);
        assert.doesNotMatch(words, /!|_|n't|['’](re|ll|ve|d|m)\b|undefined|null|RPC|socket|token/i, `${code}: ${words}`);
      }
      assert.match(title, /[^.]$/, code);
      assert.match(text, /^[A-Z].*\.$/, code);
      assert.doesNotMatch(text, /\.\./, code);
    }
    assert.equal(warn.mock.callCount(), 0);
  });

  it('has words of its own for a player who came with their party', (test) => {
    const warn = test.mock.method(console, 'warn', () => {});
    // What party.arrival can answer (docs/social.md in the hub's repository), then what a room can refuse with.
    const ofParties = ['not_open', 'game_unavailable', 'party_too_small', 'room_ended', 'room_failed', 'race_started', 'removed', 'already_in_match',
      'version_mismatch', 'timeout', 'failed', 'match_ended', 'match_full', 'rt_disconnected', 'rt_timeout', 'rt_closed', 'rejected', 'match_kicked'];
    for (const code of [...new Set([...ofParties, ...CODES])]) {
      const { title, text, action, ...rest } = partyMessageFor(code);
      assert.deepEqual(rest, { code });
      // The place is given up by then, so there is nothing to try again from this page.
      assert.ok([null, 'signin', 'reload'].includes(action), code);
      for (const words of [title, text]) assert.doesNotMatch(words, /!|_|n't|['’](re|ll|ve|d|m)\b|undefined|null|RPC|socket|token/i, `${code}: ${words}`);
      assert.match(title, /[^.]$/, code);
      assert.match(text, /^[A-Z].*\.$/, code);
      if (ofParties.includes(code)) assert.match(title + ' ' + text, /party|joined them|race/i, code);
    }
    assert.match(partyMessageFor('not_open').title, /not open for you/);
    assert.equal(partyMessageFor('version_mismatch').action, 'reload', 'the hub keeps the place for the next load');
    assert.equal(warn.mock.callCount(), 0);
  });

  it('tells a player with a code that the race may have begun', () => {
    // The hub answers the same for a wrong code and for a room that has started.
    assert.match(messageFor('room_not_found').text, /already started/);
  });

  it('still says something about a reason it does not know, and leaves a note for the developer', (test) => {
    const warn = test.mock.method(console, 'warn', () => {});
    for (const [err, code] of [[failing('brand_new'), 'brand_new'], [new Error('x'), 'unknown'], [undefined, 'unknown'], [failing('constructor'), 'constructor']]) {
      const message = messageFor(err);
      assert.deepEqual([message.code, message.title, message.action], [code, 'Something went wrong', 'retry']);
    }
    assert.equal(warn.mock.callCount(), 4);
  });

  it('reads the reason out of a refused join and a failed request', () => {
    assert.equal(codeOf(failing('match_rejected:match_full')), 'match_full');
    assert.equal(codeOf('match_rejected:'), 'rejected');
    assert.equal(codeOf('online_off'), 'online_off');
    assert.equal(codeOf(new TypeError('Failed to fetch')), 'rt_connect_failed');
    assert.equal(codeOf(null), 'unknown');
  });
});
