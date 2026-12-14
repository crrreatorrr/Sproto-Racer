// Runtime: what the local kart's tyres sound like — surface roll, drift chirp/squeal/sparks,
// wall scrape and puddle splash — plus the squeal of the nearest drifting rival.
// docs/audio/SOUND_ARCHITECTURE.md §11.1–11.2. Reads sim objects only; never writes to them.
// Every loop here is a core.loop handle: while its file is missing it stays silent and fetches nothing,
// and it starts by itself when the file is added and the asset index rebuilt.
import {CRUISE_SPEED} from '../driving.js';
import {driftGrade} from '../boost.js';
import {createTrackSample} from '../sim/track-core.js';
import {hasHover} from './engine-families.js';
import {surfaceFor, surfaceTrigger} from './surface-table.js';

const EMPTY = Object.freeze({});
const NONE = Object.freeze([]);
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const OFF_DB = -80;
const SAMPLE_EVERY = .1;          // s between surface samples
const SCRAPE_WINDOW = .3;         // s: a wall contact re-armed within this keeps the scrape going
const RIVAL_SQUEAL_RANGE = 40;    // m
const RIVAL_MOVE_FADE = .06;      // s: the rival squeal fades out before it jumps to another rival
const FILTER_STEP = .005;         // a lowpass write needs a .5 % change

// Constant results: sparks() is called every frame while a drift charges.
const SPARKS_NONE = Object.freeze({db: -14, rate: 1});
const SPARKS_GOOD = Object.freeze({db: -11, rate: 1.06});
const SPARKS_PERFECT = Object.freeze({db: -8, rate: 1.12});

/** Pure: roll loudness (dB) by speed (m/s). */
export function rollDb(speed) {
  return -30 + 24 * smoothstep(2, 45, speed);
}

/** Pure: drift squeal loudness (dB) by slip angle (rad). */
export function squealDb(slipAngle) {
  return -18 + 12 * clamp(Math.abs(slipAngle) / .5);
}

/** Pure: sparks {db, rate} by drift grade (null | 'GOOD' | 'PERFECT'). */
export function sparks(grade) {
  if (grade === 'PERFECT') return SPARKS_PERFECT;
  if (grade === 'GOOD') return SPARKS_GOOD;
  return SPARKS_NONE;
}

/** Pure: roll trigger for the local kart, or null when the kart should make no roll sound. */
export function rollTrigger(surface, {offroad = false, hover = false} = {}) {
  if (hover) return surface === 'wet' ? surfaceTrigger('wet') : null;
  return surfaceTrigger(surface, offroad && surface === 'gravel');
}

