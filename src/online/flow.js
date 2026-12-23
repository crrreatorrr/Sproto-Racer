// The state machine behind the online screens: what the player asks for goes to the hub, and what
// comes back becomes a view that src/online/screens.js draws. No DOM here.
//
// Every step that waits for an answer remembers which `run` it belongs to. Whatever replaces what
// was going on starts a new run, so a late answer finds itself out of date: it gives back what it
// got (a match, a ticket, a connection) and changes nothing.

import { FAILURE_TEXT } from '../hub/account.js';
import { createHubLobby, statusProblem } from '../net/hub-lobby.js';
import { normalizeRoomCode } from '../net/protocol.js';
import { realtimeForHub } from '../net/transport.js';
import { carById, driverById } from '../roster.js';
import { timeText } from '../session.js';
import { createLiveMatch } from './live-match.js';
import { codeOf, messageFor } from './messages.js';

// The AI drives for a player who is away, and an abandoned race closes after 30 s: trying for
// longer than this would come back to nothing.
const RECONNECT = { giveUpAfterMs: 25000, maxDelayMs: 4000 };
const STATUS_FRESH_MS = 60000;
const NOTE_MS = 5000;
const COUNT_EVERY_MS = 15000;
// How long the server's result waits for this page's own race to reach the line, in seconds.
const RESULT_WAIT_S = 3;
// How long a room may take to answer the first hello, in seconds.
const HELLO_WAIT_S = 15;

// Online racing itself is not possible now, whatever the player was doing.
const NO_RACING = new Set(['online_off', 'maintenance', 'version', 'server_older', 'rt_unavailable']);
const ROOM_SHUT = new Set(['room_not_found', 'ROOM_NOT_FOUND', 'room_closed', 'match_not_found', 'ended', 'match_full', 'room_full', 'race_started', 'not_admitted', 'rejected']);
// These are said on the screen the player is on, next to what they can change.
const ON_CODE = new Set([...ROOM_SHUT, 'rate_limited']);
const ON_CREATE = new Set(['busy', 'room_code_busy', 'room_failed', 'ROOM_CREATE_FAILED', 'rate_limited', 'invalid_course']);
// The room is still there: trying again goes back into it.
const ROOM_STAYS = new Set(['connection_lost', 'world_failed', 'course_failed']);

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const coded = (code) => Object.assign(new Error(code), { code });

