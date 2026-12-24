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
