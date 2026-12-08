import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendored = JSON.parse(fs.readFileSync(path.join(root, 'vendor/hub-sdk/package.json'), 'utf8')).version;

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(file) : /\.(js|mjs)$/.test(entry.name) ? [file] : [];
  });
}

describe('hub-sdk version notes', () => {
  it('names the vendored hub-sdk version wherever src/ names one', () => {
    const stale = [];
    for (const file of sourceFiles(path.join(root, 'src'))) {
      for (const [, version] of fs.readFileSync(file, 'utf8').matchAll(/hub-sdk (\d+\.\d+\.\d+)/g)) {
        if (version !== vendored) stale.push(`${path.relative(root, file)}: ${version}`);
      }
    }
    assert.deepEqual(stale, [], `vendored hub-sdk is ${vendored}`);
  });
});
