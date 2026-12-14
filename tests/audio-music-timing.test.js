// Music timing and robustness on a fake clock: the bar grid comes from the real loop length, a decoded song and
// the final-lap layer stay on one clock across both loops' wraps, hide → freeze → resume keeps the bar grid,
// nothing is fetched or made while muted, held stingers are cancelled by a restart, and the media elements
// survive refused play() calls, codec errors and quick restarts without clicks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMusicDirector, loopGrid, nextBarLine } from '../src/audio/music-director.js';
import { createMusicPlayer } from '../src/audio/music-player.js';
import { createMusicSystem } from '../src/audio/music.js';
import { createAmbienceSystem } from '../src/audio/ambience.js';
import { FINAL_LAP_LAYER, songBars, songIdFor } from '../src/race-music.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const byId = new Map(manifest.sounds.map((s) => [s.id, s]));

const LGP = 'mus_song_low_gravity_pocket';   // 148 BPM in the manifest; its loop is 82 bars of 133.153 s
const LGP_LEN = 133.15289583;
const LAYER_LEN_OGG = 51.2065;                // 32 bars at 150 BPM plus Opus padding
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const wrap = (x, len) => ((x % len) + len) % len;

// --- fakes -----------------------------------------------------------------------------------------------

function param(v = 0) {
  return { value: v, events: [],
    setValueAtTime(x, t) { this.events.push(['set', x, t]); this.value = x; },
    linearRampToValueAtTime(x, t) { this.events.push(['ramp', x, t]); this.value = x; },
    setTargetAtTime(x, t) { this.events.push(['target', x, t]); this.value = x; },
    cancelScheduledValues() {}, cancelAndHoldAtTime() {} };
}
const node = () => ({ connect() {}, disconnect() {} });
function fakeCtx({ decode = true } = {}) {
  const ctx = {
    currentTime: 0, state: 'running', sources: [], gains: [],
    createGain() { const g = { ...node(), gain: param(1) }; ctx.gains.push(g); return g; },
    createMediaElementSource: () => node(),
    createBufferSource() {
      const s = { ...node(), buffer: null, loop: false, loopStart: 0, loopEnd: 0, playbackRate: param(1), started: null, stopped: null,
        start(t, off) { s.started = { t, off }; }, stop(t) { s.stopped = t ?? true; } };
      ctx.sources.push(s);
      return s;
    },
    suspend() { ctx.state = 'suspended'; }, resume() { ctx.state = 'running'; },
  };
  if (decode) ctx.decodeAudioData = (data) => Promise.resolve({ duration: data.duration });
  return ctx;
}
const elements = [];
class FakeAudio {
  constructor() { this.src = ''; this.currentTime = 0; this.playbackRate = 1; this.paused = true; this.duration = NaN; this.plays = 0; this.loads = 0; elements.push(this); }
  play() { this.plays++; if (this.refuse) return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })); this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() { this.loads++; }
  addEventListener(type, fn) { (this.listeners ??= {})[type] = fn; }
  fire(type) { this.listeners?.[type]?.(); }
  getAttribute(n) { return n === 'src' ? this.src || null : null; }
  removeAttribute() { this.src = ''; }
}
globalThis.Audio = FakeAudio;

/** A fetch that answers with the "file" length, so the fake decode gives a buffer that long. */
function fakeFetch(lengths) {
  const calls = [];
  const fn = (url) => {
    calls.push(url);
    const id = Object.keys(lengths).find((k) => url.includes(k));
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve({ duration: lengths[id] ?? 60 }) });
  };
  fn.calls = calls;
  return fn;
}

function meta(id) {
  const e = byId.get(id);
  if (!e) return null;
  return { bpm: e.bpm, beatsPerBar: e.beatsPerBar, bars: e.bars ?? (songBars(id) || undefined), kind: e.kind,
    durationS: e.source?.settings?.duration_seconds };
}

const players = [];
after(() => { for (const p of players) p.dispose?.(); });

// --- the bar grid ----------------------------------------------------------------------------------------

