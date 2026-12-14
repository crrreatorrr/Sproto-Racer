// Saved volume sliders (docs/audio/SOUND_ARCHITECTURE.md §0, §3.4). Pure: storage is passed in.

export const VOLUME_KEYS = { master: 'sproto.vol.master', music: 'sproto.vol.music', sfx: 'sproto.vol.sfx' };
export const DEFAULT_VOLUMES = Object.freeze({ master: .85, music: .7, sfx: .9 });

const clean = (v, fallback) => {
  const n = typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
};

export function loadVolumes(storage) {
  const out = { ...DEFAULT_VOLUMES };
  for (const bus of Object.keys(VOLUME_KEYS)) {
    let raw = null;
    try { raw = storage?.getItem(VOLUME_KEYS[bus]) ?? null; } catch { /* storage may be blocked */ }
    out[bus] = clean(raw, DEFAULT_VOLUMES[bus]);
  }
  return out;
}

/** Store one slider (0..1). Returns the clamped value, or null for an unknown bus. */
export function saveVolume(storage, bus, v) {
  if (!(bus in VOLUME_KEYS)) return null;
  const value = clean(v, DEFAULT_VOLUMES[bus]);
  try { storage?.setItem(VOLUME_KEYS[bus], String(Math.round(value * 1000) / 1000)); } catch { /* storage may be blocked */ }
  return value;
}
