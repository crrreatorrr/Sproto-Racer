// Ways into an online match (src/net/hub-lobby.js) and the connection they use (src/net/transport.js):
// what is asked of the hub, and that nothing is left behind when the player gives up half way.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createMockRealtimeServer } from '@metaverse/hub-sdk/mock';

import { LOCAL_NAKAMA_URL } from '../src/hub/link.js';
import { createHubLobby, statusProblem, VERSION_RPC } from '../src/net/hub-lobby.js';
import { makeMatchLabel, MAX_SEATS_LIMIT, NET_VERSION, RACER_SIM_VERSION, RPC_IDS } from '../src/net/protocol.js';
import { createHubMatchTransport, realtimeForHub } from '../src/net/transport.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));
const code = (wanted) => (err) => {
  assert.equal(err.code, wanted);
  return true;
};
const failing = (wanted) => Object.assign(new Error(wanted), { code: wanted });

/** The parts of the SDK's HubRealtime the lobby uses, answering only when the test says so. */
function fakeRealtime(state = 'open') {
  const log = [];
  const waiting = [];
  const listeners = { matched: new Set(), state: new Set(), error: new Set() };
  const on = (set) => (cb) => {
    set.add(cb);
    return () => set.delete(cb);
  };
  const call = (name, detail) => new Promise((resolve, reject) => {
    log.push([name, detail]);
    waiting.push({ name, resolve, reject });
  });
  const realtime = {
    state,
    connect: () => call('connect').then(() => { realtime.state = 'open'; }),
    rpc: (id, body) => call(id, body),
    joinMatch: (target) => call('join', target),
    joinMatchByQuery: (query) => call('list', query),
    addMatchmaker: (request) => call('queue', request),
    removeMatchmaker: async (ticket) => { log.push(['unqueue', ticket]); },
    onMatchmakerMatched: on(listeners.matched),
    onState: on(listeners.state),
    onError: on(listeners.error),
  };
  return {
    realtime,
    log,
    names: () => log.map(([name]) => name),
    detail: (name) => log.find((entry) => entry[0] === name)?.[1],
    listening: () => listeners.matched.size + listeners.state.size + listeners.error.size,
    /** Answers the oldest unanswered call of that name. */
    async answer(name, value) {
      const at = waiting.findIndex((call) => call.name === name);
      assert.ok(at >= 0, `${name} was not called; so far: ${log.map(([n]) => n)}`);
      const [{ resolve, reject }] = waiting.splice(at, 1);
      if (value instanceof Error) reject(value);
      else resolve(value);
      await settle();
    },
    async tell(kind, value) {
      for (const cb of [...listeners[kind]]) cb(value);
      await settle();
    },
    handle(matchId) {
      return { matchId, leave: async () => { log.push(['leave', matchId]); } };
    },
  };
}

describe('what the server says about online races', () => {
  it('asks racer.version and tells an open server from a closed or different one', async () => {
    const hub = fakeRealtime();
    const asked = createHubLobby(hub.realtime).serverStatus();
    await settle();
    await hub.answer(VERSION_RPC, { version: NET_VERSION, simVersion: RACER_SIM_VERSION, courses: ['track01', 7], seats: 6, maxSeats: 6, laps: 3, enabled: true, commit: 'x' });
    const status = await asked;
    assert.deepEqual(status, { enabled: true, version: NET_VERSION, simVersion: RACER_SIM_VERSION, courses: ['track01'], seats: 6, maxSeats: 6, laps: 3 });
    assert.equal(statusProblem(status), '');
    assert.equal(statusProblem({ ...status, enabled: 'true' }), 'online_off');
    assert.equal(statusProblem({ ...status, version: String(Number(NET_VERSION) + 1) }), 'version_mismatch');
    assert.equal(statusProblem({ ...status, version: String(Number(NET_VERSION) - 1) }), 'server_older');
    assert.equal(statusProblem({ ...status, simVersion: 'other' }), 'sim_version_mismatch');
    assert.equal(statusProblem(null), 'online_off');
  });

  it('reads an answer with nothing in it as switched off', async () => {
    const hub = fakeRealtime();
    const asked = createHubLobby(hub.realtime).serverStatus();
    await settle();
    await hub.answer(VERSION_RPC, undefined);
    assert.equal(statusProblem(await asked), 'online_off');
  });

  it('connects first, and waits for a connection that is coming back', async () => {
    for (const state of ['idle', 'closed', 'reconnecting']) {
      const hub = fakeRealtime(state);
      createHubLobby(hub.realtime).serverStatus().catch(() => {});
      await settle();
      assert.deepEqual(hub.names(), ['connect'], state);
      await hub.answer('connect');
      assert.deepEqual(hub.names(), ['connect', VERSION_RPC], state);
    }
  });
});