describe('music timing: the bar grid comes from the real loop', () => {
  it('derives the bar from the loaded length when the manifest tempo is rounded', () => {
    const g = loopGrid(meta(LGP), LGP_LEN);
    assert.ok(g.whole && g.bars === 82);
    assert.ok(Math.abs(g.bar - LGP_LEN / 82) < 1e-12, `bar ${g.bar}`);
    assert.ok(Math.abs(240 / g.bar - 147.8) < 0.01, 'about 147.8 BPM, not 148');
    // Within 20 ms the manifest tempo stands (the rest is codec padding): the layer keeps 1.6 s bars, 51.2 s loop.
    const layer = loopGrid(meta(FINAL_LAP_LAYER), LAYER_LEN_OGG);
    assert.equal(layer.bar, 1.6);
    assert.ok(Math.abs(layer.loopS - 51.2) < 1e-9);
    // A fallback .mp3 that is not a whole-bar loop (gargoyle-gallop.mp3, 134.6 s ≠ 83 × 1.6) keeps the tempo.
    const mp3 = loopGrid(meta(songIdFor('track04')), 134.601905);
    assert.equal(mp3.whole, false);
    assert.equal(mp3.bar, 1.6);
    // Unknown length: the manifest tempo and bar count.
    assert.equal(loopGrid(meta(songIdFor('track06'))).loopS, 48 * 1.6);
    assert.equal(loopGrid(null).bar, 1.6);
  });

  it('treats the loop wrap as a downbeat', () => {
    // 1 s before the end of a loop that is not whole bars: the next bar line ≥ .5 s ahead is the wrap.
    const len = 10.3;
    const r = nextBarLine(50, len - 1, 1, 1.6, 0.5, len);
    assert.ok(Math.abs(r.at - 51) < 1e-9 && r.line === 0, JSON.stringify(r));
    // Closer than the lead to the wrap: the first bar line of the next pass.
    const s = nextBarLine(50, len - 0.2, 1, 1.6, 0.5, len);
    assert.ok(Math.abs(s.at - (50 + 0.2 + 1.6)) < 1e-9 && Math.abs(s.line - 1.6) < 1e-9, JSON.stringify(s));
    // No length: as before.
    assert.ok(Math.abs(nextBarLine(0, 10, 1, 1.6, 0.5).line - 11.2) < 1e-9);
  });

  it('the director times the final lap on the real bar and scales the layer to it', () => {
    const songSlot = {};
    const d = createMusicDirector({
      meta: (id) => ({ ...meta(id), loopS: id === LGP ? LGP_LEN : id === FINAL_LAP_LAYER ? LAYER_LEN_OGG : 0 }),
      position: (slot) => songSlot[slot] ?? null,
    });
    d.race({ songId: LGP, mode: 'race' }, 0);
    const slot = d.drain().find((c) => c.cmd === 'preload').slot;
    d.frame({ now: 0, countdown: 0 });
    d.drain();
    const bar = LGP_LEN / 82;
    songSlot[slot] = { pos: 70 * bar + 0.3, rate: 1, len: LGP_LEN };
    d.frame({ now: 200, countdown: 0, finalLap: true });
    const out = d.drain();
    const layer = out.find((c) => c.cmd === 'layer');
    assert.ok(Math.abs(layer.songBar - bar) < 1e-12);
    assert.ok(Math.abs(layer.rate - (1.6 / bar) * 1.03) < 1e-12, 'bar ratio, not bpm ratio');
    assert.ok(Math.abs(layer.layerLoop - 51.2) < 1e-9);
    // On the first song bar line at least .5 s ahead (bar 71, 1.32 s away).
    assert.ok(Math.abs(layer.at - (200 + (71 * bar - (70 * bar + 0.3)))) < 1e-9, `at ${layer.at}`);
  });
});

// --- one clock -------------------------------------------------------------------------------------------

/** Song and layer phase error (s) at t, from what was handed to Web Audio (independent of the player's maths). */
function phaseError(t, song, layerSrc, bar, liftAt) {
  const len = song.loopEnd > 0 ? song.loopEnd : song.buffer.duration;
  const songRaw = song.started.off + (Math.min(t, liftAt) - song.started.t) + Math.max(0, t - liftAt) * 1.03;
  const songPos = wrap(songRaw, len);
  const lLen = layerSrc.loopEnd > 0 ? layerSrc.loopEnd : layerSrc.buffer.duration;
  const layerPos = wrap(layerSrc.started.off + (t - layerSrc.started.t) * layerSrc.playbackRate.value, lLen);
  let diff = wrap(layerPos, 1.6) / 1.6 - wrap(songPos, bar) / bar;
  diff -= Math.round(diff);
  return (diff * bar) / 1.03;
}

