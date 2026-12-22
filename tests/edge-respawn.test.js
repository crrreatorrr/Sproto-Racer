// A kart that falls off an open edge is put back just before it. Where that edge is on a bend, a
// driver who steers late falls again from the same spot, every time (Test Track 01, 1,407 m). The
// second fall at one edge in one lap therefore puts the kart back after it.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { stateHash } from '../src/sim/hash.js';
import { applySnapshot, captureSnapshot } from '../src/sim/snapshot.js';
import { CIRCUITS } from '../src/sim/track-core.js';
import { createSimWorld } from '../src/sim/world.js';

function start(course) {
  const world = createSimWorld({ course, mode: 'trial', seed: 1, seats: [{ kind: 'human', car: 'apex' }] });
  while (world.state.countdown > 0) world.step({});
  return world;
}

/** Drives off the edge half way along it and waits for the rescue. */
function fallAt(world, gap, lap = 0) {
  const { kart } = world.state.actors[0];
  const s = lap * world.track.length + (gap.start + gap.end) / 2;
  const before = kart.rescues;
  Object.assign(kart, { s, x: gap.side * (world.track.widthAt(s) / 2 - 0.3), travelYaw: gap.side * 0.9, yaw: gap.side * 0.9, speed: 30 });
  for (let t = 0; t < 300 && kart.rescues === before; t++) world.step({ 0: { throttle: 1, steer: kart.fall ? 0 : gap.side } });
  assert.equal(kart.rescues, before + 1, 'the kart fell and was rescued');
  return kart.s - lap * world.track.length;
}

describe('falling off an open edge', () => {
  for (const course of CIRCUITS) {
    it(`${course.id}: first before the edge, then after it, on clear road`, () => {
      const { drops } = start(course).track;
      assert.ok(drops.length > 0);
      for (const gap of drops) {
        const world = start(course);
        const { kart } = world.state.actors[0];
        assert.ok(Math.abs(fallAt(world, gap) - (gap.start - 10)) < 1e-6, 'the first fall costs what it did');
        const at = fallAt(world, gap);
        assert.ok(Math.abs(at - (gap.end + 10)) < 1e-6, `second fall: back at ${at.toFixed(1)}, edge ends at ${gap.end.toFixed(1)}`);
        assert.equal(kart.x, 0);
        assert.equal(kart.speed, 8);
        for (const side of [-1, 1]) assert.ok(Number.isFinite(world.track.edgeAt(at, side)), 'railed on both sides');
        // A second with only the gas held: no fall, and forward.
        for (let t = 0; t < 60; t++) world.step({ 0: { throttle: 1, steer: 0 } });
        assert.equal(kart.fall, null);
        assert.ok(kart.s > at + 10);
        // The next lap starts over.
        assert.ok(Math.abs(fallAt(world, gap, 1) - (gap.start - 10)) < 1e-6, 'a new lap is a first fall again');
      }
    });
  }

  it('Test Track 01: a driver who only holds the gas gets past the edge', () => {
    const world = start(CIRCUITS[0]);
    const { kart } = world.state.actors[0];
    const [gap] = world.track.drops;
    Object.assign(kart, { s: gap.start - 60, x: 0, speed: 40 });
    for (let t = 0; t < 60 * 20 && kart.s < gap.end + 30; t++) world.step({ 0: { throttle: 1, steer: 0 } });
    assert.ok(kart.s >= gap.end + 30, `still at ${kart.s.toFixed(0)} m after ${kart.rescues} falls`);
    assert.equal(kart.rescues, 2);
  });

  it('is remembered by a snapshot and told apart by the state hash', () => {
    const course = CIRCUITS[0], world = start(course), copy = start(course);
    const [gap] = world.track.drops;
    fallAt(world, gap);
    applySnapshot(copy, JSON.parse(JSON.stringify(captureSnapshot(world))));
    assert.equal(stateHash(copy), stateHash(world));
    assert.ok(Math.abs(fallAt(copy, gap) - (gap.end + 10)) < 1e-6);
    applySnapshot(copy, captureSnapshot(world));
    copy.state.actors[0].kart.edgeFell = -1;
    assert.notEqual(stateHash(copy), stateHash(world));
  });
});
