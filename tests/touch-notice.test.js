import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTouchNotice } from '../src/touch-notice.js';

// TOUCH-1: the game has no touch controls, so a touch-only device is told before the race.

function page({ coarse = true, fine = false, pads = [] } = {}) {
  const win = new EventTarget();
  const media = { '(any-pointer: coarse)': coarse, '(any-pointer: fine)': fine };
  win.matchMedia = (query) => ({ get matches() { return media[query] ?? false; }, addEventListener() {} });
  win.navigator = { getGamepads: () => pads };
  const element = { hidden: true };
  const notice = createTouchNotice(element, win);
  const press = (code, target = null) => {
    const event = new Event('keydown');
    event.code = code;
    event.composedPath = () => [target ?? {}, win];
    win.dispatchEvent(event);
  };
  return { win, media, element, notice, press };
}
const field = { closest: () => true };

describe('the notice for touch-only devices (TOUCH-1)', () => {
  it('shows on a phone or tablet with nothing else', () => {
    assert.equal(page().element.hidden, false);
    assert.equal(page({ pads: [null, null] }).element.hidden, false);
  });

  it('never shows with a mouse, trackpad or controller', () => {
    assert.equal(page({ coarse: false, fine: true }).element.hidden, true);
    assert.equal(page({ coarse: true, fine: true }).element.hidden, true, 'a laptop with a touchscreen');
    assert.equal(page({ pads: [{ connected: true }] }).element.hidden, true);
  });

  it('goes at the first key and stays away', () => {
    const { element, notice, press } = page();
    press('KeyW');
    assert.equal(element.hidden, true);
    notice.check();
    assert.equal(element.hidden, true);
  });

  it('goes when a controller connects and stays away after it leaves', () => {
    const { win, element, notice } = page();
    win.dispatchEvent(new Event('gamepadconnected'));
    assert.equal(element.hidden, true);
    notice.check();
    assert.equal(element.hidden, true);
  });

  it('does not take an on-screen keyboard for a real one', () => {
    const { element, press } = page();
    press('KeyA', field);
    press('');
    assert.equal(element.hidden, false);
  });

  it('follows a mouse that is attached later', () => {
    const { media, element, notice } = page();
    media['(any-pointer: fine)'] = true;
    notice.check();
    assert.equal(element.hidden, true);
  });
});
