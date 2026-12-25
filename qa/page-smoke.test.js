// @vitest-environment-options { "url": "http://127.0.0.1:5320/?perf=1&mute=1&quality=low&shadows=off" }
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Page-level smoke test for src/main.js (RACE-010): boot the real page in happy-dom, drive its own
// frame loop by hand, and walk the paddock into a Quick Race, pause, resume and leave. WebGL and
// the 2D canvas are stand-ins; everything else is the game's own code. The page must not reach
// the network: no hub session is set, and any fetch, XMLHttpRequest or WebSocket fails the test.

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
let page;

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
  page = await import('../src/main.js');
}, 60_000);

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the page (src/main.js)', () => {
  it('boots into the paddock and keeps its frame loop going', () => {
    expect(page).toBeTruthy();
    expect($('lobby').hidden).toBe(false);
    expect($('game').hidden).toBe(true);
    expect(pageLoops()).toBe(1);
    step(30);
    expect(pageLoops()).toBe(1);
    expect($('device-info').textContent).toContain('KEYBOARD');
  });

  it('opens muted on a ?mute=1 address', () => {
    $('graphics').click();
    expect(overlay()).toBe('settings');
    expect($('audio').textContent).toContain('Off');
    expect($('audio').getAttribute('aria-label')).toBe('Enable sound');
    $('graphics-done').click();
    expect(overlay()).toBe('');
  });

  it('"Reload to apply" loads the page again, also at an address that ends in #g=low', () => {
    const address = location.href;
    const loaded = [];
    // As a browser does it: an address that is the same up to its fragment loads nothing.
    const page = (url) => String(url).split('#')[0];
    const replace = vi.spyOn(location, 'replace').mockImplementation((url) => {
      if (page(url) !== page(location.href) || !String(url).includes('#')) loaded.push(String(url));
    });
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => { loaded.push(location.href); });
    $('graphics').click();
    const choice = $('graphics-choice');
    const before = choice.value;
    const choose = (id) => { choice.value = id; choice.dispatchEvent(new Event('change')); };
    choose('high');
    expect($('graphics-reload').hidden).toBe(false);
    for (const [from, to] of [
      ['/?mute=1#g=low', '/?mute=1#g=low'],
      ['/?mute=1&quality=low#g=low', '/?mute=1#g=low'],
      ['/?mute=1&quality=low', '/?mute=1'],
      ['/?mute=1', '/?mute=1'],
    ]) {
      history.replaceState(null, '', from);
      loaded.length = 0;
      $('graphics-reload').click();
      expect(loaded, from).toEqual([new URL(to, address).href]);
    }
    history.replaceState(null, '', address);
    choose(before);
    replace.mockRestore();
    reload.mockRestore();
    $('graphics-done').click();
    expect(overlay()).toBe('');
  });

  it('walks the paddock into a Quick Race and the race runs on the frame loop', async () => {
    $('setup-race').click();
    dismissStory();
    document.querySelector('[data-track="track01"]').click();
    $('choose-mode').click();
    document.querySelector('[data-mode="race"]').click();
    $('launch').click();
    expect($('garage').hidden).toBe(false);
    $('garage-next').click();
    $('garage-next').click();
    await vi.waitFor(() => expect($('game').hidden).toBe(false), { timeout: 30_000 });
    dismissStory();
    expect(race()?.mode).toBe('race');
    expect(race().countdown).toBeGreaterThan(0);
    const start = race().tick;
    step(240);
    dismissStory();
    expect(race().tick).toBeGreaterThan(start + 200);
    expect(race().countdown).toBe(0);
    expect(pageLoops()).toBe(1);
  }, 60_000);

  it('pauses on Escape, holds the race still, and resumes', () => {
    key('Escape');
    step(1);
    expect(overlay()).toBe('pause');
    const held = race().tick;
    step(30);
    expect(race().tick).toBe(held);
    $('resume').click();
    step(30);
    expect(overlay()).toBe('');
    expect(race().tick).toBeGreaterThan(held + 20);
  });

  it('pauses when the tab is hidden', () => {
    const hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden') ?? Object.getOwnPropertyDescriptor(document, 'hidden');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      expect(overlay()).toBe('pause');
    } finally {
      if (hidden) Object.defineProperty(document, 'hidden', hidden); else delete document.hidden;
    }
    $('resume').click();
    step(2);
    expect(overlay()).toBe('');
  });

  it('keeps the frame loop going after a frame throws, and reports it once', async () => {
    const { WebGLRenderer } = await import('three');
    const render = WebGLRenderer.prototype.render;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let throws = 2;
    WebGLRenderer.prototype.render = function failing(...args) {
      if (throws > 0) { throws -= 1; throw new Error('one bad frame'); }
      return render.apply(this, args);
    };
    try {
      const before = race().tick;
      expect(() => step(1)).not.toThrow();
      expect(pageLoops()).toBe(1);
      step(1);
      step(30);
      expect(race().tick).toBeGreaterThan(before + 20);
      expect(errors.mock.calls.filter((call) => String(call[0]).includes('frame')).length).toBe(1);
    } finally {
      WebGLRenderer.prototype.render = render;
      errors.mockRestore();
    }
  });

  it('leaves the race for the hub after one question', async () => {
    const { bootHub } = await import('../src/hub/boot.js');
    const leave = vi.spyOn(bootHub(), 'leaveForHub').mockImplementation(() => {});
    key('Escape');
    step(1);
    $('leave-race').click();
    expect(overlay()).toBe('race-exit');
    $('pause-hub').click();
    expect(leave).toHaveBeenCalledTimes(1);
    // The page is still here: the race waits behind the same question.
    window.dispatchEvent(new Event('pageshow'));
    leave.mockRestore();
    expect(overlay()).toBe('race-exit');
    $('stay-racing').click();
    expect(overlay()).toBe('pause');
    $('resume').click();
    step(1);
  });

  it('leaves the race for the paddock from the pause menu', () => {
    key('Escape');
    step(1);
    $('leave-race').click();
    expect(overlay()).toBe('race-exit');
    $('back-home').click();
    step(5);
    expect($('lobby').hidden).toBe(false);
    expect($('game').hidden).toBe(true);
    expect(pageLoops()).toBe(1);
  });

  it('did not reach the network', () => {
    expect(network).toEqual([]);
  });
});
