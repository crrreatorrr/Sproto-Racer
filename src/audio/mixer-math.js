// Pure mixing math (docs/audio/SOUND_ARCHITECTURE.md §3.4, §7, §8, §13). No DOM, no Web Audio.

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function dbToGain(db) {
  return db === -Infinity || db <= -120 ? 0 : 10 ** (db / 20);
}

export function gainToDb(gain) {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

/** Volume slider 0..1 → linear gain (squared, so the slider feels even). */
export function sliderGain(v) {
  const x = clamp01(Number(v) || 0);
  return x * x;
}

/**
 * A duck envelope: { start, attack, hold, release, depth:{music,ambience,sfx,rival} } with depths in dB
 * (negative). hold may be Infinity for a duck that lasts "while on" until released.
 * Returns how far in the envelope is, 0..1 (0 = no duck, 1 = full depth).
 */
export function duckAmount(env, now) {
  if (!env) return 0;
  const t = now - env.start;
  if (t < 0) return 0;
  const attack = Math.max(0, env.attack ?? 0), hold = env.hold ?? 0, release = Math.max(0, env.release ?? 0);
  if (t < attack) return attack > 0 ? t / attack : 1;
  if (t < attack + hold) return 1;
  const r = t - attack - hold;
  if (r < release) return 1 - r / release;
  return 0;
}

/** The duck level in dB of one envelope on one target ('music' by default). */
export function duckLevelDb(env, now, target = 'music') {
  const depth = typeof env?.depth === 'number' ? env.depth : env?.depth?.[target] ?? 0;
  if (!depth) return 0;
  const a = duckAmount(env, now);
  return a > 0 ? depth * a : 0;
}

/** True once an envelope has fully released. */
export function duckDone(env, now) {
  return now - env.start >= (env.attack ?? 0) + (env.hold ?? 0) + (env.release ?? 0);
}

export const DUCK_TARGETS = ['music', 'ambience', 'sfx', 'rival'];

/**
 * The deepest duck wins per target, floored at `floor` dB. envs: iterable of envelopes.
 * `out` (optional) is filled and returned instead of a new object, so a per-frame caller allocates nothing.
 */
export function composeDucks(envs, now, floor = -30, out = null) {
  const res = out ?? { music: 0, ambience: 0, sfx: 0, rival: 0 };
  res.music = 0; res.ambience = 0; res.sfx = 0; res.rival = 0;
  for (const env of envs) {
    for (let i = 0; i < DUCK_TARGETS.length; i++) {
      const k = DUCK_TARGETS[i];
      const db = duckLevelDb(env, now, k);
      if (db < res[k]) res[k] = db;
    }
  }
  for (let i = 0; i < DUCK_TARGETS.length; i++) if (res[DUCK_TARGETS[i]] < floor) res[DUCK_TARGETS[i]] = floor;
  return res;
}

/** How far into its depth a running envelope is right now, 0..1, over the targets the next depth asks for. */
function refreshFraction(previous, nextDepth, now) {
  let current = 0, deepest = 0;
  for (let i = 0; i < DUCK_TARGETS.length; i++) {
    const k = DUCK_TARGETS[i];
    const c = duckLevelDb(previous, now, k);
    if (c < current) current = c;
    const d = typeof nextDepth === 'number' ? nextDepth : nextDepth?.[k] ?? 0;
    if (d < deepest) deepest = d;
  }
  return deepest < 0 ? clamp01(current / deepest) : 1;
}

/**
 * Re-trigger a duck id that may still be running: the new envelope picks up from the current
 * depth instead of jumping back to 0, so a repeated impact extends the hold rather than pumping.
 */
export function refreshDuck(previous, next, now) {
  if (!previous || duckDone(previous, now)) return next;
  const f = refreshFraction(previous, next.depth, now);
  return { ...next, start: next.start - f * (next.attack ?? 0) };
}

/**
 * refreshDuck without allocating: rewrites `env` (a running or finished envelope that owns its `depth`
 * object) for a new trigger at `now`. depths: {music?, ambience?, sfx?, rival?} in dB.
 */
export function retriggerDuck(env, depths, attack, hold, release, now) {
  const f = duckDone(env, now) ? 0 : refreshFraction(env, depths, now);
  env.attack = attack; env.hold = hold; env.release = release;
  env.start = now - f * attack;
  if (!env.depth || typeof env.depth !== 'object') env.depth = { music: 0, ambience: 0, sfx: 0, rival: 0 };
  for (let i = 0; i < DUCK_TARGETS.length; i++) {
    const k = DUCK_TARGETS[i];
    const d = depths?.[k];
    env.depth[k] = Number.isFinite(d) && d < 0 ? d : 0;
  }
  return env;
}

/**
 * Let a running envelope go now: it moves straight to its release from the depth it has reached
 * (no jump to full depth mid-attack, no jump back up), then ends.
 */
export function releaseDuck(env, now) {
  if (!env || duckDone(env, now)) return env;
  const a = duckAmount(env, now);
  const release = Math.max(0, env.release ?? 0);
  env.hold = 0;
  // In release, amount = 1 − (t − start − attack) / release; solve for start with amount a.
  env.start = now - (env.attack ?? 0) - (1 - a) * release;
  return env;
}

/**
 * True when voice `a` should be stolen before voice `b` (AUDIO_SPEC §9: lowest priority, then oldest).
 */
export function stealsBefore(a, b) {
  if (a.priority !== b.priority) return a.priority < b.priority;
  return a.startedAt < b.startedAt;
}

const stealable = (v, req, victims, n) => {
  if (v.loop || v.priority > req.priority) return false;
  for (let i = 0; i < n; i++) if (victims[i] === v) return false;
  return true;
};

function decision(out, action, victims) {
  if (out) { out.action = action; out.victim = action === 'steal' ? victims[0] : null; return out; }
  return action === 'steal' ? { action, victim: victims[0], victims } : { action };
}

/**
 * Voice allocation (§7). active: [{id, bus, priority, startedAt, loop?}], req: {id, bus, priority,
 * maxInstances}, caps: {bus:{path:n}, global:n}. Loops are never stolen and never counted.
 * A voice is never stolen for a request of lower priority; among the rest, stealsBefore() picks.
 * → {action:'start'} | {action:'steal', victim, victims} | {action:'drop'}
 * `out` (optional, {action, victim, victims:[]}) is filled and returned instead, so a caller can
 * decide every voice without allocating.
 */
export function decideVoice(active, req, caps = {}, out = null) {
  const victims = out ? out.victims : [];
  victims.length = 0;
  let nv = 0;

  // 1. The sound's own instance limit: steal its weakest instance the request outranks or equals.
  const max = req.maxInstances ?? Infinity;
  let same = 0, best = null;
  for (let i = 0; i < active.length; i++) {
    const v = active[i];
    if (v.loop || v.id !== req.id) continue;
    same++;
    if (stealable(v, req, victims, nv) && (!best || stealsBefore(v, best))) best = v;
  }
  if (same >= max) {
    if (!best) return decision(out, 'drop', victims);
    victims[nv++] = best;
  }

  // 2. The bus cap, then 3. the global cap: the same rule over every voice not already chosen.
  for (let pass = 0; pass < 2; pass++) {
    const cap = pass === 0 ? caps.bus?.[req.bus] : caps.global;
    if (cap == null) continue;
    let count = 0;
    best = null;
    for (let i = 0; i < active.length; i++) {
      const v = active[i];
      if (v.loop || (pass === 0 && v.bus !== req.bus)) continue;
      let chosen = false;
      for (let j = 0; j < nv; j++) if (victims[j] === v) { chosen = true; break; }
      if (chosen) continue;
      count++;
      if (stealable(v, req, victims, nv) && (!best || stealsBefore(v, best))) best = v;
    }
    if (count >= cap) {
      if (!best) return decision(out, 'drop', victims);
      victims[nv++] = best;
    }
  }
  return decision(out, nv ? 'steal' : 'start', victims);
}

const IMPACT_RE = /^(kart\.wall\.|kart\.bonk\.|kart\.air\.land\.|kart\.splash$|kart\.air\.hop$)|^item\..*\.bounce$|\.smash$/;

/** Which variation rule applies (§8): 'loop' | 'music' | 'countdown' | 'ui' | 'impact' | 'default'. */
export function jitterKind(entry, trigger = '') {
  if (entry?.loop) return 'loop';
  if (entry?.bus === 'music') return 'music';
  if (/^race\.(countdown\.|go$)/.test(trigger)) return 'countdown';
  if (entry?.bus === 'ui' || trigger.startsWith('ui.')) return 'ui';
  if (IMPACT_RE.test(trigger)) return 'impact';
  return 'default';
}

const PITCH = { impact: .06, ui: .01, default: .03 };
const GAIN = { ui: .5, default: 1.5, impact: 1.5 };
const STILL = { loop: true, music: true, countdown: true };

export function createVariation(rng = Math.random) {
  const state = new Map();   // id → { pool, bag, last }

  /**
   * 1-based variant out of n (or out of the `allowed` 1-based list, e.g. the variants loaded so far):
   * a shuffle-bag per id that never plays the same variant twice in a row. Allocates nothing once the
   * id's pool is known (the bag is refilled in place).
   */
  function variant(id, n, allowed = null) {
    let s = state.get(id);
    if (!s) { s = { pool: [], bag: [], last: 0 }; state.set(id, s); }
    const len = allowed ? allowed.length : Math.max(1, n | 0);
    let same = s.pool.length === len;
    for (let i = 0; same && i < len; i++) same = s.pool[i] === (allowed ? allowed[i] : i + 1);
    if (!same) {
      s.pool.length = len;
      for (let i = 0; i < len; i++) s.pool[i] = allowed ? allowed[i] : i + 1;
      s.bag.length = 0;
    }
    if (len <= 1) { s.last = s.pool[0] ?? 1; return s.last; }
    const bag = s.bag;
    if (!bag.length) {
      for (let i = 0; i < len; i++) bag[i] = s.pool[i];
      for (let i = len - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = bag[i]; bag[i] = bag[j]; bag[j] = tmp;
      }
      // The bag is drawn from its end: keep the last sound played from coming straight back.
      if (bag[len - 1] === s.last) { bag[len - 1] = bag[0]; bag[0] = s.last; }
    }
    s.last = bag.pop();
    return s.last;
  }
  /** Playback rate: 1 ± the manifest's pitchJitter, else the §8 default for the kind. */
  function rate(entry, kind = 'default') {
    if (STILL[kind]) return 1;
    const j = typeof entry?.pitchJitter === 'number' ? entry.pitchJitter : PITCH[kind] ?? PITCH.default;
    return j > 0 ? 1 + (rng() * 2 - 1) * j : 1;
  }
  /** Gain in dB: the manifest's gainDb ± its gainJitter (dB), else the §8 default for the kind. */
  function gainDb(entry, kind = 'default') {
    const base = entry?.gainDb ?? 0;
    if (STILL[kind]) return base;
    const g = typeof entry?.gainJitter === 'number' ? entry.gainJitter : GAIN[kind] ?? GAIN.default;
    return g > 0 ? base + (rng() * 2 - 1) * g : base;
  }
  return { variant, rate, gainDb };
}
