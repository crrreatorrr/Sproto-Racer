import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { restartKeyAction } from '../src/restart-key.js';

describe('restart key (R, or the pad button bound to Restart)', () => {
  it('asks before it ends a Quick Race or a Time Trial', () => {
    assert.equal(restartKeyAction('race'), 'confirm');
    assert.equal(restartKeyAction('trial'), 'confirm');
  });

  it('still restarts the sector at once in Test Drive', () => {
    assert.equal(restartKeyAction('test'), 'restart');
  });

  it('asks for any mode it does not know', () => {
    assert.equal(restartKeyAction(undefined), 'confirm');
  });
});