export function createTyreSystem(core) {
  const scratch = createTrackSample();
  let setup = null;
  let roll = null, rollOn = null;
  let squeal = null, spark = null, scrape = null, rival = null;
  const memo = {};
  const pending = new Map();      // online one-shots waiting to hold for 2 ticks: key → tick
  const surfaceFlags = {ice: false, wet: false, offroad: false, x: 0};   // reused by sampleSurface
  const rollOpts = {offroad: false, hover: false};                       // reused by updateRoll
  const rollPick = new Map();     // wanted roll trigger → the trigger that has a file (per race)
  let rivalSeat = -1, rivalLoud = false, rivalMove = 0;
  let squealHz = NaN;

  function resetMemo() {
    memo.sampleClock = 0;
    memo.surface = 'asphalt';
    memo.offroad = false;
    memo.wet = false;
    memo.ice = false;
    memo.sliding = false;
    memo.slideId = null;
    memo.wall = 0;
    memo.lastContact = -Infinity;
    memo.scrapeUntil = -Infinity;
    memo.clock = 0;
    memo.elapsed = -Infinity;
    memo.actors = -1;
    pending.clear();
  }
  resetMemo();

  function stopOne(h, fadeS) { try { h?.stop?.(fadeS); } catch { /* gone */ } }
  function stopAll(fadeS = .2) {
    if (!roll && !squeal && !spark && !scrape && !rival) return;   // called every frame with no local kart
    stopOne(roll, fadeS); stopOne(squeal, fadeS); stopOne(spark, fadeS); stopOne(scrape, fadeS); stopOne(rival, fadeS);
    roll = squeal = spark = scrape = rival = null;
    rollOn = null;
    rivalSeat = -1; rivalLoud = false; rivalMove = 0;
    squealHz = NaN;
  }

  // A surface whose loop has no file yet keeps the kart rolling on the nearest one that has: off-road →
  // gravel → asphalt. Without core.has (tests, old cores) the wanted trigger is used as is.
  function playableRoll(trigger) {
    if (typeof core.has !== 'function') return trigger;
    let pick = rollPick.get(trigger);
    if (pick !== undefined) return pick;
    pick = trigger;
    try {
      if (!core.has(trigger)) {
        if (trigger === 'kart.offroad' && core.has(surfaceTrigger('gravel'))) pick = surfaceTrigger('gravel');
        else if (core.has(surfaceTrigger('asphalt'))) pick = surfaceTrigger('asphalt');
      }
    } catch { pick = trigger; }
    rollPick.set(trigger, pick);
    return pick;
  }

  const loop = (trigger, opts = {}) => core.loop?.(trigger, {local: true, busPath: 'sfx.player', gainDb: OFF_DB, ...opts}) ?? null;
  const play = (trigger, opts = {}) => { try { core.play?.(trigger, {local: true, ...opts}); } catch { /* guarded */ } };

  // Online, a state edge must hold for 2 ticks before its one-shot plays (rollback can take it back).
  // Returns true when the one-shot should play now (no callback: this runs every frame).
  function edge(key, rising, holds, frame) {
    if (!frame.online) return rising;
    if (rising && !pending.has(key)) pending.set(key, frame.tick ?? 0);
    if (!pending.has(key)) return false;
    if (!holds) { pending.delete(key); return false; }
    if ((frame.tick ?? 0) - pending.get(key) >= 2) { pending.delete(key); return true; }
    return false;
  }

  function sampleSurface(frame, k) {
    const track = frame.track ?? setup?.track;
    if (!track) return;
    let sample = null;
    try {
      sample = track.sampleInto ? track.sampleInto(k.s, k.x, scratch) : track.sample?.(k.s, k.x);
    } catch { sample = null; }
    const half = Math.max(1, (sample?.width ?? 16) * .5);
    memo.ice = track.distanceToIce ? track.distanceToIce(k.s) === 0 : false;
    memo.wet = track.wetAt ? track.wetAt(k.s, k.x) > .025 : false;
    memo.offroad = !!k.offroad;
    surfaceFlags.ice = memo.ice; surfaceFlags.wet = memo.wet; surfaceFlags.offroad = memo.offroad; surfaceFlags.x = k.x ?? 0;
    memo.surface = surfaceFor(track.id, sample?.section ?? 0, (k.x ?? 0) / half, surfaceFlags);
  }

  function updateRoll(frame, a, dt) {
    const k = a.kart;
    const hover = hasHover(a.car);
    const onGround = k.grounded && !k.flying && !k.fall;
    rollOpts.offroad = memo.offroad; rollOpts.hover = hover;
    let trigger = rollTrigger(memo.surface, rollOpts);
    if (trigger && !hover) trigger = playableRoll(trigger);
    if (trigger && !roll) { roll = loop(trigger); rollOn = trigger; }
    else if (trigger && trigger !== rollOn && roll) { roll.swap?.(trigger, .15); rollOn = trigger; }
    if (!roll) return;
    const cruise = CRUISE_SPEED * (k.tuning?.speed ?? 1);
    const u = Math.max(0, (k.speed ?? 0) / cruise);
    const drifting = k.sliding && onGround;
    const tweak = drifting && memo.surface === 'gravel' ? 6 : drifting && memo.surface === 'ice' ? 4 : 0;
    const db = trigger && onGround ? rollDb(k.speed ?? 0) + tweak : OFF_DB;
    roll.setGain?.(db, onGround ? .05 : .027);
    roll.setRate?.(.8 + .35 * Math.min(u, 1.4), .08);
  }

  function updateDrift(frame, a) {
    const k = a.kart, b = a.boost ?? EMPTY;
    const hover = hasHover(a.car);
    const onGround = k.grounded && !k.flying && !k.fall;
    // Chirp: the slide starts, or a new slide begins without a regrip in between.
    const sliding = !!k.sliding && onGround && !hover;
    const rising = sliding && (!memo.sliding || k.slideId !== memo.slideId);
    if (edge('drift', rising, sliding, frame)) play('kart.drift.start', {seat: frame.localSeat});
    memo.sliding = sliding;
    memo.slideId = k.slideId;

    // Squeal. Loose and icy ground carry the slide in the roll loop instead.
    const surface = memo.surface;
    const squealing = sliding && (k.speed ?? 0) > 6 && surface !== 'gravel' && surface !== 'ice';
    if (squealing && !squeal) squeal = loop('kart.drift.loop');
    if (squeal) {
      const hard = surface === 'wood' || surface === 'metal';
      const db = squealDb(k.slipAngle ?? 0) + (surface === 'wet' ? -6 : 0) + (hard ? -3 : 0);
      squeal.setGain?.(squealing ? db : OFF_DB, squealing ? .04 : .06);
      if (squealing) {
        squeal.setRate?.((1 + .03 * (b.pips ?? 0)) * (hard ? 1.08 : 1), .05);
        const hz = surface === 'wet' ? 1500 : 20000;
        if (!(Math.abs(hz - squealHz) <= squealHz * FILTER_STEP)) { squealHz = hz; squeal.setFilter?.(hz, .05); }
      }
    }

    // Sparks while the drift charges.
    const charging = !!k.sliding && !k.flying && (b.meter ?? 0) > 0;
    if (charging && !spark) spark = loop('kart.drift.charge.loop');
    if (spark) {
      let grade = null;
      try { grade = charging ? driftGrade(b, k) : null; } catch { grade = null; }
      const s = sparks(grade);
      spark.setGain?.(charging ? s.db : OFF_DB, charging ? .04 : .08);
      if (charging) spark.setRate?.(s.rate, .05);
    }
  }

  function updateScrape(frame, a) {
    const k = a.kart;
    const cool = k.wallCooldown ?? 0;
    const now = memo.clock;
    // wallCooldown jumps back to .3 on each impact: a contact.
    if (cool > memo.wall + 1e-3) {
      if (now - memo.lastContact <= SCRAPE_WINDOW + .05) memo.scrapeUntil = now + SCRAPE_WINDOW;
      memo.lastContact = now;
    }
    memo.wall = cool;
    const on = now < memo.scrapeUntil && cool > 0 && (k.speed ?? 0) > 5 && !k.flying;
    if (on && !scrape) scrape = loop('kart.wall.scrape');
    if (scrape) scrape.setGain?.(on ? -6 + 6 * clamp((k.speed ?? 0) / 40) : OFF_DB, on ? .03 : .04);
  }

  function updateSplash(frame, a, wasWet) {
    const k = a.kart;
    const speed = k.speed ?? 0;
    const rising = memo.wet && !wasWet && speed > 8 && k.grounded && !k.flying;
    if (edge('splash', rising, memo.wet, frame)) {
      play('kart.splash', {seat: frame.localSeat, gainDb: -12 + 12 * clamp((speed - 8) / 40)});
    }
  }

  // P2: the nearest drifting rival within 40 m squeals in 3D. One loop follows whichever rival is
  // nearest; when that changes it fades out, moves, then comes back (a pan jump would click).
  function updateRival(frame, dt) {
    const actors = frame.actors ?? NONE;
    const models = frame.models ?? setup?.models ?? EMPTY;
    let best = -1, bestD = Infinity, bx = 0, by = 0, bz = 0, slip = 0;
    for (let seat = 0; seat < actors.length; seat++) {
      const a = actors[seat];
      if (!a?.kart || seat === frame.localSeat || a === frame.local) continue;
      const k = a.kart;
      if (!k.sliding || !k.grounded || k.flying || (k.speed ?? 0) <= 6 || hasHover(a.car)) continue;
      const p = models[a.id]?.position;
      if (!p) continue;
      const d = core.spatial?.distanceTo ? core.spatial.distanceTo(p.x, p.y, p.z) : Infinity;
      if (d <= RIVAL_SQUEAL_RANGE && d < bestD) { best = seat; bestD = d; bx = p.x; by = p.y; bz = p.z; slip = k.slipAngle ?? 0; }
    }
    if (best >= 0 && !rival) {
      rival = core.loop?.('kart.drift.loop', {local: false, seat: best, preset: 'engine', busPath: 'sfx.rival',
        at: {x: bx, y: by, z: bz}, gainDb: OFF_DB}) ?? null;
      rivalSeat = best; rivalLoud = false; rivalMove = 0;
    }
    if (!rival) return;
    if (best >= 0 && best !== rivalSeat) {
      if (rivalLoud) {
        rival.setGain?.(OFF_DB, RIVAL_MOVE_FADE / 3);
        rivalMove += dt;
        if (rivalMove < RIVAL_MOVE_FADE) return;
      }
      rivalSeat = best; rivalLoud = false; rivalMove = 0;
    }
    if (best >= 0) {
      rivalMove = 0;
      rival.setPosition?.(bx, by, bz);
      rival.setGain?.(squealDb(slip) - 6, .05);
      rivalLoud = true;
    } else if (rivalLoud) {
      rival.setGain?.(OFF_DB, .08);
      rivalLoud = false;
    }
  }

  function update(frame) {
    const a = frame?.local;
    if (!a?.kart) { stopAll(.15); return; }
    const count = frame.actors?.length ?? 0;
    if ((frame.elapsed ?? 0) < memo.elapsed - 1e-6 || count !== memo.actors) {
      const keep = {actors: count};
      resetMemo();
      memo.actors = keep.actors;
    }
    memo.elapsed = frame.elapsed ?? 0;
    const dt = frame.paused ? 0 : clamp(frame.dt ?? 1 / 60, 0, .1);
    memo.clock += dt;
    const k = a.kart;
    const wasWet = memo.wet;
    memo.sampleClock -= dt;
    if (memo.sampleClock <= 0 && !k.flying && !k.fall) {
      memo.sampleClock = SAMPLE_EVERY;
      sampleSurface(frame, k);
    }
    updateRoll(frame, a, dt);
    updateDrift(frame, a);
    updateScrape(frame, a);
    updateSplash(frame, a, wasWet);
    updateRival(frame, dt);
  }

  function race(s) {
    stopAll(.1);
    resetMemo();
    rollPick.clear();
    setup = s ?? null;
  }

  function menu() {
    stopAll(.2);
    resetMemo();
    setup = null;
  }

  function overlay(o) { if (o?.screen === 'lobby') stopAll(.2); }

  function dispose() {
    stopAll(.1);
    setup = null;
  }

  function debug() {
    return {surface: memo.surface, offroad: memo.offroad, wet: memo.wet, ice: memo.ice, roll: rollOn};
  }

  return {race, menu, update, overlay, dispose, debug};
}