describe('six people in a room', () => {
  it('never asks for more, however many the wire format could carry', async () => {
    assert.ok(MAX_SEATS_LIMIT > 6);
    const hub = fakeRealtime();
    const lobby = createHubLobby(hub.realtime);
    lobby.quickMatch({ maxSeats: 12 }).catch(() => {});
    await settle();
    assert.equal(hub.detail('list').maxSize, 6);
    assert.match(hub.detail('list').query, /\+label\.players:<6$/);
    await hub.answer('list', null);
    const { minCount, maxCount } = hub.detail('queue');
    assert.deepEqual({ minCount, maxCount }, { minCount: 2, maxCount: 6 });

    const other = fakeRealtime();
    createHubLobby(other.realtime).createRoom({ courseId: 'track02', maxSeats: 12 }).catch(() => {});
    await settle();
    assert.equal(other.detail(RPC_IDS.ROOM_CREATE).maxSeats, 6);
    assert.equal(other.detail(RPC_IDS.ROOM_CREATE).courseId, 'track02');
  });

  it('takes the smaller number a server asks for', async () => {
    const hub = fakeRealtime();
    createHubLobby(hub.realtime).createRoom({ maxSeats: 4 }).catch(() => {});
    await settle();
    assert.equal(hub.detail(RPC_IDS.ROOM_CREATE).maxSeats, 4);
  });
});

describe('the quick-race queue', () => {
  async function queued(hub, opts) {
    const lobby = createHubLobby(hub.realtime);
    const search = lobby.quickMatch(opts);
    search.catch(() => {});
    await settle();
    await hub.answer('list', null);
    return { lobby, search };
  }

  it('joins the room the server made for the group', async () => {
    const hub = fakeRealtime();
    let found = 0;
    const { lobby, search } = await queued(hub, { onFound: () => found++ });
    assert.equal(lobby.isSearching, true);
    await hub.answer('queue', { ticket: 't1' });
    await hub.tell('matched', { ticket: 'somebody else', matchId: 'wrong', token: null });
    assert.equal(found, 0);
    await hub.tell('matched', { ticket: 't1', matchId: 'room', token: null });
    assert.equal(found, 1);
    assert.deepEqual(hub.detail('join'), { matchId: 'room' });
    await hub.answer('join', hub.handle('room'));
    assert.equal((await search).matchId, 'room');
    assert.equal(lobby.isSearching, false);
    assert.equal(hub.listening(), 0);
    assert.ok(!hub.names().includes('unqueue'), 'a used ticket needs no removing');
  });

  it('hears of a match that comes before the ticket', async () => {
    const hub = fakeRealtime();
    const { search } = await queued(hub);
    await hub.tell('matched', { ticket: 't1', matchId: 'room', token: null });
    await hub.answer('queue', { ticket: 't1' });
    await hub.answer('join', hub.handle('room'));
    assert.equal((await search).matchId, 'room');
  });

  it('never joins the relay match of a group that got no room', async () => {
    const hub = fakeRealtime();
    const { search } = await queued(hub);
    await hub.answer('queue', { ticket: 't1' });
    await hub.tell('matched', { ticket: 't1', matchId: null, token: 'relay' });
    await assert.rejects(search, code('NO_ROOM'));
    assert.ok(!hub.names().includes('join'));
    assert.equal(hub.listening(), 0);
  });

  it('queues when the room it saw in the list was already full or gone', async () => {
    for (const why of ['match_rejected:match_full', 'match_rejected:race_started', 'match_not_found']) {
      const hub = fakeRealtime();
      createHubLobby(hub.realtime).quickMatch().catch(() => {});
      await settle();
      await hub.answer('list', failing(why));
      assert.deepEqual(hub.names(), ['list', 'queue'], why);
    }
    const hub = fakeRealtime();
    const search = createHubLobby(hub.realtime).quickMatch();
    search.catch(() => {});
    await settle();
    await hub.answer('list', failing('match_rejected:wrong_scope'));
    await assert.rejects(search, code('match_rejected:wrong_scope'));
  });

  it('ends when the connection is given up, or the ticket is refused after a reconnect', async () => {
    const lost = fakeRealtime();
    const first = await queued(lost);
    await lost.answer('queue', { ticket: 't1' });
    lost.realtime.state = 'closed';
    await lost.tell('state', 'closed');
    await assert.rejects(first.search, code('rt_closed'));
    assert.equal(lost.listening(), 0);

    const refused = fakeRealtime();
    const second = await queued(refused);
    await refused.answer('queue', { ticket: 't1' });
    await refused.tell('error', failing('chat_error'));
    assert.equal(second.lobby.isSearching, true, 'an error about something else ended the search');
    refused.realtime.state = 'reconnecting';
    await refused.tell('error', failing('online_off'));
    await assert.rejects(second.search, code('online_off'));
  });
});

