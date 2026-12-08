import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRESETS, readBinding } from '../src/input.js';

function pad({ buttons = {}, axes = [0, 0, 0, 0] } = {}) {
  const list = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  for (const [index, value] of Object.entries(buttons)) {
    list[index] = typeof value === 'object' ? value : { pressed: value >= 0.5, touched: value > 0, value };
  }
  return { id: 'Test pad', index: 0, connected: true, axes, buttons: list };
}

describe('gamepad bindings', () => {
  it('ignores a trigger that rests a little above zero', () => {
    // Trigger Drive puts the throttle on RT (b7) and the brake on LT (b6).
    assert.equal(PRESETS.triggers.throttle, 'b7');
    assert.equal(readBinding(pad({ buttons: { 7: 0.05 } }), 'b7'), 0);
    assert.equal(readBinding(pad({ buttons: { 6: 0.06 } }), 'b6'), 0);
  });

  it('rescales the rest of the trigger travel so full is still full', () => {
    assert.equal(readBinding(pad({ buttons: { 7: 1 } }), 'b7'), 1);
    const half = readBinding(pad({ buttons: { 7: 0.5 } }), 'b7');
    assert.ok(Math.abs(half - 0.47) < 0.01, `half travel gave ${half}`);
    const light = readBinding(pad({ buttons: { 6: 0.3 } }), 'b6');
    assert.ok(light > 0.2 && light < 0.3, `light brake gave ${light}`);
  });

  it('keeps digital buttons at 0 or 1', () => {
    assert.equal(readBinding(pad({ buttons: { 0: 1 } }), 'b0'), 1);
    assert.equal(readBinding(pad({ buttons: { 0: 0 } }), 'b0'), 0);
    // Some pads report a pressed button with no analog value.
    assert.equal(readBinding(pad({ buttons: { 3: { pressed: true, touched: true, value: 0 } } }), 'b3'), 1);
  });

  it('leaves the stick deadzone as it was', () => {
    assert.equal(readBinding(pad({ axes: [0.1, 0, 0, 0] }), 'a0+'), 0);
    assert.equal(readBinding(pad({ axes: [1, 0, 0, 0] }), 'a0+'), 1);
    assert.equal(readBinding(pad({ axes: [-1, 0, 0, 0] }), 'a0-'), 1);
  });
});
