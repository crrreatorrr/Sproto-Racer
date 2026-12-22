import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CIRCUITS, createTrackCore } from '../src/sim/track-core.js';
import { createSimWorld } from '../src/sim/world.js';
import { captureSnapshot, applySnapshot } from '../src/sim/snapshot.js';
import { stateHash } from '../src/sim/hash.js';
import { controlsToIntentFrame, intentFrameToControls } from '../src/sim/intent.js';
import {
  CRUISE_SPEED, SKY_CLIP, SKY_CRASH, SKY_MAX_SPEED, SKY_TIER_SPEED, createKart, slowFlight, startFlight, stepKart, stunKart, tumbleKart,
} from '../src/driving.js';
import { createBoost, grantCell, interruptBoost, stepBoost, stepSkyChain, SKY_TIER_CHAIN } from '../src/boost.js';
import { catapultCrossed, laneFloor, partPose, sweepCells, sweepObstacles } from '../src/sim/sky.js';

const DT = 1 / 60;

function testWorld(course, extra = {}) {
  return createSimWorld({
    course,
    mode: 'test',
    settings: { sector: 1, speed: 'cruise', lap: 1, rivals: extra.rivals ?? 'solo', hazards: false },
    seats: extra.seats ?? [{ kind: 'local' }],
  });
}

function roadFor(track) {
  return { sky: track.sky, length: track.length, heightAt: track.heightAt };
}

const clampUnit = (v) => Math.max(-1, Math.min(1, v));
const mainLane = (track) => track.sky.lanes.findIndex((lane) => !lane.optional);

// Puts a kart into flight at a lane-local distance, height and lap.
function fly(world, actor, laneIndex, local, x, y, lap = 1, speed = SKY_TIER_SPEED[0] * CRUISE_SPEED) {
  const k = actor.kart;
  k.s = (lap - 1) * world.track.length + local;
  k.x = x;
  k.speed = speed;
  startFlight(k, roadFor(world.track), laneIndex);
  k.skyY = y;
  k.skyVY = 0;
  k.skyLaunch = 0;
  k.skyPrevS = local;
  k.skyPrevX = x;
  k.skyPrevY = y;
  k.y = y;
  return k;
}

function emptyLayouts(track, laneIndex) {
  for (const layout of track.sky.lanes[laneIndex].layouts) {
    layout.cells.length = 0;
    layout.obstacles.length = 0;
  }
}

describe('Sky Lane flight', () => {
  it('a catapult launches the kart into flight at well above ground speed', () => {
    const world = testWorld(CIRCUITS[1]);
    const lane = world.track.sky.lanes[mainLane(world.track)];
    const k = world.state.player.kart;
    Object.assign(k, { s: lane.start - 30, x: 0, speed: 60, grounded: true });
    let launched = -1;
    for (let t = 0; t < 120 && launched < 0; t++) {
      world.step({ 0: { throttle: 1 } });
      if (k.flying) launched = t;
    }
    assert.ok(launched >= 0, 'catapult starts flight');
    assert.equal(k.skyLane, mainLane(world.track));
    for (let t = 0; t < 60; t++) world.step({ 0: {} });
    assert.ok(k.speed > 1.55 * CRUISE_SPEED, `flight reaches air speed, got ${k.speed}`);
    assert.ok(k.speed > 1.4 * CRUISE_SPEED * 1.05, 'flight beats the top ground boost');
  });

  it('flying straight through every lap-1 main lane lands back on the road without a fall', () => {
    for (const course of CIRCUITS) {
      const world = testWorld(course);
      const index = mainLane(world.track);
      const lane = world.track.sky.lanes[index];
      const k = fly(world, world.state.player, index, lane.start + 2, 0, (lane.floor + lane.ceiling) / 2);
      let landed = false;
      for (let t = 0; t < 60 * 40 && !landed; t++) {
        world.step({ 0: {} });
        assert.equal(k.fall, null, `${course.id}: no fall while flying level`);
        landed = !k.flying && k.grounded;
      }
      assert.ok(landed, `${course.id}: the kart touches down after the lane`);
      assert.equal(k.rescues, 0);
    }
  });

  it('a Test Drive sector inside a main lane starts in flight, not on missing road', () => {
    const course = CIRCUITS[0];
    const probe = createTrackCore(course);
    const lane = probe.sky.lanes[mainLane(probe)];
    const sector = probe.sections.findIndex((s) => s.start > lane.start + 30 && s.start < lane.end - 30);
    assert.ok(sector > 0, 'some sector starts inside the lane');
    const world = createSimWorld({ course, mode: 'test', settings: { sector, speed: 'standstill', lap: 1, rivals: 'pack' } });
    for (const a of world.state.actors) assert.ok(a.kart.flying, `#${a.id} starts flying`);
    world.step({ 0: {} });
    assert.ok(world.state.player.kart.speed > 1.5 * CRUISE_SPEED);
  });

  it('rolling back off a landing deck drops out and is rescued onto the deck', () => {
    const world = testWorld(CIRCUITS[1]);
    const lane = world.track.sky.lanes[mainLane(world.track)];
    const k = world.state.player.kart;
    Object.assign(k, { s: lane.end + 6, x: 0, speed: 0, grounded: true });
    let fell = false;
    for (let t = 0; t < 60 * 6; t++) {
      world.step({ 0: { reverse: k.fall ? 0 : 1 } });
      fell ||= !!k.fall;
      if (k.grounded && !k.fall) assert.ok(k.s >= lane.end - 1, 'never drives on the missing road');
    }
    assert.ok(fell);
    assert.equal(k.rescues, 1);
    assert.ok(k.s > lane.end, 'rescued onto the deck');
  });

  it('a Sky Gate launch from the edge of its pad starts inside the corridor', () => {
    const world = testWorld(CIRCUITS[0]);
    const gateIndex = world.track.sky.lanes.findIndex((lane) => lane.optional);
    const gate = world.track.sky.lanes[gateIndex];
    const k = world.state.player.kart;
    k.x = gate.entry[1] - 0.2;
    startFlight(k, roadFor(world.track), gateIndex);
    assert.ok(Math.abs(k.x) <= gate.width / 2);
  });

  it('corridor walls clamp and scrape the kart', () => {
    const world = testWorld(CIRCUITS[0]);
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const k = fly(world, world.state.player, index, lane.start + 60, 0, 10);
    let scraped = false;
    for (let t = 0; t < 120; t++) {
      world.step({ 0: { steer: 1 } });
      scraped ||= k.skyScraped;
      assert.ok(Math.abs(k.x) <= lane.width / 2, 'kart stays inside the corridor');
    }
    assert.ok(scraped, 'hitting the wall scrapes');
  });
});

