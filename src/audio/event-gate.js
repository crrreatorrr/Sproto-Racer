// Rollback-safe gate for race sound events (docs/audio/SOUND_ARCHITECTURE.md §14.2). Pure.
//
// Online, runner.drainEvents() delivers each event once. A replay that no longer produces an
// event sends `{type:'cancel', event}` with the same object; an event that only shows up in a
// replay carries `late:true`; 'finish' arrives once it is final (`confirmed`). This gate makes
// sure a cancelled event never plays, a played one is stopped if it is cancelled soon after,
// a stale late one is dropped, and no event object ever plays twice.
//
// Times: `nowTick` is the sim tick of the frame (frame.tick), `nowS` is seconds on one clock
// (the AudioContext time in the runtime).

export const RATE_LIMITS_MS = Object.freeze({ default: 60, impact: 120, pickup: 80, bounce: 50, wall: 250 });

/** Rate-limit class of a trigger (§14.2). */
export function rateClass(trigger) {
  if (trigger.startsWith('kart.wall.')) return 'wall';
  if (trigger.endsWith('.bounce')) return 'bounce';
  if (trigger.endsWith('.smash')) return 'pickup';
  if (trigger.startsWith('kart.bonk.') || trigger === 'kart.fixture.hit' || trigger === 'item.obstacle.hit'
    || trigger.startsWith('kart.air.land.') || trigger === 'sky.crash' || trigger === 'sky.rammed' || trigger === 'sky.ram') return 'impact';
  return 'default';
}

export function cooldownMs(trigger) {
  return RATE_LIMITS_MS[rateClass(trigger)];
}

export function createEventGate({ simDt = 1 / 60, lateMs = 100, goLateMs = 250, stopWindowMs = 400 } = {}) {
  let cancelled = new WeakSet(); // seen a cancel before (or while) the event was queued
  let played = new WeakMap(); // event → { at, handles[] | null }
  const rates = new Map(); // key → last accepted time (s)
  // Diff detectors, as plain numbers and a set so a frame of diffs allocates nothing.
  const since = new Map(); // key → tick the condition was first seen
  const fired = new Set(); // keys whose edge already fired

  function tooLate(ev, nowTick) {
    if (!ev.late || ev.type === 'finish' || ev.tick == null || nowTick == null) return false;
    const ageMs = (nowTick - ev.tick) * simDt * 1000;
    const limit = ev.type === 'tone' && ev.name === 'go' ? goLateMs : lateMs;
    return ageMs > limit;
  }

  return {
    /** Marks every event cancelled inside `list` before any of it is played (pre-pass). */
    scan(list) {
      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        if (ev && ev.type === 'cancel' && ev.event && typeof ev.event === 'object' && !played.has(ev.event)) cancelled.add(ev.event);
      }
    },

    /** True when `ev` may play now. Cancel events themselves are never accepted. */
    accept(ev, nowTick) {
      if (!ev || typeof ev !== 'object' || ev.type === 'cancel') return false;
      if (cancelled.has(ev) || played.has(ev)) return false;
      if (tooLate(ev, nowTick)) return false;
      return true;
    },

    /**
     * Records that `ev` played (with zero or more handles), so it never plays again and a later
     * cancel can stop it. Call it even when nothing was started (handle null).
     */
    remember(ev, handle, nowS) {
      if (!ev || typeof ev !== 'object') return;
      let rec = played.get(ev);
      if (!rec) played.set(ev, (rec = { at: nowS ?? 0, handles: null }));
      if (handle) (rec.handles ??= []).push(handle);
    },

    /**
     * Handles `{type:'cancel', event}` (pass the cancel or the event itself). If the event has
     * not played, it never will. If it played at most `stopWindowMs` ago, its handles are
     * stopped (25 ms fade). Older sounds ring out. Returns the number of handles stopped.
     */
    cancel(evOrCancel, nowS) {
      const ev = evOrCancel?.type === 'cancel' ? evOrCancel.event : evOrCancel;
      if (!ev || typeof ev !== 'object') return 0;
      const rec = played.get(ev);
      if (!rec) {
        cancelled.add(ev);
        return 0;
      }
      let stopped = 0;
      const handles = rec.handles;
      rec.handles = null; // cancel stops once
      if (handles && (nowS == null || (nowS - rec.at) * 1000 <= stopWindowMs)) {
        for (let i = 0; i < handles.length; i++) {
          try { handles[i].stop?.(25); stopped++; } catch { /* a stopped voice may throw; ignore */ }
        }
      }
      return stopped;
    },

    /** True (and records the time) when `key` has not passed within `cooldownMs`. */
    rateLimit(key, nowS, ms = 60) {
      const last = rates.get(key);
      if (last != null && nowS >= last && (nowS - last) * 1000 < ms) return false;
      rates.set(key, nowS);
      return true;
    },

    /**
     * Rising-edge detector for a per-frame state diff. Offline the edge fires on the first frame
     * `cond` is true. Online `cond` must hold on two ticks (the tick it was first seen and a later
     * one), so a prediction a rollback undoes a tick later stays silent. Fires once per edge;
     * `cond` must go false to re-arm.
     */
    confirmDiff(key, cond, tick, online = false) {
      if (!cond) {
        since.delete(key);
        fired.delete(key);
        return false;
      }
      if (fired.has(key)) return false;
      let first = since.get(key);
      if (first === undefined) since.set(key, (first = tick));
      if (online && !(tick > first)) return false;
      fired.add(key);
      return true;
    },

    /** Forgets everything (a new race). */
    reset() {
      cancelled = new WeakSet();
      played = new WeakMap();
      rates.clear();
      since.clear();
      fired.clear();
    },

    /** Forgets the diff detectors only (elapsed went backwards, the actors changed). */
    resetDiffs() {
      since.clear();
      fired.clear();
    },
  };
}
