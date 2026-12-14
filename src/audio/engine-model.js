// Pure: engine RPM/load model and the equal-power layer mix. docs/audio/SOUND_ARCHITECTURE.md §10.2–10.3.
// No DOM, no three, no JSON, no sim RNG. Inputs are read-only copies of latched kart/boost fields.
import {FAMILY_LAYERS, FAMILY_SHAPE, HOVER_LAYER, compDb} from './engine-families.js';

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const toDb = g => 20 * Math.log10(g);

/**
 * Equal-power crossfade between the two points that bracket `r`, with playbackRate per point.
 * points: [{id, rpm}] sorted by rpm. out: reused array of {id, gain, rate}. Returns out.
 */
export function layerMix(points, r, S, rateClamp, out = []) {
  const n = points.length;
  out.length = n;
  // Indexed, not destructured: this runs every frame per engine voice and must not allocate.
  const lo = rateClamp ? rateClamp[0] : 0, hi = rateClamp ? rateClamp[1] : Infinity;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const o = out[i] ?? (out[i] = {id: '', gain: 0, rate: 1});
    o.id = p.id;
    o.gain = 0;
    o.rate = clamp(Math.pow(2, (r - p.rpm) * S / 12), lo, hi);
  }
  if (n === 0) return out;
  if (n === 1 || r <= points[0].rpm) { out[0].gain = 1; return out; }
  if (r >= points[n - 1].rpm) { out[n - 1].gain = 1; return out; }
  let i = 0;
  while (i < n - 2 && r > points[i + 1].rpm) i++;
  const x = clamp((r - points[i].rpm) / (points[i + 1].rpm - points[i].rpm));
  out[i].gain = Math.cos(x * Math.PI / 2);
  out[i + 1].gain = Math.sin(x * Math.PI / 2);
  return out;
}

/** Gear with hysteresis: up at edges[g+1], down below edges[g] − .06. */
export function nextGear(gear, u, edges) {
  let g = Math.max(0, Math.min(gear, edges.length - 2));
  while (g < edges.length - 2 && u >= edges[g + 1]) g++;
  while (g > 0 && u < edges[g] - .06) g--;
  return g;
}

/** Ground RPM before boost/slide/air offsets. */
export function groundRpm(u, gear, edges) {
  if (!edges) return .12 + .83 * Math.pow(clamp(u / 1.4), .85);
  const x = clamp((u - edges[gear]) / (edges[gear + 1] - edges[gear]));
  return gear === 0 ? lerp(.12, .92, x) : lerp(.50, .92, x);
}

const BACKFIRE_FAMILIES = new Set(['kart', 'heavy']);

/**
 * createEngineModel(family, {hover}) → { step(input, dt) → out, reset() }.
 *
 * input (all optional, read-only):
 *   u            k.speed / cruise          speed, cruise   m/s
 *   grounded, flying, sliding             booleans from the kart
 *   tier, skyTier, ignition               from the boost
 *   countdown, rev                        pre-race revving (b.rev)
 *   load, loadTau                         target load L* (0..1) and its smoothing τ (s)
 *   reverseSpeed, stunned, fall, finished
 *   ready(id) → boolean                   a layer that is not ready drops out of the point list
 *
 * out (one reused object): {r, L, gear, limiter, layers:[{id, gain, rate, db}], flameDb, flameRate,
 *   cushionDb, cutoffHz, voiceDb, backfire, reverse}
 * Final loudness of a layer = 20·log10(gain) + db + voiceDb.
 */
