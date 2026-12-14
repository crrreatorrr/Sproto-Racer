import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {describe, it} from 'node:test';
import {fileURLToPath} from 'node:url';
import {CARS} from '../src/roster.js';
import {
  ENGINE_LUFS, ENGINE_TRIGGERS, FAMILIES, FAMILY_LAYERS, FAMILY_SHAPE, HOVER_LAYER, compDb, familyOf, hasHover,
  primaryLayers, requiredReady, voiceLayerIds,
} from '../src/audio/engine-families.js';
import {createEngineModel, groundRpm, layerMix, nextGear} from '../src/audio/engine-model.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sound_manifest.json'), 'utf8'));
const engineEntries = manifest.sounds.filter(e => e.group === 'engine' && e.family);
const CRUISE = 55;
const db = g => 20 * Math.log10(g);

// Drive a model to a steady state for one input.
function settle(model, input, steps = 200) {
  let out;
  for (let i = 0; i < steps; i++) out = model.step(input, 1 / 60);
  return out;
}

describe('engine families', () => {
  it('gives each of the 51 cars a known family', () => {
    assert.equal(CARS.length, 51);
    for (const car of CARS) assert.ok(FAMILIES.includes(familyOf(car.id)), car.id);
    const counts = {};
    for (const car of CARS) counts[familyOf(car.id)] = (counts[familyOf(car.id)] ?? 0) + 1;
    assert.deepEqual(counts, {kart: 21, heavy: 14, electric: 11, marine: 2, cart: 1, steam: 1, sail: 1});
  });

  it('falls back to the kart family for unknown cars', () => {
    assert.equal(familyOf('no-such-car'), 'kart');
    assert.equal(familyOf(undefined), 'kart');
  });

  it('puts the hover cushion on saucer and every concept hover car', () => {
    const hover = CARS.filter(c => hasHover(c.id)).map(c => c.id).sort();
    assert.deepEqual(hover, ['arctic-skip', 'rail-ghost', 'reed-skimmer', 'saucer', 'solar-cushion', 'violet-orbit', 'volt-fork']);
    assert.ok(voiceLayerIds('reed-skimmer').includes(HOVER_LAYER.id));
    assert.ok(voiceLayerIds('steam-sprint').includes('eng_kart_mid'));
    assert.deepEqual(voiceLayerIds('windskiff'), [HOVER_LAYER.id]);
  });

  it('has a loudness for every engine loop in the manifest, and the manifest layer points', () => {
    assert.ok(engineEntries.length >= 16);
    for (const e of engineEntries) {
      assert.equal(typeof ENGINE_LUFS[e.id], 'number', e.id);
      assert.ok(Math.abs(compDb(e.id) - (-18 - ENGINE_LUFS[e.id])) < 1e-9);
    }
    const byId = new Map(engineEntries.map(e => [e.id, e]));
    for (const list of [...Object.values(FAMILY_LAYERS), [HOVER_LAYER]]) {
      for (const p of list) {
        assert.ok(byId.has(p.id), p.id);
        assert.equal(p.rpm, byId.get(p.id).rpmNative, p.id);
      }
    }
    for (const t of ENGINE_TRIGGERS) assert.ok(engineEntries.some(e => e.triggers.includes(t)), t);
  });

  it('needs two ready layers for multi-layer families and one for single-loop families', () => {
    assert.equal(requiredReady('kart'), 2);
    assert.equal(requiredReady('marine'), 2);
    assert.equal(requiredReady('cart'), 1);
    assert.equal(requiredReady('steam'), 1);
    assert.equal(requiredReady('sail'), 1);
    assert.deepEqual(primaryLayers('sail'), [HOVER_LAYER]);
  });
});

