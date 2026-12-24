// needs hub-sdk 0.17.0
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HUB_GAME_ID, RECORD_KEY, TRIAL_LAYOUT } from '../src/hub/config.js';
import { packGhost } from '../src/hub/ghost-pack.js';
import { importRecords, importSummary, mergeRecords, normalizeStoredRecords, recordsCloudBody } from '../src/hub/records.js';
import { SEEN_FLAGS, STORY_FLAGS } from '../src/story-flags.js';
import { createStory } from '../src/story.js';
import { browserStorage, createMockHub, fromPlaza, openGame } from './mock-visit.js';

// Progress made on this device before signing in: asked about once, added only after yes.

const trial = (time, extra = {}) => ({ time, length: 1200.5, car: 'apex', driver: 'sproto', layout: TRIAL_LAYOUT, ...extra });
const ghost = (seed) => packGhost(Array.from({ length: 6 }, (_, i) => [i * 0.5 + 0.1, i * (3 + seed), seed / 10, 0, 0]));
const deviceWith = (value) => browserStorage(new Map([[RECORD_KEY, JSON.stringify(value)]]));
const DEVICE = { trials: { track01: trial(61.5, { frames: ghost(1) }), track02: trial(70) }, story: { flags: ['visited_paddock', 'c1_done', 'won_track01', 'has_launch_coil'] } };

