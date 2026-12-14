import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { barSeconds, createMusicDirector, DIRECTOR_TRIGGERS, nextBarLine, preRollOffset, STINGERS } from '../src/audio/music-director.js';
import { FINAL_LAP_LAYER, MENU_SONG, songIdFor } from '../src/race-music.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const byId = new Map(manifest.sounds.map((s) => [s.id, s]));
const byTrigger = new Map(manifest.sounds.flatMap((s) => s.triggers.map((t) => [t, s])));
const SONG = songIdFor('track01'); // green-light-shuffle, 154 BPM
const BAR = (4 * 60) / 154;

function meta(id) {
  const e = byId.get(id);
  if (!e) return null;
  return { bpm: e.bpm, beatsPerBar: e.beatsPerBar, bars: e.bars, kind: e.kind, durationS: e.source?.settings?.duration_seconds };
}

/** A director on a fake clock, with a fake song position per slot. */
function rig() {
  const clock = { now: 0 };
  const pos = {};
  const d = createMusicDirector({ meta, position: (slot) => pos[slot] ?? null });
  const log = [];
  const run = (fn) => { fn(); const out = d.drain(); log.push(...out); return out; };
  return { d, clock, pos, log, run };
}
const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
const find = (cmds, cmd, extra = {}) => cmds.find((c) => c.cmd === cmd && Object.entries(extra).every(([k, v]) => c[k] === v));

describe('music director: helpers', () => {
  it('computes bars, the countdown pre-roll and the next bar line', () => {
    assert.ok(near(barSeconds(meta(SONG)), 1.5584));
    assert.ok(near(preRollOffset(3, BAR), 0.1169));
    assert.equal(preRollOffset(0, BAR), 0);
    assert.equal(preRollOffset(2 * BAR, BAR), 0);
    const { at, line } = nextBarLine(100, 10.0, 1, BAR, 0.5);
    assert.ok(near(line, 7 * BAR));
    assert.ok(near(at, 100.909));
    // Faster song: the same musical distance takes less real time.
    assert.ok(near(nextBarLine(0, 10.0, 1.03, BAR, 0.5).at, (7 * BAR - 10) / 1.03));
  });

  it('only emits stingers and triggers the manifest knows', () => {
    for (const s of Object.values(STINGERS)) {
      assert.equal(byTrigger.get(s.trigger)?.id, s.id, s.trigger);
      assert.equal(byId.get(s.id).kind, 'stinger');
    }
    for (const t of DIRECTOR_TRIGGERS) assert.ok(byTrigger.has(t), t);
    assert.ok(byId.has(MENU_SONG) && byId.has(FINAL_LAP_LAYER));
  });
});

