// needs hub-sdk 0.17.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { chipFrom, paintSignIn, signInLabel } from '../src/hub/account.js';
import { HUB_GAME_ID } from '../src/hub/config.js';
import { startHub } from '../src/hub/link.js';
import { messageFor } from '../src/online/messages.js';
import { createMockHub, fromPlaza, openGame } from './mock-visit.js';

// Signing in from the game itself, on the real SDK and its mock hub.

const button = () => ({ hidden: false, textContent: '' });

describe('signing in from the game', () => {
  it('goes to the hub and comes back signed in, with the player\'s own address', async () => {
    const hub = createMockHub({ player: { name: 'kenji' } });
    const alone = openGame(hub.page(HUB_GAME_ID, { search: '?quality=low&mute=1' }));
    await alone.ready;
    assert.equal(alone.link.status, 'offline');
    assert.equal(signInLabel(alone.link), 'Sign in');

    alone.link.signIn();
    // The hub adds its own Low graphics to the way back. main.js reads both from the address.
    const back = alone.page.reload(`${await hub.signIn(alone.page.left())}&g=low`);
    const game = openGame(back);
    assert.equal(game.start.kind, 'signed_in');
    assert.match(back.address(), /\?quality=low&mute=1#g=low$/);
    await game.ready;
    assert.match(back.address(), /\?quality=low&mute=1#g=low$/);
    assert.equal(game.link.status, 'connected');
    assert.equal(game.link.accountLabel, 'kenji');
    assert.equal(signInLabel(game.link), '');
  });

  it('pressing Back on the hub leaves the player where they were, still without a session', async () => {
    const hub = createMockHub();
    const alone = openGame(hub.page(HUB_GAME_ID, { search: '?quality=high' }));
    await alone.ready;
    alone.link.signIn();
    const back = alone.page.reload(await hub.signIn(alone.page.left(), { cancel: true }));
    const game = openGame(back);
    assert.equal(game.start.kind, 'cancelled');
    await game.ready;
    assert.match(back.address(), /\?quality=high$/);
    assert.equal(game.link.status, 'offline');
    assert.equal(game.link.failure, null);
  });

  it('a guest is offered an account, and keeps playing as that guest until then', async () => {
    const hub = createMockHub({ player: { guest: true, name: 'dHaCjjxgpx' } });
    const game = await fromPlaza(hub);
    assert.equal(game.link.status, 'guest');
    assert.equal(game.link.accountLabel, 'Guest');
    assert.equal(signInLabel(game.link), 'Create account');
    game.link.signIn();
    assert.match(game.page.left(), new RegExp(`#signin=${HUB_GAME_ID}&state=`));
  });

  it('takes the name and the guest mark from the hub, not from a guess about the login', async () => {
    // Nakama's own name for this guest looks like an account's: about one in a thousand does.
    const guest = await fromPlaza(createMockHub({ player: { id: 'abcdefghij', guest: true, name: 'abcdefghij' } }));
    assert.equal(guest.link.status, 'guest');
    // And this account's name is one the old rule refused.
    const named = await fromPlaza(createMockHub({ player: { name: 'Kenji H' } }));
    assert.equal(named.link.status, 'connected');
    assert.equal(named.link.accountLabel, 'Kenji H');
  });

  it('keeps an unsaved record: the page sends it before it leaves', async () => {
    const hub = createMockHub();
    const game = await fromPlaza(hub, { pushDelayMs: 3_000 });
    await game.records.flush();
    game.records.commit('track01', { time: 61.5, length: 100, car: 'apex', driver: 'sproto' });
    game.link.signIn();
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(hub.player().save(HUB_GAME_ID).data?.trials.track01.t, 61500);
    await game.records.flush();
  });

  it('still leaves for the hub when there is no SDK, or it cannot sign in', async () => {
    const urls = [];
    const none = await startHub({ api: null, starting: false, navigate: (url) => urls.push(url) }).ready;
    none.signIn();
    const broken = { init: async () => ({}), getSession: () => null, signIn() { throw new Error('no storage'); } };
    const link = await startHub({ api: broken, starting: false, navigate: (url) => urls.push(url) }).ready;
    link.signIn();
    assert.deepEqual(urls, ['/hub/#from=sproto-racer', '/hub/#from=sproto-racer']);
  });

  it('shows one button beside the account line, and none for a signed-in player or while signing in', () => {
    const el = button();
    paintSignIn(el, { status: 'offline', ended: null });
    assert.deepEqual([el.hidden, el.textContent], [false, 'Sign in']);
    paintSignIn(el, { status: 'connecting', ended: null });
    assert.equal(el.hidden, true);
    paintSignIn(el, { status: 'guest', ended: null });
    assert.deepEqual([el.hidden, el.textContent], [false, 'Create account']);
    paintSignIn(el, { status: 'connected', ended: null });
    assert.equal(el.hidden, true);
    paintSignIn(el, { status: 'error', ended: null });
    assert.deepEqual([el.hidden, el.textContent], [false, 'Sign in']);
  });

  it('online racing sends the player to sign in, and no text says to open the game from the hub again', () => {
    for (const code of ['not_signed_in', 'session_closed', 'signin_link', 'signin_offline', 'signin_other']) {
      const { action, text } = messageFor(code);
      assert.equal(action, 'signin', code);
      assert.doesNotMatch(text, /from the hub again/, code);
    }
  });

  it('reads how the visit began before anything else on the page reads the address', () => {
    const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
    assert.equal(/^import .*$/m.exec(main)[0], "import './hub/visit.js';");
  });

  it('a page of an older hub signs in and plays as before', async () => {
    const game = await fromPlaza(createMockHub({ features: [], player: { id: 'kenji', name: 'kenji' } }));
    assert.equal(game.link.status, 'connected');
    assert.equal(game.link.accountLabel, 'kenji');
    assert.equal(chipFrom(game.link, game.records).owner, 'account');
  });
});

