// @vitest-environment-options { "url": "http://127.0.0.1:5320/?mute=1&quality=low&shadows=off" }
// needs hub-sdk 0.17.0
import { SESSION_ENDED_TEXT, beginHubVisit, createHubSdk } from '@metaverse/hub-sdk/core';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORD_KEY, TRIAL_LAYOUT } from '../src/hub/config.js';
import { ENDED_UNKEPT, paintImportResult } from '../src/hub/notices.js';
import { $, answers, dismissStory, drawn, frames, later, leaveRace, overlay, preparePage, startRace, step } from './page-stand-ins.js';

// When the page says or asks something for the hub: only at the main menu with nothing open, once, and
// never lost to a panel that opens by itself. Each case loads the page anew.

const visit = vi.hoisted(() => ({ handle: null, api: null }));
vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));
vi.mock('../src/hub/boot.js', async (importOriginal) => {
  const real = await importOriginal();
  const { createRecordBook } = await import('../src/hub/records.js');
  // This module outlives a load of the page here, so each load gets its own record book.
  return { ...real, bootHub: () => (visit.handle ??= real.bootHub({ api: visit.api, records: createRecordBook(), starting: true, force: true })) };
});

const HOUR = 3600_000;
const ROOM = 'sproto.online.room';
let hub, page;
const press = (id) => { later(); $(id).click(); };
const text = () => $('notice-text')?.textContent;

/** Loads the page at `at`, a page of the mock hub, up to the main menu. `seen`: every panel that was up on the way. */
async function load(at) {
  // The page before still hears the window, and would look for the notice it left open.
  if ($('overlay') && overlay() === 'hub-ended') press('cancel-panel');
  vi.resetModules();
  frames.length = 0;
  drawn.scene = null;
  preparePage();
  page = at;
  visit.handle = null;
  beginHubVisit('sproto-racer', page.visit);
  visit.api = createHubSdk(page.env);
  // A real hub takes some frames to answer, and the page is up meanwhile.
  const read = visit.api.loadSave.bind(visit.api);
  vi.spyOn(visit.api, 'loadSave').mockImplementation(async (...args) => { await answers(20); return read(...args); });
  await import('../src/main.js');
  dismissStory();
  const seen = [];
  const look = async (frames) => {
    for (let i = 0; i < frames; i += 1) {
      step();
      if (seen.at(-1) !== overlay()) seen.push(overlay());
      await answers(1);
    }
  };
  await look(5);
  await visit.handle.ready;
  await look(25);
  return seen;
}
const arrive = async () => load(hub.page('sproto-racer', { hash: await hub.enter('sproto-racer') }));
/** The page asks the hub about its session, as after any call that is refused. */
async function ask() {
  await visit.api.rpc('profile.get').catch(() => {});
  await answers();
  step(3);
}
async function expire() {
  hub.advance(7 * HOUR);
  await ask();
}
async function signOut() {
  await hub.plaza().rpc('account.sign_out');
  await ask();
}
/** A best time from before the sign-in. */
const played = () => localStorage.setItem(RECORD_KEY, JSON.stringify({
  trials: { track04: { time: 61.5, length: 1200.5, car: 'apex', driver: 'sproto', layout: TRIAL_LAYOUT } }, story: { flags: ['visited_paddock', 'c1_done', 'won_track01', 'has_launch_coil'] },
}));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  hub = createMockHub({ player: { name: 'kenji' } });
});
afterAll(() => vi.unstubAllGlobals());