describe('Sky Lane speed', () => {
  it('tier speeds run 1.6x to 2.2x ground cruise and never exceed the ceiling', () => {
    assert.deepEqual(SKY_TIER_SPEED, [1.6, 1.8, 2.0, 2.2]);
    const world = testWorld(CIRCUITS[0]);
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const a = world.state.player;
    const k = fly(world, a, index, lane.start + 30, 0, 12);
    let peak = 0;
    for (let t = 0; t < 240; t++) {
      a.boost.skyTier = 3;
      a.boost.skyChain = 10;
      a.boost.skyTimer = 2.5;
      a.boost.reserve = 2;
      k.towing = 1;
      world.step({ 0: {} });
      peak = Math.max(peak, k.speed);
    }
    // The stock car is an All-rounder, so its ceiling is 2.2x its own Speed stat.
    const tuning = k.tuning.speed;
    assert.ok(peak <= SKY_MAX_SPEED * CRUISE_SPEED * tuning + 1e-9, `capped at 2.2x, got ${peak / CRUISE_SPEED}`);
    assert.ok(peak > 2.15 * CRUISE_SPEED * tuning, 'tier 3 reaches the ceiling');
  });

  it("the ceiling scales with the car's Speed stat", () => {
    const world = testWorld(CIRCUITS[0], { seats: [{ kind: 'local', car: 'manta' }] });
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const a = world.state.player;
    const tuning = a.kart.tuning.speed;
    assert.ok(tuning > 1.005, 'a Speedster');
    const k = fly(world, a, index, lane.start + 30, 0, 12);
    let peak = 0;
    for (let t = 0; t < 240; t++) {
      Object.assign(a.boost, { skyTier: 3, skyChain: 10, skyTimer: 2.5, reserve: 2 });
      k.towing = 1;
      world.step({ 0: {} });
      peak = Math.max(peak, k.speed);
    }
    assert.ok(peak <= SKY_MAX_SPEED * CRUISE_SPEED * tuning + 1e-9, `capped at 2.2x its speed stat, got ${peak / CRUISE_SPEED}`);
    assert.ok(peak > SKY_MAX_SPEED * CRUISE_SPEED + 0.5, 'a Speedster flies past the stock ceiling');
  });

  it('eases down from flight speed after landing instead of stopping hard', () => {
    const world = testWorld(CIRCUITS[0]);
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const k = fly(world, world.state.player, index, lane.end - 40, 0, 3, 1, 2 * CRUISE_SPEED);
    let t = 0;
    while (!k.grounded && t++ < 240) world.step({ 0: { throttle: 1, pitch: 0.8 } });
    assert.ok(k.grounded && !k.flying);
    const landing = k.speed;
    for (let i = 0; i < 30; i++) world.step({ 0: { throttle: 1 } });
    assert.ok(k.speed > 0.7 * landing, 'half a second later most of the speed remains');
  });
});

