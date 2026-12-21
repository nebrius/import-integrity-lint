import { join } from 'node:path';

import { expect, it } from 'vitest';

import { getPackageJsonSettings } from '../../package.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');

it('Parses package.json exports with conditional resolution and main fallback', () => {
  const result = getPackageJsonSettings(TEST_PACKAGE_DIR);

  expect(result).toEqual({
    packageName: 'package-exports-test',
    subpathImports: { exact: {}, wildcard: [] },
    exports: {
      // exports['.'] takes precedence over main
      '.': './root.js',
      // string export passes through unchanged
      './string': './string.js',
      // each conditional precedence level resolves to the highest-priority condition present
      './node-addons': './na.js',
      './node': './n.js',
      './import': './i.js',
      './require': './r.js',
      './module-sync': './ms.js',
      './default': './d.js',
      // standard Node.js conditions take precedence over "types"
      './types-fallthrough': './i.js',
      // "types" is used as a final fallback when no standard Node.js
      // condition matches (e.g. type-only packages)
      './types-only': './t.d.ts',
    },
  });
});
