import { join, sep } from 'node:path';

import { expect, it, vi } from 'vitest';

import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'src', 'a.ts');

// A tsconfig `paths` entry pointing to a non-existent location used to throw,
// crashing the rule outright. The plugin now warns and keeps the alias, as tsc
// keeps the entry.
it('Warns about tsconfig.compilerOptions.paths that name nothing on disk instead of throwing', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

  const { packageSettings } = getAllPackageSettings({
    filename: FILE_A,
    settings: {
      'import-integrity': {
        packageRootDir: TEST_PACKAGE_DIR,
      },
    },
  });
  expect(packageSettings?.wildcardAliases).toEqual({
    '@/': join(TEST_PACKAGE_DIR, 'some', 'fake', 'path') + sep,
  });

  const expectedMessage = `tsconfig path "some/fake/path/*" for alias "@/*" in ${join(TEST_PACKAGE_DIR, 'tsconfig.json')} does not exist`;
  const matched = warnSpy.mock.calls.some(([msg]) =>
    typeof msg === 'string' ? msg.includes(expectedMessage) : false
  );
  expect(matched).toBe(true);

  warnSpy.mockRestore();
});
