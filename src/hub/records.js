import { encodeSave, SAVE_MAX_BYTES } from '@metaverse/hub-sdk/core';
import { createProgressStore } from '@metaverse/hub-sdk/progress';
import { LEGACY_GHOST, RECORD_KEY, TRIAL_LAYOUT } from './config.js';
import { isPackedGhost, packGhost, unpackGhost } from './ghost-pack.js';
import { ACHIEVED_FLAGS, emptyStory, mergeStory, repairStory, storyFromCloud, storyToCloud } from '../story-flags.js';

/**
 * Time-trial records, one per circuit. Progress only advances: the faster time wins, and two
 * devices can merge in any order. Ghost frames stay on this browser (a full ghost is larger
 * than the hub's 16 KB cloud save). The cloud body is the times, the car and the driver.
 *
 * In this browser's storage a ghost is packed text (`./ghost-pack.js`, about a quarter of the
 * JSON arrays it replaced), so nine 10-minute records stay far below the storage quota (RACE-003).
 * `get`, `commit` and the exported normalizers still hand out frames as arrays.
 *
 * Play outside a hub session keeps the browser's own records, including ghosts saved before
 * this store existed. A signed-in player is asked once whether that progress is theirs, and only a
 * yes adds it to the account (`importRecords`). The browser's own copy stays as it is. Two accounts
 * never mix.
 */