describe('music timing: decoded song and layer share the context clock', () => {
  async function rig() {
    const ctx = fakeCtx();
    const fetch = fakeFetch({ low_gravity: LGP_LEN });
    const layerBuf = { duration: LAYER_LEN_OGG };
    const player = createMusicPlayer({ ctx, songInput: node(), layerInput: node(), urls: (id) => ['/music/' + id + '.ogg'],
      buffer: () => layerBuf, decodeSongs: true, fetchImpl: fetch, grid: (id, len) => loopGrid(meta(id), len),
      makeElement: () => new FakeAudio() });
    players.push(player);
    player.setBlocked(false);
    player.run({ cmd: 'preload', slot: 'A', id: LGP });
    await settle();
    return { ctx, fetch, player };
  }

  it('stays in phase across many song and layer wraps, with no re-sync', async () => {
    const { ctx, fetch, player } = await rig();
    assert.equal(fetch.calls.length, 1);
    const made = elements.length;
    player.run({ cmd: 'stream', slot: 'A', id: LGP, at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    assert.equal(elements.length, made, 'no <audio> for a decoded song');
    const song = ctx.sources[0];
    assert.equal(song.loop, true);
    const bar = LGP_LEN / 82;
    const T = 10 * bar;
    player.run({ cmd: 'rate', slot: 'A', rate: 1.03, at: T });
    assert.deepEqual(song.playbackRate.events.at(-1), ['set', 1.03, T], 'the lift is sample-timed');
    player.run({ cmd: 'layer', id: FINAL_LAP_LAYER, slot: 'A', at: T, offset: 0, rate: (1.6 / bar) * 1.03, gainDb: -3,
      fadeS: bar / 1.03, songBar: bar, layerBar: 1.6, layerLoop: 51.2 });
    const layerSrc = ctx.sources[1];
    assert.equal(layerSrc.loopEnd, 51.2, 'the layer loops on its 32 bars, not on the padded buffer');
    let worst = 0;
    for (let t = T; t < T + 600; t += 0.25) {   // ten minutes: 4+ song loops, 12+ layer loops
      ctx.currentTime = t;
      player.tick();
      worst = Math.max(worst, Math.abs(phaseError(t, song, layerSrc, bar, T)));
    }
    assert.equal(ctx.sources.length, 2, 'never re-synced');
    assert.ok(worst < 0.001, `worst phase error ${worst}`);
    const pos = player.position('A');
    assert.ok(Math.abs(pos.pos - wrap(T + (ctx.currentTime - T) * 1.03, LGP_LEN)) < 1e-6);
    // The rounded manifest tempo (148 → bpm ratio) would have drifted past the 30 ms re-sync line.
    let drift = 0;
    const nominalRate = (148 / 150) * 1.03;
    for (let t = T; t < T + 120; t += 0.25) {
      const layerPos = (t - T) * nominalRate;
      const songPos = (t - T) * 1.03;
      let d = wrap(layerPos, 1.6) / 1.6 - wrap(songPos, bar) / bar;
      d -= Math.round(d);
      drift = Math.max(drift, Math.abs((d * bar) / 1.03));
    }
    assert.ok(drift > 0.03, `bpm ratio drift ${drift}`);
  });

  it('hands a streaming song over to the buffer on a bar line when the decode lands', async () => {
    const ctx = fakeCtx();
    let resolveFetch;
    const fetch = (url) => new Promise((r) => { resolveFetch = () => r({ ok: true, arrayBuffer: () => Promise.resolve({ duration: LGP_LEN }) }); fetch.calls.push(url); });
    fetch.calls = [];
    const made = [];
    const player = createMusicPlayer({ ctx, songInput: node(), layerInput: node(), urls: (id) => ['/music/' + id + '.ogg'],
      decodeSongs: true, fetchImpl: fetch, grid: (id, len) => loopGrid(meta(id), len),
      makeElement: () => { const e = new FakeAudio(); made.push(e); return e; } });
    players.push(player);
    player.setBlocked(false);
    player.run({ cmd: 'preload', slot: 'A', id: LGP });
    assert.equal(made.length, 0, 'the decoded path does not also preload an element');
    player.run({ cmd: 'stream', slot: 'A', id: LGP, at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const el = made[0];
    assert.ok(el && !el.paused, 'streams from the element until the decode is ready');
    ctx.currentTime = 5;
    el.currentTime = 5;
    el.duration = LGP_LEN;
    el.fire('playing');
    resolveFetch();
    await settle();
    const bar = LGP_LEN / 82;
    const voice = ctx.sources.at(-1);
    const T = Math.ceil((5 + 0.1) / bar) * bar;
    assert.ok(Math.abs(voice.started.t - T) < 1e-9, `hand-over at ${voice.started.t}, bar line ${T}`);
    assert.ok(Math.abs(voice.started.off - T) < 1e-9, 'from the same song position');
    assert.equal(fetch.calls.length, 1);
    assert.equal(player.debug().A.decoded, true);
  });
});

// --- hide → freeze → resume ------------------------------------------------------------------------------

function fakeCore({ muted = false, lowPower = false, decode = true } = {}) {
  const ctx = fakeCtx({ decode });
  const calls = { play: [], duck: [], modifier: [], transitions: [], stopped: [] };
  const fetch = fakeFetch({ green_light: 83 * (240 / 154), black_ice: 132.8 });
  const core = {
    ctx, muted, lowPower, fetch,
    now: () => ctx.currentTime,
    manifest: { byId, assetFiles: new Set() },
    mixer: { shouldRun: !muted, input: () => node(), musicFilter() {}, musicPresence() {}, modifier: (n, on) => calls.modifier.push([n, on]),
      duck: (id, l, e) => calls.duck.push([id, l, e]) },
    loader: { buffer: (id) => (id === FINAL_LAP_LAYER ? { duration: 51.2 } : null), status: () => 'ready', want() {} },
    urls: (id) => (core.muted ? [] : ['/music/' + id + '.ogg']),
    play: (trigger, opts) => {
      const h = { trigger, startedAt: opts?.when ?? ctx.currentTime, stop(ms) { calls.stopped.push([trigger, ms]); } };
      calls.play.push([trigger, opts]);
      return h;
    },
    logTransition: (e) => calls.transitions.push(e),
    log() {},
  };
  return { core, ctx, calls, fetch };
}
const raceSetup = (id = 'track01') => ({ track: { id }, mode: 'race', runner: { phase: 'countdown', localSeat: 0 } });
const frame = (ctx, over = {}) => ({ dt: 1 / 60, now: ctx.currentTime, countdown: 0, done: false, mode: 'race', online: false, localSeat: 0,
  actors: [], local: null, view: { lap: 1, laps: 3, position: 3 }, finalLap: false, lastSector: false, battleSeat: -1, ...over });

describe('music timing: hide → freeze → resume keeps the bar grid', () => {
  async function toFinalLap(opts) {
    const { core, ctx, calls, fetch } = fakeCore(opts);
    const sys = createMusicSystem(core);
    players.push(sys);
    sys.overlay({ screen: 'lobby' });
    sys.menu();
    sys.race(raceSetup());
    await settle();
    ctx.currentTime = 1;
    sys.update(frame(ctx, { countdown: 3 }));
    ctx.currentTime = 4;
    sys.update(frame(ctx));
    ctx.currentTime = 60;
    sys.update(frame(ctx, { finalLap: true, view: { lap: 3, laps: 3, position: 3 } }));
    assert.equal(sys.state, 'final_lap');
    return { sys, core, ctx, calls, fetch };
  }
  const block = (sys, core, ctx, o) => { core.mixer.shouldRun = false; ctx.state = 'suspended'; sys.overlay({ screen: 'game', ...o }); };

  it('decoded: song and layer wait on the stopped clock and go on from the same sample', async () => {
    const { sys, core, ctx } = await toFinalLap();
    const before = sys.debug().player;
    assert.equal(before.A.decoded || before.B.decoded, true);
    const nSources = ctx.sources.length;
    const slot = before.A.decoded ? 'A' : 'B';
    ctx.currentTime = 62;
    const posBefore = sys.debug().player[slot].pos;
    block(sys, core, ctx, { hidden: true });           // tab hidden: context suspended, clock stops
    block(sys, core, ctx, { hidden: true, frozen: true }); // then freeze()
    sys.overlay({ screen: 'game', hidden: false, frozen: true });
    core.mixer.shouldRun = true; ctx.state = 'running';
    sys.overlay({ screen: 'game' });                   // resume
    assert.equal(ctx.sources.length, nSources, 'nothing restarted: the same voices go on');
    assert.ok(ctx.sources.every((s) => !s.stopped), 'nothing stopped');
    assert.equal(sys.debug().player[slot].pos, posBefore, 'same song position');
  });

  it('streamed (low power): the element restarts where the schedule is and the layer comes back on a bar line', async () => {
    elements.length = 0;
    const { sys, core, ctx } = await toFinalLap({ lowPower: true });
    const dbg = sys.debug().player;
    const slot = dbg.A.id === songIdFor('track01') ? 'A' : 'B';
    assert.equal(dbg[slot].decoded, false);
    const el = elements.find((e) => /green_light/.test(e.src));
    ctx.currentTime = 62;
    const posBefore = sys.debug().player[slot].pos;
    block(sys, core, ctx, { hidden: true });
    assert.ok(el.paused, 'paused while hidden');
    const layerOld = ctx.sources.at(-1);
    assert.ok(layerOld.stopped, 'the layer stops against an element');
    block(sys, core, ctx, { hidden: true, frozen: true });
    core.mixer.shouldRun = true; ctx.state = 'running';
    sys.overlay({ screen: 'game' });
    assert.ok(!el.paused);
    assert.ok(Math.abs(el.currentTime - posBefore) < 1e-9, `element at ${el.currentTime}, was ${posBefore}`);
    sys.update(frame(ctx, { finalLap: true, view: { lap: 3, laps: 3, position: 3 } }));
    const layerNew = ctx.sources.at(-1);
    assert.notEqual(layerNew, layerOld);
    const bar = 240 / 154;
    const songAtStart = posBefore + (layerNew.started.t - 62) * sys.debug().player[slot].rate;
    assert.ok(Math.abs(wrap(songAtStart + bar / 2, bar) - bar / 2) < 1e-6, 'starts on a song bar line');
    assert.ok(Math.abs(wrap(layerNew.started.off + 0.8, 1.6) - 0.8) < 1e-6, 'from a layer bar line');
  });
});

// --- mute ------------------------------------------------------------------------------------------------

describe('music timing: muted', () => {
  it('makes no element and fetches nothing while muted, and decodes once unmuted', async () => {
    elements.length = 0;
    const { core, ctx, fetch } = fakeCore({ muted: true });
    const sys = createMusicSystem(core);
    players.push(sys);
    sys.overlay({ screen: 'lobby', muted: true });
    sys.menu();
    sys.race(raceSetup('track02'));
    sys.update(frame(ctx, { countdown: 3 }));
    await settle();
    assert.equal(elements.length, 0);
    assert.equal(fetch.calls.length, 0);
    core.muted = false; core.mixer.shouldRun = true;
    sys.overlay({ screen: 'game', muted: false });
    await settle();
    assert.deepEqual(fetch.calls, ['/music/mus_song_black_ice_relay.ogg']);
    assert.ok(sys.debug().player.songs.includes('mus_song_black_ice_relay'));
    // Leaving the race releases the decoded song once nothing plays it.
    sys.menu();
    await new Promise((r) => setTimeout(r, 2000));
    assert.deepEqual(sys.debug().player.songs, []);
  });
});

// --- stingers, log -----------------------------------------------------------------------------------------

describe('music timing: stingers and the transition log', () => {
  it('a restart cancels held stingers and fades one that is ringing', async () => {
    const { core, ctx, calls } = fakeCore();
    const sys = createMusicSystem(core);
    players.push(sys);
    sys.menu();
    sys.race({ ...raceSetup(), mode: 'trial' });
    sys.update(frame(ctx, { mode: 'trial' }));
    ctx.currentTime = 30;
    sys.result({ place: 1, mode: 'trial', record: true });
    assert.ok(calls.play.some(([t]) => t === 'race.results.other'));
    ctx.currentTime = 31;
    sys.race({ ...raceSetup(), mode: 'trial' });     // RACE AGAIN before the record stinger is due
    assert.deepEqual(calls.stopped, [['race.results.other', 300]]);
    ctx.currentTime = 60;
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(calls.play.filter(([t]) => t === 'race.record').length, 0);
    assert.equal(sys.debug().timers.length, 0);
    sys.dispose();
  });

  it('logs every director state change as {t, from, to, reason}', () => {
    const { core, ctx, calls } = fakeCore();
    const sys = createMusicSystem(core);
    players.push(sys);
    sys.menu();
    sys.race(raceSetup());
    ctx.currentTime = 2;
    sys.update(frame(ctx, { countdown: 3 }));
    ctx.currentTime = 5;
    sys.update(frame(ctx));
    assert.deepEqual(calls.transitions.map((e) => [e.from, e.to]),
      [['silent', 'menu'], ['menu', 'loading'], ['loading', 'countdown'], ['countdown', 'race']]);
    assert.equal(calls.transitions[3].t, 5);
    assert.equal(calls.transitions[3].reason, 'GO');
    sys.dispose();
  });

  it("sends transitions to the facade's core.audiolog(from, to, reason) when it has one", () => {
    const { core } = fakeCore();
    const seen = [];
    core.audiolog = (from, to, reason) => seen.push([from, to, reason]);
    const sys = createMusicSystem(core);
    players.push(sys);
    sys.menu();
    assert.deepEqual(seen[0].slice(0, 2), ['silent', 'menu']);
    sys.dispose();
  });

  it('drains a shared empty list on quiet frames', () => {
    const d = createMusicDirector();
    assert.equal(d.drain(), d.drain());
    assert.equal(d.drain().length, 0);
  });
});

// --- media element robustness ------------------------------------------------------------------------------

describe('music player: media elements', () => {
  function rig(opts = {}) {
    const ctx = fakeCtx({ decode: false });
    const made = [];
    const player = createMusicPlayer({ ctx, songInput: node(), layerInput: node(), urls: () => ['/s.ogg', '/s.mp3'],
      makeElement: () => { const e = new FakeAudio(); Object.assign(e, opts); made.push(e); return e; } });
    players.push(player);
    return { ctx, made, player };
  }

  it('retries a play() the browser refused on the next gesture', async () => {
    const { made, player } = rig({ refuse: true });
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const el = made[0];
    await settle();
    assert.ok(el.paused);
    el.refuse = false;
    player.prime();
    assert.ok(!el.paused, 'started again in the gesture');
  });

  it('moves to the next codec on an error, but never while blocked', () => {
    const { made, player } = rig();
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const el = made[0];
    assert.equal(el.src, '/s.ogg');
    player.setBlocked(true);
    el.fire('error');
    assert.equal(el.src, '', 'no new src while blocked');
    player.setBlocked(false);
    assert.equal(el.src, '/s.mp3');
    assert.ok(!el.paused);
    el.error = { code: 1 };
    el.fire('error');
    assert.equal(el.src, '/s.mp3', 'an aborted load is not a codec failure');
  });

  it('restarts a slot that ended despite loop', () => {
    const { ctx, made, player } = rig();
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const el = made[0];
    el.duration = 100;
    ctx.currentTime = 150;
    el.paused = true;
    el.fire('ended');
    assert.ok(!el.paused);
    assert.ok(Math.abs(el.currentTime - 50) < 1e-9);
  });

  it('a stalled element holds the song clock until it plays again', () => {
    const { ctx, made, player } = rig();
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const el = made[0];
    el.fire('playing');
    ctx.currentTime = 3; el.currentTime = 3;
    el.fire('waiting');
    ctx.currentTime = 4;
    assert.equal(player.position('A').pos, 3);
    el.fire('playing');
    ctx.currentTime = 5; el.currentTime = 4;
    assert.equal(player.position('A').pos, 4);
  });

  it('a quick restart on a slot that is still sounding fades out first (no click)', () => {
    const { ctx, made, player } = rig();
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const el = made[0];
    ctx.currentTime = 10;
    const slotGain = ctx.gains[0]; // the slot level (made first)
    slotGain.gain.events.length = 0;
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 10, offset: 0, gainDb: 0, fadeS: 0 });
    assert.deepEqual(slotGain.gain.events[0], ['ramp', 0, 10.03], 'ramps to silence, no step');
    assert.ok(!el.paused, 'the seek waits for the fade');
  });

  it('long fades to or from silence are equal-power; a level change stays linear (no overshoot)', () => {
    const { ctx, player } = rig();
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 2 });
    const g = ctx.gains[0].gain;
    const curves = [];
    g.setValueCurveAtTime = (c, t, d) => { curves.push({ c: Array.from(c), t, d }); g.value = c[c.length - 1]; };
    g.value = 10 ** (-3 / 20);
    player.run({ cmd: 'fade', slot: 'A', gainDb: 0, fadeS: 1, at: 0 });
    assert.equal(curves.length, 0, '−3 → 0 dB is a linear ramp');
    player.run({ cmd: 'stop', slot: 'A', fadeS: 1.5, at: 0 });
    assert.equal(curves.length, 1);
    const c = curves[0].c;
    assert.ok(Math.abs(c[0] - 1) < 1e-6 && Math.abs(c.at(-1)) < 1e-6);
    assert.ok(Math.abs(c[Math.round((c.length - 1) / 2)] - Math.SQRT1_2) < 0.03, 'half power at the midpoint');
    assert.ok(c.every((v) => v <= 1 + 1e-6));
  });

  it('does not reload an element that is still fading out; it preloads once paused', async () => {
    const { ctx, made, player } = rig();
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const el = made[0];
    player.run({ cmd: 'stop', slot: 'A', fadeS: 0.01, at: 0 });
    player.run({ cmd: 'preload', slot: 'A', id: 't' });
    assert.equal(el.loads, 0);
    assert.equal(el.src, '/s.ogg', 'still the old song while it fades');
    ctx.currentTime = 1;
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(el.paused);
    assert.equal(el.loads, 1, 'preloaded after the fade');
  });
});

