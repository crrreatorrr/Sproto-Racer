// The game's audio facade (docs/audio/SOUND_ARCHITECTURE.md §3.1–§3.3).
//
// createAudio() makes no AudioContext, no <audio> element and no request. The first user gesture (or
// unlock()) builds the context, the bus graph and the subsystems; nothing is fetched while muted, and only
// files listed in the generated asset index are ever fetched. Every public method is guarded: audio never
// throws into the game, and nothing here writes to sim objects.
import manifestJson from './sound_manifest.json';
import assetIndexJson from './asset-index.json';
import { startMuted } from '../sound-pref.js';
import { assetUrl, audioLogOn, isDev, pickCodec } from './env.js';
import { indexManifest, isIndexed, LEGACY_TONE_TRIGGERS, resolveTrigger } from './manifest.js';
import { createMixer } from './mixer.js';
import { sliderGain } from './mixer-math.js';
import { createLoader } from './loader.js';
import { createVoices } from './voices.js';
import { createSpatial } from './spatial.js';
import { DEFAULT_VOLUMES, loadVolumes, saveVolume } from './volume-pref.js';
import { createEngineSystem, engineLoadIds } from './engines.js';
import { createWindSystem } from './wind.js';
import { createTyreSystem } from './tyres.js';
import { createMusicSystem } from './music.js';
import { createAmbienceSystem } from './ambience.js';
import { createRaceSfx } from './race-sfx.js';
import { createUiSounds } from './ui-sounds.js';

// Modals that pause an offline race (§12.3); online, the same modals only soften the mix.
const PAUSE_MODALS = new Set(['pause', 'settings', 'driving', 'tools', 'race-exit', 'restart', 'hub-exit', 'story']);
const QUEUE_CAP = 128;
const EARLY_TONE_MS = 300;
const EARLY_CAP = 16;
const FREEZE_GRACE_MS = 1500;
const BOOT_TRIES = 3;          // a context the browser refuses to make is not asked for on every key press
// AUDIO_SPEC §9: these four, never removed; each resumes whenever the state is not 'running'.
const GESTURES = ['pointerdown', 'keydown', 'touchend', 'click'];
const HIDE_FADE_S = 0.05;      // §9 tab hidden: 50 ms fade, then suspend
const SHOW_FADE_S = 0.15;      // on return: resume, then fade in over 150 ms
const AUDIOLOG_CAP = 500;
export const UNLOCK_HINT_TEXT = 'Press any button or click to enable sound';

const FACTORIES = {
  engines: createEngineSystem, wind: createWindSystem, tyres: createTyreSystem,
  music: createMusicSystem, ambience: createAmbienceSystem, raceSfx: createRaceSfx, ui: createUiSounds,
};
// Life-cycle calls go to every system in this order; update() has its own order (§3.1).
const SYSTEM_ORDER = ['music', 'ambience', 'engines', 'wind', 'tyres', 'raceSfx', 'ui'];

const eventPriority = (ev) => (ev?.type === 'finish' ? 100 : ev?.type === 'tone' ? 95 : ev?.type === 'cancel' ? 92 : ev?.type === 'cue' ? 70 : 60);
const nowMs = () => globalThis.performance?.now?.() ?? Date.now();

function viteStartMuted() {
  try { return import.meta.env?.VITE_START_MUTED === '1'; } catch { return false; }
}

/**
 * @param {object} o
 * @param {object} o.fx         the race-fx instance (legacy synth: fallback tones, engine/wind drones)
 * @param {Storage} [o.storage] where mute and volume choices live
 * @param {boolean} [o.lowPower]
 * Test hooks (all optional): muted, manifest, assetIndex, AudioContext, fetch, window, document, factories,
 * navigator (getGamepads), requestFrame (the pad poll's scheduler), audiolog (force the §9 log on).
 */
