// Runtime: the player's engine (2D) and the nearest rivals' engines (3D) from the family loops,
// the boost flame loop, the rev limiter, the reverse whine and the backfire.
// docs/audio/SOUND_ARCHITECTURE.md §9, §10. Reads sim objects only; never writes to them.
//
// Engine voices are built here from decoded buffers (core.loader.buffer) rather than core.loop handles,
// because the rev limiter modulates the voice gain AudioParam and each voice crossfades several layers.
// Until the player's family has enough decoded layers the legacy race-fx drone keeps playing
// (fx.setSynth({engine:true})); after that the loops fade in over .3 s and the drone is held at 0.
import {CRUISE_SPEED} from '../driving.js';
import {familyOf, hasHover, primaryLayers, requiredReady, voiceLayerIds} from './engine-families.js';
import {createEngineModel} from './engine-model.js';

const dbToGain = db => (db <= -120 ? 0 : Math.pow(10, db / 20));
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);

export const RIVAL_RANGE = 160;        // m
export const RIVAL_RANK_EVERY = .15;   // s
export const RIVAL_HYSTERESIS = .85;   // a new rival must be ≥ 15 % closer than the farthest voiced one
export const RIVAL_FADE = .2;          // s
const HANDOFF_FADE = .3;               // s, synth → loops
const LAYER_TC = .027;                 // ≈ 80 ms to settle (bracket swaps)
const LAYER_IDLE_STOP = .3;            // s at zero gain before a layer's source is stopped
const LIMITER_HZ = 13, LIMITER_DEPTH = .35;
const REVERSE_DB = -18;

/** True when `id` has a decoded buffer. */
export function layerReady(loader, id) {
  try { return loader?.status?.(id) === 'ready' && !!loader.buffer(id); } catch { return false; }
}

/**
 * Engine loop ids to load for a race, most urgent first: the player's car, then each rival car
 * (deduplicated). For the integrator: pass to loader.want(ids, 'race') right after race().
 */