// --- ambience ----------------------------------------------------------------------------------------------

describe('ambience: missing files and cross-fades', () => {
  function core(files) {
    const loops = [];
    const plays = [];
    const hasCalls = [];
    return {
      loops, plays, hasCalls,
      core: { ctx: {}, mixer: { modifier() {} }, play: (t) => plays.push(t),
        has: (t) => { hasCalls.push(t); return files.has(t); },
        loop: (trigger) => {
          const h = { trigger, swaps: [], gains: [], setGain(db, tc) { h.gains.push([db, tc]); }, swap(t, f) { h.swaps.push([t, f]); h.trigger = t; },
            stop() { h.stopped = true; }, setPosition() {} };
          loops.push(h);
          return h;
        } },
    };
  }
  const f = (sector, over = {}) => ({ view: { sector }, elapsed: 1, countdown: 0, camera: { position: { x: 0, y: 0, z: 0 } }, local: { kart: { s: 0 } }, ...over });

  it('starts nothing for a circuit with no files', () => {
    const c = core(new Set());
    const amb = createAmbienceSystem(c.core);
    amb.race({ track: { id: 'track09' } });
    for (let i = 0; i < 12; i++) amb.update(f(i));
    assert.equal(c.loops.length, 0);
  });

  it('keeps the current district bed where the next one has no file, and asks the index once per trigger', () => {
    const c = core(new Set(['amb.track09.district.rome', 'amb.track09.district.agra']));
    const amb = createAmbienceSystem(c.core);
    amb.race({ track: { id: 'track09' } });
    amb.update(f(0));
    const bed = c.loops[0];
    assert.equal(bed.trigger, 'amb.track09.district.rome');
    for (let i = 0; i < 30; i++) amb.update(f(2));   // petra: no file
    assert.equal(bed.swaps.length, 0, 'rome plays on');
    amb.update(f(4));                                // agra
    assert.deepEqual(bed.swaps, [['amb.track09.district.agra', 3]]);
    assert.equal(c.hasCalls.filter((t) => t === 'amb.track09.district.petra').length, 1);
  });

  it('a first bed that turns up mid-race fades in over the cross-fade', () => {
    const c = core(new Set(['amb.track09.district.agra']));
    const amb = createAmbienceSystem(c.core);
    amb.race({ track: { id: 'track09' } });
    amb.update(f(0));
    assert.equal(c.loops.length, 0);
    amb.update(f(4));
    assert.equal(c.loops[0].trigger, 'amb.track09.district.agra');
    assert.deepEqual(c.loops[0].gains, [[0, 1]]);
  });

  it('ignores a cancelled finish event', () => {
    const c = core(new Set());
    const amb = createAmbienceSystem(c.core);
    amb.race({ track: { id: 'track01' } });
    amb.events([{ type: 'finish', seat: 0, cancelled: true }], { localSeat: 0 });
    assert.equal(c.plays.length, 0);
    amb.events([{ type: 'finish', seat: 0 }], { localSeat: 0 });
    assert.deepEqual(c.plays, ['amb.crowd.finish']);
  });
});
