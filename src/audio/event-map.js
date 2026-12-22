// Game signals → manifest trigger strings (docs/audio/SOUND_ARCHITECTURE.md §5.2, §14.3).
//
// Pure: no DOM, no three, no JSON. The manifest is not imported here; functions that need to
// know whether a trigger exists take a `resolves(trigger) → boolean` predicate instead.
// tests/audio-coverage.test.js checks every string below against the manifest.

/** Legacy race-fx tone names (`audio.tone(name)`) → triggers. The synth tone stays the fallback. */
export const LEGACY_TONES = Object.freeze({
  count: 'race.countdown.3',
  go: 'race.go',
  click: 'ui.confirm',
  boost: 'kart.drift.release.good',
  bump: 'kart.wall.heavy',
  launch: 'sky.catapult',
  cell: 'sky.cell',
  mega: 'sky.mega',
  tier: 'sky.tier.up',
  crash: 'sky.crash',
  final: 'race.lap.final',
});

/** Paddock story cutscenes → story stingers (played by the music director). */
export const STORY = Object.freeze({
  c3: 'story.clockpart',
  c5: 'story.clockpart',
  c7: 'story.clockpart',
  c9: 'story.spacetime',
});

export function storyTrigger(cutscene) {
  return STORY[cutscene] ?? null;
}

/**
 * The sim beeps 'count' twice (2, 1) and then 'go'; main.js plays the first beep (3) itself
 * through `audio.tone('count')`. `order` is how many sim count beeps came before this one.
 */
export function countdownTrigger(order) {
  return order <= 0 ? 'race.countdown.2' : 'race.countdown.1';
}

// ---------------------------------------------------------------------------------------------
// Item cues: `phase:type` from gameplay-core's onVisualCue (or `{type:'cue'}` events online).

/** Every item model (src/items.js ITEMS order). */
export const ITEM_MODELS = Object.freeze([
  'soda', 'ball', 'bubble', 'slip', 'box', 'cursor', 'speaker', 'spool', 'triple', 'strip',
  'disc', 'fan', 'lob', 'ring', 'puck', 'broom', 'spring', 'siphon', 'rocket', 'comet',
]);

// Cues with a fixed trigger, whatever the manifest says about the generic fallback.
const CUE_ALIAS = Object.freeze({
  'hit:obstacle': 'item.obstacle.hit',
  'block:siphon': 'item.siphon.block',
});

/**
 * Cues that make no sound of their own, each with the reason. A cue that resolves to nothing
 * must be listed here (tests/audio-coverage.test.js).
 */
export const CUE_IGNORE = Object.freeze({
  'use:broom': 'the Broom Bot deploy is the 150 ms fade-in of its object loop (item.broom.loop)',
  'bounce:bolt': 'confetti bolts hitting a barrier: no bounce sound of their own',
  'bounce:lightbolt': 'blaster bolts hitting a barrier: no bounce sound of their own',
  'bounce:ring': 'the Return Ring hitting a barrier: no bounce sound of its own',
  'bounce:cursor': 'the Homing Cursor hitting a barrier: no bounce sound of its own',
  'bounce:rocket': 'the Relay Rocket hitting a barrier: no bounce sound of its own',
  'bounce:lob': 'a Jelly Lob bursts (blast:lob) instead of bouncing',
  'pickup:pickup': 'item boxes are the {type:"pickup"} event, not a cue',
});

/** `item.<type>.<phase>`, else the generic `item.<phase>`, else null (see CUE_IGNORE). */
export function cueTrigger(phase, type, resolves) {
  const key = phase + ':' + type;
  if (CUE_IGNORE[key]) return null;
  if (CUE_ALIAS[key]) return CUE_ALIAS[key];
  const specific = `item.${type}.${phase}`;
  if (resolves(specific)) return specific;
  const generic = `item.${phase}`;
  return resolves(generic) ? generic : null;
}

/** Item uses that also layer a second sound (SOUND_MAP §1 "Layering done in code"). */
export const CUE_LAYERS = Object.freeze({
  'use:comet': ['item.bubble.use'],
});

/** Effects that put an actor into a stun (an item hit on the local seat ducks the music). */
export const STUN_HITS = new Set(['ball', 'disc', 'bolt', 'lightbolt', 'ring', 'cursor', 'rocket', 'slip', 'pulse', 'lob', 'puck', 'pop']);

// ---------------------------------------------------------------------------------------------
// Notices (`actor.notice`, new when `noticeTime` rises). Local seat only.

