// @vitest-environment-options { "url": "http://127.0.0.1:5320/?perf=1&mute=1&quality=low&shadows=off" }
import { beginHubVisit, createHubSdk } from '@metaverse/hub-sdk/core';
import { createMockHub, mockArrival } from '@metaverse/hub-sdk/mock';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORD_KEY, TRIAL_LAYOUT } from '../src/hub/config.js';
import { createMatchHost } from '../src/net/match-host.js';
import { makeMatchLabel } from '../src/net/protocol.js';
import { $, answers, dismissStory, drawn, frames, key, later, leavePage, leaveRace, overlay, preparePage, startRace, step } from './page-stand-ins.js';

// Friends and party trips on the real page: when the title waits, what covers what, and the card.
// What the page and the hub say to each other is in tests/party.test.js.

const GAME = 'sproto-racer';
const visit = vi.hoisted(() => ({ handle: null, api: null, start: null, hub: null, line: null }));
vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));
vi.mock('../src/hub/visit.js', () => ({ get hubVisit() { return visit.start; } }));
vi.mock('../src/hub/boot.js', async (importOriginal) => {
  const real = await importOriginal();
  const { createRecordBook } = await import('../src/hub/records.js');
  return { ...real, bootHub: () => (visit.handle ??= real.bootHub({ api: visit.api, records: createRecordBook(), starting: visit.start.kind !== 'none', force: true })) };
});
vi.mock('../src/net/transport.js', async (importOriginal) => ({
  ...await importOriginal(),
  async realtimeForHub(hub) { return visit.line = visit.hub.realtime.connect({ userId: hub.link.playerId, username: hub.link.profile.name }); },
}));

let page = null, beats = [], gate = null, pads = [], titleFocus = null;
navigator.getGamepads = () => pads;
const screenShown = () => (overlay() === 'online' ? document.querySelector('.online-screen').dataset.screen : overlay());
const card = () => ($('trip-text').hidden ? null : $('trip-text').textContent);
const press = (id) => { later(); $(id).click(); };
/** A finger or the mouse. A press by key or by script has no `detail`. */
const tap = (target) => target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
async function run(frames = 25) {
  for (let i = 0; i < frames; i += 1) { visit.hub.realtime.tick(); step(); await answers(1); }
}
// A page that is left no longer hears the window. Here the window outlives it.
let heard = [];
const listen = window.addEventListener.bind(window);
window.addEventListener = (type, run, options) => { heard.push([type, run, options]); listen(type, run, options); };
/** Loads the game at `at`, a page of the mock hub. `held`: the answer to party.arrival waits for the function this returns. */
async function load(hub, at, { held = false } = {}) {
  for (const [type, run, options] of heard.splice(0)) window.removeEventListener(type, run, options);
  vi.resetModules();
  frames.length = 0;
  drawn.scene = null;
  beats = [];
  preparePage();
  // The SDK's heartbeat: the test says when 45 seconds have gone by.
  const real = setTimeout;
  vi.stubGlobal('setTimeout', (run, ms, ...args) => (ms >= 30_000 ? beats.push(run) && 0 : real(run, ms, ...args)));
  page = at;
  Object.assign(visit, { hub, handle: null, line: null, start: beginHubVisit(GAME, page.visit) });
  visit.api = createHubSdk(page.env);
  let open;
  gate = held ? new Promise((done) => { open = done; }) : null;
  const { rpc } = visit.api;
  visit.api.rpc = async (id, body) => {
    if (id === 'party.arrival') await gate;
    return rpc(id, body);
  };
  await import('../src/main.js');
  dismissStory();
  $('setup-race').focus();
  titleFocus = document.activeElement;
  await visit.handle.ready;
  await run(5);
  return async () => { open(); await run(); };
}
const heartbeat = async () => { for (const beat of beats.splice(0)) beat(); await run(); };

