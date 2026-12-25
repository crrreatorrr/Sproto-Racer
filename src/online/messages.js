// What the online screens say. Every code the hub, the SDK, the match host or this game can give
// for "no" has a plain sentence here; the code itself only travels in `message.code`.
//
// `action` is what helps: 'signin' (at the hub, and back), 'reload' (get the new version), 'retry', or null.

import { FAILURE_TEXT } from '../hub/account.js';

const say = (title, text, action = null) => ({ title, text, action });

const SESSION = say('Your hub session has ended', 'Sign in again to race online.', 'signin');
const signIn = (text) => say('Sign-in did not work', `${text}.`, 'signin');
const OUTDATED = say('Your game is out of date', 'Reload the page to get the newest version, then race online.', 'reload');
const SIM_DIFFERS = say(
  'Your game is out of date',
  'This page and the race server have different versions of the game. Reload the page. If that does not help, try again later.',
  'reload',
);
const SERVER_BEHIND = say('The race server is being updated', 'It does not have this version of the game yet. Try again later. Single player works as usual.', 'retry');
const ROOM_FULL = say('This room is full', 'All the places are taken. Ask for another room, or find a race.');
const ROOM_CLOSED = say('This room has closed', 'Nobody can join it any more. Make a new room, or find a race.');
const NO_ROOM_MADE = say('The room was not made', 'The race server could not open a room. Try again.', 'retry');
const NOT_FOUND = say('Room not found', 'No open room has this code. Check the code. If the race has already started, ask for a new room.');
const NO_CONNECTION = say('No connection to the race server', 'Check your internet connection, then try again.', 'retry');
const REFUSED = say('The race server said no', 'It could not use what this page sent. Reload the page and try again.', 'reload');
const RACER_UNKNOWN = say('This racer cannot race online', 'The race server does not know this car or driver. Choose another one.');

const MESSAGES = new Map(Object.entries({
  // Who is playing.
  not_signed_in: say('Sign in to race online', 'Online races need a hub account. To play as a guest, start the game from the hub.', 'signin'),
  signin_link: signIn(FAILURE_TEXT.link),
  signin_session: SESSION,
  signin_offline: signIn(FAILURE_TEXT.offline),
  signin_hub: signIn(FAILURE_TEXT.hub),
  signin_other: signIn('The hub could not sign you in'),
  no_session: SESSION,
  session_closed: SESSION,
  session_expired: SESSION,
  session_superseded: SESSION,
  not_game_session: SESSION,
  unauthorized: SESSION,
  wrong_scope: SESSION,

  // Whether there are online races at all.
  online_off: say('Online racing is off', 'Online racing is switched off right now. Single player works as usual.'),
  maintenance: say('Online racing is taking a break', 'The race server is being worked on. Try again in a few minutes.', 'retry'),
  version_mismatch: OUTDATED,
  version: SERVER_BEHIND,
  sim_version_mismatch: SIM_DIFFERS,
  server_older: SERVER_BEHIND,

  // Getting a room.
  busy: say('All rooms are in use', 'Every race room is taken right now. Try again in a minute.', 'retry'),
  NO_ROOM: say('No free room', 'You were matched, but every race room was taken. Try again.', 'retry'),
  room_code_busy: NO_ROOM_MADE,
  room_failed: NO_ROOM_MADE,
  ROOM_CREATE_FAILED: NO_ROOM_MADE,
  rate_limited: say('Too many tries', 'Wait a minute, then try again.', 'retry'),
  invalid_course: say('This circuit is not online', 'The race server does not have this circuit. Choose another one.'),
  INVALID_ROOM_CODE: say('That is not a room code', 'A room code has six letters and numbers. It never has 0, 1, I, L or O.'),
  room_not_found: NOT_FOUND,
  ROOM_NOT_FOUND: NOT_FOUND,
  room_closed: ROOM_CLOSED,
  match_not_found: ROOM_CLOSED,
  ended: ROOM_CLOSED,
  match_full: ROOM_FULL,
  room_full: ROOM_FULL,
  race_started: say('This race has started', 'Nobody can join after the start. Ask for a new room, or find another race.'),
  not_admitted: say('This room is private', 'Join it with its room code.'),
  rejected: say('This room did not let you in', 'Ask for another room, or find a race.'),
  bad_mode: REFUSED,
  bad_json: REFUSED,
  bad_game: REFUSED,
  malformed: REFUSED,
  bad_hello: REFUSED,

  // The racer.
  locked_car: say('This car could not be confirmed', 'The race server could not confirm the Relic that goes with this car. Choose another car and try again.'),
  locked_driver: say('This driver could not be confirmed', 'The race server could not confirm the Relic that goes with this driver. Choose another driver and try again.'),
  invalid_car: RACER_UNKNOWN,
  invalid_driver: RACER_UNKNOWN,
  invalid_choice: RACER_UNKNOWN,

  // A room or race that stopped.
  empty: say('The room has closed', 'It was empty for too long.', 'retry'),
  lobby_timeout: say('The room has closed', 'The race was not started in time.', 'retry'),
  race_timeout: say('The race was stopped', 'It went on for too long, so the race server ended it.', 'retry'),
  abandoned: say('The race has closed', 'Everyone was away for too long.', 'retry'),
  race_over: say('The race is over', 'It finished before you got back.', 'retry'),
  server_error: say('The race was stopped', 'Something went wrong on the race server.', 'retry'),
  server_shutdown: say('The race was stopped', 'The race server is restarting. Try again in a few minutes.', 'retry'),
  match_ended: say('The race has closed', 'The race server closed this room.', 'retry'),
  match_kicked: say('You are racing somewhere else', 'This account joined the race from another tab or device, so it stopped here.'),
  // The hub does not tell a page that another one took its place: all it notices is the silence.
  match_silent: say('The room stopped answering', 'You may be racing in another tab or on another device. If you are not, try again to go back in.', 'retry'),
  lobby_gone: say('You are out of the room', 'The race started, or the room closed, before you got back.', 'retry'),
  race_gone: say('You are out of the race', 'It ended before you got back.', 'retry'),
  world_failed: say('The race did not load', 'The circuit could not be set up on this device. Try again.', 'retry'),
  course_failed: say('The circuit did not load', 'Check your internet connection, then try again.', 'retry'),

  // The connection.
  connection_lost: say('Connection lost', 'The race server could not be reached for too long. Check your internet connection, then try again.', 'retry'),
  rt_connect_failed: NO_CONNECTION,
  rt_disconnected: NO_CONNECTION,
  rt_closed: NO_CONNECTION,
  timeout: say('No answer from the race server', 'It took too long to answer. Try again.', 'retry'),
  rt_timeout: say('No answer from the race server', 'It took too long to answer. Try again.', 'retry'),
  rest_failed: say('The race server had a problem', 'Try again in a moment.', 'retry'),
  rpc_failed: say('The race server had a problem', 'Try again in a moment.', 'retry'),
  rt_unavailable: say('This browser cannot race online', 'It has no way to stay connected to the race server. Try a newer browser.'),
}));

