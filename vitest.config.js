import { defineConfig } from 'vitest/config';
import { insteadOf, OLD_SDK } from './tests/sdk-next-gate.js';

export default defineConfig({
  // Only there while the vendored SDK is old: Vitest keeps processed files in node_modules/.vitest-cache and
  // knows a plugin by its name alone, so a plugin that stayed would keep the tests skipped after the change.
  plugins: OLD_SDK ? [{
    name: 'needs-newer-sdk',
    enforce: 'pre',
    transform: (code, id) => (id.endsWith('.test.js') ? insteadOf(code, 'vitest') : null),
  }] : [],
  test: {
    environment: 'happy-dom',
    include: ['qa/**/*.test.js'],
    // Many cases build whole circuits. On a loaded machine they ran 2-5x slower and timed out
    // on the 5 s default (RACE-007). qa/test-timeouts.test.js keeps hand-set timeouts no shorter.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
