import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInput } from '../src/input.js';
import { createTouchDrive } from '../src/touch-drive.js';

// Driving with two thumbs: real pointer events on the race screen, read back through input.poll().
const WIDTH = 844, HEIGHT = 390;
const PHONE = { coarse: true, fine: false, coarseFirst: true, shortSide: 390 };
const TOUCH_LAPTOP = { coarse: true, fine: true, coarseFirst: false, shortSide: 900 };
/** Where each button stands: [left, top, size]. */
const PLACES = { drift: [728, 274, 104], brake: [642, 302, 76], gas: [642, 302, 76], fire: [652, 230, 56] };
const BOOST = [728, 218, 104, 48];
const middle = ([left, top, w, h = w]) => [left + w / 2, top + h / 2];
const DRIFT = middle(PLACES.drift), BRAKE = middle(PLACES.brake), GAS = BRAKE, FIRE = middle(PLACES.fire), ON_BOOST = middle(BOOST);

let input, touch, pads, race, captured, root;
const box = ([left, top, w, h = w]) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });
const $ = (id) => document.getElementById(id);
const layer = () => root.querySelector('.touch-drive');
const button = (name) => root.querySelector(`[data-drive="${name}"]`);

/** One finger. It lands on what stands there, and follows its capture afterwards, as in a browser. */
function finger(id, type = 'touch') {
  const send = (kind, [x, y], target) => target.dispatchEvent(new PointerEvent(kind, {
    pointerId: id, pointerType: type, isPrimary: id === 1, clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true,
  }));
  let at, on;
  const target = () => (captured.has(id) ? layer() : on);
  return {
    down(point, element = layer()) { at = point; on = element; send('pointerdown', point, element); return this; },
    to(point) { at = point; send('pointermove', point, target()); return this; },
    up() { const from = target(); captured.delete(id); send('pointerup', at, from); return this; },
    cancel() { const from = target(); captured.delete(id); send('pointercancel', at, from); return this; },
    lose() { captured.delete(id); send('lostpointercapture', at, layer()); return this; },
  };
}
const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
const pad = (held = [], axes = [0, 0, 0, 0]) => ({
  id: 'Pad', index: 0, connected: true, axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })),
});

function start(device = PHONE) {
  touch?.destroy();
  touch = createTouchDrive({ root, input, state: () => race, device });
  layer().setPointerCapture = (id) => { captured.add(id); };
  layer().hasPointerCapture = (id) => captured.has(id);
  for (const name in PLACES) button(name).getBoundingClientRect = () => (button(name).hidden ? box([0, 0, 0]) : box(PLACES[name]));
  return touch;
}

beforeEach(() => {
  localStorage.clear();
  pads = [];
  captured = new Set();
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  document.body.innerHTML = `<main id="game"><div class="race-top"><button id="pause"></button></div><div class="race-bottom">
    <button id="item-hud"></button><button id="drift-boost" disabled></button></div></main>`;
  root = $('game');
  root.getBoundingClientRect = () => box([0, 0, WIDTH, HEIGHT]);
  $('drift-boost').getBoundingClientRect = () => box(BOOST);
  race = { driving: true, countdown: 0, flying: false, car: 'comet', mode: 'race' };
  input = createInput();
  start();
  input.poll();
});
afterEach(() => {
  touch.destroy();
  touch = null;
  input.destroy();
  vi.unstubAllGlobals();
});

describe('steering with the left thumb', () => {
  it('takes its centre where the thumb lands, and gives full lock at 60 pixels', () => {
    const thumb = finger(1).down([200, 300]);
    expect(input.poll().steer).toBe(0);
    expect(input.deviceName).toBe('Touch');
    thumb.to([260, 300]);
    expect(input.poll().steer).toBe(1);
    thumb.to([230, 300]);
    const half = input.poll().steer;
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.6);
    thumb.to([140, 180]);
    expect(input.poll().steer).toBe(-1);
    thumb.up();
    expect(input.poll().steer).toBe(0);
  });

  it('reaches full lock to the left even when the thumb lands at the edge', () => {
    finger(1).down([40, 300]).to([4, 300]);
    expect(input.poll().steer).toBe(-1);
  });

  it('follows the first of two thumbs, and a new one when the first was lost without an event', () => {
    const first = finger(1).down([200, 300]).to([260, 300]);
    finger(2).down([100, 200]).to([40, 200]);
    expect(input.poll().steer).toBe(1);
    first.up();
    expect(input.poll().steer).toBe(0);
    finger(3).down([200, 300]).to([260, 300]);
    captured.delete(3);
    finger(4).down([200, 300]).to([140, 300]);
    expect(input.poll().steer).toBe(-1);
  });

  it('is pitch in a Sky Lane, level where the thumb is at take-off, and follows the invert setting', () => {
    const thumb = finger(1).down([200, 300]).to([200, 240]);
    expect(input.poll().pitch).toBe(0);
    race.flying = true;
    expect(input.poll().pitch).toBe(0);
    thumb.to([200, 180]);
    expect(input.poll().pitch).toBe(1);
    input.settings.invertPitch = true;
    expect(input.poll().pitch).toBe(-1);
    input.settings.invertPitch = false;
    thumb.to([200, 300]);
    expect(input.poll().pitch).toBe(-1);
    race.flying = false;
    expect(input.poll().pitch).toBe(0);
  });

  it('has the same sign as the gamepad stick', () => {
    race.flying = true;
    finger(1).down([200, 300]).to([200, 240]);
    const mine = input.poll().pitch;
    touch.yield('pad');
    pads = [pad([], [0, -1, 0, 0])];
    expect(Math.sign(input.poll().pitch)).toBe(Math.sign(mine));
  });
});