describe('Boost Cells', () => {
  it('swept grabs catch a cell crossed between two ticks', () => {
    const layout = { cells: [{ index: 0, s: 105, x: 0, y: 10, mega: false }], obstacles: [] };
    assert.equal(sweepCells(layout, 0, 100, 0, 10, 110, 0, 10), 1);
    assert.equal(sweepCells(layout, 0, 100, 3.5, 10, 110, 3.5, 10), 0, 'a line 3.5 m away misses');
    assert.equal(sweepCells(layout, 1, 100, 0, 10, 110, 0, 10), 0, 'already collected');
  });

  it('chain thresholds 3, 6 and 10 set tiers 1-3, and a Mega Cell is worth 1.5 s and +2 chain', () => {
    const b = createBoost();
    for (let i = 1; i <= 10; i++) {
      grantCell(b);
      const expected = SKY_TIER_CHAIN.reduce((tier, need, t) => (i >= need ? t : tier), 0);
      assert.equal(b.skyTier, expected, `chain ${i}`);
    }
    const m = createBoost();
    grantCell(m, true);
    assert.equal(m.skyChain, 2);
    assert.ok(Math.abs(m.reserve - 1.5) < 1e-9);
    assert.equal(m.tier, 2);
  });

  it('a crowded lap thins its regular cells evenly instead of losing the end of the trail', () => {
    // REV-4: lap 2 on Test Track 01 stopped 347 m before the end of the lane, laps 1 and 3 at 225 m.
    for (const circuit of CIRCUITS) {
      for (const lane of createTrackCore(circuit).sky.lanes) {
        const ends = lane.layouts.filter((l) => l.cells.length).map((l) => lane.end - l.cells.at(-1).s);
        assert.ok(Math.max(...ends) - Math.min(...ends) < 40, `${circuit.id} lane ${lane.index}: trails end at ${ends.map((d) => d.toFixed(0))} m`);
        for (const layout of lane.layouts) {
          assert.ok(layout.cells.length <= 31);
          layout.cells.forEach((cell, i) => assert.equal(cell.index, i));
        }
      }
    }
  });

  it('with no grab for 2.5 s the tier drops one step, never to zero', () => {
    const b = createBoost();
    for (let i = 0; i < 10; i++) grantCell(b);
    const kart = { flying: true, skyScraped: false };
    for (let t = 0; t < Math.ceil(2.5 / DT) + 1; t++) stepSkyChain(b, kart, DT);
    assert.equal(b.skyTier, 2);
    assert.equal(b.skyChain, 6);
  });

  it('cells are collected per kart: two karts can each grab the same cell', () => {
    const world = testWorld(CIRCUITS[1], { rivals: 'alongside', seats: [{ kind: 'local' }, { kind: 'local' }] });
    const index = mainLane(world.track);
    const layout = world.track.sky.lanes[index].layouts[0];
    layout.obstacles.length = 0;
    const cell = layout.cells[3];
    const [a, b] = world.state.actors;
    fly(world, a, index, cell.s - 1, cell.x, cell.y);
    fly(world, b, index, cell.s - 1.5, cell.x, cell.y);
    b.kart.skyY = cell.y + 1.6;
    for (let t = 0; t < 3; t++) world.step({ 0: {}, 1: {} });
    assert.ok(a.boost.skyCells >= 1, 'first kart grabs it');
    assert.ok(b.boost.skyCells >= 1, 'second kart grabs it too');
  });

  it('nothing else in the air gives boost: carve, tow, roll, obstacles and the landing', () => {
    const world = testWorld(CIRCUITS[0], { rivals: 'ahead', seats: [{ kind: 'local' }, { kind: 'local' }] });
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const [a, b] = world.state.actors;
    fly(world, a, index, lane.start + 40, 0, 10);
    fly(world, b, index, lane.start + 48, 0, 10);
    let t = 0;
    while ((a.kart.flying || !a.kart.grounded) && t++ < 60 * 40) {
      world.step({
        0: { throttle: 1, driftHeld: t % 90 < 40, driftPressed: t % 90 === 0, steer: t % 90 === 0 ? 1 : 0 },
        1: { throttle: 1 },
      });
      assert.equal(a.boost.reserve, 0, `no boost at tick ${t}`);
    }
    assert.ok(a.kart.grounded, 'the run ends on the road');
    for (let i = 0; i < 10; i++) world.step({ 0: { throttle: 1 }, 1: { throttle: 1 } });
    assert.equal(a.boost.reserve, 0, 'the landing gives no air boost');
  });
});

describe('Floating item boxes', () => {
  function boxRun(mode, held, reserve = null) {
    const world = createSimWorld({ course: CIRCUITS[1], mode, settings: { sector: 1, speed: 'cruise', lap: 1, rivals: 'solo' }, seats: [{ kind: 'local' }] });
    const index = mainLane(world.track);
    const layout = world.track.sky.lanes[index].layouts[0];
    layout.obstacles.length = 0;
    const box = layout.boxes[1];
    const a = world.state.player;
    a.held = held;
    a.reserve = reserve;
    a.unlimited = false;
    fly(world, a, index, box.s - 1.2, box.x, box.y);
    world.state.countdown = 0;
    world.step({ 0: {} });
    return { a, k: a.kart };
  }

  it('every lane lap has rows of three boxes in its open stretches', () => {
    const track = createTrackCore(CIRCUITS[0]);
    for (const lane of track.sky.lanes) {
      for (const layout of lane.layouts) {
        assert.ok(layout.boxes.length >= 6 && layout.boxes.length % 3 === 0, `${lane.kind}: ${layout.boxes.length} boxes`);
        for (const b of layout.boxes) {
          assert.equal(sweepObstacles(layout, 0, b.s - 2, b.x, b.y, b.s + 2, b.x, b.y, lane, 1.5), null, 'no obstacle sits on a box');
        }
      }
    }
  });

  it('a flying kart with an empty slot grabs a box and starts the roulette', () => {
    const { a, k } = boxRun('race', null);
    assert.ok(a.roulette, 'roulette started');
    assert.notEqual(k.skyBoxGot, 0);
  });

  it('one held item still leaves room for a box in the second slot', () => {
    const one = boxRun('race', 0);
    assert.ok(one.a.roulette, 'the box starts the roulette for the second slot');
    assert.equal(one.a.held, 0);
  });

  it('both slots full or a Time Trial leaves the box alone', () => {
    const full = boxRun('race', 0, 2);
    assert.equal(full.a.roulette, null);
    assert.equal(full.k.skyBoxGot, 0);
    const trial = boxRun('trial', null);
    assert.equal(trial.a.roulette, null);
  });
});

