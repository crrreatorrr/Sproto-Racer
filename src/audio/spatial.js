// 3D placement around the camera listener (docs/audio/SOUND_ARCHITECTURE.md §9).
// Local player sounds stay 2D; this is for rivals, item cues and world emitters.

export const PANNER_PRESETS = {
  engine: { refDistance: 8, rolloffFactor: 1, maxDistance: 300, lowpass: true },
  item: { refDistance: 5, rolloffFactor: 1.3, maxDistance: 200 },
  world: { refDistance: 10, rolloffFactor: 1, maxDistance: 400 },
  flyby: { refDistance: 40, rolloffFactor: .6, maxDistance: 900, doppler: true },
};
const SOUND_SPEED = 171.5; // 343 × .5: a gentler pitch bend than the real thing
const DOPPLER_CLAMP = .06;

/** Rotate (x,y,z) by quaternion q into out. */
function rotate(q, x, y, z, out) {
  const qx = q?.x ?? 0, qy = q?.y ?? 0, qz = q?.z ?? 0, qw = q?.w ?? 1;
  const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
  out[0] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
  return out;
}

/** Pure Doppler step: memo {d, vr} is updated; returns the playback-rate factor. */
export function dopplerStep(memo, distance, dt, tc = .15) {
  if (memo.d == null || !(dt > 0)) { memo.d = distance; memo.vr = 0; return 1; }
  const raw = (distance - memo.d) / dt;
  memo.d = distance;
  const a = 1 - Math.exp(-dt / tc);
  memo.vr += (raw - memo.vr) * a;
  const rate = SOUND_SPEED / (SOUND_SPEED + memo.vr);
  return Math.min(1 + DOPPLER_CLAMP, Math.max(1 - DOPPLER_CLAMP, rate));
}

export function createSpatial(ctx, { lowPower = false } = {}) {
  const listener = ctx.listener;
  const pos = [0, 0, 0], fwd = [0, 0, -1], up = [0, 1, 0];
  const written = new Float64Array(9).fill(NaN);
  const set = (i, param, value, legacy) => {
    if (Math.abs(written[i] - value) < 1e-3) return false;
    written[i] = value;
    if (param) { try { param.value = value; } catch { /* ignore */ } return false; }
    return legacy;
  };

  function updateListener(camera) {
    if (!camera || !listener) return;
    const p = camera.position, q = camera.quaternion;
    pos[0] = p?.x ?? 0; pos[1] = p?.y ?? 0; pos[2] = p?.z ?? 0;
    rotate(q, 0, 0, -1, fwd); rotate(q, 0, 1, 0, up);
    let legacyPos = false, legacyOri = false;
    legacyPos = set(0, listener.positionX, pos[0], true) || legacyPos;
    legacyPos = set(1, listener.positionY, pos[1], true) || legacyPos;
    legacyPos = set(2, listener.positionZ, pos[2], true) || legacyPos;
    for (let i = 0; i < 3; i++) legacyOri = set(3 + i, listener[['forwardX', 'forwardY', 'forwardZ'][i]], fwd[i], true) || legacyOri;
    for (let i = 0; i < 3; i++) legacyOri = set(6 + i, listener[['upX', 'upY', 'upZ'][i]], up[i], true) || legacyOri;
    // Firefox and older Safari: no AudioParams on the listener.
    if (legacyPos) listener.setPosition?.(pos[0], pos[1], pos[2]);
    if (legacyOri) listener.setOrientation?.(fwd[0], fwd[1], fwd[2], up[0], up[1], up[2]);
  }

  /** {input, output, panner, filter, preset}: connect a source to input and output to a bus. */
  function panner(preset = 'world') {
    const cfg = PANNER_PRESETS[preset] ?? PANNER_PRESETS.world;
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = cfg.refDistance;
    p.rolloffFactor = cfg.rolloffFactor;
    p.maxDistance = cfg.maxDistance;
    let filter = null;
    if (cfg.lowpass) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 18000;
      p.connect(filter);
    }
    return { input: p, output: filter ?? p, panner: p, filter, preset, cfg, last: [NaN, NaN, NaN], memo: {} };
  }

  function distanceTo(x, y, z) {
    return Math.hypot((x ?? 0) - pos[0], (y ?? 0) - pos[1], (z ?? 0) - pos[2]);
  }

  function place(node, x, y, z) {
    if (!node?.panner) return;
    const pn = node.panner, l = node.last;
    if (!(Math.abs(l[0] - x) + Math.abs(l[1] - y) + Math.abs(l[2] - z) <= .01)) {
      l[0] = x; l[1] = y; l[2] = z;
      if (pn.positionX) { pn.positionX.value = x; pn.positionY.value = y; pn.positionZ.value = z; } else pn.setPosition?.(x, y, z);
    }
    if (node.filter) {
      const d = distanceTo(x, y, z);
      const hz = 18000 - 14000 * Math.min(1, d / 150);
      if (Math.abs((node.hz ?? 0) - hz) > hz * .005) { node.hz = hz; node.filter.frequency.value = hz; }
    }
  }

  function dopplerRate(memo, x, y, z, dt) {
    if (lowPower) return 1;
    return dopplerStep(memo, distanceTo(x, y, z), dt);
  }

  return { updateListener, panner, place, dopplerRate, distanceTo, listenerPosition: () => pos.slice() };
}
