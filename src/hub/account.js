/**
 * The paddock and race read this. The words match Sproto Open World's title chip:
 * who is signed in, and whether the time-trial records are this browser's or the account's.
 */

import { SDK_NEXT } from './sdk-next.js';

const SYNC_TEXT = {
  local: '',
  syncing: 'syncing your times…',
  synced: 'times in the cloud',
  offline: 'cloud save will retry',
  error: 'cloud save failed (kept on this browser)',
};
const NOT_KEPT = 'this browser does not keep progress';
const FULL = 'this browser\u2019s storage is full';
/** What helps with an older SDK, where the page has no sign-in button. */
const AGAIN = SDK_NEXT ? '' : '. Open the game from the hub again';

/** What a failed visit says, by `failureKind` in `./link.js`. The code is in the console (HUB-8). */
export const FAILURE_TEXT = {
  link: `Hub sign-in link expired or already used${AGAIN}`,
  session: `Hub session ended${AGAIN}`,
  offline: 'Could not reach the hub',
  hub: 'The hub had a problem. Try again later',
  other: 'Hub sign-in failed',
};

/** @param {{ status: string, label: string, error: string, failure?: string, ended?: boolean, owner: string, sync: string, keeps?: boolean, full?: boolean }} hub */
export function hubChipText(hub) {
  if (hub.status === 'connecting' || (hub.owner === 'pending' && hub.status !== 'error')) return 'Signing in to the hub…';
  const account = hub.status === 'error'
    ? FAILURE_TEXT[hub.failure] ?? FAILURE_TEXT.other
    : hub.status === 'offline'
      ? 'Not signed in'
      : hub.ended ? FAILURE_TEXT.session : (hub.label || 'Guest');
  const unkept = hub.keeps === false, why = hub.full ? FULL : NOT_KEPT;
  const where = hub.owner === 'account' && hub.status !== 'error'
    ? unkept && hub.sync === 'error' ? `cloud save failed, and ${why}` : SYNC_TEXT[hub.sync] ?? ''
    : unkept ? why : 'saves on this browser';
  return where ? `${account} · ${where}` : account;
}

/**
 * Paint one chip. Race chips (`data-hub-race`) stay hidden until a hub account is signed in. An ended
 * session changes nothing else during a race, so its chip stays to say so.
 */
export function paintAccount(el, hub) {
  const text = hubChipText(hub);
  if (el.textContent !== text) el.textContent = text;
  el.dataset.hub = hub.ended ? 'ended' : hub.status;
  el.dataset.save = hub.owner;
  // Bad news is too long for one line on a phone, and the end of it is the part that matters.
  el.dataset.trouble = String(hub.status === 'error' || !!hub.ended || hub.keeps === false || (hub.owner === 'account' && hub.sync === 'error'));
  if (el.hasAttribute?.('data-hub-race')) el.hidden = !hub.ended && hub.status !== 'connected' && hub.status !== 'guest';
}

/** The button beside the account line, or '' when there is nothing to sign in for. */
export function signInLabel({ status, ended }) {
  // With an older SDK the button would lead nowhere.
  if (!SDK_NEXT || status === 'connecting') return '';
  if (ended || status === 'offline' || status === 'error') return 'Sign in';
  return status === 'guest' ? 'Create account' : '';
}

export function paintSignIn(el, link) {
  const label = signInLabel(link);
  if (label && el.textContent !== label) el.textContent = label;
  el.hidden = !label;
}

/** The chip for the current visit and record book. */
/** `title`: the title the player wears, or ''. */
export function chipFrom(link, records, title = '') {
  return {
    status: link.status,
    label: title ? `${link.accountLabel}, ${title}` : link.accountLabel,
    error: link.code || '',
    failure: link.failure || '',
    ended: !!link.ended,
    owner: records.owner(),
    sync: records.sync(),
    keeps: records.keeps?.(),
    full: records.full?.(),
  };
}
