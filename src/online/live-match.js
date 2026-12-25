// One hub match as the game loop drives it: the online runner over the match's connection, plus
// what the screens need to know about the people in it. No timers and no DOM.

import { createOnlineRaceRunner } from '../net/online-runner.js';
import { decodeJson, encodeJson, NET_OP } from '../net/wire.js';

const samePerson = (a, b) => a.name === b.name && a.car === b.car && a.driver === b.driver;
const sameRow = (a, b) => samePerson(a, b) && !!a.ready === !!b.ready;

/**
 * Follows the server's list of people. In the lobby a row is a place in a queue: when someone
 * leaves, everybody behind them moves up. Names can repeat, so this player's own row is found by
 * place: the welcome names it, and each departure moves it. When the rows cannot tell who left
 * (three players alike), `askAgain` has the server say it once more.
 */
export function createRoster({ askAgain = () => {} } = {}) {
  let rows = [];
  let keys = [];
  let me = -1;
  let inRace = false;
  let asked = false;
  let waiting = false;
  let nextKey = 1;
  let version = 0;
  let news = [];
  const people = new Set(); // seats a person has held, once the race is set

  function adopt(next) {
    keys = next.map((row, i) => (rows[i] && samePerson(rows[i], row) ? keys[i] : 'p' + nextKey++));
    rows = next;
  }

  function lobby(next) {
    if (next.length === rows.length - 1) {
      // Every place the one who left can have had: more than one when rows are alike.
      const places = [];
      for (let k = 0; k < rows.length; k++) {
        if (k !== me && next.every((row, i) => sameRow(row, rows[i < k ? i : i + 1]))) places.push(k);
      }
      if (places.length) {
        const gone = places[0];
        const mine = new Set(places.map((k) => (k < me ? me - 1 : me)));
        if (me >= 0) news.push({ type: 'left', name: rows[gone].name });
        keys.splice(gone, 1);
        rows = next;
        if (me >= 0) me = gone < me ? me - 1 : me;
        if (mine.size === 1) return;
      } else adopt(next);
    } else if (next.length < rows.length) adopt(next);
    else {
      // Someone came in at the end, or a row changed where it stands.
      for (let i = rows.length; i < next.length; i++) {
        keys.push('p' + nextKey++);
        if (me >= 0) news.push({ type: 'joined', name: next[i].name });
      }
      rows = next;
      return;
    }
    if (me < 0 || asked) return;
    asked = true;
    askAgain();
  }

  function race(next, quiet) {
    for (let i = 0; i < next.length; i++) {
      const row = next[i];
      if (row.human || row.connected) people.add(i);
      // Back after a drop, the list is the only word on who dropped while this player was away.
      else if (row.name !== 'CPU') people.add(i);
      const before = inRace ? rows[i] : null;
      // This page said nothing for a while (a locked phone, a hidden tab) and drives again.
      if (i === me && !quiet && before?.connected === false && row.connected) news.push({ type: 'driving', name: row.name });
      if (quiet || !before || i === me || !people.has(i) || !!before.connected === !!row.connected) continue;
      news.push({ type: row.connected ? 'back' : 'dropped', name: row.name });
    }
    if (!inRace) while (keys.length < next.length) keys.push('p' + nextKey++);
    inRace = true;
    rows = next;
  }

  return {
    /** Every message goes through here in order, also while the page is hidden and draws nothing. */
    receive(op, data) {
      if (op !== NET_OP.LOBBY && op !== NET_OP.WELCOME && op !== NET_OP.START) return;
      const msg = decodeJson(data);
      if (!msg || (waiting && op === NET_OP.LOBBY)) return;
      if (op === NET_OP.START) {
        if (!msg.race) return;
        waiting = false;
        me = msg.you ?? -1;
        race(msg.race.seats.map((seat) => ({ name: seat.name, car: seat.car, driver: seat.driver, human: seat.kind !== 'ai', connected: seat.kind !== 'ai' })), true);
      } else if (!Array.isArray(msg.players)) return;
      else if (op === NET_OP.WELCOME) {
        asked = waiting = false;
        me = msg.you ?? -1;
        if (msg.race) race(msg.players, false);
        else adopt(msg.players);
      } else if (msg.phase === 'lobby') {
        if (!inRace) lobby(msg.players);
      } else race(msg.players, msg.phase === 'finished');
      version++;
    },
    /**
     * The connection was away and is back. Until the server has welcomed this player again, its lists
     * are about people whose places are not known here.
     */
    rejoined() { waiting = true; },
    get waiting() { return waiting; },
    /** Goes up with every change. */
    get version() { return version; },
    get me() { return me; },
    /** The people, never the computer's karts: { key, name, car, driver, ready, me, connected }. */
    people() {
      const out = [];
      for (let i = 0; i < rows.length; i++) {
        if (inRace && !people.has(i)) continue;
        const { name, car, driver, ready, connected } = rows[i];
        out.push({ key: keys[i], name, car, driver, ready: inRace || !!ready, me: i === me, connected: !inRace || !!connected });
      }
      return out;
    },
    /** Who came and went since the last call: { type: 'joined'|'left'|'dropped'|'back', name }. */
    takeNews() {
      const out = news;
      news = [];
      return out;
    },
  };
}

