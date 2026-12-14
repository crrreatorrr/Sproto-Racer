// The audio facade never throws into the game and degrades to silence (docs/audio/SOUND_ARCHITECTURE.md §3.1):
// a context the browser refuses or closes, a subsystem that throws, a context the OS suspends, a tab
// that hides, a flood of events. happy-dom has no AudioContext, so these cases install a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudio } from '../src/audio/audio.js';
import { FakeAudioContext } from '../tests/audio-fake-context.js';

let audio, errors, fetches;
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const settle = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
// Waits for a timer-driven change (the 50 ms hide fade) without a fixed sleep: a loaded machine runs timers late.
const until = async (cond, ms = 2000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); };
const gesture = (type = 'pointerdown') => document.body.dispatchEvent(new Event(type, { bubbles: true }));

function fakeFx() {
  const calls = [];
  const rec = (name) => (...args) => { calls.push([name, ...args]); return name === 'tone' ? () => {} : undefined; };
  return { calls, attach: rec('attach'), unlock: rec('unlock'), mute: rec('mute'), tone: rec('tone'), setSynth: rec('setSynth') };
}

function fakeRace() {
  const kart = { s: 0, x: 0, y: 0, speed: 0, grounded: true, sliding: false, flying: false, yaw: 0, fall: null, finish: null };
  const actor = { id: 0, car: 'apex', isPlayer: true, kart, boost: { tier: 0, rev: 0, ignition: 0, skyTier: 0, skyCells: 0, feedback: '' }, finish: null };
  const state = { tick: 1, elapsed: 0, countdown: 0, done: false, laps: 3, mode: 'race', actors: [actor] };
  const runner = { localSeat: 0, get localActor() { return actor; }, world: { state, play: { objects: [] } }, previousKart: () => null };
  const track = { id: 'track01', sections: [{}, {}], length: 1000, sample: () => ({ position: { x: 0, y: 0, z: 0 } }) };
  const camera = { position: { x: 0, y: 2, z: 5 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
  return { setup: { runner, track, camera, models: null, mode: 'race', online: false }, view: { lap: 1, laps: 3, sector: 0, position: 1, racers: 6 } };
}

/** A subsystem factory that records what it is handed and can be told to throw. */
function recorder(log, { throwOn = new Set() } = {}) {
  return () => {
    const sys = {};
    for (const m of ['race', 'menu', 'overlay', 'events', 'update', 'result', 'story', 'dispose']) {
      sys[m] = (a) => {
        if (throwOn.has(m)) throw new Error('subsystem bug in ' + m);
        if (m === 'events') log.push(a.slice());
      };
    }
    return sys;
  };
}

beforeEach(() => {
  FakeAudioContext.reset();
  errors = [];
  fetches = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => { fetches.push(String(url)); return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }; }));
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  history.replaceState({}, '', '/');
});

