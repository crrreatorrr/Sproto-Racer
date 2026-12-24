// needs hub-sdk 0.17.0
import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, mock } from 'node:test';
import { createHubSdk } from '@metaverse/hub-sdk/core';
import { reportGoal } from '@metaverse/hub-sdk/inventory';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { tellEarned, tellWaited } from '../src/hub/earned.js';
import { answers, signedOut, visit } from './mock-visit.js';

// The notice about this game's own item, on the SDK's mock hub. Only `give` hands the item over, as the
// hub's own server does after a race.

const STRIPES = 'racer_racing_stripes';
const LINE = 'You earned Racing Stripes. Use it in HPOS10I, NOBU: Saviour Dog and Sproto Arcade.';

let hubs, shown;
const newHub = (options) => { const hub = createMockHub(options); hubs.push(hub); return hub; };
const raceWon = (link) => tellEarned(link, (item) => shown.push(item.text));
/** Lets time pass, on the page and on the hub. */
async function wait(ms, step = 500) {
  for (let i = 0; i < ms; i += step) {
    mock.timers.tick(step);
    await answers();
  }
}

beforeEach(() => {
  hubs = [];
  shown = [];
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 23) });
  mock.method(console, 'warn', () => {});
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  // The hub's server gives this item. The page never reports the win.
  for (const hub of hubs) assert.deepEqual(hub.calls('session.event'), []);
});

it('says it once, when the hub has given the item', async () => {
  const hub = newHub(), { link } = await visit(hub);
  raceWon(link);
  hub.player().give(STRIPES);
  await wait(1500);
  assert.deepEqual(shown, []);
  await wait(500);
  assert.deepEqual(shown, [LINE]);
  await wait(10_000);
  raceWon(link);
  await wait(10_000);
  assert.deepEqual(shown, [LINE], 'the second win gives nothing new');
});

it('waits for an item that comes a little later', async () => {
  const hub = newHub(), { link } = await visit(hub);
  raceWon(link);
  await wait(4000);
  hub.player().give(STRIPES);
  await wait(2000);
  assert.deepEqual(shown, [LINE]);
});

it('says nothing when the race gave nothing, or the account had the item before', async () => {
  const hub = newHub(), { link, page } = await visit(hub);
  raceWon(link);
  await wait(10_000);
  hub.player().give(STRIPES);
  await wait(1000);
  raceWon((await visit(hub, { page: page.reload() })).link);
  await wait(10_000);
  assert.deepEqual(shown, []);
});

it('does nothing for a guest, without a session, or on a hub without items', async () => {
  for (const hub of [newHub({ player: { guest: true } }), newHub({ features: [] })]) {
    const { link } = await visit(hub);
    raceWon(link);
    hub.player().give(STRIPES);
    await wait(10_000);
    assert.deepEqual(hub.calls('inventory.get'), []);
  }
  for (const link of [signedOut(), signedOut({ status: 'error' })]) await raceWon(link);
  const hub = newHub(), { link } = await visit(hub), asked = hub.calls('inventory.get').length;
  await raceWon({ api: link.api, profile: link.profile, ended: { reason: 'closed', savesContinue: true } });
  await wait(10_000);
  assert.equal(hub.calls('inventory.get').length, asked);
  assert.deepEqual(shown, []);
});

it('says nothing about an old item when `init` could not read what the account has', async () => {
  const hub = newHub();
  hub.player().give(STRIPES);
  await wait(1000);
  hub.fail('profile.get', 'offline', 1);
  const { link } = await visit(hub);
  assert.equal(link.profile.items, undefined, 'the test needs an unread profile');
  raceWon(link);
  await wait(10_000);
  assert.deepEqual(shown, []);
});

it('tells once what a waiting reward of another game has brought: only this visit hears of it', async () => {
  // Not one of `hubs`: here NOBU reports a goal, and gets no answer.
  const hub = createMockHub();
  const nobu = createHubSdk(hub.page('nobu', { hash: await hub.enter('nobu') }).env);
  const start = await nobu.init('nobu');
  hub.fail('session.event', 'lost_answer', 1);
  assert.deepEqual(await reportGoal(nobu, start, 'nobu.kennel_complete'), []);

  const { link, page } = await visit(hub);
  assert.deepEqual(link.profile.newItems, ['pet_kennel_pup']);
  const told = ['You earned Kennel Pup. Use it in the plaza, HPOS10I, Sproto Coop Battle, Sproto Open World and Sproto Racer.'];
  const waited = (at) => tellWaited(at, (item) => shown.push(item.text));
  waited(link);
  await wait(10_000);
  assert.deepEqual(shown, told);
  raceWon(link);
  await wait(10_000);
  assert.deepEqual(shown, told, 'a win did not bring it');
  waited((await visit(hub, { page: page.reload() })).link);
  await wait(10_000);
  assert.deepEqual(shown, told, 'it is an old item on the next visit');
});

it('asks the hub nothing when nothing had waited', async () => {
  const hub = newHub(), { link } = await visit(hub), asked = hub.calls('inventory.get').length;
  for (const at of [link, signedOut()]) await tellWaited(at, () => assert.fail('nothing was earned'));
  await wait(10_000);
  assert.equal(hub.calls('inventory.get').length, asked);
});

it('breaks nothing when the notice cannot be drawn', async () => {
  const hub = newHub(), { link } = await visit(hub);
  hub.player().give(STRIPES);
  const told = tellEarned(link, () => { throw new Error('no panel'); });
  await wait(10_000);
  await assert.doesNotReject(told);
  assert.equal(console.warn.mock.callCount(), 1);
});
