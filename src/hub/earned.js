import { announceEarned } from './sdk-next.js';

/**
 * "You earned Racing Stripes", after a won online race.
 *
 * The hub's own server gives the item, and this page sends it nothing. The SDK asks the hub 2 and 6
 * seconds later whether the item is there, and calls `show({ def, text })` once for each new one. A
 * player who leaves before that gets no line (items-rewards §10.1): the item is theirs all the same.
 */
export async function tellEarned({ api, profile, ended }, show) {
  // Not signed in, or the session is over: the hub has nothing to say about this player now.
  if (!announceEarned || !api || !profile || ended) return;
  try { await announceEarned(api, profile, show); } catch (err) { console.warn('[hub] the notice could not be shown', err); }
}
