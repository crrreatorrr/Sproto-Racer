// A stand-in Web Audio context for audio tests (node and happy-dom have none). It records what was
// made, started and connected; AudioParams jump straight to their target values.

export class FakeParam {
  constructor(value = 0) { this.value = value; this.events = []; }
  setValueAtTime(v, t) { this.value = v; this.events.push(['set', v, t]); return this; }
  setTargetAtTime(v, t, tc) { this.value = v; this.events.push(['target', v, t, tc]); return this; }
  linearRampToValueAtTime(v, t) { this.value = v; this.events.push(['linear', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push(['exp', v, t]); return this; }
  setValueCurveAtTime(curve, t) { this.value = curve[curve.length - 1]; return this; }
  cancelScheduledValues() { return this; }
  cancelAndHoldAtTime() { return this; }
}

const NO_AUTO = new Set(['then', 'toJSON', 'constructor', 'onended', 'nodeType', 'asymmetricMatch', '$$typeof', 'buffer', 'mediaElement']);

function makeNode(ctx, kind, fields = {}) {
  const node = {
    kind, context: ctx, outputs: new Set(), started: null, stopped: null,
    connect(target) { this.outputs.add(target); return target; },
    disconnect() { this.outputs.clear(); },
    start(when = 0, offset = 0) { this.started = { when, offset }; ctx.started.push(this); },
    stop(when = 0) { this.stopped = when; },
    addEventListener() {}, removeEventListener() {},
    ...fields,
  };
  ctx.nodes.push(node);
  // Any other property a subsystem reads becomes an AudioParam; unknown set*/get* calls are no-ops.
  return new Proxy(node, {
    get(t, k) {
      if (k in t || typeof k !== 'string' || NO_AUTO.has(k)) return t[k];
      if (/^(set|get|cancel)/.test(k)) return () => {};
      t[k] = new FakeParam(0);
      return t[k];
    },
  });
}

const P = (v) => new FakeParam(v);

export class FakeAudioContext {
  constructor(options = {}) {
    FakeAudioContext.instances.push(this);
    this.options = options;
    this.state = FakeAudioContext.startState;
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.nodes = [];
    this.started = [];
    this.listeners = new Map();
    this.decodeFails = FakeAudioContext.decodeFails;
    this.destination = makeNode(this, 'destination');
    this.listener = makeNode(this, 'listener', {
      positionX: P(0), positionY: P(0), positionZ: P(0),
      forwardX: P(0), forwardY: P(0), forwardZ: P(-1), upX: P(0), upY: P(1), upZ: P(0),
    });
    // Unknown factory methods (createConstantSource, createWaveShaper, …) make generic nodes.
    return new Proxy(this, {
      get(t, k) {
        if (k in t || typeof k !== 'string') return t[k];
        if (k.startsWith('create')) return (...args) => makeNode(t, k.slice(6), { args });
        return undefined;
      },
    });
  }
  setState(state) {
    this.state = state;
    for (const cb of this.listeners.get('statechange') ?? []) cb();
    this.onstatechange?.();
  }
  resume() { this.resumeCalls = (this.resumeCalls ?? 0) + 1; this.setState('running'); return Promise.resolve(); }
  suspend() { this.suspendCalls = (this.suspendCalls ?? 0) + 1; this.setState('suspended'); return Promise.resolve(); }
  close() { this.setState('closed'); return Promise.resolve(); }
  addEventListener(type, cb) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(cb); }
  removeEventListener(type, cb) { this.listeners.get(type)?.delete(cb); }
  createGain() { return makeNode(this, 'Gain', { gain: P(1) }); }
  createBiquadFilter() { return makeNode(this, 'BiquadFilter', { type: 'lowpass', frequency: P(350), Q: P(1), gain: P(0), detune: P(0) }); }
  createDynamicsCompressor() {
    return makeNode(this, 'DynamicsCompressor', { threshold: P(-24), knee: P(30), ratio: P(12), attack: P(.003), release: P(.25), reduction: 0 });
  }
  createBufferSource() { return makeNode(this, 'BufferSource', { buffer: null, loop: false, playbackRate: P(1), detune: P(0) }); }
  createOscillator() { return makeNode(this, 'Oscillator', { type: 'sine', frequency: P(440), detune: P(0) }); }
  createPanner() {
    return makeNode(this, 'Panner', {
      panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 1, rolloffFactor: 1, maxDistance: 10000,
      positionX: P(0), positionY: P(0), positionZ: P(0), orientationX: P(1), orientationY: P(0), orientationZ: P(0),
    });
  }
  createStereoPanner() { return makeNode(this, 'StereoPanner', { pan: P(0) }); }
  createMediaElementSource(el) { return makeNode(this, 'MediaElementSource', { mediaElement: el }); }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (i) => data[i] };
  }
  decodeAudioData(data) {
    this.decoded = (this.decoded ?? 0) + 1;
    if (this.decodeFails?.(data)) return Promise.reject(new Error('EncodingError'));
    return Promise.resolve(this.createBuffer(1, 4800, 48000));
  }
}
FakeAudioContext.instances = [];
FakeAudioContext.startState = 'suspended';
FakeAudioContext.decodeFails = null;
FakeAudioContext.reset = () => { FakeAudioContext.instances = []; FakeAudioContext.startState = 'suspended'; FakeAudioContext.decodeFails = null; };

/** A fetch spy that answers every URL with a few bytes and records it. */
export function fakeFetch() {
  const calls = [];
  const fn = (url, init) => {
    calls.push(String(url));
    if (init?.signal?.aborted) return Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    return Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)) });
  };
  fn.calls = calls;
  return fn;
}

export const settle = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