describe('Sky Lane obstacles', () => {
  it('swept collision catches a thin obstacle crossed between two ticks', () => {
    const layout = {
      cells: [],
      obstacles: [{ s: 50, depth: 1, parts: [{ shape: 'box', s: 50, x: 0, y: 10, hs: 0.5, hx: 2, hy: 2, motion: null }] }],
    };
    const lane = { width: 34, floor: 2, ceiling: 26 };
    assert.ok(sweepObstacles(layout, 0, 47, 0, 10, 53, 0, 10, lane), 'a 6 m step through a 1 m slab hits');
    assert.equal(sweepObstacles(layout, 0, 47, 6, 10, 53, 6, 10, lane), null, 'passing beside it misses');
  });

  it('moving obstacles are in the same place for the same race time', () => {
    const track = createTrackCore(CIRCUITS[2]);
    for (const lane of track.sky.lanes) {
      for (const layout of lane.layouts) {
        for (const ob of layout.obstacles) {
          for (const part of ob.parts) {
            if (part.shape === 'blade') continue;
            const a = { ...partPose(part, 12.345) };
            const b = { ...partPose(part, 12.345) };
            assert.deepEqual(a, b);
          }
        }
      }
    }
  });

  // Flies one kart at a single pylon (or past where it stood) and records its speed each tick.
  function hitRun(kind, tier) {
    const world = testWorld(CIRCUITS[0]);
    const index = mainLane(world.track);
    const layout = world.track.sky.lanes[index].layouts[0];
    layout.cells.length = 0;
    const pylons = layout.obstacles.find((ob) => ob.type === 'pylons');
    const part = pylons.parts[0];
    layout.obstacles = kind === 'clean' ? [] : [{ ...pylons, parts: [part] }];
    const a = world.state.player;
    const x = kind === 'clip' ? part.x + part.hx + 0.7 : part.x;
    const k = fly(world, a, index, part.s - part.hs - 2.5, x, 12, 1, SKY_TIER_SPEED[tier] * CRUISE_SPEED);
    a.boost.skyTier = tier;
    a.boost.skyChain = SKY_TIER_CHAIN[tier];
    a.boost.skyTimer = 2.5;
    const start = k.s;
    const speeds = [];
    const travelled = [];
    let tumbled = false;
    for (let t = 0; t < 60 * 3.5; t++) {
      world.step({ 0: {} });
      // Past the pylon, hold the middle of the lane so no wall scrape muddies the speed trace.
      if (k.s - start > 12) k.x = 0;
      speeds.push(k.speed);
      travelled.push(k.s - start);
      tumbled ||= k.tumble > 0;
    }
    return { a, k, speeds, travelled, tumbled };
  }

  it('a hit slows the kart and takes tiers, then it climbs back to the speed of the tier it has left', () => {
    for (const tier of [0, 3]) {
      const full = SKY_TIER_SPEED[tier] * CRUISE_SPEED;
      for (const [kind, tiersLost, keep, seconds] of [['head', 2, ...SKY_CRASH], ['clip', 1, ...SKY_CLIP]]) {
        const { a, speeds, tumbled } = hitRun(kind, tier);
        const label = `tier ${tier} ${kind}`;
        const left = Math.max(0, tier - tiersLost);
        const back = SKY_TIER_SPEED[left] * CRUISE_SPEED;
        const lowest = Math.min(...speeds);
        const hitTick = speeds.findIndex((v) => v < full * 0.95);
        assert.ok(hitTick >= 0 && hitTick < 6, `${label}: the hit lands`);
        assert.ok(Math.abs(lowest - full * keep) < full * 0.03, `${label}: keeps ${keep * 100}% of its speed, got ${(lowest / full).toFixed(2)}`);
        assert.equal(tumbled, kind === 'head', `${label}: only a head-on hit tumbles`);
        // Still well short of full speed halfway through the climb: the hit costs real time.
        const halfway = speeds[hitTick + Math.round((seconds / 2 + (tumbled ? 0.6 : 0)) * 60)];
        assert.ok(halfway < back * 0.95 && halfway > lowest, `${label}: climbing back, at ${(halfway / back).toFixed(2)} of its new top speed`);
        for (let i = hitTick + 1; i < speeds.length; i++) {
          assert.ok(speeds[i] >= speeds[i - 1] - 1e-9, `${label}: speed never dips again while recovering`);
        }
        assert.ok(Math.abs(speeds.at(-1) / back - 1) < 0.005, `${label}: back at tier ${left} speed, got ${(speeds.at(-1) / back).toFixed(3)}`);
        assert.equal(a.boost.skyTier, left, `${label}: costs ${tiersLost} tier(s) and no more`);
        assert.equal(a.boost.reserve, 0, 'obstacles never give boost');
      }
    }
  });

  it('a crash costs about 0.7 s and a clip about 0.1 s, and more with a chain to lose', () => {
    const lost = (kind, tier) => {
      const full = SKY_TIER_SPEED[tier] * CRUISE_SPEED;
      return (hitRun('clean', tier).travelled.at(-1) - hitRun(kind, tier).travelled.at(-1)) / full;
    };
    const crash = lost('head', 0);
    const clip = lost('clip', 0);
    assert.ok(crash > 0.55 && crash < 0.9, `at basic speed a crash lost ${crash.toFixed(2)} s`);
    assert.ok(clip > 0.05 && clip < 0.25, `at basic speed a clip lost ${clip.toFixed(2)} s`);
    assert.ok(lost('head', 3) > crash + 0.2, 'a crash at tier 3 also costs the lost tiers');
    assert.ok(lost('clip', 3) > clip + 0.05, 'a clip at tier 3 also costs the lost tier');
  });

  it('a second hit while recovering starts the climb again, but hits in a row cannot stop the kart', () => {
    const kart = createKart();
    const least = SKY_TIER_SPEED[0] * CRUISE_SPEED * SKY_CRASH[0];
    kart.speed = 88;
    slowFlight(kart, SKY_CLIP);
    kart.skyHurt = 0.4;
    const before = kart.speed;
    slowFlight(kart, SKY_CRASH);
    assert.ok(kart.speed < before);
    assert.equal(kart.skyHurt, SKY_CRASH[1]);
    for (let i = 0; i < 8; i++) slowFlight(kart, SKY_CRASH);
    assert.ok(Math.abs(kart.speed - least) < 1e-9, 'never below what one crash leaves at basic flight speed');
    kart.speed = 12;
    slowFlight(kart, SKY_CLIP);
    assert.equal(kart.speed, 12, 'and a hit never speeds a slow kart up');
  });

  it('a head-on crash into the thickest obstacle still gets through and back to full speed', () => {
    for (const circuit of CIRCUITS) {
      const world = testWorld(circuit);
      for (const lane of world.track.sky.lanes) {
        for (let lap = 1; lap <= lane.layouts.length; lap++) {
          const layout = lane.layouts[lap - 1];
          const squeeze = layout.obstacles.find((ob) => ob.type === 'squeeze');
          if (!squeeze) continue;
          layout.cells.length = 0;
          layout.obstacles = [squeeze];
          const part = squeeze.parts[0];
          const a = world.state.player;
          const full = SKY_TIER_SPEED[0] * CRUISE_SPEED;
          const k = fly(world, a, lane.index, squeeze.s - 3, part.x, part.y, lap, full);
          let crashes = 0;
          let slowest = Infinity;
          let wasTumbling = false;
          for (let t = 0; t < 60 * 5 && k.flying; t++) {
            world.step({ 0: {} });
            if (k.tumble > 0 && !wasTumbling) crashes++;
            wasTumbling = k.tumble > 0;
            slowest = Math.min(slowest, k.speed);
            if ((k.s % world.track.length) > squeeze.s + squeeze.depth + 4) k.x = 0;
          }
          const label = `${circuit.id} lane ${lane.index} lap ${lap}`;
          assert.ok(crashes >= 1, `${label}: the kart crashes`);
          assert.ok(slowest > full * SKY_CRASH[0] - 1, `${label}: never slower than one crash leaves it, got ${slowest.toFixed(1)}`);
          assert.ok((k.s % world.track.length) > squeeze.s + squeeze.depth || !k.flying, `${label}: gets past the obstacle`);
          assert.ok(!k.flying || k.speed > full * 0.99, `${label}: back at full speed, got ${k.speed.toFixed(1)}`);
        }
      }
    }
  });

  it('drifting into the surface of a split plate midway is a clip, and never throws the kart back', () => {
    let checked = 0;
    for (const circuit of CIRCUITS) {
      const world = testWorld(circuit);
      const index = mainLane(world.track);
      const lane = world.track.sky.lanes[index];
      for (let lap = 1; lap <= lane.layouts.length; lap++) {
        const layout = lane.layouts[lap - 1];
        const split = layout.obstacles.find((ob) => ob.type === 'split');
        if (!split) continue;
        layout.cells.length = 0;
        const plate = split.parts[0];
        layout.obstacles = [{ ...split, parts: [plate] }];
        const a = world.state.player;
        // Start above the middle of the plate and dive straight into its top face.
        const k = fly(world, a, index, plate.s, 0, plate.y + plate.hy + 3, lap);
        let last = k.s;
        const notices = new Set();
        for (let t = 0; t < 60 && k.flying; t++) {
          world.step({ 0: { pitch: 1 } });
          assert.ok(k.s >= last, `${circuit.id} lap ${lap}: the kart keeps moving forward`);
          last = k.s;
          if (a.notice) notices.add(a.notice);
        }
        assert.ok(notices.has('CLIPPED'), `${circuit.id} lap ${lap}: the plate's surface clips`);
        assert.ok(!notices.has('CRASH'), `${circuit.id} lap ${lap}: and is not a head-on crash`);
        assert.equal(k.tumble, 0);
        checked++;
      }
    }
    assert.ok(checked > 0, 'some lane has a split plate');
  });

  it('a head-on hit slides the kart to the opening over the tumble, not in one tick, and never through the leaf', () => {
    // SIM-2: the whole push to the nearest free face landed in one tick, up to 12.8 m in a race.
    let checked = 0;
    for (const circuit of CIRCUITS) {
      const world = testWorld(circuit);
      const index = mainLane(world.track);
      const lane = world.track.sky.lanes[index];
      for (let lap = 1; lap <= lane.layouts.length; lap++) {
        const layout = lane.layouts[lap - 1];
        const all = layout.obstacles;
        for (const ob of all.filter((o) => o.type === 'shutter' || o.type === 'squeeze')) {
          layout.cells.length = 0;
          layout.obstacles = [ob];
          const gap = ob.parts[0].gx ?? (ob.parts[0].x + ob.parts[0].hx + ob.parts[1].x - ob.parts[1].hx) / 2;
          const face = ob.parts[0].s - ob.parts[0].hs;
          const back = ob.parts[0].s + ob.parts[0].hs;
          world.reset();
          const a = world.state.player;
          const k = fly(world, a, index, face - 4, gap > 0 ? -lane.width / 2 + 2 : lane.width / 2 - 2, 14, lap);
          const label = `${circuit.id} lap ${lap} ${ob.type}`;
          let crashed = false;
          let t = 0;
          for (; t < 90 && k.s % world.track.length < back + 2; t++) {
            const [s0, x0, y0] = [k.s, k.x, k.skyY];
            world.step({ 0: {} });
            crashed ||= a.notice === 'CRASH';
            const across = Math.hypot(k.x - x0, k.skyY - y0);
            assert.ok(across < 1.5, `${label}: moved ${across.toFixed(1)} m across in one tick`);
            assert.ok(k.s >= s0 - 0.2, `${label}: never thrown back`);
            const local = k.s % world.track.length;
            const over = ob.type === 'squeeze' && k.skyY > ob.parts[0].y + ob.parts[0].hy;
            if (local > face && local < back) assert.ok(over || Math.abs(k.x - gap) < 8, `${label}: inside the leaf at x ${k.x.toFixed(1)}, y ${k.skyY.toFixed(1)}, ${(local - face).toFixed(2)} m in, tick ${t}, gap ${gap.toFixed(1)}`);
          }
          assert.ok(crashed, `${label}: crashes`);
          assert.ok(t < 60, `${label}: past it within a second`);
          checked++;
        }
        layout.obstacles = all;
      }
    }
    assert.ok(checked >= 18, `${checked} obstacles`);
  });

  it('the chain clock stands still while a kart tumbles or climbs back to speed', () => {
    for (const state of [{ tumble: 0.5 }, { skyHurt: 1 }]) {
      const boost = createBoost();
      for (let i = 0; i < 10; i++) grantCell(boost);
      const kart = { flying: true, skyScraped: false, ...state };
      for (let t = 0; t < 60 * 5; t++) stepSkyChain(boost, kart, DT);
      assert.equal(boost.skyTier, 3);
      assert.equal(boost.skyTimer, 2.5);
    }
  });
});

