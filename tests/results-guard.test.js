import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createResultsGuard } from '../src/results-guard.js';

describe('results panel guard (PLAY-1)', () => {
  it('ignores a tap just after the finish and takes a deliberate press a moment later', () => {
    const guard = createResultsGuard();
    guard.open(1000);
    assert.equal(guard.blocks('Space', 1050), true);
    assert.equal(guard.blocks('Enter', 1700), true);
    assert.equal(guard.blocks('Space', 2100), false);
    assert.equal(guard.blocks('Enter', 2100), false);
  });

  it('ignores a key held through the finish until it is let go', () => {
    const guard = createResultsGuard();
    guard.down('Space');
    guard.open(1000);
    assert.equal(guard.blocks('Space', 3000, true), true, 'key repeat');
    guard.up('Space');
    assert.equal(guard.blocks('Space', 4000), false);
  });

  it('ignores the repeats of a press it has ignored', () => {
    const guard = createResultsGuard();
    guard.open(1000);
    assert.equal(guard.blocks('Enter', 1100), true);
    assert.equal(guard.blocks('Enter', 2500, true), true);
  });

  it('ignores mashing that runs on past the finish, until it stops', () => {
    const guard = createResultsGuard();
    guard.open(1000);
    let t = 1000;
    for (; t < 5000; t += 150) assert.equal(guard.blocks('Space', t), true, String(t));
    assert.equal(guard.blocks('Enter', t), false, 'another key is not held up');
    assert.equal(guard.blocks('Space', t + 400), false);
  });

  it('knows the first moments, for the taps on a panel that ignores those too', () => {
    const guard = createResultsGuard();
    assert.equal(guard.early(5), false);
    guard.open(1000);
    assert.deepEqual([1000, 1500, 1799, 1800].map((now) => guard.early(now)), [true, true, true, false]);
  });

  it('a lost key-up does not lock the key', () => {
    const guard = createResultsGuard();
    guard.down('Enter');
    guard.open(1000);
    assert.equal(guard.blocks('Enter', 3000, false), false);
  });
});
