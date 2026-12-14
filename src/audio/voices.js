// One-shots and loops by trigger or id (docs/audio/SOUND_ARCHITECTURE.md §3.4, §7, §8).
// A sound without a ready buffer plays its legacy race-fx tone (one-shots) or waits silently (loops).
import { busPathOf, LEGACY_TONE_NAMES, resolveTrigger } from './manifest.js';
import { createVariation, dbToGain, decideVoice, jitterKind } from './mixer-math.js';

export const VOICE_CAPS = {
  bus: { 'sfx.player': 12, 'sfx.rival': 8, 'sfx.world': 6, 'sfx.items': 10, ui: 4, 'music.stinger': 2 },
  global: 32,
};
const STEAL_FADE_MS = 15;
const LATE_FADE_IN = .06;

export function createVoices({ ctx, mixer, loader, index, spatial = null, fx = null, variation = createVariation(),
  canPlay = () => true, canLoad = () => true, log = () => {} } = {}) {
  const active = [];          // one-shots: {id, bus, priority, startedAt, handle}
  const loops = new Set();    // live loop handles
  const unresolved = new Set();
  const now = () => ctx.currentTime;

  function resolve(triggerOrId) {
    const entry = resolveTrigger(index, triggerOrId);
    if (!entry && !unresolved.has(triggerOrId)) { unresolved.add(triggerOrId); log('no manifest entry for', triggerOrId); }
    return entry;
  }

  // Ask for a sound that no scope has loaded yet (only when it has an indexed file).
  function lazyLoad(entry) {
    if (canLoad() && loader.status(entry.id) === 'idle') loader.want([entry.id], 'lazy');
  }

  function fallbackTone(entry, opts) {
    if (opts.local === false || !LEGACY_TONE_NAMES.includes(entry.fallback) || !fx?.tone) return null;
    const cancel = fx.tone(entry.fallback, opts.fallbackScale ?? 1);
    return { id: entry.id, startedAt: now(), fallback: true, stop() { try { cancel?.(); } catch { /* ended */ } } };
  }

  function remove(rec) {
    const i = active.indexOf(rec);
    if (i >= 0) active.splice(i, 1);
  }

  function play(triggerOrId, opts = {}) {
    if (!canPlay()) return null;
    const entry = resolve(triggerOrId);
    if (!entry) return null;
    const local = opts.local !== false;
    const ready = loader.readyVariants(entry.id);
    if (!ready.length) {
      lazyLoad(entry);
      return fallbackTone(entry, opts);
    }
    const bus = opts.busPath ?? busPathOf(entry, local);
    const priority = opts.priority ?? (entry.priority ?? 50) - (local ? 0 : 20);
    const decision = decideVoice(active, { id: entry.id, bus, priority, maxInstances: entry.maxInstances ?? 4 }, VOICE_CAPS);
    if (decision.action === 'drop') return null;
    if (decision.action === 'steal') for (const v of decision.victims) v.handle.stop(STEAL_FADE_MS);

    const kind = jitterKind(entry, triggerOrId);
    const variant = variation.variant(entry.id, entry.variants ?? 1, ready);
    const buffer = loader.buffer(entry.id, variant);
    if (!buffer) return fallbackTone(entry, opts);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const rate = (opts.rate ?? 1) * variation.rate(entry, kind);
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = dbToGain(variation.gainDb(entry, kind) + (opts.gainDb ?? 0));
    src.connect(g);
    let place = null;
    if (opts.at && !local && spatial) {
      place = spatial.panner(opts.preset ?? 'item');
      spatial.place(place, opts.at.x ?? 0, opts.at.y ?? 0, opts.at.z ?? 0);
      g.connect(place.input);
      place.output.connect(mixer.input(bus));
    } else {
      g.connect(mixer.input(bus));
    }
    const when = Math.max(now(), opts.when ?? 0);
    const rec = { id: entry.id, bus, priority, startedAt: when, handle: null };
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      remove(rec);
      try { src.disconnect(); g.disconnect(); place?.output.disconnect(); if (place && place.output !== place.input) place.input.disconnect(); } catch { /* gone */ }
    };
    src.onended = cleanup;
    const handle = {
      id: entry.id,
      startedAt: when,
      stop(fadeMs = 25) {
        if (done) return;
        try {
          const t = now();
          g.gain.cancelScheduledValues?.(t);
          g.gain.setTargetAtTime(0, t, Math.max(.001, fadeMs / 1000 / 3));
          src.stop(t + fadeMs / 1000 + .02);
        } catch { cleanup(); }
      },
    };
    rec.handle = handle;
    active.push(rec);
    src.start(when);
    return handle;
  }

  function silentLoop() {
    const noop = () => {};
    return { id: null, ready: false, setGain: noop, setRate: noop, setFilter: noop, setPosition: noop, swap: noop, stop: noop };
  }

  /**
   * A managed loop. It is created at once and starts sounding when its buffer is ready (with a 60 ms fade-in
   * if the buffer arrived late). Loops are not counted against the one-shot caps.
   */
  function loop(triggerOrId, opts = {}) {
    if (!ctx) return silentLoop();
    const local = opts.local !== false;
    let entry = resolve(triggerOrId);
    const bus = opts.busPath ?? busPathOf(entry, local);
    const out = ctx.createGain();     // setGain
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 20000;
    out.connect(filter);
    let place = null;
    if (spatial && (opts.preset || opts.at) && !local) {
      place = spatial.panner(opts.preset ?? 'world');
      filter.connect(place.input);
      place.output.connect(mixer.input(bus));
      if (opts.at) spatial.place(place, opts.at.x ?? 0, opts.at.y ?? 0, opts.at.z ?? 0);
    } else {
      filter.connect(mixer.input(bus));
    }
    let gainDb = opts.gainDb ?? 0;
    let rate = opts.rate ?? 1;
    out.gain.value = dbToGain(gainDb);
    let stopped = false;
    let layer = null;  // {entry, src, xf, unsub}

    const setParam = (param, value, tc) => {
      try { param.setTargetAtTime(value, now(), Math.max(.001, tc)); } catch { param.value = value; }
    };

    function startLayer(e, fadeS, late) {
      const xf = ctx.createGain();
      xf.connect(out);
      const L = { entry: e, src: null, xf, unsub: null };
      const begin = () => {
        if (stopped || L.src || L.dead) return;
        const ready = loader.readyVariants(e.id);
        const buf = ready.length ? loader.buffer(e.id, ready[0]) : null;
        if (!buf) return;
        const src = ctx.createBufferSource();
        src.buffer = buf; src.loop = true;
        src.playbackRate.value = rate;
        src.connect(xf);
        const t = now();
        const fade = fadeS ?? (late ? LATE_FADE_IN : .01);
        const target = dbToGain(e.gainDb ?? 0);
        xf.gain.setValueAtTime(0, t);
        xf.gain.linearRampToValueAtTime(target, t + Math.max(.005, fade));
        // Start loops at a random point so several copies of one loop do not phase.
        const offset = opts.offset ?? (buf.duration > 1 ? Math.random() * buf.duration : 0);
        src.start(t, offset);
        L.src = src;
      };
      L.begin = begin;
      xf.gain.value = 0;
      if (loader.readyVariants(e.id).length) begin();
      else {
        if (canLoad() && loader.status(e.id) === 'idle') loader.want([e.id], 'lazy');
        late = true;
        L.unsub = loader.status(e.id) === 'missing' ? null : loader.onReady(e.id, () => { L.unsub = null; fadeS = null; begin(); });
      }
      return L;
    }

    function endLayer(L, fadeS) {
      if (!L) return;
      L.dead = true;
      L.unsub?.();
      const t = now();
      try {
        L.xf.gain.cancelScheduledValues?.(t);
        L.xf.gain.setTargetAtTime(0, t, Math.max(.001, fadeS / 3));
        if (L.src) L.src.stop(t + fadeS + .05);
      } catch { /* already stopped */ }
      const xf = L.xf, src = L.src;
      setTimeout(() => { try { src?.disconnect(); xf.disconnect(); } catch { /* gone */ } }, (fadeS + .1) * 1000);
    }

    if (entry) layer = startLayer(entry, null, false);

    const handle = {
      get id() { return entry?.id ?? null; },
      get ready() { return !!layer?.src; },
      setGain(db, tc = .05) {
        if (stopped || Math.abs(db - gainDb) < .05) return;
        gainDb = db;
        setParam(out.gain, dbToGain(db), tc);
      },
      setRate(r, tc = .05) {
        if (stopped || !(r > 0) || Math.abs(r - rate) < rate * .002) return;
        rate = r;
        if (layer?.src) setParam(layer.src.playbackRate, r, tc);
      },
      setFilter(hz, tc = .05) {
        if (stopped) return;
        setParam(filter.frequency, Math.min(20000, Math.max(20, hz)), tc);
      },
      setPosition(x, y, z) {
        if (place) spatial.place(place, x, y, z);
      },
      get panner() { return place; },
      swap(next, fadeS = .15) {
        if (stopped) return;
        const e = resolve(next);
        if (!e || e === entry) return;
        endLayer(layer, fadeS);
        entry = e;
        layer = startLayer(e, fadeS, false);
      },
      stop(fadeS = .1) {
        if (stopped) return;
        endLayer(layer, fadeS);
        stopped = true;
        layer = null;
        loops.delete(handle);
        setTimeout(() => { try { out.disconnect(); filter.disconnect(); place?.output.disconnect(); } catch { /* gone */ } }, (fadeS + .15) * 1000);
      },
      bus,
    };
    loops.add(handle);
    return handle;
  }

  function stopBus(path, fadeMs = 60) {
    for (const rec of active.slice()) if (rec.bus === path) rec.handle.stop(fadeMs);
    for (const h of [...loops]) if (h.bus === path) h.stop(fadeMs / 1000);
  }

  function stopAll(fadeMs = 60) {
    for (const rec of active.slice()) rec.handle.stop(fadeMs);
    for (const h of [...loops]) h.stop(fadeMs / 1000);
  }

  function counts() {
    const out = { oneShots: active.length, loops: loops.size, byBus: {} };
    for (const r of active) out.byBus[r.bus] = (out.byBus[r.bus] ?? 0) + 1;
    return out;
  }

  return { play, loop, stopBus, stopAll, counts };
}