/** The hub's race room, on the mock's realtime server. */
function withRoom(hub) {
  hub.realtime.registerMatch('sproto_racer', {
    init(params) {
      const state = { all: new Map(), d: null };
      state.host = createMatchHost({
        courseId: params.courseId ?? 'track02', laps: 1, seatCount: 3, minPlayers: 1, allowLateJoin: false, seed: 5, startDelayTicks: 6, awayTicks: 1e9,
        send: (user, op, data) => state.all.has(user) && state.d?.broadcast(op, data, [state.all.get(user)]),
      });
      return { state, label: makeMatchLabel({ open: false, players: 1 }) };
    },
    join(state, [who], d) { state.d = d; state.all.set(who.userId, who); state.host.join(who.userId, { name: who.username }); },
    leave(state, [who]) { state.all.delete(who.userId); state.host.leave(who.userId); },
    loop(state, messages) {
      for (const { sender, opCode, data } of messages) state.host.receive(sender.userId, opCode, data);
      state.host.tick();
    },
  });
  return hub;
}
/** A best time from before the sign-in: the hub's import question is about it. */
const played = () => localStorage.setItem(RECORD_KEY, JSON.stringify({
  trials: { track04: { time: 61.5, length: 1200.5, car: 'apex', driver: 'sproto', layout: TRIAL_LAYOUT } }, story: { flags: ['visited_paddock', 'c1_done'] },
}));
async function onTrip(state = 'ready', options) {
  const trip = await mockArrival({ game: GAME, size: 2, state });
  withRoom(trip.hub);
  return { ...trip, release: await load(trip.hub, trip.page, options) };
}
/** On the page alone, with a friend in the party. `travel()`: the party goes to NOBU, and this page hears of it. */
async function withFriend() {
  const { hub } = await mockArrival({ game: GAME, size: 2, state: 'solo' });
  await hub.plaza('player-1').rpc('party.travel', { cancel: true });
  await load(hub, hub.page(GAME, { hash: await hub.enter(GAME, { player: 'player-2', confirm: true }), device: 'player-2' }));
  const travel = async (game = 'nobu') => { await hub.plaza('player-1').rpc('party.travel', { game }); await heartbeat(); };
  const seat = async () => (await hub.plaza('player-1').rpc('party.get')).party.travel.seats.find((one) => one.userId === 'player-2').state;
  return { hub, travel, seat };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  pads = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(leavePage);

describe('the title while the hub is asked for the party', () => {
  it('takes no key, tap or button of the controller, and gets its focus back', async () => {
    const release = await onTripless({ held: true });
    expect($('lobby').inert).toBe(true);
    const seen = titleFocus;
    // A browser takes the focus out of what is inert.
    seen.blur();
    for (const code of ['Enter', 'ArrowDown', 'Escape']) key(code, window);
    pads = [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0, value: i === 0 ? 1 : 0 })), axes: [0, 0, 0, 0], mapping: 'standard' }];
    step(2);
    expect([overlay(), $('lobby').dataset.view, document.activeElement === document.body]).toEqual(['', 'main', true]);
    pads = [];
    await release();
    expect([$('lobby').inert, overlay()]).toEqual([false, '']);
    expect(document.activeElement).toBe(seen);
    key('ArrowDown', window);
    expect(document.activeElement).not.toBe(seen);
  });

  it('waits no longer than a moment for a hub that is slow', async () => {
    await onTripless({ held: true });
    later(1000);
    step();
    expect($('lobby').inert).toBe(true);
    later(600);
    step();
    expect($('lobby').inert).toBe(false);
  });

  it('is never held without parties on the hub, for a guest or on a page opened directly', async () => {
    const off = createMockHub({ features: ['identity.v1', 'items.v1'] });
    const guest = createMockHub({ player: { guest: true } });
    const direct = createMockHub();
    for (const [hub, hash] of [[off, await off.enter(GAME)], [guest, await guest.enter(GAME)], [direct, '']]) {
      const held = vi.spyOn(HTMLElement.prototype, 'inert', 'set');
      await load(hub, hub.page(GAME, { hash }), { held: true });
      await run();
      expect(held.mock.calls.filter(([on]) => on)).toEqual([]);
      held.mockRestore();
      expect([$('lobby').inert, overlay(), card()]).toEqual([false, '', null]);
      expect(document.documentElement.style.getPropertyValue('--trip')).toMatch(/^(0px)?$/);
    }
  });
  async function onTripless(options) {
    const hub = createMockHub();
    return load(hub, hub.page(GAME, { hash: await hub.enter(GAME) }), options);
  }
});

