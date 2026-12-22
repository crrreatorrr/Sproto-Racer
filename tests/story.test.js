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
    const ticket = SECRET_VOLUMES.find((volume) => volume.id === 'faded_grid_ticket');
    const seen = planObserve(() => false, freshMemory(), {
      mode: 'trial', trackId: 'track01', sector: 11, lap: 3, along: ticket.along, x: ticket.x,
      position: 1, racers: 1, elapsed: 20, s: 10, countdown: 0, actors: [],
    });
    assert.ok(seen.flags.includes('found_faded_grid_ticket'));
    assert.equal(seen.flags.includes('has_launch_coil'), false);
    const sandbox = planObserve(() => false, freshMemory(), {
      mode: 'test', trackId: 'track01', sector: 11, lap: 3, along: ticket.along, x: ticket.x,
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

describe('the survey plate', () => {
  const course = CIRCUITS.find((item) => item.id === 'track02');
  const plates = SECRET_VOLUMES.filter((volume) => volume.flag === 'found_survey_plate');
  const near = (volume, x) => secretHere({
    mode: 'race', trackId: 'track02', sector: volume.sector, lap: 1, along: volume.along, x,
  });

  it('lies on the road edge, off the centre line (STORY-1)', () => {
    const track = createTrackCore(course);
    for (const volume of plates) {
      const section = track.sections[volume.sector];
      const edge = track.edgeAt(section.start + volume.along * (section.end - section.start), 1);
      assert.equal(near(volume, 0), null, `${volume.id} at the centre line`);
      assert.equal(near(volume, edge / 2), null, `${volume.id} half way to the edge`);
      assert.equal(near(volume, edge - 1.5)?.flag, 'found_survey_plate', `${volume.id} is reachable`);
    }
  });

  it('is missed by every rival over whole races (STORY-1)', () => {
    for (const seed of [1, 2, 3]) {
      const world = createSimWorld({
        course, seed, finishRule: 'all_racers',
        seats: Array.from({ length: 6 }, (_, i) => ({ kind: 'ai', gridIndex: i })),
      });
      const { sections, length } = world.track;
      for (let tick = 0; tick < 60 * 600 && !world.state.done; tick++) {
        world.step({});
        for (const { id, kart } of world.state.actors) {
          const at = ((kart.s % length) + length) % length;
          const sector = sections.findIndex((section) => at >= section.start && at < section.end);
          const { start, end } = sections[sector];
          const found = secretHere({
            mode: 'race', trackId: 'track02', sector, lap: 1, along: (at - start) / (end - start), x: kart.x,
          });
          assert.equal(found, null, `seed ${seed}, kart ${id} at x ${kart.x.toFixed(1)}`);
        }
      }
      assert.ok(world.state.done);
    }
  });
});

describe('the grid ticket and the freight tag', () => {
  // `rivalLaps`: the largest share of rival laps that may cross the spot. On the Loading Dock
  // straight a rival is sometimes pushed along the wall, so the ticket cannot be missed by all.
  for (const [id, rivalLaps] of [['faded_grid_ticket', 0.1], ['freight_tag', 0]]) {
    const volume = SECRET_VOLUMES.find((item) => item.id === id);
    const course = CIRCUITS.find((item) => item.id === volume.trackId);
    const near = (x, along = volume.along) => secretHere({
      mode: 'race', trackId: volume.trackId, sector: volume.sector, lap: volume.lapMin, along, x,
    });

    it(`${id} lies at the edge, off the centre line`, () => {
      const track = createTrackCore(course);
      const section = track.sections[volume.sector];
      const edge = track.edgeAt(section.start + volume.along * (section.end - section.start), -1);
      assert.equal(near(0), null, 'at the centre line');
      assert.equal(near(-edge / 2), null, 'half way to the edge');
      assert.equal(near(1.5 - edge)?.flag, volume.flag, 'reachable');
    });

    it(`${id} is off the lines rivals race`, () => {
      const crossed = new Set();
      let laps = 0;
      for (const seed of [1, 2, 3]) {
        const world = createSimWorld({
          course, seed, finishRule: 'all_racers',
          seats: Array.from({ length: 6 }, (_, i) => ({ kind: 'ai', gridIndex: i })),
        });
        const { sections, length } = world.track;
        const { start, end } = sections[volume.sector];
        for (let tick = 0; tick < 60 * 600 && !world.state.done; tick++) {
          world.step({});
          for (const { id: seat, kart } of world.state.actors) {
            const lap = Math.floor(kart.s / length), at = kart.s - lap * length;
            if (lap < 0 || lap > 2 || at < start || at >= end) continue;
            if (near(kart.x, (at - start) / (end - start))) crossed.add(`${seed}/${seat}/${lap}`);
          }
        }
        assert.ok(world.state.done);
        laps += world.state.actors.length * 3;
      }
      assert.ok(crossed.size <= laps * rivalLaps, `${crossed.size} of ${laps} rival laps crossed it`);
    });
  }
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

// The story was written for circuits 01–03. The later circuits must not book its flags or lines.
const LATER_CIRCUITS = CIRCUITS.map((course) => course.id).filter((id) => !['track01', 'track02', 'track03'].includes(id));
const TRACK03_LINES = /^(g4-|g-t03-|tt-t03)/;

describe('story flags per circuit', () => {
  it('knows the later circuits', () => {
    assert.deepEqual(LATER_CIRCUITS, ['track04', 'track05', 'track06', 'track07', 'track08', 'track09']);
  });

  it('does not book a ghost beaten on circuits 04–09 to circuit 03', () => {
    for (const trackId of LATER_CIRCUITS) {
      const plan = planFinish(() => false, { mode: 'trial', trackId, beat: true, ghost: true, actors: [] });
      assert.equal(plan.flags.some((flag) => flag.startsWith('beat_ghost_')), false, `${trackId}: ${plan.flags}`);
      assert.equal(plan.lines.some((entry) => TRACK03_LINES.test(entry.id)), false, `${trackId} spoke circuit-03 lines`);
    }
  });

  it('gives the Loop Ghost Frame only for the ghosts of circuits 01, 02 and 03', () => {
    const flags = book();
    for (const trackId of ['track01', 'track02', 'track06']) {
      flags.grant(planFinish(flags.has, { mode: 'trial', trackId, beat: true, ghost: true, actors: [] }).flags);
    }
    assert.equal(flags.has('beat_ghost_track03'), false);
    assert.equal(flags.has('has_loop_ghost_frame'), false);
    const third = planFinish(flags.has, { mode: 'trial', trackId: 'track03', beat: true, ghost: true, actors: [] });
    assert.ok(third.flags.includes('beat_ghost_track03'));
    assert.ok(third.flags.includes('has_loop_ghost_frame'));
    assert.ok(third.lines.some((entry) => entry.id === 'g4-g'));
  });

  it('does not set the circuit-03 grid flag or say its lines on circuits 04–09', () => {
    for (const trackId of LATER_CIRCUITS) {
      const race = planStart(() => false, { mode: 'race', trackId, carId: 'apex', actors: field });
      assert.equal(race.flags.some((flag) => flag.startsWith('grid_track')), false, `${trackId}: ${race.flags}`);
      assert.equal(race.lines.some((entry) => TRACK03_LINES.test(entry.id)), false, `${trackId} race spoke circuit-03 lines`);
      const trial = planStart(() => false, { mode: 'trial', trackId, ghost: false, actors: [] });
      assert.equal(trial.lines.some((entry) => TRACK03_LINES.test(entry.id)), false, `${trackId} trial spoke circuit-03 lines`);
    }
    const yard = planStart(() => false, { mode: 'race', trackId: 'track03', carId: 'apex', actors: field });
    assert.ok(yard.flags.includes('grid_track03'));
  });
});

describe('story save repair', () => {
  const memoryStorage = () => {
    const memory = new Map();
    return {
      keys: () => [...memory.keys()],
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => memory.set(key, value),
      removeItem: (key) => memory.delete(key),
    };
  };
  const trial = { time: 300, length: 6500, car: 'apex', driver: 'sproto', layout: 3 };
  const misbooked = ['ghost_seen', 'beat_ghost_track01', 'beat_ghost_track02', 'beat_ghost_track03', 'has_loop_ghost_frame'];

  it('drops a circuit-03 ghost flag, and the frame it gave, when circuit 03 has no time trial', () => {
    const saved = normalizeRecords({
      trials: { 'track01-crossings': trial, 'track02-crossings': trial, track05: trial },
      story: { flags: misbooked },
    });
    assert.deepEqual(saved.story.flags, ['beat_ghost_track01', 'beat_ghost_track02', 'ghost_seen']);
  });

  it('keeps them when circuit 03 has a time trial', () => {
    const saved = normalizeRecords({
      trials: { 'track01-crossings': trial, 'track02-crossings': trial, 'track03-crossings': trial },
      story: { flags: misbooked },
    });
    assert.deepEqual(saved.story.flags, [...misbooked].sort());
  });

  it('does not take the flags back from a cloud copy that still has them', () => {
    const local = normalizeRecords({ trials: { track05: trial }, story: { flags: ['ghost_seen'] } });
    const cloud = recordsFromCloud({ v: 1, trials: {}, story: misbooked });
    assert.deepEqual(mergeRecords(local, cloud).story.flags, ['beat_ghost_track01', 'beat_ghost_track02', 'ghost_seen']);
    // Once circuit 03 has a time, a real ghost win there is kept.
    const raced = mergeRecords(normalizeRecords({ trials: { 'track03-crossings': trial } }), cloud);
    assert.ok(raced.story.flags.includes('beat_ghost_track03'));
  });

  it('repairs a save already on this browser when the record book opens it', () => {
    const storage = memoryStorage();
    storage.setItem('sproto.racer.progress', JSON.stringify({ trials: { track05: trial }, story: { flags: misbooked } }));
    const records = createRecordBook({ storage });
    assert.equal(records.hasStory('beat_ghost_track03'), false);
    assert.equal(records.hasStory('has_loop_ghost_frame'), false);
    assert.ok(records.hasStory('beat_ghost_track01'));
    assert.equal(records.cloudBody().story.includes('beat_ghost_track03'), false);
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
