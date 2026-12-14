// Small browser facts the audio runtime needs (docs/audio/SOUND_ARCHITECTURE.md §3.4).
// Nothing here runs at import time: no AudioContext, no <audio>, no canPlayType until called.

const viteEnv = () => {
  try { return import.meta.env ?? {}; } catch { return {}; }
};

/** URL of a manifest file (relative to public/). The manifest's basePath is never used. */
export function assetUrl(file) {
  let base = viteEnv().BASE_URL ?? '/';
  if (!base.endsWith('/')) base += '/';
  return base + String(file).replace(/^\/+/, '');
}

/** True when the page can make a Web Audio context. */
export function hasWebAudio() {
  return !!(globalThis.AudioContext || globalThis.webkitAudioContext);
}

/** The compressed format to try first. Call only after unlock: it makes a throwaway <audio>. */
export function pickCodec() {
  try {
    const el = globalThis.document?.createElement('audio');
    const answer = el?.canPlayType?.('audio/ogg; codecs=opus') ?? '';
    return answer === 'probably' || answer === 'maybe' ? 'ogg' : 'm4a';
  } catch {
    return 'm4a';
  }
}

/** Vite dev build (false in node and in production builds). */
export function isDev() {
  return !!viteEnv().DEV;
}

/** `?audiolog=1` in the address turns on console.debug('[audio]', …) traces. */
export function audioLogOn() {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get('audiolog') === '1'; } catch { return false; }
}
