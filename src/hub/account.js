/**
 * The paddock and race read this. The words match Sproto Open World's title chip:
 * who is signed in, and whether the time-trial records are this browser's or the account's.
 */

const SYNC_TEXT = {
  local: '',
  syncing: 'syncing your times…',
  synced: 'times in the cloud',
  offline: 'cloud save will retry',
  error: 'cloud save failed (kept on this browser)',
};

/** What a failed visit says, by `failureKind` in `./link.js`. The code is in the console (HUB-8). */
export const FAILURE_TEXT = {
  link: 'Hub sign-in link expired or already used. Open the game from the hub again',
  session: 'Hub session ended. Open the game from the hub again',
  offline: 'Could not reach the hub',
  hub: 'The hub had a problem. Try again later',
  other: 'Hub sign-in failed',
};

/** @param {{ status: string, label: string, error: string, failure?: string, owner: string, sync: string }} hub */
export function hubChipText(hub) {
  if (hub.status === 'connecting' || (hub.owner === 'pending' && hub.status !== 'error')) return 'Signing in to the hub…';
  const account = hub.status === 'error'
    ? FAILURE_TEXT[hub.failure] ?? FAILURE_TEXT.other
    : hub.status === 'offline'
      ? 'Not signed in'
      : (hub.label || 'Guest');
  const where = hub.owner === 'account' && hub.status !== 'error' ? SYNC_TEXT[hub.sync] ?? '' : 'saves on this browser';
  return where ? `${account} · ${where}` : account;
}

/** Paint one chip. Race chips (`data-hub-race`) stay hidden until a hub account is signed in. */
export function paintAccount(el, hub) {
  const text = hubChipText(hub);
  if (el.textContent !== text) el.textContent = text;
  el.dataset.hub = hub.status;
  el.dataset.save = hub.owner;
  if (el.hasAttribute?.('data-hub-race')) el.hidden = hub.status !== 'connected' && hub.status !== 'guest';
}

/** The chip for the current visit and record book. */
export function chipFrom(link, records) {
  return {
    status: link.status,
    label: link.accountLabel,
    error: link.code || '',
    failure: link.failure || '',
    owner: records.owner(),
    sync: records.sync(),
  };
}
