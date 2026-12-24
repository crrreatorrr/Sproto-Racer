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
import { codeOf, messageFor, partyMessageFor } from './messages.js';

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
// A match that can hear this page says something every second, if only the answer to a ping. After
// this long without a word, in seconds, the player is told, and then the hub is asked about it.
const STILL_S = 3;
const SILENT_S = 10;
// Why the hub may refuse one more race and still take the next request for it.
const RACE_AGAIN_LATER = new Set(['room_failed', 'maintenance']);
// How long the hub may take to say where the next race is.
const REMATCH_WAIT_MS = 10000;
// Only time in which pings went out counts: a hidden tab or a frame that hangs sends none.
const LONGEST_FRAME_S = 0.1;

// Online racing itself is not possible now, whatever the player was doing.
const NO_RACING = new Set(['online_off', 'maintenance', 'version', 'server_older', 'rt_unavailable']);
const ROOM_SHUT = new Set(['room_not_found', 'ROOM_NOT_FOUND', 'room_closed', 'match_not_found', 'ended', 'match_full', 'room_full', 'race_started', 'not_admitted', 'rejected']);
// These are said on the screen the player is on, next to what they can change.
const ON_CODE = new Set([...ROOM_SHUT, 'rate_limited']);
const ON_CREATE = new Set(['busy', 'room_code_busy', 'room_failed', 'ROOM_CREATE_FAILED', 'rate_limited', 'invalid_course']);
// The room is still there: trying again goes back into it.
const ROOM_STAYS = new Set(['connection_lost', 'match_silent', 'world_failed', 'course_failed']);
// Why a page did not get into its party's room, in the words of the hub's parties. The SDK joins again
// after a lost connection, and after `match_ended` it asks the hub for the room once more.
const PARTY_CODES = new Map(Object.entries({
  connection_lost: 'rt_disconnected',
  ended: 'match_ended', empty: 'match_ended', lobby_timeout: 'match_ended', abandoned: 'match_ended',
  race_over: 'match_ended', race_timeout: 'match_ended', server_error: 'match_ended', server_shutdown: 'match_ended',
  online_off: 'not_open', not_admitted: 'removed',
  version: 'version_mismatch', sim_version_mismatch: 'version_mismatch', server_older: 'version_mismatch',
}));
/** What the SDK hears when the player would rather play alone: not one of the codes it tries again after. */
const PLAY_ALONE = 'play_alone';

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const coded = (code) => Object.assign(new Error(code), { code });
const FORGETFUL = { read: () => null, write() {}, clear() {} };

