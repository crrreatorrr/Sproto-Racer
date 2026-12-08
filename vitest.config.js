import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['qa/**/*.test.js'],
    // Many cases build whole circuits. On a loaded machine they ran 2-5x slower and timed out
    // on the 5 s default (RACE-007). qa/test-timeouts.test.js keeps hand-set timeouts no shorter.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
