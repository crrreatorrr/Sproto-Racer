import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBattleDetector } from '../src/audio/battle.js';

const DT = 1 / 60;
/** Run the detector for `seconds` with the same input; returns the last result (copied). */
function hold(b, seconds, input) {
  let r;
  for (let t = 0; t < seconds - 1e-9; t += DT) r = b.update(DT, input);
  return { ...r };
}
const race = (localS, rivals, extra = {}) => ({ localS, rivals, finalLap: false, position: 2, racing: true, ...extra });

describe('battle detector', () => {
  it('turns on after 1.5 s within 12 m, not before', () => {
    const b = createBattleDetector();
    const input = race(500, [{ seat: 2, s: 508, out: false }, { seat: 3, s: 700, out: false }]);
    assert.deepEqual(hold(b, 1.4, input), { on: false, seat: -1 });
    assert.deepEqual(hold(b, 0.15, input), { on: true, seat: 2 });
  });

  it('a gap beyond 12 m restarts the on timer', () => {
    const b = createBattleDetector();
    hold(b, 1.0, race(500, [{ seat: 1, s: 510 }]));
    hold(b, 0.1, race(500, [{ seat: 1, s: 520 }]));
    assert.equal(hold(b, 1.0, race(500, [{ seat: 1, s: 510 }])).on, false);
    assert.equal(hold(b, 0.6, race(500, [{ seat: 1, s: 510 }])).on, true);
  });

  it('stays on up to 18 m and turns off after 2 s beyond it', () => {
    const b = createBattleDetector();
    hold(b, 2, race(500, [{ seat: 4, s: 495 }]));
    assert.equal(hold(b, 5, race(500, [{ seat: 4, s: 483 }])).on, true, '17 m keeps it on');
    assert.equal(hold(b, 1.9, race(500, [{ seat: 4, s: 470 }])).on, true);
    assert.deepEqual(hold(b, 0.15, race(500, [{ seat: 4, s: 470 }])), { on: false, seat: -1 });
  });

  it('needs the final lap or a top-three place, and racing', () => {
    const b = createBattleDetector();
    assert.equal(hold(b, 3, race(500, [{ seat: 1, s: 505 }], { position: 5 })).on, false);
    assert.equal(hold(b, 3, race(500, [{ seat: 1, s: 505 }], { position: 5, finalLap: true })).on, true);
    const c = createBattleDetector();
    assert.equal(hold(c, 3, race(500, [{ seat: 1, s: 505 }], { racing: false })).on, false);
  });

  it('turns off when the conditions stay false for 2 s', () => {
    const b = createBattleDetector();
    hold(b, 2, race(500, [{ seat: 1, s: 505 }]));
    assert.equal(hold(b, 1.5, race(500, [{ seat: 1, s: 505 }], { position: 4 })).on, true);
    // Conditions back for a moment: the off timer restarts.
    hold(b, 0.1, race(500, [{ seat: 1, s: 505 }]));
    assert.equal(hold(b, 1.5, race(500, [{ seat: 1, s: 505 }], { position: 4 })).on, true);
    assert.equal(hold(b, 0.6, race(500, [{ seat: 1, s: 505 }], { position: 4 })).on, false);
  });

  it('keeps the tracked rival unless another is at least 30 % closer', () => {
    const b = createBattleDetector();
    assert.equal(hold(b, 2, race(500, [{ seat: 1, s: 510 }, { seat: 2, s: 530 }])).seat, 1);
    // Seat 2 slightly closer (8 m vs 10 m): not enough.
    assert.equal(hold(b, 1, race(500, [{ seat: 1, s: 510 }, { seat: 2, s: 492 }])).seat, 1);
    // Seat 2 at 6 m vs 10 m: 40 % closer, it takes over.
    assert.equal(hold(b, DT, race(500, [{ seat: 1, s: 510 }, { seat: 2, s: 494 }])).seat, 2);
  });

  it('ignores rivals that are out and moves to another when the tracked one drops out', () => {
    const b = createBattleDetector();
    assert.equal(hold(b, 3, race(500, [{ seat: 1, s: 502, out: true }])).on, false);
    hold(b, 2, race(500, [{ seat: 1, s: 502 }, { seat: 3, s: 512 }]));
    assert.equal(b.seat, 1);
    assert.deepEqual(hold(b, DT, race(500, [{ seat: 1, s: 502, out: true }, { seat: 3, s: 512 }])), { on: true, seat: 3 });
  });

  it('uses cumulative distance, so a lapped rival on the same spot is not a battle', () => {
    const b = createBattleDetector();
    assert.equal(hold(b, 3, race(2500, [{ seat: 1, s: 2500 - 1800 }])).on, false);
  });

  it('reset clears everything', () => {
    const b = createBattleDetector();
    hold(b, 2, race(500, [{ seat: 1, s: 505 }]));
    assert.equal(b.on, true);
    b.reset();
    assert.equal(b.on, false);
    assert.equal(b.seat, -1);
    assert.equal(hold(b, 1, race(500, [{ seat: 1, s: 505 }])).on, false);
  });
});