describe('the buttons under the right thumb', () => {
  it('steers and drifts with two fingers at once, with one press and one release', () => {
    finger(1).down([200, 300]).to([260, 300]);
    const right = finger(2).down(DRIFT);
    let c = input.poll();
    expect([c.steer, c.driftPressed, c.driftHeld]).toEqual([1, true, true]);
    c = input.poll();
    expect([c.driftPressed, c.driftHeld, c.driftReleased]).toEqual([false, true, false]);
    right.up();
    c = input.poll();
    expect([c.steer, c.driftHeld, c.driftReleased]).toEqual([1, false, true]);
    expect(input.poll().driftReleased).toBe(false);
  });

  it('counts a tap shorter than a frame', () => {
    finger(1).down(DRIFT).up();
    const c = input.poll();
    expect([c.driftPressed, c.driftReleased, c.driftHeld]).toEqual([true, true, false]);
  });

  it('takes a finger that lands just beside a button', () => {
    // Between DRIFT and Drift boost, which starts 8 pixels higher.
    finger(1).down([DRIFT[0], PLACES.drift[1] - 5]);
    expect(input.poll().driftHeld).toBe(true);
  });

  it('slides from DRIFT to BRAKE, and keeps a button until the next one is reached', () => {
    const right = finger(1).down(DRIFT);
    input.poll();
    right.to([600, 150]);
    expect(input.poll().driftHeld).toBe(true);
    right.to(BRAKE);
    const c = input.poll();
    expect([c.driftHeld, c.driftReleased, c.brake, c.reverse]).toEqual([false, true, 1, 1]);
    right.up();
    expect(input.poll().brake).toBe(0);
  });

  it('slides up from DRIFT to Drift boost with the drift still held, and back for the next one', () => {
    $('drift-boost').disabled = false;
    const right = finger(1).down(DRIFT);
    input.poll();
    right.to(ON_BOOST);
    let c = input.poll();
    expect([c.driftBoostPressed, c.driftHeld, c.driftReleased]).toEqual([true, true, false]);
    right.to([ON_BOOST[0] + 4, ON_BOOST[1]]);
    expect(input.poll().driftBoostPressed).toBe(false);
    right.to(DRIFT);
    c = input.poll();
    expect([c.driftHeld, c.driftPressed]).toEqual([true, false]);
    right.to(ON_BOOST);
    expect(input.poll().driftBoostPressed).toBe(true);
  });

  it('slides down to DRIFT from a greyed-out Drift boost, whichever element gets the finger', () => {
    expect($('drift-boost').disabled).toBe(true);
    // The button itself, or the layer behind it: the stylesheet lets the finger through.
    for (const [id, element] of [[1, $('drift-boost')], [2, layer()]]) {
      const thumb = finger(id).down([780, 262], element);
      let c = input.poll();
      expect([c.driftHeld, c.driftPressed, c.driftBoostPressed, c.steer]).toEqual([false, false, false, 0]);
      thumb.to(DRIFT);
      c = input.poll();
      expect([c.driftHeld, c.driftPressed]).toEqual([true, true]);
      thumb.up();
      input.poll();
    }
  });

  it('leaves the item and pause buttons to themselves', () => {
    finger(1).down([780, 190], $('item-hud'));
    const c = input.poll();
    expect([c.steer, c.driftHeld, c.brake]).toEqual([0, false, 0]);
    expect(captured.size).toBe(0);
  });

  it('shows FIRE for the Barrage only, and not in a time trial', () => {
    expect(button('fire').hidden).toBe(true);
    race = { ...race, car: 'barrage' };
    input.poll();
    expect(button('fire').hidden).toBe(false);
    finger(1).down(FIRE);
    const c = input.poll();
    expect([c.blasters, c.blastersPressed]).toEqual([true, true]);
    race = { ...race, mode: 'trial' };
    input.poll();
    expect(button('fire').hidden).toBe(true);
  });
});