describe('Sky Lane combat', () => {
  function duel() {
    const world = testWorld(CIRCUITS[1], { rivals: 'ahead', seats: [{ kind: 'local' }, { kind: 'local' }] });
    world.reset({ mode: 'test', settings: { sector: 1, speed: 'cruise', lap: 1, rivals: 'ahead', item: 5, hazards: false }, seats: [{ kind: 'local' }, { kind: 'local' }] });
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const [a, b] = world.state.actors;
    fly(world, a, index, lane.start + 40, 0, 12);
    fly(world, b, index, lane.start + 70, 0, 12);
    return { world, a, b };
  }

  it('a homing shot tumbles a flying kart without a respawn, but a barrel roll slips it', () => {
    for (const rolling of [false, true]) {
      const { world, a, b } = duel();
      let tumbled = false;
      let slowed = false;
      b.boost.skyTier = 2;
      b.boost.skyChain = 6;
      for (let t = 0; t < 150; t++) {
        if (rolling) b.kart.rollTime = 0.4;
        b.boost.skyTimer = 2.5;
        world.step({ 0: { itemPressed: t === 0 }, 1: {} });
        tumbled ||= b.kart.tumble > 0;
        slowed ||= b.kart.skyHurt > 0;
        assert.equal(b.kart.fall, null, 'no respawn above the corridor floor');
      }
      assert.equal(tumbled, !rolling, rolling ? 'the roll dodges' : 'the shot connects');
      assert.equal(slowed, !rolling, 'a shot that connects costs speed');
      assert.equal(b.boost.skyTier, rolling ? 2 : 0, 'and two tiers');
    }
  });

  it('a hit at the floor drops a kart out mid-lane, but lands it on the run-in to the deck', () => {
    for (const [where, falls] of [['mid', true], ['run-in', false]]) {
      const world = testWorld(CIRCUITS[0]);
      const index = mainLane(world.track);
      emptyLayouts(world.track, index);
      const lane = world.track.sky.lanes[index];
      const local = where === 'mid' ? (lane.start + lane.end) / 2 : lane.end - 25;
      const a = world.state.player;
      const floor = laneFloor(lane, local, world.track.length);
      const k = fly(world, a, index, local, 0, floor + 0.05);
      tumbleKart(k, 0.8, floor);
      let fell = false;
      for (let t = 0; t < 240 && !fell; t++) {
        world.step({ 0: {} });
        fell = !!k.fall;
      }
      assert.equal(fell, falls, `${where}: ${falls ? 'knocked out of the lane' : 'lands on the deck'}`);
    }
  });

  it('a kart is knocked out of a main lane once per lap, so it always gets past in the end', () => {
    // SIM-3: with no climb the same head-on hit sent the kart back to the lane start for ever.
    const world = testWorld(CIRCUITS[2]);
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const a = world.state.player;
    const mid = (lane.start + lane.end) / 2;
    const hitAtFloor = (lap) => {
      const k = fly(world, world.state.player, index, mid, 0, lane.floor + 0.05, lap);
      tumbleKart(k, 0.8, lane.floor);
      for (let t = 0; t < 60; t++) {
        world.step({ 0: {} });
        if (k.fall) return true;
      }
      return false;
    };
    const land = () => { for (let t = 0; t < 120 && a.kart.fall; t++) world.step({ 0: {} }); };
    assert.equal(hitAtFloor(1), true, 'the first hit at the floor knocks it out');
    // The rule survives the rescue and a snapshot restored into another world.
    land();
    const snap = JSON.parse(JSON.stringify(captureSnapshot(world)));
    assert.equal(hitAtFloor(1), false, 'the second only tumbles it along');
    const copy = testWorld(CIRCUITS[2]);
    assert.ok(applySnapshot(copy, snap));
    assert.equal(copy.state.player.kart.skyKnocked, a.kart.skyKnocked);
    const before = stateHash(copy);
    copy.state.player.kart.skyKnocked = -1;
    assert.notEqual(stateHash(copy), before, 'the state hash covers it');
    assert.equal(hitAtFloor(2), true, 'a new lap starts afresh');
    land();
    world.reset();
    assert.equal(hitAtFloor(2), true, 'and so does a new race');
  });

  it('holding a dive through a whole main lane gets past on every circuit', () => {
    for (const circuit of CIRCUITS) {
      const world = createSimWorld({ course: circuit, mode: 'trial', seats: [{ kind: 'local' }] });
      world.state.countdown = 0;
      const index = mainLane(world.track);
      const lane = world.track.sky.lanes[index];
      const k = world.state.player.kart;
      Object.assign(k, { s: lane.start - 30, speed: 50 });
      let falls = 0;
      let wasFalling = false;
      let t = 0;
      for (; t < 60 * 90 && k.s < lane.end + 5; t++) {
        const f = world.track.sample(k.s + 3 + k.speed * 0.25, k.x);
        const steer = clampUnit((-k.x * 0.06 - k.travelYaw) * 2.2 + f.curvature * k.speed * 0.55);
        world.step({ 0: { throttle: 1, steer, pitch: k.flying ? 1 : 0 } });
        if (k.fall && !wasFalling) falls++;
        wasFalling = !!k.fall;
      }
      assert.ok(k.s >= lane.end + 5, `${circuit.id}: past the lane, after ${falls} falls`);
      assert.ok(falls <= 1, `${circuit.id}: knocked out ${falls} times`);
    }
  });

  it('Express Lane is refused in flight with a notice and kept, by players and rivals', () => {
    for (const optional of [false, true]) {
      const world = createSimWorld({ courseId: 'track07', seats: [{ kind: 'local' }, { kind: 'ai' }] });
      world.state.countdown = 0;
      const index = world.track.sky.lanes.findIndex((lane) => lane.optional === optional);
      const lane = world.track.sky.lanes[index];
      for (const layout of lane.layouts) { layout.obstacles.length = 0; layout.boxes.length = 0; }
      const lap = lane.openLap;
      const [a, rival] = world.state.actors;
      fly(world, a, index, lane.start + 40, 0, 14, lap);
      fly(world, rival, index, lane.start + 60, 5, 14, lap);
      a.held = 9;
      Object.assign(rival, { held: 9, reserve: 0 });
      world.step({ 0: { itemPressed: true } });
      assert.equal(a.held, 9, 'kept');
      assert.equal(a.notice, 'LAND TO USE EXPRESS LANE');
      assert.equal(world.play.objects.filter((o) => o.type === 'strip').length, 0);
      // The rival brings its other item forward and uses it, then keeps the strips for the road.
      for (let t = 0; t < 150; t++) {
        world.step({ 0: {} });
        assert.notEqual(rival.notice, 'LAND TO USE EXPRESS LANE', 'a rival does not keep trying');
      }
      assert.ok(rival.kart.flying);
      assert.equal(rival.held, 9);
      assert.equal(rival.reserve, null, 'its second item is used meanwhile');
      for (let t = 0; t < 60 * 30 && rival.held === 9; t++) world.step({ 0: {} });
      assert.ok(!rival.kart.flying && rival.held !== 9, 'and lays them after landing');
    }
  });

  it('a barrel roll into a kart alongside rams it: a wobble, lost speed and a lost tier', () => {
    const world = testWorld(CIRCUITS[1], { rivals: 'alongside', seats: [{ kind: 'local' }, { kind: 'local' }] });
    const index = mainLane(world.track);
    emptyLayouts(world.track, index);
    const lane = world.track.sky.lanes[index];
    const [a, b] = world.state.actors;
    fly(world, a, index, lane.start + 40, 0, 12);
    fly(world, b, index, lane.start + 40, 2.4, 12);
    b.boost.skyTier = 2;
    b.boost.skyChain = 6;
    b.boost.skyTimer = 2.5;
    let rammed = false;
    let before = b.kart.speed;
    for (let t = 0; t < 30 && !rammed; t++) {
      before = b.kart.speed;
      world.step({ 0: { steer: 1, driftPressed: t === 0, driftHeld: t === 0 }, 1: {} });
      rammed = b.kart.wobble > 0;
    }
    assert.ok(rammed, 'the victim wobbles');
    assert.ok(b.kart.speed < before * 0.85, 'the victim slows');
    assert.ok(b.kart.skyHurt > 0, 'and has to climb back to speed');
    assert.equal(b.boost.skyTier, 1);
  });
});

