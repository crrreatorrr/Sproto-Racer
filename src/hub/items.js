import { usableHere } from './sdk-next.js';
import { HUB_GAME_ID } from './config.js';
import { errorCode, failureKind } from './link.js';

/**
 * Items from other games on the player's own kart: what is worn, and what can be.
 *
 * The hub decides both. `init` says what is worn, so a race never waits for a read. The list of items is
 * read when the panel opens, and names and texts come from the hub's catalog. Nothing here is saved on
 * this device or with the progress: every visit asks the hub again.
 */

/** Where a kart can wear something, in the order of the panel. */
export const ITEM_SLOTS = ['trail', 'passenger', 'decal'];

const signedIn = (link) => (link?.status === 'connected' || link?.status === 'guest') && !!link.playerId;
const sessionGone = (err) => failureKind(err) === 'session' || errorCode(err) === 'no_session';

/** Where an item from this game can be used, for the player: every place, in the hub's words. */
function placesText(def, targetNames) {
  const places = Object.keys(targetNames).filter((target) => def.uses[target]).map((target) => targetNames[target]);
  const last = places.pop();
  return last ? `Use it in ${places.length ? `${places.join(', ')} and ` : ''}${last}.` : '';
}

/** `ownToEarn`: can what this game gives be won right now? */
export function createItemBook({ ownToEarn = () => true } = {}) {
  const listeners = new Set();
  let link = null;
  let account = null;
  /** The `init` answer that the looks came from. The link emits often, and an old answer must not undo a choice. */
  let profile = null;
  /** Slot to item id or null: what the hub shows for this kart, and the title. */
  let stored = {};
  /** Slot to the newest press that has no answer yet. */
  let presses = new Map();
  /** Counts choices sent and answered: a read that ran beside one may be older than it. */
  let moves = 0;
  let inventory = null;
  let reading = null;
  /** The last read for the panel failed. */
  let failed = false;
  /** A read has shown that this hub has no items. */
  let without = false;
  /** The hub said that the session is over, before the link did. */
  let over = false;
  let notice = null;
  /** The panel was opened: an account that signs in later is read as well. */
  let opened = false;
  let titleAsked = false;
  /** Counts accounts: an answer for an earlier one changes nothing. */
  let visit = 0;

  function emit() {
    for (const fn of listeners) {
      try { fn(); } catch (err) { console.warn('[hub] item listener failed', err); }
    }
  }

  function forget() {
    visit += 1;
    account = null;
    profile = null;
    stored = {};
    presses = new Map();
    inventory = null;
    reading = null;
    failed = false;
    without = false;
    over = false;
    notice = null;
    titleAsked = false;
  }

  const session = () => (signedIn(link) && !link.ended && !over ? link.api : null);

  /** False: a hub or an SDK from before the items. Null: `init` could not read what the hub can do, so a read has to ask. */
  function hasItems(api) {
    if (without || typeof api.getInventory !== 'function') return false;
    return api.supports?.('items.v1') || (Array.isArray(link.profile?.items) ? false : null);
  }

  const owns = (id) => inventory.items.some((item) => item.id === id);
  /** Can this be shown in `slot`? An 18+ item only after the account has said yes. */
  const fits = (def, slot, competitive) => usableHere(def, HUB_GAME_ID, competitive)?.slot === slot && (!def.mature || inventory.matureOk);

  function wornIn(slot, competitive) {
    const id = (presses.has(slot) ? presses.get(slot).id : stored[slot]) ?? null;
    if (!id || !inventory) return id;
    return owns(id) && fits(inventory.defs.get(id), slot, competitive) ? id : null;
  }

  const catalog = () => [...inventory.defs.values()].sort((a, b) => a.sort - b.sort);
  const offered = (slot) => catalog().filter((def) => owns(def.id) && fits(def, slot, false));

  /** What can still be won: the contract lists only `live` items, and nothing to a guest that guests cannot win. */
  function toEarn() {
    const guest = profile?.account?.guest ?? link.status === 'guest';
    return catalog().filter((def) => def.status === 'live' && def.howTo && !owns(def.id) && !(guest && def.signedInOnly)
      && (ITEM_SLOTS.some((slot) => fits(def, slot, false)) || (fromHere(def) && ownToEarn())));
  }

  /** What this game gives and has no use for itself. The player looks for it here all the same. */
  const fromHere = (def) => def.sourceGame === HUB_GAME_ID && !def.uses[HUB_GAME_ID] && (!def.mature || inventory.matureOk);

  /** The name of the title the player wears, or ''. */
  function titleName() {
    const def = stored.title ? inventory?.defs.get(stored.title) : null;
    return def?.type === 'title' && (!def.mature || inventory.matureOk) ? def.name : '';
  }

  /** Asks the hub for the inventory. One request at a time. Never rejects. */
  function read() {
    if (reading) return reading;
    const api = session();
    if (!api || hasItems(api) === false) return Promise.resolve();
    const mine = visit, before = moves;
    const request = (async () => {
      let found = null, error = null;
      try {
        found = await api.getInventory();
        // The SDK answers without a catalog when it has no session, and every account owns the starter items:
        // neither answer means that the player owns nothing.
        if (!found.catalogVersion || !found.items.length) error = new Error('empty_answer');
      } catch (err) { error = err; }
      if (mine !== visit) return;
      reading = null;
      if (error && sessionGone(error)) over = true;
      else if (error) {
        if (errorCode(error) === 'unsupported') without = true;
        else console.warn('[hub] the items could not be read:', errorCode(error), error);
        // A read for the title alone fails quietly: opening the panel asks again.
        failed = opened;
      } else {
        inventory = found;
        failed = false;
        if (before === moves && ![...presses.values()].some((press) => !press.lost)) stored = { ...found.shown };
      }
      emit();
    })();
    reading = request;
    return request;
  }

  async function send(api, slot, press) {
    const mine = visit;
    let answer = null, error = null;
    try { answer = await api.equipItem({ target: HUB_GAME_ID, slot, itemId: press.id }); } catch (err) { error = err; }
    if (mine !== visit) return;
    moves += 1;
    if (error ? sessionGone(error) : answer.reason === 'no_session') over = true;
    else if (error) {
      // The hub may have stored it before the answer was lost, so ask what is worn now.
      press.lost = true;
      await reading;
      await read();
      if (mine !== visit) return;
    } else {
      // The whole stored row, so this also brings what another page has changed.
      for (const name of ITEM_SLOTS) if (name in answer.slots) stored[name] = answer.slots[name];
    }
    // A newer press in this slot has its own answer coming.
    if (presses.get(slot) === press) {
      presses.delete(slot);
      if (!over && (stored[slot] ?? null) !== press.id) {
        notice = { reason: answer?.reason ?? 'unsaved', name: inventory.defs.get(press.id)?.name ?? '' };
      }
    }
    emit();
    // The hub knows this account's items better than the list on this page.
    if (answer?.reason === 'not_owned' || ITEM_SLOTS.some((name) => answer?.slots[name] && !owns(answer.slots[name]))) await read();
  }

  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Call on every change of the hub link. */
    follow(next) {
      link = next;
      if (!signedIn(next)) forget();
      else {
        if (next.playerId !== account) forget();
        account = next.playerId;
        // Null after the session has ended. The looks stay then.
        if (next.profile && next.profile !== profile) {
          profile = next.profile;
          over = false;
          if (profile.worn) stored = { ...profile.worn };
        }
        const named = !stored.title || titleAsked;
        if (!inventory && !failed && (opened || !named) && session()) {
          titleAsked = true;
          read();
        }
      }
      emit();
    },

    /** Is there a session on a hub with items? */
    available: () => !!session()?.supports?.('items.v1'),

    /**
     * What the kart wears: slot to item id or null. Perks are left out in `competitive` play (a time trial,
     * an online race), as far as the catalog has been read.
     */
    worn: ({ competitive = false } = {}) => Object.fromEntries(ITEM_SLOTS.map((slot) => [slot, wornIn(slot, competitive)])),

    title: titleName,

    /** What `src/hub/items-panel.js` draws. */
    view() {
      const shown = { state: 'loading', ended: false, retrying: failed && !!reading, notice: null, slots: [], own: [], title: '', toEarn: [] };
      if (!usableHere) return { ...shown, state: 'unsupported' };
      if (!link || link.settled === false || link.status === 'connecting') return shown;
      const api = session();
      if (!api) return { ...shown, state: 'signin', ended: signedIn(link) };
      if (hasItems(api) === false) return { ...shown, state: 'unsupported' };
      if (!inventory) return { ...shown, state: failed && !reading ? 'failed' : 'loading' };
      const told = (def) => ({ id: def.id, name: def.name, text: def.uses[HUB_GAME_ID]?.text ?? placesText(def, inventory.targetNames) });
      return {
        ...shown,
        state: 'ready',
        notice: notice ?? (failed ? { reason: 'old', name: '' } : null),
        slots: ITEM_SLOTS.map((slot) => ({ slot, chosen: wornIn(slot, false), items: offered(slot).map(told) })),
        own: catalog().filter((def) => owns(def.id) && fromHere(def)).map(told),
        title: titleName(),
        toEarn: toEarn().map((def) => ({ ...told(def), howTo: def.howTo })),
      };
    },

    /** Reads the items: call it when the panel opens, and for Try again. The last list stays in view meanwhile. */
    open() {
      opened = true;
      notice = null;
      const done = read();
      emit();
      return done;
    },

    /** Wears `itemId` in `slot`, or nothing with null. Shown at once, and taken back when the hub refuses. Never rejects. */
    async wear(slot, itemId) {
      const api = session(), id = itemId || null;
      if (!api || !inventory || !ITEM_SLOTS.includes(slot) || wornIn(slot, false) === id) return;
      if (id && !offered(slot).some((def) => def.id === id)) return;
      const press = { id, lost: false };
      presses.set(slot, press);
      moves += 1;
      notice = null;
      emit();
      await send(api, slot, press);
    },
  };
}
