import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { LOCAL_NAKAMA_URL, nakamaUrlFor } from '../src/hub/link.js';
import { PRODUCTION_BASE, refuseDevValues, resolveBase } from '../vite.config.js';

// XREPO-003: a production build never talks to Nakama on the player's own machine.
describe('Nakama URL', () => {
  it('uses VITE_NAKAMA_URL whenever it is set', () => {
    assert.equal(nakamaUrlFor({ envUrl: 'https://nk.example.com/', prod: true }), 'https://nk.example.com');
    assert.equal(nakamaUrlFor({ envUrl: LOCAL_NAKAMA_URL, prod: false }), LOCAL_NAKAMA_URL);
  });

  it('uses this page (same origin) in a production build without it, or when it is empty', () => {
    assert.equal(nakamaUrlFor({ prod: true }), '');
    assert.equal(nakamaUrlFor({ envUrl: '', prod: true }), '');
    assert.equal(nakamaUrlFor({ envUrl: '', prod: false }), '');
  });

  it('falls back to the local compose Nakama only under vite dev', () => {
    assert.equal(nakamaUrlFor({ prod: false }), LOCAL_NAKAMA_URL);
    assert.equal(nakamaUrlFor(), LOCAL_NAKAMA_URL);
  });
});

// XREPO-002: production serves the game at play.<domain>/sproto-racer/.
describe('Vite base', () => {
  it('defaults a build and its preview to the production path', () => {
    assert.equal(PRODUCTION_BASE, '/sproto-racer/');
    assert.equal(resolveBase('build', false, undefined), '/sproto-racer/');
    assert.equal(resolveBase('serve', true, ''), '/sproto-racer/');
  });

  it('keeps vite dev at the root', () => {
    assert.equal(resolveBase('serve', false, undefined), '/');
  });

  it('lets VITE_BASE choose, with a trailing slash', () => {
    assert.equal(resolveBase('build', false, '/play/sproto-racer/'), '/play/sproto-racer/');
    assert.equal(resolveBase('build', false, '/play/sproto-racer'), '/play/sproto-racer/');
    assert.equal(resolveBase('serve', false, './'), './');
  });
});

// The hub refuses to publish a build that contains a practice credential.
describe('practice credentials in a build', () => {
  const check = (key, text) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'racer-dist-'));
    try {
      fs.mkdirSync(path.join(dir, 'assets'));
      fs.writeFileSync(path.join(dir, 'assets', 'index.js'), text);
      const plugin = refuseDevValues();
      plugin.configResolved({ env: { VITE_NAKAMA_SERVER_KEY: key } });
      plugin.writeBundle({ dir });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it('fails a build with a key, naming the file and the value but not the key', () => {
    assert.throws(() => check('made-up-key', 'a="made-up-key",b="defaultkey"'), (error) => {
      assert.match(error.message, /assets[\\/]index\.js: defaultkey/);
      assert.doesNotMatch(error.message, /made-up-key/);
      return true;
    });
  });

  it('passes a clean build with a key, and a build without one for this computer', () => {
    check('made-up-key', 'a="made-up-key"');
    check(undefined, 'b="defaultkey"');
  });
});
