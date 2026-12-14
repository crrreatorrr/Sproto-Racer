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

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const OFF_DB = -80;
const SAMPLE_EVERY = .1;          // s between surface samples
const SCRAPE_WINDOW = .3;         // s: a wall contact re-armed within this keeps the scrape going
const RIVAL_SQUEAL_RANGE = 40;    // m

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
  if (grade === 'PERFECT') return {db: -8, rate: 1.12};
  if (grade === 'GOOD') return {db: -11, rate: 1.06};
  return {db: -14, rate: 1};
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
  const pending = new Map();      // online one-shots waiting to hold for 2 ticks: key → {tick, ...}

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

  function stopAll(fadeS = .2) {
    for (const h of [roll, squeal, spark, scrape, rival]) { try { h?.stop?.(fadeS); } catch { /* gone */ } }
    roll = squeal = spark = scrape = rival = null;
    rollOn = null;
  }

  const loop = (trigger, opts = {}) => core.loop?.(trigger, {local: true, busPath: 'sfx.player', gainDb: OFF_DB, ...opts}) ?? null;
  const play = (trigger, opts = {}) => { try { core.play?.(trigger, {local: true, ...opts}); } catch { /* guarded */ } };

  // Online, a state edge must hold for 2 ticks before its one-shot plays (rollback can take it back).
  function edge(key, rising, holds, frame, fire) {
    if (!frame.online) { if (rising) fire(); return; }
    if (rising && !pending.has(key)) pending.set(key, frame.tick ?? 0);
    if (!pending.has(key)) return;
    if (!holds) { pending.delete(key); return; }
    if ((frame.tick ?? 0) - pending.get(key) >= 2) { pending.delete(key); fire(); }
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
    memo.surface = surfaceFor(track.id, sample?.section ?? 0, (k.x ?? 0) / half,
      {ice: memo.ice, wet: memo.wet, offroad: memo.offroad, x: k.x ?? 0});
  }

  function updateRoll(frame, a, dt) {
    const k = a.kart;
    const hover = hasHover(a.car);
    const onGround = k.grounded && !k.flying && !k.fall;
    const trigger = rollTrigger(memo.surface, {offroad: memo.offroad, hover});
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
    const k = a.kart, b = a.boost ?? {};
    const hover = hasHover(a.car);
    const onGround = k.grounded && !k.flying && !k.fall;
    // Chirp: the slide starts, or a new slide begins without a regrip in between.
    const sliding = !!k.sliding && onGround && !hover;
    const rising = sliding && (!memo.sliding || k.slideId !== memo.slideId);
    edge('drift', rising, sliding, frame, () => play('kart.drift.start', {seat: frame.localSeat}));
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
        squeal.setFilter?.(surface === 'wet' ? 1500 : 20000, .05);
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
    edge('splash', rising, memo.wet, frame,
      () => play('kart.splash', {seat: frame.localSeat, gainDb: -12 + 12 * clamp((speed - 8) / 40)}));
  }

  // P2: the nearest drifting rival within 40 m squeals in 3D.
  function updateRival(frame) {
    const actors = frame.actors ?? [];
    const models = frame.models ?? setup?.models ?? {};
    let best = null;
    for (let seat = 0; seat < actors.length; seat++) {
      const a = actors[seat];
      if (!a?.kart || seat === frame.localSeat || a === frame.local) continue;
      const k = a.kart;
      if (!k.sliding || !k.grounded || k.flying || (k.speed ?? 0) <= 6 || hasHover(a.car)) continue;
      const p = models[a.id]?.position;
      if (!p) continue;
      const d = core.spatial?.distanceTo ? core.spatial.distanceTo(p.x, p.y, p.z) : Infinity;
      if (d <= RIVAL_SQUEAL_RANGE && (!best || d < best.d)) best = {seat, d, p, k};
    }
    if (best && !rival) {
      rival = core.loop?.('kart.drift.loop', {local: false, seat: best.seat, preset: 'engine', busPath: 'sfx.rival',
        at: {x: best.p.x, y: best.p.y, z: best.p.z}, gainDb: OFF_DB}) ?? null;
    }
    if (!rival) return;
    if (best) {
      rival.setPosition?.(best.p.x, best.p.y, best.p.z);
      rival.setGain?.(squealDb(best.k.slipAngle ?? 0) - 6, .05);
    } else {
      rival.setGain?.(OFF_DB, .08);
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
    updateRival(frame);
  }

  function race(s) {
    stopAll(.1);
    resetMemo();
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