export function createAudio({ fx = null, storage = null, lowPower = false, ...hooks } = {}) {
  const win = hooks.window ?? globalThis.window ?? null;
  const doc = hooks.document ?? globalThis.document ?? null;
  const manifest = hooks.manifest ?? manifestJson;
  const assetIndex = hooks.assetIndex ?? assetIndexJson;
  const factories = { ...FACTORIES, ...(hooks.factories ?? {}) };
  const nav = hooks.navigator ?? globalThis.navigator ?? null;
  const requestFrame = hooks.requestFrame
    ?? (win?.requestAnimationFrame ? (fn) => win.requestAnimationFrame(fn) : (fn) => setTimeout(fn, 50));
  const audiolog = hooks.audiolog ?? audioLogOn();
  const index = indexManifest(manifest, assetIndex);
  // §9 debugging log: {t, from, to, reason}; director transitions arrive through core.audiolog().
  const journal = audiolog && win ? (win.__audioLog ??= []) : null;

  let muted = hooks.muted ?? startMuted(storage, globalThis.location?.search ?? '', viteStartMuted());
  const vols = loadVolumes(storage);
  const ov = { screen: 'lobby', modal: '', controller: false, hidden: !!doc?.hidden, feedback: false, online: false };
  let frozen = false, freezeAt = 0, sawHeld = false;
  let ctx = null, mixer = null, loader = null, voices = null, spatial = null, core = null, fxIn = null;
  let systems = {};
  let setup = null;
  let disposed = false;
  let resuming = false;
  let bootTries = 0;
  let outFade = null;            // after the limiter: the §9 hide / show fade
  let hiddenNow = ov.hidden;     // the hidden state the graph is in (true only once the hide fade is done)
  let hideTimer = null;
  let cause = '';                // why the next context state change happens (audiolog)
  let lastState = 'none';
  // Two event lists swapped every frame, so update() hands the subsystems a list without allocating one.
  let queue = [];
  let spare = [];
  const early = [];
  const wanted = new Set();      // scopes the game is in
  const requested = new Set();   // scopes handed to the loader (only while unmuted)
  const deferred = [];           // subsystem loader calls made while muted
  const logged = new Set();

  const log = (msg, data) => { if (audiolog) console.debug('[audio]', msg, data ?? ''); };
  /** §9: one {t, from, to, reason} entry in window.__audioLog (only with ?audiolog=1). t: page seconds. */
  function audiologEntry(from, to, reason = '') {
    if (!journal) return;
    try {
      journal.push({ t: Math.round(nowMs()) / 1000, from: String(from ?? ''), to: String(to ?? ''), reason: String(reason ?? '') });
      if (journal.length > AUDIOLOG_CAP) journal.splice(0, journal.length - AUDIOLOG_CAP);
    } catch { /* a debug aid only */ }
  }
  function report(name, err) {
    if (logged.has(name)) return;
    logged.add(name);
    if (isDev() || audiolog) console.warn('[audio] ' + name + ' failed', err);
  }
  // Fixed arity (no rest arrays): update() and events() run every frame. No public method takes more than two.
  function guard(name, fn) {
    return (a, b) => {
      if (disposed) return undefined;
      try { return fn(a, b); } catch (err) { report(name, err); return undefined; }
    };
  }
  function callAll(method, a) {
    for (let i = 0; i < SYSTEM_ORDER.length; i++) callOne(SYSTEM_ORDER[i], method, a);
  }
  function callOne(name, method, a, b) {
    const sys = systems[name];
    if (!sys || typeof sys[method] !== 'function') return undefined;
    try { return sys[method](a, b); } catch (err) { report(name + '.' + method, err); return undefined; }
  }

  // ---- derived overlay state (§12.3) ----
  const blocking = () => PAUSE_MODALS.has(ov.modal) || !!ov.controller;
  const pausedNow = () => ov.screen === 'game' && !ov.online && blocking();
  function derived() {
    const game = ov.screen === 'game';
    return {
      paused: pausedNow(),
      onlineMenu: game && ov.online && blocking(),
      panel: !game && !!ov.modal,
    };
  }
  function overlayOut() {
    return { ...ov, ...derived(), hidden: hiddenNow, frozen, muted };
  }
  function applyModifiers() {
    if (!mixer) return;
    const d = derived();
    mixer.modifier('paused', d.paused);
    mixer.modifier('onlineMenu', d.onlineMenu);
    mixer.modifier('panel', d.panel);
  }

  // ---- scopes and the mute gate ----
  function flushScopes() {
    if (!loader || muted) return;
    for (const s of wanted) if (!requested.has(s)) { requested.add(s); loader.request(s); }
    while (deferred.length) {
      const [m, a, b] = deferred.shift();
      loader[m](a, b);
    }
  }
  function wantScope(s) { wanted.add(s); flushScopes(); }
  function dropScope(s) {
    wanted.delete(s);
    if (requested.delete(s)) loader?.release(s);
  }

  // ---- context run state ----
  function resume() {
    if (!ctx || !mixer || !mixer.shouldRun || ctx.state === 'running') return;
    const p = mixer.syncRun();
    if (p && typeof p.then === 'function') {
      resuming = true;
      p.then(() => { resuming = false; flushEarly(); }, () => { resuming = false; });
    }
  }
  function onState() {
    const state = ctx?.state ?? 'none';
    if (state === 'running') flushEarly();
    log('context ' + state);
    if (state !== lastState) audiologEntry('ctx:' + lastState, 'ctx:' + state, cause || 'browser');
    lastState = state;
    cause = '';
    syncPadUnlock();
    // 'suspended' or 'interrupted' that we did not ask for resumes on the next gesture (listeners stay on).
  }

  // ---- tab hidden (§9): fade 50 ms, then suspend; back: resume, fade in 150 ms ----
  function fadeTo(value, seconds) {
    if (!outFade || !ctx) return;
    try {
      const g = outFade.gain, t = ctx.currentTime;
      g.cancelScheduledValues?.(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(value, t + seconds);
    } catch { try { outFade.gain.value = value; } catch { /* gone */ } }
  }
  function applyHidden() {
    if (ov.hidden) {
      if (hiddenNow || hideTimer) return;
      fadeTo(0, HIDE_FADE_S);
      const done = () => {
        hideTimer = null;
        if (disposed || !ov.hidden) return;
        hiddenNow = true;
        cause = 'hidden';
        mixer?.hidden(true);
        callAll('overlay', overlayOut());
      };
      if (mixer && ctx?.state === 'running') hideTimer = setTimeout(done, HIDE_FADE_S * 1000 + 5);
      else done();
    } else {
      const was = hiddenNow;
      const fading = !!hideTimer;
      clearTimeout(hideTimer);
      hideTimer = null;
      if (!was && !fading) return;
      hiddenNow = false;
      if (mixer) {
        cause = 'visible';
        mixer.hidden(false);
        resume();
        fadeTo(1, SHOW_FADE_S);   // scheduled on the context clock: it runs once the clock moves again
      }
      if (was) callAll('overlay', overlayOut());
    }
  }

  // ---- gamepad-only players (§9): poll the pads while sound is still locked, with a quiet hint ----
  let padPolling = false, padHeld = false, hintEl = null;
  function pads() {
    try { return nav?.getGamepads?.() ?? null; } catch { return null; }
  }
  function padState() {          // 0 no pad, 1 a pad, 2 a pad with a button down
    const list = pads();
    if (!list) return 0;
    let out = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || p.connected === false) continue;
      out = 1;
      const b = p.buttons ?? [];
      for (let j = 0; j < b.length; j++) if (b[j]?.pressed || (b[j]?.value ?? 0) > 0.5) return 2;
    }
    return out;
  }
  // Sound is wanted but the context is not running (never made, or the browser has not let it start).
  function locked() {
    if (disposed) return false;
    if (!ctx) return bootTries < BOOT_TRIES && !!(hooks.AudioContext ?? globalThis.AudioContext ?? globalThis.webkitAudioContext);
    return ctx.state !== 'running' && ctx.state !== 'closed' && !!mixer?.shouldRun;
  }
  function showHint(on) {
    if (!on) { if (hintEl) { try { hintEl.remove(); } catch { /* gone */ } hintEl = null; } return; }
    if (hintEl || !doc?.createElement || !doc.body) return;
    try {
      hintEl = doc.createElement('div');
      hintEl.className = 'audio-unlock-hint';
      hintEl.setAttribute('role', 'status');
      hintEl.textContent = UNLOCK_HINT_TEXT;
      hintEl.style.cssText = 'position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:50;pointer-events:none;'
        + 'padding:4px 10px;border-radius:6px;font:12px/1.4 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.55);opacity:.8';
      doc.body.appendChild(hintEl);
    } catch { hintEl = null; }
  }
  function pollPads() {
    padPolling = false;
    if (!locked()) { padHeld = false; showHint(false); return; }
    const st = padState();
    if (!st) { padHeld = false; showHint(false); return; }   // no pad: gamepadconnected starts the poll again
    const down = st === 2;
    if (down && !padHeld) { cause = 'gamepad'; api.unlock(); }
    padHeld = down;
    // A browser may refuse resume() outside a real activation: keep the hint, retry on the next press.
    showHint(!muted && locked());
    if (locked()) schedulePoll(); else showHint(false);
  }
  function schedulePoll() {
    if (padPolling || disposed) return;
    padPolling = true;
    try { requestFrame(pollPads); } catch { padPolling = false; }
  }
  function syncPadUnlock() {
    if (locked() && padState()) schedulePoll();
    else showHint(false);
  }
  function flushEarly() {
    if (!ctx || ctx.state !== 'running' || !early.length) return;
    const t = nowMs();
    for (const item of early.splice(0)) {
      if (t - item.at > EARLY_TONE_MS) continue;
      try { voices?.play(item.trigger, item.opts); } catch (err) { report('early', err); }
    }
  }
  // Only the last EARLY_TONE_MS matter: a context left suspended for minutes must not collect every cue.
  function holdEarly(trigger, opts) {
    const t = nowMs();
    let stale = 0;
    while (stale < early.length && t - early[stale].at > EARLY_TONE_MS) stale++;
    if (stale) early.splice(0, stale);
    if (early.length >= EARLY_CAP) early.shift();
    early.push({ trigger, opts, at: t });
  }

  // ---- core (§3.2) ----
  function corePlay(trigger, opts = {}) {
    if (!voices || muted) return null;
    if (ctx.state !== 'running') {
      // A cue fired while resume() is still pending (the first countdown beep): hold it briefly.
      // Callers may pass a scratch position (race-sfx does): keep a copy of it for the delayed play.
      if (mixer.shouldRun && (resuming || ctx.state === 'suspended')) {
        holdEarly(trigger, opts.at ? { ...opts, at: { x: opts.at.x, y: opts.at.y, z: opts.at.z } } : opts);
      }
      return null;
    }
    return voices.play(trigger, opts);
  }
  const gatedLoader = (l) => ({
    ...l,
    request(scope, o) { if (muted) deferred.push(['request', scope, o]); else l.request(scope, o); },
    want(ids, scope) { if (muted) deferred.push(['want', ids, scope]); else l.want(ids, scope); },
    get codec() { return l.codec; },
  });

  function boot() {
    if (bootTries >= BOOT_TRIES) return false;
    const Ctor = hooks.AudioContext ?? globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctor) return false;
    bootTries++;
    try { ctx = new Ctor({ latencyHint: 'interactive' }); } catch {
      try { ctx = new Ctor(); } catch { ctx = null; }
    }
    if (!ctx) { report('AudioContext', 'the browser refused to make one; sound stays off'); syncPadUnlock(); return false; }
    try {
      build();
    } catch (err) {
      // Half a graph is worse than none: drop it and stay silent for this page.
      report('boot', err);
      teardown();
      bootTries = BOOT_TRIES;
      return false;
    }
    return true;
  }

  function teardown() {
    for (let i = 0; i < SYSTEM_ORDER.length; i++) callOne(SYSTEM_ORDER[i], 'dispose');
    systems = {};
    try { voices?.stopAll(0); } catch { /* gone */ }
    try { loader?.dispose(); } catch { /* gone */ }
    try { mixer?.dispose(); } catch { /* gone */ }
    try { fxIn?.disconnect(); } catch { /* gone */ }
    try { if (ctx) fx?.attach?.(null); } catch { /* the synth lets go of the context */ }
    try { ctx?.removeEventListener?.('statechange', onState); } catch { /* no state events */ }
    try { ctx?.close?.()?.catch?.(() => {}); } catch { /* closed */ }
    try { outFade?.disconnect(); } catch { /* gone */ }
    clearTimeout(hideTimer);
    hideTimer = null;
    ctx = mixer = loader = voices = spatial = core = fxIn = outFade = null;
    early.length = 0;
    requested.clear();
  }

  function build() {
    outFade = ctx.createGain();
    outFade.gain.value = ov.hidden ? 0 : 1;
    outFade.connect(ctx.destination);
    hiddenNow = ov.hidden;
    mixer = createMixer(ctx, { volumes: vols, muted, destination: outFade });
    if (hiddenNow) mixer.hidden(true);
    if (frozen) mixer.freeze(true);
    loader = createLoader({ ctx, index, codec: pickCodec(), fetchImpl: hooks.fetch ?? null, log });
    spatial = createSpatial(ctx, { lowPower });
    voices = createVoices({ ctx, mixer, loader, index, spatial, fx, canPlay: () => !muted, canLoad: () => !muted, log });
    // The legacy synth joins the effects bus (not paused, still ducked), scaled so that at the default
    // sliders it is exactly as loud as before.
    fxIn = ctx.createGain();
    fxIn.gain.value = 1 / (sliderGain(DEFAULT_VOLUMES.master) * sliderGain(DEFAULT_VOLUMES.sfx));
    fxIn.connect(mixer.input('sfx.legacy'));
    try { fx?.attach?.(ctx, fxIn); fx?.unlock?.(); fx?.mute?.(muted); } catch (err) { report('fx.attach', err); }
    try {
      if (ctx.addEventListener) ctx.addEventListener('statechange', onState);
      else ctx.onstatechange = onState;
    } catch { /* no state events */ }

    core = {
      ctx, mixer, loader: gatedLoader(loader), voices, spatial, fx, manifest: index, lowPower,
      now: () => ctx.currentTime,
      play: corePlay,
      /** §9 log: audiolog(from, to, reason) adds {t, from, to, reason} to window.__audioLog (?audiolog=1). */
      audiolog: audiologEntry,
      /** The injected fetch (tests), used by the music player to decode race songs; null = global fetch. */
      fetch: hooks.fetch ?? null,
      loop: (trigger, opts) => voices.loop(trigger, opts),
      has: (trigger) => { const e = resolveTrigger(index, trigger); return !!e && isIndexed(e, index.assetFiles); },
      log,
      assetUrl,
      urls: (id) => (muted ? [] : loader.urls(id)),
      get muted() { return muted; },
      get overlay() { return overlayOut(); },
      get setup() { return setup; },
    };
    for (const name of SYSTEM_ORDER) {
      try { systems[name] = factories[name]?.(core) ?? {}; } catch (err) { report('create ' + name, err); systems[name] = {}; }
    }
    applyModifiers();
    callAll('overlay', overlayOut());
    wantScope('boot');
    if (!setup && ov.screen !== 'game') { wantScope('menu'); callAll('menu'); }
    if (setup) startRace();
    log('unlocked', { codec: loader.codec, muted });
    lastState = ctx.state;
    audiologEntry('ctx:none', 'ctx:' + ctx.state, 'created' + (cause ? ' (' + cause + ')' : ''));
  }

  function unlock() {
    if (!cause) cause = 'gesture';
    if (!ctx && !boot()) return;
    if (!mixer || ctx.state === 'closed') return;   // the browser closed it: silence, no rebuild loop
    // Muted, frozen or hidden: keep the clock stopped (a context made in a gesture may start running).
    if (mixer.shouldRun) resume(); else mixer.syncRun();
    syncPadUnlock();
  }

  function startRace() {
    const circuit = 'circuit:' + (setup.track?.id ?? '');
    for (const s of [...wanted]) if (s.startsWith('circuit:') && s !== circuit) dropScope(s);
    queue.length = 0;
    // Systems first, so engines can put their family's layers at the front of the race scope.
    callAll('race', setup);
    // The player's engine family decodes first, then the rivals' (mute-gated like every load).
    try {
      const actors = setup.runner?.world?.state?.actors ?? [];
      const seat = setup.localSeat ?? 0;
      const ids = engineLoadIds(actors[seat]?.car, actors.filter((_, i) => i !== seat).map((a) => a?.car));
      if (ids.length) core.loader.want(ids, 'race');
    } catch (err) { report('engineLoadIds', err); }
    wantScope('race');
    if (setup.track?.id) wantScope(circuit);
  }

  // ---- frame (§3.3) ----
  const frame = { dt: 0, now: 0, tick: 0, elapsed: 0, countdown: 0, done: false, mode: 'race', online: false,
    localSeat: 0, actors: [], local: null, prevKart: () => null, view: null, controls: null, radio: '',
    track: null, models: null, camera: null, finalLap: false, lastSector: false, paused: false, battleSeat: -1 };
  let frameRunner;
  function buildFrame(dt, f) {
    const runner = setup.runner;
    const st = runner?.world?.state ?? null;
    const view = f?.view ?? null;
    frame.dt = dt; frame.now = ctx.currentTime;
    frame.tick = st?.tick ?? 0; frame.elapsed = st?.elapsed ?? 0; frame.countdown = st?.countdown ?? 0;
    frame.done = !!st?.done; frame.mode = setup.mode ?? st?.mode ?? 'race'; frame.online = !!setup.online;
    frame.localSeat = runner?.localSeat ?? 0;
    frame.actors = st?.actors ?? [];
    frame.local = runner?.localActor ?? null;
    if (frameRunner !== runner) {
      frameRunner = runner;
      frame.prevKart = runner?.previousKart ? (seat) => runner.previousKart(seat) : () => null;
    }
    frame.view = view; frame.controls = f?.controls ?? null; frame.radio = f?.radio ?? '';
    frame.track = setup.track ?? null; frame.models = setup.models ?? null; frame.camera = setup.camera ?? null;
    const laps = view?.laps ?? st?.laps ?? 1;
    frame.finalLap = frame.mode !== 'test' && laps > 1 && view?.lap === laps && frame.countdown === 0 && !frame.done;
    const sections = setup.track?.sections?.length ?? 0;
    frame.lastSector = frame.finalLap && sections > 0 && view?.sector === sections - 1;
    frame.paused = pausedNow();
    frame.battleSeat = -1;
    return frame;
  }

  // Reads the sim and the clock; returns nothing the game could wait on.
  function update(dt, f) {
    if (!core || !setup) return;
    if (ctx.state === 'closed') { queue.length = 0; return; }   // the browser took the context away: silence
    buildFrame(dt, f);
    try { spatial.updateListener(frame.camera); } catch (err) { report('spatial', err); }
    callOne('music', 'update', frame);
    const list = queue;
    queue = spare;
    spare = list;
    callOne('raceSfx', 'events', list, frame);
    for (let i = 0; i < SYSTEM_ORDER.length; i++) if (SYSTEM_ORDER[i] !== 'raceSfx') callOne(SYSTEM_ORDER[i], 'events', list, frame);
    list.length = 0;
    callOne('raceSfx', 'update', frame);
    callOne('engines', 'update', frame);
    callOne('wind', 'update', frame);
    callOne('tyres', 'update', frame);
    callOne('ambience', 'update', frame);
    callOne('ui', 'update', frame);
    try { mixer.tick(ctx.currentTime); } catch (err) { report('mixer.tick', err); }
  }

  // Full: drop the oldest of the least important events, or the new one if it matters least (a queued
  // finish, GO or cancel is never pushed out by an item cue).
  function enqueue(ev) {
    if (queue.length >= QUEUE_CAP) {
      let victim = 0, low = Infinity;
      for (let i = 0; i < queue.length; i++) {
        const p = eventPriority(queue[i]);
        if (p < low) { low = p; victim = i; }
      }
      if (eventPriority(ev) < low) return;
      queue.splice(victim, 1);
    }
    queue.push(ev);
  }

  // ---- gestures and visibility ----
  const onGesture = () => {
    if (disposed) return;
    if (!ctx || ctx.state !== 'running') api.unlock();
  };
  const onVisibility = () => api.overlay({ hidden: !!doc?.hidden });
  const onPad = () => { if (!disposed) syncPadUnlock(); };
  for (const type of GESTURES) win?.addEventListener?.(type, onGesture, { capture: true, passive: true });
  doc?.addEventListener?.('visibilitychange', onVisibility);
  win?.addEventListener?.('gamepadconnected', onPad);
  win?.addEventListener?.('gamepaddisconnected', onPad);

  const api = {
    unlock: guard('unlock', unlock),

    setMuted: guard('setMuted', (m) => {
      muted = !!m;
      fx?.mute?.(muted);
      if (mixer) {
        cause = muted ? 'mute' : 'unmute';
        mixer.setMuted(muted);
        if (!muted) { flushScopes(); resume(); }
      }
      if (muted) early.length = 0;
      callAll('overlay', overlayOut());
      syncPadUnlock();
    }),

    volumes: guard('volumes', () => ({ ...vols })),
    setVolume: guard('setVolume', (bus, v) => {
      if (!(bus in vols)) return;
      vols[bus] = saveVolume(storage, bus, v);
      mixer?.setVolume(bus, vols[bus]);
    }),

    overlay: guard('overlay', (o = {}) => {
      for (const k of Object.keys(ov)) if (k in o) ov[k] = k === 'modal' ? (o[k] || '') : k === 'screen' ? o[k] : !!o[k];
      if (ov.feedback) sawHeld = true;
      if (frozen && !ov.feedback && (sawHeld || nowMs() - freezeAt > FREEZE_GRACE_MS)) {
        frozen = false;
        cause = 'unfreeze';
        mixer?.freeze(false);
        resume();
      }
      if ('hidden' in o) applyHidden();
      applyModifiers();
      if (ctx && ov.screen !== 'game') wantScope('menu');
      callAll('overlay', overlayOut());
      syncPadUnlock();
    }),

    freeze: guard('freeze', () => {
      frozen = true; freezeAt = nowMs(); sawHeld = !!ov.feedback;
      cause = 'freeze';
      mixer?.freeze(true);
      callAll('overlay', overlayOut());
    }),

    menu: guard('menu', () => {
      setup = null;
      ov.screen = 'lobby';
      queue.length = 0;
      for (const s of [...wanted]) if (s.startsWith('circuit:')) dropScope(s);
      const lowMemory = lowPower || (globalThis.navigator?.deviceMemory ?? 8) <= 4;
      if (lowMemory) dropScope('race');
      applyModifiers();
      if (!ctx) return;
      wantScope('menu');
      callAll('menu');
    }),

    race: guard('race', (s = {}) => {
      setup = { ...s, localSeat: s.runner?.localSeat ?? 0 };
      ov.screen = 'game';
      applyModifiers();
      if (core) startRace();   // otherwise replayed by unlock()
    }),

    story: guard('story', (cutscene) => { if (core && cutscene) callAll('story', cutscene); }),

    tone: guard('tone', (name, scale = 1) => {
      const trigger = LEGACY_TONE_TRIGGERS[name];
      if (!trigger) return null;
      const handle = corePlay(trigger, { local: true, fallbackScale: scale });
      // Countdown beeps and GO dip the music (mixer DUCKS.countdown); keyed, so a second call only re-arms it.
      if (handle && (trigger === 'race.go' || trigger.startsWith('race.countdown'))) {
        try { core?.mixer?.duck?.('countdown'); } catch { /* no mixer */ }
      }
      return handle;
    }),

    events: guard('events', (list) => {
      if (!core || !setup || !list?.length) return;
      for (const ev of list) enqueue(ev);
    }),

    cue: guard('cue', (visual) => {
      if (!core || !setup || !visual) return;
      enqueue({ type: 'cue', seat: visual.seat, name: visual.phase + ':' + visual.type, cue: visual,
        tick: setup.runner?.world?.state?.tick ?? 0 });
    }),

    update: guard('update', update),

    result: guard('result', (r) => { if (core) callAll('result', r ?? {}); }),

    debug: guard('debug', () => ({
      ctxState: ctx?.state ?? 'none',
      muted, frozen, overlay: overlayOut(),
      director: callOne('music', 'debug') ?? systems.music?.state ?? null,
      scopes: loader?.scopes() ?? {},
      wanted: [...wanted],
      missing: loader?.stats().missing ?? 0,
      loader: loader?.stats() ?? null,
      voices: voices?.counts() ?? null,
      modifiers: mixer?.modifiers ?? [],
      ducks: mixer?.ducks ?? [],
      queued: queue.length,
      unlockHint: !!hintEl,
      audiolog: journal ? journal.slice(-20) : null,
    })),

    /** Remove listeners and close the context (tests, hot reload). */
    dispose: guard('dispose', () => {
      // Each step on its own: one that throws must not leave listeners or a running context behind.
      for (const type of GESTURES) { try { win?.removeEventListener?.(type, onGesture, { capture: true }); } catch { /* gone */ } }
      try { doc?.removeEventListener?.('visibilitychange', onVisibility); } catch { /* gone */ }
      try { win?.removeEventListener?.('gamepadconnected', onPad); win?.removeEventListener?.('gamepaddisconnected', onPad); } catch { /* gone */ }
      showHint(false);
      cause = 'dispose';
      teardown();
      queue.length = 0;
      disposed = true;
    }),
  };
  // A pad already connected at load (no gamepadconnected event will come): start the poll now.
  try { syncPadUnlock(); } catch { /* no pads */ }
  return api;
}
