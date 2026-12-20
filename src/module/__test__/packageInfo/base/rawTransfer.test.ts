import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type * as OxcParser from 'oxc-parser';
import { rawTransferSupported } from 'oxc-parser';
import { afterEach, expect, it, vi } from 'vitest';

import type { BaseFileDetails } from '../../../../types/base.js';
import { isCodeFile } from '../../../../util/code.js';
import { computeFileDetails } from '../../../computeBaseInfo.js';

const SRC_DIR = join(import.meta.dirname, '..', '..', '..', '..');

// Every code file in the test projects, which between them hold each kind of
// statement the plugin reads, including the ones that need the syntax tree
const FIXTURES = readdirSync(SRC_DIR, { recursive: true, encoding: 'utf-8' })
  .filter(
    (path) =>
      /(^|[\\/])__test__[\\/](.+[\\/])?project[\\/]/.test(path) &&
      isCodeFile(path)
  )
  .map((path) => join(SRC_DIR, path));

function getDetails(compute: typeof computeFileDetails, filePath: string) {
  const details: BaseFileDetails = compute({
    filePath,
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });
  return details.fileType === 'code'
    ? { ...details, lastUpdatedAt: 0 }
    : details;
}

afterEach(() => {
  vi.doUnmock('oxc-parser');
  vi.doUnmock('../../../../native/binding.js');
  vi.resetModules();
});

// A runtime without raw transfer, such as Electron, gets the default transfer
it('Reads every test project file the same without raw transfer', async () => {
  // Otherwise both runs below would take the default transfer
  expect(rawTransferSupported()).toBe(true);
  expect(FIXTURES.length).toBeGreaterThan(100);

  const rawTransferOptions: unknown[] = [];
  vi.resetModules();
  // Raw transfer is the TypeScript path's, which runs when the native binding
  // isn't there
  vi.doMock('../../../../native/binding.js', () => ({
    nativeBinding: undefined,
  }));
  vi.doMock('oxc-parser', async (importOriginal) => {
    const original = await importOriginal<typeof OxcParser>();
    return {
      ...original,
      rawTransferSupported: () => false,
      parseSync: (...args: Parameters<typeof OxcParser.parseSync>) => {
        rawTransferOptions.push(args[2]?.rawTransfer);
        return original.parseSync(...args);
      },
    };
  });
  const { computeFileDetails: computeWithoutRawTransfer } =
    await import('../../../computeBaseInfo.js');

  expect(
    FIXTURES.filter(
      (filePath) =>
        !isDeepStrictEqual(
          getDetails(computeWithoutRawTransfer, filePath),
          getDetails(computeFileDetails, filePath)
        )
    )
  ).toEqual([]);
  expect(new Set(rawTransferOptions)).toEqual(new Set([false]));
});