export function createEngineModel(family, {hover = false} = {}) {
  const shape = FAMILY_SHAPE[family] ?? FAMILY_SHAPE.kart;
  const points = FAMILY_LAYERS[family] ?? FAMILY_LAYERS.kart;
  // Steam rides a quiet kart engine under the chuff; r uses the kart gears.
  const under = family === 'steam' ? FAMILY_LAYERS.kart : null;
  const underShape = family === 'steam' ? FAMILY_SHAPE.kart : null;
  const edges = shape.gears;
  const available = [], underAvailable = [];
  const mix = [], underMix = [], pool = [];
  const out = {
    r: .12, L: 0, gear: 0, limiter: false, layers: [], flameDb: null, flameRate: 1,
    cushionDb: null, cutoffHz: 2000, voiceDb: -9, backfire: false, reverse: 0,
  };
  let r = .12, L = 0, gear = 0, upshiftT = 0, clock = 0, highAt = -Infinity, backfireCool = 0, started = false;
  let n = 0;   // layers written this step (put() appends to out.layers from the pool)

  function reset() {
    r = .12; L = 0; gear = 0; upshiftT = 0; clock = 0; highAt = -Infinity; backfireCool = 0; started = false;
  }

  // step() runs every frame per voice: indexed loops and a hoisted put(), so it allocates nothing.
  function filterReady(list, ready, into) {
    into.length = 0;
    for (let i = 0; i < list.length; i++) if (!ready || ready(list[i].id)) into.push(list[i]);
    return into;
  }

  function put(id, gain, rate, db) {
    const o = pool[n] ?? (pool[n] = {id: '', gain: 0, rate: 1, db: 0});
    o.id = id; o.gain = gain; o.rate = rate; o.db = db;
    out.layers[n++] = o;
  }

  function step(input = {}, dt = 1 / 60) {
    dt = clamp(dt, 0, .25);
    clock += dt;
    const cruise = input.cruise > 0 ? input.cruise : 55;
    const speed = Math.max(0, input.speed ?? 0);
    const u = Math.max(0, input.u ?? speed / cruise);
    const grounded = input.grounded !== false;
    const flying = !!input.flying;
    const tier = input.tier ?? 0;
    const finished = !!input.finished;
    const fall = !!input.fall;
    const countdown = !!input.countdown;

    // Load.
    const target = finished ? .2 : clamp(input.load ?? 0);
    const tau = input.loadTau > 0 ? input.loadTau : .06;
    L = started ? L + (target - L) * (1 - Math.exp(-dt / tau)) : target;

    // RPM target.
    let rt, limiter = false, reverse = 0, upshift = false;
    const prevGear = gear;
    if (edges) gear = nextGear(gear, u, edges);
    if (countdown) {
      gear = 0;
      const rev = clamp(input.rev ?? 0);
      rt = .12 + .85 * rev;
      limiter = rev >= .995;
    } else if (fall) {
      rt = .12;
    } else if (flying) {
      rt = .62 + .08 * (input.skyTier ?? 0) + .10 * clamp((speed - 1.6 * cruise) / (.6 * cruise));
    } else if ((input.reverseSpeed ?? 0) > .05 && speed < .5) {
      reverse = clamp(input.reverseSpeed / 5);
      rt = .18 + .20 * reverse;
    } else {
      upshift = !!edges && gear > prevGear;
      rt = groundRpm(u, gear, edges) + .05 * tier + (input.sliding ? .04 : 0) + (!grounded ? .10 * L : 0);
    }
    if (input.stunned) rt *= .7;
    if (finished) rt = .25;
    rt = clamp(rt);

    // Smoothing.
    if (upshift) upshiftT = .06;
    if (limiter) r = .97;
    else if (!started) r = rt;
    else {
      const k = upshiftT > 0 ? 25 : rt > r ? 10 : 6;
      r += (rt - r) * (1 - Math.exp(-dt * k));
    }
    upshiftT = Math.max(0, upshiftT - dt);
    started = true;

    // Layers.
    const ready = typeof input.ready === 'function' ? input.ready : null;
    const layers = out.layers;
    n = 0;
    if (!shape.single) {
      layerMix(filterReady(points, ready, available), r, shape.S, shape.clamp, mix);
      for (let i = 0; i < mix.length; i++) put(mix[i].id, mix[i].gain, mix[i].rate, compDb(mix[i].id));
    } else if (family === 'cart') {
      const p = points[0];
      if (!ready || ready(p.id)) {
        put(p.id, 1, .55 + .75 * Math.min(u, 1.4), compDb(p.id) - 40 + 40 * clamp(u / .3));
      }
    } else if (family === 'steam') {
      const p = points[0];
      if (!ready || ready(p.id)) {
        put(p.id, 1, .5 + 1.1 * Math.min(u, 1.2), compDb(p.id));
      }
      layerMix(filterReady(under, ready, underAvailable), r, underShape.S, underShape.clamp, underMix);
      for (let i = 0; i < underMix.length; i++) put(underMix[i].id, underMix[i].gain, underMix[i].rate, compDb(underMix[i].id) - 12);
    }
    let cushionDb = null;
    if (family === 'sail') {
      cushionDb = -8;
      if (!ready || ready(HOVER_LAYER.id)) {
        put(HOVER_LAYER.id, 1, .8 + .3 * Math.min(u, 1.4), compDb(HOVER_LAYER.id) + cushionDb);
      }
    } else if (hover) {
      cushionDb = -6 + toDb(.5 + .5 * (1 - Math.min(u, 1))) + (grounded && !flying ? 0 : -4);
      if (!ready || ready(HOVER_LAYER.id)) {
        put(HOVER_LAYER.id, 1, .9 + .25 * Math.min(u, 1.4), compDb(HOVER_LAYER.id) + cushionDb);
      }
    }

    layers.length = n;

    // Backfire: a throttle lift from > .7 to < .15 while revving high (kart and heavy only).
    let backfire = false;
    backfireCool = Math.max(0, backfireCool - dt);
    if (target > .7) highAt = clock;
    else if (target < .15 && clock - highAt < .2 && r > .7 && backfireCool === 0 && !countdown && !finished
      && BACKFIRE_FAMILIES.has(family)) {
      backfire = true;
      backfireCool = .8;
      highAt = -Infinity;
    }

    out.r = r;
    out.L = L;
    out.gear = gear;
    out.limiter = limiter;
    out.flameDb = tier > 0 ? (tier >= 2 ? 0 : -6) + 4 * clamp(input.ignition ?? 0) : null;
    out.flameRate = 1 + .05 * tier;
    out.cushionDb = cushionDb;
    out.cutoffHz = 1800 + 9000 * (.35 + .65 * L) * r;
    out.voiceDb = -9 + 6 * L + 3 * r + (flying ? -4 : 0) + (fall ? -12 : 0);
    out.backfire = backfire;
    out.reverse = reverse;
    return out;
  }

  return {step, reset, get family() { return family; }};
}
