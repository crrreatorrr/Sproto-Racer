// Matchmaking, room-code lobby, and online player count client over `@metaverse/hub-sdk/realtime`.
// Ways into a match only; the screens and what they say are in ../online/flow.js.

import {
  buildOpenMatchQuery,
  DEFAULT_MAX_SEATS,
  GAME_ID,
  NET_VERSION,
  normalizeRoomCode,
  RACER_SIM_VERSION,
  RPC_IDS,
} from './protocol.js';
import { createHubMatchTransport } from './transport.js';

/** Not in `RPC_IDS`: protocol.js is part of the bundle the hub pins. */
export const VERSION_RPC = 'racer.version';

// The hub's rooms take six people. `MAX_SEATS_LIMIT` in protocol.js is what the wire format can carry.
const ROOM_SEATS = DEFAULT_MAX_SEATS;
const seatsFor = (wanted) => Math.max(2, Math.min(ROOM_SEATS, Math.trunc(Number(wanted)) || ROOM_SEATS));

// Why an open room from the list can turn out to be shut: the list runs about a second behind.
const LISTED_TOO_LATE = new Set([
  'match_not_found',
  'match_rejected:match_full',
  'match_rejected:race_started',
  'match_rejected:ended',
]);

const coded = (code, message) => Object.assign(new Error(message), { code });
const canceledError = () => coded('CANCELED', 'Matchmaking canceled');
const quiet = () => {};

/** Why this page may not race on the server that gave `status` (`serverStatus()`), or ''. */
export function statusProblem(status) {
  if (status?.enabled !== true) return 'online_off';
  if (status.version !== NET_VERSION) return Number(status.version) < Number(NET_VERSION) ? 'server_older' : 'version_mismatch';
  if (status.simVersion !== RACER_SIM_VERSION) return 'sim_version_mismatch';
  return '';
}

