import { createHubSdk, HubSdkError, isGameId } from '@metaverse/hub-sdk/core';
import { hubVisitStarting } from '@metaverse/hub-sdk/progress';
import { HUB_GAME_ID } from './config.js';
import { relicsFromProfile } from './relics.js';
import { pageServerKey } from './serverKey.js';

/**
 * One hub visit, as in Sproto Open World. The hub's login is the account: a portal visit arrives
 * as `#t=<ticket>`, `init` redeems it for a game session of that account (and strips it from the
 * address), or picks up the session cached for this tab. With neither, the game runs on its own.
 *
 * The hub says who is playing (`account` from `init`): the name, and whether it is a guest. A hub from
 * before 0.17.0 does not, so there the username in the Nakama JWT (`usn`) decides, and a name the hub
 * could not have given an account is a guest. A guest is not a separate Racer profile.
 *
 * A session can end while the player is here: after 6 hours, or when they open a game somewhere else.
 * The hub decides that, never this device's clock. Saves usually go on, so the visit does too (`ended`).
 */

/**
 * The hub's rule for an account name (`USERNAME` in the hub's `rpcs.ts`). A guest signs in by device
 * and Nakama names it with ten random letters of both cases, which this rule refuses. About one
 * guest in a thousand gets ten small letters and is still shown by that name.
 */
const ACCOUNT_NAME = /^[a-z0-9_-]{3,20}$/;

const DEAD_SESSION = new Set(['session_closed', 'unauthorized', 'not_game_session', 'session_expired', 'session_superseded']);
const LOOPBACK_HOST = /^(localhost|[\w-]+\.localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/i;
const TOKEN_QUERY = /(?:^|[?&])(?:t|token|ticket|access_token|refresh_token|refresh)=/i;

export function errorCode(err) {
  if (!err) return '';
  const code = err.code;
  if (typeof code === 'string' && code) return code;
  return err instanceof Error ? err.message : String(err);
}

const BAD_LINK = new Set(['ticket_invalid', 'ticket_expired', 'ticket_used', 'ticket_game']);

/**
 * Why a hub visit failed, for the sentence the player reads (`FAILURE_TEXT` in `./account.js`):
 * `link` (the ticket was refused), `session` (it ended), `offline` (no answer), `hub` (the hub
 * answered with a fault) or `other`. The code itself goes to the console.
 */
export function failureKind(err) {
  const code = errorCode(err);
  if (DEAD_SESSION.has(code)) return 'session';
  if (BAD_LINK.has(code)) return 'link';
  if (code === 'timeout') return 'offline';
  if (err?.retryable === true || err instanceof SyntaxError) return 'hub';
  if (code === 'auth_failed') return err.status >= 400 ? 'link' : 'hub';
  // `fetch` rejects with a TypeError when the hub cannot be reached.
  if (err instanceof TypeError) return 'offline';
  return 'other';
}

/** Nakama puts the username in the JWT `usn` claim. A guest has one too; see `ACCOUNT_NAME`. */
export function usernameFromToken(token) {
  if (typeof token !== 'string') return '';
  const part = token.split('.')[1];
  if (!part) return '';
  try {
    const pad = part.length % 4 === 0 ? '' : '='.repeat(4 - (part.length % 4));
    const binary = atob(part.replace(/-/g, '+').replace(/_/g, '/') + pad);
    // The claims are UTF-8. `atob` gives one character per byte.
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    return typeof json.usn === 'string' ? json.usn.trim() : '';
  } catch {
    return '';
  }
}

/**
 * The build-time hub page (VITE_HUB_URL). Relative `/hub/` stays on this origin. An absolute URL
 * must be https, or http on loopback (and in dev). A token in the query is refused.
 */
export function trustedHubUrl(configured, opts = {}) {
  const raw = String(configured ?? '').trim();
  if (!raw) return '/hub/';
  if (TOKEN_QUERY.test(raw)) throw new Error('hub_url_token');
  if (raw.startsWith('/')) {
    if (raw.startsWith('//')) throw new Error('hub_url');
    const path = raw.split('#')[0].split('?')[0];
    if (path.split('/').includes('..')) throw new Error('hub_url');
    return path.endsWith('/') ? path : `${path}/`;
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('hub_url');
  }
  if (url.username || url.password) throw new Error('hub_url');
  if (url.search && TOKEN_QUERY.test(`?${url.search.slice(1)}`)) throw new Error('hub_url_token');
  const loopback = LOOPBACK_HOST.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (loopback || opts.dev))) throw new Error('hub_origin');
  const path = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  return `${url.origin}${path}`;
}

