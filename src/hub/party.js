import { runPartyArrival, socialFromSdk } from '@metaverse/hub-sdk/social';
import { NET_VERSION, RACER_SIM_VERSION } from '../net/protocol.js';
import { HUB_GAME_ID } from './config.js';

/**
 * Friends and party trips (docs/social.md in the hub's repository). Three things, no DOM:
 *
 * - While this page is open, friends see "in Sproto Racer". The SDK sends that by itself.
 * - A player who came here with their party is taken into its race room (`arrive`).
 * - When the party goes somewhere else, `card` says so until the player has chosen.
 *
 * Only for a hub account: a guest, a page that was opened directly and one without a network get
 * nothing of it, and on a hub with the switches off nobody notices anything.
 */

const TITLES = {
  hpos10i: 'HPOS10I',
  nobu: 'NOBU: Saviour Dog',
  'peoples-bitcoin': 'The People’s Bitcoin',
  sproto: 'Sproto Duel',
  'sproto-fighter': 'Sproto Fighter',
  'sproto-arcade': 'Sproto Arcade',
  'sproto-coop-battle': 'Sproto Coop Battle',
  'sproto-open-world': 'Sproto Open World',
  'sproto-racer': 'Sproto Racer',
};
/** A game that is newer than this page has no name here. */
export const gameTitle = (id) => (Object.hasOwn(TITLES, id) ? TITLES[id] : 'another game');

/** What the card says about `trip`, the `card` below. `racing`: over the pause of a race of the player's own. */
export function tripText({ game, here }, racing = false) {
  const where = here ? 'Your party races here now.' : game === HUB_GAME_ID ? 'Your party starts another race.' : `Your party is going to ${gameTitle(game)}.`;
  return racing ? `${where} This race ends if you go.` : where;
}

/** What the hub's race room compares, under its names. HELLO carries the same two. */
export const PARTY_VERSIONS = { version: NET_VERSION, simVersion: RACER_SIM_VERSION };

/** This tab's visit is done with its trip. Without the note a reload would pull a player back who has left. */
const DONE_KEY = 'sproto.party.done';
/** After these the hub keeps the player's place, so the next load of the page asks for it again. */
const PLACE_KEPT = new Set(['version_mismatch', 'room_failed']);
/** The hub gives these reasons only to a player who has a place on a trip. */
const ON_A_TRIP = new Set(['version_mismatch', 'room_failed', 'game_unavailable']);
/** The hub did not hear that the player stays: it is told again after these times. The friends wait a minute at most. */
const TELL_AGAIN_MS = [5000, 10000, 20000];
const PAGE_TIMERS = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };

/**
 * @param {object} options
 * `hub`: `bootHub()`. `visitKind()`: how this page load began. `kept()`: the room this tab was in, or null.
 * `flow`: the online flow, which has the waiting line and the way into the room. `storage`: this tab's.
 * `atMenu()`: the player is not in a race. `toMenu()`: ends the race for the party's.
 * `leave()`: to the hub, by the game's one way out. `hold(on)`: the title takes no input for a moment.
 */
