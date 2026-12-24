// @vitest-environment-options { "url": "http://127.0.0.1:5320/?perf=1&mute=1&quality=low&shadows=off" }
// needs hub-sdk 0.17.0
import { createHubSdk } from '@metaverse/hub-sdk/core';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { trialRecordId } from '../src/hub/config.js';
import { pageRecords } from '../src/hub/records.js';
import { stateHash } from '../src/sim/hash.js';
import { wearInPlaza } from '../tests/mock-visit.js';
import { $, answers, dismissStory, drawn, key, leaveRace, overlay, preparePage, startRace, step } from './page-stand-ins.js';

// Items from other games on the real page: chosen in the panel, seen on the player's own kart and
// nowhere else, and of no weight in the race.

const visit = vi.hoisted(() => ({ handle: null, api: null }));
vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));
vi.mock('../src/hub/boot.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, bootHub: () => (visit.handle ??= real.bootHub({ api: visit.api, starting: true })) };
});

let hub, pads = [];
const press = (id) => $(id).click();
const item = (slot, id = '') => document.querySelector(`[data-slot="${slot}"][data-item="${id}"]`);
const race = () => window.__sprotoRace.runner;
async function menu() {
  dismissStory();
  await answers();
  step(2);
}
async function wear(slot, id) {
  press('open-items');
  await answers();
  item(slot, id).click();
  await answers();
  press('items-close');
}
/** Every kart in the picture: `own` for the player's and the ghost's build, `groups` for what it wears. */
function karts() {
  const found = [];
  drawn.scene.traverse((object) => {
    if (!object.userData.car || !object.visible) return;
    const groups = [];
    object.traverse((part) => { if (part.name === 'hub-items') groups.push(part); });
    found.push({ kart: object, own: !!object.userData.player, groups });
  });
  return found;
}
/** Nothing is laid out here, and a garage without a size is not drawn. */
function openGarage() {
  for (const side of ['clientWidth', 'clientHeight']) Object.defineProperty($('hero-canvas'), side, { configurable: true, value: 600 });
  press('open-garage');
  step(2);
}
/** The same race each time, as tick to state: without this, each race draws from a new seed. */
function sameRace(mode) {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.4), states = new Map();
  startRace(mode);
  for (let i = 0; i < 420; i += 1) {
    step();
    states.set(race().world.state.tick, stateHash(race().world));
  }
  random.mockRestore();
  return states;
}