/** The configured hub page, without a hash or a token query. A bad setting falls back to `/hub/`. */
export function hubPageUrl() {
  const env = import.meta.env ?? {};
  try {
    return trustedHubUrl(env.VITE_HUB_URL, { dev: Boolean(env.DEV) });
  } catch (err) {
    console.warn('[hub] VITE_HUB_URL refused, using /hub/', err);
    return '/hub/';
  }
}

/** `<hub>/#from=sproto-racer`. The plaza puts the player back once it knows this game. */
export function hubExitUrl(page = hubPageUrl()) {
  return `${page.replace(/\/$/, '')}/#from=${HUB_GAME_ID}`;
}

export const LOCAL_NAKAMA_URL = 'http://127.0.0.1:7350';

/**
 * Nakama's HTTP origin. `''` is this page's own origin: Caddy proxies `/v2` and `/ws` on
 * play.<domain>, as the Vite and dev-hub proxies do locally. VITE_NAKAMA_URL wins when set, and an
 * empty one means this page. A production build without it uses this page too; only `vite dev`
 * without it talks to the hub's compose Nakama on this machine.
 */
export function nakamaUrlFor({ envUrl, prod = false } = {}) {
  const raw = typeof envUrl === 'string' ? envUrl.trim() : undefined;
  if (raw) return raw.replace(/\/$/, '');
  if (raw === '' || prod) return '';
  return LOCAL_NAKAMA_URL;
}

/** Nakama's HTTP origin for this page. */
export function nakamaUrl() {
  const env = import.meta.env ?? {};
  return nakamaUrlFor({ envUrl: env.VITE_NAKAMA_URL, prod: env.PROD === true });
}

export class HubLink {
  status = 'offline';
  /** False only while the ticket is still being redeemed. */
  settled = true;
  /** A live game session of a hub account: cloud times are on. */
  bankable = false;
  playerId = null;
  /** The hub username, or `Guest`. */
  accountLabel = '';
  /** Relic ids from this visit's `init`, including `otherRelics`. May miss some unless `relicsFromAccount`. */
  relics = [];
  /** True only after a settled session of this game read the account's whole Relic list. */
  relicsFromAccount = false;
  error = null;
  code = null;
  /** Why the visit failed (`failureKind`), or null. */
  failure = null;
  /** What `init` answered (`items`, `worn`, `account`, …), or null without a session. */
  profile = null;
  /**
   * Null, or `{ reason, savesContinue }` once the hub session has ended. While saves continue the visit
   * stays as it is (`status`, `bankable`): only racing online and earning need a new sign-in. `atLoad`:
   * this page never had the session, so it plays on the device's own progress.
   */
  ended = null;
  listeners = new Set();