export function createOnlineFlow(options) {
  const { hub, racer, courses, loadCourse, createWorld, onView, onMatch } = options;
  // Where this tab is racing, kept through a reload (./room-memory.js).
  const memory = options.memory ?? FORGETFUL;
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
  // What this page keeps about `match`: { code, matchId, hello, courseAsked, seen, asked, waited,
  // heard, quiet, asking, next, wanted, unanswered }. `seen` is the roster version drawn, `asked`
  // and `waited` the seconds spent on the way in and on the result, `quiet` those since the match was
  // last `heard`. `next`: this is the group's next race. `wanted`: this player has asked for another
  // one; `unanswered`: and heard nothing.
  let room = null;
  // How the player got here: { kind, from, again }. `again` is what "Try again" does, or null.
  let way = { kind: null, from: null, again: null };
  let afterCheck = null;
  let pickedCourse = null;
  let codeText = '';
  let playersOnline = null;
  let noteTimer = null;
  let countTimer = null;
  let rematchTimer = null;
  let ticker = null;
  // The way into the party's room while it is under way: { done, refused }. Until the lobby is on the
  // screen, whatever goes wrong is told to whoever asked (src/hub/party.js), not to the player.
  let party = null;
  // The room of an earlier visit, which a party's trip has taken the place of.
  let aside = null;

  const at = (...screens) => !!view && screens.includes(view.screen);
  const connected = () => realtime?.state === 'open';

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
      rematch: null,
      earned: '',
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
    if (at('race') && view.connection === 'reconnecting') return 'Connection lost. Reconnecting.';
    return room?.quiet >= STILL_S ? 'Waiting for the race server.' : '';
  }

  // ---- Ending things ----

  function stopTimers() {
    if (noteTimer !== null) clearTimer(noteTimer);
    if (countTimer !== null) clearTimer(countTimer);
    if (rematchTimer !== null) clearTimer(rematchTimer);
    if (ticker !== null) clearTicker(ticker);
    noteTimer = countTimer = rematchTimer = ticker = null;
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
    memory.clear();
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

  /** `goingBack`: to the room or race this page was in. The hub lets a player do that for as long as it knows them. */
  function signInTrouble(goingBack = false) {
    const link = hub?.link;
    if (link?.ended && !(goingBack && link.ended.savesContinue)) return 'session_closed';
    if (link?.status === 'error') return 'signin_' + (Object.hasOwn(FAILURE_TEXT, link.failure ?? '') ? link.failure : 'other');
    return link?.status === 'connected' || link?.status === 'guest' ? '' : 'not_signed_in';
  }

  /** Throws the reason if not. The hub refuses too; asking first says so before the player waits. */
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

  /** Connects this page. False when something else has begun meanwhile. */
  async function dial(mine) {
    const line = await connect(hub, { reconnect: { ...RECONNECT } });
    if (mine !== run) {
      line?.disconnect();
      return false;
    }
    if (!line) throw coded('not_signed_in');
    realtime = line;
    offState = line.onState?.(connectionChanged) ?? null;
    lobby = makeLobby(line);
    return true;
  }

  /** `then`: where to when all is well. The menu, unless there is a race to go back to. */
  async function check(then = null) {
    const mine = turn();
    afterCheck = then;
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
      const trouble = signInTrouble(!!then);
      if (trouble) throw coded(trouble);
      if (!(await dial(mine))) return;
      if (!then) await ask();
    } catch (err) {
      if (mine === run) block(err);
      return;
    }
    if (mine !== run) return;
    // From here on "Try again" is about the menu, not about the race this was for.
    afterCheck = null;
    (then ?? menu)();
  }

  function block(err) {
    turn();
    leaveMatch();
    hangUp();
    show('blocked', { message: messageFor(err) });
  }

  // ---- Menu ----

  function menu() {
    // Straight back into a race, nobody has asked yet whether online racing is on.
    if (!status) {
      check();
      return;
    }
    const mine = turn();
    leaveMatch();
    memory.clear();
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

  /**
   * `work(mine)` resolves to { transport, code }. `screen` is shown while it runs. The live switch is
   * about new rooms: whoever is in one already (`inside`) may go back.
   */
  async function enter({ kind, from, screen, again, inside = false }, work) {
    const mine = turn();
    leaveMatch();
    way = { kind, from, again };
    show(screen, { kind, codeText: from === 'code' ? codeText : '', connection: realtime?.state === 'reconnecting' ? 'reconnecting' : 'ok' });
    if (screen === 'searching') startClock();
    let entered = null;
    try {
      if (!inside) await ask();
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
    if (!at('connecting', 'party')) show('connecting', { kind: way.kind, connection: view.connection });
  }

  function openRoom(courseId) {
    enter({ kind: 'private', from: 'create', screen: 'connecting', again: () => openRoom(courseId) },
      () => lobby.createRoom({ courseId, maxSeats: status.maxSeats }));
  }

  function useCode(code) {
    enter({ kind: 'private', from: 'code', screen: 'connecting', again: () => useCode(code) }, () => lobby.joinRoom(code));
  }

  /**
   * Into a match whose id this page has: one it has lost, where the server keeps the seat of a player
   * who is away, or the group's next race. `shut` is what to say when it is closed to this player, or
   * null to say the server's own reason.
   */
  function goInto(kind, place, shut) {
    enter({ kind, from: 'menu', screen: 'connecting', inside: true, again: () => goInto(kind, place, shut) }, async () => {
      const here = way;
      // Until the server has said no, the place may still be kept: also for a page that is loaded again.
      remember(place, shut === 'race_gone');
      try {
        return { ...(await lobby.rejoin(place.matchId)), code: place.code, next: place.next, back: shut === 'race_gone' };
      } catch (err) {
        if (!ROOM_SHUT.has(codeOf(err))) throw err;
        memory.clear();
        here.again = kind === 'quick' ? search : null;
        throw shut ? coded(shut) : err;
      }
    });
  }

  function goBackIn(kind, place, inRace) {
    goInto(kind, place, inRace ? 'race_gone' : 'lobby_gone');
  }

  function remember({ matchId, code }, inRace) {
    memory.write({ matchId, code, kind: way.kind, inRace });
  }

  function moveIn({ transport, code, next = false, back = false }) {
    const { car, driver } = racer();
    const hello = { car, driver };
    const live = createLiveMatch({
      transport, hello, createWorld, now,
      onClose: (reason) => matchClosed(live, reason),
      onRematch: () => rematchNews(live),
      // A hidden page draws no frames, and its party must not wait for it: the welcome is enough.
      onHeard: () => { if (party && match) frame(0); },
    });
    room = {
      code: code ?? null, matchId: transport.matchId, hello, courseAsked: false, seen: -1, asked: 0, waited: 0, heard: 0, quiet: 0, asking: false,
      next, back, wanted: false, unanswered: false,
    };
    match = live;
    // The way into a party's room is the hub's to know until this page is in it.
    if (!party) remember(room, false);
    onMatch(live);
    arriving();
  }

  // ---- With the party ----

  /**
   * The hub has a trip for this player. A page that is loaded again before it is in the party's room
   * asks for the trip once more, and does not go into the room this tab was in earlier. That one is
   * only for `resume`, should the trip come to nothing.
   */
  function setAside() {
    if (view) return;
    aside = memory.read() ?? aside;
    memory.clear();
  }

  /** The line the player reads while the hub gets the party's room ready and this page goes in. */
  function waitForParty() {
    if (at('party')) return;
    if (view) close();
    pickedCourse = null;
    codeText = '';
    playersOnline = null;
    way = { kind: 'party', from: null, again: null };
    show('party', { kind: 'party' });
  }

  /**
   * One try to get into the room the hub has for the party, on a connection of its own. Resolves once
   * the lobby is on the screen, or the race for a player who was in it. Rejects with the hub's reason.
   */
  function joinParty(matchId) {
    if (!at('party')) return Promise.reject(coded(PLAY_ALONE));
    const mine = turn();
    leaveMatch();
    hangUp();
    return new Promise((done, refused) => {
      party = { done, refused };
      goWithParty(mine, matchId).catch((err) => { if (mine === run) fail(err); });
    });
  }

  async function goWithParty(mine, matchId) {
    const trouble = signInTrouble(true);
    if (trouble) throw coded(trouble);
    if (!(await dial(mine))) return;
    const entered = await lobby.rejoin(matchId);
    if (mine === run) moveIn(entered);
    else entered.transport.leave()?.catch?.(() => {});
  }

  function inWithParty() {
    const { done } = party;
    party = null;
    done();
  }

  /** Gives up what is under way. The waiting line stays: whoever asked decides what comes now. */
  function dropParty(code) {
    const { refused } = party;
    party = null;
    turn();
    leaveMatch();
    hangUp();
    refused(coded(code));
  }

  /** The party's trip is over for this page, without a room. `code`: what to tell the player, or null. */
  function partyOver(code = null) {
    if (view && !at('party')) return;
    if (party) dropParty(PLAY_ALONE);
    if (code) {
      afterCheck = null;
      show('blocked', { kind: 'party', message: partyMessageFor(code) });
    } else if (view) {
      view = null;
      onView(null);
    }
  }

  // ---- Going wrong ----

  function fail(err) {
    if (party) {
      const code = codeOf(err);
      dropParty(PARTY_CODES.get(code) ?? code);
      return;
    }
    const { kind, from, again } = way;
    const message = messageFor(err);
    const { code } = message;
    if (message.action === 'signin' || message.action === 'reload' || NO_RACING.has(code)) {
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
    if (party) {
      fail(code);
      return;
    }
    const inRace = !!match.runner.world;
    const { kind } = way;
    const place = { matchId: room.matchId, code: room.code, next: room.next };
    if (ROOM_STAYS.has(code)) way.again = () => goBackIn(kind, place, inRace);
    fail(code);
    // Many a player reloads the page here instead of pressing "Try again".
    if (ROOM_STAYS.has(code)) remember(place, inRace);
  }

  function matchClosed(live, reason) {
    // With the result in hand the room has nothing more to give but the next race; `frame` shows it.
    if (live === match) rematchNews(live);
    if (live !== match || at('results') || live.runner.client.results) return;
    if (live.runner.error) failInRoom(live.runner.error);
    else if (reason === 'kicked') failInRoom('match_kicked');
    else if (reason !== 'rejoin_failed') failInRoom('match_ended');
    else if (party || realtime?.state === 'closed') failInRoom('connection_lost');
    // The SDK says this for a refusal and for an answer that was too slow. The place may still be
    // kept, so ask once more: only the server can say that it is gone.
    else goBackIn(way.kind, { matchId: room.matchId, code: room.code, next: room.next }, !!live.runner.world);
  }

  /** The SDK's connection. `disconnect()` from here never gets this far: `hangUp` stops listening first. */
  function connectionChanged(state) {
    if (state === 'closed') {
      // A search or a join in progress hears of it through its own answer, and the next press on a
      // menu connects again.
      if (match && !at('results') && !match.runner.client.results) failInRoom('connection_lost');
      return;
    }
    if (!at('searching', 'connecting', 'party', 'lobby', 'race')) return;
    if (state === 'reconnecting') {
      if (room) room.quiet = 0;
      view = { ...view, connection: 'reconnecting' };
      if (noteTimer !== null) clearTimer(noteTimer);
      noteTimer = null;
      view.note = standingNote();
      onView(view);
    } else if (state === 'open' && !match) patch({ connection: 'ok' });
  }

  /**
   * In a room, back means that the server has said welcome again. Only then is it known whether it
   * kept this player ready: it does if the new connection came before it missed the old one.
   */
  function backAgain() {
    if (view.connection === 'ok' || !connected() || match.roster.waiting) return;
    const askReady = at('lobby') && view.saidReady && !match.roster.people().some((p) => p.me && p.ready);
    patch({ connection: 'ok', note: '' });
    if (at('lobby', 'race')) note(askReady ? 'You are back. Press Ready again.' : 'You are back.');
  }

  /**
   * Leaves a match that has gone silent. The hub gives the place to the account's newest page and
   * tells the old one nothing, and a match can die without a word. Staying would freeze this page,
   * and its next reconnect would take the place back from the other one.
   */
  function listen(dt) {
    const here = room;
    if (here.heard !== match.heard || !connected()) {
      const still = here.quiet >= STILL_S;
      here.heard = match.heard;
      here.quiet = 0;
      if (still && noteTimer === null) patch({ note: standingNote() });
      return;
    }
    const before = here.quiet;
    here.quiet += Math.min(dt, LONGEST_FRAME_S);
    if (before < STILL_S && here.quiet >= STILL_S && noteTimer === null) patch({ note: standingNote() });
    if (here.quiet < SILENT_S || here.asking) return;
    // Or the whole connection is dead and the SDK has not noticed yet. Then it will reconnect, and
    // the place is still this page's.
    here.asking = true;
    const { heard } = here;
    lobby.answers().then((alive) => {
      if (here !== room) return;
      here.asking = false;
      if (alive && match.heard === heard) failInRoom('match_silent');
      else here.quiet = Math.min(here.quiet, STILL_S);
    });
  }

  // ---- In a room ----

  /** Other players' titles do not reach this page. */
  function ownTitle() {
    const title = options.title?.();
    return title ? { title } : null;
  }

  function players() {
    return match.roster.people().map(({ key, name, car, driver, ready, me, connected }) => ({
      key, name, car: carById(car).name, driver: driverById(driver).name, ready, me, connected, ...(me && ownTitle()),
    }));
  }

  function roomShown() {
    const { courseId, laps, seatCount } = match.runner.client.room ?? {};
    return {
      code: room.code, courseId, courseName: courses.find((course) => course.id === courseId)?.name ?? '', laps, seats: seatCount,
      ...(room.next && { again: true }),
    };
  }

  function tellNews() {
    for (const { type, name } of match.roster.takeNews()) {
      const who = name || 'A player';
      if (type === 'joined') note(`${who} joined.`);
      else if (type === 'left') note(`${who} left the room.`);
      else if (type === 'dropped') note(`${who} dropped out. The computer drives on.`);
      else if (type === 'driving') note('You are back. The computer drove for you.');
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
      if (party) {
        remember(room, false);
        inWithParty();
      }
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
      remember(room, true);
      room.seen = match.roster.version;
      match.roster.takeNews();
      const { connection } = view;
      show('race', { kind: way.kind, connection, room: roomShown(), players: players(), courseReady: true, saidReady: true });
      if (party) {
        room.back = true;
        inWithParty();
      }
      if (room.back) note('You are back.');
      else patch({ note: standingNote() });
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
    memory.clear();
    const seat = match.runner.localSeat;
    const time = (row) => (row?.finishUs != null ? timeText(row.finishUs / 1e6) : null);
    const mine = standings.find((row) => row.seat === seat);
    const shown = roomShown();
    show('results', {
      kind: way.kind,
      room: shown,
      players: players(),
      rematch: offer(),
      results: {
        place: mine?.place ?? null,
        racers: standings.length,
        time: time(mine),
        laps: shown.laps,
        rows: standings.map((row) => ({
          place: row.place, name: row.name, car: carById(row.car).name, time: time(row), me: row.seat === seat, cpu: !row.human,
          ...(row.seat === seat && ownTitle()),
        })),
      },
    });
    // The hub's server decides alone what a win earns. This only says when to look for it.
    if (mine?.place === 1 && mine.finishUs != null) options.onWin?.();
  }

  // ---- Racing again ----

  /** What the result screen says about racing this group again: { state, text, off? }, or null. */
  function offer() {
    const { rematch, closed } = match;
    const no = (text) => ({ state: 'closed', text });
    if (!rematch) return null;
    // The next race is a room of its own: it is there whatever becomes of this one.
    if (rematch.phase === 'started') {
      return room.wanted ? { state: 'asked', text: '' } : { state: 'started', text: `${rematch.name || 'A player'} wants to race again.` };
    }
    // Not now, but the room still offers it.
    if (!closed && RACE_AGAIN_LATER.has(rematch.reason)) return { state: room.wanted ? 'asked' : 'open', text: messageFor(rematch.reason).text };
    // `off`: online racing itself is off, so another room is no way on either.
    if (!closed && rematch.reason === 'online_off') return { ...no(messageFor('online_off').text), off: true };
    if (closed || rematch.phase !== 'open') {
      return no(!closed && rematch.reason && rematch.reason !== 'timeout' ? messageFor(rematch.reason).text : 'This room has closed.');
    }
    if (room.unanswered) return no('The race server did not answer.');
    return { state: room.wanted ? 'asked' : 'open', text: '' };
  }

  /** The hub said something about the next race, or this room closed. */
  function rematchNews(live) {
    if (live !== match || !at('results')) return;
    const { phase, matchId } = live.rematch ?? {};
    if (phase === 'started' && room.wanted) {
      goNext(matchId);
      return;
    }
    // An open offer again means that the connection was away: what was asked before may be lost.
    if (phase === 'open') {
      room.unanswered = false;
      if (room.wanted && !live.closed) live.askRematch();
    }
    if (phase !== 'open' || live.closed) stopAsking();
    patch({ rematch: offer() });
  }

  function stopAsking() {
    room.wanted = false;
    if (rematchTimer !== null) clearTimer(rematchTimer);
    rematchTimer = null;
  }

  function goNext(matchId) {
    goInto(way.kind, { matchId, code: room.code, next: true }, null);
  }

  /** Once per animation frame while there is a match. After 'race' main.js moves the race on itself. */
  function frame(dt) {
    if (!match || !view || at('results')) return;
    const { runner } = match;
    if (!runner.world) runner.advance(dt, null);
    if (match.failure) {
      console.warn('[online] race not set up', match.failure);
      failInRoom('world_failed');
      return;
    }
    backAgain();
    if (at('lobby', 'race') && !runner.client.results) listen(dt);
    if (runner.world && !at('race') && !runner.error) raceFrame();
    else {
      const result = resultNow(dt);
      if (result) finish(result);
      else if (runner.error) failInRoom(runner.error);
      else if (runner.world) raceFrame();
      else if (runner.client.phase === 'lobby') lobbyFrame();
      else if (!connected()) room.asked = 0;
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

  /** After a reload in a room or a race: goes back in by itself. False when there is none. */
  function resume() {
    const place = memory.read() ?? aside;
    if (view || !place) return false;
    aside = null;
    pickedCourse = null;
    codeText = '';
    playersOnline = null;
    check(() => goBackIn(place.kind, place, place.inRace));
    return true;
  }

  function close() {
    const shown = view;
    // The player would rather play alone, now or while the room was already answering.
    const alone = at('party');
    if (alone) options.onAlone?.();
    if (party) dropParty(PLAY_ALONE);
    view = null;
    turn();
    leaveMatch();
    forget();
    hangUp();
    if (shown) onView(null);
  }

  /** The player went somewhere else on purpose: a reload does not bring them back into the room. */
  function forget() {
    aside = null;
    memory.clear();
  }

  function leave() {
    if (at('searching', 'connecting', 'lobby', 'race', 'results')) menu();
  }

  function cancel() {
    if (at('checking', 'party')) close();
    else if (at('searching')) menu();
    else if (at('connecting')) {
      if (way.from === 'create') pickCourse();
      else if (way.from === 'code') typeCode();
      else menu();
    }
  }

  function back() {
    if (at('menu', 'checking', 'blocked', 'party')) close();
    else if (at('connecting')) cancel();
    else if (view) menu();
  }

  return {
    get view() { return view; },
    open,
    resume,
    setAside,
    waitForParty,
    joinParty,
    partyOver,
    forget,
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
    /** Says on the result screen what the race has earned. False when that screen is gone, or says something already. */
    earned(text) {
      if (!at('results') || view.earned) return false;
      patch({ earned: text });
      return true;
    },
    ready(on = true) {
      if (!at('lobby') || view.connection !== 'ok' || (on && !view.courseReady)) return;
      match.runner.setReady(!!on);
    },
    leave,
    back,
    retry() {
      if (at('blocked')) check(afterCheck);
      else if (view?.message?.action === 'retry') way.again?.();
    },
    /** After a race, with the group that raced it. The first who asks makes the hub open the next room. */
    raceAgain() {
      if (!at('results') || !['open', 'started'].includes(view.rematch?.state)) return;
      if (match.rematch.phase === 'started') {
        goNext(match.rematch.matchId);
        return;
      }
      room.wanted = true;
      rematchTimer = setTimer(() => {
        rematchTimer = null;
        room.wanted = false;
        room.unanswered = true;
        patch({ rematch: offer() });
      }, REMATCH_WAIT_MS);
      match.askRematch();
      patch({ rematch: offer() });
    },
    /** After a race, without that group: another search or another room. */
    again() {
      if (!at('results', 'error')) return;
      if (way.kind === 'quick') search();
      else pickCourse();
    },
  };
}