const NOTICE_MAP = Object.freeze({
  CRASH: (flying) => (flying ? 'sky.crash' : 'kart.wall.heavy'),
  RAMMED: (flying) => (flying ? 'sky.rammed' : 'kart.bonk.heavy'),
  'RAM!': (flying) => (flying ? 'sky.ram' : 'kart.bonk.heavy'),
  CLIPPED: () => 'sky.clipped',
  'DRUM HIT': () => 'kart.fixture.hit',
  'DOOR HIT': () => 'kart.fixture.hit',
  SLIPSTREAM: () => 'kart.slipstream.release',
  'BOX SHAKEN OFF': () => 'item.box.shake',
});

/** Notices with no sound of their own: the cue, the state loop or the item use covers them. */
export const NOTICE_IGNORE = Object.freeze([
  'ITEM HIT', 'SHIELD BLOCK', 'SODA SIPHONED', 'BASS BUMP', 'SLIPPERY!', 'HOP TWICE!', 'LAND TO USE SPRINGS', 'LAND TO USE EXPRESS LANE',
  'OBSTACLE HIT', // the hit:obstacle cue plays item.obstacle.hit
  'PULSE HIT', 'BOX POP', 'CURSOR HIT', 'BUMPER HIT', 'DISC HIT', 'CONFETTI HIT', 'JELLY BURST',
  'RING HIT', 'STATIC SHOCK', 'RELAY HIT', // item hit labels: the hit:<effect> cue plays
  'CURSOR FIRED · NO LOCK', 'ROCKET FIRED · NO LOCK', 'CABLE MISSED', 'SIPHON MISSED',
]);
const noticeIgnore = new Set(NOTICE_IGNORE);

/**
 * `{trigger}` for a notice that sounds, `{ignore:true}` for a known silent one (including
 * every item-use message and every *INCOMING warning, which is state-driven), or null when the
 * text is unknown.
 */
export function classifyNotice(text, flying = false, itemNames = null) {
  if (!text) return { ignore: true };
  const map = NOTICE_MAP[text];
  if (map) return { trigger: map(!!flying) };
  if (noticeIgnore.has(text) || text.endsWith(' INCOMING') || /^SODA ×\d+$/.test(text)) return { ignore: true };
  if (itemNames && itemNames.has(text)) return { ignore: true };
  return null;
}

/** The notice's trigger or null. Unknown notices are silent too. */
export function noticeTrigger(text, flying = false) {
  return classifyNotice(text, flying)?.trigger ?? null;
}

// ---------------------------------------------------------------------------------------------
// Boost feedback (`boost.feedback`, new when `feedbackTime` rises). Local seat only.

const FEEDBACK_MAP = Object.freeze({
  'PERFECT LAUNCH': ['kart.launch.perfect'],
  'GOOD LAUNCH': ['kart.launch.good'],
  'OVER-REV': ['kart.launch.overrev'],
  'TOO EARLY': ['kart.drift.fail'],
  'TOO LATE': ['kart.drift.fail'],
  'SLOPPY LANDING': ['kart.air.sloppy'],
  'AIR BOOST': ['kart.boost.air'],
});
const TRICK = ['kart.air.trick', 'kart.boost.trick'];

/** Feedback labels with no sound of their own, with the reason. */
export const FEEDBACK_IGNORE = Object.freeze({
  GO: 'the GO tone already plays; no launch grade',
  'RAIL HIT': 'the bump event plays the wall thud',
  'mini-turbo': '"GOOD +0.5s" / "COMBO ×2 · PERFECT +0.9s": the {type:"boost"} event plays the release',
  cell: '"CELL +0.35s" / "MEGA CELL +1.0s": the sky diff plays sky.cell / sky.mega',
});

const MINI_TURBO = /^(COMBO ×\d+ · )?(GOOD|PERFECT) \+/;
const CELL = /^(MEGA )?CELL \+/;

/** `{triggers, trickCount}` for a label that sounds, `{ignore:true}` for a silent one, null if unknown. */
export function classifyFeedback(label) {
  if (!label) return { ignore: true };
  const mapped = FEEDBACK_MAP[label];
  if (mapped) return { triggers: mapped };
  if (label.startsWith('TRICK')) {
    const n = /×(\d+)/.exec(label);
    return { triggers: TRICK, trickCount: n ? +n[1] : 1 };
  }
  if (label === 'GO' || label === 'RAIL HIT' || MINI_TURBO.test(label) || CELL.test(label)) return { ignore: true };
  return null;
}

export function feedbackTriggers(label) {
  return classifyFeedback(label)?.triggers ?? [];
}

// ---------------------------------------------------------------------------------------------
// Sim events from runner.drainEvents().

