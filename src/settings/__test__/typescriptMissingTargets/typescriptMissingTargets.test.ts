import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { getPackageInfo, initializePackage } from '../../../module/module.js';
import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_CONSUMER = join(TEST_PACKAGE_DIR, 'src', 'consumer.ts');

// tsc keeps a `paths` entry whose target doesn't exist, and an import through
// it names no file. Neither `fixed.ts` nor `generated/` exists, so `@/x` does
// not fall to `@/*` and `src/x.ts`, and `@gen/client` is first party with no
// file, not a third party package missing from package.json. `@xdir`'s target
// ends in `/`, so it names only a folder `src/x/`, which doesn't exist, and
// not the file `src/x.ts` beside it.
it('Keeps tsconfig aliases whose targets are missing, so they still claim their imports', () => {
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
  expect(warnSpy.mock.calls).toHaveLength(3);
  expect(String(warnSpy.mock.calls[2][0])).toContain(
    'tsconfig path "./src/x/" for alias "@xdir"'
  );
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
      moduleSpecifier: '@/x',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    },
    {
      moduleSpecifier: '@gen/client',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    },
    {
      moduleSpecifier: '@xdir',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    },
  ]);
});
