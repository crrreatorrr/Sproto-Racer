// Race sound effects: drained sim events, item cues and per-frame state diffs → triggers
// (docs/audio/SOUND_ARCHITECTURE.md §14). Runtime subsystem; the facade (audio.js) calls
//   race(setup)            at the end of raceReady (and on every restart)
//   events(queue, frame)   once per race frame, with the events and cues queued since the last
//   update(frame)          right after, once per race frame
//   menu(), dispose()
//
// Read-only: nothing here writes to a sim object, uses the sim RNG or samples per tick. Diffs
// read latched signals once per frame (QA §4e); online they must hold for two ticks
// (event-gate confirmDiff), and drained events go through the gate (cancel / late / once).

import { createTrackSample } from '../sim/track-core.js';
import { lapOf } from '../sim/sky.js';
import { pickupPreview } from '../items.js';
import { driftGrade } from '../boost.js';
import { createEventGate, cooldownMs } from './event-gate.js';
import { busPathOf } from './manifest.js';
import { STUN_HITS, classifyFeedback, classifyNotice, routeEvent } from './event-map.js';

const IMPACT_TRIGGERS = new Set([
  'kart.wall.heavy', 'kart.bonk.heavy', 'kart.spinout', 'kart.fixture.hit', 'item.obstacle.hit', 'kart.air.land.heavy', 'sky.crash',
]);
const IMPACT_DUCK = { music: -4, ambience: -3 };
const IMPACT_ENV = { attack: 0.03, hold: 0.15, release: 0.3 };

/** Live item objects that carry a spatial loop (P2), and their triggers. */
const OBJECT_LOOPS = Object.freeze({
  ball: 'item.ball.loop', cursor: 'item.cursor.loop', disc: 'item.disc.loop', ring: 'item.ring.loop',
  rocket: 'item.rocket.loop', cable: 'item.cable.loop', broom: 'item.broom.loop',
});
const SKY_OBSTACLE_LOOPS = Object.freeze({ fan: 'sky.obstacle.fan', sweeper: 'sky.obstacle.sweeper', shutter: 'sky.obstacle.shutter' });

const RIVAL_BUMP_RANGE = 40;
const RIVAL_EVENT_RANGE = 120;
const OBJECT_LOOP_RANGE = 60;
const OBJECT_LOOP_MAX = 3;
const SKY_OBSTACLE_RANGE = 80;
const SKY_OBSTACLE_MAX = 2;
const PUCK_ARM_S = 0.45;