const TRACK_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
// Reserve a bounded namespace for the shipped Sky Lanes layouts, with and without
// crossings. The same circuit ID can have records on both sides of the layout change.
const LAYOUT_2_SLOT = /^(track0[123](?:-crossings)?)(-l2)?$/;
// A second record of a circuit, set at another circuit length: `<id>-m<length in mm>` (HUB-9).
const LENGTH_SLOT = /^(.+)-m\d{1,9}$/;
const NAME = /^[\w .'-]{1,40}$/;
const ACHIEVED = new Set(ACHIEVED_FLAGS);
const MAX_TIME = 60 * 60;
const MAX_FRAMES = 20000;

function cleanName(value) {
  return typeof value === 'string' && NAME.test(value) ? value : '';
}

// Unpacked ghosts by their packed text, so a store read does not decode every ghost again.
const UNPACKED = new Map();
const UNPACKED_KEEP = 32;
// Frame lists this module made or checked. They are frozen, so they stay valid.
const CHECKED = new WeakSet();
// Packed text of a frame list that `cleanFrames` accepted.
const PACKED = new WeakMap();

function unpacked(text) {
  if (UNPACKED.has(text)) return UNPACKED.get(text);
  const raw = unpackGhost(text, MAX_FRAMES);
  const frames = raw ? Object.freeze(raw.map((frame) => Object.freeze(frame))) : null;
  if (frames) CHECKED.add(frames);
  if (UNPACKED.size >= UNPACKED_KEEP) UNPACKED.delete(UNPACKED.keys().next().value);
  UNPACKED.set(text, frames);
  if (frames) PACKED.set(frames, text);
  return frames;
}

function packed(frames) {
  if (PACKED.has(frames)) return PACKED.get(frames);
  const text = packGhost(frames);
  PACKED.set(frames, text ?? null);
  return text ?? null;
}

/** Frames as arrays: a JSON frame list (old saves, a run just driven) or packed text. */
function cleanFrames(frames) {
  if (typeof frames === 'string') return isPackedGhost(frames) ? unpacked(frames) ?? undefined : undefined;
  if (CHECKED.has(frames)) return frames;
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > MAX_FRAMES) return undefined;
  let previous = -Infinity;
  for (const frame of frames) {
    if (!Array.isArray(frame) || (frame.length < 5 || frame.length > 7)) return undefined;
    if (!frame.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
    if (frame.length === 7 && frame[6] !== 0 && frame[6] !== 1) return undefined;
    if (frame[0] <= previous) return undefined;
    previous = frame[0];
  }
  const clean = Object.freeze(frames.map((frame) => Object.freeze(frame.slice(0, 7))));
  CHECKED.add(clean);
  return clean;
}

/**
 * Validate record fields without changing the layout under which the run was driven.
 * `pack`: frames as packed text, the form kept in storage.
 */
function validateTrial(raw, pack = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const time = typeof raw.time === 'number' ? raw.time : (typeof raw.t === 'number' ? raw.t / 1000 : NaN);
  const length = typeof raw.length === 'number' ? raw.length : raw.len;
  if (!Number.isFinite(time) || time <= 0 || time > MAX_TIME) return null;
  if (!Number.isFinite(length) || length <= 0 || length > 100000) return null;
  const car = cleanName(raw.car);
  const driver = cleanName(raw.driver);
  if (!car || !driver) return null;
  let frames = cleanFrames(raw.frames);
  if (frames && pack) frames = typeof raw.frames === 'string' ? raw.frames : packed(frames) ?? undefined;
  const layout = raw.layout;
  return frames ? { time, length, car, driver, layout, frames } : { time, length, car, driver, layout };
}

/** Only current-layout runs are eligible for the playable circuit. */
export function normalizeTrial(raw) {
  return raw?.layout === TRIAL_LAYOUT ? validateTrial(raw) : null;
}

function addStoredTrial(trials, id, raw, pack = false) {
  if (!TRACK_ID.test(id)) return;
  const base = baseSlot(id);
  const historical = LAYOUT_2_SLOT.exec(base);
  let slot = base;
  if (raw?.layout === 2 && TRIAL_LAYOUT !== 2 && historical) {
    slot = `${historical[1]}-l2`;
  } else if (raw?.layout !== TRIAL_LAYOUT || historical?.[2]) {
    return;
  }
  const trial = validateTrial(raw, pack);
  if (trial) addTrial(trials, slot, trial);
}

function baseSlot(id) {
  return LENGTH_SLOT.exec(id)?.[1] ?? id;
}

const millimetres = (trial) => Math.round(trial.length * 1000);

/**
 * Put a trial among the records of its circuit (HUB-9). The best run at each circuit length is
 * kept, so a time from a build with another length cannot hide or replace this build's record.
 * The best of them all is in the circuit's own slot, which is where older builds look, and the
 * others are in `<id>-m<mm>`, which older builds store and sync untouched. The slots depend only
 * on the trials, not on the order they arrive in. A layout-2 archive keeps its single best run.
 */
function addTrial(trials, base, trial) {
  const main = trials[base];
  if (!main || LAYOUT_2_SLOT.exec(base)?.[2] || millimetres(main) === millimetres(trial)) {
    trials[base] = betterTrial(main, trial);
    return;
  }
  const other = `${base}-m${millimetres(trial)}`;
  const best = betterTrial(trials[other], trial);
  const mainOther = `${base}-m${millimetres(main)}`;
  if (compareTrials(main, best) >= 0) {
    if (TRACK_ID.test(other)) trials[other] = best;
    return;
  }
  delete trials[other];
  if (TRACK_ID.test(mainOther)) trials[mainOther] = main;
  trials[base] = best;
}

/** The record of a circuit at `length`, or its best at any length when none is given. */
function trialAt(trials, id, length) {
  const main = trials[id];
  if (!main || length == null || millimetres(main) === millimetres({ length })) return main;
  return trials[`${id}-m${millimetres({ length })}`];
}

function trialsOf(raw, pack = false) {
  const trials = Object.create(null);
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.trials : null;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return trials;
  for (const [id, row] of Object.entries(src)) {
    addStoredTrial(trials, id, row, pack);
  }
  return trials;
}

export function emptyRecords() {
  return { trials: Object.create(null), story: emptyStory() };
}

export function normalizeRecords(raw) {
  const trials = trialsOf(raw);
  return { trials, story: repairStory(raw?.story, Object.keys(trials)) };
}

/** `normalizeRecords` with every ghost as packed text: the form the progress store keeps. */
export function normalizeStoredRecords(raw) {
  const trials = trialsOf(raw, true);
  return { trials, story: repairStory(raw?.story, Object.keys(trials)) };
}

/**
 * Total order: a faster time in whole milliseconds, then a copy that still has its ghost, then the
 * exact time, then the text. The cloud keeps whole milliseconds, so its copy of a run can look a
 * fraction faster than the run itself and must not replace the ghost (HUB-1).
 */
function compareTrials(a, b) {
  if (!a || !b) return (a ? 1 : 0) - (b ? 1 : 0);
  const order = cloudMs(b) - cloudMs(a)
    || (a.frames ? 1 : 0) - (b.frames ? 1 : 0)
    || b.time - a.time;
  if (order) return order;
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  return x === y ? 0 : x < y ? -1 : 1;
}

/** A time as the cloud keeps it. */
function cloudMs(trial) {
  return Math.round(trial.time * 1000);
}

export function betterTrial(a, b) {
  return compareTrials(a, b) >= 0 ? a : b;
}

export function mergeRecords(a, b) {
  const trials = Object.create(null);
  for (const side of [a, b]) {
    for (const [id, trial] of Object.entries(side.trials)) addTrial(trials, baseSlot(id), trial);
  }
  // A cloud copy saved before the RACE-002 fix still carries the misbooked ghost flags.
  return { trials, story: repairStory(mergeStory(a?.story, b?.story), Object.keys(trials)) };
}

/** Cloud body: times in milliseconds, no ghost frames. Story flags ride along when set. */
export function recordsCloudBody(value) {
  const trials = Object.create(null);
  for (const [id, trial] of Object.entries(value.trials)) {
    trials[id] = {
      t: cloudMs(trial),
      len: trial.length,
      car: trial.car,
      driver: trial.driver,
      lay: trial.layout,
    };
  }
  const story = storyToCloud(value.story);
  return story.length ? { v: 1, trials, story } : { v: 1, trials };
}

/**
 * What this device has that the account would gain and the player would notice: `circuits` with a better time,
 * and `moments`, story flags for something achieved. A time on a layout that can no longer be driven is on
 * no screen, and a flag for a line that was heard is no progress: both go along, and neither counts.
 */
function importGain(had, merged) {
  const next = recordsCloudBody(merged);
  const better = Object.keys(next.trials).filter((id) => next.trials[id].lay === TRIAL_LAYOUT
    && JSON.stringify(had.trials[id]) !== JSON.stringify(next.trials[id]));
  return {
    circuits: new Set(better.map(baseSlot)).size,
    moments: (next.story ?? []).filter((flag) => ACHIEVED.has(flag) && !had.story?.includes(flag)).length,
  };
}

/**
 * The account's records with this device's added, or null when the account would gain nothing that is worth
 * its only import (`importGain`).
 * Times and story flags are all there is in a record: Relics, items, Tickets and settings are not
 * kept here, so they cannot come along. Times are personal and are not sent to a ranking. A ghost comes
 * along in this browser and never goes to the cloud.
 */
export function importRecords(device, account) {
  const merged = mergeRecords(account, device);
  const { circuits, moments } = importGain(recordsCloudBody(account), merged);
  return circuits || moments ? merged : null;
}

/** What `importRecords` would add, in short lines for the question. */
export function importSummary(device, account) {
  const { circuits, moments } = importGain(recordsCloudBody(account), mergeRecords(account, device));
  const line = (count, one) => (count ? [`${count} ${one}${count === 1 ? '' : 's'}`] : []);
  return [...line(circuits, 'best time'), ...line(moments, 'story moment')];
}

export function recordsFromCloud(data) {
  return { trials: trialsOf({ trials: cloudRows(data) }), story: storyFromCloud(data?.story) };
}

/** A stored trial with its packed ghost as frame arrays. */
export function unpackTrial(trial) {
  if (!trial || typeof trial.frames !== 'string') return trial ?? null;
  const frames = cleanFrames(trial.frames);
  const { frames: _packed, ...rest } = trial;
  return frames ? { ...rest, frames } : rest;
}

function cloudRows(data) {
  const src = data?.trials;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return {};
  const rows = Object.create(null);
  for (const [id, row] of Object.entries(src)) {
    if (!row || typeof row !== 'object') continue;
    rows[id] = { time: row.t / 1000, length: row.len, car: row.car, driver: row.driver, layout: row.lay };
  }
  return rows;
}

export const RECORD_MODEL = Object.freeze({
  empty: emptyRecords,
  normalize: normalizeStoredRecords,
  merge: mergeRecords,
  toCloud: recordsCloudBody,
  fromCloud: recordsFromCloud,
});

/** True when this record can be shown for a circuit of `length`. */
export function acceptTrial(raw, length) {
  const trial = normalizeTrial(raw);
  if (!trial) return null;
  if (length != null && Math.abs(trial.length - length) > 1e-6) return null;
  return trial;
}

/**
 * Keep the better run, in the same order as a merge. A run in the same millisecond is written when
 * it adds a ghost to a cloud time that arrived without frames. Any other run is ignored.
 */
export function noteTrial(records, trackId, previous, result) {
  // Compared as stored, with the ghost packed.
  const stored = (trial) => validateTrial({ ...trial, layout: TRIAL_LAYOUT }, true);
  if (previous && compareTrials(stored(previous), stored(result)) >= 0) return previous;
  const saved = records.commit(trackId, result);
  return acceptTrial(saved, result.length) ?? previous ?? null;
}

/**
 * Ghosts written before the hub store, one key per circuit (`sproto.<id>.ghost.v1`). They are
 * read into the device copy only. `pack`: frames as packed text.
 */
function legacyRows(storage, pack = false) {
  let keys = [];
  try {
    keys = typeof storage.keys === 'function' ? storage.keys() : [];
  } catch {
    keys = [];
  }
  const rows = [];
  for (const key of keys) {
    const match = LEGACY_GHOST.exec(key);
    if (!match) continue;
    let raw = null;
    try { raw = JSON.parse(storage.getItem(key) || 'null'); } catch { raw = null; }
    const trials = Object.create(null);
    addStoredTrial(trials, match[1], raw, pack);
    rows.push({ key, trials });
  }
  return rows;
}

function legacyTrials(storage) {
  const trials = Object.create(null);
  for (const row of legacyRows(storage, true)) {
    for (const [slot, trial] of Object.entries(row.trials)) addTrial(trials, slot, trial);
  }
  return { trials };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function storageKeys(source) {
  try {
    if (typeof source.keys === 'function') return source.keys();
    const keys = [];
    for (let i = 0; i < source.length; i += 1) keys.push(source.key(i));
    return keys;
  } catch {
    return [];
  }
}

/**
 * A storage the progress store can use. `keys` is extra, for the legacy ghosts; the SDK only
 * needs getItem / setItem / removeItem.
 */
export function storageFrom(source) {
  if (!source) return null;
  return {
    getItem: (key) => source.getItem(key),
    setItem: (key, value) => source.setItem(key, value),
    removeItem: (key) => source.removeItem(key),
    keys: () => storageKeys(source),
  };
}

/**
 * What the finish panel says, once a visit, when this browser could not keep a record. `blocked`: it keeps
 * nothing at all, as in some private windows. `ghostOnly`: the account keeps the rest. `hub` and `hubFull`: the
 * account did not get it either. Going to sign in leaves the page, so no text may promise that it saves what was just lost.
 */
export const STORAGE_NOTICES = Object.freeze({
  ghost: 'Ghost not saved: this browser\u2019s storage is full. Your time is kept.',
  full: 'Progress not saved: this browser\u2019s storage is full. When you are signed in, your account keeps what you do.',
  blocked: 'Progress not saved: this browser does not keep progress. When you are signed in, your account keeps what you do.',
  ghostOnly: 'Ghost not saved: this browser does not keep it. Your time is kept.',
  hub: 'Progress not saved: the hub did not get it, and this browser does not keep progress.',
  hubFull: 'Progress not saved: the hub did not get it, and this browser\u2019s storage is full.',
});

/** Whether `source` stores anything. Some browsers have a storage and refuse every write. */
function canStore(source) {
  const key = `${RECORD_KEY}:probe`;
  try {
    source.setItem(key, '1');
    source.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** A key holding a whole progress copy (the device's, or an account's). */
const isProgressKey = (key) => key === RECORD_KEY || (key.startsWith(`${RECORD_KEY}@`) && !key.endsWith(':unsynced'));

/** The progress text without the ghosts in `dropped` (packed frames). */
function withoutGhosts(text, dropped) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return text;
  }
  const trials = value?.trials;
  if (!trials || typeof trials !== 'object') return text;
  let changed = false;
  for (const trial of Object.values(trials)) {
    if (trial?.frames && dropped.has(trial.frames)) {
      delete trial.frames;
      changed = true;
    }
  }
  return changed ? JSON.stringify(value) : text;
}

export function createRecordBook(opts = {}) {
  const source = opts.storage === undefined ? storageFrom(browserStorage()) : opts.storage;
  const listeners = new Set();
  const emit = () => {
    for (const fn of listeners) fn();
  };
  let onSyncError = null;

  // A failed local write (RACE-003). While a new record is written, a progress copy that does
  // not fit is written again without that record's ghost: the time is kept, the frames are not.
  // That ghost stays out of every later write on this page, so a story flag still saves.
  // An import does the same with the ghosts it brings. Those stay in the device's own copy.
  const dropped = new Set();
  let adding = [];
  // Not in `adding`: the hub takes seconds to answer an import, and a run that ends before that empties it.
  let importing = [];
  let quiet = false;
  const told = new Set();
  let unread = null;
  // A ghost was in a progress copy that could not be written. No account keeps ghosts.
  let ghostLost = false;
  // Whether the progress as it is now will be here after a reload.
  let keeps = canStore(source);
  // Why a write is refused. A storage that holds something has stored before, so when it refuses it is full.
  const refusal = keeps || storageKeys(source).length ? 'full' : 'blocked';
  function notice(kind) {
    if (quiet || told.has(kind)) return;
    told.add(kind);
    unread = unread === refusal ? unread : kind;
    console.warn(`[records] ${STORAGE_NOTICES[kind]}`);
  }
  // A progress copy was written. It holds what an earlier write could not keep, except for the ghosts in `dropped`.
  function stored() {
    keeps = true;
    if (unread === refusal) unread = null;
    told.delete(refusal);
    if (ghostLost) notice('ghost');
    ghostLost = false;
  }
  // Also there without any storage, so that a refused write is noticed the same way.
  const storage = {
    getItem: (key) => source?.getItem(key) ?? null,
    removeItem: (key) => source?.removeItem(key),
    keys: () => (source ? storageKeys(source) : []),
    setItem(key, value) {
      if (!isProgressKey(key)) return source.setItem(key, value);
      const text = dropped.size ? withoutGhosts(value, dropped) : value;
      try {
        source.setItem(key, text);
        stored();
        return;
      } catch (error) {
        const fresh = [...adding, ...importing].filter((frames) => !dropped.has(frames));
        if (fresh.length) {
          for (const frames of fresh) dropped.add(frames);
          const lean = withoutGhosts(value, dropped);
          if (lean !== text) {
            try {
              source.setItem(key, lean);
              stored();
              notice('ghost');
              return;
            } catch {
              /* Not even the time fits. */
            }
          }
        }
        keeps = false;
        if (fresh.length && !quiet && !told.has('ghostOnly')) ghostLost = true;
        notice(refusal);
        throw error;
      }
    },
  };

  const store = createProgressStore({
    key: RECORD_KEY,
    model: RECORD_MODEL,
    storage,
    pushDelayMs: opts.pushDelayMs,
    retryDelayMs: opts.retryDelayMs,
    readLegacy: () => legacyTrials(storage),
    import: { from: importRecords, summary: importSummary },
    onError: (err) => {
      console.warn('[hub] cloud save failed', err?.code ?? err);
      try { onSyncError?.(err); } catch { /* the store retries */ }
    },
  });
  /** The last cloud save failed. Trying again (`syncing`) does not change that, only getting through does. */
  let unsaved = false;
  store.subscribe(() => {
    const now = store.sync();
    if (now !== 'syncing') unsaved = now === 'offline' || now === 'error';
    emit();
  });

  /**
   * Move the per-circuit ghosts of older builds into the device copy, then delete each key whose
   * record that copy now holds (or beats). Before RACE-003 every new best was written to both.
   * A key that could not be written in, or that holds no current record, is left as it is.
   */
  function importLegacy() {
    if (store.owner().kind !== 'device') return;
    const rows = legacyRows(storage, true).filter((row) => Object.keys(row.trials).length);
    if (!rows.length) return;
    quiet = true;
    try {
      store.update((current) => current);
    } finally {
      quiet = false;
    }
    if (!store.persistent()) return;
    const saved = deviceRecords();
    for (const row of rows) {
      const kept = Object.entries(row.trials).every(([slot, trial]) => compareTrials(trialAt(saved.trials, slot, trial.length), trial) >= 0);
      if (!kept) continue;
      try { source.removeItem(row.key); } catch { /* read again next time */ }
    }
  }
  importLegacy();

  function deviceRecords() {
    try {
      return normalizeStoredRecords(JSON.parse(source.getItem(RECORD_KEY) || 'null'));
    } catch {
      return emptyRecords();
    }
  }

  return {
    /** The record at `length`, the playable circuit's. Without it, the best at any length. */
    get(trackId, length) {
      return unpackTrial(trialAt(store.get().trials, trackId, length));
    },
    story() {
      return store.get().story ?? emptyStory();
    },
    hasStory(flag) {
      return this.story().flags.includes(flag);
    },
    grantStory(flags) {
      const add = (Array.isArray(flags) ? flags : [flags]).filter((flag) => typeof flag === 'string');
      if (!add.length || add.every((flag) => this.hasStory(flag))) return this.story();
      store.update((current) => ({
        trials: current.trials,
        story: mergeStory(current.story, { flags: add }),
      }));
      return this.story();
    },
    commit(trackId, result) {
      if (!TRACK_ID.test(trackId) || LAYOUT_2_SLOT.exec(trackId)?.[2] || LENGTH_SLOT.test(trackId)) return null;
      // A run just driven is on the current layout.
      const trial = normalizeTrial({ ...result, layout: TRIAL_LAYOUT });
      if (!trial) return this.get(trackId, result?.length);
      const frames = trial.frames ? packed(trial.frames) : null;
      adding = frames ? [frames] : [];
      // An import may be under way. Its own writes are quiet, and what becomes of this run is still told.
      const before = quiet;
      quiet = false;
      try {
        store.update((current) => {
          const trials = Object.create(null);
          Object.assign(trials, current.trials);
          addTrial(trials, trackId, trial);
          return { trials, story: current.story ?? emptyStory() };
        });
      } finally {
        adding = [];
        quiet = before;
      }
      // Only the progress store keeps the record now. The old per-circuit key is not written.
      return this.get(trackId, trial.length);
    },
    owner() {
      return store.owner().kind;
    },
    sync() {
      return this.owner() === 'account' ? store.sync() : 'local';
    },
    unsaved: () => unsaved,
    /** False when this browser refuses to store the progress. It then lasts until the page is closed, unless an account has it. */
    keeps: () => keeps,
    /** True when this browser does not store the progress because its storage is full. */
    full: () => !keeps && refusal === 'full',
    hold() {
      store.hold();
    },
    async follow(link) {
      const api = link?.api;
      if (link && link.bankable && link.playerId && api?.loadSave && api?.writeSave) {
        onSyncError = (err) => link.noteSessionError?.(err);
        try {
          // The SDK itself, not a wrapper: the store also needs its calls for the import, and its word
          // that the page is about to leave.
          await store.attach(api, link.playerId);
          return;
        } catch (err) {
          console.warn('[hub] could not attach the hub account', err);
        }
      }
      onSyncError = null;
      // Only a page without an account goes back to the device's own progress. What was driven for an account
      // stays with it when its session ends, for the next sign-in: an import happens once, so progress that
      // went to the device could never get back.
      if (store.owner().kind !== 'account') store.release();
    },
    /**
     * Whether to ask the player about the progress of this device: null, or
     * `{ accountName, summary, accept(), decline() }`. Ask once `follow` is through. `accept` answers
     * `unkept` in place of `pending` when this browser has no room for what the hub did not get.
     */
    async importOffer() {
      // The store asks only when the cloud has everything. What was saved during the first sync, such as a
      // story moment, would wait 1.5 s for the next one, and by then nobody asks any more.
      for (let i = 0; i < 3 && store.sync() === 'syncing'; i += 1) await store.flush();
      const offer = await store.importOffer();
      if (!offer) return null;
      return {
        ...offer,
        accept() {
          importing = Object.values(deviceRecords().trials).flatMap((trial) => (trial.frames ? [trial.frames] : []));
          quiet = true;
          // The store writes the account's copy once the hub has answered.
          return offer.accept()
            .then((result) => (result === 'pending' && !keeps ? 'unkept' : result))
            .finally(() => { importing = []; quiet = false; });
        },
      };
    },
    flush() {
      return store.flush();
    },
    flushKeepalive() {
      return store.flushKeepalive();
    },
    watches(key) {
      return store.watches(key);
    },
    refresh() {
      store.refresh();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /**
     * The storage problem to show the player, once: a ghost that did not fit (`ghost`) or a
     * progress copy that could not be written at all (the others). Null when there is none to show.
     */
    takeStorageNotice() {
      let kind = unread;
      if (kind && kind !== 'ghost' && store.owner().kind === 'account') {
        if (!unsaved) {
          // The account has the rest, or gets it in a moment. Should that fail, `unread` still says so later.
          if (!ghostLost) return null;
          ghostLost = false;
          told.add('ghostOnly');
          return { kind: 'ghostOnly', text: STORAGE_NOTICES.ghostOnly };
        }
        kind = 'hub';
      }
      unread = null;
      return kind ? { kind, text: STORAGE_NOTICES[kind === 'hub' && refusal === 'full' ? 'hubFull' : kind] } : null;
    },
    /** The cloud body the store would put. Tests check it fits. */
    cloudBody() {
      return recordsCloudBody(store.get());
    },
  };
}

export function cloudBytes(body) {
  return new TextEncoder().encode(encodeSave(body)).length;
}

export { SAVE_MAX_BYTES };

/** This page's records. */
export const pageRecords = createRecordBook();
