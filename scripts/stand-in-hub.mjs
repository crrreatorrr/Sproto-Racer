#!/usr/bin/env node
/**
 * A stand-in for the hub server, for trying online races on one machine: sign-in, room codes,
 * the quick-race queue and the matches, over the same HTTP and WebSocket messages the vendored
 * hub SDK sends to Nakama. The matches run the real match host (src/net/match-host.js), under the
 * room rules of the hub's `racer_match.ts` (who may join, when a race starts, when a room closes,
 * and how a group races again).
 *
 *   node scripts/stand-in-hub.mjs --port 7451 --laps 1
 *   VITE_NAKAMA_URL=http://127.0.0.1:7451 npm run dev:muted -- --port 5199
 *   open http://127.0.0.1:5199/#t=nova    (signed in as "nova"; any name works)
 *
 * It listens on this computer only, believes every name it is told and stores nothing. Never put
 * it on a network. What it does not copy: accounts, saves, Relics, rate limits, Nakama's own
 * matchmaker timing.
 *
 * Switches while it runs (POST, or open the address):
 *   /stand-in/switch?on=0          the live switch `racer_online`
 *   /stand-in/drop?name=nova       cut that player's connection once; the page reconnects
 *   /stand-in/drop?name=nova&quiet=1  the same, but the hub does not notice for 25 s, as when a phone
 *                                  changes networks: the page is back before its old self has left
 *   /stand-in/block?name=nova&on=1 cut it and refuse it until on=0: a connection that stays lost
 *   /stand-in/rooms                what is open, as JSON
 */
import http from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createMatchHost } from '../src/net/match-host.js';
import { NET_OP } from '../src/net/wire.js';
import { generateRoomCode, NET_VERSION, normalizeRoomCode, RACER_SIM_VERSION } from '../src/net/protocol.js';
import { CIRCUITS } from '../src/sim/track-core.js';

const TICK_MS = 1000 / 60;
const TICK_RATE = 60;
const MAX_HUMANS = 6;
// Seconds, as in the hub's racer_protocol.ts.
const MAX_ROOMS = 12;
/** How long a line that went dead goes unnoticed (Nakama's pong_wait_ms). */
const NOTICE_MS = 25_000;
const EMPTY_LOBBY_S = 30, LOBBY_MAX_S = 900, PUBLIC_START_S = 45, ABANDON_S = 30, LINGER_S = 20, REMATCH_S = 60, REMATCH_WAIT_S = 30, ROSTER_HOLD_S = 15, JOINING_S = 10, MAX_RACE_S = 900;

const b64url = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const knownCourse = (id) => CIRCUITS.some((course) => course.id === id);
const failed = (error, message) => ({ error, message });
const versionError = (req) => (req?.version !== NET_VERSION ? 'version_mismatch' : req?.simVersion !== RACER_SIM_VERSION ? 'sim_version_mismatch' : '');

// ---- WebSocket, the server side of RFC 6455 for text messages. Node has only the client. ----

function encodeFrame(opcode, payload) {
  const size = payload.length;
  const head = size < 126 ? Buffer.from([0x80 | opcode, size])
    : size < 65536 ? Buffer.from([0x80 | opcode, 126, size >> 8, size & 255])
      : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | opcode; h[1] = 127; h.writeBigUInt64BE(BigInt(size), 2); return h; })();
  return Buffer.concat([head, payload]);
}

function serveSocket(req, socket, { onText, onClose }) {
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  let held = Buffer.alloc(0);
  let parts = [];
  let open = true;
  const closed = () => { if (open) { open = false; onClose(); } };
  socket.on('data', (chunk) => {
    held = held.length ? Buffer.concat([held, chunk]) : chunk;
    for (;;) {
      if (held.length < 2) return;
      const opcode = held[0] & 15;
      const last = !!(held[0] & 128);
      let size = held[1] & 127;
      let at = 2;
      if (size === 126) { if (held.length < 4) return; size = held.readUInt16BE(2); at = 4; }
      else if (size === 127) { if (held.length < 10) return; size = Number(held.readBigUInt64BE(2)); at = 10; }
      if (!(held[1] & 128) || size > 1_000_000) { socket.destroy(); return; }
      if (held.length < at + 4 + size) return;
      const mask = held.subarray(at, at + 4);
      const body = Buffer.from(held.subarray(at + 4, at + 4 + size));
      for (let i = 0; i < size; i += 1) body[i] ^= mask[i & 3];
      held = held.subarray(at + 4 + size);
      if (opcode === 8) { if (open) socket.end(encodeFrame(8, body.subarray(0, 2))); closed(); return; }
      if (opcode === 9) { socket.write(encodeFrame(10, body)); continue; }
      if (opcode === 10) continue;
      parts.push(body);
      if (last) { const text = Buffer.concat(parts).toString('utf8'); parts = []; onText(text); }
    }
  });
  socket.on('close', closed);
  socket.on('error', closed);
  return {
    send(value) { if (open) socket.write(encodeFrame(1, Buffer.from(JSON.stringify(value)))); },
    /** Cut the line the way a lost network does: no goodbye. */
    cut() { socket.destroy(); closed(); },
  };
}