export function createRaceSfx(core) {
  const gate = createEventGate();
  const scratch = createTrackSample();
  let setup = null;
  let memo = null; // local-seat diff memo
  let countOrder = 0;
  let splitBest = new Map(); // sector → best seconds, per track+mode
  let splitKey = '';
  let explainedAt = -Infinity; // last time a boost grant was explained (no pad sound then)
  let itemUseAt = -Infinity;
  const loops = new Map(); // key → LoopHandle
  const objectSeen = new Map(); // object id → { at, armed }
  let objectScanAt = -Infinity;
  let skyScanAt = -Infinity;
  let objectChosen = [];
  let skyChosen = [];

  // --- core access ---------------------------------------------------------------------------

  const byTrigger = () => {
    const m = core?.manifest?.byTrigger;
    return m && typeof m.get === 'function' ? m : null;
  };
  const resolves = (t) => {
    const m = byTrigger();
    return m ? m.has(t) : true;
  };
  const entryOf = (t) => byTrigger()?.get(t) ?? null;
  const nowS = (frame) => {
    try {
      const t = core?.now?.();
      if (Number.isFinite(t)) return t;
    } catch { /* no context */ }
    return frame?.now ?? 0;
  };

  function play(trigger, opts, ev, t) {
    if (!trigger) return null;
    const entry = entryOf(trigger);
    if (entry?.loop) return null; // a loop entry is never started as a one-shot
    if (byTrigger() && !entry) return null;
    const seatKey = opts.local ? 'l' : opts.seat ?? 'w';
    if (!gate.rateLimit((entry?.id ?? trigger) + ':' + seatKey, t, opts.cooldownMs ?? cooldownMs(trigger))) return null;
    let handle = null;
    try {
      handle = core?.play?.(trigger, { ...voiceOpts(entry, opts), fallbackScale: opts.fallbackScale, event: ev ?? undefined }) ?? null;
    } catch {
      handle = null;
    }
    if (ev) gate.remember(ev, handle, t);
    if (opts.local && IMPACT_TRIGGERS.has(trigger)) duck('impact', IMPACT_DUCK, IMPACT_ENV);
    return handle;
  }

  /**
   * Options for core.play / core.loop. voices.js pans only non-local voices, so a sound of the
   * local player's that happens somewhere on the road (a bounce, a blast, a flyby, a live object)
   * is sent as placed (local:false) but keeps its own bus and priority instead of sfx.rival's.
   */
  function voiceOpts(entry, opts) {
    const placed = !!opts.at;
    const own = placed && opts.local;
    return {
      seat: opts.seat, local: !!opts.local && !placed, at: opts.at ?? null, preset: placed ? opts.preset ?? 'item' : undefined,
      busPath: own && entry ? busPathOf(entry, true) : undefined,
      priority: opts.priority ?? (own && entry ? entry.priority : undefined),
      gainDb: opts.gainDb ?? 0, rate: opts.rate,
    };
  }

  function duck(id, amounts, env) {
    try { core?.mixer?.duck?.(id, amounts, env); } catch { /* no mixer yet */ }
  }

  function loopOn(key, trigger, opts, apply) {
    let h = loops.get(key);
    if (!h) {
      if (!resolves(trigger)) return null;
      try {
        h = core?.loop?.(trigger, voiceOpts(entryOf(trigger), { ...opts, local: opts.local !== false })) ?? null;
      } catch {
        h = null;
      }
      if (!h) return null;
      loops.set(key, h);
      return h;
    }
    if (apply) {
      try { apply(h); } catch { /* ignore */ }
    }
    return h;
  }

  function loopOff(key, fadeS = 0.15) {
    const h = loops.get(key);
    if (!h) return;
    loops.delete(key);
    try { h.stop?.(fadeS); } catch { /* ignore */ }
  }

  function stopLoops(prefix = '') {
    for (const key of [...loops.keys()]) if (key.startsWith(prefix)) loopOff(key);
  }

  // --- positions ---------------------------------------------------------------------------

  function kartAt(frame, seat) {
    const p = frame?.models?.[seat]?.position;
    if (p) return { x: p.x, y: p.y + 0.6, z: p.z };
    const a = actorAt(frame, seat);
    return a ? roadAt(frame, a.kart.s, a.kart.x, (a.kart.y || 0) + 0.9) : null;
  }

  function roadAt(frame, s, x, height = 1) {
    const track = frame?.track ?? setup?.track;
    if (!track || !Number.isFinite(s)) return null;
    try {
      const f = track.sampleInto ? track.sampleInto(s, x || 0, scratch) : track.sample?.(s, x || 0);
      const p = f?.position;
      return p ? { x: p.x, y: p.y + (height || 0), z: p.z } : null;
    } catch {
      return null;
    }
  }

  function distance(frame, at) {
    if (!at) return Infinity;
    try {
      const d = core?.spatial?.distanceTo?.(at.x, at.y, at.z);
      if (Number.isFinite(d)) return d;
    } catch { /* fall through */ }
    const c = frame?.camera?.position ?? kartAt(frame, frame?.localSeat ?? 0);
    return c ? Math.hypot(at.x - c.x, at.y - c.y, at.z - c.z) : Infinity;
  }

  function actorAt(frame, seat) {
    const list = frame?.actors;
    if (!list || seat == null) return null;
    const a = list[seat];
    if (a && (a.id == null || a.id === seat)) return a;
    for (let i = 0; i < list.length; i++) if (list[i].id === seat) return list[i];
    return null;
  }

  // --- drained events ----------------------------------------------------------------------

  function events(list, frame) {
    if (!list || !list.length) return;
    const t = nowS(frame);
    const localSeat = frame?.localSeat ?? setup?.runner?.localSeat ?? 0;
    gate.scan(list);
    for (let i = 0; i < list.length; i++) {
      const ev = list[i];
      try {
        if (ev?.type === 'cancel') {
          gate.cancel(ev, t);
          continue;
        }
        if (!gate.accept(ev, frame?.tick)) continue;
        handleEvent(ev, frame, localSeat, t);
      } catch {
        /* one bad event never stops the rest */
      }
    }
  }

  function handleEvent(ev, frame, localSeat, t) {
    const seat = ev.type === 'cue' ? ev.cue?.seat ?? ev.seat : ev.seat;
    const route = routeEvent(ev, localSeat, { resolves, actor: actorAt(frame, seat), countOrder });
    if (ev.type === 'tone' && ev.name === 'count') countOrder++;
    if (!route) {
      gate.remember(ev, null, t);
      return;
    }
    let at = null;
    if (!route.local) {
      if (route.at === 'kart') at = kartAt(frame, seat);
      else if (route.at === 'cue') at = cueAt(frame, ev.cue, seat);
      const range = route.kind === 'bump' ? RIVAL_BUMP_RANGE : RIVAL_EVENT_RANGE;
      if (!at || distance(frame, at) > range) {
        gate.remember(ev, null, t);
        return;
      }
    } else if (route.at === 'cue' && placedPhase(ev.cue?.phase)) {
      // Bounces, blasts, sweeps and intercepts happen where the object is, not in the cockpit.
      at = cueAt(frame, ev.cue, seat);
    }
    const opts = { seat, local: route.local, at, gainDb: route.gainDb ?? 0, rate: route.rate, preset: 'item' };
    if (route.kind === 'boost' || route.kind === 'tone') explainedAt = t;
    if (route.kind === 'cue' && route.local && (route.phase === 'use' || route.phase === 'hit')) {
      explainedAt = t;
      if (route.phase === 'use') itemUseAt = t;
    }
    const handle = play(route.trigger, opts, ev, t);
    for (const layer of route.layers ?? []) play(layer, opts, ev, t);
    if (route.kind === 'cue' && route.local && route.phase === 'hit' && STUN_HITS.has(route.type)) duck('impact', IMPACT_DUCK, IMPACT_ENV);
    if (!handle) gate.remember(ev, null, t);
  }

  function placedPhase(phase) {
    return phase === 'bounce' || phase === 'blast' || phase === 'clear' || phase === 'intercept';
  }

  function cueAt(frame, cue, seat) {
    if (cue && Number.isFinite(cue.s)) return roadAt(frame, cue.s, cue.x, cue.height ?? 1);
    return kartAt(frame, seat);
  }

  // --- per-frame diffs (local seat) ----------------------------------------------------------

  function resetMemo() {
    memo = null;
    gate.resetDiffs();
    explainedAt = itemUseAt = -Infinity;
    stopLoops();
    objectSeen.clear();
    objectChosen = [];
    skyChosen = [];
    objectScanAt = skyScanAt = -Infinity;
  }

  function freshMemo(frame) {
    return {
      seat: frame.localSeat, actors: frame.actors?.length ?? 0, elapsed: frame.elapsed ?? 0,
      ack: Object.create(null),
      position: null, positionSince: 0, positionShown: null, positionStungAt: -Infinity,
      lap: frame.view?.lap ?? null, splitAt: frame.view?.split?.at ?? null,
      ice: Infinity, wet: Infinity, radio: frame.radio || '', crossings: new Set(),
      touchdownAt: -Infinity, levels: Object.create(null), pending: Object.create(null),
    };
  }

  /**
   * A confirmed change of a latched value: `{from, to}` once per change, else null. The first
   * sight of a key only records it. Online, the new value must hold on two ticks.
   */
  function change(frame, key, value) {
    const ack = memo.ack;
    if (!(key in ack)) {
      ack[key] = value;
      return null;
    }
    const from = ack[key];
    if (!gate.confirmDiff(key, value !== from, frame.tick, !!frame.online)) return null;
    gate.confirmDiff(key, false, frame.tick); // re-arm for the next change
    ack[key] = value;
    return { from, to: value };
  }

  /**
   * True once each time `value` jumps by more than `step` since the last frame (a timer that is
   * re-armed, a decaying level that is kicked). Online the jump must still stand on a later tick:
   * a rollback that undoes it brings the value back to where it was, and the jump is forgotten.
   */
  function rise(frame, key, value, step) {
    const last = memo.levels[key];
    memo.levels[key] = value;
    if (last != null && value > last + step) memo.pending[key] = { tick: frame.tick, base: last };
    const p = memo.pending[key];
    if (!p) return false;
    if (frame.online && !(frame.tick > p.tick)) return false;
    memo.pending[key] = null;
    return !frame.online || value > p.base + step / 2;
  }

  function update(frame) {
    if (!frame) return;
    const t = nowS(frame);
    const local = frame.local ?? actorAt(frame, frame.localSeat);
    if (!memo || memo.seat !== frame.localSeat || memo.actors !== (frame.actors?.length ?? 0)
      || (frame.elapsed ?? 0) < memo.elapsed - 1e-6) {
      resetMemo();
      memo = freshMemo(frame);
    }
    memo.elapsed = frame.elapsed ?? 0;
    if (!local || !local.kart) return;
    const k = local.kart;
    const b = local.boost ?? {};
    const racing = !(frame.countdown > 0);

    try { notices(frame, local, k, t); } catch { /* guarded */ }
    try { feedback(frame, b, t); } catch { /* guarded */ }
    if (racing) {
      try { kartDiffs(frame, k, b, t); } catch { /* guarded */ }
      try { itemDiffs(frame, local, t); } catch { /* guarded */ }
      try { skyDiffs(frame, k, b, t); } catch { /* guarded */ }
      try { hudDiffs(frame, t); } catch { /* guarded */ }
      try { hazards(frame, k, t); } catch { /* guarded */ }
      try { objectLoops(frame, t); } catch { /* guarded */ }
    }
    try { radio(frame, t); } catch { /* guarded */ }
  }

  // A notice is new when noticeTime rises (notify() sets it to 1.3; it decays 1/s), so a
  // repeated CRASH sounds again. A replay nudging it by a tick or two does not.
  function notices(frame, a, k, t) {
    if (!rise(frame, 'notice', a.noticeTime || 0, 0.1)) return;
    const res = classifyNotice(a.notice, !!k.flying);
    if (!res?.trigger) return;
    if (res.trigger === 'kart.slipstream.release') explainedAt = t;
    play(res.trigger, { local: true }, null, t);
  }

  function feedback(frame, b, t) {
    if (!rise(frame, 'feedback', b.feedbackTime || 0, 0.1)) return;
    const res = classifyFeedback(b.feedback);
    if (!res?.triggers) return;
    explainedAt = t;
    const rate = res.trickCount ? 1 + 0.08 * (Math.min(3, res.trickCount) - 1) : undefined;
    for (const trigger of res.triggers) play(trigger, { local: true, rate }, null, t);
  }

  function kartDiffs(frame, k, b, t) {
    const flying = !!k.flying;
    // Air: leaving the ground (not a drift hop, not a catapult), hops, landings.
    const grounded = change(frame, 'grounded', !!k.grounded);
    if (grounded && !grounded.to && !flying && !k.hopping && (k.vy || 0) > 2) play('kart.air.launch', { local: true }, null, t);
    const hop = change(frame, 'hopping', !!k.hopping);
    if (hop && hop.to && !flying) play('kart.air.hop', { local: true }, null, t);
    const land = change(frame, 'lastAirTime', k.lastAirTime || 0);
    if (land && k.grounded && !flying && land.to >= 0.2 && t - memo.touchdownAt > 0.6) {
      const air = land.to;
      if (air < 0.35) play('kart.air.land.light', { local: true, gainDb: -9 + 9 * Math.min(1, air / 0.35) }, null, t);
      else play('kart.air.land.heavy', { local: true, gainDb: -6 + 6 * Math.min(1, air / 1.2) }, null, t);
    }

    // Drift charge ticks.
    let grade = null;
    try { grade = k.sliding ? driftGrade(b, k) : null; } catch { grade = null; }
    const g = change(frame, 'grade', grade);
    if (g && g.to === 'GOOD' && !g.from) play('kart.drift.charge.good', { local: true }, null, t);
    else if (g && g.to === 'PERFECT') play('kart.drift.charge.perfect', { local: true }, null, t);

    // Boost tier 2 (super) and boosts with no other source (pads, Express Lane strips).
    const tier = change(frame, 'tier2', (b.tier || 0) >= 2);
    if (tier && tier.to && !flying && t - itemUseAt > 0.3) {
      play('kart.boost.super', { local: true }, null, t);
      explainedAt = t;
    }
    if (rise(frame, 'ignition', b.ignition ?? 0, 0.3) && !flying && t - explainedAt > 0.15) {
      play(onStrip(k) ? 'kart.boost.strip' : 'kart.boost.pad', { local: true }, null, t);
    }

    // Stun, fall, respawn.
    const stun = k.stunRemaining || 0;
    if (rise(frame, 'stun', stun, 0.05)) {
      if (stun > 0.5) {
        play('kart.spinout', { local: true }, null, t);
        play('kart.stun', { local: true, gainDb: -6 }, null, t);
      } else play('kart.stun', { local: true }, null, t);
    }
    const fall = change(frame, 'fall', !!k.fall);
    if (fall && fall.to) play('kart.fall', { local: true }, null, t);
    const rescues = change(frame, 'rescues', k.rescues || 0);
    if (rescues && rescues.to > rescues.from) play('kart.respawn', { local: true }, null, t);
  }

  // An Express Lane strip under the kart (the boost came from it, not from a track pad).
  function onStrip(k) {
    const objects = setup?.runner?.world?.play?.objects;
    const length = (setup?.track ?? null)?.length || Infinity;
    if (!Array.isArray(objects)) return false;
    for (let i = 0; i < objects.length; i++) {
      const o = objects[i];
      if (o?.type !== 'strip' || !(o.life > 0)) continue;
      let ds = Math.abs(o.s - k.s);
      if (Number.isFinite(length)) ds = Math.min(ds, Math.abs(length - ds));
      if (ds < 4 && Math.abs((o.x || 0) - (k.x || 0)) < 3) return true;
    }
    return false;
  }

  function itemDiffs(frame, a, t) {
    // Roulette: a tick per preview step, a reveal when it settles.
    const r = a.roulette;
    const roll = change(frame, 'roulette', r ? r.started : null);
    if (roll && roll.to != null) {
      memo.preview = null;
      play('item.roulette.tick', { local: true }, null, t);
    } else if (roll && roll.to == null && roll.from != null) {
      play('item.roulette.reveal', { local: true }, null, t);
    }
    if (r) {
      let step = null;
      try { step = pickupPreview(r, frame.elapsed ?? 0); } catch { step = null; }
      if (memo.preview != null && step !== memo.preview) {
        const progress = Math.max(0, Math.min(1, ((frame.elapsed ?? 0) - r.started) / 1.5));
        play('item.roulette.tick', { local: true, rate: 1 + 0.3 * progress, cooldownMs: 30 }, null, t);
      }
      memo.preview = step;
    }

    // Incoming warning (RELAY → rocket, CURSOR → cursor at .85).
    const incoming = a.incoming || '';
    const inc = change(frame, 'incoming', incoming.startsWith('RELAY') ? 'rocket' : incoming.startsWith('CURSOR') ? 'cursor' : '');
    if (inc) loopOff('state:incoming', 0.2);
    const kind = memo.ack.incoming;
    if (kind) {
      loopOn('state:incoming', 'item.incoming.' + kind, { local: true, rate: kind === 'cursor' ? 0.85 : 1 });
      duck('incoming', { music: -3, ambience: -3 }, { attack: 0.05, hold: 0.2, release: 0.3 });
    }

    // Shield: loop while up, pop when it goes.
    const shield = change(frame, 'shield', (a.shield || 0) > 0);
    if (memo.ack.shield) loopOn('state:shield', 'item.shield.loop', { local: true, gainDb: -3 });
    else loopOff('state:shield', 0.1);
    if (shield && !shield.to) play('item.shield.pop', { local: true }, null, t);

    // Slipstream hum, gain by draft.
    const draft = a.draft || 0;
    if (draft > 0.2 && !a.kart.flying) {
      loopOn('state:draft', 'kart.slipstream.loop', { local: true, gainDb: -12 + 12 * draft }, (h) => h.setGain?.(-12 + 12 * draft, 0.08));
    } else loopOff('state:draft', 0.25);
  }

  function skyDiffs(frame, k, b, t) {
    const fly = change(frame, 'flying', !!k.flying);
    if (fly && fly.to) {
      play('sky.catapult', { local: true }, null, t);
      explainedAt = t;
    } else if (fly && !fly.to) {
      memo.touchdownAt = t;
      play('sky.touchdown', { local: true }, null, t);
      stopLoops('sky:');
      loopOff('state:carve');
    }
    if (!k.flying) {
      memo.ack.skyCells = b.skyCells || 0;
      memo.ack.skyTier = b.skyTier || 0;
      return;
    }
    const cells = change(frame, 'skyCells', b.skyCells || 0);
    if (cells && cells.to > cells.from) {
      explainedAt = t;
      const mega = /^MEGA CELL/.test(b.feedback || '');
      const scale = 1 + 0.06 * Math.min(10, b.skyChain || 0);
      play(mega ? 'sky.mega' : 'sky.cell', { local: true, rate: mega ? undefined : Math.min(1.6, scale), fallbackScale: scale }, null, t);
    }
    const tier = change(frame, 'skyTier', b.skyTier || 0);
    if (tier && tier.to > tier.from) {
      const scale = 1 + 0.06 * tier.to;
      play('sky.tier.up', { local: true, rate: scale, fallbackScale: scale }, null, t);
    } else if (tier && tier.to < tier.from) play('sky.tier.down', { local: true }, null, t);
    const roll = change(frame, 'rolling', (k.rollTime || 0) > 0);
    if (roll && roll.to) play('sky.roll', { local: true }, null, t);
    const scrape = change(frame, 'skyScrape', (k.skyScrape || 0) > 0.2);
    if (scrape && scrape.to) play('sky.scrape', { local: true }, null, t);
    if (k.skyCarve) loopOn('state:carve', 'sky.carve', { local: true, gainDb: -6 });
    else loopOff('state:carve', 0.2);

    crossings(frame, k, t);
    skyObstacles(frame, k, t);
  }

  function skyLayout(frame, k) {
    const track = frame.track ?? setup?.track;
    const lane = track?.sky?.lanes?.[k.skyLane];
    if (!lane || !track.length) return null;
    const layout = lane.layouts?.[lapOf(k.s, track.length) - 1];
    if (!layout) return null;
    return { track, lane, layout, laneS: k.s - Math.floor(k.s / track.length) * track.length, lap: lapOf(k.s, track.length) };
  }

  function crossings(frame, k, t) {
    const sky = skyLayout(frame, k);
    if (!sky) return;
    const obstacles = sky.layout.obstacles ?? [];
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      if (ob.type !== 'crossing' || sky.laneS < ob.warn || sky.laneS > ob.s + (ob.depth || 0)) continue;
      const key = k.skyLane + ':' + sky.lap + ':' + i;
      if (!memo.crossings.has(key + ':warn')) {
        memo.crossings.add(key + ':warn');
        play('sky.crossing.warn', { local: true }, null, t);
      }
      if (!memo.crossings.has(key + ':flyby') && sky.laneS >= ob.s - 30) {
        memo.crossings.add(key + ':flyby');
        const me = kartAt(frame, frame.localSeat);
        const at = roadAt(frame, ob.s + (ob.depth || 0) / 2, 0, 0);
        if (at && me) at.y = me.y + 4;
        play('sky.crossing.' + ob.variant, { local: true, at, preset: 'flyby' }, null, t);
      }
    }
  }

  // P2: spatial loops on the nearest fan / sweeper / shutter of the lap's layout.
  function skyObstacles(frame, k, t) {
    if (t - skyScanAt >= 0.15) {
      skyScanAt = t;
      const sky = skyLayout(frame, k);
      const near = [];
      const obstacles = sky?.layout.obstacles ?? [];
      for (let i = 0; i < obstacles.length; i++) {
        const ob = obstacles[i];
        const trigger = SKY_OBSTACLE_LOOPS[ob.type];
        if (!trigger) continue;
        const d = Math.abs(ob.s - sky.laneS);
        if (d <= SKY_OBSTACLE_RANGE) near.push({ key: 'sky:' + k.skyLane + ':' + sky.lap + ':' + i, trigger, ob, d });
      }
      near.sort((x, y) => x.d - y.d);
      skyChosen = near.slice(0, SKY_OBSTACLE_MAX);
      const keep = new Set(skyChosen.map((n) => n.key));
      for (const key of [...loops.keys()]) if (key.startsWith('sky:') && !keep.has(key)) loopOff(key, 0.3);
    }
    const me = kartAt(frame, frame.localSeat);
    for (const n of skyChosen) {
      const at = roadAt(frame, n.ob.s, n.ob.x || 0, 0);
      if (!at) continue;
      if (me) at.y = me.y;
      loopOn(n.key, n.trigger, { local: true, at, preset: 'world' }, (h) => h.setPosition?.(at.x, at.y, at.z));
    }
  }

  function hudDiffs(frame, t) {
    const view = frame.view;
    if (!view || frame.done) return;
    // Lap chime (the director plays race.lap.final on the final lap).
    if (memo.lap != null && view.lap > memo.lap) {
      const finalLap = frame.finalLap ?? (frame.mode !== 'test' && view.laps > 1 && view.lap === view.laps);
      if (!finalLap) play('race.lap', { local: true }, null, t);
    }
    memo.lap = view.lap;
    // Sector split: ahead when at or under the best for that sector this session.
    const split = view.split;
    if (split && split.at !== memo.splitAt) {
      const key = (frame.track?.id ?? setup?.track?.id ?? '') + ':' + (frame.mode ?? '');
      if (key !== splitKey) {
        splitKey = key;
        splitBest = new Map();
      }
      const best = splitBest.get(split.sector);
      const ahead = best == null || split.seconds <= best;
      if (best == null || split.seconds < best) splitBest.set(split.sector, split.seconds);
      play(ahead ? 'race.split.ahead' : 'race.split.behind', { local: true }, null, t);
    }
    memo.splitAt = split ? split.at : null;
    // Position stings: Quick Race only, once the place holds .25 s, at most every .4 s.
    if (frame.mode === 'race' && view.position != null) {
      if (memo.positionShown == null) memo.positionShown = view.position;
      if (view.position !== memo.position) {
        memo.position = view.position;
        memo.positionSince = t;
      }
      if (memo.position !== memo.positionShown && t - memo.positionSince >= 0.25 && t - memo.positionStungAt >= 0.4) {
        const gain = memo.position < memo.positionShown;
        memo.positionShown = memo.position;
        memo.positionStungAt = t;
        play(gain ? 'race.position.gain' : 'race.position.lose', { local: true, gainDb: frame.battleSeat >= 0 ? 2 : 0 }, null, t);
      }
    }
  }

  function hazards(frame, k, t) {
    const track = frame.track ?? setup?.track;
    if (!track || k.flying || k.fall) {
      memo.ice = memo.wet = Infinity;
      return;
    }
    const ice = track.distanceToIce?.(k.s) ?? Infinity;
    const wet = track.distanceToWet?.(k.s) ?? Infinity;
    if (memo.ice >= 60 && ice < 60 && ice > 0) play('race.hazard.ice', { local: true }, null, t);
    if (memo.wet >= 48 && wet < 48 && wet > 0) play('race.hazard.wet', { local: true }, null, t);
    memo.ice = ice;
    memo.wet = wet;
  }

  function radio(frame, t) {
    const text = frame.radio || '';
    const prev = memo.radio;
    memo.radio = text;
    if (text) duck('radio', { music: -3 }, { attack: 0.1, hold: 0.2, release: 0.4 });
    if (text === prev) return;
    if (!prev) play('ui.radio.open', { local: true }, null, t);
    else if (!text) play('ui.radio.close', { local: true }, null, t);
    else play('ui.radio.line', { local: true }, null, t);
  }

  // P2: spatial loops on live item objects near the listener, the puck arming click and the
  // tow cable's hook.
  function objectLoops(frame, t) {
    const objects = setup?.runner?.world?.play?.objects;
    if (!Array.isArray(objects)) return;
    const alive = new Set();
    for (let i = 0; i < objects.length; i++) {
      const o = objects[i];
      if (!o || o.life <= 0) continue;
      alive.add(o.id);
      let seen = objectSeen.get(o.id);
      if (!seen) {
        objectSeen.set(o.id, (seen = { at: t, armed: false, type: o.type }));
        if (o.type === 'cable') {
          const at = roadAt(frame, o.s, o.x, o.height ?? 2);
          const local = o.owner?.id === frame.localSeat;
          if (local || (at && distance(frame, at) <= RIVAL_EVENT_RANGE)) {
            play('item.cable.hook', { local, seat: o.owner?.id, at: local ? null : at, rate: 1.2 }, null, t);
          }
        }
      }
      if (o.type === 'puck' && !seen.armed && t - seen.at >= PUCK_ARM_S) {
        seen.armed = true;
        const at = roadAt(frame, o.s, o.x, o.height ?? 0.3);
        if (at && distance(frame, at) <= OBJECT_LOOP_RANGE) play('item.puck.arm', { local: true, at }, null, t);
      }
    }
    for (const id of [...objectSeen.keys()]) if (!alive.has(id)) objectSeen.delete(id);

    if (t - objectScanAt >= 0.1) {
      objectScanAt = t;
      const near = [];
      for (let i = 0; i < objects.length; i++) {
        const o = objects[i];
        const trigger = o && o.life > 0 ? OBJECT_LOOPS[o.type] : null;
        if (!trigger) continue;
        const at = roadAt(frame, o.s, o.x, o.height ?? 1);
        const d = distance(frame, at);
        if (d <= OBJECT_LOOP_RANGE) near.push({ o, trigger, d });
      }
      near.sort((x, y) => x.d - y.d);
      objectChosen = near.slice(0, OBJECT_LOOP_MAX).map((n) => n.o);
      const keep = new Set(objectChosen.map((o) => 'obj:' + o.id));
      for (const key of [...loops.keys()]) if (key.startsWith('obj:') && !keep.has(key)) loopOff(key, 0.15);
    }
    for (const o of objectChosen) {
      if (!alive.has(o.id)) {
        loopOff('obj:' + o.id, 0.15);
        continue;
      }
      const at = roadAt(frame, o.s, o.x, o.height ?? 1);
      if (!at) continue;
      loopOn('obj:' + o.id, OBJECT_LOOPS[o.type], { local: true, at, preset: 'item', gainDb: -4 }, (h) => h.setPosition?.(at.x, at.y, at.z));
    }
  }

  return {
    race(next) {
      setup = next ?? null;
      gate.reset();
      resetMemo();
      countOrder = 0; // the countdown beeps of this start (not reset by the first frame's memo)
      const key = (next?.track?.id ?? '') + ':' + (next?.mode ?? '');
      if (key !== splitKey) {
        splitKey = key;
        splitBest = new Map();
      }
    },
    menu() {
      stopLoops();
      setup = null;
      memo = null;
    },
    events,
    update,
    dispose() {
      stopLoops();
      setup = null;
      memo = null;
    },
    /** For tests and debug(): the live loop keys. */
    debug() {
      return { loops: [...loops.keys()], countOrder };
    },
  };
}
