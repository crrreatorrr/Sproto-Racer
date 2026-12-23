// Whether the main menu shows "Race online" (src/online/offered.js).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { offerOnline, onlineOffered } from '../src/online/offered.js';

const hub = (token = 'jwt') => ({ link: { api: { getSession: () => (token ? { token } : null) } } });
const server = (answer) => {
  const asked = [];
  return { asked, async rpc(id, body, opts) { asked.push([id, opts.token]); return typeof answer === 'function' ? answer() : answer; } };
};

describe('whether online racing is offered', () => {
  it('is what the hub says for this account, and only a clear yes counts', async () => {
    const yes = server({ enabled: true, version: '1', simVersion: 'another' });
    assert.equal(await onlineOffered(hub(), yes), true);
    assert.deepEqual(yes.asked, [['racer.version', 'jwt']]);
    for (const answer of [{ enabled: false }, { enabled: 'true' }, { enabled: 1 }, {}, null, undefined, { error: 'version_mismatch' }]) {
      assert.equal(await onlineOffered(hub(), server(answer)), false, JSON.stringify(answer));
    }
  });

  it('is no when nobody is signed in, and nothing is asked then', async () => {
    const quiet = server({ enabled: true });
    for (const none of [null, {}, { link: null }, { link: { api: null } }, { link: { api: {} } }, hub('')]) {
      assert.equal(await onlineOffered(none, quiet), false);
    }
    assert.deepEqual(quiet.asked, []);
  });

  it('is no when the hub does not answer', async () => {
    assert.equal(await onlineOffered(hub(), server(() => { throw new Error('timeout'); })), false);
  });
});

describe('the page once the hub has said who is playing', () => {
  async function page({ status = 'connected', enabled = true, atMenu = true } = {}) {
    const did = [];
    const link = { status, api: { getSession: () => ({ token: 'jwt' }) } };
    await offerOnline({ link, ready: Promise.resolve(link) }, {
      client: { async rpc() { did.push('ask'); return { enabled }; } },
      atMenu: () => atMenu, resume: () => { did.push('resume'); }, forget: () => { did.push('forget'); }, show: (offered) => { did.push(offered ? 'show' : 'hide'); },
    });
    return did;
  }

  it('goes back into its race and shows the entry, for an account and for a guest', async () => {
    assert.deepEqual(await page(), ['resume', 'ask', 'show']);
    assert.deepEqual(await page({ status: 'guest' }), ['resume', 'ask', 'show']);
  });

  it('keeps the entry hidden while the switch is off, and still goes back into a race that runs', async () => {
    assert.deepEqual(await page({ enabled: false }), ['resume', 'ask', 'hide']);
  });

  it('does nothing without the hub, and does not pull a player out of what they already started', async () => {
    for (const status of ['offline', 'standalone', 'failed']) assert.deepEqual(await page({ status }), []);
    // Nor does the next reload.
    assert.deepEqual(await page({ atMenu: false }), ['forget', 'ask', 'show']);
  });
});
