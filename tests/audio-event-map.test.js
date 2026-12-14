import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createEventGate, cooldownMs } from '../src/audio/event-gate.js';
import {
  LEGACY_TONES, STORY, boostTrigger, bumpTrigger, classifyFeedback, classifyNotice, countdownTrigger,
  cueTrigger, routeEvent, storyTrigger,
} from '../src/audio/event-map.js';

const known = new Set(['item.ball.hit', 'item.hit', 'item.use', 'item.ball.use', 'item.miss', 'item.clear', 'item.lob.blast']);
const resolves = (t) => known.has(t);

describe('event gate', () => {
  it('never plays an event cancelled before it is played', () => {
    const gate = createEventGate();
    const ev = { type: 'bump', seat: 0, tick: 10 };
    const list = [ev, { type: 'cancel', event: ev }];
    gate.scan(list);
    assert.equal(gate.accept(ev, 10), false);
    // A cancel seen in an earlier frame also keeps it silent.
    const later = { type: 'pickup', seat: 0, tick: 11 };
    assert.equal(gate.cancel({ type: 'cancel', event: later }, 0), 0);
    assert.equal(gate.accept(later, 11), false);
  });

  it('stops a played event once when it is cancelled soon after, and lets an old one ring', () => {
    const gate = createEventGate();
    let stops = 0;
    const handle = { stop(ms) { assert.equal(ms, 25); stops++; } };
    const ev = { type: 'boost', seat: 0, tick: 5 };
    assert.equal(gate.accept(ev, 5), true);
    gate.remember(ev, handle, 1.0);
    assert.equal(gate.cancel({ type: 'cancel', event: ev }, 1.2), 1);
    assert.equal(gate.cancel({ type: 'cancel', event: ev }, 1.25), 0, 'cancel stops once');
    assert.equal(stops, 1);

    const old = { type: 'boost', seat: 0, tick: 6 };
    gate.remember(old, handle, 1.0);
    assert.equal(gate.cancel(old, 1.5), 0, 'more than 400 ms old: rings out');
    assert.equal(stops, 1);
  });

  it('never plays the same event object twice', () => {
    const gate = createEventGate();
    const ev = { type: 'tone', name: 'count', tick: 1 };
    assert.equal(gate.accept(ev, 1), true);
    gate.remember(ev, null, 0);
    assert.equal(gate.accept(ev, 2), false);
  });

  it('drops late events older than 100 ms, keeps finish, and gives GO 250 ms', () => {
    const gate = createEventGate();
    assert.equal(gate.accept({ type: 'bump', seat: 0, tick: 100, late: true }, 105), true); // 83 ms
    assert.equal(gate.accept({ type: 'bump', seat: 0, tick: 100, late: true }, 107), false); // 117 ms
    assert.equal(gate.accept({ type: 'finish', seat: 0, tick: 100, late: true, confirmed: true }, 400), true);
    assert.equal(gate.accept({ type: 'tone', name: 'go', tick: 100, late: true }, 112), true); // 200 ms
    assert.equal(gate.accept({ type: 'tone', name: 'go', tick: 100, late: true }, 118), false); // 300 ms
    assert.equal(gate.accept({ type: 'bump', seat: 0, tick: 100 }, 400), true, 'not late: no age limit');
  });

  it('rate-limits per key, so seats and triggers do not merge', () => {
    const gate = createEventGate();
    assert.equal(gate.rateLimit('kart.wall.light:0', 1.0, 250), true);
    assert.equal(gate.rateLimit('kart.wall.light:0', 1.1, 250), false);
    assert.equal(gate.rateLimit('kart.wall.light:3', 1.1, 250), true, 'another seat');
    assert.equal(gate.rateLimit('kart.wall.light:0', 1.26, 250), true);
    assert.equal(cooldownMs('kart.wall.heavy'), 250);
    assert.equal(cooldownMs('kart.bonk.light'), 120);
    assert.equal(cooldownMs('item.pickup.smash'), 80);
    assert.equal(cooldownMs('item.disc.bounce'), 50);
    assert.equal(cooldownMs('race.lap'), 60);
  });

  it('confirms an online diff only after it holds for two ticks', () => {
    const gate = createEventGate();
    assert.equal(gate.confirmDiff('fly', true, 10, true), false);
    assert.equal(gate.confirmDiff('fly', true, 10, true), false, 'same tick, another frame');
    assert.equal(gate.confirmDiff('fly', true, 11, true), true);
    assert.equal(gate.confirmDiff('fly', true, 12, true), false, 'fires once per edge');
    // A one-tick prediction undone by a rollback stays silent.
    assert.equal(gate.confirmDiff('hop', true, 20, true), false);
    assert.equal(gate.confirmDiff('hop', false, 21, true), false);
    assert.equal(gate.confirmDiff('hop', true, 22, true), false);
    // Offline the edge fires at once, and re-arms when the condition goes false.
    assert.equal(gate.confirmDiff('lap', true, 1, false), true);
    assert.equal(gate.confirmDiff('lap', false, 2, false), false);
    assert.equal(gate.confirmDiff('lap', true, 3, false), true);
  });
});