describe('music director: a quick race', () => {
  it('goes menu → loading → countdown → race → final lap → finish → results → menu', () => {
    const { d, pos, run } = rig();

    // silent → menu: the menu theme fades in over 2 s.
    let out = run(() => d.menu(0));
    assert.equal(d.state, 'menu');
    const menuStream = find(out, 'stream', { id: MENU_SONG });
    assert.ok(menuStream && menuStream.fadeS === 2 && menuStream.offset === 0 && menuStream.gainDb === 0);
    const menuSlot = menuStream.slot;

    // menu → loading: the menu fades out over 1 s and the idle slot preloads the circuit song.
    out = run(() => d.race({ trackId: 'track01', songId: SONG, laps: 3, mode: 'race' }, 10));
    assert.equal(d.state, 'loading');
    assert.deepEqual(find(out, 'stop'), { cmd: 'stop', slot: menuSlot, fadeS: 1, at: 10 });
    const preload = find(out, 'preload');
    assert.equal(preload.id, SONG);
    assert.notEqual(preload.slot, menuSlot);
    const songSlot = preload.slot;

    // Nothing starts until the first frame.
    assert.equal(run(() => d.frame({ now: 10.5, countdown: 3, waiting: true })).length, 0);

    // loading → countdown with C = 3: the song starts so GO lands on a downbeat, muffled at −14 dB.
    out = run(() => d.frame({ now: 11, countdown: 3 }));
    assert.equal(d.state, 'countdown');
    const stream = find(out, 'stream', { id: SONG });
    assert.equal(stream.slot, songSlot);
    assert.equal(stream.at, 11);
    assert.ok(near(stream.offset, 0.1169), `offset ${stream.offset}`);
    assert.equal(stream.gainDb, -14);
    assert.equal(stream.fadeS, 0.8);
    assert.equal(find(out, 'filter').hz, 1200);
    // GO is on a bar line: offset + C is a whole number of bars.
    assert.ok(near(((stream.offset + 3) / BAR) % 1, 0) || near(((stream.offset + 3) / BAR) % 1, 1));

    // countdown ticking: nothing new.
    assert.equal(run(() => d.frame({ now: 12, countdown: 2 })).length, 0);

    // countdown → race at GO: lowpass opens (τ .12) and the song comes up to 0 dB over .6 s.
    out = run(() => d.frame({ now: 14, countdown: 0 }));
    assert.equal(d.state, 'race');
    assert.deepEqual(find(out, 'filter'), { cmd: 'filter', hz: 20000, tcS: 0.12 });
    assert.deepEqual(find(out, 'fade'), { cmd: 'fade', slot: songSlot, gainDb: 0, fadeS: 0.6, at: 14 });

    // race → final_lap at song position 10.0: stinger and duck now, lift and layer on bar line 10.909 (≥ .1 s ahead).
    pos[songSlot] = { pos: 10.0, rate: 1 };
    const t0 = 100;
    out = run(() => d.frame({ now: t0, countdown: 0, finalLap: true }));
    assert.equal(d.state, 'final_lap');
    const sting = find(out, 'stinger');
    assert.deepEqual(sting, { cmd: 'stinger', id: 'stg_final_lap', trigger: 'race.lap.final', at: t0 });
    const duck = find(out, 'duck', { id: 'final_sting' });
    assert.deepEqual(duck.levels, { music: -8 });
    assert.equal(duck.attack, 0.05);
    assert.equal(duck.hold, 4); // stg_final_lap is 4 s
    assert.equal(duck.release, 0.5); // AUDIO_SPEC §9 stinger duck
    const rate = find(out, 'rate');
    assert.equal(rate.slot, songSlot);
    assert.equal(rate.rate, 1.03);
    assert.ok(near(rate.at, t0 + 0.909), `rate at ${rate.at}`);
    const layer = find(out, 'layer');
    assert.equal(layer.id, FINAL_LAP_LAYER);
    assert.ok(near(layer.at, rate.at, 1e-9));
    assert.equal(layer.offset, 0);
    assert.ok(near(layer.rate, 1.0575, 1e-4), `layer rate ${layer.rate}`);
    assert.equal(layer.gainDb, -3);
    assert.ok(near(layer.fadeS, BAR / 1.03), 'fades in over one bar');
    assert.ok(near(layer.songBar, BAR) && near(layer.layerBar, 1.6));

    // The final lap is a rising edge: holding it emits nothing more.
    assert.equal(run(() => d.frame({ now: t0 + 1, countdown: 0, finalLap: true })).filter((c) => c.cmd !== 'modifier' && c.cmd !== 'presence').length, 0);

    // finishLine: finish gap duck, the finish hit at +.15, song to −10 dB, layer out over .4 s.
    out = run(() => d.finishLine(150));
    assert.equal(d.state, 'finish_hold');
    const gap = find(out, 'duck', { id: 'finish_gap' });
    assert.deepEqual(gap.levels, { music: -24, ambience: -10, sfx: -10 });
    assert.deepEqual([gap.attack, gap.hold, gap.release], [0.02, 0.15, 0.25]);
    assert.deepEqual(find(out, 'sfx'), { cmd: 'sfx', trigger: 'race.finish.cross', at: 150.15 });
    assert.deepEqual(find(out, 'fade'), { cmd: 'fade', slot: songSlot, gainDb: -10, fadeS: 0.4, at: 150 });
    assert.deepEqual(find(out, 'layerStop'), { cmd: 'layerStop', fadeS: 0.4, at: 150 });

    // result place 1: song out over .4 s, then the win stinger.
    out = run(() => d.result({ place: 1, racers: 6, mode: 'race', record: false }, 151));
    assert.equal(d.state, 'finish_win');
    assert.deepEqual(find(out, 'stop'), { cmd: 'stop', slot: songSlot, fadeS: 0.4, at: 151 });
    const win = find(out, 'stinger');
    assert.equal(win.trigger, 'race.results.win');
    assert.ok(near(win.at, 151.4));
    assert.ok(find(out, 'duck', { id: 'finish_sting' }));
    assert.equal(find(out, 'stinger', { trigger: 'race.record' }), undefined);

    // The results timer: last stinger end (+6 s) + .5 s → the menu theme from 0 at −3 dB over 2 s.
    const due = d.nextDue();
    assert.ok(near(due, 151.4 + 6 + 0.5), `due ${due}`);
    assert.equal(run(() => d.advance(due - 0.1)).length, 0);
    out = run(() => d.advance(due));
    assert.equal(d.state, 'results');
    const back = find(out, 'stream', { id: MENU_SONG });
    assert.deepEqual([back.offset, back.gainDb, back.fadeS], [0, -3, 2]);
    assert.equal(d.nextDue(), Infinity);

    // results → menu: same element, −3 → 0 dB over 1 s, no restart.
    out = run(() => d.menu(170));
    assert.equal(d.state, 'menu');
    assert.deepEqual(out, [{ cmd: 'fade', slot: back.slot, gainDb: 0, fadeS: 1, at: 170 }]);
  });

  it('picks the podium and other stingers by place', () => {
    for (const [place, trigger] of [[2, 'race.results.podium'], [3, 'race.results.podium'], [4, 'race.results.other'], [null, 'race.results.other']]) {
      const { d, run } = rig();
      run(() => d.race({ songId: SONG, mode: 'race' }, 0));
      run(() => d.frame({ now: 0, countdown: 0 }));
      const out = run(() => d.result({ place, mode: 'race' }, 5));
      assert.equal(find(out, 'stinger')?.trigger, trigger, `place ${place}`);
    }
  });

  it('plays the record stinger after a trial result, and a flash sting after the stingers', () => {
    const { d, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'trial' }, 0));
    run(() => d.frame({ now: 1, countdown: 3 }));
    run(() => d.frame({ now: 4, countdown: 0 }));
    run(() => d.finishLine(60));
    let out = run(() => d.result({ place: 1, mode: 'trial', record: true, flashes: ['Clock part found'] }, 61));
    assert.equal(d.state, 'finish_other');
    // The result stinger is close (.4 s): out at once. The record stinger and the flash are held on timers.
    assert.deepEqual(out.filter((c) => c.cmd === 'stinger').map((c) => c.trigger), ['race.results.other']);
    assert.equal(find(out, 'sfx', { trigger: 'ui.story.flash' }), undefined);
    // other is 4 s: record at 61.4 + 4 + .2, emitted .25 s ahead with its exact time.
    assert.ok(near(d.nextDue(), 65.6 - 0.25));
    out = run(() => d.advance(65.6 - 0.25));
    const record = find(out, 'stinger', { trigger: 'race.record' });
    assert.ok(near(record.at, 65.6));
    out = run(() => d.advance(65.6 + 5 - 0.25));
    const flash = find(out, 'sfx', { trigger: 'ui.story.flash' });
    assert.ok(near(flash.at, 65.6 + 5), 'flash after the record stinger (5 s)');
    assert.ok(near(d.nextDue(), 65.6 + 5 + 0.5));
  });
});