export function createStandInHub({ enabled = true, laps = 3, latencyMs = 0, queueMs = 2000, log = () => {} } = {}) {
  const users = new Map(); // name -> { userId, username }
  const sockets = new Map(); // sessionId -> client
  const rooms = new Map(); // matchId -> room
  const codes = new Map(); // code -> matchId
  const tickets = new Map(); // ticket -> { client, props, minCount, maxCount, at }
  const blocked = new Set();
  let on = enabled;

  function userFor(name) {
    const username = String(name).slice(0, 20) || 'racer';
    if (!users.has(username)) users.set(username, { userId: randomUUID(), username });
    return users.get(username);
  }

  function tokenFor(user) {
    const claims = { uid: user.userId, usn: user.username, exp: Math.floor(Date.now() / 1000) + 7200, vrs: { scope: 'game', game: 'sproto-racer', sid: randomUUID(), ranked: '0' } };
    return `${b64url({ alg: 'none' })}.${b64url(claims)}.${randomBytes(8).toString('hex')}`;
  }

  function userOf(token) {
    try {
      const claims = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
      return claims.uid && claims.usn ? { userId: claims.uid, username: claims.usn } : null;
    } catch {
      return null;
    }
  }

  // ---- Rooms ----

  const presenceOf = (client) => ({ user_id: client.user.userId, session_id: client.sessionId, username: client.user.username });

  function openRoom({ course, code = '', host = '', maxHumans = MAX_HUMANS, roster = [], group = [], expected = [], waitS = 0 }) {
    const matchId = `${randomUUID()}.stand-in`;
    const courseId = knownCourse(course) ? course : CIRCUITS[Math.floor(Math.random() * CIRCUITS.length)].id;
    const room = { matchId, courseId, code, owner: host, maxHumans, present: new Map(), joining: new Map(), admitted: new Set(group), waitS, rematch: '', next: '', askedBy: '', loops: 0, empty: 0, lobbySince: 0, finishedAt: 0, ended: false };
    const deliver = (client, op, data) => {
      const bytes = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data.slice());
      client.send({ match_data: { match_id: matchId, op_code: String(op), data: bytes.toString('base64'), reliable: true } });
    };
    room.deliver = deliver;
    room.host = createMatchHost({
      courseId, laps, seatCount: 6, maxHumans, minPlayers: Math.max(1, roster.length), expected, allowLateJoin: false,
      seed: randomBytes(4).readUInt32LE(),
      send: (userId, op, data) => { const client = room.present.get(userId); if (client) deliver(client, op, data); },
      broadcast: (op, data) => { for (const client of room.present.values()) deliver(client, op, data); },
    });
    for (const userId of roster) room.joining.set(userId, ROSTER_HOLD_S * TICK_RATE);
    rooms.set(matchId, room);
    if (code) codes.set(code, matchId);
    log(`room ${code || 'quick'} ${courseId}`);
    return room;
  }

  const ownsSeat = (room, userId) => room.host.phase !== 'lobby' && room.host.seats.some((seat) => seat.owner === userId);
  const isOpen = (room) => !room.ended && room.host.phase === 'lobby' && room.present.size + room.joining.size < room.maxHumans;

  function refusal(room, userId, metadata) {
    if (!room || room.ended) return 'ended';
    if (room.present.has(userId) || ownsSeat(room, userId)) return '';
    if (!on) return 'online_off';
    if (room.host.phase !== 'lobby') return 'race_started';
    if (metadata && Object.keys(metadata).length && versionError(metadata)) return versionError(metadata);
    if (room.code && userId !== room.owner && !room.admitted.has(userId)) return 'not_admitted';
    if (!room.joining.has(userId) && room.present.size + room.joining.size >= room.maxHumans) return 'match_full';
    return '';
  }

  function enter(room, client) {
    const { userId, username } = client.user;
    const old = room.present.get(userId);
    room.joining.delete(userId);
    room.present.set(userId, client);
    client.rooms.add(room);
    // The older socket hears nothing more from this room. Nakama does not tell it why.
    if (old && old !== client) old.rooms.delete(room);
    if (!old) room.host.join(userId, { name: username });
    for (const other of room.present.values()) if (other !== client) other.send({ match_presence_event: { match_id: room.matchId, joins: [presenceOf(client)] } });
  }

  function exit(room, client) {
    client.rooms.delete(room);
    if (room.present.get(client.user.userId) !== client) return;
    room.present.delete(client.user.userId);
    room.host.leave(client.user.userId);
    for (const other of room.present.values()) other.send({ match_presence_event: { match_id: room.matchId, leaves: [presenceOf(client)] } });
  }

  function endRoom(room, reason) {
    if (room.ended) return;
    room.ended = true;
    log(`room ${room.code || 'quick'} closed: ${reason}`);
    for (const client of room.present.values()) {
      if (reason !== 'finished') room.deliver(client, NET_OP.ERROR, JSON.stringify({ error: reason }));
      client.rooms.delete(room);
      client.send({ match_ended: { match_id: room.matchId } });
    }
    rooms.delete(room.matchId);
    if (codes.get(room.code) === room.matchId) codes.delete(room.code);
  }

  // ---- Racing again: the hub's `rematchView`, `rematchClock` and `rematchAsked` ----

  function rematchView(room) {
    if (room.rematch === 'started') return { phase: 'started', waitS: 0, matchId: room.next, name: room.askedBy };
    return { phase: 'open', waitS: Math.max(0, Math.ceil(REMATCH_S - (room.loops - room.finishedAt) / TICK_RATE)) };
  }

  function tellRematch(room, body, only = null) {
    for (const client of only ? [only] : room.present.values()) room.deliver(client, NET_OP.REMATCH_STATE, JSON.stringify(body));
  }

  function rematchClock(room, over) {
    if (!room.finishedAt) return;
    if (!room.rematch) { room.rematch = 'open'; tellRematch(room, rematchView(room)); }
    if (over && room.rematch === 'open') { room.rematch = 'closed'; tellRematch(room, { phase: 'closed', waitS: 0, reason: 'timeout' }); }
  }

  /** The first player who asks makes the next room; the others are told where it is. */
  function rematchAsked(room, client) {
    if (!room.rematch || !ownsSeat(room, client.user.userId)) return;
    if (room.rematch !== 'open') { tellRematch(room, rematchView(room), client); return; }
    if (!on) { tellRematch(room, { phase: 'closed', waitS: 0, reason: 'online_off' }, client); return; }
    const group = room.host.seats.map((seat) => seat.owner).filter(Boolean);
    const here = group.filter((id) => room.present.has(id));
    const next = openRoom({ course: room.courseId, code: room.code, host: room.owner, maxHumans: room.maxHumans, roster: here, expected: here, group, waitS: REMATCH_WAIT_S });
    Object.assign(room, { rematch: 'started', next: next.matchId, askedBy: client.user.username });
    tellRematch(room, rematchView(room));
  }

  /** The hub's `clocks`: when a room starts by itself and when it closes. */
  function clocks(room) {
    for (const [userId, until] of room.joining) if (room.loops > until) room.joining.delete(userId);
    room.empty = room.present.size ? 0 : room.empty + 1;
    const { phase } = room.host;
    if (phase === 'lobby') {
      if (room.empty > EMPTY_LOBBY_S * TICK_RATE) return 'empty';
      if (room.loops > LOBBY_MAX_S * TICK_RATE) return 'lobby_timeout';
      if (!room.code) {
        if (!room.host.lobby().length) room.lobbySince = 0;
        else if (!room.lobbySince) room.lobbySince = room.loops;
        else if (room.loops - room.lobbySince >= PUBLIC_START_S * TICK_RATE) room.host.start();
      }
      const here = room.host.lobby();
      if (room.waitS && room.loops > room.waitS * TICK_RATE && here.length && here.every((p) => p.ready)) room.host.start();
      return '';
    }
    if (phase === 'finished') {
      if (!room.finishedAt) { room.finishedAt = room.loops; log(`room ${room.code || 'quick'} finished at tick ${room.host.raceTick}`); }
      return room.loops - room.finishedAt > (room.present.size ? REMATCH_S : LINGER_S) * TICK_RATE ? 'finished' : '';
    }
    if (room.empty > ABANDON_S * TICK_RATE) return 'abandoned';
    return room.host.raceTick > MAX_RACE_S * TICK_RATE ? 'race_timeout' : '';
  }

  // ---- What a page can ask for ----

  function rpc(user, id, req) {
    switch (id) {
      case 'profile.get': return { playerId: user.userId, relics: [], effects: {}, ranked: false, ticketsCapLeft: 0, serverTime: Date.now() };
      case 'save.put': return { data: req.data ?? {}, updatedAt: Date.now(), version: 'stand-in' };
      case 'racer.version':
        return { version: NET_VERSION, simVersion: RACER_SIM_VERSION, match: 'sproto_racer', mode: 'race', tickRate: TICK_RATE, seats: 6, maxSeats: MAX_HUMANS, laps, courses: CIRCUITS.map((course) => course.id), enabled: on };
      case 'racer.online_count': return { count: [...rooms.values()].reduce((sum, room) => sum + room.present.size, 0), rooms: rooms.size, ageMs: 0 };
      case 'racer.room_create': {
        const wrong = versionError(req);
        if (wrong) return failed(wrong, 'Version mismatch');
        if (req.mode !== undefined && req.mode !== 'race') return failed('bad_mode', 'Only races are online');
        if (req.courseId !== undefined && !knownCourse(req.courseId)) return failed('invalid_course', 'Unknown circuit');
        if (!on) return failed('online_off', 'Online races are off');
        if (rooms.size >= MAX_ROOMS) return failed('busy', 'Every room is in use');
        let code = generateRoomCode();
        while (codes.has(code)) code = generateRoomCode();
        const maxSeats = Math.max(2, Math.min(MAX_HUMANS, Math.trunc(req.maxSeats) || MAX_HUMANS));
        const room = openRoom({ course: req.courseId, code, host: user.userId, maxHumans: maxSeats });
        return { matchId: room.matchId, code, version: NET_VERSION, simVersion: RACER_SIM_VERSION, maxSeats };
      }
      case 'racer.room_join': {
        const wrong = versionError(req);
        if (wrong) return failed(wrong, 'Version mismatch');
        if (!on) return failed('online_off', 'Online races are off');
        const code = normalizeRoomCode(req.code);
        const room = code ? rooms.get(codes.get(code)) : null;
        if (!room || room.ended || (room.host.phase !== 'lobby' && !ownsSeat(room, user.userId))) return failed('room_not_found', 'Room not found');
        room.admitted.add(user.userId);
        return { matchId: room.matchId, code, version: NET_VERSION, simVersion: RACER_SIM_VERSION };
      }
      default: return {};
    }
  }

  function handle(client, env) {
    const answer = (body) => client.send({ cid: env.cid, ...body });
    const refuse = (code, message) => answer({ error: { code, message } });
    if (env.ping) return answer({ pong: {} });
    if (env.rpc) {
      let body = {};
      try { body = JSON.parse(env.rpc.payload || '{}'); } catch { /* answered as an empty request */ }
      const out = rpc(client.user, env.rpc.id, body);
      if (env.rpc.id !== 'racer.online_count') log(`${client.user.username} ${env.rpc.id}${out.error ? ' -> ' + out.error : ''}`);
      return answer({ rpc: { id: env.rpc.id, payload: JSON.stringify(out) } });
    }
    if (env.match_join) {
      const room = rooms.get(env.match_join.match_id ?? '');
      if (!room) return refuse(4, 'Match not found');
      const why = refusal(room, client.user.userId, env.match_join.metadata);
      if (why) return refuse(5, why);
      const others = [...room.present.values()].filter((other) => other !== client).map(presenceOf);
      answer({ match: { match_id: room.matchId, authoritative: true, label: labelOf(room), size: others.length + 1, presences: others, self: presenceOf(client) } });
      enter(room, client);
      return undefined;
    }
    if (env.match_leave) {
      const room = rooms.get(env.match_leave.match_id ?? '');
      if (room) exit(room, client);
      return answer({});
    }
    if (env.match_data_send) {
      const { match_id: matchId, op_code: op, data } = env.match_data_send;
      const room = rooms.get(matchId ?? '');
      if (!room || room.present.get(client.user.userId) !== client) return undefined;
      if (Number(op) === NET_OP.REMATCH) { rematchAsked(room, client); return undefined; }
      let bytes = new Uint8Array(Buffer.from(data ?? '', 'base64'));
      // The hub writes the account's name over whatever name the page sent.
      if (Number(op) === NET_OP.HELLO) {
        try { bytes = new Uint8Array(Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(bytes).toString('utf8')), name: client.user.username }))); } catch { bytes = new Uint8Array(0); }
      }
      room.host.receive(client.user.userId, Number(op), bytes);
      if (Number(op) === NET_OP.HELLO && room.rematch) tellRematch(room, rematchView(room), client);
      return undefined;
    }
    if (env.matchmaker_add) {
      const add = env.matchmaker_add;
      const props = add.string_properties ?? {};
      const wrong = versionError(props);
      if (wrong) return refuse(0, wrong);
      if (!on) return refuse(0, 'online_off');
      if (rooms.size >= MAX_ROOMS) return refuse(0, 'busy');
      const ticket = randomUUID();
      tickets.set(ticket, { client, props, minCount: Math.max(2, add.min_count || 2), maxCount: Math.min(MAX_HUMANS, add.max_count || MAX_HUMANS), at: Date.now() });
      log(`${client.user.username} is looking for a race`);
      return answer({ matchmaker_ticket: { ticket } });
    }
    if (env.matchmaker_remove) {
      tickets.delete(env.matchmaker_remove.ticket);
      return answer({});
    }
    return answer({});
  }

  const labelOf = (room) => JSON.stringify({ kind: 'sproto_racer', game: 'sproto-racer', open: isOpen(room) && !room.code, private: !!room.code, version: NET_VERSION, simVersion: RACER_SIM_VERSION, courseId: room.courseId, mode: 'race', players: room.present.size, maxSeats: room.maxHumans });

  function matchmake() {
    const ready = [...tickets.entries()].filter(([, t]) => Date.now() - t.at >= queueMs);
    if (ready.length < 2) return;
    const group = [...tickets.entries()].slice(0, MAX_HUMANS);
    const wanted = new Set(group.map(([, t]) => t.props.courseId || ''));
    const room = on ? openRoom({ course: wanted.size === 1 ? [...wanted][0] : '', roster: group.map(([, t]) => t.client.user.userId) }) : null;
    const users = group.map(([, t]) => ({ presence: presenceOf(t.client), string_properties: t.props }));
    group.forEach(([ticket, t], i) => {
      tickets.delete(ticket);
      // With no room for the group Nakama still tells them they matched, with a relay token.
      t.client.send({ matchmaker_matched: { ticket, ...(room ? { match_id: room.matchId } : { token: 'relay' }), users, self: users[i] } });
    });
  }

  // ---- HTTP ----

  async function onRequest(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return reply(200, {});
    let text = '';
    for await (const chunk of req) text += chunk;
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { /* treated as empty */ }
    const user = userOf((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    if (url.pathname === '/v2/account/authenticate/custom') {
      const name = String(body.id ?? '').replace(/^t:/, '');
      if (!name || name === 'bad') return reply(401, { message: 'ticket_invalid' });
      const token = tokenFor(userFor(name));
      return reply(200, { token, refresh_token: token });
    }
    if (url.pathname === '/v2/account/session/refresh') {
      const known = userOf(body.token);
      if (!known) return reply(401, { message: 'unauthorized' });
      const token = tokenFor(known);
      return reply(200, { token, refresh_token: token });
    }
    if (url.pathname.startsWith('/v2/rpc/')) return user ? reply(200, rpc(user, decodeURIComponent(url.pathname.slice(8)), body)) : reply(401, { message: 'unauthorized' });
    if (url.pathname === '/v2/match') {
      if (!user) return reply(401, { message: 'unauthorized' });
      const course = /\+label\.courseId:(\w+)/.exec(url.searchParams.get('query') ?? '')?.[1];
      const matches = [...rooms.values()].filter((room) => isOpen(room) && !room.code && (!course || room.courseId === course))
        .map((room) => ({ match_id: room.matchId, authoritative: true, label: labelOf(room), size: room.present.size }));
      return reply(200, { matches });
    }
    const name = url.searchParams.get('name');
    const flag = url.searchParams.get('on') !== '0';
    const cut = (quiet = false) => { for (const client of [...sockets.values()]) if (client.user.username === name) { client.quiet = quiet; client.cut(); } };
    if (url.pathname === '/stand-in/switch') { on = flag; return reply(200, { on }); }
    if (url.pathname === '/stand-in/drop') { cut(url.searchParams.get('quiet') === '1'); return reply(200, { dropped: name }); }
    if (url.pathname === '/stand-in/block') { if (flag) { blocked.add(name); cut(); } else blocked.delete(name); return reply(200, { blocked: [...blocked] }); }
    if (url.pathname === '/stand-in/rooms') {
      return reply(200, [...rooms.values()].map((room) => ({ code: room.code, courseId: room.courseId, phase: room.host.phase, raceTick: room.host.raceTick, present: [...room.present.values()].map((client) => client.user.username), lobby: room.host.lobby(), results: room.host.results })));
    }
    return reply(404, { message: 'not here' });
  }

  const server = http.createServer((req, res) => { onRequest(req, res).catch((error) => { log('request failed', error); res.destroy(); }); });
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const user = userOf(url.searchParams.get('token'));
    if (url.pathname !== '/ws' || !user || blocked.has(user.username)) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    const sessionId = randomUUID();
    const later = latencyMs > 0 ? (fn) => setTimeout(fn, latencyMs) : (fn) => fn();
    const line = serveSocket(req, socket, {
      onText(text) { later(() => { if (sockets.has(sessionId)) { try { handle(client, JSON.parse(text)); } catch (error) { log('message failed', error); } } }); },
      onClose() {
        sockets.delete(sessionId);
        for (const [ticket, t] of tickets) if (t.client === client) tickets.delete(ticket);
        const gone = () => { for (const room of [...client.rooms]) exit(room, client); };
        if (client.quiet) setTimeout(gone, NOTICE_MS).unref();
        else gone();
        log(`${user.username} disconnected${client.quiet ? ', and the hub has not noticed' : ''}`);
      },
    });
    const client = { user, sessionId, rooms: new Set(), send: (value) => later(() => line.send(value)), cut: line.cut };
    sockets.set(sessionId, client);
    log(`${user.username} connected`);
  });

  // 60 ticks a second by the clock, catching up after a slow turn as Nakama's loop does.
  let due = 0;
  let timer = null;
  let lastQueue = 0;
  function beat() {
    const now = performance.now();
    if (now - due > 500) due = now - 500;
    while (due <= now) {
      due += TICK_MS;
      for (const room of [...rooms.values()]) {
        room.loops += 1;
        let over = '';
        try { room.host.tick(); over = clocks(room); rematchClock(room, over); } catch (error) { log('match failed', error); over = 'server_error'; }
        if (over) endRoom(room, over);
      }
    }
    if (now - lastQueue > 250) { lastQueue = now; matchmake(); }
  }

  return {
    server, rooms,
    get on() { return on; },
    get connections() { return sockets.size; },
    listen(port = 0) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => { due = performance.now(); timer = setInterval(beat, 5); resolve(server.address().port); });
      });
    },
    close() {
      clearInterval(timer);
      for (const client of [...sockets.values()]) client.cut();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
  const hub = createStandInHub({
    enabled: arg('switch', 'on') !== 'off', laps: Number(arg('laps', 3)), latencyMs: Number(arg('latency', 0)),
    log: (...parts) => console.log(new Date().toISOString().slice(11, 19), ...parts),
  });
  const port = await hub.listen(Number(arg('port', 7451)));
  console.log(`Stand-in hub on http://127.0.0.1:${port} (online racing ${hub.on ? 'on' : 'off'}). Test use only.`);
}
