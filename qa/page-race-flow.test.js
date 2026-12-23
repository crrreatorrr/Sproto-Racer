// @vitest-environment-options { "url": "http://127.0.0.1:5320/?perf=1&mute=1&quality=low&shadows=off" }
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The page around a race (src/main.js), on the same stand-ins as page-smoke.test.js: the results
// panel, the pause menu, a lost controller, lost graphics, labels and the trip to the hub.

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

const kart = () => window.__sprotoRace.runner.localActor.kart;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** From the paddock into a race on `track`, up to GO. */
async function startRace(track, mode) {
  $('setup-race').click();
  dismissStory();
  document.querySelector(`[data-track="${track}"]`).click();
  $('choose-mode').click();
  document.querySelector(`[data-mode="${mode}"]`).click();
  $('launch').click();
  $('garage-next').click();
  $('garage-next').click();
  await vi.waitFor(() => expect($('game').hidden).toBe(false), { timeout: 30_000 });
  toGo();
}
function toGo() {
  for (let i = 0; i < 400 && race().countdown > 0; i += 1) step(1);
  step(5);
}
function toFinish() {
  const { track } = window.__sprotoRace.runner.world;
  Object.assign(kart(), { s: track.length * race().laps - 10, x: 0, y: 0, yaw: 0, travelYaw: 0, speed: 38, reverseSpeed: 0, grounded: true, fall: null });
  for (let i = 0; i < 120 && overlay() !== 'finish'; i += 1) step(1);
  expect(overlay()).toBe('finish');
}
function goHome() {
  $('back-home').click();
  dismissStory();
}