/**
 * `transport` is a joined match (`createHubMatchTransport`). `hello` is { car, driver }: the server
 * puts the account's own name in. `createWorld` and `now` go to the runner. `onClose(reason)` is
 * called once if the match closes for any reason but `dispose()`, `onRematch()` when there is news
 * about racing this group again, `onHeard()` after every other message.
 */
export function createLiveMatch({ transport, hello, createWorld, now, onClose, onRematch, onHeard }) {
  let failure = null;
  let closed = null;
  let disposed = false;
  let heard = 0;
  let rematch = null;
  let runner = null;

  const roster = createRoster({ askAgain: () => runner.client.hello() });
  runner = createOnlineRaceRunner({
    // The roster listens through the runner's own subscription: the SDK hands messages that came
    // before the first listener to that one only.
    transport: {
      send: (op, data) => transport.send(op, data),
      onMessage: (cb) => transport.onMessage((packet) => {
        heard++;
        if (packet.opCode === NET_OP.REMATCH_STATE) {
          const told = decodeJson(packet.data);
          if (!told || disposed) return;
          rematch = told;
          onRematch?.();
          return;
        }
        cb(packet);
        roster.receive(packet.opCode, packet.data);
        onHeard?.();
      }),
      onRejoin: (cb) => transport.onRejoin?.(() => {
        roster.rejoined();
        cb();
      }),
    },
    hello,
    now,
    createWorld: createWorld && ((config) => {
      try {
        return createWorld(config);
      } catch (err) {
        // Thrown inside a message, this would only reach the SDK's log.
        failure = err;
        throw err;
      }
    }),
  });
  const offClose = transport.onClose?.((reason) => {
    if (closed || disposed) return;
    closed = reason || 'ended';
    onClose?.(closed);
  });

  return {
    live: true,
    runner,
    // What main.js keeps and calls for the development test race (../online-dev.js).
    counting: false,
    pump() {},
    noteFrame() {},
    finished: () => false,
    report: () => null,
    roster,
    matchId: transport.matchId,
    /** How many messages have come from the match, the answers to the clock's pings among them. */
    get heard() { return heard; },
    /** What `createWorld` threw, or null. */
    get failure() { return failure; },
    /** Why the match closed ('kicked', 'ended', 'rejoin_failed', ...), or null while it is open. */
    get closed() { return closed; },
    /** The hub's last word on racing this group again: { phase, matchId?, name?, reason? }, or null. */
    get rematch() { return rematch; },
    /** Asks for it. The answer is the next `rematch`. */
    askRematch() { transport.send(NET_OP.REMATCH, encodeJson({ yes: true })); },
    /** Stops listening and leaves the match. */
    dispose() {
      if (disposed) return;
      disposed = true;
      offClose?.();
      runner.dispose();
      try {
        Promise.resolve(transport.leave?.()).catch(() => {});
      } catch {
        /* The socket is gone, and the match with it. */
      }
    },
  };
}
