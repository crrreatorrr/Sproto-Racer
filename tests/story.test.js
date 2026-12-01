import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CIRCUITS } from '../src/sim/track-core.js';
import { createTrackCore } from '../src/sim/track-core.js';
import { createSimWorld } from '../src/sim/world.js';
import { createRecordBook, mergeRecords, normalizeRecords, recordsFromCloud } from '../src/hub/records.js';
import { STORY_CAR_ID } from '../src/story-flags.js';
import { carById } from '../src/roster.js';
import { createStory } from '../src/story.js';
import {
  SECRET_VOLUMES, createRadio, everySpokenLine, freshMemory, officialLaps, planFinish,
  planObserve, planPaddock, planStart, secretHere,
} from '../src/dialogue.js';

const BANNED = /egregore|maker|printer|robot|upstairs|shadow sproto|client upstairs/i;

function book(flags = []) {
  const have = new Set(flags);
  return {
    has: (flag) => have.has(flag),
    grant(next) { for (const flag of next || []) have.add(flag); },
    all: () => [...have],
  };
}

const field = [
  { id: 0, driver: 'sproto' },
  { id: 1, driver: 'pip' },
  { id: 2, driver: 'miso' },
  { id: 3, driver: 'rook' },
  { id: 4, driver: 'sproto' },
  { id: 5, driver: 'pip' },
];

describe('story radio', () => {
  it('queues one line at a time and skips the one on screen', () => {
    const radio = createRadio({ dwell: 10, gap: 0 });
    radio.push([
      { id: 'a', speaker: 'Nobu', text: 'One.' },
      { id: 'b', speaker: 'High Sproto', text: 'Two.' },
    ]);
    assert.equal(radio.tick(0).text, 'One.');
    assert.equal(radio.tick(1).text, 'One.');
    assert.equal(radio.skip().text, 'Two.');
    radio.hold(5);
    assert.equal(radio.tick(1), null);
  });

  it('does not say a banned name', () => {
    for (const text of everySpokenLine()) assert.equal(BANNED.test(text), false, text);
  });

  it('keeps the player voice as High Sproto when the face is cosmetic', () => {
    const lines = planStart(() => false, {
      mode: 'race', trackId: 'track01', carId: 'apex', driverId: 'pip', actors: field,
    }).lines;
    assert.ok(lines.some((entry) => entry.speaker === 'High Sproto'));
    assert.equal(lines.some((entry) => entry.speaker === 'Pip' && entry.text.includes('robot')), false);
  });
});

describe('campaign grants', () => {
  it('gives the Launch Coil only for first place in a Quick Race', () => {
    const win = planFinish(() => false, { mode: 'race', trackId: 'track01', place: 1, actors: field });
    assert.ok(win.flags.includes('has_launch_coil'));
    assert.ok(win.flags.includes('c2_done'));
    assert.match(win.flashes[0], /reset/);
    const trial = planFinish(() => false, { mode: 'trial', trackId: 'track01', place: 1, beat: true, ghost: true, actors: [] });
    assert.equal(trial.flags.includes('has_launch_coil'), false);
    const test = planFinish(() => false, { mode: 'test', trackId: 'track01', place: 1, actors: field });
    assert.deepEqual(test.flags, []);
    const loss = planFinish(() => false, { mode: 'race', trackId: 'track01', place: 4, actors: field });
    assert.equal(loss.flags.includes('has_launch_coil'), false);
    assert.ok(loss.flags.includes('c2_done'));
    assert.match(loss.lines.map((entry) => entry.text).join(' '), /FIELD RESET|ALMOST IN THE BOOK/);
  });

  it('uses the partial coupling line until the other two parts exist', () => {
    const partial = planFinish(() => false, { mode: 'race', trackId: 'track03', place: 1, actors: field });
    assert.ok(partial.flags.includes('has_yard_coupling'));
    assert.equal(partial.flags.includes('rook_awake'), false);
    assert.match(partial.flashes[0], /other parts/);
    const full = planFinish(
      (flag) => flag === 'has_launch_coil' || flag === 'has_ridge_chronometer',
      { mode: 'race', trackId: 'track03', place: 1, actors: field },
    );
    assert.ok(full.flags.includes('rook_awake'));
    assert.match(full.flashes[0], /no longer owns the car/);
  });

  it('lets a time trial find a secret and not a clock part', () => {
    const seen = planObserve(() => false, freshMemory(), {
      mode: 'trial', trackId: 'track01', sector: 11, lap: 3, along: 0.84, x: -8,
      position: 1, racers: 1, elapsed: 20, s: 10, countdown: 0, actors: [],
    });
    assert.ok(seen.flags.includes('found_faded_grid_ticket'));
    assert.equal(seen.flags.includes('has_launch_coil'), false);
    const sandbox = planObserve(() => false, freshMemory(), {
      mode: 'test', trackId: 'track01', sector: 11, lap: 3, along: 0.84, x: -8,
      position: 1, racers: 1, elapsed: 4, s: 1, countdown: 0, actors: [],
    });
    assert.deepEqual(sandbox.flags, []);
  });

  it('assembles the car in the paddock once all three parts are held', () => {
    const has = (flag) => ['has_launch_coil', 'has_ridge_chronometer', 'has_yard_coupling', 'c1_done'].includes(flag);
    const plan = planPaddock(has);
    assert.equal(plan.cutscene, 'c9');
    assert.equal(officialLaps(has, 'race', STORY_CAR_ID), 3);
    const after = (flag) => has(flag) || flag === 'p1_done' || flag === 'assembled_spacetime_car';
    assert.equal(officialLaps(after, 'race', STORY_CAR_ID), 4);
    assert.equal(officialLaps(after, 'race', 'apex'), 3);
    assert.equal(officialLaps(after, 'test', STORY_CAR_ID), 3);
  });

  it('wakes Rook on the next grid after the coil, and still speaks as High Sproto', () => {
    const plan = planStart((flag) => flag === 'has_launch_coil', {
      mode: 'race', trackId: 'track02', carId: 'apex', driverId: 'rook', actors: field,
    });
    assert.ok(plan.flags.includes('rook_stirs'));
    assert.equal(plan.lines[0].speaker, 'Rook');
    assert.ok(plan.lines.some((entry) => entry.speaker === 'High Sproto'));
  });

  it('places each secret on a real sector of its circuit', () => {
    for (const volume of SECRET_VOLUMES) {
      const course = CIRCUITS.find((item) => item.id === volume.trackId);
      const track = createTrackCore(course);
      const section = track.sections[volume.sector];
      assert.ok(section, volume.id);
      assert.ok(section.end > section.start, volume.id);
      const hit = secretHere({
        mode: 'race', trackId: volume.trackId, sector: volume.sector, lap: volume.lapMin,
        along: volume.along, x: volume.x,
      });
      assert.equal(hit.flag, volume.flag);
    }
    assert.equal(carById(STORY_CAR_ID).name, 'Space-Time Car');
    assert.equal(carById(STORY_CAR_ID).role, 'Leaves the official clock');
  });
});

