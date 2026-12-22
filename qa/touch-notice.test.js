// @vitest-environment-options { "url": "http://127.0.0.1:5320/?perf=1&mute=1&quality=low&shadows=off" }
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// TOUCH-1 on the real page (src/main.js), booted as a touch-only device, on the same stand-ins as
// page-smoke.test.js.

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
  vi.stubGlobal('matchMedia', (query) => ({ media: query, matches: query === '(any-pointer: coarse)', addEventListener() {}, removeEventListener() {} }));
  window.matchMedia = globalThis.matchMedia;
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  await import('../src/main.js');
}, 60_000);

afterAll(() => {
  vi.unstubAllGlobals();
});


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

describe('a touch-only device (TOUCH-1)', () => {
  it('is told on the mode screen, can still start, and is not told again after a key', async () => {
    const note = $('needs-keys');
    expect(note.hidden).toBe(false);
    expect(note.getAttribute('role')).toBe('status');
    expect(note.textContent).toBe('Sproto Racer needs a keyboard or controller.');
    expect(note.closest('.mode-section')).not.toBe(null);
    await startRace('track01', 'race');
    expect(race().countdown).toBe(0);
    expect(overlay()).toBe('');
    expect(note.hidden).toBe(false);
    key('KeyW');
    expect(note.hidden).toBe(true);
  }, 60_000);
});
