import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInput, keyNames } from '../src/input.js';

// Keys and pads across a menu (INPUT-1) and a pad that goes away (INPUT-3).
let input;
let pads;
const key = (type, code, extra = {}) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, ...extra }));
const pad = (index, held = []) => ({
  id: 'Pad ' + index, index, connected: true, axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })),
});

beforeEach(() => {
  localStorage.clear();
  pads = [];
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  input = createInput();
});
afterEach(() => {
  input.destroy();
  vi.unstubAllGlobals();
});

describe('the key that closes a menu (INPUT-1)', () => {
  it('is spent, while a held throttle stays down', () => {
    key('keydown', 'KeyW');
    expect(input.poll().throttle).toBe(1);
    key('keydown', 'Escape');
    input.consume('Escape');
    let c = input.poll();
    expect(c.pausePressed).toBe(false);
    expect(c.throttle).toBe(1);
    // Holding Esc sends repeats: they must not pause again.
    key('keydown', 'Escape', { repeat: true });
    expect(input.poll().pausePressed).toBe(false);
    key('keyup', 'Escape');
    input.poll();
    key('keydown', 'Escape');
    expect(input.poll().pausePressed).toBe(true);
    key('keyup', 'KeyW');
    expect(input.poll().throttle).toBe(0);
  });
});

describe('a page that goes out of sight', () => {
  it('lets go of every key, also when the phone never says the key went up', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyA');
    expect(input.poll().throttle).toBe(1);
    const hide = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    hide.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(input.poll()).toMatchObject({ throttle: 0, steer: 0 });
    hide.mockRestore();
  });
});

describe('losing the controller (INPUT-3)', () => {
  it('reports the pad that was driving, once', () => {
    pads = [pad(0, [0])];
    expect(input.poll().padLost).toBe(false);
    pads = [null];
    expect(input.poll().padLost).toBe(true);
    expect(input.poll().padLost).toBe(false);
  });

  it('ignores an unused second pad', () => {
    pads = [pad(0, [0]), pad(1)];
    input.poll();
    pads = [pad(0, [0]), null];
    expect(input.poll().padLost).toBe(false);
  });

  it('reports the driving pad even when another one is still connected', () => {
    pads = [pad(0, [0]), pad(1)];
    input.poll();
    pads = [null, pad(1)];
    expect(input.poll().padLost).toBe(true);
  });

  it('leaves a keyboard player alone', () => {
    pads = [pad(0, [0])];
    input.poll();
    pads = [pad(0)];
    key('keydown', 'KeyW');
    input.poll();
    pads = [];
    expect(input.poll().padLost).toBe(false);
  });
});

it('names the real keys for the help panel (UI-6)', () => {
  expect(keyNames('pause')).toBe('Esc / P');
  expect(keyNames('distance')).toBe('C');
  expect(keyNames('item')).toBe('Space');
});
