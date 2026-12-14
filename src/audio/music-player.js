// Music player (docs/audio/SOUND_ARCHITECTURE.md §12.4): runs the director's commands on Web Audio.
//
// Two slots (A and B, ping-pong) each hold a song. A race song is decoded into an AudioBuffer when the
// device can afford it (decodeSongs, i.e. not lowPower): it then loops sample-accurately on the context clock,
// the same clock as the final-lap layer, so the two cannot drift and survive a suspend (hidden tab, freeze,
// mute) exactly where they were. Until the decode is ready (and always on lowPower, and for the menu theme)
// the slot streams through an <audio> element and a MediaElementAudioSourceNode; when the buffer arrives the
// slot hands over to it on the next bar line with a short crossfade. A slot's level is a GainNode (element
// volume stays 1, which also works on iOS). The final-lap layer is a decoded AudioBuffer started at exact
// context times and checked against the song's bar grid every 8 bars (10 ms on the decoded clock; 30 ms
// against an element, whose currentTime jitters by about that much).
//
// Memory: a decoded song is ~25–50 MB of float samples. Only race songs are decoded, only the latest one is
// kept, and release() (leaving the race) drops it once nothing plays it.
//
// Each slot keeps a "virtual" schedule (id, start time, offset, rate). While playback is blocked (muted,
// frozen, hidden tab) nothing is fetched, no element is made and the elements stay paused; when it is
// unblocked the slots start again where the schedule says they would be (the context clock stops while it
// is suspended, so that is where the song was). Until then position() answers from the schedule, so the
// director's bar maths keeps working.
//
// Robustness: every play() promise is handled (a play that needs a gesture is retried by prime()), a
// codec the browser refuses moves on to the next file, a stalled element stops the song clock until it
// plays again, an element that ends (loop ignored) is restarted, and each slot keeps its one element.
//
// Runtime only: needs an AudioContext. Never touches the sim. tick() allocates nothing.

const dbToGainSafe = (db) => (db <= -100 ? 0 : 10 ** (db / 20));

const PREROLL = 0.15;        // play() this early, muted, so the element is running at T
const CORRECT_S = 0.04;      // one seek at T when the element is further off than this
const RATE_EARLY = 0.02;     // set playbackRate this early
const ANCHOR_EVERY = 2;      // re-anchor the song clock this often (seconds)
const ANCHOR_ALPHA = 0.2;
const DRIFT_S = 0.01;        // re-sync the layer when it is further off than this (decoded song: one clock)
const DRIFT_ELEMENT_S = 0.03; // … against an <audio> element (currentTime jitter is ~10–20 ms)
const DRIFT_BARS = 8;
const XFADE_S = 0.02;
const RESUME_FADE = 0.3;     // fade-in when a blocked slot starts again
const DECLICK_S = 0.03;
const HANDOVER_S = 0.03;     // element → decoded buffer crossfade (same audio, same position)
const HANDOVER_LEAD = 0.1;   // the handover bar line is at least this far ahead
const SWAP_FILE_S = 1.5;     // … a longer crossfade if the element plays another file than the decoded one      // a slot that is still sounding fades out this fast before it restarts
const SUSPENDED_POLL_MS = 100; // how often a timer re-checks a suspended context
const HAVE_CURRENT_DATA = 2, HAVE_FUTURE_DATA = 3;
const MEDIA_ERR_ABORTED = 1;

const EQUAL_POWER_MIN = 0.5;  // fades this long follow an equal-power curve (§9); shorter ones are linear
const CURVE_POINTS = 32;

/** Ramp from the held value at `at`; a fade ≥ .5 s to or from silence takes the equal-power shape (cos out, sin in). */
function rampTo(param, value, at, fadeS) {
  let from = 0;
  try {
    from = param.value;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(at);
    else { param.cancelScheduledValues(at); param.setValueAtTime(param.value, at); }
  } catch {
    param.value = value;
    return;
  }
  if (fadeS >= EQUAL_POWER_MIN && equalPower(param, from, value, at, fadeS)) return;
  try {
    if (fadeS > 0.005) param.linearRampToValueAtTime(value, at + fadeS);
    else param.setValueAtTime(value, at);
  } catch {
    param.value = value;
  }
}

