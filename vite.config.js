import fs from 'node:fs';
import path from 'node:path';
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

// The practice credentials that the hub's deploy/scripts/check-dist-secrets.sh (DEV_VALUES)
// refuses anywhere in a published build.
const DEV_VALUES = [
  'defaultkey', 'localdb', 'localhttpkey', 'defaulthttpkey', 'defaultencryptionkey',
  'defaultrefreshencryptionkey', 'dev-ticket-hmac-key', 'dev-recovery-pepper', 'dev-audit-key',
];

/** One `file: value` line for each practice credential in the files under `dir`. */
function devValuesIn(dir) {
  return fs.readdirSync(dir, { recursive: true }).flatMap((file) => {
    const full = path.join(dir, file);
    if (!fs.statSync(full).isFile()) return [];
    const bytes = fs.readFileSync(full);
    return DEV_VALUES.filter((value) => bytes.includes(value)).map((value) => `${file}: ${value}`);
  });
}

// A build that is given a server key is meant for the hub, so it fails here instead of at publishing.
export function refuseDevValues() {
  let serverKey;
  return {
    name: 'refuse-dev-values',
    apply: 'build',
    configResolved(config) { serverKey = config.env.VITE_NAKAMA_SERVER_KEY; },
    writeBundle({ dir }) {
      const found = serverKey ? devValuesIn(dir) : [];
      if (found.length) throw new Error(`This build has a server key but still contains a practice credential:\n${found.join('\n')}`);
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  base: resolveBase(command, isPreview),
  plugins: [refuseDevValues()],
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
