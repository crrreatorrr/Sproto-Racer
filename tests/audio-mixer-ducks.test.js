// Mixer pass 2: bus graph, limiter, sliders and the duck table (AUDIO_SPEC.md §3, SOUND_ARCHITECTURE.md §4, §13).
import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import {
  composeDucks, duckAmount, gainToDb, releaseDuck, retriggerDuck,
} from '../src/audio/mixer-math.js';
import { createMixer, DUCKS, DUCK_FLOOR_DB } from '../src/audio/mixer.js';
import { FakeAudioContext } from './audio-fake-context.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const db = (node) => gainToDb(node.gain.value);

const live = [];
function rig(opts = {}) {
  const ctx = new FakeAudioContext();
  const mixer = createMixer(ctx, opts);
  live.push(mixer);
  return { ctx, mixer, n: mixer.nodes };
}

describe('mixer bus graph (spec §3)', () => {
  afterEach(() => { for (const m of live.splice(0)) m.dispose(); FakeAudioContext.reset(); });

  it('routes every bus into master, master through the limiter to the destination', () => {
    const { ctx, mixer, n } = rig();
    assert.ok(n.master.outputs.has(n.limiter));
    assert.ok(n.limiter.outputs.has(ctx.destination));
    for (const bus of ['musicBus', 'ambBus', 'sfxBus', 'uiBus', 'voiceBus']) assert.ok(n[bus].outputs.has(n.master), bus);
    // Stingers join after the song duck (they duck the song, they are not ducked); UI and voice skip every duck.
    assert.ok(mixer.input('music.stinger').outputs.has(n.musicBus));
    assert.ok(!mixer.input('music.stinger').outputs.has(n.musicDuck));
    assert.equal(mixer.input('ui'), n.uiBus);
    assert.equal(mixer.input('voice'), n.voiceBus);
    // Every effects sub-bus passes the pause gain and then the effects duck; rivals have their own duck first.
    for (const p of ['sfx.player', 'sfx.engine', 'sfx.world', 'sfx.items']) assert.ok(mixer.input(p).outputs.has(n.sfxPause), p);
    assert.ok(mixer.input('sfx.rival').outputs.has(n.rivalDuck));
    assert.ok(n.sfxPause.outputs.has(n.sfxDuck) && n.sfxDuck.outputs.has(n.sfxBus));
    assert.ok(mixer.input('ambience').outputs.size === 1);
  });

  it('sets the limiter as the spec asks: threshold −6 dB, ratio 8, fast attack, hard knee', () => {
    const { n } = rig();
    assert.equal(n.limiter.threshold.value, -6);
    assert.equal(n.limiter.ratio.value, 8);
    assert.equal(n.limiter.knee.value, 0);
    assert.ok(n.limiter.attack.value <= .005);
  });

  it('follows the sliders with ramps, squares them, and ignores junk', () => {
    const { mixer, n } = rig({ volumes: { master: 1, music: 1, sfx: 1 } });
    mixer.setVolume('music', .5);
    assert.ok(near(n.musicBus.gain.value, .5011872336272722 * .25), 'music trim −6 dB × slider²');
    assert.equal(n.musicBus.gain.events.at(-1)[0], 'target', 'a ramp, not a jump');
    mixer.setVolume('sfx', .5);
    assert.ok(near(n.sfxBus.gain.value, .25));
    assert.ok(near(n.uiBus.gain.value, .5011872336272722 * .25), 'UI follows the effects slider');
    mixer.setVolume('sfx', NaN);
    assert.equal(n.sfxBus.gain.value, 0);
    mixer.setVolume('nope', 1);
    assert.deepEqual(Object.keys(mixer.volumes()).sort(), ['master', 'music', 'sfx']);
  });
});

describe('modifiers and run state (AUDIO_SPEC §9)', () => {
  afterEach(() => { for (const m of live.splice(0)) m.dispose(); FakeAudioContext.reset(); });

  it('pause: music −8 dB with a 900 Hz low-pass, ambience −10 dB', () => {
    const { mixer, n } = rig();
    mixer.modifier('paused', true);
    const musicMod = [...n.musicDuck.outputs][0];
    assert.ok(near(db(musicMod), -8));
    assert.equal(n.modLP.frequency.value, 900);
    const ambMod = [...[...mixer.input('ambience').outputs][0].outputs][0].outputs;
    const ambModNode = [...ambMod][0];
    assert.ok(near(db(ambModNode), -10), `ambience ${db(ambModNode)}`);
  });

  it('hidden and frozen stop the clock at once (the facade has already run the §9 hide fade); mute waits for its fade', async () => {
    FakeAudioContext.startState = 'running';
    const { ctx, mixer } = rig();
    mixer.hidden(true);
    assert.equal(ctx.state, 'suspended');
    mixer.hidden(false);
    assert.equal(ctx.state, 'running');
    mixer.setMuted(true);
    assert.equal(ctx.state, 'running', 'not cut mid-fade');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(ctx.state, 'suspended');
  });
});