describe('giving up half way', () => {
  it('takes the ticket out of the queue, also when its number comes after the cancel', async () => {
    for (const late of [false, true]) {
      const hub = fakeRealtime();
      const lobby = createHubLobby(hub.realtime);
      const search = lobby.quickMatch();
      search.catch(() => {});
      await settle();
      await hub.answer('list', null);
      if (!late) await hub.answer('queue', { ticket: 't1' });
      lobby.cancel();
      await assert.rejects(search, code('CANCELED'));
      assert.equal(lobby.isSearching, false);
      if (late) await hub.answer('queue', { ticket: 't1' });
      await settle();
      assert.deepEqual(hub.log.at(-1), ['unqueue', 't1']);
      assert.equal(hub.listening(), 0);
    }
  });

  it('leaves a match whose join was still on its way', async () => {
    const ways = {
      async open(hub, lobby) {
        const wait = lobby.quickMatch();
        wait.catch(() => {});
        await settle();
        return { wait, late: 'list' };
      },
      async matched(hub, lobby) {
        const wait = lobby.quickMatch();
        wait.catch(() => {});
        await settle();
        await hub.answer('list', null);
        await hub.answer('queue', { ticket: 't1' });
        await hub.tell('matched', { ticket: 't1', matchId: 'room' });
        return { wait, late: 'join' };
      },
      async created(hub, lobby) {
        const wait = lobby.createRoom();
        wait.catch(() => {});
        await settle();
        await hub.answer(RPC_IDS.ROOM_CREATE, { matchId: 'room', code: 'ABC234' });
        return { wait, late: 'join' };
      },
      async byCode(hub, lobby) {
        const wait = lobby.joinRoom('abc-234');
        wait.catch(() => {});
        await settle();
        await hub.answer(RPC_IDS.ROOM_JOIN, { matchId: 'room' });
        return { wait, late: 'join' };
      },
      async again(hub, lobby) {
        const wait = lobby.rejoin('room');
        wait.catch(() => {});
        await settle();
        return { wait, late: 'join' };
      },
    };
    for (const [name, start] of Object.entries(ways)) {
      const hub = fakeRealtime();
      const lobby = createHubLobby(hub.realtime);
      const { wait, late } = await start(hub, lobby);
      lobby.cancel();
      await assert.rejects(wait, code('CANCELED'), name);
      assert.ok(!hub.names().includes('leave'), name);
      await hub.answer(late, hub.handle('room'));
      assert.deepEqual(hub.log.at(-1), ['leave', 'room'], name);
    }
  });

  it('joins nothing when it was cancelled before the server named a room', async () => {
    for (const [rpc, start] of [[RPC_IDS.ROOM_CREATE, (l) => l.createRoom()], [RPC_IDS.ROOM_JOIN, (l) => l.joinRoom('ABC234')]]) {
      const hub = fakeRealtime();
      const lobby = createHubLobby(hub.realtime);
      const wait = start(lobby);
      wait.catch(() => {});
      await settle();
      lobby.cancel();
      await assert.rejects(wait, code('CANCELED'));
      await hub.answer(rpc, { matchId: 'room', code: 'ABC234' });
      assert.ok(!hub.names().includes('join'));
    }
  });

  it('has left the old room before it joins again, so the late leave cannot undo the new join', async () => {
    const hub = fakeRealtime();
    const lobby = createHubLobby(hub.realtime);
    lobby.rejoin('room').catch(() => {});
    await settle();
    lobby.cancel();
    const second = lobby.rejoin('room');
    await settle();
    assert.deepEqual(hub.names(), ['join']);
    await hub.answer('join', hub.handle('room'));
    assert.deepEqual(hub.names(), ['join', 'leave', 'join']);
    await hub.answer('join', hub.handle('room'));
    assert.equal((await second).matchId, 'room');
    await lobby.cancel();
    assert.deepEqual(hub.names(), ['join', 'leave', 'join'], 'a match that was handed over is not the lobby’s to leave');
  });

  it('is safe with nothing going on', async () => {
    const lobby = createHubLobby(fakeRealtime().realtime);
    await lobby.cancel();
    await lobby.cancel();
    await assert.rejects(lobby.joinRoom('nope'), code('INVALID_ROOM_CODE'));
  });
});

