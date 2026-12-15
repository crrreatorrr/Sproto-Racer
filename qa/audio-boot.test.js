// The audio facade's loading rules (docs/audio/SOUND_ARCHITECTURE.md §0, §3.1, §17):
// nothing is made or fetched before a gesture, nothing is fetched while muted, only files in the
// generated asset index are ever requested, and with no Web Audio every method is a harmless no-op.
// happy-dom has no AudioContext, so these cases install a recording stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import manifest from '../src/audio/sound_manifest.json';
import assetIndex from '../src/audio/asset-index.json';
import { createAudio } from '../src/audio/audio.js';
import { FakeAudioContext } from '../tests/audio-fake-context.js';

const BASE = import.meta.env.BASE_URL ?? '/';
const indexedUrls = new Set(Object.values(assetIndex).flat().map((f) => BASE + f));
const scopeUrls = (...scopes) => new Set(manifest.sounds
  .filter((s) => [s.scope].flat().some((x) => scopes.includes(x)))
  .flatMap((s) => assetIndex[s.id] ?? []).map((f) => BASE + f));

let fetches, media, audio, errors;
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

function fakeFx() {
  const calls = [];
  const rec = (name) => (...args) => { calls.push([name, ...args]); return name === 'tone' ? () => calls.push(['cancel', ...args]) : undefined; };
  return { calls, attach: rec('attach'), unlock: rec('unlock'), mute: rec('mute'), tone: rec('tone'), setSynth: rec('setSynth'),
    pause: rec('pause'), reset: rec('reset'), update: rec('update'), setTrack: rec('setTrack') };
}

function gesture(type = 'pointerdown') {
  document.body.dispatchEvent(new Event(type, { bubbles: true }));
}
// Waits for a timer-driven change (the 50 ms hide fade) without a fixed sleep: a loaded machine runs timers late.
const until = async (cond, ms = 2000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); };
const settle = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

function fakeRace() {
  const kart = { s: 0, x: 0, y: 0, speed: 0, grounded: true, sliding: false, flying: false, yaw: 0, fall: null, finish: null };
  const actor = { id: 'p0', car: 'apex', isPlayer: true, kart, boost: { tier: 0, rev: 0, revThrottle: 0, ignition: 0, skyTier: 0, skyCells: 0, feedback: '' }, finish: null };
  const state = { tick: 1, elapsed: 0, countdown: 3, done: false, laps: 3, lap: 1, sector: 0, mode: 'race', actors: [actor], events: [] };
  const runner = { kind: 'local', localSeat: 0, get localActor() { return actor; }, phase: 'countdown', world: { state, track: null, play: { objects: [] } },
    previousKart: () => ({ ...kart }), drainEvents: () => [] };
  const track = { id: 'track01', sections: Array.from({ length: 12 }, () => ({})), length: 1000,
    sample: () => ({ position: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 }, right: { x: 1, y: 0, z: 0 } }) };
  const camera = { position: { x: 0, y: 2, z: 5 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
  const view = { lap: 1, laps: 3, sector: 0, position: 1, racers: 6, split: null };
  return { runner, track, camera, models: { p0: { position: { x: 0, y: 0, z: 0 } } }, view, state, actor };
}

beforeEach(() => {
  FakeAudioContext.reset();
  fetches = [];
  media = [];
  errors = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    fetches.push(String(url?.url ?? url));
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) };
  }));
  vi.stubGlobal('AudioContext', FakeAudioContext);
  // Media elements fetch too: record every src a stream is given.
  const proto = globalThis.HTMLMediaElement?.prototype;
  if (proto && !proto.__audioBootWrapped) {
    proto.__audioBootWrapped = true;
    const desc = Object.getOwnPropertyDescriptor(proto, 'src');
    Object.defineProperty(proto, 'src', {
      configurable: true,
      get() { return desc?.get ? desc.get.call(this) : this.__src ?? ''; },
      set(v) { media.push(String(v)); if (desc?.set) desc.set.call(this, v); else this.__src = v; },
    });
    const setAttribute = proto.setAttribute;
    proto.setAttribute = function (name, value) { if (String(name).toLowerCase() === 'src') media.push(String(value)); return setAttribute.call(this, name, value); };
  }
  vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a); });
  history.replaceState({}, '', '/');
});

