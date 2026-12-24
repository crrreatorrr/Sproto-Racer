// @vitest-environment-options { "url": "http://127.0.0.1:5320/?mute=1&quality=low&shadows=off" }
// needs hub-sdk 0.17.0
import { createHubSdk } from '@metaverse/hub-sdk/core';
import { reportGoal } from '@metaverse/hub-sdk/inventory';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { $, answers, dismissStory, drawn, frames, later, overlay, preparePage, step } from './page-stand-ins.js';

// "You earned Racing Stripes" on the real page. The flow of an online race is a stand-in that says when
// the race is won, and whether the result screen is still there to say it.

const LINE = 'You earned Racing Stripes. Use it in HPOS10I, NOBU: Saviour Dog and Sproto Arcade.';
const visit = vi.hoisted(() => ({ handle: null, api: null }));
const flow = vi.hoisted(() => ({ options: null, told: [], atResult: false }));
vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));
vi.mock('../src/hub/boot.js', async (importOriginal) => {
  const real = await importOriginal();
  // This module outlives a load of the page here, so each load starts a visit of its own.
  return { ...real, bootHub: () => (visit.handle ??= real.bootHub({ api: visit.api, starting: true, force: true })) };
});
vi.mock('../src/online/flow.js', () => ({
  createOnlineFlow(options) {
    flow.options = options;
    return new Proxy({ earned(text) { flow.told.push(text); return flow.atResult; } }, { get: (own, name) => own[name] ?? (() => {}) });
  },
}));

let hub;
async function open(page) {
  vi.resetModules();
  frames.length = 0;
  drawn.scene = null;
  preparePage();
  visit.handle = null;
  visit.api = createHubSdk(page.env);
  flow.told = [];
  await import('../src/main.js');
  dismissStory();
  await answers();
  step(2);
}
/** Both times the SDK asks, 2 and 6 seconds after the race. */
async function afterRace() {
  await vi.waitFor(() => expect(flow.told.length).toBe(1), { timeout: 30_000, interval: 50 });
  step(2);
}

beforeEach(async () => {
  localStorage.clear();
  hub = createMockHub();
  await open(hub.page('sproto-racer', { hash: await hub.enter('sproto-racer') }));
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

describe('an item earned by an online win', () => {
  it('is told on the result screen while that is up, and not again at the menu', async () => {
    flow.atResult = true;
    flow.options.onWin();
    hub.player().give('racer_racing_stripes');
    await afterRace();
    expect(flow.told).toEqual([LINE]);
    expect(overlay()).toBe('');
    expect(hub.calls('session.event')).toEqual([]);
  });

  it('is told at the main menu when the result is gone', async () => {
    flow.atResult = false;
    flow.options.onWin();
    hub.player().give('racer_racing_stripes');
    await afterRace();
    expect(overlay()).toBe('hub-earned');
    expect($('overlay').classList.contains('timing')).toBe(true);
    expect($('notice-text').textContent).toBe(LINE);
    later();
    $('cancel-panel').click();
    step(3);
    expect(overlay()).toBe('');
  });

  it('is told at the main menu when a goal of another game had got no answer', async () => {
    const nobu = createHubSdk(hub.page('nobu', { hash: await hub.enter('nobu', { confirm: true }) }).env);
    const start = await nobu.init('nobu');
    hub.fail('session.event', 'lost_answer', 1);
    await reportGoal(nobu, start, 'nobu.kennel_complete');
    await open(hub.page('sproto-racer', { hash: await hub.enter('sproto-racer', { confirm: true }) }));
    await vi.waitFor(() => expect(flow.told.length).toBe(1));
    step(2);
    expect(overlay()).toBe('hub-earned');
    expect($('notice-text').textContent).toMatch(/^You earned Kennel Pup\./);
  }, 60_000);
});
