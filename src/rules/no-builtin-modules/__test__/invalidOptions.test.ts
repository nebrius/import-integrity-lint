import { join } from 'node:path';

import type { ESLint } from 'eslint';
import { Linter } from 'eslint';
import { expect, it } from 'vitest';

import { noBuiltinModules } from '../rule.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');

// ESLint's rule types and typescript-eslint's don't line up, though the rule
// is the same object at runtime
const plugin = {
  rules: { 'no-builtin-modules': noBuiltinModules },
} as unknown as ESLint.Plugin;

function verifyWithAllow(allow: unknown) {
  const linter = new Linter({ configType: 'flat' });
  return () =>
    linter.verify(
      'export {};',
      [
        {
          files: ['**/*.ts'],
          plugins: { 'import-integrity': plugin },
          rules: {
            'import-integrity/no-builtin-modules': ['error', { allow }],
          },
          settings: {
            'import-integrity': { packageRootDir: TEST_PACKAGE_DIR },
          },
        },
      ],
      FILE_A
    );
}

// A provider written with its colon would never match, so it is rejected
it.each([['node:'], [['bun', 'node:']]])(
  'Fails ESLint config validation for allow %j',
  (allow) => {
    expect(verifyWithAllow(allow)).toThrow(/should match pattern/);
  }
);

it.each([['node'], [['bun', 'node']], [[]]])(
  'Passes ESLint config validation for allow %j',
  (allow) => {
    expect(verifyWithAllow(allow)).not.toThrow();
  }
);
