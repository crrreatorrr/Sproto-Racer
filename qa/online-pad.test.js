// @vitest-environment-options { "url": "http://127.0.0.1:5320/?perf=1&mute=1&quality=low&shadows=off" }
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeRoomCode, ROOM_ALPHABET } from '../src/net/protocol.js';
import { bindOnlineScreen, onlineScreenHtml, patchOnlineScreen } from '../src/online/screens.js';

// The online screens with a gamepad and nothing else: spelling a room code in its field
// (src/online/code-pad.js), then the same and the other screens on the real page, where menuPad in
// src/main.js hands the presses out. The flow is a stand-in, as in online-page.test.js.
const flow = vi.hoisted(() => ({ calls: [], options: null }));
vi.mock('../src/online/flow.js', () => ({
  createOnlineFlow(options) {
    flow.options = options;
    const quiet = ['frame', 'close', 'resume'];
    return new Proxy({}, { get: (_, name) => (...args) => { if (!quiet.includes(name)) flow.calls.push([name, ...args]); } });
  },
}));
vi.mock('three', async (importOriginal) => {
  const THREE = await importOriginal();
  class FakeRenderer {
    constructor() {
      this.domElement = document.createElement('canvas');
      this.shadowMap = {};
      this.info = { render: { calls: 0, triangles: 0, frame: 0 }, memory: { geometries: 0, textures: 0 }, programs: [] };
      this.capabilities = { isWebGL2: true, maxTextureSize: 4096, maxAnisotropy: 1, getMaxAnisotropy: () => 1 };
      this.properties = { get: () => ({}) };
    }
    getPixelRatio() { return 1; }
    getSize(target) { return target.set(1, 1); }
    getContextAttributes() { return {}; }
    compileAsync(root) { return Promise.resolve(root); }
    getRenderTarget() { return null; }
  }
  for (const name of ['setPixelRatio', 'setSize', 'render', 'compile', 'initTexture', 'setRenderTarget', 'setClearColor', 'clear', 'dispose']) FakeRenderer.prototype[name] = () => {};
  return { ...THREE, WebGLRenderer: FakeRenderer };
});

const A = 0, B = 1, UP = 2, DOWN = 3, LEFT = 4, RIGHT = 5;
const VIEW = {
  screen: 'code', kind: null, message: null, racer: { car: 'Apex', driver: 'Sproto' }, playersOnline: null,
  courses: [{ id: 'track01', name: 'Test Track 01' }, { id: 'track02', name: 'Test Track 02' }], courseId: 'track01',
  codeText: '', seconds: 0, room: null, players: [], courseReady: true, saidReady: false, connection: 'ok', note: '', results: null,
};
const ROOM = { code: 'ABC234', courseId: 'track02', courseName: 'Test Track 02', laps: 1, seats: 6 };
const RESULTS = { place: 1, racers: 6, time: '1:20.000', laps: 1, rows: [{ place: 1, name: 'Nova', car: 'Apex', time: '1:20.000', me: true, cpu: false }] };
const field = () => document.querySelector('#room-code-field');
const help = () => document.querySelector('#room-code-pad').textContent;
const said = () => document.querySelector('#room-code-said').textContent;
/** The letter that is being chosen: the page shows it selected. */
const current = () => field().value.slice(field().selectionStart, field().selectionEnd);

