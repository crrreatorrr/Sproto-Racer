import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RECORD_KEY, TRIAL_LAYOUT } from '../src/hub/config.js';
import {
  acceptTrial, createRecordBook, mergeRecords, normalizeStoredRecords, noteTrial, recordsCloudBody,
  recordsFromCloud,
} from '../src/hub/records.js';

// HUB-1: the cloud's copy of a run, rounded to a millisecond, must not erase its ghost.
// HUB-9: a record set at another circuit length must not block this build's record.

const ID = 'track01-crossings';
const LENGTH = 6616.871749590647;
const ghost = (x = 0) => [[0.1, 0, x, 0, 0, 0, 0], [0.2, 1, x, 0, 0, 0, 0]];
const trial = (time, extra = {}) => ({ time, length: LENGTH, car: 'apex', driver: 'sproto', layout: TRIAL_LAYOUT, ...extra });
const book = (trials) => normalizeStoredRecords({ trials });
const one = (row) => book({ [ID]: row });

function memory() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    keys: () => [...map.keys()],
  };
}

function hub(data = null) {
  const cloud = { data, version: data ? 1 : 0, writes: 0 };
  const read = () => ({ data: cloud.data, updatedAt: 1, version: cloud.version ? `v${cloud.version}` : '' });
  const api = {
    loadSave: async () => read(),
    writeSave: async (body) => {
      cloud.data = JSON.parse(JSON.stringify(body));
      cloud.version += 1;
      cloud.writes += 1;
      return read();
    },
  };
  return { cloud, link: { bankable: true, playerId: 'player-a', api, noteSessionError() {} } };
}

async function visit(storage, link) {
  const records = createRecordBook({ storage, pushDelayMs: 1 });
  await records.follow(link);
  return records;
}

describe('a ghost and its rounded cloud copy (HUB-1)', () => {
  // 294.35000000000014 is a real finish: 60 Hz steps drift, and the cloud's 294.35 looks faster.
  for (const time of [402.48333, 294.35000000000014, 402.48366, 61.0005, 61.0015, 15.5]) {
    it(`keeps the ghost of ${time} s after a sync and a reload, and does not write again`, async () => {
      const storage = memory();
      const { cloud, link } = hub();
      const first = await visit(storage, link);
      noteTrial(first, ID, null, trial(time, { frames: ghost() }));
      await first.flush();
      assert.equal(cloud.writes, 1);
      for (let n = 0; n < 3; n += 1) {
        const again = await visit(storage, link);
        assert.equal(again.get(ID).time, time);
        assert.deepEqual(again.get(ID).frames, ghost());
      }
      assert.equal(cloud.writes, 1);
    });
  }

  it('lets a run that is faster by a millisecond win without a ghost', () => {
    const local = one(trial(402.48333, { frames: ghost() }));
    for (const time of [402.482, 402.48233]) {
      const won = mergeRecords(local, one(trial(time))).trials[ID];
      assert.equal(won.time, time);
      assert.equal(won.frames, undefined);
    }
  });

  it('a new run in the same millisecond adds its ghost to a rounded cloud time', async () => {
    const { cloud, link } = hub(recordsCloudBody(one(trial(402.483))));
    const records = await visit(memory(), link);
    const best = noteTrial(records, ID, records.get(ID), trial(402.48333, { frames: ghost() }));
    assert.equal(best.time, 402.48333);
    assert.deepEqual(best.frames, ghost());
    await records.flush();
    assert.equal(cloud.writes, 0);
  });

  it('does not write a run that ties and is worse by the order', () => {
    const records = createRecordBook({ storage: memory() });
    const best = noteTrial(records, ID, null, trial(402.48333, { frames: ghost() }));
    let commits = 0;
    const tee = { get: (id) => records.get(id), commit: (...args) => { commits += 1; return records.commit(...args); } };
    assert.equal(noteTrial(tee, ID, best, trial(402.483)), best);
    assert.equal(noteTrial(tee, ID, best, trial(402.4834, { frames: ghost(1) })), best);
    assert.equal(noteTrial(tee, ID, best, trial(402.48333, { frames: ghost() })), best);
    assert.equal(commits, 0);
    assert.equal(noteTrial(tee, ID, best, trial(402.4832, { frames: ghost(1) })).time, 402.4832);
    assert.equal(commits, 1);
  });

  it('moves an old ghost key in when the device copy has the rounded time without a ghost', () => {
    const storage = memory();
    const legacy = `sproto.${ID}.ghost.v1`;
    storage.setItem(RECORD_KEY, JSON.stringify({ trials: { [ID]: trial(402.483) } }));
    storage.setItem(legacy, JSON.stringify(trial(402.48333, { frames: ghost() })));
    createRecordBook({ storage });
    assert.equal(storage.getItem(legacy), null);
    assert.deepEqual(createRecordBook({ storage }).get(ID).frames, ghost());
  });
});