export function createParty({ hub, visitKind, kept, flow, storage, atMenu, toMenu, leave, hold = () => {}, timers }) {
  let social = null;
  /** The arrival that is under way: { asking, holding, trip, came, alone, left }. */
  let arrival = null;
  /** The party waits in its room here, and the player had begun a race of their own by then. */
  let here = null;
  let elsewhere = null;
  /** Trips that the player has answered on this page, or that brought them here. */
  const dealt = new Set();
  /** Trips where the hub could not be told that the player stays, each with the timer of the next try. */
  const untold = new Map();
  const { set: setTimer, clear: clearTimer } = timers ?? PAGE_TIMERS;

  const quietly = (fn) => { try { return fn(); } catch { return null; } };
  const lists = () => hub.link.api?.supports?.('party.v1') === true;
  /** The page was just opened from the plaza, perhaps on a trip: that goes before a room this tab was in once. */
  const goesFirst = () => hub.link.status === 'connected' && visitKind() === 'portal' && lists();

  // ---- With the party into its room ----

  async function arrive() {
    const listed = lists();
    const mine = arrival = { asking: listed, holding: listed, trip: null, came: false, alone: false, left: null };
    if (listed) hold(true);
    const { result, code } = await runPartyArrival(social, {
      versions: PARTY_VERSIONS,
      async join({ matchId }) {
        try {
          await flow.joinParty(matchId);
        } catch (err) {
          // First the hub hears that the player stays out, then that they are not in the room.
          await mine.left;
          throw err;
        }
      },
    }, timers);
    heard(mine);
    if (arrival === mine) arrival = null;
    if (mine.alone) return;
    if (mine.trip) dealt.add(mine.trip);
    // A hub that never answered has not said that there is a trip.
    const missed = result === 'failed' && mine.came;
    if (result === 'joined' || (missed && !PLACE_KEPT.has(code))) quietly(() => storage.setItem(DONE_KEY, '1'));
    if (result === 'joined') return;
    flow.partyOver(missed && atMenu() ? code : null);
    // Nobody is waiting, so this tab goes back to where it was.
    if (!missed && !here && goesFirst()) {
      if (atMenu()) flow.resume();
      else flow.forget();
    }
  }

  /** The title need not wait any longer. */
  function release(mine) {
    if (mine.holding) hold(false);
    mine.holding = false;
  }

  /** The hub has said whether there is a trip. */
  function heard(mine) {
    release(mine);
    mine.asking = false;
  }

  /** Every question about the trip passes here on its way from the SDK's `runPartyArrival` to the hub. */
  async function look(ask, versions) {
    const mine = arrival;
    if (!mine) return null;
    let answer;
    try {
      answer = await ask(versions);
    } catch (err) {
      if (mine.alone) return null;
      release(mine);
      if (ON_A_TRIP.has(err?.code)) {
        mine.came = true;
        flow.setAside();
      }
      // There is a trip, and no room for it yet. The SDK asks again.
      if (err?.code === 'room_failed' && atMenu()) flow.waitForParty();
      throw err;
    }
    heard(mine);
    // Too late: the player is playing alone by now.
    if (mine.alone) return null;
    mine.came ||= !!answer && answer.state !== 'solo';
    if (answer?.state !== 'ready' && answer?.state !== 'wait') return answer;
    mine.trip = answer.travelId;
    flow.setAside();
    if (atMenu()) {
      flow.waitForParty();
      return answer;
    }
    here = { travelId: answer.travelId, game: HUB_GAME_ID, here: true };
    return null;
  }

  /** The player closed the waiting line. Their friends need not wait for them either. */
  function playAlone() {
    const mine = arrival;
    if (!mine) return;
    mine.alone = true;
    arrival = null;
    quietly(() => storage.setItem(DONE_KEY, '1'));
    const trip = mine.trip ?? social.party.current?.travel?.travelId;
    if (trip) mine.left = giveBack(trip);
  }

  // ---- The party goes somewhere else ----

  /** Settles after the first try. The next ones come by themselves, or with news of the party. */
  function giveBack(travelId, tries = 0) {
    dealt.add(travelId);
    if (untold.has(travelId)) clearTimer(untold.get(travelId));
    untold.delete(travelId);
    return social.party.stay(travelId).catch((err) => {
      // `not_on_travel`: the place was gone already.
      if (err?.code === 'not_on_travel') return;
      const wait = TELL_AGAIN_MS[tries];
      untold.set(travelId, wait ? setTimer(() => void giveBack(travelId, tries + 1), wait) : null);
    });
  }

  function follow(party) {
    const trip = party?.travel ?? null;
    const seat = trip?.seats.find((one) => one.userId === hub.link.playerId)?.state;
    if (here && (trip?.travelId !== here.travelId || seat !== 'entered')) here = null;
    elsewhere = trip && seat === 'held' && !dealt.has(trip.travelId) ? { travelId: trip.travelId, game: trip.game, here: false } : null;
    if (seat === 'held' && untold.has(trip.travelId)) void giveBack(trip.travelId);
  }

  async function begin() {
    const { link } = hub;
    if (link.status !== 'connected') return;
    social = socialFromSdk(link.api, timers ? { timers } : {});
    if (!social) return;
    // The same object, with one call watched: the SDK keeps what it knows about the hub under it.
    const ask = social.arrival;
    social.arrival = (versions) => look(ask, versions);
    social.onParty(follow);
    social.start();
    const again = visitKind() === 'resume';
    if (!again) quietly(() => storage.removeItem(DONE_KEY));
    // Loaded again in the middle of a room: the page goes back into that one by itself (src/online/offered.js).
    // It may be a later race of the group, and the trip only knows the first.
    if (kept() && !goesFirst()) return;
    if (again && quietly(() => storage.getItem(DONE_KEY))) return;
    await arrive();
  }

  return {
    /** Settles when the player is in the room, or when there is none to go to. */
    done: hub.ready.then(begin).catch((err) => console.warn('[party] not followed', err)),
    goesFirst,
    playAlone,
    /** True while the page may still go into the party's room by itself. What the hub has to ask waits for that. */
    get arriving() { return !!arrival && (arrival.asking || arrival.came); },
    /** Where the party is going, for the card: { travelId, game, here }, or null. */
    get card() {
      const { link } = hub;
      return link.status === 'connected' && !link.ended ? here ?? elsewhere : null;
    },
    go() {
      if (!here) {
        // The plaza finds the seat that is still held, and goes on from there.
        leave();
        return;
      }
      here = null;
      toMenu();
      void arrive();
    },
    stay() {
      const going = here ?? elsewhere;
      if (!going) return;
      here = elsewhere = null;
      void giveBack(going.travelId);
    },
  };
}
