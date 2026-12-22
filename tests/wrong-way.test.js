import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createWrongWay } from '../src/wrong-way.js';

/** Moves a kart at `speed` m/s along the road for `seconds`, at 30 looks a second. */
function drive(watch, run, seconds, speed, extra = {}) {
  let shown = false;
  for (let i = 0; i < seconds * 30; i++) {
    run.elapsed += 1 / 30;
    run.s += speed / 30;
    shown = watch.look({ elapsed: run.elapsed, s: run.s, racing: true, flying: false, falling: false, rescues: 0, ...extra });
  }
  return shown;
}
const start = () => ({ elapsed: 10, s: 500 });

describe('wrong-way notice (KNOWN-1)', () => {
  it('shows after sustained backwards travel, in reverse gear or turned round', () => {
    for (const speed of [-4.8, -40]) {
      const watch = createWrongWay(), run = start();
      assert.equal(drive(watch, run, 2, speed), false);
      assert.equal(drive(watch, run, 1.5, speed), true);
    }
  });

  it('clears soon after the kart goes forward again', () => {
    const watch = createWrongWay(), run = start();
    drive(watch, run, 4, -20);
    assert.equal(drive(watch, run, 0.5, 10), false);
  });

  it('says nothing for a short reverse off a wall, a crawl, or standing still', () => {
    const watch = createWrongWay(), run = start();
    assert.equal(drive(watch, run, 2, -5), false);
    assert.equal(drive(watch, run, 1, 8), false);
    assert.equal(drive(watch, run, 2, -5), false);
    assert.equal(drive(createWrongWay(), start(), 20, -0.8), false);
    assert.equal(drive(createWrongWay(), start(), 20, 0), false);
  });

  it('says nothing in flight, falling, in the countdown or after the finish', () => {
    for (const extra of [{ flying: true }, { falling: true }, { racing: false }]) {
      assert.equal(drive(createWrongWay(), start(), 10, -20, extra), false);
    }
  });

  it('starts again after a rescue or a restart moves the kart', () => {
    const watch = createWrongWay(), run = start();
    drive(watch, run, 2.4, -20);
    assert.equal(drive(watch, run, 1, -20, { rescues: 1 }), false);
    drive(watch, run, 4, -20, { rescues: 1 });
    run.elapsed = 0; run.s = 0;
    assert.equal(drive(watch, run, 1, -20, { rescues: 1 }), false);
  });
});