beforeAll(async () => {
  preparePage();
  localStorage.clear();
  navigator.getGamepads = () => pads;
  hub = createMockHub({ player: { name: 'kenji' } });
  for (const id of ['hpos_speed_trail', 'pet_scrapjaw', 'pet_kennel_pup', 'fighter_duelist_title']) hub.player().give(id);
  await wearInPlaza(hub, 'hub', 'title', 'fighter_duelist_title');
  await wearInPlaza(hub, 'sproto-racer', 'passenger', 'pet_scrapjaw');
  visit.api = createHubSdk(hub.page('sproto-racer', { hash: await hub.enter('sproto-racer') }).env);
  await import('../src/main.js');
  await menu();
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

describe('items on the page', () => {
  it('says the title next to the name of the player', async () => {
    expect($('hub-account').textContent).toMatch(/^kenji, Duelist · /);
  });

  it('opens from the main menu, loads, and takes a choice', async () => {
    expect($('open-items').hidden).toBe(false);
    press('open-items');
    expect(overlay()).toBe('items');
    expect($('overlay').classList.contains('timing')).toBe(true);
    expect($('panel-title').textContent).toMatch(/^Items/);
    await answers();
    expect(item('passenger', 'pet_scrapjaw').getAttribute('aria-pressed')).toBe('true');
    expect($('overlay').contains(document.activeElement)).toBe(true);
    expect($('overlay').textContent).toContain('Your title: Duelist. Titles are chosen in the plaza.');
    // Racing Stripes are for an online race, and this menu does not offer one.
    const toEarn = () => [...$('overlay').querySelectorAll('[data-key="earn"] b')].map((name) => name.textContent);
    expect(toEarn()).toEqual(['Marina Anchor']);
    $('race-online').hidden = false;
    visit.handle.link.emit();
    expect(toEarn()).toEqual(['Marina Anchor', 'Racing Stripes']);
    $('race-online').hidden = true;
    item('trail', 'hpos_speed_trail').click();
    expect(item('trail', 'hpos_speed_trail').getAttribute('aria-pressed')).toBe('true');
    await answers();
    expect(hub.calls('loadout.equip').length).toBeGreaterThan(0);
    expect(item('trail', 'hpos_speed_trail').getAttribute('aria-pressed')).toBe('true');
    key('Escape', document.activeElement);
    expect(overlay()).toBe('');
  });

  it('is on the kart in the garage', async () => {
    const inGarage = () => {
      openGarage();
      const parts = karts().flatMap((kart) => kart.groups).flatMap((group) => group.children.map((part) => part.name)).sort();
      document.querySelector('.garage-back').click();
      step(2);
      return parts;
    };
    expect(inGarage()).toEqual(['hpos_speed_trail', 'pet_scrapjaw']);
    await wear('trail');
    expect(inGarage()).toEqual(['pet_scrapjaw']);
    await wear('trail', 'hpos_speed_trail');
    expect(inGarage()).toEqual(['hpos_speed_trail', 'pet_scrapjaw']);
  });

  it('is there without the button on a hub from before the items', () => {
    const old = vi.spyOn(visit.api, 'supports').mockReturnValue(false);
    visit.handle.link.emit();
    expect($('open-items').hidden).toBe(true);
    old.mockRestore();
    visit.handle.link.emit();
    expect($('open-items').hidden).toBe(false);
  });

  it('works with a controller and nothing else', async () => {
    const tap = (...buttons) => {
      for (const on of [buttons, []]) {
        pads = [{ connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: on.includes(i), value: on.includes(i) ? 1 : 0 })) }];
        step();
      }
    };
    const at = () => document.activeElement;
    tap();
    $('open-items').focus();
    tap(0);
    await answers();
    expect(at().dataset).toMatchObject({ slot: 'trail', item: 'hpos_speed_trail' });
    // Nothing is laid out here, so the test says where the choices stand: the ones of a slot in a row.
    const rows = { trail: 100, passenger: 200 };
    for (const [slot, top] of Object.entries(rows)) {
      document.querySelectorAll(`[data-slot="${slot}"]`).forEach((el, i) => {
        el.getBoundingClientRect = () => ({ left: i * 140, right: i * 140 + 130, top, bottom: top + 48, width: 130, height: 48 });
      });
    }
    tap(14);
    expect(at()).toBe(item('trail'));
    tap(15);
    expect(at()).toBe(item('trail', 'hpos_speed_trail'));
    for (let i = 0; i < 12 && at() !== item('passenger', 'pet_kennel_pup'); i += 1) tap(13);
    expect(at()).toBe(item('passenger', 'pet_kennel_pup'));
    tap(0);
    expect(at().getAttribute('aria-pressed')).toBe('true');
    expect(item('passenger', 'pet_scrapjaw').getAttribute('aria-pressed')).toBe('false');
    await answers();
    expect(JSON.stringify(hub.calls('loadout.equip').at(-1))).toContain('"pet_kennel_pup"');
    for (let i = 0; i < 12 && at() !== $('items-close'); i += 1) tap(13);
    tap(0);
    expect(overlay()).toBe('');
    $('open-items').focus();
    tap(0);
    tap(1);
    expect(overlay()).toBe('');
    pads = [];
    step();
  });

  let withItems;
  it('is on the own kart in a race, and on no rival', () => {
    withItems = sameRace('race');
    const all = karts(), own = all.filter((kart) => kart.own);
    expect(all.length).toBeGreaterThan(2);
    expect(own.length).toBe(1);
    expect(own[0].groups.length).toBe(1);
    expect(own[0].groups[0].parent).toBe(own[0].kart.userData.body);
    expect(all.filter((kart) => !kart.own && kart.groups.length)).toEqual([]);
    const solid = new Set(own[0].kart.userData.solidMeshes);
    own[0].groups[0].traverse((part) => expect(solid.has(part)).toBe(false));
  });

  it('is a look: the race goes the same way without it', async () => {
    leaveRace();
    await menu();
    await wear('trail');
    await wear('passenger');
    const without = sameRace('race');
    expect(karts().flatMap((kart) => kart.groups)).toEqual([]);
    // A frame can hold two ticks, so the two runs are compared where both stopped.
    const both = [...without.keys()].filter((tick) => withItems.has(tick));
    expect(both.length).toBeGreaterThan(200);
    expect(both.filter((tick) => without.get(tick) !== withItems.get(tick))).toEqual([]);
    leaveRace();
    await menu();
  });

  it('stays on in Time Trial, and not on the ghost', async () => {
    await wear('passenger', 'pet_kennel_pup');
    const { track } = race().world, length = track.length;
    const frames = Array.from({ length: 40 }, (_, i) => [i / 10, i, 0, 0, 0, 0, 0]);
    pageRecords.commit(trialRecordId(track.id), { time: 60, length, car: 'apex', driver: 'sproto', frames });
    sameRace('trial');
    const all = karts();
    expect(all.length).toBe(2);
    expect(all.map((kart) => kart.groups.length).sort()).toEqual([0, 1]);
    const ghost = all.find((kart) => !kart.groups.length).kart;
    ghost.traverse((part) => { if (part.isMesh) expect(part.material.opacity).toBeCloseTo(0.28); });
    leaveRace();
    await menu();
  });

  it('stays off in Time Trial when it is more than a look', async () => {
    const real = visit.api.getInventory.bind(visit.api);
    const stronger = vi.spyOn(visit.api, 'getInventory').mockImplementation(async () => {
      const inventory = await real(), defs = new Map(inventory.defs), pup = defs.get('pet_kennel_pup');
      defs.set(pup.id, { ...pup, uses: { ...pup.uses, 'sproto-racer': { ...pup.uses['sproto-racer'], kind: 'perk' } } });
      return { ...inventory, defs };
    });
    press('open-items');
    await answers();
    press('items-close');
    const worn = {};
    for (const mode of ['trial', 'race']) {
      sameRace(mode);
      worn[mode] = karts().filter((kart) => kart.own && kart.groups.length).length;
      leaveRace();
      await menu();
    }
    expect(worn).toEqual({ trial: 0, race: 1 });
    stronger.mockRestore();
    press('open-items');
    await answers();
    press('items-close');
  });

  it('goes away with the account', async () => {
    expect($('open-items').hidden).toBe(false);
    openGarage();
    expect(karts().flatMap((kart) => kart.groups).length).toBe(1);
    visit.handle.link.clear('offline');
    visit.handle.link.emit();
    // The open garage follows.
    step(2);
    expect(karts().flatMap((kart) => kart.groups)).toEqual([]);
    document.querySelector('.garage-back').click();
    expect($('hub-account').textContent).not.toMatch(/Duelist/);
    press('open-items');
    expect($('items-signin').textContent).toBe('Sign in');
    press('items-close');
    sameRace('race');
    expect(karts().flatMap((kart) => kart.groups)).toEqual([]);
  });
});