// The same for a page that came with its party (src/hub/party.js). The place there is given up by then,
// so nothing here offers another try, but for a page that is out of date: the hub keeps that one's place.
const NOT_IN_TIME = say('You did not get into the room', 'The race server did not answer in time. Check your internet connection. Your party can take you along again from the hub.');
const PARTY_MESSAGES = new Map(Object.entries({
  not_open: say('Online racing is not open for you yet', 'Your party races without you this time. Single player works as usual.'),
  game_unavailable: say('No race with your party right now', 'The race server cannot open a room at the moment. Try again from the hub in a few minutes.'),
  party_too_small: say('Not enough racers', 'Too few of your party came along, so there is no race together this time.'),
  room_ended: say('The race of your party is over', 'Their room has closed. Your party can start another race from the hub.'),
  race_started: say('The race started without you', 'Your party could not wait any longer. They can take you along to the next race from the hub.'),
  match_full: say('The room of your party is full', 'All the places in it are taken.'),
  removed: say('You are not on this trip any more', 'Your party has changed, or it went somewhere else.'),
  already_in_match: say('You are still in another race', 'It has to end before you can join your party. Close it if it is open in another tab.'),
  match_kicked: say('You are with your party somewhere else', 'This account joined them from another tab or device, so it stopped here.'),
  version_mismatch: say('Your game is out of date', 'Reload the page to get the newest version. Then you join your party.', 'reload'),
}));

const UNKNOWN = say('Something went wrong', 'Online racing had a problem. Try again.', 'retry');

/**
 * The bare code of an SDK error, a match host error or a string. A refused join arrives as
 * `match_rejected:<reason>`; the reason is what counts. A failed `fetch` is a TypeError.
 */
export function codeOf(err) {
  const raw = typeof err === 'string' ? err : typeof err?.code === 'string' ? err.code : '';
  if (raw) return raw.replace(/^match_rejected:/, '') || 'rejected';
  return err instanceof TypeError ? 'rt_connect_failed' : 'unknown';
}

/** What to tell the player about `err` (an error or a code): { code, title, text, action }. */
export function messageFor(err) {
  const code = codeOf(err);
  const known = MESSAGES.get(code);
  if (!known) console.warn('[online] no message for', code, err);
  return { code, ...(known ?? UNKNOWN) };
}

const NEVER_ANSWERED = /^(rt_|timeout$|room_failed$|rest_failed$|rpc_failed$|failed$|rejected$|unknown$|match_(ended|not_found)$)/;

/** Why the player is not in the race of their party: { code, title, text, action }. */
export function partyMessageFor(code) {
  const known = PARTY_MESSAGES.get(code) ?? (NEVER_ANSWERED.test(code) ? NOT_IN_TIME : null);
  if (known) return { code, ...known };
  const message = messageFor(code);
  return message.action === 'retry' ? { ...message, action: null } : message;
}