describe('the way into the party’s race', () => {
  it('goes from the waiting line to the lobby of the room', async () => {
    const release = (await onTrip('ready', { held: true })).release;
    expect(overlay()).toBe('');
    await release();
    expect([overlay(), screenShown(), $('panel-title').textContent]).toEqual(['online', 'lobby', 'Your party///']);
    expect($('lobby').inert).toBe(true);
    expect(card()).toBe(null);
  });

  it('a press that was meant for the title does not end the waiting, and Play alone does', async () => {
    const { hub } = await onTrip('wait');
    expect([screenShown(), $('panel-title').textContent]).toEqual(['party', 'Your party races here///']);
    const alone = document.querySelector('[data-act="cancel"]');
    expect([alone.textContent, document.activeElement]).toEqual(['Play alone', alone]);
    tap(alone);
    key('Escape', window);
    expect(screenShown()).toBe('party');
    later();
    tap(alone);
    await run(5);
    expect([overlay(), $('lobby').inert]).toEqual(['', false]);
    expect(hub.calls('party.stay')).toHaveLength(1);
  });

  it('is asked for again by a page that is loaded again while it waits, whatever room the tab was in before', async () => {
    const place = { matchId: 'an-earlier-race', code: null, kind: 'quick', inRace: true, at: Date.now() };
    sessionStorage.setItem('sproto.online.room', JSON.stringify(place));
    const trip = await onTrip('wait');
    expect(screenShown()).toBe('party');
    const asked = trip.hub.calls('party.arrival').length;
    await load(trip.hub, trip.page.reload());
    await run();
    expect(visit.start.kind).toBe('resume');
    expect(trip.hub.calls('party.arrival').length).toBeGreaterThan(asked);
    expect(document.querySelector('.online-screen')?.dataset.screen).toMatch(/^(party|lobby)$/);
    expect($('panel-title').textContent).toMatch(/^Your party/);
  });

  it('closes the garage, which stood over the menu', async () => {
    const { release } = await onTrip('wait', { held: true });
    later(1600);
    step();
    press('open-garage');
    expect($('lobby').classList.contains('garage-open')).toBe(true);
    await release();
    expect([$('lobby').classList.contains('garage-open'), screenShown()]).toEqual([false, 'party']);
  });

  it('comes before what the hub has to ask, and that comes after it', async () => {
    played();
    const { release } = await onTrip('wait', { held: true });
    await run();
    expect(overlay()).toBe('');
    await release();
    expect(screenShown()).toBe('party');
    later();
    tap(document.querySelector('[data-act="cancel"]'));
    await run(5);
    expect(overlay()).toBe('hub-import');
  });

  it('gives the reason in its own words, then the title', async () => {
    await onTrip('ended');
    expect([screenShown(), $('panel-title').textContent]).toEqual(['blocked', 'The race of your party is over///']);
    later();
    document.querySelector('[data-act="close"]').click();
    step(2);
    expect(overlay()).toBe('');
  });

  it('asks a player who is in a race already, at the next pause', async () => {
    const { release } = await onTrip('ready', { held: true });
    later(1600);
    step();
    startRace();
    await release();
    expect([$('game').hidden, card()]).toEqual([false, null]);
    key('Escape', window);
    step(2);
    expect([overlay(), card()]).toEqual(['pause', 'Your party races here now. This race ends if you go.']);
    expect($('trip-go').textContent).toBe('Join them');
    press('trip-go');
    await run();
    expect([$('game').hidden, screenShown(), card()]).toEqual([true, 'lobby', null]);
  });
});

