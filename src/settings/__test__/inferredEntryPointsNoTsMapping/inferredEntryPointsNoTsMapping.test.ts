import { join } from 'node:path';

import { expect, it } from 'vitest';

import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_INDEX = join(TEST_PACKAGE_DIR, 'src', 'index.ts');

it('Skips inferring compiled exports that do not exist on disk when there is no tsconfig mapping', () => {
  const { packageSettings } = getAllPackageSettings({
    filename: FILE_INDEX,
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

  // The export points at a compiled artifact (./dist/index.js) that isn't on
  // disk, and without a tsconfig mapping it can't be traced back to source —
  // so nothing is inferred, even though exports are present
  expect(packageSettings.entryPoints).toEqual([]);
});
