// QA finding RACE-001: karts wedged against solid track fixtures at full speed and never got
// out. The full sweep of QA probe n5-stuck (five circuits, six seeds) is qa/kart-unstick-sweep.mjs
// in `npm run test:qa`; this file keeps the cases that reproduced worst, so `npm test` stays fast.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createSimWorld } from '../src/sim/world.js';
import { raceProblems, runAllAiRace } from './stall-harness.js';

// Kart states recorded on the commit QA tested (128af95) at the moment each kart was wedged.
// Only these fields differ from a fresh kart in a way that matters for the contact.
const WEDGED = {
  // QA probe n10-trial2: a Time Trial on circuit 01, lap 2, the loading door closed. The kart's
  // nose sits between the door leaf and its inner post (fixture bits 1 and 3), mid-drift.
  doorPost: {
    courseId: 'track01',
    mode: 'trial',
    car: 'apex',
    touchingMask: 10,
    kart: {
      s: 12920.697032206477, x: -4.89002986156981, speed: 65.39510372320203,
      yaw: 0.5320444271217308, travelYaw: 0.11765760450787016, steer: -0.048004089480270275,
      sliding: true, slideId: 52, driftDirection: 1, slipAngle: 0.46522694278921994,
      cornerRate: 0.9342608831804222, driftWasHeld: true,
    },
  },
  // QA probe n6-why: circuit 07, seed 2. The geep, square on the face of the lane divider at
  // s 6530.9, x 6 (fixture bit 6), shows 227 km/h and does not move.
  geepDivider: {
    courseId: 'track07',
    mode: 'race',
    car: 'geep',
    touchingMask: 64,
    kart: {
      s: 6528.229228207395, x: 6.860431049611965, speed: 63.05521363791829,
      yaw: -0.352356069111361, travelYaw: -0.3431789521450705, steer: -0.09550986067333897,
      straightRun: 0.865376201517726, cornerRate: -0.17500218760529612,
    },
  },
};

function wedgedWorld(name) {
  const c = WEDGED[name];
  const world = createSimWorld({
    courseId: c.courseId,
    mode: c.mode,
    finishRule: 'primary',
    seats: [{ kind: 'local', car: c.car }],
  });
  world.state.countdown = 0;
  const a = world.state.actors[0];
  Object.assign(a.kart, c.kart);
  a.kart.lateralSpeed = a.kart.speed * Math.sin(a.kart.travelYaw);
  a.touchingMask = c.touchingMask;
  return { world, a };
}

describe('a kart wedged against a fixture', () => {
  for (const name of Object.keys(WEDGED)) {
    it(`${name}: moves within 60 ticks of plain throttle`, () => {
      const { world, a } = wedgedWorld(name);
      const s0 = a.kart.s, x0 = a.kart.x;
      // Before the fix `s` did not change at all (to the last digit) for minutes; at most the
      // kart turned on the spot and scraped sideways along the door.
      let along = 0, moved = 0;
      for (let t = 0; t < 60; t++) {
        world.step({ 0: { throttle: 1 } });
        along = Math.max(along, Math.abs(a.kart.s - s0));
        moved = Math.max(moved, Math.hypot(a.kart.s - s0, a.kart.x - x0));
      }
      assert.ok(along > 0.15, `${name}: s changed ${along.toFixed(3)} m in 60 ticks`);
      // On the divider the kart slides off the face. In the door pocket the way ahead is shut,
      // so throttle can only rock it against the door; backing off is checked below.
      if (name !== 'doorPost') assert.ok(moved > 1, `${name}: moved ${moved.toFixed(3)} m in 60 ticks`);
    });

    it(`${name}: backs off the fixture within 60 ticks of brake`, () => {
      const { world, a } = wedgedWorld(name);
      const s0 = a.kart.s;
      // QA probe n11-escape: brake (which becomes reverse) was the only way out of the door
      // pocket before, and it took more than a second to get going.
      for (let t = 0; t < 60; t++) world.step({ 0: { brake: 1 } });
      assert.ok(s0 - a.kart.s > 0.5, `${name}: backed off ${(s0 - a.kart.s).toFixed(3)} m in 60 ticks`);
    });

    it(`${name}: the rival logic drives clear within 10 s`, () => {
      const { world, a } = wedgedWorld(name);
      const fixtureS = a.kart.s + 3;
      let t = 0;
      for (; t < 600 && a.kart.s < fixtureS + 20; t++) world.step({ 0: world.play.decide(a, a, 1 / 60) });
      assert.ok(a.kart.s >= fixtureS + 20, `${name}: s ${a.kart.s.toFixed(1)} after ${t} ticks, fixture at ${fixtureS.toFixed(1)}`);
    });

    it(`${name}: does not keep full speed while held by the fixture`, () => {
      const { world, a } = wedgedWorld(name);
      // Count ticks where the kart is blocked (no progress) yet still carries race speed:
      // the speedometer showed 227 km/h for minutes while the kart sat still.
      let fastWhileHeld = 0;
      for (let t = 0; t < 120; t++) {
        const s0 = a.kart.s, x0 = a.kart.x;
        world.step({ 0: { throttle: 1 } });
        const step = Math.hypot(a.kart.s - s0, a.kart.x - x0);
        if (step < 0.02 && a.kart.speed > 20) fastWhileHeld++;
      }
      assert.ok(fastWhileHeld <= 2, `${name}: ${fastWhileHeld} ticks held still above 20 m/s`);
    });
  }
});

describe('all-AI races past solid fixtures', () => {
  // Circuit 07: the geep stuck at the divider at s 6531 in six of six seeds (two never finished).
  // Circuit 01 seed 3: "needle" held 98 s at the loading dock.
  const cases = [
    ...[1, 2, 3, 4, 5, 6].map((seed) => ['track07', seed]),
    ['track01', 3],
  ];
  for (const [courseId, seed] of cases) {
    it(`${courseId} seed ${seed}: every kart finishes with no stall over 3 s`, () => {
      const problems = raceProblems(runAllAiRace(courseId, seed));
      assert.deepEqual(problems, []);
    });
  }
});