afterEach(() => {
  audio?.dispose?.();
  audio = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The spy above pushes into whichever `media` array is current.
const mediaSrcs = () => media;

describe('audio boot', () => {
  it('(a) makes no context, no element source and no request before a gesture', async () => {
    const fx = fakeFx();
    audio = createAudio({ fx, storage: memoryStorage(), muted: false });
    audio.setMuted(false);
    audio.overlay({ screen: 'lobby', modal: '', hidden: false, feedback: false, online: false });
    audio.menu();
    audio.tone('click');
    audio.story('c3');
    const r = fakeRace();
    audio.race({ runner: r.runner, track: r.track, models: r.models, camera: r.camera, mode: 'race', online: false });
    audio.update(1 / 60, { view: r.view, controls: null, radio: '' });
    audio.setVolume('music', .5);
    await settle();
    expect(FakeAudioContext.instances.length).toBe(0);
    expect(fetches).toEqual([]);
    expect(mediaSrcs()).toEqual([]);
    expect(audio.debug().ctxState).toBe('none');
  }, 60_000);

  it('(b) ?mute=1: a gesture makes the context but fetches nothing, until unmuted', async () => {
    history.replaceState({}, '', '/?mute=1');
    const fx = fakeFx();
    audio = createAudio({ fx, storage: memoryStorage() });
    gesture();
    gesture('keydown');
    const r = fakeRace();
    audio.race({ runner: r.runner, track: r.track, models: r.models, camera: r.camera, mode: 'race', online: false });
    for (let i = 0; i < 5; i++) audio.update(1 / 60, { view: r.view, controls: { throttle: 1 }, radio: '' });
    audio.tone('count');
    await settle();
    expect(FakeAudioContext.instances.length).toBe(1);
    expect(fetches).toEqual([]);
    expect(mediaSrcs()).toEqual([]);
    expect(FakeAudioContext.instances[0].state).not.toBe('running');
    expect(fx.calls.filter((c) => c[0] === 'tone')).toEqual([]);
    // Unmuting runs what was asked for while muted.
    audio.setMuted(false);
    await settle(30);
    expect(fetches.length).toBeGreaterThan(0);
    for (const url of fetches) expect(indexedUrls.has(url), url).toBe(true);
    // The player's engine family (apex → kart) is decoded before any other engine.
    expect(fetches.find((u) => /\/eng_/.test(u))).toMatch(/\/eng_kart_/);
  }, 60_000);

  it('(c) an unmuted gesture in the paddock fetches only indexed boot/menu files under BASE_URL', async () => {
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false });
    audio.overlay({ screen: 'lobby', modal: '', hidden: false, feedback: false, online: false });
    gesture();
    await settle(30);
    const allowed = scopeUrls('boot', 'menu');
    expect(fetches.length).toBeGreaterThan(0);
    for (const url of [...fetches, ...mediaSrcs()]) {
      expect(url.startsWith(BASE), url).toBe(true);
      expect(url.includes(manifest.basePath + manifest.basePath), url).toBe(false);
      expect(allowed.has(url.replace(/^https?:\/\/[^/]+/, '')), url).toBe(true);
    }
    expect(new Set(fetches).size).toBe(fetches.length);
    expect(FakeAudioContext.instances[0].state).toBe('running');
    expect(FakeAudioContext.instances[0].options).toEqual({ latencyHint: 'interactive' });
  }, 60_000);

  it('(d) sounds with no indexed file fetch nothing, log no error and fall back to the legacy tone', async () => {
    const fx = fakeFx();
    // Every sound with a legacy tone has a file since the 2026-12-15 generation turn, so this case
    // leaves two of them out of the index to stand for sounds that have no file.
    const noFile = ['ui_confirm', 'sfx_sky_mega'];   // the 'click' tone fires ui.confirm
    const partial = Object.fromEntries(Object.entries(assetIndex).filter(([id]) => !noFile.includes(id)));
    const partialUrls = new Set(Object.values(partial).flat().map((f) => BASE + f));
    audio = createAudio({ fx, storage: memoryStorage(), muted: false, assetIndex: partial });
    gesture();
    await settle(30);
    const before = fetches.length;
    for (const name of ['count', 'go', 'click', 'boost', 'bump', 'launch', 'cell', 'mega', 'tier', 'crash', 'final']) audio.tone(name, 1.1);
    const r = fakeRace();
    audio.race({ runner: r.runner, track: r.track, models: r.models, camera: r.camera, mode: 'race', online: false });
    audio.events([{ type: 'tone', name: 'count', tick: 1, seat: 0 }, { type: 'bump', tick: 1, seat: 0 }, { type: 'pickup', tick: 1, seat: 0 }]);
    audio.cue({ phase: 'use', type: 'rocket', seat: 0 });
    for (let i = 0; i < 10; i++) audio.update(1 / 60, { view: r.view, controls: { throttle: 1 }, radio: '' });
    await settle(30);
    expect(fetches.length).toBeGreaterThanOrEqual(before);
    for (const url of fetches) expect(partialUrls.has(url), `fetched unindexed ${url}`).toBe(true);
    expect(fetches.some((u) => /\/(ui_confirm|sfx_sky_mega)\./.test(u))).toBe(false);
    expect(errors).toEqual([]);
    const tones = fx.calls.filter((c) => c[0] === 'tone').map((c) => c[1]);
    // The two left-out sounds (ui_confirm, sfx_sky_mega) fall back to their tones.
    expect(tones).toContain('click');
    expect(tones).toContain('mega');
    expect(fx.calls.find((c) => c[0] === 'tone' && c[1] === 'cell')?.[2]).toBe(1.1);
    expect(fx.calls.some((c) => c[0] === 'attach')).toBe(true);
  }, 60_000);

  it('(e) with no AudioContext nothing is fetched and no method throws', async () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false });
    const r = fakeRace();
    const calls = () => {
      gesture(); gesture('keydown'); gesture('touchend');
      audio.unlock();
      audio.setMuted(true); audio.setMuted(false);
      audio.volumes(); audio.setVolume('master', .3); audio.setVolume('bogus', 2);
      audio.overlay({ screen: 'game', modal: 'pause', controller: false, hidden: true, feedback: true, online: false });
      audio.overlay({ hidden: false, feedback: false });
      audio.freeze();
      audio.menu();
      audio.race({ runner: r.runner, track: r.track, models: r.models, camera: r.camera, mode: 'race', online: false });
      audio.story('c9');
      audio.tone('count'); audio.tone('nonsense');
      audio.events([{ type: 'tone', name: 'go', tick: 2, seat: 0 }]);
      audio.cue({ phase: 'use', type: 'rocket', seat: 0 });
      audio.update(1 / 60, { view: r.view, controls: null, radio: '' });
      audio.result({ place: 1, racers: 6, mode: 'race', record: false, flashes: [] });
      audio.debug();
      audio.update(1 / 60, null);
      audio.events(null); audio.cue(null); audio.race(); audio.overlay();
    };
    expect(calls).not.toThrow();
    await settle();
    expect(fetches).toEqual([]);
    expect(mediaSrcs()).toEqual([]);
    expect(audio.debug().ctxState).toBe('none');
  }, 60_000);

  it('keeps the first countdown beep that arrives while the context is still resuming', async () => {
    const fx = fakeFx();
    audio = createAudio({ fx, storage: memoryStorage(), muted: false });
    // A context that takes a moment to start.
    const resume = FakeAudioContext.prototype.resume;
    let release;
    vi.spyOn(FakeAudioContext.prototype, 'resume').mockImplementation(function () {
      return new Promise((r) => { release = () => { resume.call(this); r(); }; });
    });
    audio.unlock();
    audio.tone('count');
    expect(fx.calls.filter((c) => c[0] === 'tone')).toEqual([]);
    release();
    await settle();
    expect(fx.calls.filter((c) => c[0] === 'tone').map((c) => c[1])).toEqual(['count']);
  }, 60_000);

  it('suspends when the tab hides or the feedback hold freezes, and resumes after', async () => {
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false });
    gesture();
    await settle();
    const ctx = FakeAudioContext.instances[0];
    expect(ctx.state).toBe('running');
    audio.overlay({ hidden: true });
    expect(ctx.state).toBe('running');           // §9: a 50 ms fade first
    await until(() => ctx.state === 'suspended');
    expect(ctx.state).toBe('suspended');
    audio.overlay({ hidden: false });
    expect(ctx.state).toBe('running');
    audio.freeze();
    expect(ctx.state).toBe('suspended');
    audio.overlay({ feedback: false });   // the hold has not taken effect yet: stay frozen
    expect(ctx.state).toBe('suspended');
    audio.overlay({ feedback: true });
    audio.overlay({ feedback: false });
    expect(ctx.state).toBe('running');
    // An interruption we did not cause resumes on the next gesture.
    ctx.setState('interrupted');
    gesture('touchend');
    expect(ctx.state).toBe('running');
    // Volumes persist.
    audio.setVolume('music', .4);
    expect(audio.volumes().music).toBe(.4);
  }, 60_000);
});
