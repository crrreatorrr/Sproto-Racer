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

const EMPTY = Object.freeze({});
const NONE = Object.freeze([]);
const dbToGain = db => (db <= -120 ? 0 : Math.pow(10, db / 20));
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);

export const RIVAL_RANGE = 160;        // m: a rival closer than this may get a voice
export const RIVAL_RANGE_OUT = 176;    // m: a voiced rival keeps it until here (no flapping at the edge)
export const RIVAL_RANK_EVERY = .15;   // s
export const RIVAL_HYSTERESIS = .85;   // a new rival must be ≥ 15 % closer than the farthest voiced one
export const RIVAL_FADE = .2;          // s
const HANDOFF_FADE = .3;               // s, synth → loops
const LAYER_TC = .027;                 // ≈ 80 ms to settle (bracket swaps)
const LAYER_IDLE_STOP = .3;            // s at zero gain before a layer's source is stopped
const LIMITER_HZ = 13, LIMITER_DEPTH = .35;
const REVERSE_DB = -18;
const REVERSE_IDLE_STOP = .5;          // s at zero before the reverse oscillator is stopped
const FOCUS_GLIDE = .6;                // battle-focus refDistance glide: at most 60 % of itself per second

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
  // Live layers, at most one per id. An array, not a Map: update() walks it every frame without allocating.
  const layers = [];          // {id, src, gain, idle, seen, memo}
  const memo = {};
  const doppler = {};
  let lfo = null, depth = null, disposed = false;
  let refDistance = place?.cfg?.refDistance ?? 8;
  let hrtf = false;             // the panning model asked for last (HRTF for the focus or nearest rival)

  function find(id) {
    for (let i = 0; i < layers.length; i++) if (layers[i].id === id) return layers[i];
    return null;
  }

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
    const layer = {id, src, gain, idle: 0, seen: false, memo: {}};
    layers.push(layer);
    return layer;
  }

  function stopLayer(layer, after = .05, ramp = true) {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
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

  /**
   * Step the model and write the graph. rateScale multiplies every layer rate (Doppler).
   * Positional (no options object): this runs every frame for every voice and must not allocate.
   */
  function update(input, dt, fadeTo = 1, fadeTc = RIVAL_FADE / 3, rateScale = 1) {
    if (disposed) return null;
    input.ready = ready;
    const out = model.step(input, dt);
    for (let i = 0; i < layers.length; i++) layers[i].seen = false;
    const list = out.layers;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      const lin = l.gain * dbToGain(l.db);
      if (!(lin > 1e-4)) continue;
      const layer = find(l.id) ?? startLayer(l.id);
      if (!layer) continue;
      layer.seen = true;
      layer.idle = 0;
      write(layer.memo, 'g', layer.gain.gain, lin, LAYER_TC);
      write(layer.memo, 'r', layer.src.playbackRate, l.rate * rateScale, .03);
    }
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (layer.seen) continue;
      write(layer.memo, 'g', layer.gain.gain, 0, LAYER_TC);
      layer.idle += dt;
      if (layer.idle > LAYER_IDLE_STOP) stopLayer(layer);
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

  // dt 0 (paused) goes through too: dopplerStep then holds the last rate instead of snapping to 1.
  function dopplerRate(x, y, z, dt) {
    if (!spatial?.dopplerRate) return 1;
    return spatial.dopplerRate(doppler, x, y, z, dt);
  }

  // Battle focus: refDistance ×1.5. refDistance is a plain attribute, not an AudioParam, so setting it in
  // one go is a ≈ 3.5 dB gain step (a click on a sustained engine). It glides there instead, at most
  // FOCUS_GLIDE of itself per second (≈ 1 %, ≈ .09 dB, per frame at 60 fps), and is written only while it moves.
  function focus(on, dt = 1 / 60) {
    if (!place?.panner) return;
    const target = (place.cfg?.refDistance ?? 8) * (on ? 1.5 : 1);
    if (refDistance === target) return;
    const most = refDistance * FOCUS_GLIDE * Math.max(0, dt);
    const diff = target - refDistance;
    refDistance = Math.abs(diff) <= most ? target : refDistance + Math.sign(diff) * most;
    place.panner.refDistance = refDistance;
  }

  // HRTF or equal-power. Only acts when the wish changes (a focus or nearest-rival change), never per frame.
  function panning(wantHrtf) {
    if (!place || wantHrtf === hrtf) return;
    hrtf = wantHrtf;
    try { spatial?.setHrtf?.(place, wantHrtf); } catch { /* old spatial */ }
  }

  const primary = primaryLayers(family);
  function readyCount() {
    let n = 0;
    for (let i = 0; i < primary.length; i++) if (ready(primary[i].id)) n++;
    return n;
  }

  function dispose(fadeS = RIVAL_FADE) {
    if (disposed) return;
    disposed = true;
    const t = ctx.currentTime;
    try { fade.gain.cancelScheduledValues?.(t); fade.gain.setTargetAtTime(0, t, Math.max(.005, fadeS / 3)); } catch { /* closed */ }
    // The fade gain carries the fade-out; the layers just stop once it is silent.
    for (const layer of layers.slice()) stopLayer(layer, fadeS * 2 + .05, false);
    try { lfo?.stop(t + fadeS + .05); } catch { /* stopped */ }
    setTimeout(() => {
      try {
        sum.disconnect(); filter.disconnect(); fade.disconnect(); lfo?.disconnect(); depth?.disconnect();
        if (place) { place.output.disconnect(); if (place.output !== place.input) place.input.disconnect(); }
      } catch { /* gone */ }
      // The HRTF slot is held until the panner is off the graph, so the cap counts fading voices too.
      try { if (place) spatial?.releasePanner?.(place); } catch { /* old spatial */ }
    }, (fadeS + .2) * 1000);
  }

  return {
    carId, family, model, update, position, dopplerRate, focus, panning, readyCount, dispose,
    get disposed() { return disposed; },
  };
}