describe('duck table (§13)', () => {
  afterEach(() => { for (const m of live.splice(0)) m.dispose(); FakeAudioContext.reset(); });

  it('gives every duck explicit depths and attack / hold / release', () => {
    for (const id of ['impact', 'countdown', 'lap_sting', 'final_sting', 'finish_gap', 'finish_sting', 'story_sting', 'incoming', 'voice', 'position']) {
      const d = DUCKS[id];
      assert.ok(d, id);
      for (const k of ['attack', 'hold', 'release']) assert.ok(Number.isFinite(d[k]) && d[k] >= 0, `${id}.${k}`);
      const depths = ['music', 'ambience', 'sfx', 'rival'].map((k) => d[k] ?? 0);
      assert.ok(depths.some((v) => v < 0) && depths.every((v) => v <= 0 && v >= DUCK_FLOOR_DB), id);
    }
    // Spec §3: −4 dB with 30 ms attack and 300 ms release under heavy impacts; −6 dB under voice.
    assert.deepEqual([DUCKS.impact.music, DUCKS.impact.attack, DUCKS.impact.release], [-4, .03, .3]);
    assert.equal(DUCKS.voice.music, -6);
    assert.deepEqual({ ...DUCKS.position }, { music: -3, attack: .03, hold: .3, release: .3 });
    assert.equal(DUCKS.radio, undefined, 'radio lines use the voice duck');
  });

  it('duck(id) with no depths uses the table; an unknown id with no depths does nothing', () => {
    const { mixer, n } = rig();
    mixer.duck('countdown');
    assert.ok(near(db(n.musicDuck), -3, 1e-3), `countdown ${db(n.musicDuck)}`);
    mixer.duck('lap_sting');
    assert.ok(db(n.musicDuck) < -3 && db(n.musicDuck) > -8, 'lap sting (−8 dB, 50 ms attack) under way');
    mixer.duck('no_such_duck');
    assert.deepEqual(mixer.ducks.sort(), ['countdown', 'lap_sting']);
    mixer.dispose();
  });

  it('starts the attack at once, from the current value, with setTargetAtTime only (no jumps)', () => {
    const { ctx, mixer, n } = rig();
    mixer.duck('impact');
    // 30 ms attack, aimed one 30 ms tick ahead: the very first write already heads for the full depth.
    assert.ok(near(db(n.musicDuck), -4, 1e-6), `first write ${db(n.musicDuck)}`);
    assert.ok(near(db(n.ambDuck), -3, 1e-6));
    // A slower attack moves part of the way first.
    mixer.duck('incoming');
    const events = n.musicDuck.gain.events;
    for (let t = .01; t < 1.2; t += 1 / 60) { ctx.currentTime = t; mixer.tick(t); }
    assert.ok(events.length > 3);
    assert.ok(events.every((e) => e[0] === 'target'), 'duck gains only ever glide');
    assert.equal(n.musicDuck.gain.value, 1, 'back to 0 dB');
    assert.deepEqual(mixer.ducks, []);
    mixer.dispose();
  });

  it('lets the deepest duck win per target and floors at −30 dB; UI is never touched', () => {
    const { mixer, n } = rig();
    const ui0 = n.uiBus.gain.value;
    mixer.duck('impact');
    mixer.duck('finish_gap');
    assert.ok(near(db(n.musicDuck), -24, 1e-6));
    assert.ok(near(db(n.sfxDuck), -10, 1e-6));
    // Rivals already pass the effects duck: the finish gap does not dip them a second time.
    assert.ok(near(db(n.rivalDuck), 0, 1e-6));
    mixer.duck('huge', { music: -60 }, { attack: 0, hold: 1, release: 0 });
    assert.ok(near(db(n.musicDuck), -30, 1e-6));
    assert.equal(n.uiBus.gain.value, ui0);
    mixer.dispose();
  });

  it('re-triggering an id every frame holds it without pumping, and reuses one envelope', () => {
    const { ctx, mixer, n } = rig();
    let min = 0, maxAfterAttack = -Infinity;
    for (let i = 0; i < 120; i++) {
      const t = i / 60;
      ctx.currentTime = t;
      mixer.duck('voice');   // race-sfx re-triggers this every frame while the radio talks
      mixer.tick(t);
      const v = db(n.musicDuck);
      min = Math.min(min, v);
      if (t > .2) maxAfterAttack = Math.max(maxAfterAttack, v);
    }
    assert.deepEqual(mixer.ducks, ['voice']);
    assert.ok(near(min, -6, 1e-6));
    assert.ok(near(maxAfterAttack, -6, 1e-6), 'held at full depth: no release / re-attack pumping');
    mixer.dispose();
  });

  it('re-attacks a releasing duck from the depth it has reached, not from 0', () => {
    const env = { start: 0, attack: .1, hold: .1, release: .4, depth: { music: -8, ambience: 0, sfx: 0, rival: 0 } };
    const t = .4;                      // halfway through the release: −4 dB
    assert.ok(near(duckAmount(env, t), .5));
    retriggerDuck(env, { music: -8 }, .1, .1, .4, t);
    assert.ok(near(duckAmount(env, t), .5, 1e-9), 'continuous');
    assert.ok(near(duckAmount(env, t + .05), 1, 1e-9), 'and back to full depth by the end of the attack');
  });

  it('duck(id, null) releases from the depth reached, mid-attack included, and the duck then ends', () => {
    const env = { start: 0, attack: 1, hold: Infinity, release: .5, depth: { music: -6 } };
    releaseDuck(env, .5);              // half way into a slow attack
    assert.ok(near(duckAmount(env, .5), .5, 1e-9), 'no jump to full depth');
    assert.ok(duckAmount(env, .6) < .5);
    assert.equal(duckAmount(env, .5 + .25 + 1e-9), 0);

    const { ctx, mixer, n } = rig();
    mixer.duck('incoming', { music: -3 }, { attack: .05, hold: Infinity, release: .3 });
    ctx.currentTime = 2; mixer.tick(2);
    assert.ok(near(db(n.musicDuck), -3, 1e-6), 'a "while on" duck holds');
    mixer.duck('incoming', null);
    ctx.currentTime = 2.15; mixer.tick(2.15);
    assert.ok(db(n.musicDuck) > -3 && db(n.musicDuck) < 0, 'releasing');
    ctx.currentTime = 2.31; mixer.tick(2.31);
    assert.equal(n.musicDuck.gain.value, 1);
    assert.deepEqual(mixer.ducks, []);
    mixer.dispose();
  });

  it('falls back to the table, then defaults, for missing or junk envelope times', () => {
    const { ctx, mixer } = rig();
    mixer.duck('impact', { music: -4 }, { attack: NaN, hold: undefined, release: -1 });
    ctx.currentTime = .4; mixer.tick(.4);
    assert.deepEqual(mixer.ducks, ['impact'], 'still releasing at .4 s (.03 + .15 + .3)');
    ctx.currentTime = .49; mixer.tick(.49);
    assert.deepEqual(mixer.ducks, []);
    mixer.duck('custom', { music: -2, sfx: NaN });
    ctx.currentTime = .49 + .03 + .15 + .3 + .01; mixer.tick(ctx.currentTime);
    assert.deepEqual(mixer.ducks, [], 'default .03 / .15 / .3');
    mixer.dispose();
  });

  it('lands exactly on 0 dB and stops its pump even when the last step is tiny', () => {
    const { ctx, mixer, n } = rig();
    mixer.duck('tiny', { music: -1 }, { attack: 0, hold: 0, release: 1 });
    assert.equal(mixer.pumping, true);
    for (const t of [.9, .93, .96, 1.0]) { ctx.currentTime = t; mixer.tick(t); }
    assert.equal(n.musicDuck.gain.value, 1, 'exactly unity');
    assert.equal(mixer.pumping, false, 'the 30 ms pump is cleared');
  });

  it('composes into a reused object without allocating a new one', () => {
    const out = { music: 1, ambience: 1, sfx: 1, rival: 1 };
    const env = { start: 0, attack: 0, hold: 1, release: 0, depth: { music: -5 } };
    assert.equal(composeDucks([env], .5, -30, out), out);
    assert.deepEqual(out, { music: -5, ambience: 0, sfx: 0, rival: 0 });
  });
});