/** The drift release a `{type:'boost'}` event plays, by the grade in `boost.feedback`. */
export function boostTrigger(feedback) {
  return /PERFECT \+/.test(feedback || '') ? 'kart.drift.release.perfect' : 'kart.drift.release.good';
}

/** Closing speed (m/s) above which a kart-to-kart bump uses the heavy sample (§8). */
export const BONK_HEAVY = 5;
/** Wall severity (0..1, = |lateral speed| / 18 in driving.js) from which a wall thud is heavy. */
export const WALL_HEAVY = 0.5;

/**
 * Classifies a `{type:'bump'}` on a seat from its kart's latched state (never per-tick flags).
 * `k.wallCooldown ≥ .28` means it touched a wall within the last ~1–2 ticks; otherwise a kart.
 * Wall severity comes from `suspensionVelocity` (driving.js sets it to −max(.65, 2.4·severity)),
 * kart closing speed from the contact impulse kept in `bumpVelocityX/S` (≈ .53 · closing).
 * Returns `{trigger, gainDb, strength}`.
 */
export function bumpTrigger(k) {
  const jolt = Math.max(0, -(k?.suspensionVelocity || 0));
  if ((k?.wallCooldown || 0) >= 0.28) {
    const severity = Math.min(1, jolt / 2.4);
    const heavy = severity >= WALL_HEAVY;
    return { trigger: heavy ? 'kart.wall.heavy' : 'kart.wall.light', gainDb: -12 + 12 * clamp01(severity), strength: severity };
  }
  const bv = Math.hypot(k?.bumpVelocityX || 0, k?.bumpVelocityS || 0);
  const closing = bv / 0.53; // not the jolt: a landing also kicks suspensionVelocity
  const heavy = closing > BONK_HEAVY;
  return { trigger: heavy ? 'kart.bonk.heavy' : 'kart.bonk.light', gainDb: -12 + 12 * clamp01(closing / 8), strength: closing };
}

/** Event types the runner delivers, and what this layer does with each (coverage test). */
export const EVENT_TYPES = Object.freeze({
  tone: 'race.countdown.2/.1 and race.go',
  pickup: 'item.pickup.smash',
  skyBox: 'item.skybox.smash',
  bump: 'kart.wall.* / kart.bonk.* (bumpTrigger)',
  boost: 'kart.drift.release.good / .perfect (boostTrigger)',
  finish: 'the music director (finishLine on the local seat)',
  cue: 'cueTrigger(phase, type)',
  cancel: 'event-gate cancel',
});

/**
 * Routes one drained event. `info` = { resolves, actor (that seat's actor, read-only),
 * countOrder (sim count beeps already seen) }. Returns
 * `{ trigger, local, at:'kart'|'cue'|null, gainDb?, rate?, layers?, kind }` or null.
 * `bump` and `boost` need `info.actor`; without it they fall back to the light/good trigger.
 */
export function routeEvent(ev, localSeat, info = {}) {
  if (!ev) return null;
  const local = ev.seat == null || ev.seat === localSeat;
  switch (ev.type) {
    case 'tone':
      if (ev.name === 'go') return { trigger: 'race.go', local: true, at: null, kind: 'tone' };
      if (ev.name === 'count') return { trigger: countdownTrigger(info.countOrder ?? 0), local: true, at: null, kind: 'tone' };
      return LEGACY_TONES[ev.name] ? { trigger: LEGACY_TONES[ev.name], local: true, at: null, kind: 'tone' } : null;
    case 'pickup':
      return { trigger: 'item.pickup.smash', local, at: local ? null : 'kart', gainDb: local ? 0 : -6, kind: 'pickup' };
    case 'skyBox':
      return { trigger: 'item.skybox.smash', local, at: local ? null : 'kart', gainDb: local ? 0 : -6, rate: 1.15, kind: 'pickup' };
    case 'bump': {
      if (!local) return { trigger: 'kart.bonk.light', local: false, at: 'kart', gainDb: -6, kind: 'bump' };
      const b = bumpTrigger(info.actor?.kart);
      return { trigger: b.trigger, local: true, at: null, gainDb: b.gainDb, kind: 'bump' };
    }
    case 'boost': {
      if (!local) return null; // rivals' drift releases are heard through their engines
      const boost = info.actor?.boost;
      const pips = Math.max(1, Math.min(3, boost?.pips || 1));
      return { trigger: boostTrigger(boost?.feedback), local: true, at: null, rate: 1 + 0.06 * (pips - 1), kind: 'boost' };
    }
    case 'cue': {
      const cue = ev.cue;
      if (!cue) return null;
      const seat = cue.seat ?? ev.seat;
      const isLocal = seat === localSeat; // never trust cue.isPlayer
      const resolves = info.resolves ?? (() => true);
      const trigger = cueTrigger(cue.phase, cue.type, resolves);
      if (!trigger) return null;
      const key = cue.phase + ':' + cue.type;
      return { trigger, local: isLocal, at: 'cue', layers: CUE_LAYERS[key] ?? null, kind: 'cue', phase: cue.phase, type: cue.type };
    }
    default:
      return null; // finish → director; cancel → gate
  }
}

