/**
 * Campaign progress for one record book, and the radio that speaks it.
 * Winning a Quick Race grants a clock part. Three parts assemble the Space-Time Car.
 */

import { pageRecords } from './hub/records.js';
import { PARTS } from './story-flags.js';
import {
  LEAVE_COPY, commitCutscene, confirmLeave, countLine, createRadio, freshMemory,
  garageNote, officialLaps, planFinish, planGo, planObserve, planPaddock, planStart,
} from './dialogue.js';

export function createStory(book) {
  const radio = createRadio();
  let memory = freshMemory();
  let race = { mode: 'race', trackId: 'track01', carId: 'apex' };
  let counting = false;
  let countLineNow = null;
  let countUntil = 0;
  let clock = 0;
  let flashes = [];

  const has = (flag) => book.has(flag);
  const grant = (flags) => { if (flags?.length) book.grant(flags); };

  function showCount(n) {
    const entry = countLine(has, n, race);
    if (!entry) return;
    countLineNow = entry;
    countUntil = clock + 0.82;
  }

  return {
    paddockPlan() { return planPaddock(has); },
    commit(id) { grant(commitCutscene(id)); },
    confirmLeave() { return confirmLeave(has); },
    leaveCopy() { return LEAVE_COPY; },
    lapsFor(mode, carId) { return officialLaps(has, mode, carId); },
    hasFlag(flag) { return has(flag); },
    note(kind, id) { return garageNote(has, kind, id); },
    sawGarageNote(text) {
      if (text === "Faces are paint. Don't get lost in one.") grant(['garage_faces']);
    },
    parts() {
      return PARTS.filter((part) => has(part.flag));
    },
    beginRace(ctx) {
      radio.clear();
      memory = freshMemory();
      race = { mode: ctx.mode, trackId: ctx.trackId, carId: ctx.carId };
      counting = (ctx.countdown ?? 0) > 0;
      countLineNow = null;
      countUntil = 0;
      clock = 0;
      flashes = [];
      const plan = planStart(has, ctx);
      grant(plan.flags);
      radio.push(plan.lines);
      if (counting && ctx.countdown > 0) showCount(Math.ceil(ctx.countdown));
    },
    sync(snap) {
      const dt = snap.dt || 0;
      clock += dt;
      if (snap.countdown > 0) {
        const n = Math.ceil(snap.countdown);
        if (!counting || countLineNow?.n !== n) showCount(n);
        counting = true;
      } else if (counting) {
        counting = false;
        const go = planGo(has, race);
        grant(go.flags);
        if (go.sputter) {
          countLineNow = { id: 'p1-go', speaker: 'Pacekeeper', text: '…GO—', n: 0 };
          countUntil = clock + 0.7;
          radio.hold(0.7);
        } else {
          countLineNow = null;
          radio.hold(0.75);
        }
        radio.push(go.lines);
      }
      const observed = planObserve(has, memory, snap);
      memory = observed.memory;
      grant(observed.flags);
      if (snap.countdown <= 0) radio.push(observed.lines, { interrupt: observed.lines.some((entry) => entry.id.startsWith('door') || entry.id.startsWith('bridge') || entry.id.startsWith('c4') || entry.id.startsWith('c6') || entry.id.startsWith('c8') || entry.id.startsWith('p5')) });
      if (observed.flashes.length) flashes.push(...observed.flashes);
    },
    frame(snap) {
      this.sync(snap);
      if (countLineNow && clock < countUntil) return countLineNow;
      countLineNow = null;
      if (snap.countdown > 0) return null;
      return radio.tick(snap.dt || 0);
    },
    skip() {
      countLineNow = null;
      countUntil = 0;
      return radio.skip();
    },
    finishRace(ctx) {
      const plan = planFinish(has, ctx);
      grant(plan.flags);
      const pending = [...flashes, ...plan.flashes];
      flashes = [];
      radio.clear();
      return { lines: plan.lines, flashes: pending };
    },
  };
}

export const pageStory = createStory({
  has: (flag) => pageRecords.hasStory(flag),
  grant: (flags) => pageRecords.grantStory(flags),
});