describe('adding the progress of this device to an account', () => {
  it('the question appears for a signed-in player, and yes brings times and story into the cloud', async () => {
    const hub = createMockHub({ player: { name: 'kenji' } });
    hub.player().save(HUB_GAME_ID, recordsCloudBody(normalizeStoredRecords({ trials: { track01: trial(65), track03: trial(80) } })));
    const storage = deviceWith(DEVICE);
    const before = storage.map.get(RECORD_KEY);
    const game = await fromPlaza(hub, { storage });
    assert.equal(game.records.get('track01').time, 65, 'nothing is added before the player says yes');

    const offer = await game.records.importOffer();
    assert.equal(offer.accountName, 'kenji');
    assert.deepEqual(offer.summary, ['2 best times', '2 story moments']);
    assert.equal(await offer.accept(), 'imported');

    const cloud = hub.player().save(HUB_GAME_ID).data;
    assert.deepEqual(Object.fromEntries(Object.entries(cloud.trials).map(([id, row]) => [id, row.t])), { track01: 61500, track02: 70000, track03: 80000 });
    assert.deepEqual(cloud.story, ['c1_done', 'has_launch_coil', 'visited_paddock', 'won_track01'], 'what was only seen goes along');
    assert.equal(game.records.get('track01').frames.length, 6, 'the ghost can be raced on this device');
    assert.equal(JSON.stringify(cloud).includes('frames'), false);
    assert.equal(storage.map.get(RECORD_KEY), before, "the device's own copy is untouched");
    assert.equal(await game.records.importOffer(), null);
    const again = openGame(game.page.reload(await hub.enter(HUB_GAME_ID)), { storage });
    await again.ready;
    assert.equal(await again.records.importOffer(), null);
  });

  it('"Not mine" adds nothing and is not asked again here, for this account', async () => {
    const hub = createMockHub();
    const storage = deviceWith(DEVICE);
    const game = await fromPlaza(hub, { storage });
    await (await game.records.importOffer()).decline();
    assert.equal(game.records.get('track01'), null);
    const again = openGame(game.page.reload(await hub.enter(HUB_GAME_ID)), { storage });
    await again.ready;
    assert.equal(await again.records.importOffer(), null);
    const calls = hub.calls('account.import_decide');
    assert.equal(calls.length, 0);
  });

  it('closing the question decides nothing', async () => {
    const hub = createMockHub();
    const storage = deviceWith(DEVICE);
    const game = await fromPlaza(hub, { storage });
    assert.ok(await game.records.importOffer());
    const again = openGame(game.page.reload(await hub.enter(HUB_GAME_ID)), { storage });
    await again.ready;
    assert.ok(await again.records.importOffer());
  });

  it('is asked although something is saved while the first sync is under way', async () => {
    const hub = createMockHub();
    const page = hub.page(HUB_GAME_ID, { hash: await hub.enter(HUB_GAME_ID) });
    // The delay of the game itself: the next sync by itself comes too late for the question.
    const game = openGame(page, { storage: deviceWith(DEVICE), pushDelayMs: 1500 });
    for (let i = 0; i < 1000 && game.records.sync() !== 'syncing'; i += 1) await Promise.resolve();
    assert.equal(game.records.sync(), 'syncing');
    game.records.grantStory('p1_done');
    await game.ready;
    const offer = await game.records.importOffer();
    assert.deepEqual(offer?.summary, ['2 best times', '2 story moments']);
    assert.deepEqual(hub.player().save(HUB_GAME_ID).data.story, ['p1_done']);
  });

  it('asks nobody without an account, without progress, on an old hub, or when the hub cannot be read', async () => {
    const storage = () => deviceWith(DEVICE);
    const offered = async (game) => { await game.ready; return game.records.importOffer(); };
    assert.equal(await offered(openGame(createMockHub().page(HUB_GAME_ID), { storage: storage() })), null, 'no session');
    assert.equal(await offered(await fromPlaza(createMockHub({ player: { guest: true } }), { storage: storage() })), null, 'a guest');
    assert.equal(await offered(await fromPlaza(createMockHub())), null, 'nothing on this device');
    assert.equal(await offered(await fromPlaza(createMockHub({ features: [] }), { storage: storage() })), null, 'an old hub');
    const hub = createMockHub();
    hub.fail('account.import_get', 'offline', 9);
    assert.equal(await offered(await fromPlaza(hub, { storage: storage() })), null, 'no answer');
  });

  it('a yes that did not reach the hub is finished on the next visit, without asking', async () => {
    const hub = createMockHub();
    const storage = deviceWith(DEVICE);
    const game = await fromPlaza(hub, { storage });
    const offer = await game.records.importOffer();
    hub.fail('account.import_decide', 'offline', 1);
    assert.equal(await offer.accept(), 'pending');
    const again = openGame(game.page.reload(await hub.enter(HUB_GAME_ID)), { storage });
    await again.ready;
    assert.equal(again.records.get('track02').time, 70);
    assert.equal(await again.records.importOffer(), null);
    assert.equal(hub.calls('account.import_decide').length, 2);
  });

  it('a yes that neither the hub nor this browser has room for is not called added, and is asked again', async () => {
    const hub = createMockHub();
    const storage = deviceWith(DEVICE);
    const write = storage.setItem;
    storage.setItem = (key, value) => {
      if (/@[^:]+$/.test(key)) throw new Error('QuotaExceededError');
      write(key, value);
    };
    const game = await fromPlaza(hub, { storage });
    const offer = await game.records.importOffer();
    hub.fail('save.put', 'offline', 1);
    assert.equal(await offer.accept(), 'unkept');
    const again = openGame(game.page.reload(await hub.enter(HUB_GAME_ID)), { storage });
    await again.ready;
    assert.deepEqual((await again.records.importOffer())?.summary, ['2 best times', '2 story moments']);
    // The page that is still open gets it through after all, and nobody is asked any more.
    await game.records.flush();
    assert.equal(game.records.sync(), 'synced');
    await again.records.flush();
    assert.equal(await again.records.importOffer(), null);
  });

  it('a ghost that does not fit in this browser stays out, and the times still go in', async () => {
    const hub = createMockHub();
    const storage = deviceWith(DEVICE);
    const write = storage.setItem;
    storage.setItem = (key, value) => {
      if (key.startsWith(`${RECORD_KEY}@`) && value.includes('"frames"')) throw new Error('QuotaExceededError');
      write(key, value);
    };
    const game = await fromPlaza(hub, { storage });
    assert.equal(await (await game.records.importOffer()).accept(), 'imported');
    const kept = JSON.parse([...storage.map].find(([key]) => /@[^:]+$/.test(key))[1]);
    assert.equal(kept.trials.track01.time, 61.5);
    assert.equal(kept.trials.track01.frames, undefined);
    assert.equal(game.records.takeStorageNotice(), null, 'the ghost is still on this device');
    assert.ok(JSON.parse(storage.map.get(RECORD_KEY)).trials.track01.frames);
  });

  it('a run that ends before the hub has answered changes nothing about that, and is told about its own ghost', async () => {
    const hub = createMockHub();
    const storage = deviceWith(DEVICE);
    const write = storage.setItem;
    storage.setItem = (key, value) => {
      if (key.startsWith(`${RECORD_KEY}@`) && value.includes('"frames"')) throw new Error('QuotaExceededError');
      write(key, value);
    };
    const game = await fromPlaza(hub, { storage });
    const yes = (await game.records.importOffer()).accept();
    game.records.commit('track05', trial(44, { frames: ghost(2) }));
    assert.equal(game.records.takeStorageNotice()?.kind, 'ghost');
    assert.equal(await yes, 'imported');
    const kept = JSON.parse([...storage.map].find(([key]) => /@[^:]+$/.test(key))[1]);
    assert.deepEqual(Object.entries(kept.trials).map(([id, row]) => [id, row.time, row.frames]).sort(), [['track01', 61.5, undefined], ['track02', 70, undefined], ['track05', 44, undefined]]);
    assert.equal(game.records.takeStorageNotice(), null, 'the ghosts of the import are still on this device');
    await game.records.flush();
    assert.deepEqual(Object.keys(hub.player().save(HUB_GAME_ID).data.trials).sort(), ['track01', 'track02', 'track05']);
  });

  it('after the import a ghost that does not fit is told about again', async () => {
    const hub = createMockHub();
    const storage = deviceWith(DEVICE);
    const game = await fromPlaza(hub, { storage });
    assert.equal(await (await game.records.importOffer()).accept(), 'imported');
    const write = storage.setItem;
    storage.setItem = (key, value) => {
      if (key.startsWith(`${RECORD_KEY}@`) && value.includes('track05') && value.includes(ghost(2))) throw new Error('QuotaExceededError');
      write(key, value);
    };
    game.records.commit('track05', trial(44, { frames: ghost(2) }));
    assert.equal(game.records.takeStorageNotice()?.kind, 'ghost');
    const kept = JSON.parse([...storage.map].find(([key]) => /@[^:]+$/.test(key))[1]);
    assert.ok(kept.trials.track01.frames, 'the ghosts that the import brought stay');
    assert.equal(kept.trials.track05.frames, undefined);
  });
});

