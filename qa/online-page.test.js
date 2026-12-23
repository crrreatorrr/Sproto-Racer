// @vitest-environment-options { "url": "http://127.0.0.1:5320/?perf=1&mute=1&quality=low&shadows=off" }
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createLoopbackRace } from '../src/online-dev.js';

// Online races on the real page (src/main.js), on the same stand-ins as page-smoke.test.js: the
// menu entry, the panels, the change to the race screen, the results and the ways out. What to show
// next is the flow's business (tests/online-flow.test.js), so a stand-in flow says it here. The race
// itself is real: the match host and this player's rollback client, inside the page.

const flow = vi.hoisted(() => ({ calls: [], options: null, feedback: null }));
vi.mock('../src/online/flow.js', () => ({
  createOnlineFlow(options) {
    flow.options = options;
    const names = ['open', 'close', 'frame', 'find', 'showCreate', 'create', 'showCode', 'join', 'cancel', 'ready', 'leave', 'back', 'retry', 'again'];
    return Object.fromEntries(names.map((name) => [name, (...args) => { if (name !== 'frame' && name !== 'close') flow.calls.push([name, ...args]); }]));
  },
}));

// The feedback window takes a picture of the page, which this environment cannot. Its hold on the page is enough here.
vi.mock('../src/feedback.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, installRaceFeedback(host) { flow.feedback = host; return real.installRaceFeedback(host); } };
});

vi.mock('three', async (importOriginal) => {
  const THREE = await importOriginal();
  // Answers every renderer call the page and its modules make; records what it drew.
  class FakeRenderer {
    constructor(params = {}) {
      this.domElement = document.createElement('canvas');
      this.params = params;
      this.shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: THREE.PCFShadowMap };
      this.info = { render: { calls: 0, triangles: 0, frame: 0 }, memory: { geometries: 0, textures: 0 }, programs: [] };
      this.capabilities = { isWebGL2: true, maxTextureSize: 4096, maxAnisotropy: 1, getMaxAnisotropy: () => 1 };
      this.properties = { get: () => ({}) };
      this.renders = 0;
      this.target = null;
      this.pixelRatio = 1;
    }
    setPixelRatio(ratio) { this.pixelRatio = ratio; }
    getPixelRatio() { return this.pixelRatio; }
    setSize(width, height) { this.domElement.width = width; this.domElement.height = height; }
    getSize(target) { return target.set(this.domElement.width, this.domElement.height); }
    getContextAttributes() { return { antialias: !!this.params.antialias }; }
    render() { this.renders += 1; this.info.render.frame += 1; }
    compile() {}
    compileAsync(root) { return Promise.resolve(root); }
    initTexture() {}
    setRenderTarget(target) { this.target = target; }
    getRenderTarget() { return this.target; }
    setClearColor() {}
    clear() {}
    dispose() {}
  }
  return { ...THREE, WebGLRenderer: FakeRenderer };
});

const network = [];
const frames = [];

// happy-dom has no 2D canvas; kart plates, signs and the minimap only need the calls to exist.
function mockCanvas2d() {
  const proto = globalThis.HTMLCanvasElement?.prototype;
  if (!proto || proto.__racerMocked) return;
  const original = proto.getContext;
  const gradient = { addColorStop() {} };
  const ignore = new Proxy({}, {
    get: (target, key) => key in target ? target[key]
      : key === 'measureText' ? (text) => ({ width: String(text).length * 9 })
      : key === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h })
      : key.startsWith?.('create') ? () => gradient : () => {},
    set: (target, key, value) => { target[key] = value; return true; },
  });
  proto.getContext = function getContext(type, ...args) {
    return type === '2d' ? ignore : original ? original.call(this, type, ...args) : null;
  };
  proto.__racerMocked = true;
}

/** Run `n` frames of the page's own loop, `ms` apart. Returns any error a frame threw. */
function step(n = 1, ms = 1000 / 60) {
  for (let i = 0; i < n; i += 1) {
    const due = frames.splice(0);
    const now = (step.now += ms);
    for (const callback of due) callback(now);
  }
}
step.now = 0;

// The page's own loop is `frame` in main.js; the hub SDK's feedback tool samples frames too.
const pageLoops = () => frames.filter((callback) => callback.name === 'frame').length;
const $ = (id) => document.getElementById(id);
const overlay = () => ($('overlay').hidden ? '' : $('overlay').dataset.panel);
const race = () => window.__sprotoRace?.runner?.world?.state ?? null;
const key = (code, target = window) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
  target.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));
};
function dismissStory() {
  for (let i = 0; i < 8 && overlay() === 'story'; i += 1) (document.querySelector('#story-next') ?? document.querySelector('#stay-racing'))?.click();
}

