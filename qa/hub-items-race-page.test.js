// @vitest-environment-options { "url": "http://127.0.0.1:5320/?mute=1&quality=high&shadows=on" }
// needs hub-sdk 0.17.0
import { createHubSdk } from '@metaverse/hub-sdk/core';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { wearInPlaza } from '../tests/mock-visit.js';
import { answers, dismissStory, drawn, leaveRace, preparePage, startRace, step } from './page-stand-ins.js';

// What the player sees of an item during a drive: that it moves with the kart and has a shadow.
// qa/kart-items.test.js looks at the models alone.

const visit = vi.hoisted(() => ({ handle: null, api: null }));
const poses = vi.hoisted(() => []);
vi.mock('../src/kart-items.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, animateKartItems: (kart, k, ...rest) => {
    if (kart.userData.hubItems) poses.push({ bank: k.roadBank, roll: k.roll });
    return real.animateKartItems(kart, k, ...rest);
  } };
});
vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));
vi.mock('../src/hub/boot.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, bootHub: () => (visit.handle ??= real.bootHub({ api: visit.api, starting: true })) };
});

const reduced = { matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
const part = (name) => {
  let found = null;
  drawn.scene.traverse((object) => { if (object.isMesh && object.name === name) found = object; });
  return found;
};
/** One frame at a time: how high the pet sits, relative to the kart. */
const heights = (frames) => new Set(Array.from({ length: frames }, () => { step(); return part('pet_kennel_pup').position.y.toFixed(4); }));
const drive = (on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'ArrowUp', key: 'ArrowUp', bubbles: true }));

beforeAll(async () => {
  preparePage();
  localStorage.clear();
  const real = window.matchMedia.bind(window);
  vi.stubGlobal('matchMedia', (query) => (query.includes('reduced-motion') ? reduced : real(query)));
  const hub = createMockHub({ player: { name: 'kenji' } });
  for (const [slot, id] of [['trail', 'hpos_speed_trail'], ['passenger', 'pet_kennel_pup']]) {
    hub.player().give(id);
    await wearInPlaza(hub, 'sproto-racer', slot, id);
  }
  visit.api = createHubSdk(hub.page('sproto-racer', { hash: await hub.enter('sproto-racer') }).env);
  await import('../src/main.js');
  dismissStory();
  await answers();
  step(2);
});
afterAll(() => vi.unstubAllGlobals());

it('shows the trail at speed and moves the pet, which has a shadow', () => {
  startRace();
  step(1);
  expect(part('hpos_speed_trail').visible).toBe(false);
  drive(true);
  poses.length = 0;
  step(500);
  // The trail lies on the road, which is not always tilted like the kart.
  expect(poses.length).toBeGreaterThan(400);
  expect(poses.every(({ bank }) => Number.isFinite(bank))).toBe(true);
  expect(poses.some(({ bank, roll }) => Math.abs(bank - roll) > .01)).toBe(true);
  expect(part('hpos_speed_trail').visible).toBe(true);
  expect(part('hpos_speed_trail').castShadow).toBe(false);
  expect(part('pet_kennel_pup').castShadow).toBe(true);
  expect(heights(30).size).toBeGreaterThan(5);
  reduced.matches = true;
  step(2);
  expect(heights(30).size).toBe(1);
  drive(false);
  leaveRace();
});
