import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import type { ParsedPackageSettings } from '../../settings.js';
import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'src', 'a.ts');
// `exports` whose target names no file, so no entry point is inferred. Its own
// tsconfig.json keeps the repo's, whose `outDir` would add a warning, from
// being read
const EXPORTS_PACKAGE_DIR = join(import.meta.dirname, 'exports-project');
// No package.json, and entry points in import-integrity.config.json
const NO_PACKAGE_JSON_DIR = join(import.meta.dirname, 'no-package-json');
const NAMED_PACKAGE_DIR = join(import.meta.dirname, '..', 'package', 'project');

it('Fetchings settings from package.json', () => {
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

  // This contains the default entry point setting, which is an internal
  // representation that's difficult to represent here, so we just override it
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
    wildcardAliases: {},
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {},
  };
  expect(packageSettings).toEqual(expected);
});

// The warnings that building a package's settings prints. Only this spy is
// restored, since restoring every mock would also undo the setup's shim that
// turns an exit into a throw
function getSettingsWarnings(
  packageRootDir: string,
  extraSettings: Record<string, unknown> = {}
) {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    getAllPackageSettings({
      filename: join(packageRootDir, 'src', 'a.ts'),
      settings: {
        'import-integrity': {
          mode: 'one-shot',
          packageRootDir,
          ...extraSettings,
        },
      },
    });
    return warnSpy.mock.calls.map(([message]) => String(message));
  } finally {
    warnSpy.mockRestore();
  }
}

function noNameWarning(packageRootDir: string): unknown {
  return expect.stringContaining(
    `Package ${packageRootDir} declares entry points, in entryPointFiles or through exports or main in package.json, but has no package name`
  );
}

it("Doesn't warn about a package with no name and no entry points", () => {
  expect(getSettingsWarnings(TEST_PACKAGE_DIR)).toEqual([]);
});

it('Warns about entry points in a package with no name', () => {
  expect(
    getSettingsWarnings(TEST_PACKAGE_DIR, {
      entryPointFiles: { '.': './src/a.ts' },
    })
  ).toEqual([noNameWarning(TEST_PACKAGE_DIR)]);
});

it('Warns about `exports` in a package with no name, though no entry point is inferred from it', () => {
  expect(getSettingsWarnings(EXPORTS_PACKAGE_DIR)).toEqual([
    noNameWarning(EXPORTS_PACKAGE_DIR),
  ]);
});

it('Warns about entry points in a package with no package.json', () => {
  expect(getSettingsWarnings(NO_PACKAGE_JSON_DIR)).toEqual([
    noNameWarning(NO_PACKAGE_JSON_DIR),
  ]);
});

it("Doesn't warn about entry points in a package with a name", () => {
  expect(
    getSettingsWarnings(NAMED_PACKAGE_DIR, {
      entryPointFiles: { '.': './src/a.ts' },
    })
  ).toEqual([]);
});