describe('the merge is a total order', () => {
  it('is commutative, associative and idempotent over times, ghosts, cars and lengths', () => {
    const times = [402.48333, 294.35000000000014, 402.483, 402.4834, 402.4825, 402.4835, 402.482, 294.35, 294.3495, 294.3505, 61.0005, 61.0015];
    const values = [];
    for (const time of times) {
      for (const extra of [{}, { frames: ghost() }, { frames: ghost(1) }, { car: 'needle' }, { car: 'needle', frames: ghost() }, { length: 6620 }, { length: 6620, frames: ghost() }]) {
        values.push(one(trial(time, extra)));
      }
      values.push(recordsFromCloud(recordsCloudBody(one(trial(time)))));
    }
    values.push(book({}));
    // A seeded walk, so a failure repeats.
    let seed = 7;
    const pick = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return values[(seed >>> 8) % values.length];
    };
    for (const a of values) {
      assert.deepEqual(mergeRecords(a, a), a);
      for (const b of values) assert.deepEqual(mergeRecords(a, b), mergeRecords(b, a));
    }
    for (let n = 0; n < 20000; n += 1) {
      const [a, b, c, d] = [pick(), pick(), pick(), pick()];
      const left = mergeRecords(mergeRecords(mergeRecords(a, b), c), d);
      assert.deepEqual(mergeRecords(a, mergeRecords(b, mergeRecords(c, d))), left);
      assert.deepEqual(mergeRecords(mergeRecords(d, b), mergeRecords(c, a)), left);
      assert.deepEqual(mergeRecords(left, b), left);
      assert.deepEqual(normalizeStoredRecords(left), left);
    }
  });
});

describe('a record at another circuit length (HUB-9)', () => {
  const other = { v: 1, trials: { [ID]: { t: 100000, len: 6620, car: 'apex', driver: 'sproto', lay: TRIAL_LAYOUT } } };

  it('does not block a slower run on this circuit, on this visit or the next', async () => {
    const storage = memory();
    const { cloud, link } = hub(other);
    const records = await visit(storage, link);
    assert.equal(acceptTrial(records.get(ID, LENGTH), LENGTH), null);
    const best = noteTrial(records, ID, null, trial(140, { frames: ghost() }));
    assert.equal(best.time, 140);
    assert.equal(noteTrial(records, ID, best, trial(150)), best);
    assert.equal(noteTrial(records, ID, best, trial(130, { frames: ghost(1) })).time, 130);
    await records.flush();

    const again = await visit(storage, link);
    assert.equal(again.get(ID, LENGTH).time, 130);
    assert.deepEqual(again.get(ID, LENGTH).frames, ghost(1));
    assert.equal(cloud.writes, 1);
    // The other build still finds its own record in the circuit's slot.
    assert.deepEqual(cloud.data.trials[ID], other.trials[ID]);
    assert.equal(again.get(ID, 6620).time, 100);
    // Another device on this build gets the time too.
    assert.equal((await visit(memory(), link)).get(ID, LENGTH).time, 130);
  });

  it('keeps both records when this build becomes the faster one', async () => {
    const { cloud, link } = hub(other);
    const records = await visit(memory(), link);
    noteTrial(records, ID, null, trial(90));
    await records.flush();
    assert.equal(cloud.data.trials[ID].t, 90000);
    assert.equal(cloud.data.trials[`${ID}-m6620000`].t, 100000);
    assert.equal(records.get(ID, 6620).time, 100);
  });

  it('keeps an old ghost key set at another length', () => {
    const storage = memory();
    storage.setItem(RECORD_KEY, JSON.stringify({ trials: { [ID]: trial(100, { length: 6620 }) } }));
    storage.setItem(`sproto.${ID}.ghost.v1`, JSON.stringify(trial(120, { frames: ghost() })));
    const records = createRecordBook({ storage });
    assert.deepEqual(records.get(ID, LENGTH).frames, ghost());
    assert.equal(records.get(ID, 6620).time, 100);
  });

  it('drops the ghost, not the time, when a second record does not fit', () => {
    const storage = memory();
    const big = Array.from({ length: 900 }, (_, i) => [i + 1, i * 7, (i * 37) % 11, 0, 0, 0, 0]);
    const set = storage.setItem;
    storage.setItem = (key, value) => {
      if (value.length > 1000) throw new Error('quota');
      set(key, value);
    };
    storage.setItem(RECORD_KEY, JSON.stringify({ trials: { [ID]: trial(100, { length: 6620 }) } }));
    const records = createRecordBook({ storage });
    assert.equal(noteTrial(records, ID, null, trial(1000, { frames: big })).time, 1000);
    assert.equal(createRecordBook({ storage }).get(ID, LENGTH).time, 1000);
    assert.equal(records.takeStorageNotice().kind, 'ghost');
  });
});
