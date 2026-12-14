// Music player (docs/audio/SOUND_ARCHITECTURE.md §12.4): runs the director's commands on Web Audio.
//
// Two <audio> elements (slots A and B, ping-pong) stream the songs through MediaElementAudioSourceNodes,
// so their level is a GainNode (element volume stays 1, which also works on iOS). The final-lap layer is
// a decoded AudioBuffer started at exact context times and re-synced to the song's bar grid every 8 bars.
//
// Each slot keeps a "virtual" schedule (id, start time, offset, rate). While playback is blocked (muted,
// frozen, hidden tab) nothing is fetched and the elements stay paused; when it is unblocked the slots start
// again where the schedule says they would be. Until then position() answers from the schedule, so the
// director's bar maths keeps working.
//
// Runtime only: needs an AudioContext. Never touches the sim.

const dbToGainSafe = (db) => (db <= -100 ? 0 : 10 ** (db / 20));

const PREROLL = 0.15;        // play() this early, muted, so the element is running at T
const CORRECT_S = 0.04;      // one seek at T when the element is further off than this
const RATE_EARLY = 0.02;     // set playbackRate this early
const ANCHOR_EVERY = 2;      // re-anchor the song clock this often (seconds)
const ANCHOR_ALPHA = 0.2;
const DRIFT_S = 0.03;        // re-sync the layer when it is further off than this
const DRIFT_BARS = 8;
const XFADE_S = 0.02;
const RESUME_FADE = 0.3;     // fade-in when a blocked slot starts again

function rampTo(param, value, at, fadeS) {
  try {
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(at);
    else { param.cancelScheduledValues(at); param.setValueAtTime(param.value, at); }
    if (fadeS > 0.005) param.linearRampToValueAtTime(value, at + fadeS);
    else param.setValueAtTime(value, at);
  } catch {
    param.value = value;
  }
}

/** Silence now, hold silence until `at`, then ramp to `value` over fadeS. */
function fadeIn(param, value, t, at, fadeS) {
  try {
    param.cancelScheduledValues(t);
    param.setValueAtTime(0, t);
    if (at > t) param.setValueAtTime(0, at);
    if (fadeS > 0.005) param.linearRampToValueAtTime(value, Math.max(at, t) + fadeS);
    else param.setValueAtTime(value, Math.max(at, t));
  } catch {
    param.value = value;
  }
}

function setNoPitchLock(el) {
  try { el.preservesPitch = false; } catch { /* old browser */ }
  try { el.mozPreservesPitch = false; } catch { /* not Firefox */ }
  try { el.webkitPreservesPitch = false; } catch { /* not WebKit */ }
}

const wrap = (x, len) => (len > 0 ? ((x % len) + len) % len : x);

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {AudioNode} o.songInput   mixer input 'music.song'
 * @param {AudioNode} o.layerInput  mixer input 'music.layer'
 * @param {(id:string)=>string[]} o.urls      stream URLs for a song id, best first ([] when it has no file)
 * @param {(id:string)=>AudioBuffer|null} o.buffer   the decoded layer, when ready
 * @param {(id:string)=>void} [o.want]        ask the loader for a buffer (never called while blocked)
 */