export function engineLoadIds(localCar, rivalCars = []) {
  const ids = [];
  for (const car of [localCar, ...rivalCars]) {
    if (car == null) continue;
    for (const id of voiceLayerIds(car)) if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

// Write an AudioParam only when the value moved by more than .5 % (the low-power CPU rule).
function writer(ctx) {
  return function write(holder, key, param, value, tc) {
    const last = holder[key];
    if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * .005 + 1e-6) return;
    holder[key] = value;
    try { param.setTargetAtTime(value, ctx.currentTime, Math.max(.001, tc)); } catch { param.value = value; }
  };
}

/**
 * One engine voice: family layers → voice gain (+ limiter LFO) → voice lowpass → fade gain → destination.
 * Local voices go to 'sfx.engine'; rival voices go through an 'engine' panner to 'sfx.rival'.
 */
function createEngineVoice(core, {carId, local}) {
  const {ctx, loader, mixer, spatial} = core;
  const write = writer(ctx);
  const family = familyOf(carId);
  const model = createEngineModel(family, {hover: hasHover(carId)});
  const ready = id => layerReady(loader, id);
  const sum = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  const fade = ctx.createGain();
  sum.gain.value = 0;
  filter.type = 'lowpass';
  filter.frequency.value = 2000;
  fade.gain.value = 0;
  sum.connect(filter);
  filter.connect(fade);
  let place = null;
  if (local) {
    fade.connect(mixer.input('sfx.engine'));
  } else {
    place = spatial?.panner ? spatial.panner('engine') : null;
    if (place) {
      fade.connect(place.input);
      place.output.connect(mixer.input('sfx.rival'));
    } else {
      fade.connect(mixer.input('sfx.rival'));
    }
  }
  const layers = new Map();   // id → {src, gain, idle, memo}
  const memo = {};
  const doppler = {};
  let lfo = null, depth = null, disposed = false;

  function startLayer(id) {
    const buffer = loader.buffer(id);
    if (!buffer) return null;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(sum);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain);
    // A random start point keeps copies of one loop (player and rivals) from phasing.
    src.start(ctx.currentTime, buffer.duration > 1 ? Math.random() * buffer.duration : 0);
    const layer = {src, gain, idle: 0, memo: {}};
    layers.set(id, layer);
    return layer;
  }

  function stopLayer(id, layer, after = .05, ramp = true) {
    layers.delete(id);
    layer.src.onended = () => { try { layer.src.disconnect(); layer.gain.disconnect(); } catch { /* gone */ } };
    try {
      if (ramp) layer.gain.gain.setTargetAtTime(0, ctx.currentTime, .015);
      layer.src.stop(ctx.currentTime + after);
    } catch { /* already stopped */ }
  }

  function limiter(on) {
    if (!local) return;
    if (!lfo) {
      if (!on) return;
      lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = LIMITER_HZ;
      depth = ctx.createGain();
      depth.gain.value = 0;
      lfo.connect(depth);
      depth.connect(sum.gain);
      lfo.start();
    }
    write(memo, 'depth', depth.gain, on ? LIMITER_DEPTH : 0, .01);
  }

  const seen = new Set();
  /** Step the model and write the graph. rateScale multiplies every layer rate (Doppler). */
  function update(input, dt, {fadeTo = 1, fadeTc = RIVAL_FADE / 3, rateScale = 1} = {}) {
    if (disposed) return null;
    input.ready = ready;
    const out = model.step(input, dt);
    seen.clear();
    for (const l of out.layers) {
      const lin = l.gain * dbToGain(l.db);
      let layer = layers.get(l.id);
      if (lin > 1e-4) {
        if (!layer) layer = startLayer(l.id);
        if (!layer) continue;
        seen.add(l.id);
        layer.idle = 0;
        write(layer.memo, 'g', layer.gain.gain, lin, LAYER_TC);
        write(layer.memo, 'r', layer.src.playbackRate, l.rate * rateScale, .03);
      }
    }
    for (const [id, layer] of layers) {
      if (seen.has(id)) continue;
      write(layer.memo, 'g', layer.gain.gain, 0, LAYER_TC);
      layer.idle += dt;
      if (layer.idle > LAYER_IDLE_STOP) stopLayer(id, layer);
    }
    write(memo, 'sum', sum.gain, dbToGain(out.voiceDb), .05);
    write(memo, 'lp', filter.frequency, clamp(out.cutoffHz, 40, 20000), .05);
    write(memo, 'fade', fade.gain, fadeTo, fadeTc);
    limiter(out.limiter);
    return out;
  }

  function position(x, y, z) {
    if (place && spatial?.place) spatial.place(place, x, y, z);
  }

  function dopplerRate(x, y, z, dt) {
    if (!spatial?.dopplerRate || !(dt > 0)) return 1;
    return spatial.dopplerRate(doppler, x, y, z, dt);
  }

  function focus(on) {
    if (!place?.panner) return;
    const ref = (place.cfg?.refDistance ?? 8) * (on ? 1.5 : 1);
    if (memo.ref !== ref) { memo.ref = ref; place.panner.refDistance = ref; }
  }

  function readyCount() {
    let n = 0;
    for (const p of primaryLayers(family)) if (ready(p.id)) n++;
    return n;
  }

  function dispose(fadeS = RIVAL_FADE) {
    if (disposed) return;
    disposed = true;
    const t = ctx.currentTime;
    try { fade.gain.cancelScheduledValues?.(t); fade.gain.setTargetAtTime(0, t, Math.max(.005, fadeS / 3)); } catch { /* closed */ }
    // The fade gain carries the fade-out; the layers just stop once it is silent.
    for (const [id, layer] of [...layers]) stopLayer(id, layer, fadeS * 2 + .05, false);
    try { lfo?.stop(t + fadeS + .05); } catch { /* stopped */ }
    setTimeout(() => {
      try {
        sum.disconnect(); filter.disconnect(); fade.disconnect(); lfo?.disconnect(); depth?.disconnect();
        if (place) { place.output.disconnect(); if (place.output !== place.input) place.input.disconnect(); }
      } catch { /* gone */ }
    }, (fadeS + .2) * 1000);
  }

  return {
    carId, family, model, update, position, dopplerRate, focus, readyCount, dispose,
    get disposed() { return disposed; },
  };
}

// Fill `input` (reused) from a live actor. Reads latched kart/boost fields only.
function kartInput(input, actor, frame) {
  const k = actor.kart, b = actor.boost ?? {};
  const cruise = CRUISE_SPEED * (k.tuning?.speed ?? 1);
  input.speed = k.speed ?? 0;
  input.cruise = cruise;
  input.u = input.speed / cruise;
  input.grounded = k.grounded !== false;
  input.flying = !!k.flying;
  input.sliding = !!k.sliding;
  input.tier = b.tier ?? 0;
  input.skyTier = b.skyTier ?? 0;
  input.ignition = b.ignition ?? 0;
  input.countdown = (frame.countdown ?? 0) > 0;
  input.rev = b.rev ?? 0;
  input.reverseSpeed = k.reverseSpeed ?? 0;
  input.stunned = (k.stunRemaining ?? 0) > 0;
  input.fall = !!k.fall;
  input.finished = !!actor.finish || (!!frame.done && actor === frame.local);
  return input;
}

