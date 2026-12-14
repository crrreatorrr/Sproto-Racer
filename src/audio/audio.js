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
const FREEZE_GRACE_MS = 1500;
const GESTURES = ['pointerdown', 'keydown', 'touchend'];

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
 * Test hooks (all optional): muted, manifest, assetIndex, AudioContext, fetch, window, document, factories.
 */
export function createAudio({ fx = null, storage = null, lowPower = false, ...hooks } = {}) {
  const win = hooks.window ?? globalThis.window ?? null;
  const doc = hooks.document ?? globalThis.document ?? null;
  const manifest = hooks.manifest ?? manifestJson;
  const assetIndex = hooks.assetIndex ?? assetIndexJson;
  const factories = { ...FACTORIES, ...(hooks.factories ?? {}) };
  const audiolog = audioLogOn();
  const index = indexManifest(manifest, assetIndex);

  let muted = hooks.muted ?? startMuted(storage, globalThis.location?.search ?? '', viteStartMuted());
  const vols = loadVolumes(storage);
  const ov = { screen: 'lobby', modal: '', controller: false, hidden: !!doc?.hidden, feedback: false, online: false };
  let frozen = false, freezeAt = 0, sawHeld = false;
  let ctx = null, mixer = null, loader = null, voices = null, spatial = null, core = null, fxIn = null;
  let systems = {};
  let setup = null;
  let disposed = false;
  let resuming = false;
  const queue = [];
  const early = [];
  const wanted = new Set();      // scopes the game is in
  const requested = new Set();   // scopes handed to the loader (only while unmuted)
  const deferred = [];           // subsystem loader calls made while muted
  const logged = new Set();

  const log = (msg, data) => { if (audiolog) console.debug('[audio]', msg, data ?? ''); };
  function report(name, err) {
    if (logged.has(name)) return;
    logged.add(name);
    if (isDev() || audiolog) console.warn('[audio] ' + name + ' failed', err);
  }
  function guard(name, fn) {
    return (...args) => {
      if (disposed) return undefined;
      try { return fn(...args); } catch (err) { report(name, err); return undefined; }
    };
  }
  function callAll(method, ...args) {
    for (const name of SYSTEM_ORDER) callOne(name, method, ...args);
  }
  function callOne(name, method, ...args) {
    const sys = systems[name];
    if (!sys || typeof sys[method] !== 'function') return undefined;
    try { return sys[method](...args); } catch (err) { report(name + '.' + method, err); return undefined; }
  }

  // ---- derived overlay state (§12.3) ----
  function derived() {
    const blocking = PAUSE_MODALS.has(ov.modal) || !!ov.controller;
    const game = ov.screen === 'game';
    return {
      paused: game && !ov.online && blocking,
      onlineMenu: game && ov.online && blocking,
      panel: !game && !!ov.modal,
    };
  }
  function overlayOut() {
    return { ...ov, ...derived(), frozen, muted };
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
    if (ctx?.state === 'running') flushEarly();
    log('context ' + ctx?.state);
    // 'suspended' or 'interrupted' that we did not ask for resumes on the next gesture (listeners stay on).
  }
  function flushEarly() {
    if (!ctx || ctx.state !== 'running') return;
    const t = nowMs();
    for (const item of early.splice(0)) if (t - item.at <= EARLY_TONE_MS) voices?.play(item.trigger, item.opts);
  }

  // ---- core (§3.2) ----
  function corePlay(trigger, opts = {}) {
    if (!voices || muted) return null;
    if (ctx.state !== 'running') {
      // A cue fired while resume() is still pending (the first countdown beep): hold it briefly.
      if (mixer.shouldRun && (resuming || ctx.state === 'suspended')) early.push({ trigger, opts, at: nowMs() });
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
    const Ctor = hooks.AudioContext ?? globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctor) return false;
    try { ctx = new Ctor({ latencyHint: 'interactive' }); } catch {
      try { ctx = new Ctor(); } catch { ctx = null; return false; }
    }
    mixer = createMixer(ctx, { volumes: vols, muted });
    if (ov.hidden) mixer.hidden(true);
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
    return true;
  }

  function unlock() {
    if (!ctx && !boot()) return;
    // Muted, frozen or hidden: keep the clock stopped (a context made in a gesture may start running).
    if (mixer.shouldRun) resume(); else mixer.syncRun();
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
    frame.paused = derived().paused;
    frame.battleSeat = -1;
    return frame;
  }

  function update(dt, f) {
    if (!core || !setup) return;
    buildFrame(dt, f);
    try { spatial.updateListener(frame.camera); } catch (err) { report('spatial', err); }
    callOne('music', 'update', frame);
    const list = queue.splice(0);
    callOne('raceSfx', 'events', list, frame);
    for (const name of SYSTEM_ORDER) if (name !== 'raceSfx') callOne(name, 'events', list, frame);
    callOne('raceSfx', 'update', frame);
    callOne('engines', 'update', frame);
    callOne('wind', 'update', frame);
    callOne('tyres', 'update', frame);
    callOne('ambience', 'update', frame);
    callOne('ui', 'update', frame);
    mixer.tick(ctx.currentTime);
  }

  function enqueue(ev) {
    if (queue.length >= QUEUE_CAP) {
      const i = queue.findIndex((q) => eventPriority(q) < 90);
      queue.splice(i >= 0 ? i : 0, 1);
    }
    queue.push(ev);
  }

  // ---- gestures and visibility ----
  const onGesture = () => {
    if (disposed) return;
    if (!ctx || ctx.state !== 'running') api.unlock();
  };
  const onVisibility = () => api.overlay({ hidden: !!doc?.hidden });
  for (const type of GESTURES) win?.addEventListener?.(type, onGesture, { capture: true, passive: true });
  doc?.addEventListener?.('visibilitychange', onVisibility);

  const api = {
    unlock: guard('unlock', unlock),

    setMuted: guard('setMuted', (m) => {
      muted = !!m;
      fx?.mute?.(muted);
      if (mixer) {
        mixer.setMuted(muted);
        if (!muted) { flushScopes(); resume(); }
      }
      if (muted) early.length = 0;
      callAll('overlay', overlayOut());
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
        mixer?.freeze(false);
        resume();
      }
      if ('hidden' in o && mixer) {
        mixer.hidden(ov.hidden);
        if (!ov.hidden) resume();
      }
      applyModifiers();
      if (ctx && ov.screen !== 'game') wantScope('menu');
      callAll('overlay', overlayOut());
    }),

    freeze: guard('freeze', () => {
      frozen = true; freezeAt = nowMs(); sawHeld = !!ov.feedback;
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
      return corePlay(trigger, { local: true, fallbackScale: scale });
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
    })),

    /** Remove listeners and close the context (tests, hot reload). */
    dispose: guard('dispose', () => {
      for (const type of GESTURES) win?.removeEventListener?.(type, onGesture, { capture: true });
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      callAll('dispose');
      voices?.stopAll(0);
      loader?.dispose();
      mixer?.dispose();
      try { ctx?.close?.()?.catch?.(() => {}); } catch { /* closed */ }
      disposed = true;
    }),
  };
  return api;
}