export function createHubLobby(realtime) {
  if (!realtime) throw new Error('createHubLobby requires a HubRealtime instance');

  // The way into a match that is being tried. There is one at a time: a new one drops the last.
  let job = null;
  // Settles once every dropped job has left the match and removed the ticket it still got.
  let clearing = Promise.resolve();

  async function ensureConnected() {
    // While the SDK is reconnecting this waits until it is back or has given up.
    if (realtime.state !== 'open') await realtime.connect();
  }

  function check(mine) {
    if (mine.canceled) throw canceledError();
  }

  async function leaveQuietly(handle) {
    try {
      await handle.leave();
    } catch {
      /* The server drops the player with the socket anyway. */
    }
  }

  function drop(mine) {
    if (job === mine) job = null;
    if (mine.canceled) return;
    mine.canceled = true;
    mine.stop?.();
    if (mine.handle) {
      const left = leaveQuietly(mine.handle);
      clearing = clearing.then(() => left);
    }
    mine.reject(canceledError());
  }

  /**
   * Runs `work(mine)` as the current job. The caller hears about a cancel at once; the work goes
   * on just long enough to give back what it was handed late. The next job waits for that, or a
   * late "leave" could take the player out of a room they have just joined again.
   */
  function run(work, search = false) {
    if (job) drop(job);
    const mine = { search, canceled: false, handle: null, stop: null, reject: null };
    job = mine;
    const canceled = new Promise((_, reject) => { mine.reject = reject; });
    const result = clearing.then(() => {
      check(mine);
      return work(mine);
    });
    clearing = result.then(quiet, quiet);
    return Promise.race([result, canceled]).then(
      (value) => {
        check(mine);
        // From here the match belongs to the caller.
        if (job === mine) job = null;
        return value;
      },
      (err) => {
        if (job === mine) job = null;
        throw err;
      },
    );
  }

  /** Waits for a join and keeps its match, or leaves it if the player has given up meanwhile. */
  async function take(mine, joining) {
    const handle = await joining;
    if (handle && mine.canceled) await leaveQuietly(handle);
    check(mine);
    mine.handle = handle;
    return handle;
  }

  async function cancel() {
    if (job) drop(job);
    await clearing;
  }

  /** Queues until the server has a group. Resolves to the SDK's matched message. */
  async function waitForGroup(mine, request) {
    let ticket = null;
    const early = [];
    let settle = null;
    const matched = new Promise((resolve, reject) => { settle = { resolve, reject }; });
    matched.catch(quiet);
    const offs = [
      realtime.onMatchmakerMatched((found) => {
        if (ticket === null) early.push(found);
        else if (!ticket || found.ticket === ticket) settle.resolve(found);
      }),
      // The SDK queues again after a reconnect. It gave up, or the server refused the new ticket:
      // nothing would ever answer this one.
      realtime.onState?.((state) => { if (state === 'closed') settle.reject(coded('rt_closed', 'Realtime socket closed')); }),
      realtime.onError?.((err) => { if (realtime.state === 'reconnecting') settle.reject(err); }),
    ];
    mine.stop = () => settle.reject(canceledError());
    try {
      ({ ticket } = await realtime.addMatchmaker(request));
      const already = early.find((found) => !ticket || found.ticket === ticket);
      if (already) settle.resolve(already);
      const found = await matched;
      ticket = null;
      return found;
    } finally {
      mine.stop = null;
      for (const off of offs) off?.();
      if (ticket !== null) {
        try {
          await realtime.removeMatchmaker(ticket);
        } catch {
          /* It has matched already, or went with the socket. */
        }
      }
    }
  }

  /**
   * Finds an open Sproto Racer match by Bleve label query (`+label.kind:sproto_racer +label.open:T`)
   * and falls back to the Nakama matchmaker queue when none is waiting. `opts.onFound()` is called
   * when the queue has a room and joining it begins.
   */
  function quickMatch(opts = {}) {
    return run(async (mine) => {
      await ensureConnected();
      check(mine);
      const maxSeats = seatsFor(opts.maxSeats);
      const mode = opts.mode || 'race';
      const courseId = opts.courseId || undefined;

      const query = buildOpenMatchQuery({ courseId, mode, maxSeats });
      try {
        const existing = await take(mine, realtime.joinMatchByQuery({ query, maxSize: maxSeats, pick: 'fullest' }));
        if (existing) return createHubMatchTransport(existing);
      } catch (err) {
        if (!LISTED_TOO_LATE.has(err?.code)) throw err;
        check(mine);
      }

      const stringProperties = {
        game: GAME_ID,
        version: NET_VERSION,
        simVersion: RACER_SIM_VERSION,
        mode,
      };
      if (courseId) stringProperties.courseId = courseId;

      const matchQuery = [
        `+properties.game:${GAME_ID}`,
        `+properties.version:${NET_VERSION}`,
        `+properties.simVersion:${RACER_SIM_VERSION}`,
        `+properties.mode:${mode}`,
      ];
      if (courseId) matchQuery.push(`+properties.courseId:${courseId}`);

      const matched = await waitForGroup(mine, {
        query: matchQuery.join(' '),
        minCount: Math.max(2, Math.min(maxSeats, opts.minCount ?? 2)),
        maxCount: maxSeats,
        stringProperties,
      });
      check(mine);
      // A token without a match id is a plain relay match with nobody running a race in it: the
      // server had no room for this group.
      if (!matched.matchId) throw coded('NO_ROOM', 'The server had no room for this group');
      opts.onFound?.();
      return createHubMatchTransport(await take(mine, realtime.joinMatch({ matchId: matched.matchId }, opts.metadata)));
    }, true);
  }

  async function enter(mine, matchId, metadata) {
    check(mine);
    return createHubMatchTransport(await take(mine, realtime.joinMatch({ matchId }, metadata)));
  }

  /**
   * Creates a private/code room via `racer.room_create` and joins the returned `matchId`.
   */
  function createRoom(opts = {}) {
    return run(async (mine) => {
      await ensureConnected();
      check(mine);
      const res = await realtime.rpc(RPC_IDS.ROOM_CREATE, {
        game: GAME_ID,
        version: NET_VERSION,
        simVersion: RACER_SIM_VERSION,
        courseId: opts.courseId ?? 'track01',
        mode: opts.mode ?? 'race',
        maxSeats: seatsFor(opts.maxSeats),
      });
      if (!res?.matchId) throw coded('ROOM_CREATE_FAILED', 'Room creation returned no matchId');
      return { code: res.code ?? null, matchId: res.matchId, transport: await enter(mine, res.matchId, opts.metadata) };
    });
  }

  /**
   * Normalizes a 6-char room code, resolves `matchId` via `racer.room_join`, and joins it.
   */
  function joinRoom(rawCode, metadata = {}) {
    const code = normalizeRoomCode(rawCode);
    if (!code) return Promise.reject(coded('INVALID_ROOM_CODE', 'Invalid 6-character room code'));
    return run(async (mine) => {
      await ensureConnected();
      check(mine);
      const res = await realtime.rpc(RPC_IDS.ROOM_JOIN, {
        game: GAME_ID,
        code,
        version: NET_VERSION,
        simVersion: RACER_SIM_VERSION,
      });
      if (!res?.matchId) throw coded('ROOM_NOT_FOUND', 'Room not found');
      return { code, matchId: res.matchId, transport: await enter(mine, res.matchId, metadata) };
    });
  }

  /** Goes back into a match this account was in. The server lets the owner of a seat in at any time. */
  function rejoin(matchId) {
    return run(async (mine) => {
      await ensureConnected();
      return { code: null, matchId, transport: await enter(mine, matchId) };
    });
  }

  /** What the server runs and whether this account may race on it now. See `statusProblem`. */
  async function serverStatus() {
    await ensureConnected();
    const res = (await realtime.rpc(VERSION_RPC, {})) ?? {};
    return {
      enabled: res.enabled === true,
      version: String(res.version ?? ''),
      simVersion: String(res.simVersion ?? ''),
      courses: Array.isArray(res.courses) ? res.courses.filter((id) => typeof id === 'string') : [],
      seats: Number(res.seats) || ROOM_SEATS,
      maxSeats: seatsFor(res.maxSeats),
      laps: Number(res.laps) || 0,
    };
  }

  /**
   * Whether the server still answers on this connection. A refusal is an answer too. It comes after
   * everything the server sent before it, so nothing else can still be on its way.
   */
  async function answers() {
    if (realtime.state !== 'open') return false;
    try {
      await realtime.rpc(VERSION_RPC, {});
      return true;
    } catch (err) {
      return !String(err?.code).startsWith('rt_');
    }
  }

  async function onlineCount() {
    await ensureConnected();
    const res = await realtime.rpc(RPC_IDS.ONLINE_COUNT, { game: GAME_ID });
    return typeof res?.count === 'number' ? res.count : 0;
  }

  return {
    quickMatch,
    createRoom,
    joinRoom,
    rejoin,
    serverStatus,
    onlineCount,
    answers,
    cancel,
    get isSearching() { return job?.search === true; },
  };
}