describe('Sky Lane laps and the Sky Gate', () => {
  it('each lap has its own layout, and cells reset for the next lap', () => {
    const world = testWorld(CIRCUITS[0]);
    const index = mainLane(world.track);
    const lane = world.track.sky.lanes[index];
    const counts = lane.layouts.map((l) => l.obstacles.length);
    assert.equal(lane.layouts.length, 3);
    assert.ok(counts[2] > counts[0], 'the lap-3 storm has more clusters than lap 1');
    const a = world.state.player;
    const cell = lane.layouts[0].cells[2];
    lane.layouts[0].obstacles.length = 0;
    fly(world, a, index, cell.s - 1, cell.x, cell.y, 1);
    world.step({ 0: {} });
    assert.ok(world.play.skyGot(a) !== 0, 'grabbed on lap 1');
    fly(world, a, index, cell.s - 1, 0, 25, 2);
    world.step({ 0: {} });
    assert.equal(world.play.skyGot(a), 0, 'a fresh set on lap 2');
  });

  it('the Sky Gate catapult only fires from lap 2 and only inside its entry', () => {
    const track = createTrackCore(CIRCUITS[0]);
    const gateIndex = track.sky.lanes.findIndex((lane) => lane.optional);
    const gate = track.sky.lanes[gateIndex];
    const x = (gate.entry[0] + gate.entry[1]) / 2;
    const L = track.length;
    assert.equal(catapultCrossed(track.sky, L, gate.start - 2, x, gate.start + 2, x), -1, 'closed on lap 1');
    assert.equal(catapultCrossed(track.sky, L, L + gate.start - 2, x, L + gate.start + 2, x), gateIndex, 'open on lap 2');
    assert.equal(catapultCrossed(track.sky, L, 2 * L + gate.start - 2, -x, 2 * L + gate.start + 2, -x), -1, 'outside the entry');
  });
});