// An account can take this device's progress once. The story and the record book here are the game's own.
describe('what is worth the one import of an account', () => {
  const field = ['sproto', 'pip', 'miso', 'rook'].map((driver, id) => ({ id, driver, s: 0 }));
  /** The game without an account on `storage`: its opening scene, and whatever `play` does. */
  function onThisDevice(storage, play = () => {}) {
    const records = openGame(createMockHub().page(HUB_GAME_ID), { storage }).records;
    const story = createStory({ has: (flag) => records.hasStory(flag), grant: (flags) => records.grantStory(flags) });
    story.commit(story.paddockPlan().cutscene);
    play(story, records);
    return records.story().flags;
  }
  /** Lines, a wall, the bridge, a hit from Miso and a trip off the road, on every sector for two laps. */
  function drive(story, trackId, mode = 'race') {
    story.beginRace({ mode, trackId, carId: 'apex', countdown: 3, ghost: mode === 'trial', actors: field });
    let elapsed = 0;
    const at = (more) => story.sync({
      mode, trackId, carId: 'apex', countdown: 0, dt: 1, elapsed: elapsed += 4, lap: 1, position: 2, racers: 4, sector: 0, along: 0, x: 0, s: 0,
      actors: field, notice: '', grade: '', ghostClose: mode === 'trial', ...more,
    });
    for (const lap of [1, 2]) for (let sector = 0; sector < 12; sector += 1) at({ lap, sector });
    at({ notice: 'DOOR HIT', sector: 11 });
    at({ bridge: 1 });
    at({ notice: 'BOX POP' });
    at({ offTrack: true, elapsed: elapsed += 20 });
  }
  const askedAbout = async (storage, hub = createMockHub()) => (await (await fromPlaza(hub, { storage })).records.importOffer())?.summary ?? null;

  it('not a page that was only opened', async () => {
    const storage = browserStorage();
    assert.deepEqual(onThisDevice(storage), ['c1_done', 'visited_paddock']);
    assert.equal(await askedAbout(storage), null);
  });

  it('not a drive on any circuit that was left again, and the account keeps its one import for later', async () => {
    const storage = browserStorage();
    const flags = onThisDevice(storage, (story) => {
      story.sawGarageNote(story.note('character', 'pip'));
      drive(story, 'track01', 'test');
      for (const trackId of ['track01', 'track02', 'track03']) { drive(story, trackId); drive(story, trackId, 'trial'); }
    });
    assert.ok(flags.length > 30, `the drives left ${flags.length} marks: ${flags}`);
    assert.ok(flags.includes('miso_exchange'), 'a hit counts as seen');
    const hub = createMockHub();
    assert.equal(await askedAbout(storage, hub), null);
    assert.deepEqual([...storage.map.keys()].filter((key) => /imported-by|not-mine/.test(key)), []);
    assert.equal(hub.calls('account.import_decide').length, 0);

    onThisDevice(storage, (story) => story.finishRace({ mode: 'race', trackId: 'track01', place: 1, actors: field }));
    assert.deepEqual(await askedAbout(storage, hub), ['3 story moments'], 'circuit 01, its part, and Miso beaten');
  });

  it('not a lost race behind everybody either', async () => {
    const storage = browserStorage();
    onThisDevice(storage, (story) => {
      drive(story, 'track01');
      story.finishRace({ mode: 'race', trackId: 'track01', place: 4, actors: field.map((actor) => ({ ...actor, place: actor.id || 4 })) });
    });
    assert.equal(await askedAbout(storage), null);
  });

  it('one real win, and everything that was seen before it goes along uncounted', async () => {
    const storage = browserStorage();
    const flags = onThisDevice(storage, (story) => {
      drive(story, 'track02');
      story.finishRace({ mode: 'race', trackId: 'track02', place: 1, actors: field });
    });
    const hub = createMockHub();
    const game = await fromPlaza(hub, { storage });
    const offer = await game.records.importOffer();
    assert.deepEqual(offer.summary, ['3 story moments']);
    assert.equal(await offer.accept(), 'imported');
    assert.deepEqual(hub.player().save(HUB_GAME_ID).data.story, flags);
  });

  it('one time-trial time', async () => {
    const storage = browserStorage();
    onThisDevice(storage, (story, records) => records.commit('track01', trial(61.5)));
    assert.deepEqual(await askedAbout(storage), ['1 best time']);
  });

  it('not a time on a layout that is on no screen any more', () => {
    const none = normalizeStoredRecords({});
    const old = normalizeStoredRecords({ trials: { track01: trial(50, { layout: 2 }) } });
    assert.equal(Object.keys(old.trials).length, 1);
    assert.equal(importRecords(old, none), null);
    const both = normalizeStoredRecords({ trials: { track01: trial(50, { layout: 2 }), track02: trial(70) } });
    assert.deepEqual(importSummary(both, none), ['1 best time']);
    assert.equal(Object.keys(importRecords(both, none).trials).length, 2, 'it goes along');
  });
});

