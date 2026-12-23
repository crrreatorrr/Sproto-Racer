import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { THUMB, TOUCH_TIP, buttonAt, thumbAxis, thumbRange, touchHelp } from '../src/touch-drive.js';

describe('the steering thumb', () => {
  it('rests in a dead zone and reaches full lock at 60 pixels', () => {
    for (const still of [0, 3, -THUMB.dead]) assert.equal(thumbAxis(still), 0);
    assert.equal(thumbAxis(60), 1);
    assert.equal(thumbAxis(-60), -1);
    assert.equal(thumbAxis(400), 1);
  });

  it('grows all the way, gently at first, the same on both sides', () => {
    let last = 0;
    for (let x = THUMB.dead + 1; x <= 60; x += 1) {
      const now = thumbAxis(x);
      assert.ok(now > last, `${x} px gave ${now} after ${last}`);
      assert.equal(thumbAxis(-x), -now);
      last = now;
    }
    const half = thumbAxis((THUMB.full + THUMB.dead) / 2);
    assert.ok(half > 0.3 && half < 0.5, `half travel gave ${half}`);
  });

  it('needs less travel next to the edge of the screen, so full lock stays in reach', () => {
    assert.equal(thumbRange(300), 60);
    assert.equal(thumbRange(44), 40);
    assert.equal(thumbAxis(-40, thumbRange(44)), -1);
    // Never so little that a twitch is full lock.
    assert.equal(thumbRange(0), THUMB.least);
  });
});

describe('finding the button under a finger', () => {
  const box = (left, top, size) => ({ left, top, right: left + size, bottom: top + size });
  const rects = { drift: box(500, 200, 100), brake: box(400, 220, 80), gas: box(0, 0, 0) };

  it('takes the one it is on, and near ones only when asked', () => {
    assert.equal(buttonAt(rects, 550, 250), 'drift');
    assert.equal(buttonAt(rects, 490, 250), null);
    assert.equal(buttonAt(rects, 493, 250, 16), 'drift');
    assert.equal(buttonAt(rects, 484, 250, 16), 'brake');
    assert.equal(buttonAt(rects, 560, 120, 16), null);
  });

  it('never finds a button that is not shown', () => {
    assert.equal(buttonAt(rects, 0, 0, 16), null);
    assert.equal(buttonAt({}, 10, 10, 16), null);
  });
});

describe('what the help panel says', () => {
  const keys = (options) => touchHelp(options).map(([key]) => key);

  it('lists only what this race has', () => {
    assert.ok(!keys().includes('GAS') && !keys().includes('FIRE') && keys().includes('Item button'));
    assert.ok(keys({ auto: false }).includes('GAS'));
    assert.ok(keys({ blasters: true }).includes('FIRE'));
    assert.ok(!keys({ items: false }).includes('Item button'));
    assert.match(TOUCH_TIP, /REV/);
  });
});
