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
//
// Per frame this allocates nothing: positions are written into scratch vectors (core.play and
// core.loop read `at` when called and keep no reference), the loops' option objects are only
// built when a loop starts, and the nearest-object scans fill fixed slots.
//
// Position stings: race.position.gain / .lose are played here, once per held change, and only
// here (the music director never plays them).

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
const INCOMING_DUCK = { music: -3, ambience: -3 };
// Music dips briefly under the place-change sting so it reads (music.js never plays it).
const POSITION_DUCK = { music: -3 };
const POSITION_ENV = { attack: 0.03, hold: 0.3, release: 0.3 };
const INCOMING_ENV = { attack: 0.05, hold: 0.2, release: 0.3 };
const NO_BOOST = Object.freeze({});
const RADIO_OPTS = Object.freeze({ local: true, busPath: 'voice' });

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
// A rival's bump within this time and distance of the local kart's own is the same contact: the
// local thud already covers it (two samples of one hit flam).
const SAME_CONTACT_S = 0.12;
const SAME_CONTACT_M = 6;

const vec = () => ({ x: 0, y: 0, z: 0 });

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
  const objectSeen = new Map(); // object id → { at, armed, type, key }
  const alive = new Set(); // object ids alive this frame (cleared every frame)
  let objectScanAt = -Infinity;
  let skyScanAt = -Infinity;
  // Nearest live objects / sky obstacles: fixed slots filled by the scans, read every frame.
  const objectChosen = slots(OBJECT_LOOP_MAX);
  const objectNear = slots(OBJECT_LOOP_MAX);
  const skyChosen = slots(SKY_OBSTACLE_MAX);
  const skyNear = slots(SKY_OBSTACLE_MAX);
  // Scratch positions (see the header): one per role, so a nested call never overwrites a live one.
  const pKart = vec(), pRoad = vec(), pMe = vec(), pEar = vec();
  const sky = { track: null, lane: null, layout: null, laneS: 0, lap: 0 };
  let localBumpAt = -Infinity;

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
      const vo = voiceOpts(entry, opts);
      vo.fallbackScale = opts.fallbackScale;
      vo.event = ev ?? undefined;
      handle = core?.play?.(trigger, vo) ?? null;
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
      busPath: opts.busPath ?? (own && entry ? busPathOf(entry, true) : undefined),
      priority: opts.priority ?? (own && entry ? entry.priority : undefined),
      gainDb: opts.gainDb ?? 0, rate: opts.rate,
    };
  }

  function duck(id, amounts, env) {
    try { core?.mixer?.duck?.(id, amounts, env); } catch { /* no mixer yet */ }
  }

  /**
   * Starts the loop `key` (call only when loops.get(key) is empty, so its options object is built
   * once, not every frame). Returns the handle or null.
   */
  function loopStart(key, trigger, opts) {
    if (!resolves(trigger)) return null;
    let h = null;
    try {
      opts.local = opts.local !== false;
      h = core?.loop?.(trigger, voiceOpts(entryOf(trigger), opts)) ?? null;
    } catch {
      h = null;
    }
    if (h) loops.set(key, h);
    return h;
  }

  function loopOff(key, fadeS = 0.15) {
    const h = loops.get(key);
    if (!h) return;
    loops.delete(key);
    try { h.stop?.(fadeS); } catch { /* ignore */ }
  }

  // Deleting the current entry while iterating a Map is safe.
  function stopLoops(prefix = '', fadeS = 0.15) {
    for (const key of loops.keys()) if (key.startsWith(prefix)) loopOff(key, fadeS);
  }

  function setPos(h, at) {
    try { h.setPosition?.(at.x, at.y, at.z); } catch { /* ignore */ }
  }

  // --- positions ---------------------------------------------------------------------------

  function kartAt(frame, seat, out = pKart) {
    const p = frame?.models?.[seat]?.position;
    if (p) {
      out.x = p.x; out.y = p.y + 0.6; out.z = p.z;
      return out;
    }
    const a = actorAt(frame, seat);
    return a ? roadAt(frame, a.kart.s, a.kart.x, (a.kart.y || 0) + 0.9, out) : null;
  }

  function roadAt(frame, s, x, height = 1, out = pRoad) {
    const track = frame?.track ?? setup?.track;
    if (!track || !Number.isFinite(s)) return null;
    try {
      const f = track.sampleInto ? track.sampleInto(s, x || 0, scratch) : track.sample?.(s, x || 0);
      const p = f?.position;
      if (!p) return null;
      out.x = p.x; out.y = p.y + (height || 0); out.z = p.z;
      return out;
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
    const c = frame?.camera?.position ?? kartAt(frame, frame?.localSeat ?? 0, pEar);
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
      if (ev?.type === 'bump' && (ev.seat == null || ev.seat === localSeat) && gate.accept(ev, frame?.tick)) localBumpAt = t;
    }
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
      const d = at ? distance(frame, at) : Infinity;
      if (d > range || (route.kind === 'bump' && t - localBumpAt <= SAME_CONTACT_S && sameContact(frame, at, localSeat))) {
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
    if (handle && route.kind === 'tone') duck('countdown');   // mixer DUCKS table: music −3 dB under each beep and GO
    if (!handle) gate.remember(ev, null, t);
  }

  // The rival is touching the local kart (its bump is the other half of the local one).
  function sameContact(frame, at, localSeat) {
    const me = kartAt(frame, localSeat, pMe);
    return !!me && Math.hypot(at.x - me.x, at.y - me.y, at.z - me.z) <= SAME_CONTACT_M;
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
    explainedAt = itemUseAt = localBumpAt = -Infinity;
    stopLoops();
    objectSeen.clear();
    clearSlots(objectChosen);
    clearSlots(skyChosen);
    objectScanAt = skyScanAt = -Infinity;
  }

  function freshMemo(frame) {
    return {
      seat: frame.localSeat, actors: frame.actors?.length ?? 0, elapsed: frame.elapsed ?? 0,
      ack: Object.create(null),
      position: null, positionSince: 0, positionShown: null, positionStungAt: -Infinity,
      lap: frame.view?.lap ?? null, splitAt: frame.view?.split?.at ?? null,
      ice: Infinity, wet: Infinity, radio: frame.radio || '', crossings: new Map(),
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
    const b = local.boost ?? NO_BOOST;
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
      if (!loops.has('state:incoming')) {
        loopStart('state:incoming', kind === 'cursor' ? 'item.incoming.cursor' : 'item.incoming.rocket',
          { local: true, rate: kind === 'cursor' ? 0.85 : 1 });
      }
      duck('incoming', INCOMING_DUCK, INCOMING_ENV);
    }

    // Shield: loop while up, pop when it goes.
    const shield = change(frame, 'shield', (a.shield || 0) > 0);
    if (memo.ack.shield) {
      if (!loops.has('state:shield')) loopStart('state:shield', 'item.shield.loop', { local: true, gainDb: -3 });
    } else loopOff('state:shield', 0.1);
    if (shield && !shield.to) play('item.shield.pop', { local: true }, null, t);

    // Slipstream hum, gain by draft.
    const draft = a.draft || 0;
    if (draft > 0.2 && !a.kart.flying) {
      const h = loops.get('state:draft');
      if (h) {
        try { h.setGain?.(-12 + 12 * draft, 0.08); } catch { /* ignore */ }
      } else loopStart('state:draft', 'kart.slipstream.loop', { local: true, gainDb: -12 + 12 * draft });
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
      clearSlots(skyChosen);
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
    if (k.skyCarve) {
      if (!loops.has('state:carve')) loopStart('state:carve', 'sky.carve', { local: true, gainDb: -6 });
    } else loopOff('state:carve', 0.2);

    crossings(frame, k, t);
    skyObstacles(frame, k, t);
  }

  /** The lap's sky layout under the kart, in the reused `sky` record, or null. */
  function skyLayout(frame, k) {
    const track = frame.track ?? setup?.track;
    const lane = track?.sky?.lanes?.[k.skyLane];
    if (!lane || !track.length) return null;
    const lap = lapOf(k.s, track.length);
    const layout = lane.layouts?.[lap - 1];
    if (!layout) return null;
    sky.track = track; sky.lane = lane; sky.layout = layout; sky.lap = lap;
    sky.laneS = k.s - Math.floor(k.s / track.length) * track.length;
    return sky;
  }

  // Numeric key of an obstacle of a lane's lap layout (no string per frame).
  const obstacleNum = (lane, lap, i) => ((lane + 1) * 1000 + lap) * 10000 + i;

  function crossings(frame, k, t) {
    const sky = skyLayout(frame, k);
    if (!sky) return;
    const obstacles = sky.layout.obstacles ?? [];
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      if (ob.type !== 'crossing' || sky.laneS < ob.warn || sky.laneS > ob.s + (ob.depth || 0)) continue;
      const key = obstacleNum(k.skyLane, sky.lap, i);
      const done = memo.crossings.get(key) ?? 0; // bit 1: warned, bit 2: flew by
      if (!(done & 1)) {
        memo.crossings.set(key, done | 1);
        play('sky.crossing.warn', { local: true }, null, t);
      }
      if (!(done & 2) && sky.laneS >= ob.s - 30) {
        memo.crossings.set(key, (memo.crossings.get(key) ?? 0) | 2);
        const me = kartAt(frame, frame.localSeat, pMe);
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
      clearSlots(skyNear);
      const obstacles = sky?.layout.obstacles ?? [];
      for (let i = 0; i < obstacles.length; i++) {
        const ob = obstacles[i];
        if (!SKY_OBSTACLE_LOOPS[ob.type]) continue;
        const d = Math.abs(ob.s - sky.laneS);
        if (d <= SKY_OBSTACLE_RANGE) offer(skyNear, ob, d, obstacleNum(k.skyLane, sky.lap, i));
      }
      // Keep the key strings of obstacles that stay chosen; make one only for a newly chosen one.
      for (let j = 0; j < skyNear.length; j++) {
        const n = skyNear[j];
        if (!n.item) continue;
        const same = findSlot(skyChosen, n.num);
        n.key = same ? same.key : 'sky:' + n.num;
      }
      for (let j = 0; j < skyChosen.length; j++) {
        const c = skyChosen[j];
        if (c.item && !findSlot(skyNear, c.num)) loopOff(c.key, 0.3);
      }
      copySlots(skyNear, skyChosen);
    }
    const me = kartAt(frame, frame.localSeat, pMe);
    for (let j = 0; j < skyChosen.length; j++) {
      const n = skyChosen[j];
      if (!n.item) continue;
      const at = roadAt(frame, n.item.s, n.item.x || 0, 0);
      if (!at) continue;
      if (me) at.y = me.y;
      const h = loops.get(n.key);
      if (h) setPos(h, at);
      else loopStart(n.key, SKY_OBSTACLE_LOOPS[n.item.type], { local: true, at, preset: 'world' });
    }
  }

  function hudDiffs(frame, t) {
    const view = frame.view;
    if (!view || frame.done) return;
    // Lap chime (the director plays race.lap.final on the final lap).
    if (memo.lap != null && view.lap > memo.lap) {
      const finalLap = frame.finalLap ?? (frame.mode !== 'test' && view.laps > 1 && view.lap === view.laps);
      if (!finalLap && play('race.lap', { local: true }, null, t)) duck('lap_sting');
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
        duck('position', POSITION_DUCK, POSITION_ENV);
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

  // Team radio lines are voice (AUDIO_SPEC §3): the squelches go on the voice bus and the music
  // takes the mixer's 'voice' duck (−6 dB) while a line is up.
  function radio(frame, t) {
    const text = frame.radio || '';
    const prev = memo.radio;
    memo.radio = text;
    if (text) duck('voice');
    if (text === prev) return;
    if (!prev) play('ui.radio.open', RADIO_OPTS, null, t);
    else if (!text) play('ui.radio.close', RADIO_OPTS, null, t);
    else play('ui.radio.line', RADIO_OPTS, null, t);
  }

  // P2: spatial loops on live item objects near the listener, the puck arming click and the
  // tow cable's hook.
  function objectLoops(frame, t) {
    const objects = setup?.runner?.world?.play?.objects;
    if (!Array.isArray(objects)) return;
    alive.clear();
    for (let i = 0; i < objects.length; i++) {
      const o = objects[i];
      if (!o || o.life <= 0) continue;
      alive.add(o.id);
      let seen = objectSeen.get(o.id);
      if (!seen) {
        objectSeen.set(o.id, (seen = { at: t, armed: false, type: o.type, key: 'obj:' + o.id }));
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
    for (const id of objectSeen.keys()) if (!alive.has(id)) objectSeen.delete(id);

    if (t - objectScanAt >= 0.1) {
      objectScanAt = t;
      clearSlots(objectNear);
      for (let i = 0; i < objects.length; i++) {
        const o = objects[i];
        if (!o || !(o.life > 0) || !OBJECT_LOOPS[o.type]) continue;
        const d = distance(frame, roadAt(frame, o.s, o.x, o.height ?? 1));
        if (d <= OBJECT_LOOP_RANGE) offer(objectNear, o, d, o.id);
      }
      for (let j = 0; j < objectChosen.length; j++) {
        const c = objectChosen[j];
        if (c.item && !findSlot(objectNear, c.num)) loopOff(c.key, 0.15);
      }
      for (let j = 0; j < objectNear.length; j++) {
        const n = objectNear[j];
        if (n.item) n.key = objectSeen.get(n.num)?.key ?? 'obj:' + n.num;
      }
      copySlots(objectNear, objectChosen);
    }
    for (let j = 0; j < objectChosen.length; j++) {
      const n = objectChosen[j];
      const o = n.item;
      if (!o) continue;
      if (!alive.has(o.id)) {
        loopOff(n.key, 0.15);
        n.item = null;
        continue;
      }
      const at = roadAt(frame, o.s, o.x, o.height ?? 1);
      if (!at) continue;
      const h = loops.get(n.key);
      if (h) setPos(h, at);
      else loopStart(n.key, OBJECT_LOOPS[o.type], { local: true, at, preset: 'item', gainDb: -4 });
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

// --- nearest-K slots (no allocation after creation) -----------------------------------------------

/** `n` reusable slots: { item, num, d, key }. An empty slot has item null. */
function slots(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ item: null, num: 0, d: Infinity, key: '' });
  return out;
}

function clearSlots(list) {
  for (let i = 0; i < list.length; i++) { list[i].item = null; list[i].d = Infinity; }
}

/** Keeps the nearest `list.length` items, nearest first (insertion into the fixed slots). */
function offer(list, item, d, num) {
  let i = list.length - 1;
  if (list[i].item && list[i].d <= d) return;
  while (i > 0 && (!list[i - 1].item || list[i - 1].d > d)) {
    const prev = list[i - 1];
    list[i].item = prev.item; list[i].d = prev.d; list[i].num = prev.num; list[i].key = prev.key;
    i--;
  }
  list[i].item = item; list[i].d = d; list[i].num = num; list[i].key = '';
}

function findSlot(list, num) {
  for (let i = 0; i < list.length; i++) if (list[i].item && list[i].num === num) return list[i];
  return null;
}

function copySlots(from, to) {
  for (let i = 0; i < from.length; i++) {
    to[i].item = from[i].item; to[i].d = from[i].d; to[i].num = from[i].num; to[i].key = from[i].key;
  }
}