  constructor(api = null, navigate = (url) => window.location.assign(url)) {
    this.api = api;
    this.navigate = navigate;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) {
      try { fn(); } catch (err) { console.warn('[hub] listener failed', err); }
    }
  }

  /** Nobody is signed in any more, whatever the reason. */
  clear(status) {
    this.status = status;
    this.bankable = false;
    this.playerId = null;
    this.accountLabel = '';
    this.profile = null;
    this.relics = [];
    this.relicsFromAccount = false;
  }

  markOffline() {
    this.clear('offline');
    this.error = null;
    this.code = null;
    this.failure = null;
    this.emit();
  }

  fail(err) {
    this.clear('error');
    this.code = errorCode(err);
    this.failure = failureKind(err);
    console.warn('[hub] no hub session:', this.code, err);
    this.error = err instanceof Error ? err.message : String(err);
    this.emit();
  }

  /** `relicsRead`: `profile` holds the account's whole Relic list. */
  adopt(session, usn, profile, relicsRead = true) {
    const account = profile?.account;
    const guest = account ? account.guest : !ACCOUNT_NAME.test(usn);
    this.profile = profile ?? null;
    this.playerId = session.playerId;
    this.bankable = true;
    this.relics = relicsFromProfile(profile);
    this.relicsFromAccount = relicsRead;
    this.error = null;
    this.code = null;
    this.failure = null;
    this.status = guest ? 'guest' : 'connected';
    this.accountLabel = guest ? 'Guest' : account?.name || usn || 'Signed in';
    this.emit();
  }

  /** The hub's word on the session, from the SDK (`onSessionState`). */
  noteSessionState(state) {
    if (state?.status === 'live') {
      if (!this.ended) return;
      this.ended = null;
      this.emit();
    } else if (state?.status === 'ended') {
      this.end(state);
    }
  }

  end({ reason, savesContinue, atLoad }) {
    this.ended = { reason, savesContinue, ...(atLoad ? { atLoad } : {}) };
    if (savesContinue) this.emit();
    else this.fail(new Error('session_closed'));
  }

  /** A cloud save failed. True when the session is gone, and cloud saves with it. */
  noteSessionError(err) {
    if (!DEAD_SESSION.has(errorCode(err))) return false;
    this.ended = { reason: this.ended?.reason ?? 'closed', savesContinue: false };
    this.fail(err instanceof Error ? err : new Error(errorCode(err)));
    return true;
  }

  /**
   * To the hub's sign-in page, for a guest too: there the guest gets an account. The hub sends the
   * player back to the address they left. The session of this tab stays, so Back goes on with it.
   */
  signIn() {
    try {
      if (this.api?.signIn) {
        this.api.signIn(HUB_GAME_ID);
        return;
      }
    } catch (err) {
      console.warn('[hub] could not start the sign-in', err);
    }
    this.navigate(hubExitUrl());
  }

  /**
   * Leave for the plaza. A live session is closed by the SDK, which navigates to
   * `<hub>/#from=sproto-racer`. Standalone play still goes there.
   */
  exitToHub() {
    let delegated = false;
    try {
      if (this.bankable && this.api) {
        this.api.exit('return');
        delegated = true;
      }
    } catch {
      /* still leave */
    }
    this.bankable = false;
    if (!delegated) this.navigate(hubExitUrl());
  }
}

/**
 * True when `init` read the profile on the server. When that read fails, `init` still resolves
 * for a live session, with no server clock and an empty or older Relic list (HUB-3).
 */
function profileRead(profile) {
  return profile?.serverTime > 0 || Array.isArray(profile?.items) || Array.isArray(profile?.gates);
}

async function settle(link, api) {
  try {
    // One read is enough: from hub-sdk 0.16.1 `init` fills `otherRelics` on a ticket visit too (HUB-4).
    const profile = await api.init(HUB_GAME_ID);
    const session = api.getSession?.() ?? null;
    const state = api.sessionState?.();
    const ended = state?.status === 'ended' ? state : null;
    if (!session || !session.playerId || session.game !== HUB_GAME_ID) {
      if (ended) link.end({ ...ended, savesContinue: false });
      else link.markOffline();
      return;
    }
    link.adopt(session, usernameFromToken(session.token), profile, profileRead(profile));
    if (ended) link.end(ended);
  } catch (err) {
    link.fail(err);
  }
}

export function visitStarting(hash) {
  try {
    return hubVisitStarting(HUB_GAME_ID, hash);
  } catch {
    return false;
  }
}

function browserApi() {
  // The vendored SDK refuses an id it does not list before any request. Standalone play
  // must not surface that as an error; a portal ticket still does, so the paddock says why.
  if (!isGameId(HUB_GAME_ID)) return null;
  return createHubSdk({ serverUrl: nakamaUrl(), serverKey: pageServerKey(), hubUrl: hubPageUrl() });
}

/**
 * Start the hub visit without waiting. `ready` resolves once it is connected, a guest, offline
 * or failed, and never rejects. Pass `api` in tests. Omit it to use the vendored SDK.
 */
export function startHub(opts = {}) {
  let api;
  try {
    api = opts.api === undefined ? browserApi() : opts.api;
  } catch (err) {
    const link = new HubLink(null, opts.navigate);
    link.fail(err);
    return { link, ready: Promise.resolve(link) };
  }
  const link = new HubLink(api, opts.navigate);
  const starting = opts.starting ?? visitStarting();
  if (!api) {
    if (starting) link.fail(new HubSdkError('bad_game', `Unknown game "${HUB_GAME_ID}"`));
    return { link, ready: Promise.resolve(link) };
  }
  if (starting) {
    link.status = 'connecting';
    link.settled = false;
  }
  // While `init` runs, `settle` reads the state itself, once it knows who is playing.
  let settling = true;
  api.onSessionState?.((state) => { if (!settling) link.noteSessionState(state); });
  const ready = settle(link, api).then(() => {
    settling = false;
    link.settled = true;
    link.emit();
    return link;
  });
  return { link, ready };
}