describe('accelerating', () => {
  it('goes by itself after GO, and braking beats it, also from the keyboard', () => {
    expect(input.poll().throttle).toBe(1);
    const right = finger(1).down(BRAKE);
    let c = input.poll();
    expect([c.throttle, c.brake, c.reverse]).toEqual([0, 1, 1]);
    right.up();
    expect(input.poll().throttle).toBe(1);
    // The merge itself: an automatic throttle gives way to any brake, not only the BRAKE button.
    input.attachTouch({ on: true, yield() {}, release() {}, read: () => ({ steer: 0, pitch: 0, auto: true, held: {}, pressed: {}, driftReleased: false }) });
    expect(input.poll().throttle).toBe(1);
    key('keydown', 'KeyS');
    c = input.poll();
    expect([c.throttle, c.reverse]).toEqual([0, 1]);
  });

  it('is a GAS button when the player turned that off, and the choice is saved', () => {
    expect(button('gas').hidden).toBe(true);
    input.settings.touchAuto = false;
    input.save();
    expect(input.poll().throttle).toBe(0);
    expect(button('gas').hidden).toBe(false);
    button('brake').getBoundingClientRect = () => box([648, 216, 64]);
    finger(1).down(GAS);
    expect(input.poll().throttle).toBe(1);
    const again = createInput();
    expect(again.settings.touchAuto).toBe(false);
    again.restore();
    expect(again.settings.touchAuto).toBe(true);
    again.destroy();
  });
});

describe('the countdown', () => {
  beforeEach(() => { race.countdown = 2; input.poll(); });

  it('turns DRIFT into REV: throttle, and no drift', () => {
    expect(button('drift').textContent).toBe('REV');
    expect(input.poll().throttle).toBe(0);
    const right = finger(1).down(DRIFT);
    let c = input.poll();
    expect([c.throttle, c.driftHeld, c.driftPressed]).toEqual([1, false, false]);
    right.up();
    c = input.poll();
    expect([c.throttle, c.driftReleased]).toEqual([0, false]);
  });

  it('GO with the finger still down starts no drift, and the next press does', () => {
    const right = finger(1).down(DRIFT);
    input.poll();
    race.countdown = 0;
    let c = input.poll();
    expect([c.throttle, c.driftHeld, c.driftPressed]).toEqual([1, false, false]);
    expect(button('drift').textContent).toBe('DRIFT');
    right.up();
    expect(input.poll().driftReleased).toBe(false);
    finger(2).down(DRIFT);
    c = input.poll();
    expect([c.driftHeld, c.driftPressed]).toEqual([true, true]);
  });

  it('a finger that lands right at GO, before the next frame, is a drift', () => {
    race.countdown = 0;
    finger(1).down(DRIFT);
    expect(input.poll().driftPressed).toBe(true);
  });
});

describe('when the fingers are taken away', () => {
  const hold = () => {
    const both = [finger(1).down([200, 300]).to([260, 300]), finger(2).down(DRIFT)];
    expect(input.poll().driftHeld).toBe(true);
    return both;
  };
  const still = () => { const c = input.poll(); return [c.steer, c.driftHeld, c.driftPressed, c.brake]; };

  it('a cancelled finger and a lost capture let go', () => {
    const left = finger(1).down([200, 300]).to([260, 300]), right = finger(2).down(DRIFT);
    input.poll();
    left.cancel();
    right.lose();
    expect(still()).toEqual([0, false, false, 0]);
  });

  it.each([
    ['a blur', () => window.dispatchEvent(new Event('blur'))],
    ['a turned phone', () => window.dispatchEvent(new Event('orientationchange'))],
    ['release()', () => touch.release()],
    ['a panel over the race', () => { race.driving = false; input.poll(); race.driving = true; }],
    ['blocked input', () => { input.block(true); input.block(false); }],
  ])('%s forgets every finger, and one still on the glass does nothing until it lands again', (_, take) => {
    const [left, right] = hold();
    take();
    expect(still()).toEqual([0, false, false, 0]);
    left.to([140, 300]);
    right.to(BRAKE).to(DRIFT);
    expect(still()).toEqual([0, false, false, 0]);
    right.up().down(DRIFT);
    expect(input.poll().driftPressed).toBe(true);
  });

  it('forgets them when the last finger leaves the glass, whatever events were lost', () => {
    hold();
    const end = new Event('touchend');
    end.touches = [];
    window.dispatchEvent(end);
    expect(still().slice(0, 2)).toEqual([0, false]);
  });

  it('gives nothing while input is blocked or nobody drives', () => {
    input.block(true);
    finger(1).down(DRIFT);
    let c = input.poll();
    expect([c.throttle, c.driftHeld]).toEqual([0, false]);
    input.block(false);
    race.driving = false;
    c = input.poll();
    expect(c.throttle).toBe(0);
    finger(2).down(BRAKE);
    race.driving = true;
    expect(input.poll().brake).toBe(0);
  });
});

