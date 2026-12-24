import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RECORD_KEY, TRIAL_LAYOUT, trialRecordId } from '../src/hub/config.js';
import { packGhost, unpackGhost } from '../src/hub/ghost-pack.js';
import { cloudBytes, createRecordBook, noteTrial, SAVE_MAX_BYTES, STORAGE_NOTICES } from '../src/hub/records.js';
import { createSession } from '../src/session.js';
import { CIRCUITS, createTrackCore } from '../src/sim/track-core.js';
import { createGameplayCore } from '../src/sim/gameplay-core.js';

// RACE-003: a full set of ghosts must fit this browser's storage, a ghost that does not fit must
// not take its time with it, and the player is told once.

const CAP = 2_000_000;
const TEN_MINUTES = 6300; // frames: one each 0.095 s
const NINE = Array.from({ length: 9 }, (_, i) => trialRecordId(`track0${i + 1}`));

/** localStorage in memory with a quota in characters (keys + values), like a browser's. */
function cappedStorage(cap = Infinity) {
  const map = new Map();
  let failures = 0;
  const size = () => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    map,
    size,
    get failures() { return failures; },
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem(key, value) {
      const text = String(value);
      const old = map.get(key);
      const next = size() - (old === undefined ? 0 : key.length + old.length) + key.length + text.length;
      if (next > cap) {
        failures += 1;
        const error = new Error('quota');
        error.name = 'QuotaExceededError';
        throw error;
      }
      map.set(key, text);
    },
    removeItem: (key) => { map.delete(key); },
    keys: () => [...map.keys()],
  };
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * A ghost shaped like `src/session.js` records one: fields rounded to 0.001, a sample about
 * every 0.1 s. The path is noisier than a real run (real ghosts pack to about 9.3 characters a
 * frame, this one to about 11.7), so the size check has headroom.
 */
function ghostFrames(n, seed) {
  const rand = rng(seed);
  const frames = [];
  let t = 0, s = 0, x = 0, y = 0, heading = 0, speed = 30, curve = 0, rescues = 0, flying = 0;
  for (let i = 0; i < n; i += 1) {
    const dt = rand() < 0.1 ? 0.1166 : 0.1;
    t += dt;
    speed = Math.max(5, Math.min(80, speed + (rand() - 0.5) * 6));
    curve = Math.max(-0.08, Math.min(0.08, curve + (rand() - 0.5) * 0.02));
    heading += curve * speed * dt;
    s += speed * dt;
    x += Math.cos(heading) * speed * dt + (rand() - 0.5) * 0.05;
    y += Math.sin(heading) * speed * dt + (rand() - 0.5) * 0.05;
    if (rand() < 0.002) rescues += 1;
    if (rand() < 0.003) flying ^= 1;
    const yaw = heading + (rand() - 0.5) * 0.2;
    frames.push([r3(t), r3(s), r3(x), r3(y), r3(Math.atan2(Math.sin(yaw), Math.cos(yaw))), rescues, flying]);
  }
  return frames;
}

/** What a JSON save gives back (it writes -0 as 0). The packed form gives back the same. */
const json = (value) => JSON.parse(JSON.stringify(value));

/** Two ghost poses agree when every field is the same number (0 and -0 alike). */
function assertSamePose(actual, expected) {
  if (!expected || !actual) return assert.equal(actual, expected);
  assert.deepEqual(Object.keys(actual), Object.keys(expected));
  for (const key of Object.keys(expected)) assert.ok(actual[key] === expected[key], `${key}: ${actual[key]} vs ${expected[key]}`);
}

const run = (time, frames, extra = {}) => ({ time, length: 6000, car: 'apex', driver: 'sproto', frames, ...extra });