/** cos/sin curve for a fade out to or in from silence (between two levels it would overshoot: linear then). */
function equalPower(param, from, to, at, fadeS) {
  if (typeof param.setValueCurveAtTime !== 'function' || !(Math.abs(to - from) > 1e-4) || Math.min(from, to) > 1e-3) return false;
  try {
    const curve = new Float32Array(CURVE_POINTS);
    for (let i = 0; i < CURVE_POINTS; i++) {
      const x = (i / (CURVE_POINTS - 1)) * (Math.PI / 2);
      curve[i] = from * Math.cos(x) + to * Math.sin(x);
    }
    param.setValueCurveAtTime(curve, at, fadeS);
    return true;
  } catch {
    return false; // overlapping automation in an old browser: the linear ramp instead
  }
}

/** Silence now, hold silence until `at`, then ramp to `value` over fadeS. Only for a slot that is not sounding. */
function fadeIn(param, value, t, at, fadeS) {
  try {
    param.cancelScheduledValues(t);
    param.setValueAtTime(0, t);
    if (at > t) param.setValueAtTime(0, at);
  } catch {
    param.value = value;
    return;
  }
  const start = Math.max(at, t);
  if (fadeS >= EQUAL_POWER_MIN && equalPower(param, 0, value, start, fadeS)) return;
  try {
    if (fadeS > 0.005) param.linearRampToValueAtTime(value, start + fadeS);
    else param.setValueAtTime(value, start);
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
const readyState = (el) => (typeof el.readyState === 'number' ? el.readyState : 4);

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {AudioNode} o.songInput   mixer input 'music.song'
 * @param {AudioNode} o.layerInput  mixer input 'music.layer'
 * @param {(id:string)=>string[]} o.urls      stream URLs for a song id, best first ([] when it has no file)
 * @param {(id:string)=>AudioBuffer|null} o.buffer   the decoded layer, when ready
 * @param {(id:string)=>void} [o.want]        ask the loader for a buffer (never called while blocked)
 * @param {boolean} [o.decodeSongs]  decode race songs (preloaded ones) and loop them from a buffer
 * @param {(id:string, lenS:number)=>({bar:number, loopS:number}|null)} [o.grid]  a song's bar grid (loopGrid)
 * @param {Function} [o.fetchImpl]   fetch for the song decode (default globalThis.fetch)
 */
export function createMusicPlayer({ ctx, songInput, layerInput, urls = () => [], buffer = () => null, want = () => {},
  log = () => {}, makeElement = () => new Audio(), decodeSongs = false, grid = () => null, fetchImpl = null }) {
  const now = () => ctx.currentTime;
  let blocked = true;
  const slots = { A: makeSlot('A'), B: makeSlot('B') };
  const SLOTS = [slots.A, slots.B];
  let layer = null;       // what the director asked for: {id, slot, at, offset, rate, gainDb, fadeS, songBar, layerBar, layerLoop}
  let layerVoice = null;  // what is sounding: {src, gain, startT, offset, rate, len}
  let layerPending = false;
  let nextDrift = Infinity;
  let disposed = false;
  const doFetch = fetchImpl ?? (typeof globalThis.fetch === 'function' ? (...a) => globalThis.fetch(...a) : null);
  const canDecode = !!decodeSongs && typeof ctx.decodeAudioData === 'function' && typeof doFetch === 'function';
  const songs = new Map();  // decoded race songs: id → {status:'loading'|'ready'|'failed', buffer, url, ctrl, dead}
  let lastSong = '';        // the race song to keep decoded until release()

  function makeSlot(name) {
    return { name, el: null, gain: null, elGain: null, node: null, voice: null, id: '', list: [], urlAt: 0, fresh: false, plan: null,
      anchor: { ctxT: 0, pos: 0, rate: 1 }, anchored: false, stalled: false, lastCur: 0, anchorAt: 0,
      timers: new Set(), corrected: true, preload: '', primed: false, needsGesture: false };
  }

  function later(slot, atCtx, fn) {
    if (disposed) return undefined;
    const running = ctx.state === 'running';
    const wait = running ? Math.max(0, (atCtx - now()) * 1000) : Math.max(SUSPENDED_POLL_MS, (atCtx - now()) * 1000);
    const id = setTimeout(() => {
      slot?.timers.delete(id);
      if (disposed) return;
      // The context clock stops while suspended; wait again if this fired early in context time.
      if (ctx.state === 'running' ? now() < atCtx - 0.01 : atCtx > now()) { later(slot, atCtx, fn); return; }
      try { fn(); } catch (err) { log('music: timer failed', String(err)); }
    }, wait);
    slot?.timers.add(id);
    return id;
  }
  function clearTimers(slot) {
    for (const id of slot.timers) clearTimeout(id);
    slot.timers.clear();
  }

  function safePlay(slot) {
    const el = slot.el;
    let p;
    try { p = el.play?.(); } catch (err) { log('music: play() threw', String(err)); return; }
    if (p && typeof p.then === 'function') {
      p.then(() => { slot.needsGesture = false; }, (err) => {
        // NotAllowedError: the browser wants a gesture; prime() retries on the next one. AbortError: a
        // pause() or a new src interrupted it, which is fine.
        if (err?.name === 'NotAllowedError') { slot.needsGesture = true; log('music: play() needs a gesture', slot.name); }
      });
    }
  }

  /** The slot's level (made without an element, so a decoded song needs no <audio>). */
  function slotGain(slot) {
    if (slot.gain) return slot.gain;
    slot.gain = ctx.createGain();
    slot.gain.gain.value = 0;
    slot.gain.connect(songInput);
    return slot.gain;
  }

  function element(slot) {
    if (slot.el) return slot.el;
    const el = makeElement();
    el.preload = 'auto';
    el.loop = true;
    setNoPitchLock(el);
    slotGain(slot);
    slot.elGain = ctx.createGain();
    slot.elGain.gain.value = 1;
    slot.node = ctx.createMediaElementSource(el);
    slot.node.connect(slot.elGain);
    slot.elGain.connect(slot.gain);
    const on = (type, fn) => el.addEventListener(type, () => { try { if (!disposed) fn(); } catch (err) { log('music: ' + type, String(err)); } });
    on('playing', () => {
      slot.stalled = false;
      if (!slot.corrected) correct(slot);
      else anchorNow(slot);
    });
    on('waiting', () => stall(slot));
    on('stalled', () => { if (readyState(el) < HAVE_FUTURE_DATA) stall(slot); });
    // loop=true means this should not happen; if a browser ends anyway, go on where the schedule is.
    on('ended', () => { if (slot.plan?.playing && !blocked) startElement(slot, now()); });
    on('error', () => {
      if (el.error?.code === MEDIA_ERR_ABORTED || !slot.list.length) return;
      // Try the next codec (e.g. .ogg refused → .mp3), once per file. Never fetch while blocked: setBlocked
      // picks the next file up when it is unblocked.
      if (slot.urlAt + 1 >= slot.list.length) { slot.urlAt = slot.list.length; log('music: no playable file', slot.id); return; }
      slot.urlAt++;
      slot.anchored = false;
      if (blocked) { el.removeAttribute?.('src'); return; }
      el.src = slot.list[slot.urlAt];
      slot.fresh = true;
      // A start that is still waiting on its timer picks the new file up then.
      if (slot.plan?.playing && slot.plan.startAt - PREROLL <= now() + 0.005) startElement(slot, now());
    });
    slot.el = el;
    return el;
  }

  /** Point a slot's element at a song (fetches: never while blocked). False when it has no playable file. */
  function source(slot, id) {
    if (blocked) return false;
    const el = element(slot);
    slot.fresh = false;
    if (slot.id === id && slot.list.length) {
      if (el.getAttribute?.('src')) return slot.urlAt < slot.list.length;
      if (slot.urlAt >= slot.list.length) return false; // every file failed
      el.src = slot.list[slot.urlAt];
      slot.fresh = true;
      return true;
    }
    const list = urls(id) ?? [];
    slot.id = id;
    slot.list = list;
    slot.urlAt = 0;
    slot.anchored = false;
    slot.stalled = false;
    if (!list.length) {
      // No file: make sure the element is not still playing what it had.
      try { el.pause(); el.removeAttribute?.('src'); } catch { /* nothing loaded */ }
      return false;
    }
    el.src = list[0];
    slot.fresh = true;
    return true;
  }

  // --- song clock -----------------------------------------------------------------------------------------

  const duration = (slot) => (slot.voice ? slot.voice.len
    : slot.el && Number.isFinite(slot.el.duration) && slot.el.duration > 0 ? slot.el.duration : 0);

  /** Unwrapped schedule position at t (before `at` the rate before the last change applies). */
  function rawPos(p, t) {
    const dt = t - p.at;
    return p.offset + dt * (dt >= 0 ? p.rate : p.preRate);
  }
  function planPos(slot, t) {
    const p = slot.plan;
    if (!p) return null;
    return wrap(rawPos(p, Math.max(t, p.startAt)), duration(slot));
  }

  function anchorNow(slot) {
    const el = slot.el;
    if (!el) return;
    const t = now();
    slot.anchor.ctxT = t;
    slot.anchor.pos = el.currentTime;
    slot.anchor.rate = el.playbackRate || 1;
    slot.anchored = true;
    slot.lastCur = el.currentTime;
    slot.anchorAt = t;
  }

  function stall(slot) {
    if (!slot.el || slot.el.paused) return;
    slot.stalled = true;
    slot.anchored = false;
  }

  function anchorPos(slot, t) {
    const a = slot.anchor;
    return wrap(a.pos + (t - a.ctxT) * a.rate, duration(slot));
  }

  function refreshAnchor(slot, t) {
    const el = slot.el;
    if (!el || el.paused || !slot.anchored) return;
    const cur = el.currentTime;
    if (cur + 0.25 < slot.lastCur) {
      anchorNow(slot); // loop wrap: the bar grid restarts at 0
      // Check the layer at once: a song file that is not whole bars moves its grid at the wrap.
      if (layerVoice && layer?.slot === slot.name) nextDrift = t;
      return;
    }
    slot.lastCur = cur;
    if (t - slot.anchorAt < ANCHOR_EVERY) return;
    const predicted = anchorPos(slot, t);
    let err = cur - predicted;
    const len = duration(slot);
    if (len > 0 && Math.abs(err) > len / 2) err -= Math.sign(err) * len;
    slot.anchor.pos = wrap(predicted + ANCHOR_ALPHA * err, len);
    slot.anchor.ctxT = t;
    slot.anchor.rate = el.playbackRate || slot.anchor.rate;
    slot.anchorAt = t;
  }

  /** { pos, rate, len } on a slot (len: where the element wraps, 0 unknown), or null before it starts. */
  function position(name) {
    const slot = slots[name];
    if (!slot?.plan) return null;
    const t = now();
    if (t < slot.plan.startAt) return null;
    const len = duration(slot);
    const el = slot.el;
    if (!slot.voice && el && !el.paused && !blocked) {
      if (slot.anchored) return { pos: anchorPos(slot, t), rate: slot.anchor.rate, len };
      // Stalled mid-song: the element holds its place until it plays again.
      if (slot.stalled) return { pos: el.currentTime, rate: el.playbackRate || slot.plan.rate, len };
    }
    return { pos: planPos(slot, t), rate: t < slot.plan.at ? slot.plan.preRate : slot.plan.rate, len };
  }

  /** The loop length of a song that a slot holds (seconds, 0 when it is not loaded). */
  function loopLength(id) {
    for (let i = 0; i < SLOTS.length; i++) {
      const slot = SLOTS[i];
      if ((slot.voice?.id === id || slot.id === id) && duration(slot) > 0) return duration(slot);
    }
    const b = decoded(id);
    return b ? songLoop(id, b) : 0;
  }

  // --- decoded songs --------------------------------------------------------------------------------------

  const decoded = (id) => { const r = songs.get(id); return r?.status === 'ready' ? r.buffer : null; };

  /** A decoded song's loop: its whole-bar length when the buffer holds it (codec padding cut off), else all of it. */
  function songLoop(id, buf) {
    let g = null;
    try { g = grid(id, buf.duration); } catch { g = null; }
    const L = g?.loopS;
    if (L > 0 && buf.duration >= L - 0.002 && buf.duration - L <= 0.25 * (g.bar || 1)) return Math.min(L, buf.duration);
    return buf.duration;
  }

  function decodeData(data) {
    return new Promise((resolve, reject) => {
      try {
        const p = ctx.decodeAudioData(data, resolve, reject);
        if (p && typeof p.then === 'function') p.then(resolve, reject);
      } catch (e) { reject(e); }
    });
  }

  /** Fetch and decode the preloaded race song (never while blocked, only indexed URLs, once). */
  function decodeSong(id) {
    if (!canDecode || blocked || disposed || !id || id !== lastSong || songs.has(id)) return;
    const list = urls(id) ?? [];
    if (!list.length) return;
    const rec = { status: 'loading', buffer: null, url: '', ctrl: typeof AbortController === 'function' ? new AbortController() : null, dead: false };
    songs.set(id, rec);
    (async () => {
      for (const url of list) {
        try {
          const res = await doFetch(url, rec.ctrl ? { signal: rec.ctrl.signal } : undefined);
          if (rec.dead) return;
          if (!res || res.ok === false) throw new Error('http ' + (res?.status ?? '?'));
          const data = await res.arrayBuffer();
          if (rec.dead) return;
          const buf = await decodeData(data);
          if (rec.dead) return;
          rec.buffer = buf; rec.url = url; rec.status = 'ready';
          log('music: decoded', id);
          songReady(id);
          return;
        } catch (err) {
          if (rec.dead) return;
          log('music: decode failed', { url, err: String(err?.message ?? err) });
        }
      }
      rec.status = 'failed'; // the element keeps streaming it
    })().catch(() => {});
  }

  function dropSong(id, rec) {
    rec.dead = true;
    try { rec.ctrl?.abort(); } catch { /* done */ }
    rec.buffer = null;
    songs.delete(id);
  }

  const inUse = (id) => id === lastSong || SLOTS.some((s) => s.plan?.id === id || s.voice?.id === id || s.preload === id);

  /** Drop decoded songs nothing plays or waits for (the latest race song stays until release()). */
  function sweep() {
    for (const [id, rec] of songs) if (!inUse(id)) dropSong(id, rec);
  }

  /** Leaving the race: the decoded song goes as soon as nothing plays it. */
  function release() {
    lastSong = '';
    sweep();
  }

  /** Start the decoded song on a slot at T (≥ now), where its plan says it is then. */
  function startSongVoice(slot, T, fadeS = 0) {
    const p = slot.plan;
    const buf = p && decoded(p.id);
    if (!buf) return false;
    const t = now();
    const startT = Math.max(T, t, p.startAt);
    const len = songLoop(p.id, buf);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (len < buf.duration) { src.loopStart = 0; src.loopEnd = len; }
    src.playbackRate.value = startT < p.at ? p.preRate : p.rate;
    if (startT < p.at && p.rate !== p.preRate) { try { src.playbackRate.setValueAtTime(p.rate, p.at); } catch { /* old browser */ } }
    const g = ctx.createGain();
    g.gain.value = fadeS > 0 ? 0 : 1;
    if (fadeS > 0) rampTo(g.gain, 1, startT, fadeS);
    src.connect(g);
    g.connect(slotGain(slot));
    src.start(startT, wrap(rawPos(p, startT), len));
    if (slot.voice) endSongVoice(slot.voice, startT, fadeS > 0 ? fadeS : XFADE_S);
    slot.voice = { id: p.id, src, gain: g, len };
    return true;
  }

  function endSongVoice(v, at, fadeS) {
    rampTo(v.gain.gain, 0, at, fadeS);
    try { v.src.stop(at + fadeS + 0.05); } catch { /* already stopped */ }
    setTimeout(() => {
      try { v.src.disconnect(); v.gain.disconnect(); } catch { /* gone */ }
      sweep();
    }, Math.max(0, at - now() + fadeS + 0.2) * 1000);
  }

  function pauseElement(slot) {
    try { if (slot.el && !slot.el.paused) slot.el.pause(); } catch { /* gone */ }
    slot.anchored = false;
  }

  /** A decode finished: every slot streaming that song moves to the buffer on its next bar line. */
  function songReady(id) {
    const t = now();
    for (let i = 0; i < SLOTS.length; i++) {
      const slot = SLOTS[i];
      const p = slot.plan;
      if (!p?.playing || p.id !== id || slot.voice) continue;
      const el = slot.el;
      if (blocked || !el || el.paused || t < p.startAt) {
        // Nothing audible from the element: start the buffer where the plan is and let the element rest.
        clearTimers(slot);
        pauseElement(slot);
        startSongVoice(slot, t);
        continue;
      }
      if (p.at > t) { later(slot, p.at + 0.05, () => songReady(id)); continue; } // a rate change is pending
      const pos = position(slot.name);
      if (!pos) continue;
      let bar = 0;
      try { bar = grid(id, duration(slot))?.bar ?? 0; } catch { bar = 0; }
      const r = pos.rate || 1;
      let T = t + HANDOVER_LEAD;
      if (bar > 0) {
        const target = pos.pos + HANDOVER_LEAD * r;
        T = t + (Math.ceil(target / bar - 1e-9) * bar - pos.pos) / r;
      }
      // Re-base the plan on what the element is really playing, so the buffer starts on the same sample.
      p.offset = pos.pos + (T - t) * r;
      p.at = T;
      p.rate = p.preRate = r;
      const sameFile = songs.get(id)?.url === slot.list[slot.urlAt];
      const xf = sameFile ? HANDOVER_S : SWAP_FILE_S;
      clearTimers(slot);
      startSongVoice(slot, T, xf);
      if (slot.elGain) rampTo(slot.elGain.gain, 0, T, xf);
      later(slot, T + xf + 0.05, () => { if (slot.voice) pauseElement(slot); });
      log('music: hand-over to the decoded song', { slot: slot.name, at: T });
    }
  }

  // --- starting and stopping ------------------------------------------------------------------------------

  function startElement(slot, t) {
    const el = slot.el;
    const p = slot.plan;
    if (!el || !p || blocked) return;
    const target = t < p.startAt ? Math.max(0, rawPos(p, t)) : planPos(slot, t);
    try { el.currentTime = target; } catch { /* not seekable yet; the correction fixes it */ }
    try { el.playbackRate = t < p.at ? p.preRate : p.rate; } catch { /* out of range */ }
    if (t < p.at && p.rate !== p.preRate) later(slot, p.at - RATE_EARLY, () => switchRate(slot));
    slot.corrected = false;
    slot.anchored = false;
    slot.stalled = false;
    safePlay(slot);
    // One correction once the element should be in place ('playing' does it if the file was not ready).
    later(slot, Math.max(p.startAt, t) + 0.12, () => correct(slot));
  }

  function correct(slot) {
    const el = slot.el;
    if (!el || el.paused || !slot.plan || slot.corrected) return;
    if (readyState(el) < HAVE_CURRENT_DATA) return; // still loading: 'playing' corrects
    const t = now();
    if (t < slot.plan.startAt) { anchorNow(slot); return; } // the muted pre-roll: the timer at T corrects
    slot.corrected = true;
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

  /** Point the element at the plan's song, open the gain from `at` and start it on time. */
  function begin(slot, t) {
    const p = slot.plan;
    if (!p) return;
    if (decoded(p.id)) {
      // Decoded: no element, no fetch (also while blocked: the clock is stopped, it waits in place).
      pauseElement(slot);
      fadeIn(slotGain(slot).gain, dbToGainSafe(p.gainDb), t, p.startAt, p.fadeS);
      startSongVoice(slot, p.startAt);
      return;
    }
    if (blocked) return;
    if (slot.voice) { endSongVoice(slot.voice, t, XFADE_S); slot.voice = null; }
    if (slot.elGain) rampTo(slot.elGain.gain, 1, t, 0);
    decodeSong(p.id);
    if (!source(slot, p.id)) {
      log('music: no file for', p.id);
      return;
    }
    fadeIn(slot.gain.gain, dbToGainSafe(p.gainDb), t, p.startAt, p.fadeS);
    const lead = Math.min(PREROLL, p.offset > 0 ? p.offset : 0);
    if (p.startAt - lead > t + 0.005) {
      try { slot.el.pause(); } catch { /* not started */ }
      later(slot, p.startAt - lead, () => startElement(slot, now()));
    } else {
      startElement(slot, t);
    }
  }

  function stream({ slot: name, id, at, offset = 0, gainDb = 0, fadeS = 0 }) {
    const slot = slots[name];
    if (!slot) return;
    clearTimers(slot);
    const t = now();
    at = Math.max(at ?? t, t - 1);
    slot.plan = { id, startAt: at, at, offset, rate: 1, preRate: 1, gainDb, fadeS, playing: true };
    slot.anchored = false;
    if (slot.preload === id) slot.preload = '';
    if (blocked && !decoded(id)) return; // setBlocked(false) starts it where the schedule is by then
    const g = slot.gain?.gain;
    if (!blocked && (slot.voice || (slot.el && !slot.el.paused)) && g && g.value > 1e-3) {
      // Still sounding (fading out, or a quick restart): a short fade before the seek, never a click.
      rampTo(g, 0, t, DECLICK_S);
      later(slot, t + DECLICK_S, () => begin(slot, now()));
      return;
    }
    begin(slot, t);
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
    slot.anchored = false;
    if (slot.gain) rampTo(slot.gain.gain, 0, t, fadeS);
    if (slot.voice) { endSongVoice(slot.voice, t, fadeS); slot.voice = null; }
    if (slot.el && !blocked) { // blocked: already paused
      later(slot, t + fadeS + 0.02, () => {
        if (slot.plan) return;
        try { slot.el.pause(); } catch { /* gone */ }
        if (slot.preload) preload({ slot: slot.name, id: slot.preload });
      });
    }
  }

  function preload({ slot: name, id }) {
    const slot = slots[name];
    if (!slot || !id) return;
    slot.preload = id;
    if (canDecode) {
      // Decoded path: no element preload (that would fetch the song twice); keep only this song decoded.
      lastSong = id;
      sweep();
      decodeSong(id);
      return;
    }
    if (slot.plan) return; // busy; the stream command will point it at the song
    if (slot.el && !slot.el.paused) return; // still fading out: stop() preloads once it is paused
    if (source(slot, id)) {
      if (slot.fresh) { try { slot.el.load?.(); } catch { /* best effort */ } }
      slot.preload = '';
    }
  }

  function switchRate(slot) {
    const el = slot.el;
    const p = slot.plan;
    if (!el || !p) return;
    const pos = slot.anchored && !el.paused ? anchorPos(slot, now()) : el.currentTime;
    setNoPitchLock(el);
    try { el.playbackRate = p.rate; } catch { /* out of range */ }
    if (!el.paused && slot.anchored) {
      slot.anchor.ctxT = now();
      slot.anchor.pos = pos;
      slot.anchor.rate = p.rate;
    }
  }

  function rate({ slot: name, rate: r, at }) {
    const slot = slots[name];
    if (!slot?.plan || !(r > 0)) return;
    const t = Math.max(at ?? 0, now());
    const p = slot.plan;
    // Keep the schedule continuous across the change; before `t` the old rate still applies.
    const pos = rawPos(p, Math.max(t, p.startAt));
    p.preRate = t > p.at ? p.rate : p.preRate;
    p.offset = pos;
    p.at = Math.max(t, p.startAt);
    p.rate = r;
    if (slot.voice) {
      try { slot.voice.src.playbackRate.setValueAtTime(r, p.at); } catch { slot.voice.src.playbackRate.value = r; }
      return;
    }
    if (!blocked) later(slot, p.at - RATE_EARLY, () => switchRate(slot)); // else startElement sets it
  }

  // --- final-lap layer ------------------------------------------------------------------------------------

  function songRate() {
    const p = layer && position(layer.slot);
    return p?.rate || 1;
  }

  /** The layer's loop: its whole-bar length when the buffer holds it (codec padding cut off), else the buffer. */
  function layerLoopLength(buf) {
    const L = layer.layerLoop;
    if (L > 0 && buf.duration >= L - 0.002 && buf.duration - L <= 0.25 * layer.layerBar) return Math.min(L, buf.duration);
    return buf.duration;
  }

  /** Start a layer voice at context time T with buffer offset `offset`, cross-fading any old one. */
  function startVoice(T, offset, fadeS) {
    const buf = buffer(layer.id);
    if (!buf || !(buf.duration > 0)) return false;
    const t = now();
    const startT = Math.max(T, t);
    const len = layerLoopLength(buf);
    const off = wrap(offset + (startT - T) * layer.rate, len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (len < buf.duration) { src.loopStart = 0; src.loopEnd = len; }
    src.playbackRate.value = layer.rate;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(layerInput);
    rampTo(gain.gain, dbToGainSafe(layer.gainDb), startT, fadeS);
    src.start(startT, off);
    if (layerVoice) endVoice(layerVoice, startT, XFADE_S);
    layerVoice = { src, gain, startT, offset: off, rate: layer.rate, len };
    nextDrift = startT + (DRIFT_BARS * layer.songBar) / songRate();
    return true;
  }

  function endVoice(v, at, fadeS) {
    rampTo(v.gain.gain, 0, at, fadeS);
    try { v.src.stop(at + fadeS + 0.05); } catch { /* already stopped */ }
    setTimeout(() => { try { v.src.disconnect(); v.gain.disconnect(); } catch { /* gone */ } }, Math.max(0, at - now() + fadeS + 0.2) * 1000);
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

  /** The next song bar line after t (at least 50 ms away) and the layer offset that belongs to it. */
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
    const layerPos = wrap(v.offset + (t - v.startT) * v.rate, v.len);
    const fLayer = wrap(layerPos, layer.layerBar) / layer.layerBar;
    let diff = fLayer - fSong;
    diff -= Math.round(diff);
    const errS = (diff * layer.songBar) / rateNow;
    if (Math.abs(errS) <= (slots[layer.slot]?.voice ? DRIFT_S : DRIFT_ELEMENT_S)) return;
    const phase = wrap(p.pos, layer.songBar);
    let T = t + (layer.songBar - phase) / rateNow;
    if (T - t < 0.05) T += layer.songBar / rateNow;
    const bars = Math.round(wrap(v.offset + (T - v.startT) * v.rate, v.len) / layer.layerBar);
    log('music: layer re-sync', errS.toFixed(3));
    startVoice(T, bars * layer.layerBar, XFADE_S);
  }

  // --- blocking (mute / freeze / hidden) ------------------------------------------------------------------

  function setBlocked(on) {
    on = !!on;
    if (on === blocked) return;
    blocked = on;
    const t = now();
    for (let i = 0; i < SLOTS.length; i++) {
      const slot = SLOTS[i];
      if (on) {
        clearTimers(slot);
        try { slot.el?.pause(); } catch { /* gone */ }
        slot.anchored = false;
        slot.stalled = false;
        continue;
      }
      // A decoded song stops with the context clock and goes on from the same sample: nothing to do.
      if (slot.voice) continue;
      if (slot.plan?.playing && decoded(slot.plan.id)) { begin(slot, t); continue; }
      if (slot.plan?.playing) {
        if (!source(slot, slot.plan.id)) continue;
        fadeIn(slot.gain.gain, dbToGainSafe(slot.plan.gainDb), t, slot.plan.startAt, RESUME_FADE);
        if (slot.plan.startAt > t + PREROLL) later(slot, slot.plan.startAt - PREROLL, () => startElement(slot, now()));
        else startElement(slot, t);
      } else if (slot.preload) {
        preload({ slot: slot.name, id: slot.preload });
      }
    }
    if (on) {
      // Fetches in flight stop; they start again when unblocked.
      for (const [id, rec] of songs) if (rec.status === 'loading') dropSong(id, rec);
    } else {
      decodeSong(lastSong);
    }
    // The layer shares the context clock with a decoded song: it simply waits with it. Against an element it
    // stops and comes back on the bar grid.
    const onClock = layer && slots[layer.slot]?.voice;
    if (on && layerVoice && !onClock) { endVoice(layerVoice, t, XFADE_S); layerVoice = null; }
    if (layer && !layerVoice) layerPending = true;
    if (!on && layer && !buffer(layer.id)) want(layer.id);
  }

  /**
   * Make both elements once, during a user gesture, and nudge them with play()/pause() while they have no
   * source (no fetch). Mobile browsers then allow later play() calls that are not in a gesture. A song whose
   * play() was refused for want of a gesture starts again here.
   */
  function prime() {
    if (blocked || disposed) return;
    for (let i = 0; i < SLOTS.length; i++) {
      const slot = SLOTS[i];
      if (slot.needsGesture && slot.plan?.playing && slot.el?.paused) {
        slot.needsGesture = false;
        startElement(slot, now());
      }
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
    for (let i = 0; i < SLOTS.length; i++) refreshAnchor(SLOTS[i], t);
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
    for (const slot of SLOTS) {
      clearTimers(slot);
      try { slot.el?.pause(); slot.el?.removeAttribute?.('src'); slot.node?.disconnect(); slot.elGain?.disconnect(); slot.gain?.disconnect(); } catch { /* gone */ }
      if (slot.voice) { try { slot.voice.src.stop(); slot.voice.src.disconnect(); slot.voice.gain.disconnect(); } catch { /* gone */ } }
      slot.voice = null;
    }
    for (const [id, rec] of songs) dropSong(id, rec);
    lastSong = '';
    if (layerVoice) { try { layerVoice.src.stop(); layerVoice.src.disconnect(); layerVoice.gain.disconnect(); } catch { /* gone */ } }
    layerVoice = null;
  }

  function debug() {
    const s = (slot) => ({ id: slot.plan?.id ?? slot.id, playing: !!slot.el && !slot.el.paused, pos: position(slot.name)?.pos ?? null,
      rate: slot.plan?.rate ?? null, gain: slot.gain?.gain.value ?? null, len: duration(slot), stalled: slot.stalled,
      decoded: !!slot.voice });
    return { blocked, A: s(slots.A), B: s(slots.B), songs: [...songs.keys()], layer: layer ? { id: layer.id, pending: layerPending, sounding: !!layerVoice } : null };
  }

  return { run, position, loopLength, release, setBlocked, prime, tick, dispose, debug, get blocked() { return blocked; } };
}