describe('which controls are on the screen', () => {
  it('shows them from the start on a phone, and hides them for a key until the next touch', () => {
    expect(root.dataset.touch).toBe('on');
    finger(1).down([200, 300]).to([260, 300]);
    key('keydown', 'KeyA');
    expect(root.dataset.touch).toBe(undefined);
    let c = input.poll();
    expect([c.steer, c.throttle, input.deviceName]).toEqual([-1, 0, 'Keyboard']);
    key('keyup', 'KeyA');
    finger(2).down(DRIFT);
    c = input.poll();
    expect([root.dataset.touch, c.driftHeld, c.throttle]).toEqual(['on', true, 1]);
  });

  it('stays hidden on a computer until a finger drives, and ignores the mouse', () => {
    start(TOUCH_LAPTOP);
    input.poll();
    expect(root.dataset.touch).toBe(undefined);
    finger(1, 'mouse').down(DRIFT);
    expect([root.dataset.touch, input.poll().driftHeld]).toEqual([undefined, false]);
    finger(2).down(DRIFT);
    expect([root.dataset.touch, input.poll().driftHeld]).toEqual(['on', true]);
  });

  it('stays hidden on a computer when the finger only taps a HUD button, and the kart stays with the keys', () => {
    for (const id of ['pause', 'item-hud', 'drift-boost']) {
      start(TOUCH_LAPTOP);
      input.poll();
      finger(1).down([780, 20], $(id)).up();
      const c = input.poll();
      expect([id, root.dataset.touch, c.throttle, c.steer, input.deviceName]).toEqual([id, undefined, 0, 0, 'Keyboard']);
    }
    // Once a finger drives, the item button does not take that away.
    finger(1).down(DRIFT);
    finger(2).down([780, 190], $('item-hud'));
    expect([root.dataset.touch, input.poll().driftHeld]).toEqual(['on', true]);
  });

  it('comes back on a phone with a tap on a HUD button', () => {
    for (const id of ['pause', 'item-hud', 'drift-boost']) {
      key('keydown', 'KeyA');
      key('keyup', 'KeyA');
      expect(root.dataset.touch).toBe(undefined);
      finger(1).down([780, 20], $(id)).up();
      expect([id, root.dataset.touch, input.poll().throttle]).toEqual([id, 'on', 1]);
    }
  });

  it('gives way to a gamepad, and does not call it lost when a thumb takes over', () => {
    pads = [pad([0])];
    let c = input.poll();
    expect([root.dataset.touch, c.throttle, input.deviceName]).toEqual([undefined, 1, 'Pad']);
    pads = [pad()];
    input.poll();
    finger(1).down(DRIFT);
    expect(input.poll().driftHeld).toBe(true);
    pads = [null];
    c = input.poll();
    expect([c.padLost, c.driftHeld]).toEqual([false, true]);
  });

  it('starts without them on a phone with a gamepad', () => {
    pads = [pad()];
    delete root.dataset.touch;
    start();
    expect(root.dataset.touch).toBe(undefined);
  });

  it('blocks pinch and the long-press menu, but lets a zoomed page zoom back out', () => {
    const sent = (type) => { const event = new Event(type, { bubbles: true, cancelable: true }); layer().dispatchEvent(event); return event.defaultPrevented; };
    expect(['gesturestart', 'gesturechange', 'touchstart', 'contextmenu'].map(sent)).toEqual([true, true, true, true]);
    vi.stubGlobal('visualViewport', { scale: 2, addEventListener() {}, removeEventListener() {} });
    start();
    expect(root.hasAttribute('data-zoomed')).toBe(true);
    expect(['gesturestart', 'touchstart'].map(sent)).toEqual([false, false]);
  });
});
