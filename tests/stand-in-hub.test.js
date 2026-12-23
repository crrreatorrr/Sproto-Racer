import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createStandInHub } from '../scripts/stand-in-hub.mjs';
import { createHubLobby, statusProblem } from '../src/net/hub-lobby.js';
import { createOnlineRaceRunner } from '../src/net/online-runner.js';
import { realtimeForHub } from '../src/net/transport.js';
import { decodeJson, encodeJson, NET_OP } from '../src/net/wire.js';

// The game's own matchmaking and race client against scripts/stand-in-hub.mjs, over real sockets on
// this machine and in real time: the stand-in is only worth having while it answers like the hub.

const stand = createStandInHub({ laps: 1, queueMs: 200 });
let serverUrl = '';
const open = [];
before(async () => { serverUrl = `http://127.0.0.1:${await stand.listen(0)}`; });
after(async () => {
  for (const realtime of open) realtime.disconnect();
  await until('everyone has hung up', () => stand.connections === 0);
  await stand.close();
});

const controls = () => ({ steer: 0, throttle: 1 });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, passed, ms = 8000) {
  const end = Date.now() + ms;
  while (!passed()) {
    if (Date.now() > end) throw new Error('timed out: ' + what);
    await wait(10);
  }
}
async function signIn(name) {
  const reply = await fetch(serverUrl + '/v2/account/authenticate/custom?create=false', { method: 'POST', body: JSON.stringify({ id: 't:' + name }) });
  const { token } = await reply.json();
  const realtime = await realtimeForHub({ link: { api: { getSession: () => ({ token, expiresAt: Date.now() + 3.6e6 }) } } }, { serverUrl });
  open.push(realtime);
  return { name, realtime, lobby: createHubLobby(realtime) };
}
/** Seats `player` in the match it joined and keeps its race going at 60 frames a second. */
function sit(player, transport) {
  const checks = [];
  const runner = createOnlineRaceRunner({
    transport, hello: { car: 'apex', driver: 'sproto', name: 'not ' + player.name },
    client: { onHashCheck: (tick, mine, hosts) => checks.push(mine === hosts) },
  });
  const timer = setInterval(() => runner.advance(1 / 60, controls), 1000 / 60);
  return { ...player, runner, checks, stop() { clearInterval(timer); runner.dispose?.(); } };
}
/** One of the stand-in's switches. The reply has to be read, or Node keeps the connection open. */
const tell = async (path) => (await fetch(serverUrl + path)).json();
const code = (reason) => (error) => { assert.match(String(error.code), reason); return true; };

test('two players share a private room, race in step, and one comes back after a dropped connection', async () => {
  const [nova, rook] = await Promise.all([signIn('nova'), signIn('rook')]);
  assert.equal(statusProblem(await nova.lobby.serverStatus()), '');
  const made = await nova.lobby.createRoom({ courseId: 'track01' });
  assert.match(made.code, /^[2-9A-Z]{6}$/);
  await assert.rejects(rook.realtime.joinMatch({ matchId: made.matchId }), code(/not_admitted/));
  await assert.rejects(rook.lobby.joinRoom('ZZZZZZ'), code(/room_not_found/i));
  const joined = await rook.lobby.joinRoom(made.code.toLowerCase());
  assert.equal(joined.matchId, made.matchId);

  const seats = [sit(nova, made.transport), sit(rook, joined.transport)];
  try {
    for (const seat of seats) await until(seat.name + ' sees both players', () => seat.runner.lobby.length === 2);
    assert.deepEqual(seats[0].runner.lobby.map((p) => p.name).sort(), ['nova', 'rook'], 'the account names, not the ones the page sent');
    seats[0].runner.setReady(true);
    await wait(100);
    assert.equal(stand.rooms.get(made.matchId).host.phase, 'lobby', 'one player ready is not enough');
    seats[1].runner.setReady(true);
    for (const seat of seats) await until(seat.name + ' is in step with the server', () => seat.checks.length >= 3);

    const room = stand.rooms.get(made.matchId);
    const seatOf = (name) => room.host.seats.find((seat) => seat.name === name);
    await tell('/stand-in/drop?name=rook');
    await until('the computer takes over', () => seatOf('rook')?.connected === false);
    await until('rook is back', () => seatOf('rook')?.connected === true);
    const before = seats[1].checks.length;
    await until('rook is in step again', () => seats[1].checks.length >= before + 2);
    for (const seat of seats) assert.ok(seat.checks.every(Boolean), seat.name + ' never differed from the server');
  } finally {
    for (const seat of seats) seat.stop();
  }
});