describe('spelling a room code with a gamepad', () => {
  let root, join, now;
  const show = (more = {}, pad = true) => {
    document.body.innerHTML = `<div id="overlay"${pad ? ' data-pad' : ''}><section class="panel"></section></div>`;
    root = document.querySelector('.panel');
    root.innerHTML = onlineScreenHtml({ ...VIEW, ...more });
    bindOnlineScreen(root, { ...VIEW, ...more }, { join });
  };
  const flags = (on) => Array.from({ length: 7 }, (_, i) => on.includes(i));
  /** One frame as menuPad sees it. True when the field took it. */
  const frame = (fresh, held = fresh, ms = 16) => field().padPress(flags(fresh), flags(held), (now += ms));
  const tap = (...on) => { const taken = on.map((button) => { const used = frame([button]); frame([]); return used; }); return taken.at(-1); };
  /** Up or down, whichever is shorter, until the letter is there. */
  const turnTo = (letter) => { for (let i = 0; i < 31 && current() !== letter; i += 1) tap(UP); expect(current()).toBe(letter); };
  beforeEach(() => { join = vi.fn(); now = 1000; });

  it('spells and joins a whole code with nothing but the pad', () => {
    show();
    expect(tap(A)).toBe(true);
    expect([field().value, current()]).toEqual(['A', 'A']);
    [...'K7WZ2Q'].forEach((letter, i) => {
      expect(field().selectionStart).toBe(i);
      turnTo(letter);
      expect(join).not.toHaveBeenCalled();
      tap(A);
    });
    expect(join.mock.calls).toEqual([['K7WZ2Q']]);
    expect(normalizeRoomCode('K7WZ2Q')).toBe('K7WZ2Q');
  });

  it('turns through every letter of the code alphabet, and only those, both ways round', () => {
    show();
    tap(A);
    const up = Array.from({ length: 31 }, () => { tap(UP); return current(); });
    expect(up.slice(0, 2)).toEqual(['B', 'C']);
    expect([...up].sort().join('')).toBe(ROOM_ALPHABET);
    expect(current()).toBe('A');
    tap(DOWN);
    expect(current()).toBe('9');
  });

  it('goes back and forth between places and keeps the letters', () => {
    show();
    tap(A, UP, RIGHT, UP, UP, RIGHT);
    expect([field().value, field().selectionStart]).toEqual(['BCA', 2]);
    tap(LEFT, LEFT);
    expect(current()).toBe('B');
    expect(tap(LEFT)).toBe(true);
    expect(current()).toBe('B');
    tap(DOWN, RIGHT);
    expect([field().value, current()]).toEqual(['ACA', 'C']);
    // Right does not join, however often it is pressed.
    tap(RIGHT, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT);
    expect([field().value, field().selectionStart]).toEqual(['ACAAAA', 5]);
    expect(join).not.toHaveBeenCalled();
  });

  it('stops with B and keeps the letters; B, and the menu, work again after that', () => {
    show();
    expect([B, UP, DOWN, LEFT, RIGHT].map((button) => tap(button))).toEqual([false, false, false, false, false]);
    expect(field().value).toBe('');
    tap(A, A, UP);
    expect(tap(B)).toBe(true);
    expect(field().value).toBe('AB');
    expect(tap(B)).toBe(false);
    expect(tap(DOWN)).toBe(false);
    tap(A);
    expect([field().value, current()]).toEqual(['AB', 'B']);
  });

  it('runs through the letters while up or down is held', () => {
    show();
    tap(A);
    frame([UP]);
    expect(current()).toBe('B');
    frame([], [UP], 300);
    expect(current()).toBe('B');
    for (let i = 0; i < 60; i += 1) frame([], [UP], 16);
    // About ten letters a second: fast enough to cross the alphabet, slow enough to stop on one.
    expect(ROOM_ALPHABET.indexOf(current()) - ROOM_ALPHABET.indexOf('B')).toBeGreaterThanOrEqual(6);
    expect(ROOM_ALPHABET.indexOf(current()) - ROOM_ALPHABET.indexOf('B')).toBeLessThanOrEqual(12);
    const stopped = current();
    frame([]);
    frame([], [], 2000);
    expect(current()).toBe(stopped);
    // A stick pushed up and a little sideways turns the letter and stays at its place.
    frame([UP, RIGHT]);
    expect(field().value).toHaveLength(1);
  });

  it('starts a refused code from its first letter, and mends letters that no code has', () => {
    show({ codeText: 'abc-23o', message: { title: 'That is not a room code', text: 'Six letters.' } });
    tap(A);
    expect([field().value, field().selectionStart, current()]).toEqual(['ABC23O', 0, 'A']);
    tap(A, A, A, A, A);
    expect(current()).toBe('O');
    tap(UP);
    expect(field().value).toBe('ABC23A');
  });

  it('leaves typing alone: a key ends the spelling and replaces the chosen letter', () => {
    show();
    tap(A, A);
    expect(field().value).toBe('AA');
    field().setRangeText('q', field().selectionStart, field().selectionEnd, 'end');
    field().dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(field().value).toBe('AQ');
    expect(tap(UP)).toBe(false);
    expect(field().value).toBe('AQ');
    // So does leaving the field.
    tap(A);
    document.querySelector('#online-join').focus();
    field().focus();
    expect(tap(UP)).toBe(false);
  });

  it('explains itself in one line, only to players with a gamepad, and reads each letter out', () => {
    show({}, false);
    expect(help()).toBe('');
    show();
    expect(help()).toMatch(/controller.*A \/ Cross/);
    expect(field().getAttribute('aria-describedby').split(' ')).toContain('room-code-pad');
    expect(document.querySelector('#room-code-said').getAttribute('role')).toBe('status');
    tap(A);
    expect(help()).toMatch(/^Up and down change the letter.*goes on.*B \/ Circle stops/);
    expect(said()).toBe('1 of 6: A');
    tap(UP);
    expect(said()).toBe('B');
    tap(A);
    expect(said()).toBe('2 of 6: A');
    tap(A, A, A, A);
    expect(help()).toContain('A / Cross joins');
    tap(B);
    expect(help()).toMatch(/controller/);
    // A gamepad that is picked up later brings the line as well.
    show({}, false);
    document.querySelector('#overlay').toggleAttribute('data-pad', true);
    frame([]);
    expect(help()).toMatch(/controller/);
  });

  it('goes on spelling through an update of the screen', () => {
    show();
    tap(A, UP, A);
    const line = help();
    expect(patchOnlineScreen(root, { ...VIEW, message: { title: 'No connection', text: 'Trying again.' } })).toBe(true);
    expect([field().value, help(), said()]).toEqual(['BA', line, '2 of 6: A']);
    tap(UP);
    expect(field().value).toBe('BB');
  });
});