afterEach(() => {
  audio?.dispose?.();
  audio = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('audio facade robustness', () => {
  it('a browser that refuses to make a context: silent, never throws, and stops asking after a few tries', async () => {
    let made = 0;
    class Refusing { constructor() { made++; throw new Error('NotAllowedError'); } }
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, AudioContext: Refusing });
    const { setup, view } = fakeRace();
    expect(() => {
      for (let i = 0; i < 20; i++) gesture(i % 2 ? 'keydown' : 'pointerdown');
      audio.race(setup);
      audio.update(1 / 60, { view });
      audio.tone('count');
    }).not.toThrow();
    expect(made).toBeLessThanOrEqual(6); // 3 tries × (with options, without)
    expect(audio.debug().ctxState).toBe('none');
    await settle();
    expect(fetches).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('a graph that fails half-way is torn down: the context is closed and nothing is rebuilt', async () => {
    class Broken extends FakeAudioContext {
      constructor(o) { const p = super(o); this.createDynamicsCompressor = () => { throw new Error('no compressor'); }; return p; }
    }
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, AudioContext: Broken });
    expect(() => { gesture(); gesture('keydown'); gesture('touchend'); audio.unlock(); }).not.toThrow();
    expect(FakeAudioContext.instances.length).toBe(1);
    expect(FakeAudioContext.instances[0].state).toBe('closed');
    const { setup, view } = fakeRace();
    expect(() => { audio.race(setup); audio.update(1 / 60, { view }); audio.setMuted(true); audio.setMuted(false); }).not.toThrow();
    await settle();
    expect(fetches).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('a subsystem that throws every frame never reaches the game, and the others keep running', async () => {
    const seen = [];
    audio = createAudio({
      fx: fakeFx(), storage: memoryStorage(), muted: false,
      factories: {
        engines: recorder([], { throwOn: new Set(['update', 'events', 'race', 'overlay']) }),
        wind: () => { throw new Error('factory bug'); },
        ambience: recorder(seen),
      },
    });
    gesture();
    const { setup, view } = fakeRace();
    audio.race(setup);
    expect(() => {
      for (let i = 0; i < 30; i++) {
        audio.events([{ type: 'tone', name: 'count', tick: i, seat: 0 }]);
        audio.update(1 / 60, { view });
      }
      audio.overlay({ modal: 'pause' });
    }).not.toThrow();
    expect(seen.length).toBe(30);
    expect(seen.every((list) => list.length === 1)).toBe(true);
    expect(errors).toEqual([]);
    const warned = console.warn.mock.calls.map((c) => String(c[0]));
    expect(warned.filter((w) => w.includes('engines.update')).length).toBeLessThanOrEqual(1); // logged once, not per frame
  });

  it('a context the browser closes goes silent: no work per frame, no resume on gestures', async () => {
    const seen = [];
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, factories: { ambience: recorder(seen) } });
    gesture();
    await settle();
    const ctx = FakeAudioContext.instances[0];
    const { setup, view } = fakeRace();
    audio.race(setup);
    audio.update(1 / 60, { view });
    const before = seen.length;
    ctx.setState('closed');
    const resumes = ctx.resumeCalls ?? 0;
    expect(() => {
      for (let i = 0; i < 10; i++) { gesture(); audio.events([{ type: 'pickup', seat: 0, tick: i }]); audio.update(1 / 60, { view }); }
    }).not.toThrow();
    expect(seen.length).toBe(before);
    expect(ctx.resumeCalls ?? 0).toBe(resumes);
    expect(FakeAudioContext.instances.length).toBe(1);
    expect(errors).toEqual([]);
  });

  it('cues held while the context is still starting are capped and only recent ones play', async () => {
    const fx = fakeFx();
    audio = createAudio({ fx, storage: memoryStorage(), muted: false });
    let release;
    const resume = FakeAudioContext.prototype.resume;
    vi.spyOn(FakeAudioContext.prototype, 'resume').mockImplementation(function () {
      return new Promise((r) => { release = () => { resume.call(this); r(); }; });
    });
    audio.unlock();
    for (let i = 0; i < 200; i++) audio.tone('click');
    release();
    await settle();
    const tones = fx.calls.filter((c) => c[0] === 'tone');
    expect(tones.length).toBeGreaterThan(0);
    expect(tones.length).toBeLessThanOrEqual(16);
  });

  it('an OS suspension we did not ask for resumes on the next gesture; a hidden tab suspends through visibilitychange', async () => {
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false });
    gesture();
    await settle();
    const ctx = FakeAudioContext.instances[0];
    expect(ctx.state).toBe('running');
    ctx.setState('suspended');
    gesture('keydown');
    expect(ctx.state).toBe('running');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await until(() => ctx.state === 'suspended');
    expect(ctx.state).toBe('suspended');
    gesture();                     // a gesture while hidden does not wake it
    expect(ctx.state).toBe('suspended');
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctx.state).toBe('running');
  });

  it('the pause menu pauses the race mix; leaving it restores it', async () => {
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false });
    gesture();
    const { setup } = fakeRace();
    audio.race(setup);
    audio.overlay({ screen: 'game', modal: 'pause' });
    expect(audio.debug().modifiers).toContain('paused');
    expect(audio.debug().overlay.paused).toBe(true);
    audio.overlay({ modal: '' });
    expect(audio.debug().modifiers).not.toContain('paused');
  });

  it('a flood of events keeps the finish and cancels, and drops the least important first', async () => {
    const seen = [];
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, factories: { ambience: recorder(seen) } });
    gesture();
    const { setup, view } = fakeRace();
    audio.race(setup);
    const finish = { type: 'finish', seat: 0, tick: 1 };
    const cancel = { type: 'cancel', event: {} };
    audio.events([finish, cancel]);
    for (let i = 0; i < 300; i++) audio.cue({ phase: 'use', type: 'ball', seat: 1 });
    audio.events([{ type: 'tone', name: 'go', tick: 2, seat: 0 }]);
    audio.update(1 / 60, { view });
    const list = seen.at(-1);
    expect(list.length).toBe(128);
    expect(list).toContain(finish);
    expect(list).toContain(cancel);
    expect(list.some((e) => e.type === 'tone')).toBe(true);
    // Handed once: the next frame starts empty.
    audio.update(1 / 60, { view });
    expect(seen.at(-1)).toEqual([]);
  });

  it('dispose survives a subsystem whose dispose throws, removes its listeners and closes the context', async () => {
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, factories: { ambience: recorder([], { throwOn: new Set(['dispose']) }) } });
    gesture();
    const ctx = FakeAudioContext.instances[0];
    expect(() => audio.dispose()).not.toThrow();
    expect(ctx.state).toBe('closed');
    gesture();
    expect(FakeAudioContext.instances.length).toBe(1);
    expect(() => { audio.update(1 / 60, {}); audio.tone('go'); audio.unlock(); }).not.toThrow();
  });

  it('tab hidden (§9): fades out over 50 ms, then suspends; back: resumes and fades in over 150 ms', async () => {
    const seen = [];
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, factories: { music: (core) => ({ overlay: (o) => seen.push(o.hidden) }) } });
    gesture();
    await settle();
    const ctx = FakeAudioContext.instances[0];
    const fade = ctx.nodes.find((n) => n.kind === 'Gain' && n.outputs.has(ctx.destination));
    expect(fade, 'one fade node feeds the destination').toBeTruthy();
    expect(ctx.nodes.filter((n) => n.outputs.has(ctx.destination)).length).toBe(1);
    ctx.currentTime = 10;
    audio.overlay({ hidden: true });
    expect(fade.gain.events.at(-1)).toEqual(['linear', 0, 10.05]);
    expect(ctx.state).toBe('running');
    expect(seen.at(-1)).toBe(false);              // the streams keep playing under the fade
    audio.overlay({ hidden: true });              // main.js repeats itself: no restart of the fade
    expect(fade.gain.events.filter((e) => e[0] === 'linear').length).toBe(1);
    await until(() => ctx.state === 'suspended');
    expect(ctx.state).toBe('suspended');
    expect(seen.at(-1)).toBe(true);
    audio.overlay({ hidden: false });
    expect(ctx.state).toBe('running');
    expect(fade.gain.events.at(-1)).toEqual(['linear', 1, 10.15]);
    expect(seen.at(-1)).toBe(false);
    // Hidden and back inside the fade: never suspended.
    audio.overlay({ hidden: true });
    audio.overlay({ hidden: false });
    await new Promise((r) => setTimeout(r, 80));
    expect(ctx.state).toBe('running');
  });

  describe('gamepad-only players (§9)', () => {
    function padRig({ muted = false } = {}) {
      const pad = { connected: true, buttons: [{ pressed: false, value: 0 }, { pressed: false, value: 0 }] };
      const navigator = { getGamepads: () => [null, pad] };
      const frames = [];
      const requestFrame = (fn) => frames.push(fn);
      const run = (n = 1) => { for (let i = 0; i < n && frames.length; i++) frames.shift()(); };
      audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted, navigator, requestFrame });
      return { pad, frames, run, hint: () => document.querySelector('.audio-unlock-hint') };
    }

    it('shows a quiet hint while a pad is connected and sound is locked, and a button press unlocks', async () => {
      const { pad, run, hint } = padRig();
      run();
      expect(hint()?.textContent).toMatch(/press any button/i);
      expect(FakeAudioContext.instances.length).toBe(0);
      pad.buttons[1].pressed = true;
      run();
      expect(FakeAudioContext.instances.length).toBe(1);
      await settle();
      expect(FakeAudioContext.instances[0].state).toBe('running');
      run(3);
      expect(hint()).toBeNull();
    });

    it('keeps the hint and retries on the next press when the browser refuses to start the context', async () => {
      const { pad, run, hint, frames } = padRig();
      vi.spyOn(FakeAudioContext.prototype, 'resume').mockImplementation(function () { this.resumeCalls = (this.resumeCalls ?? 0) + 1; return Promise.reject(new Error('NotAllowedError')); });
      pad.buttons[0].pressed = true;
      run();
      await settle();
      const ctx = FakeAudioContext.instances[0];
      expect(ctx.state).toBe('suspended');
      run(5);                                     // held: no retry storm
      expect(ctx.resumeCalls).toBe(1);
      expect(hint()).not.toBeNull();
      expect(frames.length).toBe(1);              // still polling
      pad.buttons[0].pressed = false; run();
      pad.buttons[0].pressed = true; run();
      expect(ctx.resumeCalls).toBe(2);
      vi.restoreAllMocks();
      vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a));
      gesture('click');                           // a real activation
      await settle();
      expect(ctx.state).toBe('running');
      run(2);
      expect(hint()).toBeNull();
      expect(errors).toEqual([]);
    });

    it('no hint while muted, and none without a pad', async () => {
      const { run, hint } = padRig({ muted: true });
      run();
      expect(hint()).toBeNull();
      audio.dispose();
      audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, navigator: { getGamepads: () => [null, null] }, requestFrame: (fn) => fn() });
      expect(document.querySelector('.audio-unlock-hint')).toBeNull();
    });
  });

  it('?audiolog=1 keeps {t, from, to, reason} entries in window.__audioLog, also for the director', async () => {
    delete window.__audioLog;
    let core;
    audio = createAudio({ fx: fakeFx(), storage: memoryStorage(), muted: false, audiolog: true, factories: { music: (c) => { core = c; return {}; } } });
    gesture();
    await settle();
    core.audiolog('menu', 'race', 'race start');
    const log = window.__audioLog;
    expect(log.some((e) => e.from === 'ctx:none' && e.to === 'ctx:suspended')).toBe(true);
    expect(log.some((e) => e.to === 'ctx:running' && /gesture/.test(e.reason))).toBe(true);
    expect(log.at(-1)).toMatchObject({ from: 'menu', to: 'race', reason: 'race start' });
    for (const e of log) expect(Object.keys(e).sort()).toEqual(['from', 'reason', 't', 'to']);
    delete window.__audioLog;
  });
});