describe('event map', () => {
  it('maps the legacy tones, the countdown and the story cutscenes', () => {
    assert.equal(LEGACY_TONES.count, 'race.countdown.3');
    assert.equal(LEGACY_TONES.final, 'race.lap.final');
    assert.equal(countdownTrigger(0), 'race.countdown.2');
    assert.equal(countdownTrigger(1), 'race.countdown.1');
    assert.equal(storyTrigger('c5'), 'story.clockpart');
    assert.equal(storyTrigger('c9'), 'story.spacetime');
    assert.equal(storyTrigger('c10'), null);
    assert.deepEqual(Object.keys(STORY), ['c3', 'c5', 'c7', 'c9']);
  });

  it('resolves a cue to its own trigger, else the generic item.<phase>', () => {
    assert.equal(cueTrigger('hit', 'ball', resolves), 'item.ball.hit');
    assert.equal(cueTrigger('hit', 'cursor', resolves), 'item.hit');
    assert.equal(cueTrigger('miss', 'siphon', resolves), 'item.miss');
    assert.equal(cueTrigger('hit', 'obstacle', resolves), 'item.obstacle.hit');
    assert.equal(cueTrigger('block', 'siphon', resolves), 'item.siphon.block');
    assert.equal(cueTrigger('bounce', 'bolt', () => true), null, 'listed in CUE_IGNORE');
    assert.equal(cueTrigger('use', 'broom', () => true), null);
    assert.equal(cueTrigger('blast', 'rocket', resolves), null, 'nothing resolves');
  });

  it('routes the local seat in 2D and rivals spatially, never trusting cue.isPlayer', () => {
    const cue = { phase: 'use', type: 'ball', seat: 2, isPlayer: true, s: 10, x: 0, height: 1 };
    const rival = routeEvent({ type: 'cue', seat: 2, cue }, 0, { resolves });
    assert.equal(rival.trigger, 'item.ball.use');
    assert.equal(rival.local, false);
    assert.equal(rival.at, 'cue');
    const mine = routeEvent({ type: 'cue', seat: 0, cue: { ...cue, seat: 0, isPlayer: false } }, 0, { resolves });
    assert.equal(mine.local, true);

    const pickup = routeEvent({ type: 'pickup', seat: 4, pickupIndex: 1 }, 0);
    assert.deepEqual([pickup.trigger, pickup.local, pickup.at, pickup.gainDb], ['item.pickup.smash', false, 'kart', -6]);
    assert.equal(routeEvent({ type: 'pickup', seat: 0 }, 0).local, true);
    assert.equal(routeEvent({ type: 'skyBox', seat: 0 }, 0).trigger, 'item.skybox.smash');
    assert.equal(routeEvent({ type: 'boost', seat: 3 }, 0), null, 'rival drift releases are not stung');
    assert.equal(routeEvent({ type: 'finish', seat: 0 }, 0), null, 'finish belongs to the director');
    assert.equal(routeEvent({ type: 'tone', name: 'go' }, 0).trigger, 'race.go');
    assert.equal(routeEvent({ type: 'tone', name: 'count' }, 0, { countOrder: 1 }).trigger, 'race.countdown.1');
  });

  it('splits bumps into walls and karts by latched state, with heavy versions', () => {
    assert.equal(bumpTrigger({ wallCooldown: 0.3, suspensionVelocity: -0.8 }).trigger, 'kart.wall.light');
    assert.equal(bumpTrigger({ wallCooldown: 0.29, suspensionVelocity: -2.2 }).trigger, 'kart.wall.heavy');
    assert.equal(bumpTrigger({ wallCooldown: 0, bumpVelocityX: 1.2, bumpVelocityS: 0 }).trigger, 'kart.bonk.light');
    assert.equal(bumpTrigger({ wallCooldown: 0.1, bumpVelocityX: 2, bumpVelocityS: 2.5 }).trigger, 'kart.bonk.heavy');
    const quiet = bumpTrigger({ wallCooldown: 0, bumpVelocityX: 0.5 });
    const loud = bumpTrigger({ wallCooldown: 0, bumpVelocityX: 3 });
    assert.ok(quiet.gainDb < loud.gainDb && loud.gainDb <= 0 && quiet.gainDb >= -12);
    const local = routeEvent({ type: 'bump', seat: 1 }, 1, { actor: { kart: { wallCooldown: 0.3, suspensionVelocity: -2.4 } } });
    assert.equal(local.trigger, 'kart.wall.heavy');
    const rival = routeEvent({ type: 'bump', seat: 2 }, 1);
    assert.deepEqual([rival.trigger, rival.local, rival.gainDb], ['kart.bonk.light', false, -6]);
  });

  it('picks the drift release by the grade in the feedback', () => {
    assert.equal(boostTrigger('PERFECT +0.9s'), 'kart.drift.release.perfect');
    assert.equal(boostTrigger('COMBO ×2 · PERFECT +0.9s'), 'kart.drift.release.perfect');
    assert.equal(boostTrigger('GOOD +0.5s'), 'kart.drift.release.good');
    const r = routeEvent({ type: 'boost', seat: 0 }, 0, { actor: { boost: { feedback: 'PERFECT +0.9s', pips: 3 } } });
    assert.equal(r.trigger, 'kart.drift.release.perfect');
    assert.ok(Math.abs(r.rate - 1.12) < 1e-9);
  });

  it('classifies notices and feedback labels', () => {
    assert.equal(classifyNotice('CRASH', true).trigger, 'sky.crash');
    assert.equal(classifyNotice('CRASH', false).trigger, 'kart.wall.heavy');
    assert.equal(classifyNotice('RAM!', true).trigger, 'sky.ram');
    assert.equal(classifyNotice('DOOR HIT').trigger, 'kart.fixture.hit');
    assert.equal(classifyNotice('BOX SHAKEN OFF').trigger, 'item.box.shake');
    assert.deepEqual(classifyNotice('RELAY INCOMING'), { ignore: true });
    assert.deepEqual(classifyNotice('SODA ×2'), { ignore: true });
    assert.equal(classifyNotice('SOMETHING NEW'), null);
    assert.deepEqual(classifyFeedback('OVER-REV').triggers, ['kart.launch.overrev']);
    assert.deepEqual(classifyFeedback('TRICK ×3 +1.2s'), { triggers: ['kart.air.trick', 'kart.boost.trick'], trickCount: 3 });
    assert.deepEqual(classifyFeedback('MEGA CELL +1.0s'), { ignore: true });
    assert.deepEqual(classifyFeedback('COMBO ×2 · GOOD +0.5s'), { ignore: true });
    assert.deepEqual(classifyFeedback('RAIL HIT'), { ignore: true });
  });
});