/** L for a seat we have no controls for: from its acceleration over the last tick. */
function derivedLoad(actor, prev) {
  if (!prev || typeof prev.speed !== 'number') return .5;
  return clamp(.5 + ((actor.kart.speed - prev.speed) * 60) / 12);
}

export function createEngineSystem(core) {
  const {ctx, fx} = core;
  const lowPower = !!core.lowPower;
  let setup = null;
  let player = null;               // local engine voice
  let flame = null;                // kart.boost.loop handle
  let reverse = null;              // {osc, gain}
  let synthOn = null;              // last value sent to fx.setSynth({engine})
  let handedOff = false;
  const rivals = new Map();        // seat → voice
  const write = ctx ? writer(ctx) : null;
  let last = null;                 // the player model's last output (debug)
  let rankClock = 0;
  let lastElapsed = -Infinity;
  const playerInput = {}, rivalInput = {};

  function setSynth(on) {
    if (synthOn === on) return;
    synthOn = on;
    try { fx?.setSynth?.({engine: on}); } catch { /* legacy fx without setSynth */ }
  }

  function stopFlame(fadeS = .12) {
    try { flame?.stop(fadeS); } catch { /* gone */ }
    flame = null;
  }

  function stopReverse() {
    if (!reverse) return;
    try { reverse.gain.gain.setTargetAtTime(0, ctx.currentTime, .02); reverse.osc.stop(ctx.currentTime + .15); } catch { /* stopped */ }
    const r = reverse;
    setTimeout(() => { try { r.osc.disconnect(); r.gain.disconnect(); } catch { /* gone */ } }, 300);
    reverse = null;
  }

  function dropRival(seat, fadeS = RIVAL_FADE) {
    const v = rivals.get(seat);
    if (!v) return;
    rivals.delete(seat);
    v.dispose(fadeS);
  }

  function clear(fadeS = .3) {
    player?.dispose(fadeS);
    player = null;
    for (const seat of [...rivals.keys()]) dropRival(seat, fadeS);
    stopFlame(fadeS);
    stopReverse();
    handedOff = false;
    rankClock = 0;
    lastElapsed = -Infinity;
  }

  function race(s) {
    clear(.1);
    setup = s ?? null;
  }

  function menu() {
    clear(.3);
    setup = null;
  }

  function updateReverse(amount) {
    if (amount <= 0 && !reverse) return;
    if (!reverse) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 600;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain);
      gain.connect(core.mixer.input('sfx.engine'));
      osc.start();
      reverse = {osc, gain, memo: {}};
    }
    write(reverse.memo, 'f', reverse.osc.frequency, 600 + 300 * amount, .05);
    write(reverse.memo, 'g', reverse.gain.gain, amount > 0 ? dbToGain(REVERSE_DB) * (.6 + .4 * amount) : 0, .04);
  }

  function updateFlame(out) {
    const on = out.flameDb != null;
    if (!on && !flame) return;
    if (!flame) flame = core.loop?.('kart.boost.loop', {local: true, busPath: 'sfx.engine', gainDb: -80}) ?? null;
    if (!flame) return;
    flame.setGain?.(on ? out.flameDb : -80, .04);
    if (on) flame.setRate?.(out.flameRate, .04);
  }

  function updatePlayer(frame, dt) {
    const local = frame.local;
    if (!local?.kart) {
      if (player) { player.dispose(.3); player = null; }
      setSynth(true);
      return;
    }
    if (!player || player.carId !== local.car) {
      player?.dispose(.1);
      player = createEngineVoice(core, {carId: local.car, local: true});
      handedOff = false;
    }
    handedOff = player.readyCount() >= requiredReady(player.family);
    setSynth(!handedOff);
    const input = kartInput(playerInput, local, frame);
    const c = frame.controls;
    if (input.countdown) input.load = local.boost?.revThrottle ?? 0;
    else if (c) input.load = c.brake ? 0 : (c.throttle ?? 0);
    else input.load = derivedLoad(local, frame.prevKart?.(frame.localSeat));
    input.loadTau = .06;
    const out = player.update(input, dt, {fadeTo: handedOff ? 1 : 0, fadeTc: HANDOFF_FADE / 3});
    if (!out) return;
    last = out;
    updateFlame(out);
    updateReverse(out.reverse);
    if (out.backfire && handedOff && (player.family === 'kart' || player.family === 'heavy')) {
      core.play?.('kart.engine.backfire', {local: true, seat: frame.localSeat});
    }
  }

  // Every RIVAL_RANK_EVERY s, choose the rivals to voice: nearest first, within range, with hysteresis.
  function rank(frame) {
    const actors = frame.actors ?? [];
    const models = frame.models ?? setup?.models ?? {};
    const maxVoices = lowPower ? 2 : 4;
    const cands = [];
    for (let seat = 0; seat < actors.length; seat++) {
      const a = actors[seat];
      if (!a?.kart || seat === frame.localSeat || a === frame.local) continue;
      const p = models[a.id]?.position;
      if (!p) continue;
      const d = distance(frame, p);
      if (d <= RIVAL_RANGE) cands.push({seat, d, car: a.car});
    }
    cands.sort((x, y) => x.d - y.d);
    const inRange = new Map(cands.map(c => [c.seat, c]));
    for (const seat of [...rivals.keys()]) {
      const c = inRange.get(seat);
      if (!c || rivals.get(seat).carId !== c.car) dropRival(seat);
    }
    for (const c of cands) {
      if (rivals.has(c.seat)) continue;
      if (rivals.size < maxVoices) { rivals.set(c.seat, createEngineVoice(core, {carId: c.car, local: false})); continue; }
      let far = null;
      for (const seat of rivals.keys()) {
        const v = inRange.get(seat);
        if (v && (!far || v.d > far.d)) far = v;
      }
      if (far && c.d < far.d * RIVAL_HYSTERESIS) {
        dropRival(far.seat);
        rivals.set(c.seat, createEngineVoice(core, {carId: c.car, local: false}));
      }
    }
  }

  function distance(frame, p) {
    if (core.spatial?.distanceTo) return core.spatial.distanceTo(p.x, p.y, p.z);
    const c = frame.camera?.position ?? setup?.camera?.position;
    return c ? Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) : Infinity;
  }

  function updateRivals(frame, dt) {
    rankClock -= dt;
    if (rankClock <= 0) { rankClock = RIVAL_RANK_EVERY; rank(frame); }
    const actors = frame.actors ?? [];
    const models = frame.models ?? setup?.models ?? {};
    for (const [seat, voice] of rivals) {
      const a = actors[seat];
      const p = a && models[a.id]?.position;
      if (!a?.kart || !p) { dropRival(seat); continue; }
      voice.position(p.x, p.y, p.z);
      const focus = frame.battleSeat === seat;
      voice.focus(focus);
      const input = kartInput(rivalInput, a, frame);
      input.load = input.countdown ? (a.boost?.revThrottle ?? 0) : derivedLoad(a, frame.prevKart?.(seat));
      input.loadTau = .12;
      const rateScale = lowPower ? 1 : voice.dopplerRate(p.x, p.y, p.z, dt);
      voice.update(input, dt, {fadeTo: focus ? 1.4125 : 1, fadeTc: RIVAL_FADE / 3, rateScale});
    }
  }

  function update(frame) {
    if (!frame || !ctx) return;
    const dt = clamp(frame.dt ?? 1 / 60, 0, .1);
    // A restart in place: forget the smoothed state.
    if ((frame.elapsed ?? 0) < lastElapsed - 1e-6) {
      player?.model.reset();
      for (const v of rivals.values()) v.model.reset();
    }
    lastElapsed = frame.elapsed ?? 0;
    const step = frame.paused ? 0 : dt;
    updatePlayer(frame, step);
    updateRivals(frame, step);
  }

  function overlay(o) {
    if (o?.screen === 'lobby' && (player || rivals.size)) clear(.3);
  }

  function dispose() {
    clear(.1);
    setup = null;
    synthOn = null;
    setSynth(true);
  }

  function debug() {
    return {
      family: player?.family ?? null, handedOff, synth: synthOn,
      r: last?.r ?? null, gear: last?.gear ?? null, load: last?.L ?? null,
      rivals: [...rivals.entries()].map(([seat, v]) => ({seat, car: v.carId, family: v.family})),
    };
  }

  return {race, menu, update, overlay, dispose, debug};
}
