import { defineConfig } from 'vite';

// Same-origin `/v2` reaches a local Nakama when VITE_NAKAMA_URL is empty, and a production build
// always uses it unless VITE_NAKAMA_URL is set. `vite dev` without the variable talks to
// http://127.0.0.1:7350 directly, as the other games do (src/hub/link.js `nakamaUrl`).
// Production serves the game at https://play.<domain>/sproto-racer/, so a build defaults to that
// base, and `vite preview` serves that build at it; `vite dev` stays at `/`. The dev hub builds it
// with VITE_BASE=/play/sproto-racer/.
// Every asset URL has to go through `base`: import it, or keep it in public/ and reference it
// from index.html or CSS, where Vite adds the prefix.
export const PRODUCTION_BASE = '/sproto-racer/';

export function resolveBase(command, isPreview = false, envBase = process.env.VITE_BASE) {
  const raw = (envBase ?? '').trim();
  if (raw) return raw.endsWith('/') ? raw : `${raw}/`;
  return command === 'build' || isPreview ? PRODUCTION_BASE : '/';
}

export default defineConfig(({ command, isPreview }) => ({
  base: resolveBase(command, isPreview),
  server: {
    proxy: {
      '/v2': { target: 'http://127.0.0.1:7350', changeOrigin: true },
      '/ws': { target: 'http://127.0.0.1:7350', ws: true, changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /node_modules[\\/]three[\\/]build[\\/]/ },
            { name: 'three-addons', test: /node_modules[\\/]three[\\/]examples[\\/]/ },
            { name: 'circuit-meshes', test: /circuit-meshes\.json$/ },
            { name: 'hub-sdk', test: /vendor[\\/]hub-sdk|node_modules[\\/]@heroiclabs/ },
            {
              name: 'car-art',
              test: /src[\\/](hexshift|crestline|barrage|ironhide|geep|skipper|manta|saucer|shopping-cart|kart-assembly)\.js$/,
            },
          ],
        },
      },
    },
  },
}));
