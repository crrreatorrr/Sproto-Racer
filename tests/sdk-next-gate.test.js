import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as next from '../src/hub/sdk-next.js';
import { insteadOf, OLD_SDK } from './sdk-next-gate.js';

// Without the mark, so it runs with every SDK: otherwise tests could stay skipped and nobody would see it.

it('the tests that need the next SDK run exactly when the game uses it', () => {
  assert.equal(next.SDK_NEXT, !OLD_SDK);
  const { SDK_NEXT, ...names } = next;
  for (const [name, value] of Object.entries(names)) assert.equal(value !== undefined, SDK_NEXT, name);
});

it('skips only a file with the mark, and only while the SDK is old', () => {
  const marked = "// @vitest-environment-options {}\n// needs hub-sdk 0.17.0\nimport 'x';\n";
  assert.equal(insteadOf(marked, 'vitest') !== null, OLD_SDK);
  assert.equal(insteadOf("// It needs hub-sdk 0.17.0 one day.\nimport 'x';\n", 'vitest'), null);
});