describe('Rivals in Sky Lanes', () => {
  it('an all-rival race finishes three laps with every rival clearing every lane', () => {
    for (const course of CIRCUITS.slice(0, 2)) {
      const seats = Array.from({ length: 6 }, (_, i) => ({ kind: 'ai', gridIndex: i }));
      // A long finish grace: a rival rescued at one of Test Track 01's fixed spots (pre-existing)
      // can trail by more than the usual 25 s, which is not what this test checks.
      const world = createSimWorld({ course, seed: 11, finishRule: 'all_racers', seats, finishGraceSeconds: 120 });
      const flights = world.state.actors.map(() => 0);
      const was = world.state.actors.map(() => false);
      let falls = 0;
      for (let t = 0; t < 60 * 480 && !world.state.done; t++) {
        world.step({});
        world.state.actors.forEach((a, i) => {
          if (a.kart.flying && !was[i]) flights[i]++;
          // Only count falls out of a lane; road drops elsewhere are unchanged.
          if (a.kart.fall && was[i]) falls++;
          was[i] = a.kart.flying;
        });
      }
      assert.ok(world.state.done, `${course.id}: race finishes`);
      for (const a of world.state.actors) assert.notEqual(a.finish, null);
      assert.ok(flights.every((n) => n >= 3), `${course.id}: every rival flew the main lane each lap`);
      assert.equal(falls, 0, `${course.id}: no rival fell out of a lane`);
    }
  });

  it('rivals grab some cells but not all of them', () => {
    const seats = Array.from({ length: 6 }, (_, i) => ({ kind: 'ai', gridIndex: i }));
    const world = createSimWorld({ course: CIRCUITS[1], seed: 5, finishRule: 'all_racers', seats });
    const lane = world.track.sky.lanes[mainLane(world.track)];
    const offered = lane.layouts[0].cells.length;
    const exited = new Set();
    const grabbed = new Map();
    for (let t = 0; t < 60 * 200 && exited.size < 6; t++) {
      world.step({});
      for (const a of world.state.actors) {
        if (a.kart.flying) grabbed.set(a.id, a.boost.skyCells);
        else if (grabbed.has(a.id)) exited.add(a.id);
      }
    }
    assert.equal(exited.size, 6);
    const rates = [...grabbed.values()].map((n) => n / offered);
    const mean = rates.reduce((s, r) => s + r, 0) / rates.length;
    assert.ok(mean > 0.25 && mean < 0.95, `average grab rate ${mean.toFixed(2)}`);
  });
});

