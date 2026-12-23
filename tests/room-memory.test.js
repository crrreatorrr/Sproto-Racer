// What a tab keeps about its online room through a reload (src/online/room-memory.js).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRoomMemory } from '../src/online/room-memory.js';

const storage = (start = {}) => {
  const items = new Map(Object.entries(start));
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => { items.set(key, value); }, removeItem: (key) => { items.delete(key); } };
};
const KEY = 'sproto.online.room';
const PLACE = { matchId: 'a.b', code: 'ABC234', kind: 'private', inRace: true };

describe('the room a tab remembers', () => {
  it('comes back after a reload and goes when it is cleared', () => {
    const tab = storage();
    createRoomMemory(tab).write(PLACE);
    assert.deepEqual(createRoomMemory(tab).read(), PLACE);
    createRoomMemory(tab).clear();
    assert.equal(createRoomMemory(tab).read(), null);
    assert.equal(tab.items.size, 0);
  });

  it('is forgotten when no race can last that long', () => {
    let now = 1000;
    const memory = createRoomMemory(storage(), () => now);
    memory.write(PLACE);
    now += 15 * 60 * 1000 - 1;
    assert.ok(memory.read());
    now += 1;
    assert.equal(memory.read(), null);
  });

  it('takes nothing but a room out of the storage, and lives without one', () => {
    for (const text of ['', 'null', '7', '[]', '{', '{"matchId":7,"at":1}', '{"matchId":"a"}']) {
      assert.equal(createRoomMemory(storage({ [KEY]: text }), () => 2).read(), null, text);
    }
    const odd = createRoomMemory(storage({ [KEY]: '{"matchId":"a","code":{},"kind":"x","inRace":"yes","at":1}' }), () => 2);
    assert.deepEqual(odd.read(), { matchId: 'a', code: null, kind: 'quick', inRace: false });
    const none = createRoomMemory(undefined);
    none.write(PLACE);
    none.clear();
    assert.equal(none.read(), null);
  });
});