describe('a hub session that ended', () => {
  it('is told once, however often the hub says so', async () => {
    await arrive();
    await expire();
    expect([overlay(), text()]).toEqual(['hub-ended', SESSION_ENDED_TEXT.saved]);
    press('cancel-panel');
    await ask();
    visit.handle.link.emit();
    step(3);
    expect(overlay()).toBe('');
    // The next panel is not described by a notice that is gone.
    press('graphics');
    expect($('overlay').firstElementChild.hasAttribute('aria-describedby')).toBe(false);
  });

  it('is told again when saves have stopped since', async () => {
    await arrive();
    await expire();
    press('cancel-panel');
    await signOut();
    expect([overlay(), text()]).toEqual(['hub-ended', SESSION_ENDED_TEXT.device]);
    press('cancel-panel');
    await ask();
    expect(overlay()).toBe('');
  });

  it('is put right in the open panel, and told once when it was not told yet', async () => {
    await arrive();
    await expire();
    await signOut();
    expect([overlay(), text()]).toEqual(['hub-ended', SESSION_ENDED_TEXT.device]);
    press('cancel-panel');
    step(3);
    expect(overlay()).toBe('');

    await arrive();
    press('graphics');
    await expire();
    await signOut();
    press('graphics-done');
    step(3);
    expect([overlay(), text()]).toEqual(['hub-ended', SESSION_ENDED_TEXT.device]);
    press('cancel-panel');
    step(3);
    expect(overlay()).toBe('');
  });

  it('says that the progress is saved only once it is', async () => {
    await arrive();
    const { records } = visit.handle;
    hub.fail('save.put', 'offline', 2);
    records.grantStory('p1_done');
    await records.flush();
    expect(records.sync()).toBe('offline');
    await expire();
    expect([overlay(), text()]).toEqual(['hub-ended', SESSION_ENDED_TEXT.device]);
    const focus = document.activeElement;
    // A second try that fails too must not say "saved" while it is under way.
    const said = [];
    const off = records.subscribe(() => said.push(`${records.sync()}: ${text()}`));
    await records.flush();
    off();
    expect(said).toEqual([`syncing: ${SESSION_ENDED_TEXT.device}`, `offline: ${SESSION_ENDED_TEXT.device}`]);
    await records.flush();
    expect(records.sync()).toBe('synced');
    expect([overlay(), text()]).toEqual(['hub-ended', SESSION_ENDED_TEXT.saved]);
    expect(document.activeElement).toBe(focus);
  });

  it('waits for the main menu with nothing open', async () => {
    await arrive();
    press('graphics');
    await expire();
    expect(overlay()).toBe('settings');
    press('graphics-done');
    press('open-garage');
    step(3);
    expect(overlay()).toBe('');
    document.querySelector('.garage-back').click();
    press('setup-race');
    dismissStory();
    step(3);
    expect($('lobby').dataset.view).toBe('circuits');
    expect(overlay()).toBe('');
    press('circuits-back');
    step(3);
    expect(overlay()).toBe('hub-ended');
  });

  it('is not lost when the page goes back to an online race by itself', async () => {
    await arrive();
    hub.advance(7 * HOUR);
    sessionStorage.setItem(ROOM, JSON.stringify({ matchId: 'm1', code: null, kind: 'quick', inRace: true, at: Date.now() }));
    // The race itself cannot be reached here: there is no network.
    expect((await load(page.reload())).filter(Boolean)).toEqual(['online']);
    document.querySelector('#overlay [data-act="close"]').click();
    step(3);
    expect([overlay(), text()]).toEqual(['hub-ended', SESSION_ENDED_TEXT.saved]);
  });

  it('loads the page again when Back brings it out of the cache after signing in', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    const shown = (persisted) => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    await arrive();
    await expire();
    shown(true);
    expect(reload).not.toHaveBeenCalled();
    press('notice-signin');
    shown(false);
    expect(reload).not.toHaveBeenCalled();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    shown(true);
    expect(reload).not.toHaveBeenCalled();
    online.mockRestore();
    shown(true);
    expect(reload).toHaveBeenCalledTimes(1);
    // The trip was stopped and the player went on to a race: that one is not thrown away.
    press('cancel-panel');
    startRace();
    shown(true);
    expect(reload).toHaveBeenCalledTimes(1);
    leaveRace();
    reload.mockRestore();
  });

  it('shows in the open item list by itself, and every button to sign in leaves by the same way', async () => {
    const ways = {
      'the menu': () => { press('cancel-panel'); press('hub-signin'); },
      'the notice': () => press('notice-signin'),
      'the item list': async () => { press('cancel-panel'); press('open-items'); await answers(); press('items-signin'); },
      'the online menu': async () => {
        press('cancel-panel');
        press('race-online');
        const button = await vi.waitFor(() => {
          const found = document.querySelector('#overlay [data-act="signIn"]');
          expect(found).not.toBe(null);
          return found;
        });
        button.click();
      },
    };
    for (const [name, go] of Object.entries(ways)) {
      hub = createMockHub({ player: { name: 'kenji' } });
      await arrive();
      press('open-items');
      await answers(20);
      step(2);
      expect($('items-signin'), name).toBe(null);
      await expire();
      // Without a press: a list that looks usable after the end takes a choice and drops it.
      expect($('items-signin')?.textContent, name).toBe('Sign in');
      expect(document.querySelector('#overlay [data-slot]'), name).toBe(null);
      press('items-close');
      step(3);
      expect(overlay(), name).toBe('hub-ended');
      sessionStorage.setItem(ROOM, JSON.stringify({ matchId: 'm1', code: null, kind: 'quick', inRace: true, at: Date.now() }));
      await go();
      expect(page.left(), name).toMatch(/#signin=sproto-racer&state=/);
      expect(sessionStorage.getItem(ROOM), name).toBe(null);
    }
  });

  it('leaves the online room behind when the player signs in', async () => {
    await arrive();
    await hub.plaza().rpc('account.sign_out');
    sessionStorage.setItem(ROOM, JSON.stringify({ matchId: 'm1', code: null, kind: 'quick', inRace: true, at: Date.now() }));
    await load(page.reload());
    expect(overlay()).toBe('hub-ended');
    expect(sessionStorage.getItem(ROOM)).not.toBe(null);
    press('notice-signin');
    expect(page.left()).toMatch(/#signin=sproto-racer&state=/);
    expect(sessionStorage.getItem(ROOM)).toBe(null);
  });
});

describe('a browser that refuses to store', () => {
  const chip = () => document.querySelector('[data-hub-account]').textContent;
  const real = window.localStorage;
  const use = (storage) => Object.defineProperty(window, 'localStorage', { value: storage, configurable: true, writable: true });
  beforeEach(() => use({ length: 0, key: () => null, getItem: () => null, removeItem() {}, setItem() { throw new Error('QuotaExceededError'); } }));
  afterEach(() => use(real));

  it('is named beside "Not signed in"', async () => {
    await load(hub.page('sproto-racer'));
    expect(chip()).toBe('Not signed in · this browser does not keep progress');
    expect($('hub-signin').hidden).toBe(false);
    expect(document.body.textContent).not.toMatch(/saves on this browser/);
  });

  it('is not told that this device keeps the progress when the session ends', async () => {
    await arrive();
    expect(chip()).toBe('kenji · times in the cloud');
    await signOut();
    expect([overlay(), text()]).toEqual(['hub-ended', ENDED_UNKEPT]);
    press('cancel-panel');
    expect(chip()).toBe('Hub session ended · this browser does not keep progress');
  });
});

describe('the import question of a player who has only looked around', () => {
  const marks = () => JSON.parse(localStorage.getItem(RECORD_KEY)).story.flags;

  it('does not appear when only the game, or its opening scene, was seen here', async () => {
    await load(hub.page('sproto-racer'));
    expect(marks()).toEqual([]);
    press('setup-race');
    expect(overlay()).toBe('story');
    dismissStory();
    expect(marks()).toEqual(['c1_done', 'visited_paddock']);
    await arrive();
    expect([overlay(), hub.calls('account.import_decide').length]).toEqual(['', 0]);
  });

  it('does not appear after a race that was begun and left, and does after a win', async () => {
    await load(hub.page('sproto-racer'));
    startRace();
    step(600);
    leaveRace();
    dismissStory();
    expect(marks().length).toBeGreaterThan(2);
    await arrive();
    expect(overlay()).toBe('');
    localStorage.setItem(RECORD_KEY, JSON.stringify({ trials: {}, story: { flags: [...marks(), 'won_track01', 'has_launch_coil'] } }));
    await load(page.reload());
    expect(text()).toMatch(/\? 2 story moments\. /);
  });
});

describe('the import question', () => {
  beforeEach(played);
  const decided = () => hub.calls('account.import_decide').length;
  const again = () => load(page.reload());

  it('is asked again on the next visit after "Ask me later", which stores nothing', async () => {
    await arrive();
    expect(overlay()).toBe('hub-import');
    const before = JSON.stringify(localStorage);
    press('import-later');
    step(3);
    expect(overlay()).toBe('');
    expect([JSON.stringify(localStorage), decided()]).toEqual([before, 0]);
    expect(visit.handle.records.get('track04')).toBe(null);
    await again();
    expect(overlay()).toBe('hub-import');
  });

  it('is not asked again after "Not mine"', async () => {
    await arrive();
    press('import-decline');
    await answers();
    step(3);
    expect(overlay()).toBe('');
    expect(visit.handle.records.get('track04')).toBe(null);
    await again();
    expect(overlay()).toBe('');
  });

  it('tells what became of a yes at the next free moment when the player goes on at once', async () => {
    await arrive();
    press('import-accept');
    press('import-later');
    expect(overlay()).toBe('');
    startRace();
    await answers(30);
    step(5);
    expect(overlay()).toBe('');
    leaveRace();
    dismissStory();
    step(3);
    expect([overlay(), text()]).toEqual(['hub-import', 'Your progress is now in kenji.']);
    press('cancel-panel');
    step(3);
    expect(overlay()).toBe('');
  });

  it('shows the result long enough: a second press meant for the question does not close it', async () => {
    await arrive();
    press('import-accept');
    await vi.waitFor(() => expect(text()).toBe('Your progress is now in kenji.'));
    $('cancel-panel').click();
    expect(overlay()).toBe('hub-import');
    press('cancel-panel');
    expect(overlay()).toBe('');
  });

  it('says that the rest comes later when the hub did not get all of it', async () => {
    await arrive();
    hub.fail('save.put', 'offline', 9);
    press('import-accept');
    await vi.waitFor(() => expect(text()).toMatch(/^Your progress is added on this device\. The hub gets the rest the next time/));
    expect(document.activeElement).toBe($('cancel-panel'));
  });

  it('does not say that it was added here when this browser had no room for it', () => {
    const root = document.createElement('section');
    paintImportResult(root, { result: 'unkept', accountName: 'kenji' }, () => {});
    const said = root.querySelector('#notice-text').textContent;
    expect(said).toMatch(/not reached the hub yet, and this browser has no room for it.*ask again/);
    expect(said).not.toMatch(/on this device|Nothing has changed/);
  });
});
