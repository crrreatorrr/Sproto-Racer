import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import config from '../vitest.config.js';

// RACE-007: cases that build whole circuits took 2-5x longer on a loaded machine and failed
// `npm test` on the 5 s default (circuit-lighting) and a hand-set 15 s (render-optimizations).
// Every case gets a minute; a hand-set timeout may only make that longer.
const MINUTE = 60_000;
const qa = path.dirname(fileURLToPath(import.meta.url));

describe('vitest timeouts', () => {
  it('gives every case and hook at least a minute', () => {
    expect(config.test.testTimeout).toBeGreaterThanOrEqual(MINUTE);
    expect(config.test.hookTimeout).toBeGreaterThanOrEqual(MINUTE);
  });

  it('has no hand-set timeout shorter than that', () => {
    const short = [];
    for (const name of fs.readdirSync(qa).filter((file) => file.endsWith('.test.js'))) {
      const source = fs.readFileSync(path.join(qa, name), 'utf8');
      // A timeout after a case's or hook's closing brace, on its own line: `}, 15000);`
      for (const match of source.matchAll(/^\s*\}\s*,\s*([0-9][0-9_]*)\s*\);/gm)) {
        const ms = Number(match[1].replaceAll('_', ''));
        if (ms < MINUTE) short.push(`${name}: ${match[1]}`);
      }
    }
    expect(short).toEqual([]);
  });
});