describe('ghost storage (RACE-003)', () => {
  it('nine 10-minute records fit under 2 M characters, ghosts and all, and reload whole', (t) => {
    const storage = cappedStorage(CAP);
    const book = createRecordBook({ storage });
    const ghosts = NINE.map((_, i) => ghostFrames(TEN_MINUTES, i + 1));
    NINE.forEach((id, i) => noteTrial(book, id, null, run(600 + i, ghosts[i])));
    book.grantStory('visited_paddock');
    t.diagnostic(`nine records: ${storage.size()} chars in ${storage.map.size} key(s)`);

    assert.equal(storage.failures, 0);
    assert.ok(storage.size() < CAP);
    assert.deepEqual([...storage.map.keys()], [RECORD_KEY]);
    assert.equal(book.takeStorageNotice(), null);

    const again = createRecordBook({ storage });
    NINE.forEach((id, i) => {
      assert.equal(again.get(id).time, 600 + i);
      assert.deepEqual(again.get(id).frames, json(ghosts[i]));
    });
    assert.ok(again.hasStory('visited_paddock'));
    // The cloud body stays frame-free and small.
    const body = again.cloudBody();
    assert.equal(JSON.stringify(body).includes('frames'), false);
    assert.ok(cloudBytes(body) < SAVE_MAX_BYTES);
  });

  it('a signed-in copy of the same nine records fits beside the device copy', async (t) => {
    const storage = cappedStorage(CAP);
    const device = createRecordBook({ storage });
    NINE.forEach((id, i) => noteTrial(device, id, null, run(600 + i, ghostFrames(TEN_MINUTES, i + 1))));
    let cloud = null;
    const api = {
      loadSave: async () => ({ data: cloud, updatedAt: cloud ? 1 : 0 }),
      writeSave: async (data) => { cloud = data; return { data, updatedAt: 2 }; },
    };
    const account = createRecordBook({ storage, pushDelayMs: 1 });
    await account.follow({ bankable: true, playerId: 'player-a', api });
    NINE.forEach((id, i) => noteTrial(account, id, null, run(500 + i, ghostFrames(TEN_MINUTES, i + 11))));
    await account.flush();
    t.diagnostic(`device + account copies: ${storage.size()} chars`);
    assert.equal(storage.failures, 0);
    assert.ok(storage.size() < CAP);
    assert.equal(JSON.stringify(cloud).includes('frames'), false);
    assert.equal(cloud.trials[NINE[0]].t, 500000);
  });

  it('a ghost that does not fit keeps its time after a reload, and the player is told once', () => {
    const storage = cappedStorage(20_000);
    const book = createRecordBook({ storage });
    const id = trialRecordId('track01');
    const best = noteTrial(book, id, null, run(300, ghostFrames(3052, 3)));
    assert.equal(best.time, 300);
    assert.ok(storage.failures > 0);

    const reloaded = createRecordBook({ storage });
    assert.equal(reloaded.get(id).time, 300);
    assert.equal(reloaded.get(id).frames, undefined);

    assert.deepEqual(book.takeStorageNotice(), {
      kind: 'ghost',
      text: 'Ghost not saved: this browser’s storage is full. Your time is kept.',
    });
    assert.equal(book.takeStorageNotice(), null);
    assert.equal(book.keeps(), true, 'only the ghost is missing');
    // Later saves on this page leave that ghost out, so they still fit, and say nothing new.
    book.grantStory('visited_paddock');
    noteTrial(book, id, book.get(id), run(299, ghostFrames(3052, 4)));
    assert.equal(createRecordBook({ storage }).get(id).time, 299);
    assert.ok(createRecordBook({ storage }).hasStory('visited_paddock'));
    assert.equal(book.takeStorageNotice(), null);
  });

  it('says so when not even the time fits', () => {
    const storage = cappedStorage(100);
    const book = createRecordBook({ storage });
    const id = trialRecordId('track02');
    assert.equal(noteTrial(book, id, null, run(300, ghostFrames(500, 5))).time, 300);
    assert.equal(createRecordBook({ storage }).get(id), null);
    assert.equal(book.keeps(), false);
    assert.deepEqual(book.takeStorageNotice(), {
      kind: 'full',
      text: 'Progress not saved: this browser’s storage is full. When you are signed in, your account keeps what you do.',
    });
    assert.equal(book.takeStorageNotice(), null);
  });

  it('knows a storage that is full to the last characters from one that stores nothing', async () => {
    // What a player has after some races, in a browser that has room for three characters more.
    const earlier = cappedStorage();
    noteTrial(createRecordBook({ storage: earlier }), trialRecordId('track01'), null, run(300));
    const nearlyFull = () => {
      const storage = cappedStorage(earlier.size() + 3);
      for (const [key, value] of earlier.map) storage.map.set(key, value);
      return storage;
    };
    const book = createRecordBook({ storage: nearlyFull() });
    assert.deepEqual([book.keeps(), book.full()], [false, true], 'said before anything is lost');
    assert.equal(book.takeStorageNotice(), null, 'nothing is lost yet');
    noteTrial(book, trialRecordId('track02'), null, run(310));
    assert.deepEqual([book.keeps(), book.full()], [false, true]);
    assert.deepEqual(book.takeStorageNotice(), { kind: 'full', text: STORAGE_NOTICES.full });
    assert.match(STORAGE_NOTICES.full, /this browser’s storage is full/);

    // The same when somebody else has filled it, and nothing of the game is there yet.
    const others = cappedStorage(20);
    others.map.set('another-game', 'x'.repeat(8));
    const first = createRecordBook({ storage: others });
    assert.deepEqual([first.keeps(), first.full()], [false, true]);
    noteTrial(first, trialRecordId('track01'), null, run(300));
    assert.equal(first.takeStorageNotice().kind, 'full');

    // Signed in, when the hub did not get it either.
    let refuse = true;
    const api = {
      loadSave: async () => ({ data: null, updatedAt: 0 }),
      writeSave: async (data) => { if (refuse) throw Object.assign(new Error('offline'), { code: 'offline' }); return { data, updatedAt: 2 }; },
    };
    const account = createRecordBook({ storage: nearlyFull(), pushDelayMs: 1 });
    try {
      await account.follow({ bankable: true, playerId: 'player-a', api });
      noteTrial(account, trialRecordId('track02'), null, run(310));
      await account.flush();
      assert.deepEqual(account.takeStorageNotice(), { kind: 'hub', text: 'Progress not saved: the hub did not get it, and this browser’s storage is full.' });
    } finally {
      // Otherwise the store tries again until the process is stopped, also when a check fails.
      refuse = false;
      await account.flush();
    }

    // One with room again after all.
    const roomy = nearlyFull(), write = roomy.setItem;
    roomy.setItem = () => { throw new Error('quota'); };
    const again = createRecordBook({ storage: roomy });
    roomy.setItem = write;
    noteTrial(again, trialRecordId('track01'), again.get(trialRecordId('track01')), run(299));
    assert.deepEqual([again.keeps(), again.full()], [true, false]);

    // One that stores nothing is not full.
    const none = createRecordBook({ storage: cappedStorage(0) });
    noteTrial(none, trialRecordId('track01'), null, run(300));
    assert.deepEqual([none.keeps(), none.full(), none.takeStorageNotice().kind], [false, false, 'blocked']);
  });

  it('knows from the start when a browser stores nothing, and again when it stores after all', () => {
    const storage = cappedStorage(0);
    const book = createRecordBook({ storage });
    assert.equal(book.keeps(), false);
    assert.equal(book.takeStorageNotice(), null, 'nothing is lost yet');
    book.grantStory('visited_paddock');
    assert.equal(book.takeStorageNotice().text, STORAGE_NOTICES.blocked);
    assert.match(STORAGE_NOTICES.blocked, /this browser does not keep progress/);

    const roomy = cappedStorage();
    const later = createRecordBook({ storage: roomy });
    assert.equal(later.keeps(), true);
    assert.deepEqual(roomy.keys(), [], 'the try leaves nothing behind');
    const write = roomy.setItem;
    roomy.setItem = () => { throw new Error('quota'); };
    later.grantStory('visited_paddock');
    assert.equal(later.keeps(), false);
    roomy.setItem = write;
    later.grantStory('c1_done');
    assert.equal(later.keeps(), true);
    assert.deepEqual(createRecordBook({ storage: roomy }).story().flags, ['c1_done', 'visited_paddock']);
    assert.equal(later.takeStorageNotice(), null, 'nothing was lost in the end');
    // Told again when it happens again.
    roomy.setItem = () => { throw new Error('quota'); };
    later.grantStory('c2_done');
    assert.equal(later.takeStorageNotice().kind, 'full');
  });

  it('says that the ghost is missing, not the progress, when only a later write gets through', () => {
    const storage = cappedStorage();
    const book = createRecordBook({ storage });
    const write = storage.setItem;
    storage.setItem = () => { throw new Error('quota'); };
    noteTrial(book, trialRecordId('track01'), null, run(300, ghostFrames(50, 5)));
    storage.setItem = write;
    book.grantStory('visited_paddock');
    const kept = createRecordBook({ storage }).get(trialRecordId('track01'));
    assert.deepEqual([kept.time, kept.frames], [300, undefined]);
    assert.deepEqual(book.takeStorageNotice(), { kind: 'ghost', text: STORAGE_NOTICES.ghost });
    assert.equal(book.takeStorageNotice(), null);
  });

  it('says the same without any storage as with one that refuses, and promises nothing for what is lost', () => {
    for (const storage of [null, cappedStorage(0)]) {
      const book = createRecordBook({ storage });
      assert.equal(book.keeps(), false);
      noteTrial(book, trialRecordId('track01'), null, run(300, ghostFrames(50, 5)));
      assert.equal(book.get(trialRecordId('track01')).time, 300, 'as long as the page is open');
      assert.deepEqual(book.takeStorageNotice(), { kind: 'blocked', text: STORAGE_NOTICES.blocked });
      assert.equal(book.takeStorageNotice(), null);
    }
    // Going to sign in leaves the page, so "your account keeps it" would not come true.
    for (const kind of ['full', 'blocked']) assert.doesNotMatch(STORAGE_NOTICES[kind], /keeps it|save (it|your progress)/);
  });

  it('signed in, a browser that stores nothing is a problem only when the hub did not get it either', async () => {
    let refuse = false;
    const api = {
      loadSave: async () => ({ data: null, updatedAt: 0 }),
      writeSave: async (data) => { if (refuse) throw Object.assign(new Error('offline'), { code: 'offline' }); return { data, updatedAt: 2 }; },
    };
    const book = createRecordBook({ storage: cappedStorage(0), pushDelayMs: 1 });
    await book.follow({ bankable: true, playerId: 'player-a', api });
    noteTrial(book, trialRecordId('track01'), null, run(300, ghostFrames(50, 5)));
    await book.flush();
    assert.equal(book.sync(), 'synced');
    // No account keeps a ghost.
    assert.deepEqual(book.takeStorageNotice(), { kind: 'ghostOnly', text: 'Ghost not saved: this browser does not keep it. Your time is kept.' });
    noteTrial(book, trialRecordId('track03'), null, run(300, ghostFrames(50, 6)));
    assert.equal(book.takeStorageNotice(), null, 'once a visit');
    refuse = true;
    noteTrial(book, trialRecordId('track02'), null, run(300, ghostFrames(50, 5)));
    await book.flush();
    assert.equal(book.unsaved(), true);
    assert.deepEqual(book.takeStorageNotice(), { kind: 'hub', text: STORAGE_NOTICES.hub });
    assert.equal(book.takeStorageNotice(), null);
    // Otherwise the store tries again until the process is stopped.
    refuse = false;
    await book.flush();
    assert.equal(book.unsaved(), false);
  });

  it('no longer writes the per-circuit ghost key, and moves an old one into the progress copy', () => {
    const storage = cappedStorage();
    const legacy = 'sproto.track05.ghost.v1';
    const old = run(410, [[0.1, 1, 2, 3, 0.5], [0.2, 4, 5, 6, 0.6]], { layout: TRIAL_LAYOUT });
    storage.setItem(legacy, JSON.stringify(old));
    // A ghost from before Sky Lanes (no layout) is not a current record: it is left alone.
    storage.setItem('sproto.track06.ghost.v1', JSON.stringify(run(300, [[0.1, 1, 2, 3, 0.5], [0.2, 4, 5, 6, 0.6]])));
    const book = createRecordBook({ storage });
    assert.equal(storage.getItem(legacy), null);
    assert.notEqual(storage.getItem('sproto.track06.ghost.v1'), null);
    assert.deepEqual(book.get('track05').frames, old.frames);

    noteTrial(book, 'track07', null, run(400, ghostFrames(50, 6)));
    assert.deepEqual(storage.keys().filter((key) => key.endsWith('.ghost.v1')), ['sproto.track06.ghost.v1']);
    const reloaded = createRecordBook({ storage });
    assert.deepEqual(reloaded.get('track05').frames, old.frames);
    assert.equal(reloaded.get('track07').frames.length, 50);
  });

  it('keeps an old ghost key when the progress copy cannot take it', () => {
    const legacy = 'sproto.track05.ghost.v1';
    const text = JSON.stringify(run(410, ghostFrames(400, 8), { layout: TRIAL_LAYOUT }));
    const storage = cappedStorage(legacy.length + text.length + 50);
    storage.setItem(legacy, text);
    const book = createRecordBook({ storage });
    assert.equal(storage.getItem(legacy), text);
    assert.equal(book.get('track05').frames.length, 400);
    assert.equal(book.takeStorageNotice(), null);
  });

  it('loads a save written before packing, then packs it on the next write', () => {
    const storage = cappedStorage();
    const frames = [[0, 0, 0, 0, 0, 0, 0], [1, 10, 5, 0, 0.5, 0, 1], [2, 20, 10, 0, 1, 0, 1]];
    const slot = trialRecordId('track01');
    storage.setItem(RECORD_KEY, JSON.stringify({ trials: { [slot]: { ...run(2, frames), length: 100, layout: TRIAL_LAYOUT } } }));
    const book = createRecordBook({ storage });
    assert.deepEqual(book.get(slot).frames, frames);
    assert.equal(createSession({ id: 'track01', length: 100 }, {}, {}, book).hasGhostFrames, true);
    book.grantStory('visited_paddock');
    assert.equal(typeof JSON.parse(storage.getItem(RECORD_KEY)).trials[slot].frames, 'string');
    assert.deepEqual(createRecordBook({ storage }).get(slot).frames, frames);
  });
});

