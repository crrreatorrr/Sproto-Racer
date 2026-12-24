import { existsSync } from 'node:fs';

// A test file with the line "// needs hub-sdk 0.17.0" skips itself while an older SDK is vendored, and
// starts by itself once that is replaced. `sdk-extension-hook.js` does it for the Node tests and
// `vitest.config.js` for the page tests. See `src/hub/sdk-next.js`.

const MARK = /^\/\/ needs hub-sdk 0\.17\.0$/m;
export const OLD_SDK = !existsSync(new URL('../node_modules/@metaverse/hub-sdk/dist/entry/inventory.js', import.meta.url));

/** The code to run instead of the test file `code`, or null to run it as it is. `runner`: 'node:test' or 'vitest'. */
export function insteadOf(code, runner) {
  if (!OLD_SDK || !MARK.test(code)) return null;
  return `import { it } from '${runner}';\nit.skip('needs hub-sdk 0.17.0', () => {});\n`;
}
