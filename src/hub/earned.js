import { announceEarned } from './sdk-next.js';

/** `granted`: the ids to tell about. Without it the SDK looks for what this game has just given. */
async function tell({ api, profile, ended }, show, granted) {
  // Not signed in, or the session is over: the hub has nothing to say about this player now.
  if (!announceEarned || !api || !profile || ended) return;
  try { await announceEarned(api, profile, show, granted); } catch (err) { console.warn('[hub] the notice could not be shown', err); }
}

/**
 * "You earned Racing Stripes", after a won online race.
 *
 * The hub's own server gives the item, and this page sends it nothing. The SDK asks the hub 2 and 6
 * seconds later whether the item is there, and calls `show({ def, text })` once for each new one. A
 * player who leaves before that gets no line (items-rewards §10.1): the item is theirs all the same.
 */
export const tellEarned = (link, show) => tell(link, show);

/**
 * The same line for what a waiting reward has just brought. Racer sends none itself, but `init` also sends again
 * what another game in this browser got no answer to. Only this visit hears of it: ask once, right after `init`.
 */
export const tellWaited = (link, show) => tell(link, show, link.profile?.newItems ?? []);