beforeAll(async () => {
  mockCanvas2d();
  const block = (kind) => function blocked(url) { network.push(`${kind} ${url}`); throw new Error(`network blocked in the page smoke test: ${url}`); };
  vi.stubGlobal('fetch', vi.fn(async (url) => block('fetch')(String(url?.url ?? url))));
  vi.stubGlobal('WebSocket', class { constructor(url) { block('ws')(url); } });
  vi.stubGlobal('XMLHttpRequest', class { open(method, url) { block('xhr')(url); } send() {} setRequestHeader() {} });
  vi.stubGlobal('requestAnimationFrame', (callback) => { frames.push(callback); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  HTMLMediaElement.prototype.play = function play() { return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = function pause() {};
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  await import('../src/main.js');
}, 60_000);

afterAll(() => {
  vi.unstubAllGlobals();
});

const COURSES = [{ id: 'track01', name: 'Test Track 01' }, { id: 'track02', name: 'Test Track 02' }];
const VIEW = {
  screen: 'menu', kind: null, message: null, racer: { car: 'Apex', driver: 'Sproto' }, playersOnline: null, courses: COURSES, courseId: 'track01',
  codeText: '', seconds: 0, room: null, players: [], courseReady: false, saidReady: false, connection: 'ok', note: '', results: null,
};
const ROOM = { code: 'ABC234', courseId: 'track02', courseName: 'Test Track 02', laps: 1, seats: 6 };
const RESULTS = { place: 2, racers: 6, time: '1:23.456', laps: 1, rows: [{ place: 1, name: 'Rook', car: 'Apex', time: '1:20.000', me: false, cpu: false }, { place: 2, name: 'Nova', car: 'Apex', time: '1:23.456', me: true, cpu: false }] };
const show = (view) => flow.options.onView(view && { ...VIEW, ...view });
const shown = () => (['online', 'finish'].includes(overlay()) ? document.querySelector('.online-screen')?.dataset.screen : '');
const press = (act) => document.querySelector(`[data-act="${act}"]`).click();
const sent = () => flow.calls.splice(0);

/** Seats this player in a real match on `courseId` and shows the race, as the flow does. */
function startOnlineRace(courseId = 'track02') {
  const match = createLoopbackRace({
    settings: { latencyMs: 20, jitterMs: 0, stallChance: 0, laps: 1, seats: 6, humans: 2 }, courseId, seed: 7,
    hello: { car: 'apex', driver: 'sproto', name: 'Nova' }, createWorld: flow.options.createWorld,
  });
  flow.options.onMatch({ ...match, live: true, runner: match.runner });
  show({ screen: 'lobby', kind: 'private', room: ROOM });
  for (let i = 0; i < 1200 && !match.runner.world; i += 1) {
    match.pump(i * 1000 / 60);
    match.runner.advance(1 / 60, null);
    if (i === 60) match.runner.setReady(true); // a second in: everyone has said hello
  }
  expect(match.runner.world).toBeTruthy();
  show({ screen: 'race', kind: 'private', room: ROOM });
  return match;
}

describe('online races on the page', () => {
  it('opens from the main menu and closes again', () => {
    dismissStory();
    $('race-online').click();
    expect(sent()).toEqual([['open']]);
    show({ screen: 'menu' });
    expect(shown()).toBe('menu');
    expect($('overlay').classList.contains('timing')).toBe(true);
    key('Escape');
    expect(sent()).toEqual([['back']]);
    show(null);
    expect(overlay()).toBe('');
    expect($('lobby').hidden).toBe(false);
  });

  it('keeps the menu keys out of the room code field', () => {
    show({ screen: 'code' });
    const field = $('room-code-field');
    field.focus();
    const left = new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft', bubbles: true, cancelable: true });
    field.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(field);
    field.value = 'abc234';
    $('online-join').click();
    expect(sent()).toEqual([['join', 'ABC234']]);
    show(null);
  });

  it('changes the driver and car, then comes back to the online menu', async () => {
    show({ screen: 'menu' });
    press('changeRacer');
    expect(overlay()).toBe('');
    expect($('garage').hidden).toBe(false);
    show({ screen: 'menu', playersOnline: 3 });
    expect(overlay()).toBe('');
    key('Escape');
    expect($('garage').hidden).toBe(true);
    await Promise.resolve();
    expect(sent()).toEqual([['open']]);
    show(null);
  });

  it('updates a room in place and says why racing is off', () => {
    show({ screen: 'lobby', kind: 'private', room: ROOM });
    const list = document.querySelector('.online-list');
    show({ screen: 'lobby', kind: 'private', room: ROOM, players: [{ key: 'a', name: 'Nova', car: 'Apex', driver: 'Sproto', ready: true, me: true, connected: true }] });
    expect(document.querySelector('.online-list')).toBe(list);
    expect(list.textContent).toContain('Nova');
    show({ screen: 'blocked', message: { code: 'online_off', title: 'Online racing is off', text: 'It is switched off for now.', action: null } });
    expect($('overlay').textContent).toContain('It is switched off for now.');
    show(null);
  });

  it('keeps what happens online out of the way of a feedback note being written', () => {
    show({ screen: 'menu' });
    const focused = document.activeElement, held = flow.feedback.hold();
    show({ screen: 'error', message: { code: 'connection_lost', title: 'No connection', text: 'The line went down.', action: null } });
    step(5);
    expect(shown()).toBe('menu');
    expect(document.activeElement).toBe(focused);
    flow.feedback.release(held);
    step(1);
    expect(shown()).toBe('error');
    expect($('overlay').textContent).toContain('The line went down.');
    show(null);
  });

  it('draws the race the room set, on its own circuit, and leaves the solo pick alone', () => {
    const picked = localStorage.getItem('sproto.racing.circuit.v1');
    startOnlineRace('track02');
    expect(overlay()).toBe('');
    expect($('game').hidden).toBe(false);
    expect(window.__sprotoRace.online.live).toBe(true);
    expect(window.__sprotoRace.runner.world.track.id).toBe('track02');
    expect(localStorage.getItem('sproto.racing.circuit.v1')).toBe(picked);
    step(30);
    show({ screen: 'race', kind: 'private', room: ROOM, note: 'Rook dropped out. The computer drives on.' });
    expect($('online-note').hidden).toBe(false);
    expect($('online-note').textContent).toContain('Rook dropped out');
    show({ screen: 'race', kind: 'private', room: ROOM });
    expect($('online-note').hidden).toBe(true);
  }, 60_000);

  it('drops the old race and draws the new one when the player has to go back in by another door', () => {
    const old = window.__sprotoRace.online;
    old.dispose();
    flow.options.onMatch(null);
    show({ screen: 'connecting', kind: 'private', connection: 'reconnecting' });
    expect(window.__sprotoRace.online).toBe(null);
    expect($('game').hidden).toBe(true);
    expect(shown()).toBe('connecting');
    step(3);
    startOnlineRace('track01');
    expect(overlay()).toBe('');
    expect($('game').hidden).toBe(false);
    expect(window.__sprotoRace.online).not.toBe(old);
    expect(window.__sprotoRace.runner.world.track.id).toBe('track01');
    step(30);
    expect(window.__sprotoRace.runner.localActor).toBeTruthy();
  }, 60_000);

  it('shows the result, then goes back to the paddock for another race', () => {
    show({ screen: 'results', kind: 'private', room: ROOM, results: RESULTS });
    expect(overlay()).toBe('finish');
    expect($('overlay').textContent).toContain('1:23.456');
    $('again').click();
    expect(sent()).toEqual([['again']]);
    window.__sprotoRace.online.dispose();
    flow.options.onMatch(null);
    show({ screen: 'connecting', kind: 'private' });
    expect(window.__sprotoRace.online).toBe(null);
    expect($('game').hidden).toBe(true);
    expect($('lobby').hidden).toBe(false);
    expect(shown()).toBe('connecting');
    show(null);
    dismissStory();
  });

  it('leaves the results for the main menu, and single player still starts on its own circuit', async () => {
    startOnlineRace('track02');
    show({ screen: 'results', kind: 'quick', room: ROOM, results: RESULTS });
    $('back-home').click();
    dismissStory();
    expect(window.__sprotoRace.online).toBe(null);
    expect($('lobby').hidden).toBe(false);
    $('setup-race').click();
    dismissStory();
    document.querySelector('[data-track="track01"]').click();
    $('choose-mode').click();
    document.querySelector('[data-mode="race"]').click();
    $('launch').click();
    $('garage-next').click();
    $('garage-next').click();
    await vi.waitFor(() => expect($('game').hidden).toBe(false), { timeout: 30_000 });
    dismissStory();
    expect(window.__sprotoRace.runner.world.track.id).toBe('track01');
    expect(race().actors.length).toBeGreaterThan(1);
    step(20);
    expect(pageLoops()).toBe(1);
    expect(network).toEqual([]);
  }, 60_000);
});