describe('the online screens on the page, with a gamepad', () => {
  const frames = [], $ = (id) => document.getElementById(id);
  const BUTTONS = { [A]: 0, [B]: 1, [UP]: 12, [DOWN]: 13, [LEFT]: 14, [RIGHT]: 15 };
  let time = 0, pads = [];
  const step = () => { time += 1000 / 60; for (const callback of frames.splice(0)) callback(time); };
  const pad = (held) => ({
    id: 'Pad', index: 0, connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: BUTTONS[held] === i, value: BUTTONS[held] === i ? 1 : 0 })),
  });
  const tap = (...on) => { for (const button of on) { pads = [pad(button)]; step(); pads = [pad()]; step(); } };
  const show = (view) => flow.options.onView(view && { ...VIEW, ...view });
  const sent = () => flow.calls.splice(0);
  const focused = () => document.activeElement.id || document.activeElement.textContent;
  // Nothing is laid out here, so the test says where a control stands.
  const stand = (el, left, top, width = 130, height = 44) => { el.getBoundingClientRect = () => ({ left, top, right: left + width, bottom: top + height, width, height }); };

  beforeAll(async () => {
    const ignore = new Proxy({}, {
      get: (target, key) => key in target ? target[key]
        : key === 'measureText' ? (text) => ({ width: String(text).length * 9 })
        : key === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h })
        : key.startsWith?.('create') ? () => ({ addColorStop() {} }) : () => {},
      set: (target, key, value) => { target[key] = value; return true; },
    });
    HTMLCanvasElement.prototype.getContext = (type) => (type === '2d' ? ignore : null);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network here'); }));
    vi.stubGlobal('WebSocket', class { constructor() { throw new Error('no network here'); } });
    vi.stubGlobal('requestAnimationFrame', (callback) => { frames.push(callback); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    HTMLMediaElement.prototype.pause = () => {};
    navigator.getGamepads = () => pads;
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    await import('../src/main.js');
    for (let i = 0; i < 8 && !$('overlay').hidden; i += 1) document.querySelector('#story-next,#stay-racing')?.click();
    expect($('overlay').hidden).toBe(true);
  }, 60_000);
  afterEach(() => { show(null); sent(); });
  afterAll(() => vi.unstubAllGlobals());

  it('spells a code and joins with it, then B leaves only when nothing is being spelled', () => {
    pads = [pad()]; step();
    show({ screen: 'code' });
    expect(help()).toMatch(/controller/);
    tap(A, UP, A, B);
    expect([field().value, sent()]).toEqual(['BA', []]);
    tap(B);
    expect(sent()).toEqual([['back']]);
    tap(A, A, A, A, A);
    expect(sent()).toEqual([]);
    tap(A);
    expect(sent()).toEqual([['join', 'BAAAAA']]);
  });

  it('starts with the field again when the focus was lost', () => {
    show({ screen: 'code' });
    document.querySelector('.online-screen').focus();
    tap(A);
    expect(document.activeElement).toBe(field());
    tap(A);
    expect(field().value).toBe('A');
  });

  it('marks the panel while a gamepad is there, and takes the mark away with it', () => {
    show({ screen: 'code' });
    pads = [pad()]; step();
    expect($('overlay').hasAttribute('data-pad')).toBe(true);
    pads = []; step();
    expect($('overlay').hasAttribute('data-pad')).toBe(false);
  });

  it('picks a circuit and creates the room', () => {
    show({ screen: 'create' });
    expect(focused()).toBe('online-course');
    $('online-course').selectedIndex = 0; // happy-dom says -1 for a `selected` option until it is set
    tap(RIGHT);
    expect($('online-course').value).toBe('track02');
    tap(A);
    expect(focused()).toBe('Create room');
    expect(sent()).toEqual([]);
    tap(A);
    expect(sent()).toEqual([['create', 'track02']]);
  });

  it('moves along the buttons of the lobby and the results', async () => {
    show({ screen: 'lobby', kind: 'private', room: ROOM });
    stand($('online-ready'), 20, 500, 200);
    stand($('online-leave'), 230, 500);
    stand($('copy-code'), 230, 60);
    expect(focused()).toBe('online-ready');
    tap(RIGHT);
    expect(focused()).toBe('online-leave');
    tap(LEFT);
    expect(focused()).toBe('online-ready');
    tap(UP);
    expect(focused()).toBe('copy-code');
    show({ screen: 'results', kind: 'private', room: ROOM, results: RESULTS });
    const [code] = document.querySelectorAll('[data-act="showCode"]');
    stand($('again'), 20, 400, 340);
    stand(code, 20, 452);
    stand($('back-home'), 230, 452);
    // The results ignore presses at first; the guard reads the real clock.
    await new Promise((resolve) => setTimeout(resolve, 900));
    code.focus();
    tap(RIGHT);
    expect(focused()).toBe('back-home');
  });

  it('shows the rows without a control as well: the last control the end of the panel, the first the top', () => {
    show({ screen: 'lobby', kind: 'private', room: ROOM });
    const panel = document.querySelector('#overlay .panel');
    Object.defineProperty(panel, 'scrollHeight', { value: 900, configurable: true });
    tap(DOWN);
    expect([focused(), panel.scrollTop]).toEqual(['online-leave', 900]);
    tap(UP);
    expect([focused(), panel.scrollTop]).toEqual(['online-ready', 900]);
    tap(UP);
    expect([focused(), panel.scrollTop]).toEqual(['copy-code', 0]);
    delete panel.scrollHeight;
  });

  it('changes nothing in the other menus', () => {
    $('graphics').click();
    const list = $('graphics-choice');
    list.focus();
    tap(A);
    expect(document.activeElement).toBe(list);
    const [one, two] = document.querySelectorAll('#overlay button');
    stand(one, 20, 100);
    stand(two, 230, 100);
    one.focus();
    tap(RIGHT);
    expect(document.activeElement).toBe(one);
    tap(B);
    expect($('overlay').hidden).toBe(true);
  });
});
