import { vi } from 'vitest';

// What a page test needs in place of a graphics card and a network: `src/main.js` runs as it is, frame
// by frame, in happy-dom. The hub is the SDK's mock, given to `bootHub` by the test.

export const frames = [];
/** The scene of the last frame that was drawn. */
export const drawn = { scene: null };

/** For `vi.mock('three', …)`: answers every renderer call the page makes, and draws nothing. */
export function withFakeRenderer(THREE) {
  class FakeRenderer {
    constructor(params = {}) {
      this.domElement = document.createElement('canvas');
      this.params = params;
      this.shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: THREE.PCFShadowMap };
      this.info = { render: { calls: 0, triangles: 0, frame: 0 }, memory: { geometries: 0, textures: 0 }, programs: [] };
      this.capabilities = { isWebGL2: true, maxTextureSize: 4096, maxAnisotropy: 1, getMaxAnisotropy: () => 1 };
      this.properties = { get: () => ({}) };
      this.target = null;
      this.pixelRatio = 1;
    }
    setPixelRatio(ratio) { this.pixelRatio = ratio; }
    getPixelRatio() { return this.pixelRatio; }
    setSize(width, height) { this.domElement.width = width; this.domElement.height = height; }
    getSize(target) { return target.set(this.domElement.width, this.domElement.height); }
    getContextAttributes() { return { antialias: !!this.params.antialias }; }
    render(scene) { this.info.render.frame += 1; drawn.scene = scene; }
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
}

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

let ahead = 0;
/** Moves the page's clock on, past the moments in which a panel that opens by itself ignores presses. */
export const later = (ms = 1000) => { ahead += ms; };

const setPageTimer = setTimeout, timers = [];
/**
 * A page that is left takes its timers with it. Here its modules live on, and a save that waited would
 * look for elements that are gone. Run after the last case, too.
 */
export function leavePage() {
  for (const timer of timers.splice(0)) clearTimeout(timer);
  vi.unstubAllGlobals();
}

/** Run before `import('../src/main.js')`. Nothing on the page can reach a network. */
export function preparePage() {
  leavePage();
  vi.stubGlobal('setTimeout', (...args) => {
    const timer = setPageTimer(...args);
    timers.push(timer);
    return timer;
  });
  mockCanvas2d();
  if (!vi.isMockFunction(performance.now)) {
    const real = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => real() + ahead);
  }
  vi.stubGlobal('fetch', vi.fn(async (url) => { throw new Error(`no network in a page test: ${url?.url ?? url}`); }));
  vi.stubGlobal('WebSocket', class { constructor(url) { throw new Error(`no network in a page test: ${url}`); } });
  vi.stubGlobal('requestAnimationFrame', (callback) => { frames.push(callback); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  HTMLMediaElement.prototype.play = function play() { return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = function pause() {};
  // happy-dom lays nothing out, and the page only gives the focus to a control that has a place.
  HTMLElement.prototype.getClientRects = function getClientRects() {
    return this.closest('[hidden]') ? [] : [{ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }];
  };
  document.body.innerHTML = '<div id="app"></div>';
}

let clock = 0;
/** Runs `n` frames of the page's own loop, `ms` apart. */
export function step(n = 1, ms = 1000 / 60) {
  for (let i = 0; i < n; i += 1) {
    clock += ms;
    for (const callback of frames.splice(0)) callback(clock);
  }
}

export const $ = (id) => document.getElementById(id);
/** The name of the open panel, or ''. */
export const overlay = () => ($('overlay').hidden ? '' : $('overlay').dataset.panel);
export function key(code, target = document.activeElement ?? window) {
  target.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true }));
  target.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true, cancelable: true }));
}
/** Lets the hub answer: the mock answers in promises. */
export const answers = (ms = 5) => new Promise((done) => setTimeout(done, ms));
export function dismissStory() {
  for (let i = 0; i < 8 && overlay() === 'story'; i += 1) (document.querySelector('#story-next') ?? document.querySelector('#stay-racing'))?.click();
}

/** From the main menu into a race, with the driver and car that are chosen already. */
export function startRace(mode = 'race') {
  $('setup-race').click();
  dismissStory();
  $('choose-mode').click();
  document.querySelector(`[data-mode="${mode}"]`).click();
  $('launch').click();
  step(2);
  for (let i = 0; i < 6 && $('game').hidden; i += 1) { ($('garage-next') ?? $('launch')).click(); step(1); }
  dismissStory();
}
/** From a race to the main menu. */
export function leaveRace() {
  key('Escape', window);
  step(2);
  $('leave-race').click();
  $('back-home').click();
}