describe('over the SDK’s own mock server', () => {
  const room = () => ({
    init: (params) => ({ state: {}, label: makeMatchLabel({ open: params.open !== false, players: 1 }) }),
  });

  it('matches two players into one room, and tells a group without a room', async () => {
    const server = createMockRealtimeServer();
    server.registerMatch('sproto_racer', room());
    const lines = ['a', 'b'].map((userId) => server.connect({ userId }));
    const search = () => Promise.allSettled(lines.map((line) => createHubLobby(line).quickMatch()));

    const refused = await search();
    assert.deepEqual(refused.map((r) => r.reason?.code), ['NO_ROOM', 'NO_ROOM']);
    // The mock made them a relay match. Nobody may be in it.
    assert.deepEqual(server.matchesByLabel().map((match) => match.size), [0]);

    server.onMatchmakerMatched(() => server.createMatch('sproto_racer', { open: false }));
    const [a, b] = await search();
    assert.equal(a.value.matchId, b.value.matchId);
    assert.equal(a.value.state, 'open');
    await a.value.leave();
    assert.equal(a.value.state, 'closed');
    assert.equal(a.value.send(1, 'late'), false);
    for (const line of lines) line.disconnect();
  });

  it('cancels a real join in flight without leaving a player in the room', async () => {
    const server = createMockRealtimeServer();
    server.registerMatch('sproto_racer', room());
    const matchId = server.createMatch('sproto_racer', {});
    const line = server.connect({ userId: 'a' });
    await line.connect();
    const lobby = createHubLobby(line);
    const wait = lobby.rejoin(matchId);
    wait.catch(() => {});
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await lobby.cancel();
    await assert.rejects(wait, code('CANCELED'));
    await server.flush();
    assert.deepEqual(server.matchesByLabel().map((match) => match.size), [0]);
    line.disconnect();
  });
});

describe('the connection', () => {
  const session = { token: 'a.b.c', playerId: 'p', game: 'sproto-racer', expiresAt: 0 };
  const hub = { ready: Promise.resolve(), link: { api: { getSession: () => session } } };

  async function addressFor(options) {
    const opened = [];
    class Socket {
      constructor(url) {
        opened.push(url);
        this.readyState = 0;
        queueMicrotask(() => { this.readyState = 1; this.onopen(); });
      }
      close() { this.readyState = 3; }
    }
    const realtime = await realtimeForHub(hub, { WebSocketImpl: Socket, ...options });
    await realtime.connect();
    realtime.disconnect();
    return new URL(opened[0]);
  }

  it('goes to the server that signed the player in, unless told another one', async () => {
    assert.equal((await addressFor()).origin, LOCAL_NAKAMA_URL.replace('http', 'ws'));
    assert.equal((await addressFor({ serverUrl: undefined })).origin, LOCAL_NAKAMA_URL.replace('http', 'ws'));
    assert.equal((await addressFor({ serverUrl: 'https://hub.example' })).origin, 'wss://hub.example');
  });

  it('keeps an empty address as the page’s own', async () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'location');
    Object.defineProperty(globalThis, 'location', { value: { origin: 'https://play.example' }, configurable: true });
    try {
      assert.equal((await addressFor({ serverUrl: '' })).origin, 'wss://play.example');
    } finally {
      if (before) Object.defineProperty(globalThis, 'location', before);
      else delete globalThis.location;
    }
  });

  it('passes the match’s own state and the fate of a message through', () => {
    const handle = { matchId: 'm', state: 'reconnecting', send: () => false };
    const transport = createHubMatchTransport(handle);
    assert.equal(transport.state, 'reconnecting');
    assert.equal(transport.send(1, 'x'), false);
    handle.state = 'open';
    assert.equal(transport.state, 'open');
  });
});
