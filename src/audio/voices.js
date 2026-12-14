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
const DEFAULT_MAX_INSTANCES = 4;
/** AUDIO_SPEC §9: one sound does not start again within this gap (manifest `minGapMs`). */
export const DEFAULT_MIN_GAP_MS = 25;
const CURVE_N = 33;
const FILTER_GATE = .005;   // setFilter skips changes under 0.5 %

/**
 * Equal-power fade (sin in / cos out) of `param` from `from` to `to` over `dur` s from `t`, starting
 * from the value it holds now. Used for loop swaps, so the sum of the two layers keeps its power.
 */
export function equalPowerFade(param, from, to, t, dur) {
  const d = Math.max(.005, Number.isFinite(dur) ? dur : 0);
  if (!Number.isFinite(from)) from = 0;
  if (!Number.isFinite(to)) to = 0;
  try {
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t); else param.cancelScheduledValues?.(t);
    const curve = new Float32Array(CURVE_N);
    for (let i = 0; i < CURVE_N; i++) {
      const x = (i / (CURVE_N - 1)) * Math.PI / 2;
      curve[i] = to >= from ? from + (to - from) * Math.sin(x) : to + (from - to) * Math.cos(x);
    }
    param.setValueCurveAtTime(curve, t, d);
  } catch {
    try { param.setValueAtTime(from, t); param.linearRampToValueAtTime(to, t + d); } catch { /* closed context */ }
  }
}

/** Idle nodes kept for reuse (gain nodes; panners per preset). */
export const POOL_MAX = { gain: 48, panner: 12 };

/**
 * One playing one-shot. It is both the record the voice allocator sees and the handle play() returns
 * ({id, startedAt, stop(fadeMs)}). A stopped or stolen voice leaves the allocator's list at once, so a
 * burst of requests in one frame cannot all steal the same fading voice and pile up past the caps.
 */
class Voice {
  constructor(owner, id, bus, priority, when, src, g, place) {
    this.owner = owner;
    this.id = id; this.bus = bus; this.priority = priority; this.startedAt = when;
    this.src = src; this.g = g; this.place = place;
    this.done = false; this.stopping = false;
    this.handle = this;
  }
  stop(fadeMs = 25) {
    if (this.done || this.stopping) return;
    this.stopping = true;
    this.owner.release(this);
    const fade = Math.max(0, Number(fadeMs) || 0) / 1000;
    try {
      const t = this.owner.ctx.currentTime;
      const p = this.g.gain;
      // Fade from wherever the gain is now; stop the source once the fade is all but silent.
      p.cancelScheduledValues?.(t);
      p.setTargetAtTime(0, t, Math.max(.001, fade / 3));
      this.src.stop(t + fade + .02);
    } catch {
      this.end();
    }
  }
  /** The source has ended (or could not stop): free the nodes. Runs once. */
  end() {
    if (this.done) return;
    this.done = true;
    this.owner.release(this);
    this.owner.recycle(this);
  }
}

