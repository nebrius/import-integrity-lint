import { join, sep } from 'node:path';

import { expect, it, vi } from 'vitest';

import type { ParsedPackageSettings } from '../../settings.js';
import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'src', 'a.ts');

// A tsconfig `paths` entry pointing at a location that doesn't exist must not
// bring down the whole rule. tsc keeps such an entry, and imports through it
// name no file, so it is kept and warned about. Its target may be created
// later, as generated code is.
it('Keeps tsconfig paths entries that do not resolve to anything on disk, with a warning', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

  // The implementation must not throw even though `@missing` and `@missing/*`
  // resolve to nothing on disk.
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

  // Entry points / externally imported are populated with internal defaults;
  // override them so the test focuses on alias resolution.
  packageSettings.entryPoints = [];
  packageSettings.externallyImported = [];

  const expected: ParsedPackageSettings = {
    repoRootDir: TEST_PACKAGE_DIR,
    packageRootDir: TEST_PACKAGE_DIR,
    packageName: undefined,
    entryPoints: [],
    externallyImported: [],
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    testFilePatterns: [],
    wildcardAliases: {
      '@missing/': join(TEST_PACKAGE_DIR, 'src', 'no-such-dir') + sep,
    },
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {
      // Stored as written. The resolver turns it into a file
      '@valid': join(TEST_PACKAGE_DIR, 'src', 'a'),
      '@missing': join(TEST_PACKAGE_DIR, 'src', 'does-not-exist'),
    },
  };
  expect(packageSettings).toEqual(expected);

  // Both missing entries should have produced a warning, and the valid one
  // none
  const warnings = warnSpy.mock.calls.map(([msg]) => msg as string);
  expect(
    warnings.some((m) => m.includes('@missing') && !m.includes('@missing/'))
  ).toBe(true);
  expect(warnings.some((m) => m.includes('@missing/'))).toBe(true);
  expect(warnings.some((m) => m.includes('@valid'))).toBe(false);

  warnSpy.mockRestore();
});
