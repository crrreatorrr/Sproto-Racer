import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { holdButton, secondFingerTap } from '../src/hud-touch.js';

/** The parts of a DOM button these helpers use, with the browser's pointer-capture bookkeeping. */
function fakeButton() {
  const captured = new Set();
  return {
    setPointerCapture: (id) => captured.add(id),
    hasPointerCapture: (id) => captured.has(id),
    drop: (id) => captured.delete(id),
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 50 }),
  };
}

function pointer(over = {}) {
  return {
    button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true,
    clientX: 10, clientY: 10, preventDefault() {}, ...over,
  };
}

const second = (over = {}) => pointer({ pointerId: 2, isPrimary: false, ...over });

function held(press) {
  const log = [];
  const button = fakeButton();
  const handle = holdButton(button, {
    press: press ?? (() => { log.push('press'); }),
    release: () => log.push('release'),
    abort: () => log.push('abort'),
  });
  return { button, handle, log };
}

describe('a held HUD button', () => {
  it('takes a second finger while another is down elsewhere', () => {
    const { button, log } = held();
    button.onpointerdown(second());
    assert.deepEqual(log, ['press']);
    assert.equal(button.hasPointerCapture(2), true);
    button.onpointerup(second());
    assert.deepEqual(log, ['press', 'release']);
  });

  it('releases on pointer up, cancel and lost capture, once', () => {
    for (const end of ['onpointerup', 'onpointercancel', 'onlostpointercapture']) {
      const { button, log } = held();
      button.onpointerdown(second());
      button[end](second());
      button.onlostpointercapture(second());
      assert.deepEqual(log, ['press', 'release'], end);
    }
  });

  it('ignores another pointer ending, and a second finger on the same button', () => {
    const { button, log } = held();
    button.onpointerdown(pointer());
    button.onpointerdown(second());
    button.onpointerup(second());
    button.onpointercancel(second());
    assert.deepEqual(log, ['press']);
    button.onpointerup(pointer());
    assert.deepEqual(log, ['press', 'release']);
  });

  it('does not stay stuck when the browser dropped the capture without saying so', () => {
    const { button, log } = held();
    button.onpointerdown(pointer());
    button.drop(1);
    button.onpointerdown(second());
    button.onpointerup(second());
    assert.deepEqual(log, ['press', 'press', 'release']);
  });

  it('cancel() aborts a held press, and the late pointer up does nothing', () => {
    const { button, handle, log } = held();
    handle.cancel();
    assert.deepEqual(log, []);
    button.onpointerdown(second());
    handle.cancel();
    button.onpointerup(second());
    button.onlostpointercapture(second());
    assert.deepEqual(log, ['press', 'abort']);
  });

  it('holds nothing when the press is refused', () => {
    const { button, handle, log } = held(() => false);
    button.onpointerdown(pointer());
    handle.cancel();
    button.onpointerup(pointer());
    assert.equal(button.hasPointerCapture(1), false);
    assert.deepEqual(log, []);
  });

  it('keeps mouse and pen as before: left button of the primary pointer only', () => {
    for (const pointerType of ['mouse', 'pen']) {
      const { button, log } = held();
      button.onpointerdown(pointer({ pointerType, isPrimary: false }));
      button.onpointerdown(pointer({ pointerType, button: 2 }));
      assert.deepEqual(log, []);
      button.onpointerdown(pointer({ pointerType }));
      assert.deepEqual(log, ['press']);
    }
  });
});

describe('a second finger on a click button', () => {
  function tapper() {
    let taps = 0;
    const button = fakeButton();
    const handle = secondFingerTap(button, () => { taps++; });
    return { button, handle, taps: () => taps };
  }

  it('acts on release, because the browser sends no click for it', () => {
    const { button, taps } = tapper();
    button.onpointerdown(second());
    assert.equal(taps(), 0);
    button.onpointerup(second());
    assert.equal(taps(), 1);
    button.onpointerup(second());
    assert.equal(taps(), 1);
  });

  it('leaves the first finger, mouse and pen to click', () => {
    const { button, taps } = tapper();
    for (const event of [pointer(), pointer({ pointerType: 'mouse' }), pointer({ pointerType: 'pen' })]) {
      button.onpointerdown(event);
      button.onpointerup(event);
    }
    assert.equal(taps(), 0);
  });

  it('does nothing after sliding off, a cancel, lost capture or cancel()', () => {
    const { button, handle, taps } = tapper();
    button.onpointerdown(second());
    button.onpointerup(second({ clientX: 140 }));
    for (const stop of [
      () => button.onpointercancel(second()),
      () => button.onlostpointercapture(second()),
      () => handle.cancel(),
    ]) {
      button.onpointerdown(second());
      stop();
      button.onpointerup(second());
    }
    assert.equal(taps(), 0);
  });
});