// A small generator, so a failure can be run again from its number.
function random(seed) {
  let state = seed + 1;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function generated(next) {
  const pick = (list) => list[Math.floor(next() * list.length)];
  const trials = {};
  for (const id of ['track01', 'track01-crossings', 'track02-crossings', 'track03', 'track04', 'track09']) {
    if (next() < 0.45) continue;
    const row = trial(20 + Math.floor(next() * 40_000) / 1000 + (next() < 0.3 ? 0.0004 : 0), {
      length: pick([1200.5, 1200.5, 1311.25]), car: pick(['apex', 'needle', 'spacetime']), driver: pick(['sproto', 'rook']),
      layout: pick([TRIAL_LAYOUT, TRIAL_LAYOUT, TRIAL_LAYOUT, 2]),
    });
    if (next() < 0.5) row.frames = ghost(Math.floor(next() * 9));
    trials[id] = row;
  }
  const flags = STORY_FLAGS.filter(() => next() < 0.3);
  // What someone may have written into their own storage by hand.
  return { trials, story: { flags: [...flags, 'made_up_flag'] }, tickets: 999, relics: ['cones_tip'], unlock_all: true, items: ['marina_anchor'] };
}

describe('the import over many saves', () => {
  it('loses nothing of the account, takes the best of both, adds nothing else, and is done after one time', () => {
    let added = 0, none = 0;
    for (let seed = 0; seed < 3000; seed += 1) {
      const next = random(seed);
      const account = normalizeStoredRecords(generated(next));
      const device = normalizeStoredRecords(next() < 0.1 ? structuredClone(account) : generated(next));
      const merged = importRecords(device, account);
      const both = recordsCloudBody(mergeRecords(account, device));
      const had = recordsCloudBody(account);
      if (!merged) {
        none += 1;
        const current = ({ trials }) => Object.entries(trials).filter(([, row]) => row.lay === TRIAL_LAYOUT);
        const earned = ({ story = [] }) => story.filter((flag) => !SEEN_FLAGS.includes(flag));
        assert.deepEqual([current(both), earned(both)], [current(had), earned(had)], `seed ${seed}: something was there to add`);
        assert.deepEqual(importSummary(device, account), [], `seed ${seed}: the question would count something`);
        continue;
      }
      assert.ok(importSummary(device, account).length, `seed ${seed}: a question that names nothing`);
      added += 1;
      const body = recordsCloudBody(merged);
      assert.deepEqual(Object.keys(body).filter((key) => !['v', 'trials', 'story'].includes(key)), [], `seed ${seed}`);
      const offered = recordsCloudBody(device);
      const best = {};
      for (const side of [had, offered]) for (const [id, row] of Object.entries(side.trials)) {
        const slot = `${id.replace(/-m\d+$/, '')} ${row.len} ${row.lay}`;
        // An archived layout keeps one run for a circuit, whatever its length.
        const key = row.lay === 2 ? slot.replace(/ [\d.]+ /, ' ') : slot;
        best[key] = Math.min(best[key] ?? Infinity, row.t);
      }
      const got = {};
      for (const [id, row] of Object.entries(body.trials)) {
        const slot = `${id.replace(/-m\d+$/, '')} ${row.len} ${row.lay}`;
        got[row.lay === 2 ? slot.replace(/ [\d.]+ /, ' ') : slot] = row.t;
      }
      assert.deepEqual(got, best, `seed ${seed}: the times`);
      const flags = new Set(body.story ?? []);
      for (const flag of had.story ?? []) {
        // `repairStory` may take back the two flags that a fixed bug misbooked. Nothing else goes.
        if (!['beat_ghost_track03', 'has_loop_ghost_frame'].includes(flag)) assert.ok(flags.has(flag), `seed ${seed}: ${flag}`);
      }
      for (const flag of flags) assert.ok([...had.story ?? [], ...offered.story ?? []].includes(flag), `seed ${seed}: ${flag}`);
      assert.doesNotMatch(JSON.stringify(merged), /tickets|relics|unlock_all|items|made_up/, `seed ${seed}`);
      assert.equal(importRecords(device, merged), null, `seed ${seed}: a second time`);
      assert.ok(importSummary(device, account).every((line) => /^\d+ (best times?|story moments?)$/.test(line)), `seed ${seed}`);
    }
    assert.ok(added > 1000 && none > 100, `${added} added, ${none} with nothing to add`);
  });
});
