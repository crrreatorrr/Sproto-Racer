// Runtime: wind on the local kart — the ground rush loop and the Sky Lane stream.
// docs/audio/SOUND_ARCHITECTURE.md §11.3. Reads sim objects only; never writes to them.
// The legacy race-fx wind (flight only) keeps playing until the sky stream is decoded.
import {CRUISE_SPEED} from '../driving.js';
import {familyOf} from './engine-families.js';

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const OFF_DB = -80;
const SKY_ID = 'wind_sky_stream';

/** Pure: ground wind {db, hz, rate} for u = speed/cruise. `flight` 0..1 blends in the −6 dB flight drop. */
export function groundWind(u, {airborne = false, flight = 0, sail = false} = {}) {
  return {
    db: -40 + 34 * smoothstep(.35, 1.4, u) + (airborne ? 3 : 0) - 6 * clamp(flight) + (sail ? 3 : 0),
    hz: 600 + 7000 * clamp(u / 1.4),
    rate: .9 + .2 * clamp(u / 1.4),
  };
}

/** Pure: Sky Lane stream {db, rate} for the flight speed (m/s) and chain tier. */
export function skyWind(speed, skyTier = 0) {
  const rush = clamp((speed - 80) / 45);
  return {db: -14 + 12 * rush, rate: .9 + .25 * clamp(skyTier / 3)};
}

export function createWindSystem(core) {
  const {fx} = core;
  let ground = null, sky = null;
  let synthOn = null;
  let flight = 0;              // 0 on the ground → 1 in a Sky Lane, over TRANSITION seconds
  const TRANSITION = .4;

  function idOf(trigger, fallback) {
    return core.manifest?.byTrigger?.get?.(trigger)?.id ?? fallback;
  }

  function ready(id) {
    try { return core.loader?.status?.(id) === 'ready'; } catch { return false; }
  }

  function setSynth(on) {
    if (synthOn === on) return;
    synthOn = on;
    try { fx?.setSynth?.({wind: on}); } catch { /* legacy fx without setSynth */ }
  }

  function stop(fadeS = .3) {
    try { ground?.stop(fadeS); } catch { /* gone */ }
    try { sky?.stop(fadeS); } catch { /* gone */ }
    ground = sky = null;
  }

  function ensure() {
    if (!ground) ground = core.loop?.('kart.wind.speed', {local: true, busPath: 'sfx.player', gainDb: OFF_DB}) ?? null;
    if (!sky) sky = core.loop?.('sky.wind', {local: true, busPath: 'sfx.player', gainDb: OFF_DB}) ?? null;
  }

  function update(frame) {
    const local = frame?.local;
    // The legacy wind is only a flight sound, so the sky stream alone replaces it.
    setSynth(!ready(idOf('sky.wind', SKY_ID)));
    if (!local?.kart) {
      ground?.setGain?.(OFF_DB, .1);
      sky?.setGain?.(OFF_DB, .1);
      return;
    }
    ensure();
    const k = local.kart, b = local.boost ?? {};
    const dt = frame.paused ? 0 : clamp(frame.dt ?? 1 / 60, 0, .1);
    const cruise = CRUISE_SPEED * (k.tuning?.speed ?? 1);
    const u = Math.max(0, (k.speed ?? 0) / cruise);
    const flying = !!k.flying;
    flight = clamp(flight + (flying ? dt : -dt) / TRANSITION);
    const g = groundWind(u, {airborne: !k.grounded && !flying, flight, sail: familyOf(local.car) === 'sail'});
    if (ground) {
      ground.setGain?.(k.fall ? OFF_DB : g.db, .08);
      ground.setFilter?.(g.hz, .08);
      ground.setRate?.(g.rate, .08);
    }
    if (sky) {
      const s = skyWind(k.speed ?? 0, b.skyTier ?? 0);
      sky.setGain?.(flight > .001 ? Math.max(OFF_DB, s.db + 20 * Math.log10(flight)) : OFF_DB, .08);
      if (flight > 0) sky.setRate?.(s.rate, .1);
    }
  }

  function race() { stop(.1); flight = 0; }
  function menu() { stop(.3); }
  function overlay(o) { if (o?.screen === 'lobby') stop(.3); }
  function dispose() {
    stop(.1);
    synthOn = null;
    setSynth(true);
  }

  return {race, menu, update, overlay, dispose};
}
