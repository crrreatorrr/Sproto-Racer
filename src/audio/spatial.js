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
// A distance change faster than this is a cut (respawn, camera switch, a rival re-entering), not motion:
// it re-bases the Doppler memo instead of bending the pitch for half a second.
const DOPPLER_CUT = 300;   // m/s
// Position, orientation and distance-lowpass writes glide with this time constant (s) after the first
// write, so per-frame steps do not zipper. ≈ 1 frame: no audible lag.
const GLIDE_TC = .012;
// AUDIO_SPEC §9: at most 8 HRTF panners at once, equal-power for the rest.
export const HRTF_MAX = 8;
const FORWARD_KEYS = ['forwardX', 'forwardY', 'forwardZ'];
const UP_KEYS = ['upX', 'upY', 'upZ'];

/** Write an AudioParam: snap on the first write, glide afterwards. Returns false if it could not. */
function glide(param, value, first, ctx) {
  if (!param) return false;
  try {
    if (first || typeof param.setTargetAtTime !== 'function') param.value = value;
    else param.setTargetAtTime(value, ctx.currentTime, GLIDE_TC);
  } catch {
    try { param.value = value; } catch { /* ignore */ }
  }
  return true;
}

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

/**
 * Pure Doppler step: memo {d, vr, rate} is updated; returns the playback-rate factor.
 * dt ≤ 0 (paused) holds the last rate instead of snapping to 1; a jump faster than DOPPLER_CUT re-bases.
 */
export function dopplerStep(memo, distance, dt, tc = .15) {
  if (memo.d == null || !Number.isFinite(memo.d)) { memo.d = distance; memo.vr = 0; memo.rate = 1; return 1; }
  if (!(dt > 0)) { memo.d = distance; return memo.rate ?? 1; }
  const raw = (distance - memo.d) / dt;
  memo.d = distance;
  if (!(Math.abs(raw) <= DOPPLER_CUT)) return memo.rate ?? 1;
  const a = 1 - Math.exp(-dt / tc);
  memo.vr = (memo.vr ?? 0) + (raw - (memo.vr ?? 0)) * a;
  const rate = SOUND_SPEED / (SOUND_SPEED + memo.vr);
  memo.rate = Math.min(1 + DOPPLER_CLAMP, Math.max(1 - DOPPLER_CLAMP, rate));
  return memo.rate;
}

export function createSpatial(ctx, { lowPower = false } = {}) {
  const listener = ctx.listener;
  const pos = [0, 0, 0], fwd = [0, 0, -1], up = [0, 1, 0];
  const written = new Float64Array(9).fill(NaN);
  // Returns true when the value moved and there is no AudioParam for it (the legacy setter must run).
  const set = (i, param, value) => {
    if (Math.abs(written[i] - value) < 1e-3) return false;
    const first = Number.isNaN(written[i]);
    written[i] = value;
    return !glide(param, value, first, ctx);
  };

  /** Once per frame, after the camera moved: the listener takes the camera's position and orientation. */
  function updateListener(camera) {
    if (!camera || !listener) return;
    const p = camera.position, q = camera.quaternion;
    const x = p?.x ?? 0, y = p?.y ?? 0, z = p?.z ?? 0;
    if (!Number.isFinite(x + y + z)) return;   // a broken camera must not poison every distance
    pos[0] = x; pos[1] = y; pos[2] = z;
    rotate(q, 0, 0, -1, fwd); rotate(q, 0, 1, 0, up);
    let legacyPos = false, legacyOri = false;
    if (set(0, listener.positionX, pos[0])) legacyPos = true;
    if (set(1, listener.positionY, pos[1])) legacyPos = true;
    if (set(2, listener.positionZ, pos[2])) legacyPos = true;
    for (let i = 0; i < 3; i++) if (set(3 + i, listener[FORWARD_KEYS[i]], fwd[i])) legacyOri = true;
    for (let i = 0; i < 3; i++) if (set(6 + i, listener[UP_KEYS[i]], up[i])) legacyOri = true;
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

  /** Move a panner from panner(). The first placement snaps; later ones glide (GLIDE_TC). */
  function place(node, x, y, z) {
    if (!node?.panner || !Number.isFinite(x + y + z)) return;
    const pn = node.panner, l = node.last;
    if (!(Math.abs(l[0] - x) + Math.abs(l[1] - y) + Math.abs(l[2] - z) <= .01)) {
      const first = Number.isNaN(l[0]);
      l[0] = x; l[1] = y; l[2] = z;
      if (pn.positionX) {
        glide(pn.positionX, x, first, ctx); glide(pn.positionY, y, first, ctx); glide(pn.positionZ, z, first, ctx);
      } else pn.setPosition?.(x, y, z);
    }
    if (node.filter) {
      const d = distanceTo(x, y, z);
      const hz = 18000 - 14000 * Math.min(1, d / 150);
      if (Math.abs((node.hz ?? 0) - hz) > hz * .005) {
        const first = node.hz == null;
        node.hz = hz;
        glide(node.filter.frequency, hz, first, ctx);
      }
    }
  }

  // HRTF budget. setHrtf() switches a live panner's model (call it on a focus change, never per frame);
  // releasePanner() gives a panner's slot back when it is disconnected.
  let hrtfCount = 0;
  /** Switch a panner from panner() to HRTF (on) or equal-power. Returns whether it is HRTF afterwards. */
  function setHrtf(node, on) {
    if (!node?.panner) return false;
    on = !!on && !lowPower;
    if (!!node.hrtf === on) return on;
    if (on && hrtfCount >= HRTF_MAX) return false;
    try { node.panner.panningModel = on ? 'HRTF' : 'equalpower'; } catch { return !!node.hrtf; }
    node.hrtf = on;
    hrtfCount += on ? 1 : -1;
    return on;
  }
  function releasePanner(node) {
    if (node?.hrtf) { node.hrtf = false; hrtfCount = Math.max(0, hrtfCount - 1); }
  }

  function dopplerRate(memo, x, y, z, dt) {
    if (lowPower) return 1;
    return dopplerStep(memo, distanceTo(x, y, z), dt);
  }

  return {
    updateListener, panner, place, dopplerRate, distanceTo, setHrtf, releasePanner,
    get hrtfCount() { return hrtfCount; },
    listenerPosition: () => pos.slice(),
  };
}