describe('layer mix', () => {
  it('is equal power and keeps rates inside the clamp', () => {
    for (const family of ['kart', 'heavy', 'electric', 'marine']) {
      const {S, clamp} = FAMILY_SHAPE[family];
      for (let r = 0; r <= 1.0001; r += .01) {
        const out = layerMix(FAMILY_LAYERS[family], r, S, clamp);
        const power = out.reduce((sum, o) => sum + o.gain * o.gain, 0);
        assert.ok(Math.abs(power - 1) < 1e-9, `${family} r=${r} power=${power}`);
        assert.ok(out.filter(o => o.gain > 0).length <= 2);
        for (const o of out) assert.ok(o.rate >= clamp[0] - 1e-12 && o.rate <= clamp[1] + 1e-12, `${family} ${o.id} ${o.rate}`);
      }
    }
  });

  it('plays a layer at its native rate at its own point', () => {
    const {S, clamp} = FAMILY_SHAPE.kart;
    const out = layerMix(FAMILY_LAYERS.kart, .60, S, clamp);
    const mid = out.find(o => o.id === 'eng_kart_mid');
    assert.ok(Math.abs(mid.gain - 1) < 1e-9);
    assert.ok(Math.abs(mid.rate - 1) < 1e-9);
  });

  it('drops missing layers out of the point list', () => {
    const model = createEngineModel('kart');
    const ready = id => id !== 'eng_kart_mid';
    for (let u = 0; u <= 1.45; u += .05) {
      const out = settle(model, {u, speed: u * CRUISE, cruise: CRUISE, load: 1, ready});
      assert.ok(!out.layers.some(l => l.id === 'eng_kart_mid'));
      const power = out.layers.reduce((s, l) => s + l.gain * l.gain, 0);
      assert.ok(Math.abs(power - 1) < 1e-9, `u=${u}`);
    }
    const none = settle(createEngineModel('kart'), {u: .5, ready: () => false});
    assert.equal(none.layers.length, 0);
  });
});