// Fill `input` (reused) from a live actor. Reads latched kart/boost fields only.
function kartInput(input, actor, frame) {
  const k = actor.kart, b = actor.boost ?? EMPTY;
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
  let reverseIdle = 0;
  // Rival ranking scratch, reused (parallel arrays, sorted by insertion): rank() allocates nothing.
  const candSeat = [], candD = [], candCar = [];
  let candN = 0;
  let nearestSeat = -1;            // the nearest voiced rival (HRTF), with the same 15 % hysteresis
  // updateRivals() walks the Map with forEach and this one callback, so the walk allocates nothing.
  let walkFrame = null, walkDt = 0;
  const walkRival = (voice, seat) => updateRival(walkFrame, walkDt, seat, voice);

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
    nearestSeat = -1;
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

  function updateReverse(amount, dt) {
    if (amount <= 0 && !reverse) return;
    if (amount <= 0) {
      // Out of reverse: fade, then stop the oscillator rather than leave it running for the race.
      reverseIdle += dt;
      if (reverseIdle > REVERSE_IDLE_STOP) { stopReverse(); return; }
    } else reverseIdle = 0;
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
    const out = player.update(input, dt, handedOff ? 1 : 0, HANDOFF_FADE / 3, 1);
    if (!out) return;
    last = out;
    updateFlame(out);
    updateReverse(out.reverse, dt);
    if (out.backfire && handedOff && (player.family === 'kart' || player.family === 'heavy')) {
      core.play?.('kart.engine.backfire', {local: true, seat: frame.localSeat});
    }
  }

  // Every RIVAL_RANK_EVERY s, choose the rivals to voice: nearest first, within range, with hysteresis.
  // A new rival needs RIVAL_RANGE; a voiced one keeps its voice out to RIVAL_RANGE_OUT.
  function rank(frame) {
    const actors = frame.actors ?? NONE;
    const models = frame.models ?? setup?.models ?? EMPTY;
    const maxVoices = lowPower ? 2 : 4;
    candN = 0;
    for (let seat = 0; seat < actors.length; seat++) {
      const a = actors[seat];
      if (!a?.kart || seat === frame.localSeat || a === frame.local) continue;
      const p = models[a.id]?.position;
      if (!p) continue;
      const d = distance(frame, p);
      if (!(d <= (rivals.has(seat) ? RIVAL_RANGE_OUT : RIVAL_RANGE))) continue;
      // Insertion sort into the scratch arrays (at most a few dozen seats).
      let i = candN++;
      while (i > 0 && candD[i - 1] > d) {
        candSeat[i] = candSeat[i - 1]; candD[i] = candD[i - 1]; candCar[i] = candCar[i - 1];
        i--;
      }
      candSeat[i] = seat; candD[i] = d; candCar[i] = a.car;
    }
    // Drop voices whose rival left the range or changed car (deleting inside Map.forEach is safe).
    rivals.forEach(checkRival);
    for (let c = 0; c < candN; c++) {
      const seat = candSeat[c];
      if (rivals.has(seat)) continue;
      if (rivals.size < maxVoices) { rivals.set(seat, createEngineVoice(core, {carId: candCar[c], local: false})); continue; }
      // Full: the farthest voiced rival gives way only to one ≥ 15 % closer.
      let far = -1;
      for (let j = candN - 1; j > c; j--) if (rivals.has(candSeat[j])) { far = j; break; }
      if (far >= 0 && candD[c] < candD[far] * RIVAL_HYSTERESIS) {
        dropRival(candSeat[far]);
        rivals.set(seat, createEngineVoice(core, {carId: candCar[c], local: false}));
      }
    }
    // The nearest voiced rival gets HRTF; it keeps it until another is ≥ 15 % closer (no model flapping).
    let first = -1;
    for (let c = 0; c < candN; c++) if (rivals.has(candSeat[c])) { first = c; break; }
    const cur = nearestSeat >= 0 && rivals.has(nearestSeat) ? candIndex(nearestSeat) : -1;
    if (first < 0) nearestSeat = -1;
    else if (cur < 0 || candD[first] < candD[cur] * RIVAL_HYSTERESIS) nearestSeat = candSeat[first];
  }

  function checkRival(voice, seat) {
    const c = candIndex(seat);
    if (c < 0 || voice.carId !== candCar[c]) dropRival(seat);
  }

  function candIndex(seat) {
    for (let i = 0; i < candN; i++) if (candSeat[i] === seat) return i;
    return -1;
  }

  function distance(frame, p) {
    if (core.spatial?.distanceTo) return core.spatial.distanceTo(p.x, p.y, p.z);
    const c = frame.camera?.position ?? setup?.camera?.position;
    return c ? Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) : Infinity;
  }

  function updateRival(frame, dt, seat, voice) {
    const a = frame.actors?.[seat];
    const models = frame.models ?? setup?.models ?? EMPTY;
    const p = a && models[a.id]?.position;
    if (!a?.kart || !p) { dropRival(seat); return; }
    voice.position(p.x, p.y, p.z);
    const focus = frame.battleSeat === seat;
    voice.focus(focus, dt);
    voice.panning(!lowPower && (focus || seat === nearestSeat));
    const input = kartInput(rivalInput, a, frame);
    input.load = input.countdown ? (a.boost?.revThrottle ?? 0) : derivedLoad(a, frame.prevKart?.(seat));
    input.loadTau = .12;
    const rateScale = lowPower ? 1 : voice.dopplerRate(p.x, p.y, p.z, dt);
    voice.update(input, dt, focus ? 1.4125 : 1, RIVAL_FADE / 3, rateScale);
  }

  function updateRivals(frame, dt) {
    rankClock -= dt;
    if (rankClock <= 0) { rankClock = RIVAL_RANK_EVERY; rank(frame); }
    walkFrame = frame; walkDt = dt;
    rivals.forEach(walkRival);
    walkFrame = null;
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
      nearest: nearestSeat, hrtf: core.spatial?.hrtfCount ?? 0,
    };
  }

  return {race, menu, update, overlay, dispose, debug};
}
