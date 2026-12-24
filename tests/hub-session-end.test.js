// needs hub-sdk 0.17.0
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { chipFrom, hubChipText, signInLabel } from '../src/hub/account.js';
import { HUB_GAME_ID, RECORD_KEY } from '../src/hub/config.js';
import { startHub } from '../src/hub/link.js';
import { ENDED_UNKEPT, endedText } from '../src/hub/notices.js';
import { SESSION_ENDED_TEXT } from '@metaverse/hub-sdk/core';
import { browserStorage, createMockHub, fromPlaza, openGame } from './mock-visit.js';

// A hub session that ends while the player is here: what the page says, and where progress goes.

const HOUR = 3600_000;
const RUN = { length: 100, car: 'apex', driver: 'sproto' };
const saved = (hub) => hub.player().save(HUB_GAME_ID).data?.trials?.track01?.t;
const chip = (game) => hubChipText(chipFrom(game.link, game.records));
const settled = () => new Promise((done) => setTimeout(done, 5));

beforeEach(() => { mock.method(console, 'warn', () => {}); });
afterEach(() => mock.restoreAll());

/** The SDK asks the hub about the session after any call that is refused. */
async function ask(game) {
  await game.api.rpc('profile.get').catch(() => {});
  await settled();
}

describe('a hub session that ends during the visit', () => {
  it('after the 6 hours: saves go on, and the player is told to sign in again', async () => {
    const hub = createMockHub({ player: { name: 'kenji' } });
    const game = await fromPlaza(hub);
    assert.equal(game.link.ended, null);
    hub.advance(7 * HOUR);
    await ask(game);
    assert.deepEqual(game.link.ended, { reason: 'expired', savesContinue: true });
    assert.equal(game.link.status, 'connected');
    assert.equal(game.link.bankable, true);
    assert.equal(chip(game), 'Hub session ended · times in the cloud');
    assert.equal(signInLabel(game.link), 'Sign in');
    assert.equal(endedText(game.link.ended, game.records), SESSION_ENDED_TEXT.saved);
    // Saves go on, but the last one has not arrived.
    assert.equal(endedText(game.link.ended, { unsaved: () => true, keeps: () => true }), SESSION_ENDED_TEXT.device);
    game.records.commit('track01', { ...RUN, time: 61.5 });
    await game.records.flush();
    assert.equal(saved(hub), 61500);
  });

  it('when another game was opened: the same', async () => {
    const hub = createMockHub();
    const game = await fromPlaza(hub);
    await hub.enter('hpos10i', { confirm: true });
    await ask(game);
    assert.deepEqual(game.link.ended, { reason: 'superseded', savesContinue: true });
    game.records.commit('track01', { ...RUN, time: 59 });
    await game.records.flush();
    assert.equal(saved(hub), 59000);
  });

  it('signed out: nothing of the account is left, and progress stays on this device until the next visit', async () => {
    const hub = createMockHub();
    const game = await fromPlaza(hub);
    await hub.plaza().rpc('account.sign_out');
    await ask(game);
    assert.deepEqual(game.link.ended, { reason: 'signed_out', savesContinue: false });
    assert.equal(game.link.status, 'error');
    assert.equal(game.link.bankable, false);
    assert.equal(game.link.profile, null);
    assert.equal(chip(game), 'Hub session ended · saves on this browser');
    assert.equal(endedText(game.link.ended, game.records), SESSION_ENDED_TEXT.device);
    game.records.commit('track01', { ...RUN, time: 58 });
    await game.records.flush();
    assert.equal(saved(hub), undefined);
    const again = openGame(game.page.reload(await hub.enter(HUB_GAME_ID)), { storage: game.storage });
    await again.ready;
    await again.records.flush();
    assert.equal(saved(hub), 58000);
  });

  it('in a browser that stores nothing: never says that this device keeps the progress', async () => {
    const refusing = () => ({ ...browserStorage(), setItem() { throw new Error('QuotaExceededError'); } });
    const hub = createMockHub();
    const game = await fromPlaza(hub, { storage: refusing() });
    assert.equal(chip(game), 'kenji · times in the cloud'.replace('kenji', game.link.accountLabel));
    hub.advance(7 * HOUR);
    await ask(game);
    assert.equal(endedText(game.link.ended, game.records), SESSION_ENDED_TEXT.saved, 'saves still reach the cloud');
    hub.fail('save.put', 'offline', 1);
    game.records.commit('track01', { ...RUN, time: 61.5 });
    await game.records.flush();
    assert.equal(endedText(game.link.ended, game.records), ENDED_UNKEPT);
    await game.records.flush();
    assert.equal(endedText(game.link.ended, game.records), SESSION_ENDED_TEXT.saved);

    const out = await fromPlaza(hub, { storage: refusing() });
    await hub.plaza().rpc('account.sign_out');
    await ask(out);
    assert.equal(chip(out), 'Hub session ended · this browser does not keep progress');
    assert.equal(endedText(out.link.ended, out.records), ENDED_UNKEPT);
    assert.doesNotMatch(ENDED_UNKEPT, /on this (device|browser)|is saved/);
    // The same words where the storage is full, with the true reason.
    const full = endedText({ savesContinue: false }, { unsaved: () => false, keeps: () => false, full: () => true });
    assert.equal(full, ENDED_UNKEPT.replace('this browser does not keep progress', 'this browser’s storage is full'));
    assert.match(full, /storage is full/);
  });

  it('what is driven after a sign-out stays with the account, also for one that has imported before', async () => {
    const hub = createMockHub();
    const game = await fromPlaza(hub);
    game.records.commit('track01', { ...RUN, time: 70 });
    await game.records.flush();
    await game.api.recordImport('imported');
    await hub.plaza().rpc('account.sign_out');
    await ask(game);
    const mine = () => [...game.storage.map.keys()].filter((key) => key.startsWith(RECORD_KEY)).sort();
    const before = mine();
    game.records.commit('track01', { ...RUN, time: 58 });
    game.records.commit('track02', { ...RUN, time: 44 });
    game.records.grantStory('c1_done');
    await game.records.flush();
    // `follow` again must not send it to the device's own copy either.
    await game.records.follow(game.link);
    assert.equal(game.records.owner(), 'account');
    game.records.commit('track03', { ...RUN, time: 33 });
    assert.equal(game.storage.map.has(RECORD_KEY), before.includes(RECORD_KEY));
    assert.equal(saved(hub), 70000);

    const again = openGame(game.page.reload(await hub.enter(HUB_GAME_ID)), { storage: game.storage });
    await again.ready;
    await again.records.flush();
    assert.equal(await again.records.importOffer(), null, 'nothing is left over to ask about');
    assert.deepEqual(['track01', 'track02', 'track03'].map((id) => again.records.get(id).time), [58, 44, 33]);
    assert.ok(again.records.hasStory('c1_done'));
    const { trials } = hub.player().save(HUB_GAME_ID).data;
    assert.deepEqual([trials.track01.t, trials.track02.t, trials.track03.t], [58000, 44000, 33000]);
  });

  it('is told once for each change, not on every answer of the hub', async () => {
    const hub = createMockHub();
    const game = await fromPlaza(hub);
    hub.advance(7 * HOUR);
    let changes = 0;
    game.link.subscribe(() => { changes += 1; });
    await ask(game);
    await ask(game);
    assert.equal(changes, 1);
  });

  it('a page that loads after the session ended says so too', async () => {
    const hub = createMockHub({ player: { name: 'kenji' } });
    const first = await fromPlaza(hub);
    hub.advance(7 * HOUR);
    const over = openGame(first.page.reload());
    await over.ready;
    assert.equal(over.link.status, 'connected');
    assert.equal(over.link.accountLabel, 'kenji');
    assert.deepEqual(over.link.ended, { reason: 'expired', savesContinue: true });

    await hub.plaza().rpc('account.sign_out');
    const out = openGame(over.page.reload());
    await out.ready;
    assert.equal(out.link.ended.savesContinue, false);
    assert.equal(out.link.playerId, null);
    assert.equal(out.records.owner(), 'device');
    const later = openGame(out.page.reload());
    await later.ready;
    assert.equal(later.link.ended, null, 'only once: the next load is an ordinary page without a session');
    assert.equal(later.link.status, 'offline');
  });

  it("a page that loads after a sign-out plays on the device's own records, never on the last player's", async () => {
    const hub = createMockHub();
    const first = await fromPlaza(hub);
    first.records.commit('track01', { ...RUN, time: 61.5 });
    first.records.grantStory('c1_done');
    await first.records.flush();
    await hub.plaza().rpc('account.sign_out');

    // The next person on this device may be someone else.
    const out = openGame(first.page.reload(), { storage: first.storage });
    await out.ready;
    assert.equal(out.link.ended.reason, 'signed_out');
    assert.equal(out.link.ended.savesContinue, false);
    assert.equal(out.records.owner(), 'device');
    assert.equal(out.records.get('track01'), null);
    assert.equal(out.records.hasStory('c1_done'), false);
    out.records.commit('track02', { ...RUN, time: 44 });
    assert.equal(openGame(out.page.reload(), { storage: first.storage }).records.get('track02')?.time, 44);
  });

  // The SDK's preview says neither `atLoad` nor its text yet, so this stands in for it.
  it('passes on that the session was over before the page loaded, which has its own words', async () => {
    const link = await startHub({
      starting: true,
      api: {
        init: async () => ({}),
        getSession: () => null,
        sessionState: () => ({ status: 'ended', reason: 'signed_out', savesContinue: false, atLoad: true }),
      },
    }).ready;
    assert.deepEqual(link.ended, { reason: 'signed_out', savesContinue: false, atLoad: true });
    // The preview has no words for it yet; the game must not show an empty panel then.
    const records = { unsaved: () => false, keeps: () => true };
    assert.equal(endedText(link.ended, records), SESSION_ENDED_TEXT.loaded ?? SESSION_ENDED_TEXT.device);
    assert.match(endedText(link.ended, records), /hub session has ended/);
  });

  it("does not ask this device's clock whether the session is over", async () => {
    const hub = createMockHub();
    const page = hub.page(HUB_GAME_ID, { hash: await hub.enter(HUB_GAME_ID) });
    const real = page.env.now;
    // A clock that is a day ahead.
    const game = openGame({ ...page, env: { ...page.env, now: () => (real ?? Date.now)() + 24 * HOUR } });
    await game.ready;
    assert.equal(game.link.status, 'connected');
    assert.equal(game.link.ended, null);
  });

  it('a hub from before 0.17.0 says so by refusing a save', async () => {
    const hub = createMockHub({ features: [] });
    const game = await fromPlaza(hub);
    game.records.commit('track01', { ...RUN, time: 57 });
    hub.fail('save.put', 'session_closed', 1);
    await game.records.flush();
    await settled();
    assert.equal(game.link.ended?.savesContinue, false);
    assert.equal(game.link.status, 'error');
  });
});