export function createVoices({ ctx, mixer, loader, index, spatial = null, fx = null, variation = createVariation(),
  canPlay = () => true, canLoad = () => true, log = () => {} } = {}) {
  const active = [];          // live one-shots (Voice), not counting ones fading out after stop()
  const loops = new Set();    // live loop handles
  const unresolved = new Set();
  const now = () => ctx.currentTime;
  const gainPool = [];
  const pannerPools = new Map();   // preset → idle panner chains
  const req = { id: '', bus: '', priority: 0, maxInstances: DEFAULT_MAX_INSTANCES };
  const lastStart = new Map();     // id → context time of its last start (repeat gap)
  const decision = { action: 'start', victim: null, victims: [] };

  function resolve(triggerOrId) {
    const entry = resolveTrigger(index, triggerOrId);
    if (!entry && !unresolved.has(triggerOrId)) { unresolved.add(triggerOrId); log('no manifest entry for', triggerOrId); }
    return entry;
  }

  // Ask for a sound that no scope has loaded yet (only when it has an indexed file).
  function lazyLoad(entry) {
    if (canLoad() && loader.status(entry.id) === 'idle') loader.want([entry.id], 'lazy');
  }

  /**
   * The legacy race-fx tone for a sound with no buffer. The synth cannot schedule, so a future `when`
   * (a stinger on the bar line) waits on a timer; stop() before then cancels it.
   */
  function fallbackTone(entry, opts, when = now()) {
    if (opts.local === false || !LEGACY_TONE_NAMES.includes(entry.fallback) || !fx?.tone) return null;
    const name = entry.fallback, scale = opts.fallbackScale ?? 1;
    let cancel = null, timer = null;
    const fire = () => { timer = null; try { cancel = fx.tone(name, scale); } catch { cancel = null; } };
    const delay = when - now();
    if (delay > .005) timer = setTimeout(fire, delay * 1000);
    else fire();
    return {
      id: entry.id, startedAt: when, fallback: true,
      stop() {
        if (timer) { clearTimeout(timer); timer = null; }
        try { cancel?.(); } catch { /* ended */ }
      },
    };
  }

  // --- node pools: a one-shot's gain (and panner chain) is reused once its source has ended --------------

  function takeGain(value) {
    const g = gainPool.pop() ?? ctx.createGain();
    try { g.gain.cancelScheduledValues?.(0); } catch { /* fresh node */ }
    g.gain.value = value;
    return g;
  }
  function takePanner(preset) {
    const pool = pannerPools.get(preset);
    return pool?.pop() ?? spatial.panner(preset);
  }

  const owner = {
    ctx,
    release(v) {
      const i = active.indexOf(v);
      if (i >= 0) active.splice(i, 1);
    },
    recycle(v) {
      const { src, g, place } = v;
      v.src = null; v.g = null; v.place = null;
      if (src) { try { src.onended = null; src.disconnect(); } catch { /* gone */ } }
      try { g.disconnect(); } catch { /* gone */ }
      if (gainPool.length < POOL_MAX.gain) gainPool.push(g);
      if (place) {
        // Only the chain's output leaves the graph: its panner → filter link stays for the next voice.
        try { place.output.disconnect(); } catch { /* gone */ }
        // Forget the last position and cut-off so the next voice's first place() snaps instead of gliding
        // across the track from where this one was.
        // An HRTF panner goes back to equal-power (and frees its HRTF slot) before it is pooled.
        try { if (place.hrtf && spatial?.setHrtf) spatial.setHrtf(place, false); spatial?.releasePanner?.(place); } catch { /* ignore */ }
        if (place.last) place.last[0] = place.last[1] = place.last[2] = NaN;
        place.hz = undefined;
        try {
          const pn = place.panner;
          pn.positionX?.cancelScheduledValues?.(0); pn.positionY?.cancelScheduledValues?.(0); pn.positionZ?.cancelScheduledValues?.(0);
          place.filter?.frequency.cancelScheduledValues?.(0);
        } catch { /* no automation */ }
        let pool = pannerPools.get(place.preset);
        if (!pool) { pool = []; pannerPools.set(place.preset, pool); }
        if (pool.length < POOL_MAX.panner) pool.push(place);
      }
    },
  };

  /** True when `id` started less than its minGapMs ago (a burst of the same sound from many cars). */
  function tooSoon(entry, t) {
    const gapMs = Number.isFinite(entry.minGapMs) && entry.minGapMs >= 0 ? entry.minGapMs : DEFAULT_MIN_GAP_MS;
    const last = lastStart.get(entry.id);
    return last != null && t >= last && t - last < gapMs / 1000;
  }

  function play(triggerOrId, opts = {}) {
    if (!canPlay()) return null;
    const entry = resolve(triggerOrId);
    if (!entry) return null;
    const local = opts.local !== false;
    const when = Number.isFinite(opts.when) ? Math.max(now(), opts.when) : now();
    if (tooSoon(entry, when)) return null;
    const ready = loader.readyVariants(entry.id);
    if (!ready.length) {
      lazyLoad(entry);
      const tone = fallbackTone(entry, opts, when);
      if (tone) lastStart.set(entry.id, when);
      return tone;
    }
    const kind = jitterKind(entry, triggerOrId);
    const variant = variation.variant(entry.id, entry.variants ?? 1, ready);
    const buffer = loader.buffer(entry.id, variant);
    if (!buffer) return fallbackTone(entry, opts, when);

    // Admit: choose the victims first; they are only stopped once the new voice is built and accepted.
    const bus = opts.busPath ?? busPathOf(entry, local);
    const priority = opts.priority ?? (entry.priority ?? 50) - (local ? 0 : 20);
    req.id = entry.id; req.bus = bus; req.priority = priority;
    req.maxInstances = entry.maxInstances ?? DEFAULT_MAX_INSTANCES;
    decideVoice(active, req, VOICE_CAPS, decision);
    if (decision.action === 'drop') return null;

    const gainDb = variation.gainDb(entry, kind) + (Number.isFinite(opts.gainDb) ? opts.gainDb : 0);
    const placed = !!(opts.at && !local && spatial);
    let src = null, g = null, place = null;
    try {
      src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = (opts.rate > 0 && Number.isFinite(opts.rate) ? opts.rate : 1) * variation.rate(entry, kind);
      g = takeGain(dbToGain(gainDb));
      src.connect(g);
      if (placed) {
        place = takePanner(opts.preset ?? 'item');
        spatial.place(place, opts.at.x ?? 0, opts.at.y ?? 0, opts.at.z ?? 0);
        g.connect(place.input);
        place.output.connect(mixer.input(bus));
      } else {
        g.connect(mixer.input(bus));
      }
    } catch {
      // Not accepted: nothing was stolen for it. Free what was built.
      try { src?.disconnect(); } catch { /* gone */ }
      if (g) owner.recycle({ src: null, g, place });
      return null;
    }
    const voice = new Voice(owner, entry.id, bus, priority, when, src, g, place);
    src.onended = () => voice.end();
    try {
      src.start(when);
    } catch {
      voice.end();
      return null;
    }
    // Accepted: now let the victims go (15 ms fade), then count the new voice.
    if (decision.action === 'steal') {
      const victims = decision.victims;
      for (let i = 0; i < victims.length; i++) victims[i].stop(STEAL_FADE_MS);
    }
    active.push(voice);
    lastStart.set(entry.id, when);
    return voice;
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
    // opts (and opts.at) may be a caller's reused scratch object: read everything now, keep no reference.
    const startOffset = opts.offset;
    let gainDb = Number.isFinite(opts.gainDb) ? opts.gainDb : 0;
    let rate = opts.rate > 0 && Number.isFinite(opts.rate) ? opts.rate : 1;
    let filterHz = 20000;
    out.gain.value = dbToGain(gainDb);
    let stopped = false;
    let layer = null;  // {entry, src, xf, unsub}

    const setParam = (param, value, tc) => {
      if (!Number.isFinite(value)) return;
      try { param.setTargetAtTime(value, now(), Math.max(.001, Number.isFinite(tc) ? tc : .05)); } catch {
        try { param.value = value; } catch { /* a closed context: nothing to set */ }
      }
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
        let src = null;
        try {
          src = ctx.createBufferSource();
          src.buffer = buf; src.loop = true;
          src.playbackRate.value = rate;
          src.connect(xf);
          const t = now();
          const fade = fadeS ?? (late ? LATE_FADE_IN : .01);
          const target = dbToGain(e.gainDb ?? 0);
          if (fadeS != null) {
            equalPowerFade(xf.gain, 0, target, t, fade);   // a swap: the other half of the crossfade
          } else {
            xf.gain.setValueAtTime(0, t);
            xf.gain.linearRampToValueAtTime(target, t + Math.max(.005, fade));
          }
          // Start loops at a random point so several copies of one loop do not phase.
          const offset = Number.isFinite(startOffset) ? startOffset : buf.duration > 1 ? Math.random() * buf.duration : 0;
          src.start(t, offset);
          L.src = src;
        } catch {
          // Runs from the loader's ready callback too: never throw back into it. The loop stays silent.
          try { src?.disconnect(); } catch { /* gone */ }
        }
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
      const f = Number.isFinite(fadeS) && fadeS > 0 ? fadeS : 0;
      const t = now();
      equalPowerFade(L.xf.gain, L.xf.gain.value, 0, t, f);
      try { if (L.src) L.src.stop(t + Math.max(.005, f) + .05); } catch { /* already stopped */ }
      const xf = L.xf, src = L.src;
      setTimeout(() => { try { src?.disconnect(); xf.disconnect(); } catch { /* gone */ } }, (f + .1) * 1000);
    }

    if (entry) layer = startLayer(entry, null, false);

    const handle = {
      get id() { return entry?.id ?? null; },
      get ready() { return !!layer?.src; },
      setGain(db, tc = .05) {
        if (stopped || !Number.isFinite(db) || Math.abs(db - gainDb) < .05) return;
        gainDb = db;
        setParam(out.gain, dbToGain(db), tc);
      },
      setRate(r, tc = .05) {
        if (stopped || !(r > 0) || !Number.isFinite(r) || Math.abs(r - rate) < rate * .002) return;
        rate = r;
        if (layer?.src) setParam(layer.src.playbackRate, r, tc);
      },
      setFilter(hz, tc = .05) {
        if (stopped || !Number.isFinite(hz)) return;
        const v = Math.min(20000, Math.max(20, hz));
        if (Math.abs(v - filterHz) < filterHz * FILTER_GATE) return;
        filterHz = v;
        setParam(filter.frequency, v, tc);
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
        const f = Number.isFinite(fadeS) && fadeS > 0 ? fadeS : 0;
        setTimeout(() => {
          try { out.disconnect(); filter.disconnect(); } catch { /* gone */ }
          if (place) {
            try { place.output.disconnect(); if (place.input !== place.output) place.input.disconnect(); } catch { /* gone */ }
            try { spatial.releasePanner?.(place); } catch { /* no HRTF budget */ }
          }
        }, (f + .15) * 1000);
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
