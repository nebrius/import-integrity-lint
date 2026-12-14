import { join } from 'node:path';

import { expect, it } from 'vitest';

import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'src', 'a.ts');

// src-gen/ is outside the tsconfig rootDir src/ and inside the package. tsc
// compiles imports through the alias, rootDir only constrains the files it
// emits, and the plugin analyzes every file under packageRootDir, so the alias
// is kept
it('Keeps tsconfig paths inside the package and outside tsconfig rootDir', () => {
  const { packageSettings } = getAllPackageSettings({
    filename: FILE_A,
    settings: {
      'import-integrity': {
        mode: 'one-shot',
        packageRootDir: TEST_PACKAGE_DIR,
      },
    },
  });
  if (!packageSettings) {
    throw new Error('packageSettings should be defined');
  }
  expect(packageSettings.wildcardAliases).toEqual({
    '@/': join(TEST_PACKAGE_DIR, 'src/'),
    '@gen/': join(TEST_PACKAGE_DIR, 'src-gen/'),
  });
});