export function createOnlineFlow(options) {
  const { hub, racer, courses, loadCourse, createWorld, onView, onMatch } = options;
  const connect = options.connect ?? realtimeForHub;
  const makeLobby = options.makeLobby ?? createHubLobby;
  const now = options.now ?? (() => performance.now());
  // Called as plain functions: a browser's timers refuse to run as methods of another object.
  const setTimer = options.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimeout ?? ((id) => clearTimeout(id));
  const setTicker = options.setInterval ?? ((fn, ms) => setInterval(fn, ms));
  const clearTicker = options.clearInterval ?? ((id) => clearInterval(id));

  let view = null;
  let run = 0;
  let realtime = null;
  let lobby = null;
  let offState = null;
  let status = null;
  let statusAt = 0;
  let match = null;
  // What this page keeps about `match`: { code, matchId, hello, courseAsked, seen, asked, waited }.
  // `seen` is the roster version drawn, `asked` and `waited` the seconds spent on the way in and on
  // the result.
  let room = null;
  // How the player got here: { kind, from, again }. `again` is what "Try again" does, or null.
  let way = { kind: null, from: null, again: null };
  let pickedCourse = null;
  let codeText = '';
  let playersOnline = null;
  let noteTimer = null;
  let countTimer = null;
  let ticker = null;

  const at = (...screens) => !!view && screens.includes(view.screen);

  // ---- The view ----

  function racerNames() {
    const { car, driver } = room?.hello ?? racer();
    return { car: carById(car).name, driver: driverById(driver).name };
  }

  function offered() {
    const known = status?.courses ?? [];
    return known.length ? courses.filter((course) => known.includes(course.id)) : courses;
  }

  function defaultCourse(list) {
    const wanted = pickedCourse ?? options.courseId?.();
    return (list.find((course) => course.id === wanted) ?? list[0])?.id ?? null;
  }

  function show(screen, changes = {}) {
    const list = offered();
    view = {
      screen,
      kind: null,
      message: null,
      racer: racerNames(),
      playersOnline,
      courses: list.map(({ id, name }) => ({ id, name })),
      courseId: defaultCourse(list),
      codeText: '',
      seconds: 0,
      room: null,
      players: [],
      courseReady: false,
      saidReady: false,
      connection: 'ok',
      note: '',
      results: null,
      ...changes,
    };
    onView(view);
  }

  /** The same screen with something on it changed. Says nothing when nothing did. */
  function patch(changes) {
    if (!view || Object.keys(changes).every((key) => same(view[key], changes[key]))) return;
    view = { ...view, ...changes };
    onView(view);
  }

  function note(text) {
    if (noteTimer !== null) clearTimer(noteTimer);
    noteTimer = setTimer(() => {
      noteTimer = null;
      patch({ note: standingNote() });
    }, NOTE_MS);
    patch({ note: text });
  }

  // The lobby screen says by itself that the connection dropped. The race shows this line only.
  function standingNote() {
    if (view?.connection !== 'reconnecting') return '';
    if (view.screen === 'race') return 'Connection lost. Reconnecting.';
    return view.screen === 'lobby' && view.saidReady ? 'When you are back, press Ready again.' : '';
  }

  // ---- Ending things ----

  function stopTimers() {
    if (noteTimer !== null) clearTimer(noteTimer);
    if (countTimer !== null) clearTimer(countTimer);
    if (ticker !== null) clearTicker(ticker);
    noteTimer = countTimer = ticker = null;
  }

  /** Whatever was going on is over. Returns the new run. */
  function turn() {
    run++;
    stopTimers();
    lobby?.cancel()?.catch?.(() => {});
    return run;
  }

  function leaveMatch() {
    if (!match) return;
    const gone = match;
    match = null;
    room = null;
    gone.dispose();
    onMatch(null);
  }

  function hangUp() {
    offState?.();
    offState = null;
    lobby = null;
    status = null;
    const line = realtime;
    realtime = null;
    line?.disconnect();
  }

  // ---- Whether this account can race online now ----

  function signInTrouble() {
    const link = hub?.link;
    if (link?.status === 'error') return 'signin_' + (Object.hasOwn(FAILURE_TEXT, link.failure ?? '') ? link.failure : 'other');
    return link?.status === 'connected' || link?.status === 'guest' ? '' : 'not_signed_in';
  }

  /** Throws the reason if not. The hub does not check the live switch for a room code, so this does. */
  async function ask() {
    const trouble = signInTrouble();
    if (trouble) throw coded(trouble);
    if (!status || now() - statusAt > STATUS_FRESH_MS) {
      const line = lobby;
      const got = await line.serverStatus().catch((err) => {
        // The server answers this one way only when its own two halves disagree: a reload is no help.
        throw codeOf(err) === 'version_mismatch' ? coded('version') : err;
      });
      if (line !== lobby) return;
      status = got;
      statusAt = now();
    }
    const problem = statusProblem(status);
    if (problem) throw coded(problem);
  }

  async function check() {
    const mine = turn();
    leaveMatch();
    hangUp();
    show('checking');
    try {
      await hub?.ready;
    } catch {
      /* `link` says what went wrong. */
    }
    if (mine !== run) return;
    try {
      const trouble = signInTrouble();
      if (trouble) throw coded(trouble);
      const line = await connect(hub, { reconnect: { ...RECONNECT } });
      if (mine !== run) {
        line?.disconnect();
        return;
      }
      if (!line) throw coded('not_signed_in');
      realtime = line;
      offState = line.onState?.(connectionChanged) ?? null;
      lobby = makeLobby(line);
      await ask();
    } catch (err) {
      if (mine === run) block(err);
      return;
    }
    if (mine === run) menu();
  }

  function block(err) {
    turn();
    leaveMatch();
    hangUp();
    show('blocked', { message: messageFor(err) });
  }

  // ---- Menu ----

  function menu() {
    const mine = turn();
    leaveMatch();
    way = { kind: null, from: null, again: null };
    show('menu');
    countPlayers(mine);
  }

  async function countPlayers(mine) {
    try {
      const count = await lobby.onlineCount();
      if (mine !== run) return;
      playersOnline = count;
      patch({ playersOnline });
    } catch {
      /* Only a number to look at. */
    }
    if (mine === run) countTimer = setTimer(() => countPlayers(mine), COUNT_EVERY_MS);
  }

  function pickCourse(message = null) {
    turn();
    leaveMatch();
    show('create', { message });
  }

  function typeCode(message = null) {
    turn();
    leaveMatch();
    show('code', { message, codeText });
  }

  // ---- Ways into a room ----

  /** `work(mine)` resolves to { transport, code }. `screen` is shown while it runs. */
  async function enter({ kind, from, screen, again }, work) {
    const mine = turn();
    leaveMatch();
    way = { kind, from, again };
    show(screen, { kind, codeText: from === 'code' ? codeText : '' });
    if (screen === 'searching') startClock();
    let entered = null;
    try {
      await ask();
      if (mine !== run) return;
      entered = await work(mine);
    } catch (err) {
      if (mine === run) fail(err);
      return;
    }
    if (mine !== run) {
      entered.transport.leave()?.catch?.(() => {});
      return;
    }
    moveIn(entered);
  }

  function startClock() {
    const since = now();
    ticker = setTicker(() => patch({ seconds: Math.floor((now() - since) / 1000) }), 500);
  }

  function search() {
    enter({ kind: 'quick', from: 'menu', screen: 'searching', again: search }, async (mine) => ({
      code: null,
      transport: await lobby.quickMatch({
        maxSeats: status.maxSeats,
        onFound: () => { if (mine === run) arriving(); },
      }),
    }));
  }

  function arriving() {
    stopTimers();
    if (!at('connecting')) show('connecting', { kind: way.kind, connection: view.connection });
  }

  function openRoom(courseId) {
    enter({ kind: 'private', from: 'create', screen: 'connecting', again: () => openRoom(courseId) },
      () => lobby.createRoom({ courseId, maxSeats: status.maxSeats }));
  }

  function useCode(code) {
    enter({ kind: 'private', from: 'code', screen: 'connecting', again: () => useCode(code) }, () => lobby.joinRoom(code));
  }

  /** Back into a match this page has lost. The server keeps the seat of a player who is away. */
  function goBackIn(kind, { matchId, code }, inRace) {
    enter({ kind, from: 'menu', screen: 'connecting', again: () => goBackIn(kind, { matchId, code }, inRace) }, async () => {
      const here = way;
      try {
        return { ...(await lobby.rejoin(matchId)), code };
      } catch (err) {
        if (!ROOM_SHUT.has(codeOf(err))) throw err;
        here.again = kind === 'quick' ? search : null;
        throw coded(inRace ? 'race_gone' : 'lobby_gone');
      }
    });
  }

  function moveIn({ transport, code }) {
    const { car, driver } = racer();
    const hello = { car, driver };
    const live = createLiveMatch({ transport, hello, createWorld, now, onClose: (reason) => matchClosed(live, reason) });
    room = { code: code ?? null, matchId: transport.matchId, hello, courseAsked: false, seen: -1, asked: 0, waited: 0 };
    match = live;
    onMatch(live);
    arriving();
  }

  // ---- Going wrong ----

  function fail(err) {
    const { kind, from, again } = way;
    const message = messageFor(err);
    const { code } = message;
    if (message.action === 'hub' || message.action === 'reload' || NO_RACING.has(code)) {
      block(err);
      return;
    }
    if (from === 'code' && ON_CODE.has(code)) {
      typeCode(message);
      return;
    }
    if (from === 'create' && ON_CREATE.has(code)) {
      pickCourse(message);
      return;
    }
    turn();
    leaveMatch();
    let { action } = message;
    // Another search finds another room.
    if (kind === 'quick' && ROOM_SHUT.has(code)) action = 'retry';
    if (action === 'retry' && !again) action = null;
    show('error', { kind, message: { ...message, action } });
  }

  /** Something ended a match this page was in. */
  function failInRoom(code) {
    const inRace = !!match.runner.world;
    const { kind } = way;
    const place = { matchId: room.matchId, code: room.code };
    if (ROOM_STAYS.has(code)) way.again = () => goBackIn(kind, place, inRace);
    fail(code);
  }

  function matchClosed(live, reason) {
    // With the result in hand the room has nothing more to give; `frame` shows it.
    if (live !== match || at('results') || live.runner.client.results) return;
    if (live.runner.error) failInRoom(live.runner.error);
    else if (reason === 'kicked') failInRoom('match_kicked');
    else if (reason !== 'rejoin_failed') failInRoom('match_ended');
    else if (realtime?.state === 'closed') failInRoom('connection_lost');
    else failInRoom(live.runner.world ? 'race_gone' : 'lobby_gone');
  }

  /** The SDK's connection. `disconnect()` from here never gets this far: `hangUp` stops listening first. */
  function connectionChanged(state) {
    if (state === 'closed') {
      // A search or a join in progress hears of it through its own answer, and the next press on a
      // menu connects again.
      if (match && !at('results') && !match.runner.client.results) failInRoom('connection_lost');
      return;
    }
    if (!at('searching', 'connecting', 'lobby', 'race')) return;
    if (state === 'reconnecting') {
      view = { ...view, connection: 'reconnecting' };
      if (noteTimer !== null) clearTimer(noteTimer);
      noteTimer = null;
      view.note = standingNote();
      onView(view);
    } else if (state === 'open' && view.connection === 'reconnecting') {
      // The server took this player off the lobby list and has put them back, not ready.
      const again = at('lobby') && view.saidReady;
      patch({ connection: 'ok', note: '' });
      if (match) note(again ? 'You are back. Press Ready again.' : 'You are back.');
    }
  }

  // ---- In a room ----

  function players() {
    return match.roster.people().map(({ key, name, car, driver, ready, me, connected }) => ({
      key, name, car: carById(car).name, driver: driverById(driver).name, ready, me, connected,
    }));
  }

  function roomShown() {
    const { courseId, laps, seatCount } = match.runner.client.room ?? {};
    return { code: room.code, courseId, courseName: courses.find((course) => course.id === courseId)?.name ?? '', laps, seats: seatCount };
  }

  function tellNews() {
    for (const { type, name } of match.roster.takeNews()) {
      const who = name || 'A player';
      if (type === 'left') note(`${who} left the room.`);
      else if (type === 'dropped') note(`${who} dropped out. The computer drives on.`);
      else note(`${who} is back.`);
    }
  }

  function askForCourse() {
    const live = match;
    room.courseAsked = true;
    const { courseId } = live.runner.client.room;
    new Promise((resolve) => resolve(loadCourse(courseId))).then(() => {
      if (live === match && at('lobby')) patch({ courseReady: true });
    }, (err) => {
      console.warn('[online] circuit did not load', courseId, err);
      // With the race set up, `createWorld` has loaded it or has failed by itself.
      if (live === match && at('lobby') && !live.runner.world) failInRoom('course_failed');
    });
  }

  function lobbyFrame() {
    if (!at('lobby')) {
      // In the room: from here a problem is about the room, not about how the player got in.
      way = { ...way, from: null, again: way.kind === 'quick' ? search : null };
      room.seen = match.roster.version;
      match.roster.takeNews();
      const people = players();
      const { connection } = view;
      show('lobby', { kind: way.kind, connection, room: roomShown(), players: people, saidReady: people.some((p) => p.me && p.ready) });
      return;
    }
    // A frame later than the lobby itself, so the player sees the room before a slow load.
    if (!room.courseAsked) askForCourse();
    if (!match || room.seen === match.roster.version) return;
    room.seen = match.roster.version;
    const people = players();
    patch({ players: people, saidReady: people.some((p) => p.me && p.ready) });
    tellNews();
  }

  function raceFrame() {
    if (!at('race')) {
      stopTimers();
      way = { ...way, from: null, again: way.kind === 'quick' ? search : null };
      room.seen = match.roster.version;
      match.roster.takeNews();
      const { connection } = view;
      show('race', { kind: way.kind, connection, room: roomShown(), players: players(), courseReady: true, saidReady: true });
      patch({ note: standingNote() });
      return;
    }
    if (room.seen === match.roster.version) return;
    room.seen = match.roster.version;
    patch({ players: players() });
    tellNews();
  }

  /** The server's result, once this page's own race has got there too or no longer can. */
  function resultNow(dt) {
    const { runner, closed } = match;
    const told = runner.client.results;
    if (!told) return null;
    room.waited += dt;
    return runner.results() || closed || runner.error || room.waited > RESULT_WAIT_S ? told : null;
  }

  function finish({ standings }) {
    stopTimers();
    const seat = match.runner.localSeat;
    const time = (row) => (row?.finishUs != null ? timeText(row.finishUs / 1e6) : null);
    const mine = standings.find((row) => row.seat === seat);
    const shown = roomShown();
    show('results', {
      kind: way.kind,
      room: shown,
      players: players(),
      results: {
        place: mine?.place ?? null,
        racers: standings.length,
        time: time(mine),
        laps: shown.laps,
        rows: standings.map((row) => ({
          place: row.place, name: row.name, car: carById(row.car).name, time: time(row), me: row.seat === seat, cpu: !row.human,
        })),
      },
    });
  }

  /** Once per animation frame while there is a match. After 'race' main.js moves the race on itself. */
  function frame(dt) {
    if (!match || !view || at('results')) return;
    const { runner } = match;
    if (!runner.world) runner.advance(dt, null);
    if (match.failure) {
      console.warn('[online] race not set up', match.failure);
      failInRoom('world_failed');
    } else if (runner.world && !at('race') && !runner.error) raceFrame();
    else {
      const result = resultNow(dt);
      if (result) finish(result);
      else if (runner.error) failInRoom(runner.error);
      else if (runner.world) raceFrame();
      else if (runner.client.phase === 'lobby') lobbyFrame();
      else if ((room.asked += dt) > HELLO_WAIT_S) fail('timeout');
    }
  }

  // ---- What the player can do ----

  function open() {
    if (view) {
      // Back from the garage, with another racer perhaps.
      view = { ...view, racer: racerNames() };
      onView(view);
      return;
    }
    pickedCourse = null;
    codeText = '';
    playersOnline = null;
    check();
  }

  function close() {
    const shown = view;
    view = null;
    turn();
    leaveMatch();
    hangUp();
    if (shown) onView(null);
  }

  function leave() {
    if (at('searching', 'connecting', 'lobby', 'race', 'results')) menu();
  }

  function cancel() {
    if (at('checking')) close();
    else if (at('searching')) menu();
    else if (at('connecting')) {
      if (way.from === 'create') pickCourse();
      else if (way.from === 'code') typeCode();
      else menu();
    }
  }

  function back() {
    if (at('menu', 'checking', 'blocked')) close();
    else if (at('connecting')) cancel();
    else if (view) menu();
  }

  return {
    get view() { return view; },
    open,
    close,
    frame,
    find() {
      if (at('menu', 'create', 'code', 'error')) search();
    },
    showCreate() {
      if (at('menu', 'code', 'searching', 'connecting', 'results', 'error')) pickCourse();
    },
    create(courseId = view?.courseId) {
      if (!at('create', 'menu', 'code', 'error')) return;
      pickedCourse = courseId;
      openRoom(courseId);
    },
    showCode() {
      if (at('results')) codeText = '';
      if (at('menu', 'create', 'searching', 'connecting', 'results', 'error')) typeCode();
    },
    join(text) {
      if (!at('code', 'menu', 'create', 'error')) return;
      codeText = String(text ?? '').trim();
      const code = normalizeRoomCode(codeText);
      if (code) useCode(code);
      else typeCode(messageFor('INVALID_ROOM_CODE'));
    },
    cancel,
    ready(on = true) {
      if (!at('lobby') || view.connection !== 'ok' || (on && !view.courseReady)) return;
      match.runner.setReady(!!on);
    },
    leave,
    back,
    retry() {
      if (at('blocked')) check();
      else if (view?.message?.action === 'retry') way.again?.();
    },
    /** After a race: the server has no rematch, so it is another search or another room. */
    again() {
      if (!at('results', 'error')) return;
      if (way.kind === 'quick') search();
      else pickCourse();
    },
  };
}