export function createMusicPlayer({ ctx, songInput, layerInput, urls = () => [], buffer = () => null, want = () => {},
  log = () => {}, makeElement = () => new Audio() }) {
  const now = () => ctx.currentTime;
  let blocked = true;
  const slots = { A: makeSlot('A'), B: makeSlot('B') };
  let layer = null;       // what the director asked for: {id, slot, at, offset, rate, gainDb, fadeS, songBar, layerBar}
  let layerVoice = null;  // what is sounding: {src, gain, startT, offset, rate}
  let layerPending = false;
  let nextDrift = Infinity;
  let disposed = false;

  function makeSlot(name) {
    return { name, el: null, gain: null, node: null, id: '', list: [], urlAt: 0, plan: null,
      anchor: null, lastCur: 0, anchorAt: 0, timers: new Set(), corrected: true, preload: '' };
  }

  function later(slot, atCtx, fn) {
    if (disposed) return;
    const wait = Math.max(0, (atCtx - now()) * 1000);
    const id = setTimeout(() => {
      slot?.timers.delete(id);
      if (disposed) return;
      // The context clock stops while suspended; wait again if this fired early in context time.
      if (now() < atCtx - 0.01 && ctx.state === 'running') later(slot, atCtx, fn);
      else if (ctx.state === 'running' || atCtx <= now()) fn();
      else later(slot, atCtx, fn);
    }, wait);
    slot?.timers.add(id);
    return id;
  }
  function clearTimers(slot) {
    for (const id of slot.timers) clearTimeout(id);
    slot.timers.clear();
  }

  function element(slot) {
    if (slot.el) return slot.el;
    const el = makeElement();
    el.preload = 'auto';
    el.loop = true;
    setNoPitchLock(el);
    slot.gain = ctx.createGain();
    slot.gain.gain.value = 0;
    slot.node = ctx.createMediaElementSource(el);
    slot.node.connect(slot.gain);
    slot.gain.connect(songInput);
    el.addEventListener('playing', () => anchorNow(slot));
    el.addEventListener('error', () => {
      // Try the next codec (e.g. .ogg refused → .mp3), once per file.
      if (slot.urlAt + 1 >= slot.list.length) { log('music: no playable file', slot.id); return; }
      slot.urlAt++;
      el.src = slot.list[slot.urlAt];
      if (slot.plan?.playing && !blocked) startElement(slot, now());
    });
    slot.el = el;
    return el;
  }

  /** Point a slot's element at a song (fetches: never while blocked). */
  function source(slot, id) {
    if (blocked) return false;
    const el = element(slot);
    if (slot.id === id && el.getAttribute?.('src')) return true;
    const list = urls(id);
    slot.id = id;
    slot.list = list;
    slot.urlAt = 0;
    slot.anchor = null;
    if (!list.length) { el.removeAttribute?.('src'); return false; }
    el.src = list[0];
    return true;
  }

  // --- song clock -----------------------------------------------------------------------------------------

  const duration = (slot) => (slot.el && Number.isFinite(slot.el.duration) && slot.el.duration > 0 ? slot.el.duration : 0);

  function planPos(slot, t) {
    const p = slot.plan;
    if (!p) return null;
    return wrap(p.offset + Math.max(0, t - p.at) * p.rate, duration(slot));
  }

  function anchorNow(slot) {
    const el = slot.el;
    if (!el) return;
    slot.anchor = { ctxT: now(), pos: el.currentTime, rate: el.playbackRate || 1 };
    slot.lastCur = el.currentTime;
    slot.anchorAt = now();
  }

  function anchorPos(slot, t) {
    const a = slot.anchor;
    return wrap(a.pos + (t - a.ctxT) * a.rate, duration(slot));
  }

  function refreshAnchor(slot, t) {
    const el = slot.el;
    if (!el || el.paused || !slot.anchor) return;
    const cur = el.currentTime;
    if (cur + 0.25 < slot.lastCur) {
      anchorNow(slot); // loop wrap: the bar grid restarts at 0
      return;
    }
    slot.lastCur = cur;
    if (t - slot.anchorAt < ANCHOR_EVERY) return;
    const predicted = anchorPos(slot, t);
    let err = cur - predicted;
    const len = duration(slot);
    if (len > 0 && Math.abs(err) > len / 2) err -= Math.sign(err) * len;
    slot.anchor = { ctxT: t, pos: wrap(predicted + ANCHOR_ALPHA * err, len), rate: el.playbackRate || slot.anchor.rate };
    slot.anchorAt = t;
  }

  function position(name) {
    const slot = slots[name];
    if (!slot?.plan) return null;
    const t = now();
    if (slot.anchor && slot.el && !slot.el.paused) return { pos: anchorPos(slot, t), rate: slot.anchor.rate };
    if (t < slot.plan.at) return null;
    return { pos: planPos(slot, t), rate: slot.plan.rate };
  }

  // --- starting and stopping ------------------------------------------------------------------------------

  function startElement(slot, t) {
    const el = slot.el;
    const p = slot.plan;
    if (!el || !p || blocked) return;
    const target = t < p.at ? Math.max(0, p.offset - (p.at - t) * p.rate) : planPos(slot, t);
    try { el.currentTime = target; } catch { /* not seekable yet; the correction below fixes it */ }
    el.playbackRate = p.rate;
    slot.corrected = false;
    const play = el.play?.();
    play?.catch?.(() => {});
    // One correction once the element should be in place.
    later(slot, Math.max(p.at, t) + 0.12, () => correct(slot));
  }

  function correct(slot) {
    const el = slot.el;
    if (!el || el.paused || !slot.plan || slot.corrected) return;
    slot.corrected = true;
    const t = now();
    const want = planPos(slot, t);
    let err = el.currentTime - want;
    const len = duration(slot);
    if (len > 0 && Math.abs(err) > len / 2) err -= Math.sign(err) * len;
    if (Math.abs(err) > CORRECT_S) {
      try { el.currentTime = want; } catch { /* leave it */ }
      log('music: corrected', slot.name, err.toFixed(3));
    }
    anchorNow(slot);
  }

  function stream({ slot: name, id, at, offset = 0, gainDb = 0, fadeS = 0 }) {
    const slot = slots[name];
    if (!slot) return;
    clearTimers(slot);
    const t = now();
    at = Math.max(at ?? t, t - 1);
    slot.plan = { id, at, offset, rate: 1, gainDb, playing: true };
    slot.anchor = null;
    if (!source(slot, id)) {
      if (!blocked) log('music: no file for', id);
      return;
    }
    fadeIn(slot.gain.gain, dbToGainSafe(gainDb), t, at, fadeS);
    const lead = Math.min(PREROLL, offset > 0 ? offset : 0);
    if (at - lead > t + 0.005) {
      slot.el.pause();
      later(slot, at - lead, () => startElement(slot, now()));
    } else {
      startElement(slot, t);
    }
  }

  function fade({ slot: name, gainDb, fadeS = 0, at }) {
    const slot = slots[name];
    if (!slot) return;
    if (slot.plan) slot.plan.gainDb = gainDb;
    if (slot.gain) rampTo(slot.gain.gain, dbToGainSafe(gainDb), Math.max(at ?? 0, now()), fadeS);
  }

  function stop({ slot: name, fadeS = 0, at }) {
    const slot = slots[name];
    if (!slot) return;
    clearTimers(slot);
    const t = Math.max(at ?? 0, now());
    slot.plan = null;
    slot.anchor = null;
    if (slot.gain) rampTo(slot.gain.gain, 0, t, fadeS);
    if (slot.el) later(slot, t + fadeS + 0.02, () => { if (!slot.plan) slot.el.pause(); });
  }

  function preload({ slot: name, id }) {
    const slot = slots[name];
    if (!slot || !id) return;
    slot.preload = id;
    if (slot.plan) return; // busy; the stream command will point it at the song
    if (source(slot, id)) {
      try { slot.el.load?.(); } catch { /* best effort */ }
      slot.preload = '';
    }
  }

  function rate({ slot: name, rate: r, at }) {
    const slot = slots[name];
    if (!slot?.plan || !(r > 0)) return;
    const t = Math.max(at ?? 0, now());
    // Keep the schedule continuous across the change.
    slot.plan.offset = planPos(slot, t) ?? slot.plan.offset;
    slot.plan.at = t;
    slot.plan.rate = r;
    later(slot, t - RATE_EARLY, () => {
      const el = slot.el;
      if (!el || !slot.plan) return;
      const pos = slot.anchor && !el.paused ? anchorPos(slot, now()) : el.currentTime;
      setNoPitchLock(el);
      el.playbackRate = r;
      if (!el.paused) slot.anchor = { ctxT: now(), pos, rate: r };
    });
  }

  // --- final-lap layer ------------------------------------------------------------------------------------

  function songRate() {
    const p = layer && position(layer.slot);
    return p?.rate || 1;
  }

  /** Start a layer voice at context time T with buffer offset `offset`, cross-fading any old one. */
  function startVoice(T, offset, fadeS) {
    const buf = buffer(layer.id);
    if (!buf) return false;
    const t = now();
    const startT = Math.max(T, t);
    const off = wrap(offset + (startT - T) * layer.rate, buf.duration);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = layer.rate;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(layerInput);
    rampTo(gain.gain, dbToGainSafe(layer.gainDb), startT, fadeS);
    src.start(startT, off);
    if (layerVoice) endVoice(layerVoice, startT, XFADE_S);
    layerVoice = { src, gain, startT, offset: off, rate: layer.rate, duration: buf.duration };
    nextDrift = startT + (DRIFT_BARS * layer.songBar) / songRate();
    return true;
  }

  function endVoice(v, at, fadeS) {
    rampTo(v.gain.gain, 0, at, fadeS);
    try { v.src.stop(at + fadeS + 0.05); } catch { /* already stopped */ }
    setTimeout(() => { try { v.src.disconnect(); v.gain.disconnect(); } catch { /* gone */ } }, (at - now() + fadeS + 0.2) * 1000);
  }

  function layerCmd(c) {
    layer = { ...c };
    if (layerVoice) { endVoice(layerVoice, now(), XFADE_S); layerVoice = null; }
    layerPending = blocked || !startVoice(c.at, c.offset ?? 0, c.fadeS ?? 0);
    if (layerPending && !blocked) want(c.id);
  }

  function layerStop({ fadeS = 0, at } = {}) {
    layer = null;
    layerPending = false;
    nextDrift = Infinity;
    if (layerVoice) { endVoice(layerVoice, Math.max(at ?? 0, now()), fadeS); layerVoice = null; }
  }

  /** Layer bars elapsed at song-time position for a start bar line `T` (the layer runs bar-for-bar with the song). */
  function alignedStart(t) {
    const p = position(layer.slot);
    if (!p) return null;
    const bar = layer.songBar;
    const phase = wrap(p.pos, bar);
    let T = t + (bar - phase) / p.rate;
    if (T - t < 0.05) T += bar / p.rate;
    const bars = Math.max(0, Math.round(((T - layer.at) * p.rate) / bar));
    return { T, offset: bars * layer.layerBar };
  }

  function driftCheck(t) {
    if (!layer) return;
    if (layerPending) {
      if (blocked || !buffer(layer.id)) return;
      const a = alignedStart(t);
      if (a && startVoice(a.T, a.offset, layer.fadeS ?? 0.5)) layerPending = false;
      return;
    }
    if (!layerVoice || t < nextDrift) return;
    const p = position(layer.slot);
    const rateNow = p?.rate || 1;
    nextDrift = t + (DRIFT_BARS * layer.songBar) / rateNow;
    if (!p) return;
    const v = layerVoice;
    const fSong = wrap(p.pos, layer.songBar) / layer.songBar;
    const layerPos = v.offset + (t - v.startT) * v.rate;
    const fLayer = wrap(layerPos, layer.layerBar) / layer.layerBar;
    let diff = fLayer - fSong;
    diff -= Math.round(diff);
    const errS = (diff * layer.songBar) / rateNow;
    if (Math.abs(errS) <= DRIFT_S) return;
    const phase = wrap(p.pos, layer.songBar);
    let T = t + (layer.songBar - phase) / rateNow;
    if (T - t < 0.05) T += layer.songBar / rateNow;
    const bars = Math.round((v.offset + (T - v.startT) * v.rate) / layer.layerBar);
    log('music: layer re-sync', errS.toFixed(3));
    startVoice(T, bars * layer.layerBar, XFADE_S);
  }

  // --- blocking (mute / freeze / hidden) ------------------------------------------------------------------

  function setBlocked(on) {
    on = !!on;
    if (on === blocked) return;
    blocked = on;
    const t = now();
    for (const slot of Object.values(slots)) {
      if (on) {
        clearTimers(slot);
        slot.el?.pause();
        slot.anchor = null;
        continue;
      }
      if (slot.plan?.playing) {
        if (!source(slot, slot.plan.id)) continue;
        fadeIn(slot.gain.gain, dbToGainSafe(slot.plan.gainDb), t, slot.plan.at, RESUME_FADE);
        if (slot.plan.at > t + PREROLL) later(slot, slot.plan.at - PREROLL, () => startElement(slot, now()));
        else startElement(slot, t);
      } else if (slot.preload) {
        preload({ slot: slot.name, id: slot.preload });
      }
    }
    if (on && layerVoice) { endVoice(layerVoice, t, XFADE_S); layerVoice = null; }
    if (layer) layerPending = true;
    if (!on && layer && !buffer(layer.id)) want(layer.id);
  }

  /**
   * Make both elements once, during a user gesture, and nudge them with play()/pause() while they have no
   * source (no fetch). Mobile browsers then allow later play() calls that are not in a gesture.
   */
  function prime() {
    if (blocked || disposed) return;
    for (const slot of Object.values(slots)) {
      if (slot.primed) continue;
      slot.primed = true;
      const el = element(slot);
      if (el.getAttribute?.('src')) continue;
      try { el.play?.()?.catch?.(() => {}); el.pause?.(); } catch { /* nothing to prime */ }
    }
  }

  function tick() {
    if (disposed || blocked) return;
    const t = now();
    for (const slot of Object.values(slots)) refreshAnchor(slot, t);
    driftCheck(t);
  }

  function run(c) {
    switch (c.cmd) {
      case 'stream': return stream(c);
      case 'fade': return fade(c);
      case 'stop': return stop(c);
      case 'preload': return preload(c);
      case 'rate': return rate(c);
      case 'layer': return layerCmd(c);
      case 'layerStop': return layerStop(c);
      default: return undefined;
    }
  }

  function dispose() {
    disposed = true;
    for (const slot of Object.values(slots)) {
      clearTimers(slot);
      try { slot.el?.pause(); slot.el?.removeAttribute?.('src'); slot.node?.disconnect(); slot.gain?.disconnect(); } catch { /* gone */ }
    }
    if (layerVoice) { try { layerVoice.src.stop(); layerVoice.gain.disconnect(); } catch { /* gone */ } }
    layerVoice = null;
  }

  function debug() {
    const s = (slot) => ({ id: slot.plan?.id ?? slot.id, playing: !!slot.el && !slot.el.paused, pos: position(slot.name)?.pos ?? null,
      rate: slot.plan?.rate ?? null, gain: slot.gain?.gain.value ?? null });
    return { blocked, A: s(slots.A), B: s(slots.B), layer: layer ? { id: layer.id, pending: layerPending, sounding: !!layerVoice } : null };
  }

  return { run, position, setBlocked, prime, tick, dispose, debug, get blocked() { return blocked; } };
}
