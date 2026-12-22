import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHubSdk, memoryKeyValue } from '@metaverse/hub-sdk/core';
import { chipFrom, FAILURE_TEXT, hubChipText } from '../src/hub/account.js';
import { HUB_GAME_ID } from '../src/hub/config.js';
import { startHub } from '../src/hub/link.js';

// The real vendored SDK against a mock Nakama: what a visit shows when the hub fails (HUB-8),
// and which Relics the first visit lists (HUB-3, HUB-4).

const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const PLAYER = '11111111-1111-1111-1111-111111111111';
const token = () => `${part({ alg: 'HS256' })}.${part({
  uid: PLAYER, usn: 'ken', exp: Math.floor(Date.now() / 1000) + 7200, vrs: { scope: 'game', game: HUB_GAME_ID, sid: 's1', ranked: '0' },
})}.sig`;
const PROFILE = { playerId: PLAYER, relics: ['cones_tip', 'launch_coil', 'brand_new_relic'], effects: {}, ticketsCapLeft: 0, serverTime: 1 };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** `auth` and `profile(n)` answer the ticket and the n-th profile read. */
async function visit(t, { auth = () => json({ token: token(), refresh_token: 'r' }), profile = () => json(PROFILE), session = memoryKeyValue(), hash = '#t=TICKET' } = {}) {
  const reads = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).includes('authenticate/custom')) return auth();
    if (String(url).includes('profile.get')) {
      reads.push(url);
      return profile(reads.length);
    }
    throw new Error(`unexpected ${url}`);
  });
  let fragment = hash;
  const api = createHubSdk({
    serverUrl: 'http://127.0.0.1:9', serverKey: 'defaultkey', hubUrl: '/hub/', local: memoryKeyValue(), session,
    readHash: () => fragment, writeHash: (next) => { fragment = next; }, assign: () => {},
  });
  const link = await startHub({ api, starting: true }).ready;
  return { link, reads: reads.length, session, hash: fragment, text: hubChipText(chipFrom(link, { owner: () => 'device', sync: () => 'local' })) };
}

describe('a failed hub visit says so in plain words (HUB-8)', () => {
  const refuse = (code) => () => { throw Object.assign(new Error(code), { code }); };
  const cases = {
    'a refused ticket': [() => json({ error: 'bad ticket' }, 401), 'auth_failed', 'link'],
    'a used ticket': [refuse('ticket_used'), 'ticket_used', 'link'],
    'no connection': [() => { throw new TypeError('Failed to fetch'); }, 'Failed to fetch', 'offline'],
    'a hung hub': [refuse('timeout'), 'timeout', 'offline'],
    'a hub error': [() => new Response('<html>oops</html>', { status: 500 }), 'auth_failed', 'hub'],
    'a page instead of an answer': [() => new Response('<html>login</html>'), null, 'hub'],
  };
  for (const [name, [auth, code, failure]] of Object.entries(cases)) {
    it(name, async (t) => {
      const { link, text } = await visit(t, { auth });
      assert.equal(link.status, 'error');
      if (code) assert.equal(link.code, code);
      assert.equal(text, `${FAILURE_TEXT[failure]} · saves on this browser`);
      assert.ok(console.warn.mock.calls.some((call) => call.arguments.includes(link.code)), 'the code is in the console');
    });
  }

  it('an ended session', async (t) => {
    const { link } = await visit(t);
    link.noteSessionError(Object.assign(new Error('x'), { code: 'session_closed' }));
    assert.equal(link.code, 'session_closed');
    assert.equal(hubChipText(chipFrom(link, { owner: () => 'device', sync: () => 'local' })), `${FAILURE_TEXT.session} · saves on this browser`);
  });
});

describe('Relics on the first visit', () => {
  it('lists the Relics this SDK does not know, on the ticket visit and after a reload (HUB-4)', async (t) => {
    const first = await visit(t);
    assert.equal(first.link.relicsFromAccount, true);
    assert.deepEqual(first.link.relics, PROFILE.relics);
    assert.equal(first.reads, 1);
    const reload = await visit(t, { session: first.session, hash: '' });
    assert.deepEqual(reload.link.relics, PROFILE.relics);
    assert.equal(reload.reads, 1);
  });

  it('does not call a failed read an empty list (HUB-3)', async (t) => {
    const { link, reads } = await visit(t, { profile: () => json({}, 503) });
    assert.equal(link.status, 'connected');
    assert.equal(link.relicsFromAccount, false);
    assert.equal(reads, 1);
  });

  // Before hub-sdk 0.16.0 a ticket visit had to read twice, so a fault in between cut the list short.
  for (const [name, later] of [['a fault', () => json({}, 503)], ['a closed session', () => json({ error: 'session_closed' })]]) {
    it(`needs one read, so ${name} right after it changes nothing`, async (t) => {
      const { link, reads } = await visit(t, { profile: (n) => (n === 1 ? json(PROFILE) : later()) });
      assert.equal(reads, 1);
      assert.equal(link.status, 'connected');
      assert.equal(link.bankable, true);
      assert.equal(link.relicsFromAccount, true);
      assert.deepEqual(link.relics, PROFILE.relics);
    });
  }
});

describe('a reload after a ticket visit', () => {
  it('redeems the ticket the hub never answered', async (t) => {
    let down = true;
    const auth = () => {
      if (down) throw new TypeError('Failed to fetch');
      return json({ token: token(), refresh_token: 'r' });
    };
    const lost = await visit(t, { auth });
    assert.equal(lost.link.failure, 'offline');
    assert.match(lost.hash, /t=TICKET/);
    down = false;
    const again = await visit(t, { auth, hash: lost.hash });
    assert.equal(again.link.status, 'connected');
    assert.equal(again.hash.includes('TICKET'), false);
  });

  it('goes on with the visit its own used ticket opened, and refuses a stranger\'s', async (t) => {
    const first = await visit(t);
    const auth = () => json({ error: 'refused' }, 401);
    const again = await visit(t, { auth, session: first.session });
    assert.equal(again.link.status, 'connected');
    assert.equal(again.link.playerId, PLAYER);
    const other = await visit(t, { auth, session: first.session, hash: '#t=OTHER' });
    assert.equal(other.link.status, 'error');
    assert.equal(other.link.failure, 'link');
  });
});
