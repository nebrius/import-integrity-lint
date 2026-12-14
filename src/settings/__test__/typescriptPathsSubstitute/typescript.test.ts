import { join } from 'node:path';

import { expect, it } from 'vitest';

import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const SRC_DIR = join(TEST_PACKAGE_DIR, 'src');

// A tsconfig `paths` entry is kept when it names a module on disk the way an
// import would, and is stored as written. The resolver turns it into a file
// at each resolution, against the files analyzed at that moment.
const TSCONFIG_ALIASES = {
  // Only the TypeScript file it compiles from exists
  '@only-ts': join(SRC_DIR, 'only-ts.js'),
  '@both': join(SRC_DIR, 'both.js'),
  // Only a declaration exists
  '@types': join(SRC_DIR, 'types'),
  // A file and a folder share the name
  '@utils': join(SRC_DIR, 'utils'),
};

function getFixedAliases(alias?: Record<string, string>) {
  const { packageSettings } = getAllPackageSettings({
    filename: join(SRC_DIR, 'only-ts.ts'),
    settings: {
      'import-integrity': {
        mode: 'one-shot',
        packageRootDir: TEST_PACKAGE_DIR,
        ...(alias && { alias }),
      },
    },
  });
  if (!packageSettings) {
    throw new Error('packageSettings should be defined');
  }
  return packageSettings.fixedAliases;
}

it('Keeps tsconfig paths entries that name a module, as written', () => {
  expect(getFixedAliases()).toEqual(TSCONFIG_ALIASES);
});

// Settings aliases replace the tsconfig ones rather than adding to them
it('Stores a settings alias as written', () => {
  expect(
    getFixedAliases({
      '@bare': './src/only-ts',
      '@decl': './src/types',
      '@data': './src/data',
      '@missing': './src/missing',
    })
  ).toEqual({
    '@bare': join(SRC_DIR, 'only-ts'),
    '@decl': join(SRC_DIR, 'types'),
    '@data': join(SRC_DIR, 'data'),
    '@missing': join(SRC_DIR, 'missing'),
  });
});