describe('music director: other modes and restarts', () => {
  it('Test Drive starts the song at 0 with no final lap and no finish states', () => {
    const { d, pos, run } = rig();
    run(() => d.menu(0));
    run(() => d.race({ songId: SONG, mode: 'test' }, 1));
    let out = run(() => d.frame({ now: 2, countdown: 0 }));
    assert.equal(d.state, 'race');
    const s = find(out, 'stream', { id: SONG });
    assert.deepEqual([s.offset, s.gainDb, s.fadeS], [0, 0, 0.8]);
    pos[s.slot] = { pos: 3, rate: 1 };
    out = run(() => d.frame({ now: 50, countdown: 0, finalLap: true, lastSector: true }));
    assert.equal(d.state, 'race');
    assert.equal(find(out, 'stinger'), undefined);
    assert.equal(find(out, 'layer'), undefined);
    run(() => d.finishLine(60));
    run(() => d.result({ place: 1, mode: 'test' }, 61));
    assert.equal(d.state, 'race');
  });

  it('online stays in loading while the runner waits', () => {
    const { d, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'race', online: true }, 0));
    assert.equal(run(() => d.frame({ now: 1, countdown: 3, waiting: true })).length, 0);
    assert.equal(d.state, 'loading');
    run(() => d.frame({ now: 2, countdown: 2.5 }));
    assert.equal(d.state, 'countdown');
  });

  it('a restart fades the current slot over .3 s, stops the layer and restarts on the pre-roll rule', () => {
    const { d, pos, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'race' }, 0));
    let out = run(() => d.frame({ now: 0, countdown: 3 }));
    const first = find(out, 'stream').slot;
    run(() => d.frame({ now: 3, countdown: 0 }));
    pos[first] = { pos: 40, rate: 1 };
    run(() => d.frame({ now: 80, countdown: 0, finalLap: true }));
    out = run(() => d.race({ songId: SONG, mode: 'race' }, 90));
    assert.equal(d.state, 'loading');
    assert.deepEqual(find(out, 'stop'), { cmd: 'stop', slot: first, fadeS: 0.3, at: 90 });
    assert.deepEqual(find(out, 'layerStop'), { cmd: 'layerStop', fadeS: 0.3, at: 90 });
    const second = find(out, 'preload').slot;
    assert.notEqual(second, first);
    out = run(() => d.frame({ now: 91, countdown: 2.6 }));
    const s = find(out, 'stream');
    assert.equal(s.slot, second);
    assert.ok(near(s.offset, 2 * BAR - 2.6));
    // The new race gets a fresh final-lap edge.
    run(() => d.frame({ now: 94, countdown: 0 }));
    pos[second] = { pos: 5, rate: 1 };
    out = run(() => d.frame({ now: 150, countdown: 0, finalLap: true }));
    assert.equal(d.state, 'final_lap');
    assert.ok(find(out, 'layer'));
  });

  it('leaving a race crossfades to the menu theme over 1.5 s and stops the layer', () => {
    const { d, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'race' }, 0));
    const songSlot = find(run(() => d.frame({ now: 0, countdown: 0 })), 'stream').slot;
    const out = run(() => d.menu(30));
    assert.equal(d.state, 'menu');
    assert.deepEqual(find(out, 'stop'), { cmd: 'stop', slot: songSlot, fadeS: 1.5, at: 30 });
    const m = find(out, 'stream', { id: MENU_SONG });
    assert.notEqual(m.slot, songSlot);
    assert.deepEqual([m.offset, m.fadeS], [0, 1.5]);
    assert.ok(find(out, 'layerStop'));
  });

  it('leaving during the result stingers cancels the results timer', () => {
    const { d, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'race' }, 0));
    run(() => d.frame({ now: 0, countdown: 0 }));
    run(() => d.result({ place: 5 }, 10));
    assert.ok(Number.isFinite(d.nextDue()));
    run(() => d.menu(11));
    assert.equal(d.nextDue(), Infinity);
    assert.equal(d.state, 'menu');
  });

  it('falls back to a short lead when the song position is unknown', () => {
    const { d, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'race' }, 0));
    run(() => d.frame({ now: 0, countdown: 0 }));
    const out = run(() => d.frame({ now: 20, countdown: 0, finalLap: true }));
    assert.ok(near(find(out, 'layer').at, 20.1)); // §9: ≥ .1 s ahead
  });
});

