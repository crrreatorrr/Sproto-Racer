// Run with npm run test:qa, or node --import ./tests/register-sdk-hook.js qa/kart-unstick-sweep.mjs.
// QA finding RACE-001, the full sweep of probe n5-stuck: six-kart all-AI races on every circuit
// with solid fixtures on the road (01, 03, 07, 08, 09), seeds 1-6. Every kart must finish, and
// none may move under 0.1 m a tick for more than MAX_STALL_TICKS (3 s) outside a fall or stun.
// The count of runs over QA's own 1.5 s mark is printed for comparison (46 before the fix).
import {
  MAX_STALL_TICKS, QA_STALL_TICKS, SWEEP_CIRCUITS, SWEEP_SEEDS, raceProblems, runAllAiRace,
} from '../tests/stall-harness.js';

const problems = [];
let overQaMark = 0;
for (const courseId of SWEEP_CIRCUITS) {
  for (const seed of SWEEP_SEEDS) {
    const result = runAllAiRace(courseId, seed);
    const found = raceProblems(result);
    problems.push(...found);
    overQaMark += result.karts.filter((k) => k.worstStall > QA_STALL_TICKS).length;
    const times = result.karts.map((k) => (k.finish === null ? 'DNF' : k.finish.toFixed(1))).join(' ');
    const worst = Math.max(...result.karts.map((k) => k.worstStall));
    console.log(`${courseId} seed ${seed}: ${result.ticks} ticks, finishes ${times}, longest stall ${worst} ticks${found.length ? '  FAIL' : ''}`);
  }
}
console.log(`karts whose longest stall passed ${QA_STALL_TICKS} ticks: ${overQaMark}`);
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`kart-unstick sweep: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`kart-unstick sweep: every kart finished with no stall over ${MAX_STALL_TICKS} ticks`);