test('the queue puts two players in one room, and the switch stops new races', async () => {
  const [ash, wren] = await Promise.all([signIn('ash'), signIn('wren')]);
  const [a, b] = await Promise.all([ash.lobby.quickMatch(), wren.lobby.quickMatch()]);
  assert.equal(a.matchId, b.matchId);
  a.leave?.();
  b.leave?.();
  await tell('/stand-in/switch?on=0');
  assert.equal(statusProblem(await ash.lobby.serverStatus()), 'online_off');
  await assert.rejects(ash.lobby.createRoom({}), code(/online_off/));
  await assert.rejects(ash.lobby.joinRoom('ZZZZZZ'), code(/online_off/));
  await assert.rejects(ash.lobby.rejoin(a.matchId), code(/online_off/), 'an open room is shut too');
  // The search tries the open rooms first, so it has to ask for a circuit that none has.
  const { courseId } = stand.rooms.get(a.matchId);
  await assert.rejects(ash.lobby.quickMatch({ courseId: courseId === 'track01' ? 'track02' : 'track01' }), code(/online_off/));
  await tell('/stand-in/switch?on=1');
});

test('a group races again in a new room under the old code, and one race has one result', async () => {
  const [iris, sage] = await Promise.all([signIn('iris'), signIn('sage')]);
  const made = await iris.lobby.createRoom({ courseId: 'track01' });
  const joined = await sage.lobby.joinRoom(made.code);
  const words = { iris: [], sage: [] };
  const results = { iris: 0, sage: 0 };
  const hear = (name, transport) => transport.onMessage(({ opCode, data }) => {
    if (opCode === NET_OP.REMATCH_STATE) words[name].push(decodeJson(data));
    if (opCode === NET_OP.RESULT) results[name]++;
  });
  hear('iris', made.transport);
  hear('sage', joined.transport);
  const seats = [sit(iris, made.transport), sit(sage, joined.transport)];
  const room = stand.rooms.get(made.matchId);
  try {
    for (const seat of seats) await until(seat.name + ' sees both players', () => seat.runner.lobby.length === 2);
    made.transport.send(NET_OP.REMATCH, encodeJson({ yes: true }));
    for (const seat of seats) seat.runner.setReady(true);
    await until('the race is on', () => room.host.phase === 'race');
    assert.equal(stand.rooms.has(made.matchId) && room.next, '', 'nobody races again before the finish');
    // The rest of the race at once: only its end matters here.
    for (let i = 0; i < 60 * 700 && room.host.phase === 'race'; i++) room.host.tick();
    for (const name of ['iris', 'sage']) await until(name + ' may race again', () => words[name].at(-1)?.phase === 'open');
    joined.transport.send(NET_OP.REMATCH, encodeJson({ yes: true }));
    made.transport.send(NET_OP.REMATCH, encodeJson({ yes: true }));
    for (const name of ['iris', 'sage']) await until(name + ' knows the next room', () => words[name].at(-1)?.phase === 'started');
    // Two connections: either may be heard first, and both players are told the same.
    assert.deepEqual(words.iris.at(-1), words.sage.at(-1));
    const { name, ...told } = words.iris.at(-1);
    assert.deepEqual(told, { phase: 'started', waitS: 0, matchId: room.next });
    assert.ok(['iris', 'sage'].includes(name));
    assert.notEqual(room.next, made.matchId);
    const next = stand.rooms.get(room.next);
    assert.deepEqual([next.code, next.courseId, next.host.phase], [made.code, 'track01', 'lobby']);
    const again = await Promise.all([iris.lobby.rejoin(room.next), sage.lobby.rejoin(room.next)]);
    assert.deepEqual(again.map((entry) => entry.matchId), [room.next, room.next]);
    assert.deepEqual(results, { iris: 1, sage: 1 });
  } finally {
    for (const seat of seats) seat.stop();
  }
});