describe('the card when the party goes somewhere else', () => {
  it('stands beside the menu without the focus, and the keys reach it after everything else', async () => {
    const { travel } = await withFriend();
    const focus = document.activeElement;
    Object.defineProperty($('trip-card'), 'offsetHeight', { value: 57, configurable: true });
    await travel();
    expect(card()).toBe('Your party is going to NOBU: Saviour Dog.');
    expect(document.activeElement).toBe(focus);
    expect($('trip-text').closest('[role="status"]')).not.toBe(null);
    expect(document.documentElement.style.getPropertyValue('--trip')).toBe('57px');
    [...$('lobby').querySelectorAll('button:not(:disabled)')].filter((button) => button.getClientRects().length).at(-1).focus();
    key('ArrowDown', window);
    expect(document.activeElement).toBe($('trip-go'));
    key('ArrowDown', window);
    expect(document.activeElement).toBe($('trip-stay'));
    key('ArrowDown', window);
    expect($('lobby').contains(document.activeElement)).toBe(true);
  });

  it('Stay here closes it for good and tells the hub, by a press on the controller too', async () => {
    const { travel, seat } = await withFriend();
    await travel();
    later();
    $('trip-stay').focus();
    pads = [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0, value: i === 0 ? 1 : 0 })), axes: [0, 0, 0, 0], mapping: 'standard' }];
    step(2);
    pads = [];
    await run(5);
    expect([card(), await seat()]).toEqual([null, 'declined']);
    expect(document.documentElement.style.getPropertyValue('--trip')).toBe('0px');
    expect($('lobby').contains(document.activeElement)).toBe(true);
    await heartbeat();
    expect(card()).toBe(null);
  });

  it('Go saves and leaves for the hub', async () => {
    const { hub, travel, seat } = await withFriend();
    await travel();
    visit.handle.records.grantStory('p1_done');
    const saved = hub.calls('save.put').length;
    press('trip-go');
    await run(5);
    expect(page.left()).toMatch(/#from=sproto-racer/);
    expect(hub.calls('save.put').length).toBeGreaterThan(saved);
    expect(card()).toBe(null);
    expect(await seat()).toBe('held');
  });

  it('never shows in a race or on a timed run, and waits for the pause', async () => {
    for (const mode of ['race', 'trial']) {
      const { travel } = await withFriend();
      startRace(mode);
      await travel();
      step(30);
      expect([$('game').hidden, card()], mode).toEqual([false, null]);
      key('Escape', window);
      step(2);
      expect([overlay(), card()], mode).toEqual(['pause', 'Your party is going to NOBU: Saviour Dog. This race ends if you go.']);
      expect($('overlay').contains(document.activeElement), mode).toBe(true);
      // Tab goes round through the panel and the card.
      $('trip-stay').focus();
      key('Tab', $('trip-stay'));
      expect($('overlay').contains(document.activeElement), mode).toBe(true);
      key('Escape', window);
      step(2);
      expect([overlay(), card()], mode).toEqual(['', null]);
      leaveRace();
      step(2);
      expect(card(), mode).toBe('Your party is going to NOBU: Saviour Dog.');
    }
  });

  it('shows on the results, and in the lobby of the party’s own race', async () => {
    const { travel } = await withFriend();
    startRace('trial');
    await travel();
    const { state } = window.__sprotoRace.runner.world;
    state.elapsed = 61.5;
    state.done = true;
    step(3);
    expect([overlay(), card()]).toEqual(['finish', 'Your party is going to NOBU: Saviour Dog.']);
    expect($('overlay').contains(document.activeElement)).toBe(true);
    press('back-home');
    dismissStory();

    const { hub } = await onTrip('ready');
    expect([screenShown(), card()]).toEqual(['lobby', null]);
    await hub.plaza('player-1').rpc('party.travel', { game: 'nobu' });
    await heartbeat();
    expect([screenShown(), card()]).toEqual(['lobby', 'Your party is going to NOBU: Saviour Dog.']);
  });

  it('takes no tap that was meant for what it has just pushed aside', async () => {
    const { travel, seat } = await withFriend();
    await travel();
    tap($('trip-stay'));
    tap($('setup-race'));
    expect([card() !== null, $('lobby').dataset.view, overlay()]).toEqual([true, 'main', '']);
    later(600);
    tap($('trip-stay'));
    await run(3);
    expect([card(), await seat()]).toEqual([null, 'declined']);
  });

  it('keeps out of the garage and of the panels that open by themselves', async () => {
    const { travel } = await withFriend();
    press('open-garage');
    await travel();
    expect(card()).toBe(null);
    document.querySelector('.garage-back').click();
    step(2);
    expect(card()).not.toBe(null);

    played();
    const later = await withFriend();
    expect(overlay()).toBe('hub-import');
    await later.travel();
    expect(card()).toBe(null);
    press('import-later');
    step(2);
    expect([overlay(), card()]).toEqual(['', 'Your party is going to NOBU: Saviour Dog.']);
  });
});
