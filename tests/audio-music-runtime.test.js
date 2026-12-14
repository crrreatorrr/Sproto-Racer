// The music and ambience runtime on a fake AudioContext: commands reach the player, mixer and voices, the battle
// seat is written to the frame, and nothing is fetched while muted.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMusicSystem } from '../src/audio/music.js';
import { createMusicPlayer } from '../src/audio/music-player.js';
import { createAmbienceSystem } from '../src/audio/ambience.js';
import { CIRCUITS, createTrackCore } from '../src/sim/track-core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const byId = new Map(manifest.sounds.map((s) => [s.id, s]));

function param(v = 0) {
  return { value: v, events: [], setValueAtTime(x) { this.value = x; }, linearRampToValueAtTime(x, t) { this.events.push(['ramp', x, t]); this.value = x; },
    cancelScheduledValues() {}, cancelAndHoldAtTime() {}, setTargetAtTime(x) { this.value = x; } };
}
const node = () => ({ connect() {}, disconnect() {} });
function fakeCtx() {
  const ctx = {
    currentTime: 0, state: 'running', sources: [],
    createGain: () => ({ ...node(), gain: param(1) }),
    createMediaElementSource: () => node(),
    createBufferSource() {
      const s = { ...node(), buffer: null, loop: false, playbackRate: param(1), started: null, start(t, off) { s.started = { t, off }; }, stop() { s.stopped = true; } };
      ctx.sources.push(s);
      return s;
    },
  };
  return ctx;
}
const elements = [];
class FakeAudio {
  constructor() { this.src = ''; this.currentTime = 0; this.playbackRate = 1; this.paused = true; this.duration = NaN; this.plays = 0; elements.push(this); }
  play() { this.paused = false; this.plays++; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  addEventListener(type, fn) { (this.listeners ??= {})[type] = fn; }
  fire(type) { this.listeners?.[type]?.(); }
  getAttribute(n) { return n === 'src' ? this.src || null : null; }
  removeAttribute() { this.src = ''; }
}
globalThis.Audio = FakeAudio;

function fakeCore({ muted = false } = {}) {
  const ctx = fakeCtx();
  const calls = { play: [], urls: [], filter: [], presence: [], modifier: [], duck: [], loops: [] };
  const layerBuffer = { duration: 32 * 1.6 };
  const core = {
    ctx, muted,
    now: () => ctx.currentTime,
    manifest: { byId, assetFiles: new Set() },
    mixer: {
      shouldRun: !muted,
      input: () => node(),
      musicFilter: (hz, tc) => calls.filter.push([hz, tc]),
      musicPresence: (on, f) => calls.presence.push([on, f]),
      modifier: (n, on) => calls.modifier.push([n, on]),
      duck: (id, levels, env) => calls.duck.push([id, levels, env]),
    },
    loader: { buffer: (id) => (id === 'mus_layer_final_lap_perc' ? layerBuffer : null), status: () => 'ready', want() {} },
    urls: (id) => { calls.urls.push(id); return core.muted ? [] : ['/audio/' + id + '.ogg']; },
    play: (trigger, opts) => { calls.play.push([trigger, opts]); return null; },
    has: () => true,
    loop: (trigger, opts) => {
      const h = { trigger, opts, swaps: [], gains: [], stopped: false, positions: 0,
        setGain(db, tc) { h.gains.push([db, tc]); }, swap(t, f) { h.swaps.push([t, f]); h.trigger = t; }, stop() { h.stopped = true; },
        setPosition() { h.positions++; }, setRate() {}, setFilter() {} };
      calls.loops.push(h);
      return h;
    },
    log() {},
  };
  return { core, ctx, calls };
}

const track01 = createTrackCore(CIRCUITS.find((c) => c.id === 'track01'));
function raceFrame(ctx, over = {}) {
  const local = { id: 0, finish: null, kart: { s: 500, flying: false } };
  return { dt: 1 / 60, now: ctx.currentTime, countdown: 0, done: false, mode: 'race', online: false, localSeat: 0, elapsed: 10,
    actors: [local, { id: 1, finish: null, kart: { s: 506 } }, { id: 2, finish: null, kart: { s: 900 } }],
    local, view: { lap: 1, laps: 3, position: 2, sector: 0 }, finalLap: false, lastSector: false, battleSeat: -1,
    camera: { position: { x: 0, y: 0, z: 0 } }, track: track01, ...over };
}

const systems = [];
after(() => { for (const s of systems) s.dispose?.(); });

describe('music runtime', () => {
  it('is inert without a context', () => {
    assert.deepEqual(createMusicSystem(null), {});
    assert.deepEqual(createMusicSystem({ ctx: null }), {});
  });

  it('streams the menu theme, then the circuit song, and runs the final lap and finish', () => {
    elements.length = 0;
    const { core, ctx, calls } = fakeCore();
    const sys = createMusicSystem(core);
    systems.push(sys);
    sys.overlay({ screen: 'lobby' });
    sys.menu();
    assert.equal(sys.state, 'menu');
    assert.equal(elements.length, 2, 'both slots made (and primed) in the gesture');
    const menuEl = elements.find((e) => /mus_menu_paddock/.test(e.src));
    assert.ok(menuEl && !menuEl.paused);

    ctx.currentTime = 5;
    sys.race({ track: { id: 'track01', sections: track01.sections, length: track01.length }, mode: 'race', runner: { phase: 'countdown', localSeat: 0 } });
    const songEl = elements.find((e) => /mus_song_green_light_shuffle/.test(e.src));
    assert.ok(songEl && songEl !== menuEl, 'the idle slot preloads the song');

    ctx.currentTime = 6;
    sys.update(raceFrame(ctx, { countdown: 3 }));
    assert.equal(sys.state, 'countdown');
    assert.deepEqual(calls.filter.at(-1), [1200, 0]);
    // Started at the pre-roll offset (GO on a downbeat).
    assert.ok(Math.abs(songEl.currentTime - 0.1169) < 1e-3, `currentTime ${songEl.currentTime}`);
    assert.equal(songEl.paused, false);

    ctx.currentTime = 9;
    sys.update(raceFrame(ctx, { countdown: 0 }));
    assert.equal(sys.state, 'race');

    // A rival 6 m behind for 1.5 s in P2: the battle seat is written to the frame.
    let f;
    for (let i = 0; i < 100; i++) { ctx.currentTime += 1 / 60; f = raceFrame(ctx); sys.update(f); }
    assert.equal(f.battleSeat, 1);
    assert.ok(calls.modifier.some(([n, on]) => n === 'battle' && on));

    // Final lap: the stinger is played by trigger at the edge, the layer starts on a bar line later.
    ctx.currentTime = 40;
    sys.update(raceFrame(ctx, { finalLap: true, view: { lap: 3, laps: 3, position: 2, sector: 3 } }));
    assert.equal(sys.state, 'final_lap');
    const sting = calls.play.find(([t]) => t === 'race.lap.final');
    assert.equal(sting[1].when, 40);
    const layer = ctx.sources.at(-1);
    assert.ok(layer.started.t > 40.1 - 1e-9, 'layer on the first bar line ≥ .1 s later (AUDIO_SPEC §9)');
    assert.ok(Math.abs(layer.playbackRate.value - (154 / 150) * 1.03) < 1e-9);
    assert.ok(calls.duck.some(([id, levels]) => id === 'final_sting' && levels.music === -8));

    // Finish (offline: the local finish is set) → finish gap duck and the finish hit.
    ctx.currentTime = 80;
    const fin = raceFrame(ctx, { finalLap: true });
    fin.local.finish = 79.9;
    sys.update(fin);
    assert.equal(sys.state, 'finish_hold');
    assert.ok(calls.duck.some(([id]) => id === 'finish_gap'));
    assert.ok(calls.play.some(([t, o]) => t === 'race.finish.cross' && Math.abs(o.when - 80.15) < 1e-9));
    assert.ok(layer.stopped);

    sys.result({ place: 1, racers: 6, mode: 'race' });
    assert.equal(sys.state, 'finish_win');
    assert.ok(calls.play.some(([t]) => t === 'race.results.win'));
    sys.dispose();
  });

  it('fetches nothing while muted, and starts where the schedule is on unmute', () => {
    elements.length = 0;
    const { core, ctx, calls } = fakeCore({ muted: true });
    const sys = createMusicSystem(core);
    systems.push(sys);
    sys.overlay({ screen: 'lobby', muted: true });
    sys.menu();
    sys.race({ track: { id: 'track02' }, mode: 'race', runner: { phase: 'countdown', localSeat: 0 } });
    sys.update(raceFrame(ctx, { countdown: 3 }));
    const preRoll = 2 * 1.6 - 3 + 1; // track02 is 150 BPM: offset .2, then 1 s of (silent) schedule
    assert.equal(sys.state, 'countdown');
    assert.equal(elements.length, 0, 'no <audio> made');
    assert.equal(calls.urls.length, 0, 'no URL asked for');

    core.muted = false;
    core.mixer.shouldRun = true;
    ctx.currentTime = 1;
    sys.overlay({ screen: 'game', muted: false });
    const el = elements.find((e) => /mus_song_black_ice_relay/.test(e.src));
    assert.ok(el && !el.paused);
    assert.ok(Math.abs(el.currentTime - preRoll) < 1e-3, 'starts where the schedule says');
    sys.dispose();
  });

  it('turns offline pause into the paused modifier and online menus into onlineMenu', () => {
    const { core, calls } = fakeCore();
    const sys = createMusicSystem(core);
    systems.push(sys);
    sys.overlay({ screen: 'game', paused: true });
    assert.deepEqual(calls.modifier.at(-1), ['paused', true]);
    sys.overlay({ screen: 'game', paused: false, onlineMenu: true });
    assert.deepEqual(calls.modifier.slice(-2), [['paused', false], ['onlineMenu', true]]);
    sys.dispose();
  });
});

describe('ambience runtime', () => {
  it('fades the bed in, swaps Seven Wonders districts and drives the flight modifier', () => {
    const { core, ctx, calls } = fakeCore();
    const amb = createAmbienceSystem(core);
    systems.push(amb);
    const t09 = createTrackCore(CIRCUITS.find((c) => c.id === 'track09'));
    amb.race({ track: { id: 'track09', sections: t09.sections, length: t09.length, sampleInto: t09.sampleInto } });
    amb.update(raceFrame(ctx, { countdown: 3, view: { sector: 0 } }));
    const bed = calls.loops.find((h) => h.trigger.startsWith('amb.track09'));
    assert.equal(bed.trigger, 'amb.track09.district.rome');
    assert.deepEqual(bed.gains[0], [0, 0.6]);
    amb.update(raceFrame(ctx, { view: { sector: 1 } }));
    assert.equal(bed.swaps.length, 0, 'same district');
    amb.update(raceFrame(ctx, { view: { sector: 2 } }));
    assert.deepEqual(bed.swaps, [['amb.track09.district.petra', 3]]);
    const fly = raceFrame(ctx, { view: { sector: 2 } });
    fly.local.kart.flying = true;
    amb.update(fly);
    assert.deepEqual(calls.modifier.at(-1), ['flight', true]);
    amb.menu();
    assert.ok(bed.stopped);
    assert.deepEqual(calls.modifier.at(-1), ['flight', false]);
  });

  it('adds the grandstand crowd on 01–03 and roars at the local finish', () => {
    const { core, ctx, calls } = fakeCore();
    const amb = createAmbienceSystem(core);
    systems.push(amb);
    amb.race({ track: { id: 'track01', sections: track01.sections, length: track01.length, sampleInto: track01.sampleInto, hazards: track01.hazards } });
    amb.update(raceFrame(ctx, { countdown: 3 }));
    const crowd = calls.loops.find((h) => h.trigger === 'amb.crowd.grandstand');
    assert.ok(crowd && crowd.opts.preset === 'world');
    assert.ok(calls.loops.find((h) => h.trigger === 'amb.track01.drum'));
    const f = raceFrame(ctx);
    f.local.finish = 70;
    amb.update(f);
    amb.update(f);
    assert.equal(calls.play.filter(([t]) => t === 'amb.crowd.finish').length, 1);
  });
});

describe('music player: final-lap layer', () => {
  it('starts the layer on the bar line and re-syncs it when the song drifts', () => {
    const ctx = fakeCtx();
    const made = [];
    const player = createMusicPlayer({ ctx, songInput: node(), layerInput: node(), urls: () => ['/s.ogg'],
      buffer: () => ({ duration: 51.2 }), makeElement: () => { const e = new FakeAudio(); made.push(e); return e; } });
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    const bar = 1.6;
    player.run({ cmd: 'rate', slot: 'A', rate: 1.03, at: bar });
    player.run({ cmd: 'layer', id: 'L', slot: 'A', at: bar, offset: 0, rate: 1.03, gainDb: -3, fadeS: bar / 1.03, songBar: bar, layerBar: bar });
    const el = made.find((e) => e.src === '/s.ogg');
    el.fire('playing'); // in place at once: the start correction is done
    assert.equal(ctx.sources.length, 1);
    assert.deepEqual(ctx.sources[0].started, { t: bar, off: 0 });
    assert.equal(ctx.sources[0].loop, true);

    // The element at the lift (the rate switch re-anchors it; here 'playing' stands in for that timer).
    ctx.currentTime = bar;
    el.currentTime = bar;
    el.playbackRate = 1.03;
    el.fire('playing');
    // In step: no re-sync at the 8-bar check.
    const check = bar + (8 * bar) / 1.03;
    ctx.currentTime = check + 0.01;
    el.currentTime = bar + (ctx.currentTime - bar) * 1.03; // the element plays on in step
    player.tick();
    assert.equal(ctx.sources.length, 1);
    assert.ok(Math.abs(player.position('A').pos - (bar + (ctx.currentTime - bar) * 1.03)) < 1e-9);

    // After a stall the element plays on 100 ms ahead: at the next check the layer restarts on the next bar line.
    ctx.currentTime = check + (8 * bar) / 1.03 + 0.02;
    const truePos = bar + (ctx.currentTime - bar) * 1.03;
    el.currentTime = truePos + 0.1;
    el.playbackRate = 1.03;
    el.paused = false;
    el.fire('playing');
    player.tick();
    assert.equal(ctx.sources.length, 2, 're-synced');
    const fresh = ctx.sources[1];
    const pos = truePos + 0.1;
    const nextLine = Math.ceil(pos / bar) * bar;
    assert.ok(Math.abs(fresh.started.t - (ctx.currentTime + (nextLine - pos) / 1.03)) < 1e-6, 'on the next song bar line');
    assert.ok(Math.abs((fresh.started.off / bar) - Math.round(fresh.started.off / bar)) < 1e-9, 'from a layer bar line');
    assert.ok(ctx.sources[0].stopped, 'the old voice cross-fades out');
    player.dispose();
  });

  it('holds the layer while blocked and brings it back bar-aligned', () => {
    const ctx = fakeCtx();
    const player = createMusicPlayer({ ctx, songInput: node(), layerInput: node(), urls: () => ['/s.ogg'],
      buffer: () => ({ duration: 51.2 }), makeElement: () => new FakeAudio() });
    player.setBlocked(false);
    player.run({ cmd: 'stream', slot: 'A', id: 's', at: 0, offset: 0, gainDb: 0, fadeS: 0 });
    player.run({ cmd: 'layer', id: 'L', slot: 'A', at: 1.6, offset: 0, rate: 1, gainDb: -3, fadeS: 1.6, songBar: 1.6, layerBar: 1.6 });
    ctx.currentTime = 5;
    player.setBlocked(true);
    assert.ok(ctx.sources[0].stopped);
    player.setBlocked(false);
    player.tick();
    const back = ctx.sources[1];
    assert.ok(Math.abs(back.started.t - 6.4) < 1e-9, 'next bar line after 5 s');
    assert.ok(Math.abs(back.started.off - 3 * 1.6) < 1e-9, 'three bars into the layer');
    player.dispose();
  });
});