describe('Ground ramp tricks', () => {
  const ramp = { s: 10 };
  const road = {
    width: 40, curvature: 0, length: 1e9,
    heightAt: () => 0,
    crossedRamp: (s0, _x0, s1) => (s0 < ramp.s && s1 >= ramp.s ? 10 : 0),
  };

  function jump(extraPressAt = null) {
    const k = createKart();
    const b = createBoost();
    k.speed = 40;
    let landedTick = -1;
    let feedback = '';
    let before = 0;
    for (let t = 0; t < 240 && landedTick < 0; t++) {
      const hop = k.grounded && k.s > ramp.s - 3.5 && k.s < ramp.s - 1 && !k.trickCount && t < 30;
      const press = hop || (extraPressAt !== null && !k.grounded && k.airtime > extraPressAt && k.trickCount === 1 && !k.trickTime);
      before = k.speed;
      stepKart(k, { throttle: 1, driftPressed: press, driftHeld: false }, road, b, DT);
      stepBoost(b, k, {}, DT);
      if (b.feedback) feedback = b.feedback;
      if (k.landed && t > 5) landedTick = t;
    }
    return { k, b, feedback, before };
  }

  it('a hop at the lip starts a trick that pays 0.5 s on a clean landing', () => {
    const { b, feedback } = jump();
    assert.match(feedback, /TRICK/);
    assert.ok(b.reserve >= 0.5 - 1e-9, `boost ${b.reserve}`);
  });

  it('a hit in mid-air cancels the trick, with or without a stun', () => {
    // REV-2: the +0.5 s was still paid when the stun ended.
    for (const hit of ['stun', 'bump']) {
      const k = createKart();
      const b = createBoost();
      k.speed = 40;
      let landed = -1;
      const feedback = new Set();
      for (let t = 0; t < 300; t++) {
        const hop = k.grounded && k.s > ramp.s - 3.5 && k.s < ramp.s - 1 && !k.trickCount && t < 30;
        stepKart(k, { throttle: 1, driftPressed: hop }, road, b, DT);
        stepBoost(b, k, {}, DT);
        if (k.trickCount && !k.trickTime) {
          if (hit === 'stun') stunKart(k, 1);
          interruptBoost(b, k);
        }
        k.stunRemaining = Math.max(0, k.stunRemaining - DT);
        if (b.feedback) feedback.add(b.feedback);
        if (k.landed && t > 30) landed = t;
      }
      assert.ok(landed > 0);
      assert.ok(![...feedback].some((f) => /TRICK|SLOPPY/.test(f)), `${hit}: ${[...feedback]}`);
    }
  });

  it('landing mid-trick is sloppy: no trick boost and scrubbed speed', () => {
    let sloppy = null;
    for (const at of [0.5, 0.6, 0.7, 0.8, 0.9]) {
      const run = jump(at);
      if (run.feedback === 'SLOPPY LANDING') { sloppy = run; break; }
    }
    assert.ok(sloppy, 'a late extra trick lands sloppy');
    assert.ok(sloppy.k.speed < sloppy.before * 0.85, 'speed scrubbed to about 80%');
    assert.ok(sloppy.b.reserve < 0.5, 'no trick boost');
  });
});

describe('Sky Lane determinism and wire state', () => {
  it('same seed, same hash, through the first Sky Lane', () => {
    const seats = Array.from({ length: 4 }, (_, i) => ({ kind: 'ai', gridIndex: i }));
    const a = createSimWorld({ course: CIRCUITS[1], seed: 77, seats });
    const b = createSimWorld({ course: CIRCUITS[1], seed: 77, seats });
    for (let t = 0; t < 60 * 50; t++) {
      a.step({});
      b.step({});
    }
    assert.ok(a.state.actors.some((x) => x.kart.flying || x.kart.s > a.track.sky.lanes[0].end));
    assert.equal(stateHash(a), stateHash(b));
  });

  it('a snapshot mid-flight restores flight, chain and collected cells exactly', () => {
    const seats = Array.from({ length: 4 }, (_, i) => ({ kind: 'ai', gridIndex: i }));
    const a = createSimWorld({ course: CIRCUITS[1], seed: 31, seats });
    let t = 0;
    while (!a.state.actors.some((x) => x.kart.flying && x.boost.skyCells > 0) && t++ < 60 * 80) a.step({});
    assert.ok(a.state.actors.some((x) => x.kart.flying), 'someone is flying');
    const snap = captureSnapshot(a);
    const b = createSimWorld({ course: CIRCUITS[1], seed: 1, seats });
    assert.equal(applySnapshot(b, snap), true);
    assert.equal(stateHash(b), stateHash(a));
    for (let i = 0; i < 240; i++) {
      a.step({});
      b.step({});
    }
    assert.equal(stateHash(b), stateHash(a));
  });

  it('the pitch axis survives the intent wire frame, and level pitch adds no bits', () => {
    const frame = controlsToIntentFrame(3, { throttle: 1, pitch: -0.5 });
    assert.ok(Math.abs(intentFrameToControls(frame).pitch + 0.5) < 0.01);
    assert.equal(controlsToIntentFrame(3, { throttle: 1 }).buttons >>> 8, 0);
  });
});
