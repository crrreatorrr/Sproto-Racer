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

/** The deepest duck wins per target, floored at `floor` dB. envs: iterable of envelopes. */
export function composeDucks(envs, now, floor = -30) {
  const out = { music: 0, ambience: 0, sfx: 0, rival: 0 };
  for (const env of envs) {
    for (const k of DUCK_TARGETS) {
      const db = duckLevelDb(env, now, k);
      if (db < out[k]) out[k] = db;
    }
  }
  for (const k of DUCK_TARGETS) if (out[k] < floor) out[k] = floor;
  return out;
}

/**
 * Re-trigger a duck id that may still be running: the new envelope picks up from the current
 * depth instead of jumping back to 0, so a repeated impact extends the hold rather than pumping.
 */
export function refreshDuck(previous, next, now) {
  if (!previous || duckDone(previous, now)) return next;
  const current = Math.min(...DUCK_TARGETS.map((k) => duckLevelDb(previous, now, k)), 0);
  const deepest = Math.min(...DUCK_TARGETS.map((k) => (typeof next.depth === 'number' ? next.depth : next.depth?.[k] ?? 0)), 0);
  const f = deepest < 0 ? clamp01(current / deepest) : 1;
  return { ...next, start: next.start - f * (next.attack ?? 0) };
}

/**
 * Voice allocation (§7). active: [{id, bus, priority, startedAt, loop?}], req: {id, bus, priority,
 * maxInstances}, caps: {bus:{path:n}, global:n}. Loops are never stolen and never counted.
 * → {action:'start'} | {action:'steal', victim, victims} | {action:'drop'}
 */
export function decideVoice(active, req, caps = {}) {
  const pool = active.filter((v) => !v.loop);
  const victims = [];
  const live = () => pool.filter((v) => !victims.includes(v));
  const pick = (list) => {
    let best = null;
    for (const v of list) {
      if (v.priority > req.priority) continue;
      if (!best || v.priority < best.priority || (v.priority === best.priority && v.startedAt < best.startedAt)) best = v;
    }
    return best;
  };
  const oldest = (list) => list.reduce((a, v) => (!a || v.startedAt < a.startedAt ? v : a), null);

  const max = req.maxInstances ?? Infinity;
  const same = live().filter((v) => v.id === req.id);
  if (same.length >= max) {
    const v = oldest(same);
    if (!v || v.priority > req.priority) return { action: 'drop' };
    victims.push(v);
  }
  const busCap = caps.bus?.[req.bus];
  if (busCap != null) {
    const onBus = live().filter((v) => v.bus === req.bus);
    if (onBus.length >= busCap) {
      const v = pick(onBus);
      if (!v) return { action: 'drop' };
      victims.push(v);
    }
  }
  if (caps.global != null) {
    const all = live();
    if (all.length >= caps.global) {
      const v = pick(all);
      if (!v) return { action: 'drop' };
      victims.push(v);
    }
  }
  return victims.length ? { action: 'steal', victim: victims[0], victims } : { action: 'start' };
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

export function createVariation(rng = Math.random) {
  const bags = new Map();
  const last = new Map();
  /** 1-based variant out of n (or out of the `allowed` 1-based list); a shuffle-bag that never repeats back to back. */
  function variant(id, n, allowed = null) {
    const pool = allowed ?? Array.from({ length: Math.max(1, n | 0) }, (_, i) => i + 1);
    if (pool.length <= 1) { last.set(id, pool[0] ?? 1); return pool[0] ?? 1; }
    const key = id + '|' + pool.join(',');
    let bag = bags.get(key);
    if (!bag || !bag.length) {
      bag = pool.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      // The bag is drawn from its end: keep the last sound played from coming straight back.
      if (bag[bag.length - 1] === last.get(id)) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      bags.set(key, bag);
    }
    const v = bag.pop();
    last.set(id, v);
    return v;
  }
  function rate(entry, kind = 'default') {
    if (kind === 'loop' || kind === 'music' || kind === 'countdown') return 1;
    const j = typeof entry?.pitchJitter === 'number' ? entry.pitchJitter : PITCH[kind] ?? PITCH.default;
    return j > 0 ? 1 + (rng() * 2 - 1) * j : 1;
  }
  function gainDb(entry, kind = 'default') {
    const base = entry?.gainDb ?? 0;
    if (kind === 'loop' || kind === 'music' || kind === 'countdown') return base;
    const g = GAIN[kind] ?? GAIN.default;
    return base + (rng() * 2 - 1) * g;
  }
  return { variant, rate, gainDb };
}