describe('packed ghost format', () => {
  it('gives back a ghost recorded by the game exactly, so it replays the same poses', () => {
    // One real Time Trial lap set on circuit 02, driven by the rivals' autopilot.
    const track = createTrackCore(CIRCUITS[1]);
    const play = createGameplayCore(track);
    const brain = createGameplayCore(track);
    const fx = { reset() {}, tone() {} };
    const storage = cappedStorage();
    const book = createRecordBook({ storage });
    let raw = null;
    const tee = {
      get: (id) => book.get(id),
      commit: (id, r) => {
        raw = { ...r, frames: r.frames.map((f) => [...f]), layout: TRIAL_LAYOUT };
        return book.commit(id, r);
      },
    };
    const session = createSession(track, play, fx, tee);
    let notes = null;
    const drive = (a, w) => {
      if (a.kart.fall) return {};
      brain.applyState({ elapsed: w.play.elapsed, actorStates: notes ? { [a.id]: notes } : {}, objects: [] }, w.state.actors);
      const c = { ...brain.decide(a, w.state.player, 1 / 60) };
      notes = brain.captureState([a]).actorStates[a.id];
      return c;
    };
    session.start('trial', { seed: 1 });
    for (let n = 0; !session.state.done && n < 60 * 60 * 15; n += 1) {
      session.tick(session.state.countdown > 0 ? {} : drive(session.runner.localActor, session.runner.world));
    }
    assert.ok(session.state.done);
    const id = trialRecordId(track.id);
    const stored = JSON.parse(storage.getItem(RECORD_KEY)).trials[id].frames;
    assert.equal(typeof stored, 'string');
    assert.ok(stored.length * 3 < JSON.stringify(raw.frames).length, 'packed is under a third of the JSON');
    assert.deepEqual(unpackGhost(stored), json(raw.frames));

    // Replay three copies against the same clock: the run as recorded, the packed copy reloaded
    // from storage, and the same run saved as JSON arrays by an older build.
    const old = cappedStorage();
    old.setItem(RECORD_KEY, JSON.stringify({ trials: { [id]: raw } }));
    const sessions = [
      createSession(track, play, fx, { get: () => raw, commit: () => raw }),
      createSession(track, play, fx, createRecordBook({ storage })),
      createSession(track, play, fx, createRecordBook({ storage: old })),
    ];
    for (const s of sessions) s.start('trial', { seed: 2 });
    let compared = 0;
    for (let n = 0; n < 60 * 60 * 8 && !sessions[0].state.done; n += 1) {
      const poses = sessions.map((s) => { s.tick({}); return s.ghost(); });
      assertSamePose(poses[1], poses[0]);
      assertSamePose(poses[2], poses[0]);
      if (poses[0]) compared += 1;
    }
    assert.ok(compared > 1000, `compared ${compared} poses`);
  });

  it('rounds any other value to 0.001 at most 0.0005 away, and refuses broken text', () => {
    const rand = rng(9);
    const frames = Array.from({ length: 400 }, (_, i) => [i * 0.0951 + rand() * 0.01, i * 7.3 + rand(), rand() * 900 - 450, rand() * 50, rand() * 6 - 3, i > 200 ? 1 : 0, i % 50 < 10 ? 1 : 0]);
    const back = unpackGhost(packGhost(frames));
    let worst = 0;
    frames.forEach((frame, i) => frame.forEach((v, c) => { worst = Math.max(worst, Math.abs(back[i][c] - v)); }));
    assert.ok(worst <= 0.0005 + 1e-9, `worst error ${worst}`);
    // Five-field frames from early builds keep their width.
    assert.deepEqual(unpackGhost(packGhost([[1, 0, 0, 0, 0], [2, 1, 0, 0, 0]])), [[1, 0, 0, 0, 0], [2, 1, 0, 0, 0]]);
    const text = packGhost(frames);
    assert.equal(unpackGhost(text.slice(0, -1)), null);
    assert.equal(unpackGhost(`${text}!`), null);
    assert.equal(unpackGhost('G1'), null);
    assert.equal(packGhost([[1, 0, 0, 0, 0], [1.0001, 0, 0, 0, 0]]), null);
  });
});
