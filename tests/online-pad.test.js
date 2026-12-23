import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { modalPadAction } from '../src/hub/portal.js';

// The gamepad on the online screens. They say where their controls stand (`boxes`); no other panel does.
const A = 0, B = 1, UP = 2, DOWN = 3, LEFT = 4, RIGHT = 5;
const edges = (...on) => Array.from({ length: 7 }, (_, i) => on.includes(i));
const box = (left, top, width = 130, height = 44) => ({ left, top, right: left + width, bottom: top + height, width, height });
const press = (boxes, index, on, tagName = 'BUTTON', modal = 'online') => modalPadAction({ modal, edges: edges(on), index, count: boxes.length, tagName, boxes });
const FOCUS = (index) => ({ type: 'focus', index });
const NONE = { type: 'none' };

// The lobby: Copy code above, then Ready and Leave room side by side. Leave room is a little taller.
const LOBBY = [box(500, 60), box(330, 250, 160), box(500, 247, 130, 50)];
// The results with four buttons: one across, two side by side, one across.
const RESULTS = [box(20, 400, 330), box(20, 452, 160), box(190, 452, 160), box(20, 504, 330)];

describe('gamepad on the online screens', () => {
  it('moves left and right between buttons that stand side by side, and stops at the ends', () => {
    assert.deepEqual(press(LOBBY, 1, RIGHT), FOCUS(2));
    assert.deepEqual(press(LOBBY, 2, LEFT), FOCUS(1));
    assert.deepEqual(press(LOBBY, 2, RIGHT), NONE);
    assert.deepEqual(press(LOBBY, 1, LEFT), NONE);
    assert.deepEqual(press(LOBBY, 0, LEFT), NONE);
    assert.deepEqual(press(RESULTS, 1, RIGHT, 'BUTTON', 'finish'), FOCUS(2));
    assert.deepEqual(press(RESULTS, 0, RIGHT, 'BUTTON', 'finish'), NONE);
  });

  it('goes to the nearest one of three in a row', () => {
    const row = [box(0, 0), box(140, 0), box(280, 0)];
    assert.deepEqual(press(row, 0, RIGHT), FOCUS(1));
    assert.deepEqual(press(row, 2, LEFT), FOCUS(1));
  });

  it('reaches every control with up and down, in reading order and round again', () => {
    for (const boxes of [LOBBY, RESULTS]) {
      for (const [on, order] of [[DOWN, 1], [UP, -1]]) {
        let index = 0;
        const seen = boxes.map(() => (index = press(boxes, index, on).index));
        assert.deepEqual(seen, boxes.map((_, i) => ((i + 1) * order + boxes.length) % boxes.length));
      }
    }
  });

  it('goes on from the circuit list with A, and still changes it with left and right', () => {
    const create = [box(20, 60, 330), box(20, 110, 330), box(20, 160, 330)];
    assert.deepEqual(press(create, 0, A, 'SELECT'), FOCUS(1));
    assert.deepEqual(press(create, 0, RIGHT, 'SELECT'), { type: 'select', direction: 1 });
    assert.deepEqual(press(create, 0, LEFT, 'SELECT'), { type: 'select', direction: -1 });
    assert.deepEqual(press(create, 1, A), { type: 'click' });
    assert.deepEqual(press(create, 0, B, 'SELECT'), { type: 'close' });
  });

  it('leaves every other panel as it was', () => {
    const other = (on, tagName = 'BUTTON') => modalPadAction({ modal: 'settings', edges: edges(on), index: 0, count: 3, tagName });
    assert.deepEqual(other(LEFT), NONE);
    assert.deepEqual(other(RIGHT), NONE);
    assert.deepEqual(other(A, 'SELECT'), NONE);
    assert.deepEqual(other(A, 'INPUT'), NONE);
  });
});