describe('music director: modifiers and story', () => {
  it('turns paused, onlineMenu and panel on and off once each', () => {
    const { d, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'race' }, 0));
    run(() => d.frame({ now: 0, countdown: 0 }));
    let out = run(() => d.overlay({ paused: true }));
    assert.deepEqual(out, [{ cmd: 'modifier', name: 'paused', on: true }]);
    assert.equal(d.modifiers.paused, true);
    assert.equal(run(() => d.overlay({ paused: true })).length, 0);
    out = run(() => d.overlay({ paused: false, onlineMenu: true }));
    assert.deepEqual(out, [{ cmd: 'modifier', name: 'paused', on: false }, { cmd: 'modifier', name: 'onlineMenu', on: true }]);
    out = run(() => d.overlay({ onlineMenu: false, panel: true }));
    assert.deepEqual(out.map((c) => [c.name, c.on]), [['onlineMenu', false], ['panel', true]]);
    // The pause does not move the state machine.
    assert.equal(d.state, 'race');
  });

  it('battle and finalPush share the presence EQ, only while racing', () => {
    const { d, run } = rig();
    run(() => d.race({ songId: SONG, mode: 'race' }, 0));
    // Not racing yet: a battle flag in loading is ignored.
    run(() => d.frame({ now: 0, countdown: 3, battle: true }));
    assert.equal(d.modifiers.battle, false);
    run(() => d.frame({ now: 3, countdown: 0 }));
    let out = run(() => d.frame({ now: 10, countdown: 0, battle: true }));
    assert.deepEqual(out, [{ cmd: 'modifier', name: 'battle', on: true }, { cmd: 'presence', on: true, fadeS: 1 }]);
    out = run(() => d.frame({ now: 11, countdown: 0, battle: true, finalLap: true, lastSector: true }));
    assert.ok(find(out, 'modifier', { name: 'finalPush' })?.on);
    assert.equal(find(out, 'presence'), undefined, 'presence already on');
    out = run(() => d.frame({ now: 12, countdown: 0, battle: false, finalLap: true, lastSector: true }));
    assert.deepEqual(out, [{ cmd: 'modifier', name: 'battle', on: false }]);
    out = run(() => d.frame({ now: 13, countdown: 0, finalLap: true, lastSector: false }));
    assert.deepEqual(out, [{ cmd: 'modifier', name: 'finalPush', on: false }, { cmd: 'presence', on: false, fadeS: 1.5 }]);
    // The finish clears both.
    run(() => d.frame({ now: 14, countdown: 0, finalLap: true, lastSector: true, battle: true }));
    out = run(() => d.finishLine(15));
    assert.equal(find(out, 'presence', { on: false })?.cmd, 'presence');
    assert.deepEqual(d.modifiers, { paused: false, onlineMenu: false, panel: false, battle: false, finalPush: false });
  });

  it('story c9 plays the spacetime stinger with the menu ducked; c3/c5/c7 the clock part', () => {
    const { d, run } = rig();
    run(() => d.menu(0));
    let out = run(() => d.story('c9', 5));
    assert.deepEqual(find(out, 'stinger'), { cmd: 'stinger', id: 'stg_spacetime_car', trigger: 'story.spacetime', at: 5 });
    const duck = find(out, 'duck', { id: 'story_sting' });
    assert.deepEqual(duck.levels, { music: -8 });
    assert.deepEqual([duck.attack, duck.hold, duck.release], [0.05, 7, 0.5]); // §9 stinger duck
    for (const c of ['c3', 'c5', 'c7']) assert.equal(find(run(() => d.story(c, 9)), 'stinger').trigger, 'story.clockpart');
    assert.equal(run(() => d.story('c1', 9)).length, 0);
    assert.equal(d.state, 'menu');
  });

  it('uses a measured stinger length when meta has one', () => {
    const d = createMusicDirector({ meta: (id) => (id === 'stg_final_lap' ? { kind: 'stinger', durationS: 3.25 } : meta(id)) });
    d.race({ songId: SONG, mode: 'race' }, 0);
    d.frame({ now: 0, countdown: 0 });
    d.drain();
    d.frame({ now: 10, countdown: 0, finalLap: true });
    assert.equal(find(d.drain(), 'duck').hold, 3.25);
  });
});