// ---------------------------------------------------------------------------------------------
// Coverage lists.

/** Triggers race-sfx.js plays from per-frame diffs (§14.4), besides the routed ones above. */
export const DIFF_TRIGGERS = Object.freeze([
  'kart.wall.light', 'kart.wall.heavy', 'kart.bonk.light', 'kart.bonk.heavy',
  'kart.air.launch', 'kart.air.hop', 'kart.air.land.light', 'kart.air.land.heavy',
  'kart.drift.charge.good', 'kart.drift.charge.perfect',
  'kart.boost.pad', 'kart.boost.strip', 'kart.boost.super',
  'kart.spinout', 'kart.stun', 'kart.fall', 'kart.respawn',
  'item.roulette.tick', 'item.roulette.reveal',
  'item.incoming.rocket', 'item.incoming.cursor', 'item.shield.loop', 'item.shield.pop', 'kart.slipstream.loop',
  'item.ball.loop', 'item.cursor.loop', 'item.disc.loop', 'item.ring.loop', 'item.rocket.loop', 'item.cable.loop',
  'item.broom.loop', 'item.puck.arm', 'item.cable.hook',
  'race.lap', 'race.split.ahead', 'race.split.behind', 'race.position.gain', 'race.position.lose',
  'sky.catapult', 'sky.cell', 'sky.mega', 'sky.tier.up', 'sky.tier.down', 'sky.roll', 'sky.carve', 'sky.touchdown', 'sky.scrape',
  'sky.crossing.warn', 'sky.crossing.plane', 'sky.crossing.birds', 'sky.crossing.satellite',
  'sky.obstacle.fan', 'sky.obstacle.sweeper', 'sky.obstacle.shutter',
  'race.hazard.ice', 'race.hazard.wet',
  'ui.radio.open', 'ui.radio.line', 'ui.radio.close',
]);

/** Triggers ui-sounds.js plays (§15.1), including the controller-setup hook. */
export const UI_TRIGGERS = Object.freeze([
  'ui.focus', 'ui.slider', 'ui.results.row', 'ui.confirm', 'ui.back', 'ui.panel.open', 'ui.panel.close',
  'ui.toggle.on', 'ui.toggle.off', 'ui.circuit.select', 'ui.garage.swap', 'ui.garage.view', 'ui.driver.select',
  'ui.locked', 'ui.race.start', 'ui.pause', 'ui.resume', 'ui.notice', 'ui.story.advance', 'ui.story.unlock',
  'ui.bind.capture', 'ui.bind.saved', 'ui.bind.swapped', 'ui.bind.timeout',
]);

/** Fixed cue triggers (aliases and layers). Cue triggers resolved at runtime are checked by the coverage test. */
const CUE_FIXED = [...Object.values(CUE_ALIAS), ...Object.values(CUE_LAYERS).flat()];

const ROUTED = [
  'race.countdown.2', 'race.countdown.1', 'race.go', 'item.pickup.smash', 'item.skybox.smash',
  'kart.drift.release.good', 'kart.drift.release.perfect',
  ...Object.values(NOTICE_MAP).flatMap((fn) => [fn(false), fn(true)]),
  ...Object.values(FEEDBACK_MAP).flat(), ...TRICK,
];

/** Every trigger string this WP's code can produce (cueTrigger results are enumerated by the test). */
export const EMITTED = Object.freeze([...new Set([
  ...Object.values(LEGACY_TONES), ...ROUTED, ...CUE_FIXED, ...DIFF_TRIGGERS, ...UI_TRIGGERS,
])].sort());

/** Manifest triggers nothing emits on purpose, with the reason. */
export const RESERVED = Object.freeze({
  'item.rocket.blast': 'the sim never emits blast:rocket; a rocket hit is hit:rocket (same sample)',
  'item.bolt.hit.zap': 'alternative zap for confetti bolts; hit:bolt uses item.bolt.hit',
  'item.broom.use': 'the deploy is the fade-in of item.broom.loop (a loop entry; one-shot playback would never end)',
  'ui.car.unlock': 'no car-unlock moment in the UI yet; the c9 Space-Time Car cutscene plays story.spacetime',
  'item.hit': 'generic fallback of cueTrigger for a hit effect with no trigger of its own; every current effect has one',
});

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
