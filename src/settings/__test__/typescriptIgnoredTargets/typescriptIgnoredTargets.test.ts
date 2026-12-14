import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { getPackageInfo, initializePackage } from '../../../module/module.js';
import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_CONSUMER = join(TEST_PACKAGE_DIR, 'src', 'consumer.ts');

// tsc resolves an import through a `paths` entry into build/ or a dot-folder to
// the file there. Those folders are never analyzed, so the import names no
// file, but the alias still claims it: `@/gen/x` does not fall to `@/*` and
// `src/gen/x.ts`, and `#site/content` is first party with no file, not a third
// party package missing from package.json. Both targets exist, so nothing
// warns.
it('Keeps tsconfig aliases whose targets are in ignored folders, so they still claim their imports', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { packageSettings } = getAllPackageSettings({
    filename: FILE_CONSUMER,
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
  expect(warnSpy.mock.calls).toEqual([]);
  warnSpy.mockRestore();

  initializePackage(packageSettings);
  const consumer = getPackageInfo(TEST_PACKAGE_DIR).files.get(FILE_CONSUMER);
  if (consumer?.fileType !== 'code') {
    throw new Error('consumer.ts should be a code file');
  }
  expect(
    consumer.singleImports.map(
      ({ moduleSpecifier, resolvedModuleType, resolvedModulePath }) => ({
        moduleSpecifier,
        resolvedModuleType,
        resolvedModulePath,
      })
    )
  ).toEqual([
    {
      moduleSpecifier: '@/gen/x',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    },
    {
      moduleSpecifier: '#site/content',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    },
  ]);
});
