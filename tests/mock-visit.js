import { beginHubVisit, createHubSdk } from '@metaverse/hub-sdk/core';
import { createMockHub, MOCK_HUB_URL } from '@metaverse/hub-sdk/mock';
import { createRecordBook } from '../src/hub/records.js';
import { bootHub } from '../src/hub/boot.js';
import { HUB_GAME_ID } from '../src/hub/config.js';

// One page of this game on the SDK's mock hub: the real SDK and the game's own hub code, without a
// server. Each page is a tab of the same browser unless `device` says otherwise.

export { createMockHub, MOCK_HUB_URL };

/** The page's `localStorage` as the record book wants it, with the keys the SDK's own copy lacks. */
export function browserStorage(map = new Map()) {
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    keys: () => [...map.keys()],
  };
}

/** `page` from `hub.page()`: opens the game on it, in the order main.js does. */
export function openGame(page, { storage = browserStorage(), pushDelayMs = 1 } = {}) {
  const start = beginHubVisit(HUB_GAME_ID, page.visit);
  const api = createHubSdk(page.env);
  const records = createRecordBook({ storage, pushDelayMs });
  const handle = bootHub({
    force: true, bindPage: false, api, records, starting: ['resume', 'portal', 'signed_in'].includes(start.kind),
  });
  return { page, start, api, storage, records, handle, link: handle.link, ready: handle.ready };
}

/** From the plaza, as the hub's main player or as `player`. */
export async function fromPlaza(hub, { player, ...options } = {}) {
  const page = hub.page(HUB_GAME_ID, { hash: await hub.enter(HUB_GAME_ID, player ? { player } : undefined), ...options });
  const game = openGame(page, options);
  await game.ready;
  return game;
}

/**
 * One visit to the game on the SDK's mock hub: the real SDK, and a stand-in for the parts of
 * `src/hub/link.js` that the item list and the earned notice read. `page` is a page of an earlier
 * visit that was loaded again.
 */
export async function visit(hub, { player, page } = {}) {
  const at = page ?? hub.page('sproto-racer', { hash: await hub.enter('sproto-racer', { player }) });
  const api = createHubSdk(at.env);
  const profile = await api.init('sproto-racer');
  const guest = hub.player(player).guest;
  const link = { api, profile, playerId: profile.playerId, status: guest ? 'guest' : 'connected', settled: true, ended: null, signIn() {} };
  return { page: at, api, profile, link };
}

/** The game without an account. */
export const signedOut = (more = {}) => ({ api: null, profile: null, playerId: null, status: 'offline', settled: true, ended: null, signIn() {}, ...more });

/** What the hub's plaza does when the player dresses there. `ahead`: how far its choice is ahead of the clock, in ms. */
export async function wearInPlaza(hub, target, slot, itemId, ahead = 0) {
  // Two choices in one millisecond would have the same number.
  hub.advance(1);
  const answer = await hub.plaza().rpc('loadout.equip', { v: 1, target, slot, itemId, seq: hub.now() + ahead });
  if (!answer.ok) throw new Error('the plaza refused: ' + answer.reason);
}

/** Lets every answer of the mock hub arrive. Works with fake timers too. */
export async function answers() {
  for (let i = 0; i < 25; i += 1) await new Promise((done) => setImmediate(done));
}

/** A copy of `api` with `name` held back: the call goes out when `release` is called. */
export function held(api, name) {
  const waiting = [];
  return {
    api: { ...api, [name]: (...args) => new Promise((done, fail) => { waiting.push(() => api[name](...args).then(done, fail)); }) },
    async release() { waiting.shift()?.(); await answers(); },
  };
}

/** A copy of `api` whose catalog has these changes: `{ id: (def) => def }`. */
export function withCatalog(api, changes) {
  return {
    ...api,
    async getInventory() {
      const inventory = await api.getInventory();
      const defs = new Map(inventory.defs);
      for (const [id, change] of Object.entries(changes)) defs.set(id, change(defs.get(id)));
      return { ...inventory, defs };
    },
  };
}