describe('the page around a race', () => {
  it('UI-7: the title screen names its picture, not a chosen circuit', () => {
    expect(document.querySelector('.start-actions p').textContent).toBe('Pictured: Breakwater Sound');
  });

  it('UI-5: the tab title follows the circuit as it is chosen', () => {
    $('setup-race').click();
    dismissStory();
    document.querySelector('[data-track="track03"]').click();
    expect(document.title).toBe('Sproto Racing — ' + $('course-name').textContent);
    $('circuits-back').click();
    expect(document.title).toBe('Sproto Racing');
  });

  it('UI-4: a Time Trial with no ghost does not say GHOST', async () => {
    await startRace('track01', 'trial');
    step(10);
    expect($('position').textContent).toBe('SOLO RUN');
  }, 60_000);

  it('INPUT-1 and INPUT-2: Esc resumes with the throttle still held, and focus is off the Pause button', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }));
    step(60);
    const before = kart().speed;
    key('Escape');
    step(1);
    expect(overlay()).toBe('pause');
    key('Escape');
    expect(overlay()).toBe('');
    expect(document.activeElement).not.toBe($('pause'));
    step(60);
    expect(overlay()).toBe('');
    expect(kart().speed).toBeGreaterThan(before);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }));
  });

  it('INPUT-3: losing the controller in use pauses the race', () => {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0, value: i === 0 ? 1 : 0 }));
    let pads = [{ id: 'Pad', index: 0, connected: true, axes: [0, 0, 0, 0], buttons }];
    navigator.getGamepads = () => pads;
    step(5);
    expect(overlay()).toBe('');
    pads = [null];
    step(1);
    expect(overlay()).toBe('pause');
    expect($('overlay').textContent).toContain('Controller disconnected');
    $('resume').click();
    step(5);
    expect(overlay()).toBe('');
  });

  it('LOAD-1: lost graphics pause the race with a message, and it goes on when they return', () => {
    const canvas = document.querySelector('#race-canvas canvas');
    canvas.dispatchEvent(new Event('webglcontextlost'));
    step(2);
    expect($('reload-graphics')).toBeTruthy();
    const held = race().tick;
    step(30);
    expect(race().tick).toBe(held);
    // Esc cannot drop the player into a race they cannot see.
    key('Escape');
    step(2);
    expect($('reload-graphics')).toBeTruthy();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    step(30);
    expect(overlay()).toBe('');
    expect(race().tick).toBeGreaterThan(held);
  });

  it('LOAD-1: graphics lost behind the pause menu say so on resume, and come back to it', () => {
    const canvas = document.querySelector('#race-canvas canvas');
    key('Escape');
    step(1);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    step(1);
    expect($('resume')).toBeTruthy();
    $('resume').click();
    step(2);
    $('leave-race').click();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    $('stay-racing').click();
    expect($('resume')).toBeTruthy();
    $('resume').click();
    step(2);
    expect(overlay()).toBe('');
  });

  it('UI-6: the controls help lists every key', () => {
    key('Escape');
    step(1);
    $('driving-help').click();
    const rows = Object.fromEntries([...document.querySelectorAll('.driving-list div')].map((row) => [row.children[0].textContent, row.children[1].textContent]));
    expect(rows).toMatchObject({ 'Camera distance': 'C', 'Look back': 'V', Minimap: 'M', Restart: 'R', Pause: 'Esc / P' });
    $('driving-back').click();
    $('resume').click();
    step(2);
  });

  it('drives by touch, lets go for a panel, and gives way to a key', () => {
    const layer = document.querySelector('.touch-drive');
    const finger = (kind, x, target = layer) => target.dispatchEvent(new PointerEvent(kind, {
      pointerId: 5, pointerType: 'touch', isPrimary: true, clientX: x, clientY: 300, button: 0, bubbles: true, cancelable: true,
    }));
    Object.assign($('game'), { getBoundingClientRect: () => ({ left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390 }) });
    // On a computer the controls wait for the first finger, and so do their settings.
    expect($('game').dataset.touch).toBeUndefined();
    key('Escape');
    step(1);
    $('pause-settings').click();
    expect($('touch-auto')).toBeNull();
    key('Escape');
    key('Escape');
    step(1);
    expect(overlay()).toBe('');

    Object.assign(kart(), { speed: 0, reverseSpeed: 0 });
    finger('pointerdown', 200);
    expect($('game').dataset.touch).toBe('on');
    step(45);
    // Nothing but the thumb is down: the kart goes by itself, straight on until the thumb moves.
    expect(kart().speed).toBeGreaterThan(3);
    const straight = kart().yaw;
    finger('pointermove', 260);
    step(20);
    expect(Math.abs(kart().yaw - straight)).toBeGreaterThan(0.02);
    expect(layer.hasAttribute('data-steering')).toBe(true);

    // A panel takes the race away with the thumb still down: it is not steering when the race is back.
    $('pause').click();
    step(1);
    expect(overlay()).toBe('pause');
    expect(layer.hasAttribute('data-steering')).toBe(false);
    $('driving-help').click();
    const help = $('overlay').textContent;
    for (const words of ['Left thumb', 'BRAKE', 'Slide up from DRIFT']) expect(help).toContain(words);
    expect(help).not.toContain('WASD');
    $('driving-back').click();
    $('pause-settings').click();
    expect($('touch-auto').textContent).toContain('On');
    $('touch-auto').click();
    expect($('touch-auto').textContent).toContain('Off');
    $('graphics-done').click();
    $('resume').click();
    step(1);
    expect(document.querySelector('[data-drive="gas"]').hidden).toBe(false);
    key('Escape');
    step(1);
    $('pause-settings').click();
    $('touch-auto').click();
    $('graphics-done').click();
    $('resume').click();

    // A key drives now, so the controls leave the screen.
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }));
    step(1);
    expect($('game').dataset.touch).toBeUndefined();
    delete $('game').getBoundingClientRect;
  });

  it('KNOWN-1: says WRONG WAY after driving backwards for a while', () => {
    Object.assign(kart(), { s: 900, x: 0, y: 0, speed: 0, grounded: true, fall: null });
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's', bubbles: true }));
    step(60);
    expect($('feedback').textContent).not.toContain('WRONG WAY');
    step(200);
    expect($('feedback').textContent).toContain('WRONG WAY');
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS', key: 's', bubbles: true }));
  });

  it('PLAY-1: a key tapped as the race ends leaves the results up; a later one works', async () => {
    toFinish();
    const tap = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    $('again').dispatchEvent(tap);
    expect(tap.defaultPrevented).toBe(true);
    for (const code of ['KeyP', 'Escape']) key(code);
    expect(overlay()).toBe('finish');
    expect(document.activeElement).toBe($('again'));
    await wait(1000);
    const later = new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true });
    $('again').dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
    key('KeyP');
    expect(overlay()).not.toBe('finish');
    expect($('lobby').hidden).toBe(false);
    dismissStory();
    step(2);
  });

  it('HUB-9: a faster record at another circuit length does not hide this run', async () => {
    const { pageRecords } = await import('../src/hub/records.js');
    const { trialRecordId } = await import('../src/hub/config.js');
    await startRace('track03', 'trial');
    const { track } = window.__sprotoRace.runner.world;
    pageRecords.commit(trialRecordId('track03'), { time: 1, length: track.length + 5, car: 'apex', driver: 'sproto' });
    toFinish();
    const { timeText } = await import('../src/session.js');
    expect($('overlay').textContent).toContain('Personal best · ' + timeText(window.__sprotoRace.runner.localActor.finish));
    goHome();
  }, 60_000);

  it('REV-1 and REV-3: a best without a ghost grants no ghost story, and the engine time is shown and saved', async () => {
    const { pageRecords } = await import('../src/hub/records.js');
    const { trialRecordId } = await import('../src/hub/config.js');
    await startRace('track02', 'trial');
    const id = trialRecordId('track02');
    goAgainWithBest(pageRecords, id);
    toFinish();
    const { finish } = window.__sprotoRace.runner.localActor;
    expect(finish).toBeLessThan(race().elapsed);
    const { timeText } = await import('../src/session.js');
    expect(document.querySelector('.result-time').textContent).toBe(timeText(finish));
    expect($('clock').textContent).toBe(timeText(finish));
    expect(Math.abs(pageRecords.get(id).time - finish)).toBeLessThanOrEqual(0.001);
    expect(pageRecords.hasStory('beat_ghost_track02')).toBe(false);
    goHome();
  }, 60_000);

  it('HUB-2: Return to hub works again when the page is still here', async () => {
    const { bootHub } = await import('../src/hub/boot.js');
    const leave = vi.spyOn(bootHub(), 'leaveForHub').mockImplementation(() => {});
    const press = () => { $('return-hub').click(); if (overlay() === 'story') $('confirm-hub').click(); };
    press();
    press();
    expect(leave).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('pageshow'));
    press();
    expect(leave).toHaveBeenCalledTimes(2);
    // With no word from the browser, only after a trip has had time to work.
    const session = vi.spyOn(bootHub().link, 'noteSessionError').mockImplementation(() => {});
    window.dispatchEvent(new Event('pageshow'));
    expect(session).toHaveBeenCalledTimes(0);
    bootHub().link.bankable = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    press();
    vi.advanceTimersByTime(4000);
    press();
    expect(leave).toHaveBeenCalledTimes(3);
    expect(session).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(1500);
    expect(session).toHaveBeenCalledTimes(1);
    press();
    expect(leave).toHaveBeenCalledTimes(4);
    // The page is really going: the timer stops, and coming back is what clears it.
    window.dispatchEvent(new Event('pagehide'));
    vi.advanceTimersByTime(20_000);
    expect(session).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('pageshow'));
    expect(session).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    session.mockRestore();
    bootHub().link.bankable = false;
    leave.mockRestore();
  });

  it('did not reach the network', () => {
    expect(network).toEqual([]);
  });
});

/** Restarts the Time Trial on screen against a cloud-style best: a time with no frames. */
function goAgainWithBest(records, id) {
  const { track } = window.__sprotoRace.runner.world;
  records.commit(id, { time: 300, length: track.length, car: 'apex', driver: 'sproto' });
  key('Escape');
  step(1);
  $('retry').click();
  $('confirm-restart').click();
  toGo();
}
