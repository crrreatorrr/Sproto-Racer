// @vitest-environment-options { "url": "http://127.0.0.1:5320/?mute=1&quality=low&shadows=off" }
// needs hub-sdk 0.17.0
import { SESSION_ENDED_TEXT, createHubSdk } from '@metaverse/hub-sdk/core';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { IMPORT_TEXT } from '@metaverse/hub-sdk/progress';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RECORD_KEY, TRIAL_LAYOUT } from '../src/hub/config.js';
import { $, answers, dismissStory, key, later, leaveRace, overlay, preparePage, startRace, step } from './page-stand-ins.js';

// The hub's side of the real page: the sign-in button, the import question, and a session that ends.
// The SDK is the real one, on its mock hub.

const visit = vi.hoisted(() => ({ handle: null, api: null }));
vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));
vi.mock('../src/hub/boot.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, bootHub: () => (visit.handle ??= real.bootHub({ api: visit.api, starting: true })) };
});

let hub, page;
const HOUR = 3600_000;
const press = (id) => $(id).click();
/** To the main menu, past the first-visit story. */
async function menu() {
  dismissStory();
  await answers();
  step(2);
}

beforeAll(async () => {
  preparePage();
  localStorage.clear();
  localStorage.setItem(RECORD_KEY, JSON.stringify({
    trials: { track04: { time: 61.5, length: 1200.5, car: 'apex', driver: 'sproto', layout: TRIAL_LAYOUT } }, story: { flags: ['visited_paddock', 'c1_done', 'won_track01', 'has_launch_coil'] },
  }));
  hub = createMockHub({ player: { name: '<b>kenji' } });
  page = hub.page('sproto-racer', { hash: await hub.enter('sproto-racer') });
  visit.api = createHubSdk(page.env);
  await import('../src/main.js');
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

describe('the hub on the page', () => {
  it('asks once at the main menu whether the progress of this device belongs to the account', async () => {
    await menu();
    expect(overlay()).toBe('hub-import');
    expect($('notice-text').textContent).toBe(IMPORT_TEXT.question({ accountName: '<b>kenji', summary: ['1 best time', '2 story moments'] }));
    expect($('overlay').querySelector('#notice-text b')).toBe(null);
    expect($('import-accept').textContent).toBe(IMPORT_TEXT.accept);
    expect($('import-decline').textContent).toBe(IMPORT_TEXT.decline);
    expect($('hub-signin').hidden).toBe(true);
  });

  it('is read out with the panel, and starts on the way out that decides nothing', () => {
    expect($('overlay').firstElementChild.getAttribute('aria-describedby')).toBe('notice-text');
    expect(document.activeElement).toBe($('import-later'));
    expect($('import-later').textContent).toBe('Ask me later');
  });

  it('does not take a key or a tap that was meant for the menu as an answer', async () => {
    key('Enter', $('import-accept'));
    key('Escape', $('import-accept'));
    for (const id of ['import-accept', 'import-decline', 'import-later']) press(id);
    await answers();
    expect(overlay()).toBe('hub-import');
    expect($('import-accept').textContent).toBe(IMPORT_TEXT.accept);
    expect(hub.calls('account.import_decide').length).toBe(0);
  });

  it('adds it after yes, says so, and goes back to the menu', async () => {
    later();
    press('import-accept');
    press('import-accept');
    expect([$('import-accept').textContent, $('import-decline'), $('import-later').textContent]).toEqual(['Adding…', null, 'Close']);
    await answers(30);
    expect($('notice-text').textContent).toBe('Your progress is now in <b>kenji.');
    expect(hub.calls('account.import_decide').length).toBe(1);
    expect(hub.player().save('sproto-racer').data.trials.track04.t).toBe(61500);
    later();
    press('cancel-panel');
    expect(overlay()).toBe('');
    step(3);
    expect(overlay()).toBe('');
  });

  it('a session that ends during a race changes only the account line, and the message waits for the menu', async () => {
    startRace();
    expect($('game').hidden).toBe(false);
    step(5);
    hub.advance(7 * HOUR);
    await visit.api.rpc('profile.get').catch(() => {});
    await answers();
    step(5);
    expect(overlay()).toBe('');
    expect($('hub-account-race').hidden).toBe(false);
    expect($('hub-account-race').textContent).toMatch(/^Hub session ended/);
    leaveRace();
    expect($('lobby').hidden).toBe(false);
    await menu();
    expect(overlay()).toBe('hub-ended');
    expect($('notice-text').textContent).toBe(SESSION_ENDED_TEXT.saved);
    expect($('cancel-panel').textContent).toBe('Keep playing');
    expect(document.activeElement).toBe($('notice-signin'));
  });

  it('keeps playing, and the button to sign in stays at the menu', async () => {
    press('cancel-panel');
    expect(overlay()).toBe('hub-ended');
    later();
    press('cancel-panel');
    await menu();
    expect(overlay()).toBe('');
    expect($('hub-signin').hidden).toBe(false);
    expect($('hub-signin').textContent).toBe('Sign in');
    press('hub-signin');
    expect(page.left()).toMatch(/#signin=sproto-racer&state=/);
  });
});
