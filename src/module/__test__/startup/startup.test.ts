import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import type { ParsedPackageSettings } from '../../../settings/settings.js';
import {
  getPackageInfo,
  initializePackage,
  updateCacheForFile,
} from '../../module.js';

const SINGLEREPO_DIR = join(import.meta.dirname, 'project');
const SINGLEREPO_FILE_A = join(SINGLEREPO_DIR, 'a.ts');

it('Updates cache when a new file is added', () => {
  const settings: ParsedPackageSettings = {
    repoRootDir: SINGLEREPO_DIR,
    packageRootDir: SINGLEREPO_DIR,
    packageName: 'test',
    wildcardAliases: {},
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {},
    entryPoints: [],
    externallyImported: [],
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    testFilePatterns: [],
  };
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  initializePackage(settings);

  // The package's only code file can't be parsed, so nothing was analyzed. In
  // single-package mode the warning doesn't point at ignorePackages, which only
  // exists in monorepo mode
  expect(warnSpy).toHaveBeenCalledTimes(1);
  expect(warnSpy.mock.calls[0][0]).toContain(
    `No code files in package ${SINGLEREPO_DIR} were analyzed`
  );
  expect(warnSpy.mock.calls[0][0]).not.toContain('ignorePackages');
  warnSpy.mockRestore();

  let packageInfo = getPackageInfo(SINGLEREPO_DIR);
  // a.ts on disk has a syntax error. Startup records a whole entry for it, with
  // no imports or exports, which the later phases see as a file that isn't
  // code. This guards against a past regression where a parse failure on
  // startup would crash the plugin or leave a half-populated entry behind.
  expect(packageInfo.files.size).toBe(1);
  expect(packageInfo).toMatchAnalyzedSpec({
    [SINGLEREPO_FILE_A]: { fileType: 'other' },
  });

  updateCacheForFile({
    filePath: SINGLEREPO_FILE_A,
    fileContents: 'export const a = 10;',
    packageSettings: settings,
  });

  packageInfo = getPackageInfo(SINGLEREPO_DIR);
  expect(packageInfo).toMatchAnalyzedSpec({
    [SINGLEREPO_FILE_A]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      singleImports: [],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
      exports: [
        {
          type: 'export',
          barrelImportedBy: [],
          exportName: 'a',
          importedBy: [],
          externallyImportedBy: [],
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      ],
    },
  });
});

// A package inside a monorepo, whose repo root is a folder above it, can be
// left out of the analysis, so the warning says how
it('Warns about a monorepo package with no analyzed code that it can be ignored', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  initializePackage({
    repoRootDir: join(SINGLEREPO_DIR, '..'),
    packageRootDir: SINGLEREPO_DIR,
    packageName: 'test',
    wildcardAliases: {},
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {},
    entryPoints: [],
    externallyImported: [],
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    testFilePatterns: [],
  });
  expect(warnSpy).toHaveBeenCalledTimes(1);
  expect(warnSpy.mock.calls[0][0]).toContain(
    `No code files in package ${SINGLEREPO_DIR} were analyzed`
  );
  expect(warnSpy.mock.calls[0][0]).toContain('add it to ignorePackages');
  warnSpy.mockRestore();
});