describe('engine model', () => {
  it('raises r monotonically within each gear', () => {
    for (const family of ['kart', 'heavy']) {
      const edges = FAMILY_SHAPE[family].gears;
      for (let g = 0; g < edges.length - 1; g++) {
        let last = -1;
        for (let u = edges[g]; u < edges[g + 1]; u += .01) {
          const r = groundRpm(u, g, edges);
          assert.ok(r >= last - 1e-12, `${family} gear ${g} u=${u}`);
          last = r;
        }
      }
      // And through the smoothed model on a slow, steady climb with no shift.
      const model = createEngineModel(family);
      let prev = null, prevR = -1;
      for (let u = 0; u <= 1.44; u += .005) {
        const out = settle(model, {u, speed: u * CRUISE, cruise: CRUISE, load: 1});
        if (prev === out.gear) assert.ok(out.r >= prevR - 1e-6, `${family} u=${u}`);
        prev = out.gear; prevR = out.r;
      }
    }
  });

  it('shifts up and down with hysteresis', () => {
    const edges = FAMILY_SHAPE.kart.gears;
    assert.equal(nextGear(0, .41, edges), 0);
    assert.equal(nextGear(0, .42, edges), 1);
    assert.equal(nextGear(1, .38, edges), 1);
    assert.equal(nextGear(1, .35, edges), 0);
    assert.equal(nextGear(0, 1.2, edges), 2);
    assert.equal(nextGear(2, 9, edges), 2);
  });

  it('rises with gearless speed and keeps r within [0, 1]', () => {
    for (const family of ['electric', 'marine', 'cart', 'sail']) {
      const model = createEngineModel(family);
      let last = -1;
      for (let u = 0; u <= 2.2; u += .05) {
        const out = settle(model, {u, speed: u * CRUISE, cruise: CRUISE, load: .5});
        assert.ok(out.r >= last - 1e-6 && out.r <= 1, `${family} u=${u}`);
        last = out.r;
      }
    }
  });

  it('follows the countdown revs and engages the limiter at .995', () => {
    const model = createEngineModel('kart');
    const a = settle(model, {countdown: true, rev: .5, load: 1});
    assert.ok(Math.abs(a.r - (.12 + .85 * .5)) < 1e-3);
    assert.equal(a.limiter, false);
    const b = settle(model, {countdown: true, rev: .99, load: 1});
    assert.equal(b.limiter, false);
    const c = model.step({countdown: true, rev: .995, load: 1}, 1 / 60);
    assert.equal(c.limiter, true);
    assert.equal(c.r, .97);
    const d = settle(model, {countdown: true, rev: 0, load: 0});
    assert.ok(Math.abs(d.r - .12) < 1e-3);
  });

  it('keeps flight r in its band', () => {
    const model = createEngineModel('kart');
    for (const skyTier of [0, 1, 2, 3]) {
      for (const speed of [60, 88, 100, 121, 140]) {
        const out = settle(model, {flying: true, grounded: false, skyTier, speed, cruise: CRUISE, load: 1});
        const lo = .62 + .08 * skyTier, hi = Math.min(1, lo + .10);
        assert.ok(out.r >= lo - 1e-3 && out.r <= hi + 1e-3, `tier ${skyTier} speed ${speed} r=${out.r}`);
      }
    }
    const ground = settle(createEngineModel('kart'), {u: .9, speed: .9 * CRUISE, cruise: CRUISE, load: 1});
    const air = settle(createEngineModel('kart'), {flying: true, grounded: false, speed: 100, cruise: CRUISE, load: 1});
    assert.ok(Math.abs((air.voiceDb - ground.voiceDb) - (-4 + 3 * (air.r - ground.r))) < 1e-6);
  });

  it('reverses on a low whine', () => {
    const model = createEngineModel('heavy');
    const out = settle(model, {speed: 0, reverseSpeed: 5, load: 1});
    assert.ok(Math.abs(out.r - .38) < 1e-3);
    assert.equal(out.reverse, 1);
    const slow = settle(model, {speed: 0, reverseSpeed: 2.5, load: 1});
    assert.ok(Math.abs(slow.r - .28) < 1e-3);
    assert.equal(settle(model, {u: .5, speed: 27.5, cruise: CRUISE, load: 1}).reverse, 0);
  });

  it('applies stun, fall and finish shaping', () => {
    const base = settle(createEngineModel('kart'), {u: 1, speed: CRUISE, cruise: CRUISE, load: 1});
    const stun = settle(createEngineModel('kart'), {u: 1, speed: CRUISE, cruise: CRUISE, load: 1, stunned: true});
    assert.ok(Math.abs(stun.r - base.r * .7) < 1e-3);
    const fall = settle(createEngineModel('kart'), {u: 1, speed: CRUISE, cruise: CRUISE, load: 1, fall: true});
    assert.ok(Math.abs(fall.r - .12) < 1e-3);
    assert.ok(fall.voiceDb < base.voiceDb - 12);
    const done = settle(createEngineModel('kart'), {u: 1, speed: CRUISE, cruise: CRUISE, load: 1, finished: true}, 200);
    assert.ok(Math.abs(done.r - .25) < 1e-3);
    assert.ok(Math.abs(done.L - .2) < 1e-3);
  });

  it('sets the voice gain, lowpass and flame from load, r and boost tier', () => {
    const out = settle(createEngineModel('kart'), {u: 1, speed: CRUISE, cruise: CRUISE, load: 1, tier: 2, ignition: 1});
    assert.ok(Math.abs(out.voiceDb - (-9 + 6 * out.L + 3 * out.r)) < 1e-9);
    assert.ok(Math.abs(out.cutoffHz - (1800 + 9000 * (.35 + .65 * out.L) * out.r)) < 1e-6);
    assert.equal(out.flameDb, 4);
    assert.ok(Math.abs(out.flameRate - 1.1) < 1e-9);
    const one = settle(createEngineModel('kart'), {u: 1, load: 1, tier: 1, ignition: 0});
    assert.equal(one.flameDb, -6);
    assert.equal(settle(createEngineModel('kart'), {u: 1, load: 1, tier: 0}).flameDb, null);
  });

  it('shapes the hover cushion, cart rattle and steam chuff', () => {
    const still = settle(createEngineModel('electric', {hover: true}), {u: 0, load: 0});
    const fast = settle(createEngineModel('electric', {hover: true}), {u: 1.2, speed: 66, cruise: CRUISE, load: 1});
    assert.ok(Math.abs(still.cushionDb - -6) < 1e-9);
    assert.ok(Math.abs(fast.cushionDb - (-6 + db(.5))) < 1e-9);
    const air = settle(createEngineModel('electric', {hover: true}), {u: 1.2, grounded: false, load: 1});
    assert.ok(Math.abs(air.cushionDb - (-6 + db(.5) - 4)) < 1e-9);
    assert.ok(fast.layers.some(l => l.id === 'eng_hover_cushion' && Math.abs(l.rate - 1.2) < 1e-9));

    const cart0 = settle(createEngineModel('cart'), {u: 0, load: 0}).layers[0];
    const cart1 = settle(createEngineModel('cart'), {u: .3, load: 0}).layers[0];
    assert.ok(Math.abs(cart0.db - (compDb('eng_cart_rattle') - 40)) < 1e-9);
    assert.ok(Math.abs(cart1.db - compDb('eng_cart_rattle')) < 1e-9);
    assert.ok(Math.abs(cart0.rate - .55) < 1e-9);

    const steam = settle(createEngineModel('steam'), {u: 1, speed: CRUISE, cruise: CRUISE, load: 1});
    const chuff = steam.layers.find(l => l.id === 'eng_steam_chuff');
    assert.ok(Math.abs(chuff.rate - 1.6) < 1e-9);
    const kart = steam.layers.filter(l => l.id.startsWith('eng_kart_') && l.gain > 0);
    assert.ok(kart.length >= 1);
    for (const l of kart) assert.ok(Math.abs(l.db - (compDb(l.id) - 12)) < 1e-9);

    const sail = settle(createEngineModel('sail'), {u: 1, load: 1});
    assert.deepEqual(sail.layers.map(l => l.id), ['eng_hover_cushion']);
    assert.ok(Math.abs(sail.layers[0].rate - 1.1) < 1e-9);
  });

  it('backfires once on a sharp lift at high revs, with a cooldown', () => {
    const model = createEngineModel('kart');
    settle(model, {u: 1.4, speed: 77, cruise: CRUISE, load: 1, tier: 1}, 60);
    const lift = model.step({u: 1.4, speed: 77, cruise: CRUISE, load: 0, tier: 1}, 1 / 60);
    assert.equal(lift.backfire, true);
    model.step({u: 1.4, speed: 77, cruise: CRUISE, load: 1, tier: 1}, 1 / 60);
    assert.equal(model.step({u: 1.4, speed: 77, cruise: CRUISE, load: 0, tier: 1}, 1 / 60).backfire, false);
    const quiet = createEngineModel('electric');
    settle(quiet, {u: 1.4, speed: 77, cruise: CRUISE, load: 1}, 60);
    assert.equal(quiet.step({u: 1.4, load: 0}, 1 / 60).backfire, false);
  });
  it('reuses its output, layer and mix objects every step (it runs every frame)', () => {
    for (const family of ['kart', 'steam', 'cart', 'sail']) {
      const model = createEngineModel(family, {hover: family === 'kart'});
      const input = {u: .2, speed: 11, cruise: CRUISE, load: 1};
      const first = model.step(input, 1 / 60);
      const layers = first.layers, items = [...first.layers];
      for (let i = 0; i < 50; i++) { input.u += .02; input.speed = input.u * CRUISE; model.step(input, 1 / 60); }
      const out = model.step(input, 1 / 60);
      assert.equal(out, first, family);
      assert.equal(out.layers, layers, family);
      for (let i = 0; i < Math.min(items.length, out.layers.length); i++) assert.equal(out.layers[i], items[i], family);
    }
    const mix = [];
    const a = layerMix(FAMILY_LAYERS.kart, .3, 14, [.78, 1.3], mix);
    const b = layerMix(FAMILY_LAYERS.kart, .7, 14, null, mix);
    assert.equal(a, b);
    assert.ok(b.every(o => o.rate > 0 && Number.isFinite(o.rate)), 'no clamp given: unclamped rates');
  });
});
