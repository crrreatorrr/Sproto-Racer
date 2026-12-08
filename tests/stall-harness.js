// Shared by tests/kart-unstick.test.js (a fast subset, in `npm test`) and
// qa/kart-unstick-sweep.mjs (every circuit and seed QA ran, in `npm run test:qa`).
//
// QA finding RACE-001: karts wedged against solid track fixtures (lane dividers, the loading
// door and its posts) at full speed and stayed there; on circuit 07 the rival "geep" sat at one
// divider for up to 16 minutes. A stall here is a run of ticks in which a kart that has not
// finished moves less than STALL_STEP metres along the road per tick. Ticks spent falling or
// stunned by an item hit are not counted (they pause the run rather than end it).
//
// QA counted runs over QA_STALL_TICKS (1.5 s). A rival that hits a divider square on still needs
// about 1.5-2 s to bounce, back off and drive round it, so the tests fail only on runs over
// MAX_STALL_TICKS (3 s) and the sweep reports the QA count alongside. Before the fix the worst
// runs were 98 s and 16 minutes.

import { createSimWorld } from '../src/sim/world.js';

export const STALL_STEP = 0.1;
export const QA_STALL_TICKS = 90;
export const MAX_STALL_TICKS = 180;
// The slowest field QA measured finished in about 27 500 ticks (circuit 03, 7.6 minutes).
export const RACE_TICK_CAP = 45000;

// The circuits and seeds of QA probe n5-stuck: circuits with solid fixtures on the road.
export const SWEEP_CIRCUITS = ['track01', 'track03', 'track07', 'track08', 'track09'];
export const SWEEP_SEEDS = [1, 2, 3, 4, 5, 6];

/** Runs a six-kart all-AI race to the end and reports every kart's finish and longest stall. */
export function runAllAiRace(courseId, seed, { maxTicks = RACE_TICK_CAP } = {}) {
  const seats = Array.from({ length: 6 }, () => ({ kind: 'ai' }));
  const world = createSimWorld({ courseId, seed, finishRule: 'all_racers', timeLimitSeconds: null, finishGraceSeconds: 1e9, seats });
  const actors = world.state.actors;
  const length = world.track.length;
  const run = actors.map(() => ({ ticks: 0, from: 0 }));
  const worst = actors.map(() => ({ ticks: 0, at: 0 }));
  const before = new Array(actors.length).fill(0);
  let tick = 0;
  while (!world.state.done && tick < maxTicks) {
    for (let i = 0; i < actors.length; i++) before[i] = actors[i].kart.s;
    world.step({});
    tick++;
    if (world.state.countdown > 0) continue;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      const r = run[i];
      // A fall or an item hit's stun pauses the count: neither is the kart being held.
      if (a.finish !== null || a.kart.fall || a.kart.stunRemaining > 0) continue;
      if (a.kart.s - before[i] < STALL_STEP) {
        if (r.ticks === 0) r.from = before[i];
        r.ticks++;
        if (r.ticks > worst[i].ticks) worst[i] = { ticks: r.ticks, at: Math.round(r.from % length) };
      } else {
        r.ticks = 0;
      }
    }
  }
  return {
    courseId,
    seed,
    ticks: tick,
    done: world.state.done,
    karts: actors.map((a, i) => ({
      car: a.car,
      finish: a.finish,
      worstStall: worst[i].ticks,
      worstStallAt: worst[i].at,
    })),
  };
}

/** Human-readable problems in one race result; empty when every kart finished without a stall. */
export function raceProblems(result) {
  const problems = [];
  for (const k of result.karts) {
    if (k.finish === null) problems.push(`${result.courseId} seed ${result.seed}: ${k.car} did not finish in ${result.ticks} ticks`);
    if (k.worstStall > MAX_STALL_TICKS) {
      problems.push(`${result.courseId} seed ${result.seed}: ${k.car} stalled ${k.worstStall} ticks at s ${k.worstStallAt}`);
    }
  }
  return problems;
}