describe('story records', () => {
  it('keeps flags beside trials and unions them in the cloud', () => {
    const memory = new Map();
    const storage = {
      keys: () => [...memory.keys()],
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => memory.set(key, value),
      removeItem: (key) => memory.delete(key),
    };
    const records = createRecordBook({ storage });
    records.grantStory(['has_launch_coil', 'not-a-flag']);
    assert.deepEqual(records.story().flags, ['has_launch_coil']);
    const cloud = records.cloudBody();
    assert.equal(JSON.stringify(cloud).includes('frames'), false);
    const restored = recordsFromCloud(cloud);
    assert.ok(restored.story.flags.includes('has_launch_coil'));
    const merged = mergeRecords(restored, normalizeRecords({ story: { flags: ['has_ridge_chronometer', 'has_launch_coil'] } }));
    assert.deepEqual(merged.story.flags, ['has_launch_coil', 'has_ridge_chronometer']);
  });
});

describe('fourth lap', () => {
  it('stays on three laps until a story race asks for four', () => {
    const world = createSimWorld({ courseId: 'track01', seed: 1, mode: 'race' });
    assert.equal(world.state.laps, 3);
    world.setRaceLaps(4);
    world.reset({ mode: 'race', seed: 1 });
    assert.equal(world.state.laps, 4);
    const ordinary = createSimWorld({ courseId: 'track01', seed: 2, mode: 'race' });
    assert.equal(ordinary.state.laps, 3);
  });
});

describe('story controller', () => {
  it('shows the countdown without dropping the grid line', () => {
    const owned = book();
    const story = createStory(owned);
    story.beginRace({
      mode: 'race', trackId: 'track01', carId: 'apex', driverId: 'sproto', countdown: 3, actors: field,
    });
    const during = story.frame({
      mode: 'race', trackId: 'track01', carId: 'apex', countdown: 2.2, lap: 1, sector: 0,
      position: 6, racers: 6, elapsed: 0, dt: 0.1, actors: field, s: 0, x: 0, along: 0,
    });
    assert.equal(during.speaker, 'Pacekeeper');
    assert.match(during.text, /TWO|THREE/);
    story.frame({
      mode: 'race', trackId: 'track01', carId: 'apex', countdown: 0, lap: 1, sector: 0,
      position: 6, racers: 6, elapsed: 0.1, dt: 0.8, actors: field, s: 1, x: 0, along: 0,
    });
    const after = story.frame({
      mode: 'race', trackId: 'track01', carId: 'apex', countdown: 0, lap: 1, sector: 0,
      position: 6, racers: 6, elapsed: 1, dt: 0.1, actors: field, s: 2, x: 0, along: 0,
    });
    assert.equal(after.speaker, 'Pacekeeper');
    assert.match(after.text, /TEST TRACK/);
  });
});
