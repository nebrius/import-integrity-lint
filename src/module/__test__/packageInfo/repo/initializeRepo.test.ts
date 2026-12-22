import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  copyTestProject,
  getEntryPoints,
  setFileDetails,
} from '../../../../__test__/util.js';
import type { ParsedPackageSettings } from '../../../../settings/settings.js';
import {
  getAllPackageSettings,
  markSettingsForRefresh,
} from '../../../../settings/settings.js';
import type { AnalyzedCodeFileDetails } from '../../../../types/analyzed.js';
import type { BasePackageInfo } from '../../../../types/base.js';
import { computeAnalyzedInfo } from '../../../computeAnalyzedInfo.js';
import { computeRepoInfo } from '../../../computeRepoInfo.js';
import { computeResolvedInfo } from '../../../computeResolvedInfo.js';
import {
  getPackageInfo,
  initializePackage,
  initializeRepo,
} from '../../../module.js';

function assertDefined<T>(
  value: T,
  message: string
): asserts value is NonNullable<T> {
  if (value === undefined || value === null) {
    throw new Error(message);
  }
}

// Regression guard for the `initializePackageInfo` duplication bug: the bug
// pushed the same `importEntry` object reference into `externallyImportedBy`
// more than once. Track object identity directly so this guard stays accurate
// even when fixtures legitimately contain multiple imports of the same type
// from the same file (which would share `(filePath, importEntry.type)` but not
// object identity).
function expectNoDuplicateExternalImporters(
  entries: ReadonlyArray<{ importEntry: object }>
) {
  const seen = new WeakSet<object>();
  for (const entry of entries) {
    expect(seen.has(entry.importEntry)).toBe(false);
    seen.add(entry.importEntry);
  }
}

function findExport(fileDetails: AnalyzedCodeFileDetails, exportName: string) {
  return [
    ...fileDetails.exports,
    ...fileDetails.singleReexports,
    ...fileDetails.barrelReexports,
  ].find((entry) => entry.exportName === exportName);
}

// project/monorepo/yarn.lock is load-bearing: @manypkg uses it to detect this
// fixture as a Yarn-workspaces monorepo.
const MONOREPO_DIR = copyTestProject(
  join(import.meta.dirname, 'project', 'monorepo')
);
const PACKAGES_DIR = join(MONOREPO_DIR, 'packages');
const PACKAGE_A_DIR = join(PACKAGES_DIR, 'packageA');
const PACKAGE_B_DIR = join(PACKAGES_DIR, 'packageB');
const PACKAGE_C_DIR = join(PACKAGES_DIR, 'packageC');
const PACKAGE_D_DIR = join(PACKAGES_DIR, 'packageD');
const PACKAGE_E_DIR = join(PACKAGES_DIR, 'packageE');
const PACKAGE_F_DIR = join(PACKAGES_DIR, 'packageF');
const PACKAGE_G_DIR = join(PACKAGES_DIR, 'packageG');
const PACKAGE_H_DIR = join(PACKAGES_DIR, 'packageH');

const FILE_A = join(PACKAGE_A_DIR, 'a.ts');
const FILE_B = join(PACKAGE_B_DIR, 'b.ts');
const FILE_C = join(PACKAGE_C_DIR, 'c.ts');
const FILE_D = join(PACKAGE_D_DIR, 'd.ts');
const FILE_E = join(PACKAGE_E_DIR, 'e.ts');
const FILE_F_A = join(PACKAGE_F_DIR, 'a.ts');
const FILE_F_B = join(PACKAGE_F_DIR, 'b.ts');
const FILE_G_FOO = join(PACKAGE_G_DIR, 'lib', 'foo.ts');
const FILE_G_BAR = join(PACKAGE_G_DIR, 'lib', 'bar.ts');
const FILE_H = join(PACKAGE_H_DIR, 'h.ts');

function initialize() {
  initializeRepo(
    getAllPackageSettings({
      filename: FILE_A,
      settings: {
        'import-integrity': { monorepoRootDir: MONOREPO_DIR },
      },
    }).allPackageSettings
  );
}

it('Cross-package import cycle populates externallyImportedBy on both sides', () => {
  initialize();

  // packageA's A is imported by both packageB (single) and packageE (barrel);
  // check the single importer from packageB here. The barrel importer from
  // packageE is checked in the dedicated barrel-import test.
  const pkgAInfo = getPackageInfo(PACKAGE_A_DIR);
  const fileA = getEntryPoints(pkgAInfo).get('@test/package-a');
  assertDefined(fileA, '@test/package-a entry point missing on packageA');
  const aExport = findExport(fileA, 'A');
  assertDefined(aExport, 'A export missing on @test/package-a');
  expect(aExport).toMatchObject({
    type: 'export',
    exportName: 'A',
    isTypeExport: true,
    isEntryPoint: true,
    isExternallyImported: false,
  });
  const aSingleImporters = aExport.externallyImportedBy.filter(
    (entry) => entry.importEntry.type === 'singleImport'
  );
  expect(aSingleImporters).toHaveLength(1);
  expect(aSingleImporters[0]).toMatchObject({
    packageRootDir: PACKAGE_B_DIR,
    filePath: FILE_B,
    importEntry: {
      type: 'singleImport',
      importName: 'A',
      moduleSpecifier: '@test/package-a',
    },
  });
  expectNoDuplicateExternalImporters(aExport.externallyImportedBy);

  const pkgBInfo = getPackageInfo(PACKAGE_B_DIR);
  const fileB = getEntryPoints(pkgBInfo).get('@test/package-b/b');
  assertDefined(fileB, '@test/package-b/b entry point missing on packageB');
  const bExport = findExport(fileB, 'B');
  assertDefined(bExport, 'B export missing on @test/package-b/b');
  expect(bExport).toMatchObject({
    type: 'export',
    exportName: 'B',
    isTypeExport: true,
    isEntryPoint: true,
    isExternallyImported: false,
  });
  expect(bExport.externallyImportedBy).toHaveLength(1);
  expect(bExport.externallyImportedBy[0]).toMatchObject({
    packageRootDir: PACKAGE_A_DIR,
    filePath: FILE_A,
    importEntry: {
      type: 'singleImport',
      importName: 'B',
      moduleSpecifier: '@test/package-b/b',
    },
  });
  expectNoDuplicateExternalImporters(bExport.externallyImportedBy);
});

it('Cross-package barrelImport populates externallyImportedBy on every entry-point export', () => {
  initialize();

  const pkgAInfo = getPackageInfo(PACKAGE_A_DIR);
  const fileA = getEntryPoints(pkgAInfo).get('@test/package-a');
  assertDefined(fileA, '@test/package-a entry point missing on packageA');
  const aExport = findExport(fileA, 'A');
  assertDefined(aExport, 'A export missing on @test/package-a');

  const barrelImporters = aExport.externallyImportedBy.filter(
    (entry) => entry.importEntry.type === 'barrelImport'
  );
  expect(barrelImporters).toHaveLength(1);
  expect(barrelImporters[0]).toMatchObject({
    packageRootDir: PACKAGE_E_DIR,
    filePath: FILE_E,
    importEntry: {
      type: 'barrelImport',
      isTypeImport: false,
      moduleSpecifier: '@test/package-a',
    },
  });
  expectNoDuplicateExternalImporters(aExport.externallyImportedBy);
});

it('Named barrel reexport entry point tracks cross-package importer', () => {
  initialize();

  const pkgDInfo = getPackageInfo(PACKAGE_D_DIR);
  const fileD = getEntryPoints(pkgDInfo).get('@test/package-d/d');
  assertDefined(fileD, '@test/package-d/d entry point missing on packageD');
  const utilsExport = findExport(fileD, 'utils');
  assertDefined(utilsExport, 'utils export missing on @test/package-d/d');
  expect(utilsExport).toMatchObject({
    type: 'barrelReexport',
    isTypeReexport: false,
    exportName: 'utils',
    isEntryPoint: true,
    isExternallyImported: false,
  });
  expect(utilsExport.externallyImportedBy).toHaveLength(1);
  expect(utilsExport.externallyImportedBy[0]).toMatchObject({
    packageRootDir: PACKAGE_C_DIR,
    filePath: FILE_C,
    importEntry: {
      type: 'singleImport',
      importName: 'utils',
      moduleSpecifier: '@test/package-d/d',
    },
  });
  expectNoDuplicateExternalImporters(utilsExport.externallyImportedBy);
});

it('Entry-point export that is not imported by any other package has empty externallyImportedBy', () => {
  initialize();

  const pkgCInfo = getPackageInfo(PACKAGE_C_DIR);
  const fileC = getEntryPoints(pkgCInfo).get('@test/package-c');
  assertDefined(fileC, '@test/package-c entry point missing on packageC');
  const cExport = findExport(fileC, 'C');
  assertDefined(cExport, 'C export missing on @test/package-c');
  expect(cExport).toMatchObject({
    type: 'export',
    exportName: 'C',
    isTypeExport: false,
    isEntryPoint: true,
    isExternallyImported: false,
  });
  expect(cExport.externallyImportedBy).toEqual([]);
  expectNoDuplicateExternalImporters(cExport.externallyImportedBy);
});

it('Entry-point files for all four packages carry their import specifiers', () => {
  initialize();

  // For each package, pin three invariants at once:
  //   1. The package has one entry point file, under the expected specifier.
  //   2. That file is the exact same object in `files`, and its own
  //      `entryPointSpecifier` is that specifier.
  //   3. Every named export/reexport on that file is marked
  //      `isEntryPoint: true`, which is the per-export fidelity the pre-
  //      refactor `Map<exportName, exportEntry>` test used to provide.
  const cases: Array<{
    dir: string;
    filePath: string;
    specifier: string;
    expectedExportNames: string[];
  }> = [
    {
      dir: PACKAGE_A_DIR,
      filePath: FILE_A,
      specifier: '@test/package-a',
      expectedExportNames: ['A'],
    },
    {
      dir: PACKAGE_B_DIR,
      filePath: FILE_B,
      specifier: '@test/package-b/b',
      expectedExportNames: ['B'],
    },
    {
      dir: PACKAGE_C_DIR,
      filePath: FILE_C,
      specifier: '@test/package-c',
      expectedExportNames: ['C'],
    },
    {
      dir: PACKAGE_D_DIR,
      filePath: FILE_D,
      specifier: '@test/package-d/d',
      // `d.ts` has exactly one named barrel reexport: `export * as utils from
      // './internal.js'`. That entry must be marked as an entry-point export.
      expectedExportNames: ['utils'],
    },
  ];

  for (const { dir, filePath, specifier, expectedExportNames } of cases) {
    const info = getPackageInfo(dir);
    expect([...getEntryPoints(info).keys()]).toEqual([specifier]);
    const registeredFile = getEntryPoints(info).get(specifier);
    expect(registeredFile).toBe(info.files.get(filePath));
    expect(registeredFile?.entryPointSpecifier).toBe(specifier);

    assertDefined(registeredFile, `${specifier} entry point missing`);
    const allExportEntries = [
      ...registeredFile.exports,
      ...registeredFile.singleReexports,
      ...registeredFile.barrelReexports,
    ];
    for (const entry of allExportEntries) {
      expect(entry.isEntryPoint).toBe(true);
    }
    expect(
      allExportEntries
        .map((entry) => entry.exportName)
        .filter((name): name is string => name !== undefined)
        .sort()
    ).toEqual([...expectedExportNames].sort());
  }
});

it('Files inside packageD beyond the entry point are reachable via getPackageInfo', () => {
  initialize();

  const pkgDInfo = getPackageInfo(PACKAGE_D_DIR);
  // d.ts, internal.ts, internal2.ts, package.json, import-integrity.config.json = 5
  expect(pkgDInfo.files.size).toBe(5);
  expect(pkgDInfo.files.has(FILE_D)).toBe(true);
  expect(pkgDInfo.files.has(join(PACKAGE_D_DIR, 'internal.ts'))).toBe(true);
  expect(pkgDInfo.files.has(join(PACKAGE_D_DIR, 'internal2.ts'))).toBe(true);
});

// ─── Multi-subpath entry-point packages (packageF) ──────────────────────────
//
// packageF declares two static subpath entry points: `./a` → a.ts, `./b` →
// b.ts. packageH consumes only `@test/package-f/a`. The assertions pin the
// core behavior of the subpath-aware refactor: cross-package wiring lights
// up only the imported subpath, the non-imported subpath stays cold, and a
// bare `@test/package-f` specifier (no `.` entry registered) must resolve to
// nothing via `packageImportMap`.

it('Multi-subpath package: each subpath is the import specifier of its own entry point file', () => {
  initialize();

  const pkgFInfo = getPackageInfo(PACKAGE_F_DIR);
  expect([...getEntryPoints(pkgFInfo).keys()].sort()).toEqual([
    '@test/package-f/a',
    '@test/package-f/b',
  ]);

  const entryA = getEntryPoints(pkgFInfo).get('@test/package-f/a');
  const entryB = getEntryPoints(pkgFInfo).get('@test/package-f/b');
  expect(entryA).toBe(pkgFInfo.files.get(FILE_F_A));
  expect(entryB).toBe(pkgFInfo.files.get(FILE_F_B));
  expect(entryA?.entryPointSpecifier).toBe('@test/package-f/a');
  expect(entryB?.entryPointSpecifier).toBe('@test/package-f/b');
});

it('Multi-subpath package: cross-package singleImport lights up only the imported subpath', () => {
  initialize();

  const pkgFInfo = getPackageInfo(PACKAGE_F_DIR);
  const fileFA = getEntryPoints(pkgFInfo).get('@test/package-f/a');
  assertDefined(fileFA, '@test/package-f/a entry point missing on packageF');
  const faExport = findExport(fileFA, 'Fa');
  assertDefined(faExport, 'Fa export missing on @test/package-f/a');

  // packageH/h.ts imports `Fa` from `@test/package-f/a`; no other consumers
  // exist, so exactly one external single importer on this specific export.
  expect(faExport.externallyImportedBy).toHaveLength(1);
  expect(faExport.externallyImportedBy[0]).toMatchObject({
    packageRootDir: PACKAGE_H_DIR,
    filePath: FILE_H,
    importEntry: {
      type: 'singleImport',
      importName: 'Fa',
      moduleSpecifier: '@test/package-f/a',
    },
  });
  expectNoDuplicateExternalImporters(faExport.externallyImportedBy);

  // Sibling subpath stays cold: packageH imports neither `@test/package-f/b`
  // nor anything that would resolve to b.ts. If the lookup were still keyed
  // by package name (pre-refactor behavior), a bare or sibling-subpath import
  // would leak onto Fb here.
  const fileFB = getEntryPoints(pkgFInfo).get('@test/package-f/b');
  assertDefined(fileFB, '@test/package-f/b entry point missing on packageF');
  const fbExport = findExport(fileFB, 'Fb');
  assertDefined(fbExport, 'Fb export missing on @test/package-f/b');
  expect(fbExport.externallyImportedBy).toEqual([]);
});

it('Bare package-name specifier does not match any registered subpath entry point', () => {
  initialize();

  // packageH's `import * as bareF from '@test/package-f'` uses a bare package
  // specifier that is not registered as an entry point (packageF only
  // registers `./a` and `./b`). `packageImportMap.get('@test/package-f')`
  // therefore returns undefined and the barrel-import branch in
  // computeRepoInfo is skipped. If the lookup were still keyed by package
  // name, every entry-point export on Fa and Fb would pick up a barrelImport
  // entry here.
  const pkgFInfo = getPackageInfo(PACKAGE_F_DIR);

  for (const specifier of ['@test/package-f/a', '@test/package-f/b']) {
    const entryFile = getEntryPoints(pkgFInfo).get(specifier);
    assertDefined(entryFile, `${specifier} entry point missing on packageF`);
    for (const exportEntry of entryFile.exports) {
      const barrelImporters = exportEntry.externallyImportedBy.filter(
        (e) => e.importEntry.type === 'barrelImport'
      );
      expect(barrelImporters).toEqual([]);
    }
  }
});

// ─── Dynamic (wildcard) entry-point package (packageG) ──────────────────────
//
// packageG declares a single dynamic entry `./lib/*` → `./lib/*.ts`. Per the
// Node.js subpath-exports model, the captured wildcard is substituted back
// into the subpath pattern, so the specifier preserves the `./lib/` prefix:
// `lib/foo.ts` → `@test/package-g/lib/foo` (not `@test/package-g/foo`).
// The wildcard expands to two distinct entry-point specifiers; packageH
// consumes `@test/package-g/lib/foo` only.

it('Dynamic entry point: wildcard expands to one specifier per matching file', () => {
  initialize();

  const pkgGInfo = getPackageInfo(PACKAGE_G_DIR);
  expect([...getEntryPoints(pkgGInfo).keys()].sort()).toEqual([
    '@test/package-g/lib/bar',
    '@test/package-g/lib/foo',
  ]);

  const fooEntry = getEntryPoints(pkgGInfo).get('@test/package-g/lib/foo');
  const barEntry = getEntryPoints(pkgGInfo).get('@test/package-g/lib/bar');
  expect(fooEntry).toBe(pkgGInfo.files.get(FILE_G_FOO));
  expect(barEntry).toBe(pkgGInfo.files.get(FILE_G_BAR));
  expect(fooEntry?.entryPointSpecifier).toBe('@test/package-g/lib/foo');
  expect(barEntry?.entryPointSpecifier).toBe('@test/package-g/lib/bar');
});

it('Dynamic entry point: cross-package singleImport lights up only the matching wildcard expansion', () => {
  initialize();

  const pkgGInfo = getPackageInfo(PACKAGE_G_DIR);
  const fooFile = getEntryPoints(pkgGInfo).get('@test/package-g/lib/foo');
  assertDefined(
    fooFile,
    '@test/package-g/lib/foo entry point missing on packageG'
  );
  const fooExport = findExport(fooFile, 'Foo');
  assertDefined(fooExport, 'Foo export missing on @test/package-g/lib/foo');

  expect(fooExport.externallyImportedBy).toHaveLength(1);
  expect(fooExport.externallyImportedBy[0]).toMatchObject({
    packageRootDir: PACKAGE_H_DIR,
    filePath: FILE_H,
    importEntry: {
      type: 'singleImport',
      importName: 'Foo',
      moduleSpecifier: '@test/package-g/lib/foo',
    },
  });
  expectNoDuplicateExternalImporters(fooExport.externallyImportedBy);

  const barFile = getEntryPoints(pkgGInfo).get('@test/package-g/lib/bar');
  assertDefined(
    barFile,
    '@test/package-g/lib/bar entry point missing on packageG'
  );
  const barExport = findExport(barFile, 'Bar');
  assertDefined(barExport, 'Bar export missing on @test/package-g/lib/bar');
  expect(barExport.externallyImportedBy).toEqual([]);
});

// ─── Ambiguous entry-point patterns ─────────────────────────────────────────
//
// When two entry-point patterns both match the same file, the
// `getGetEntryPointSpecifier` factory's returned function throws to avoid
// silently picking one specifier over another. We reuse packageF's fixture
// directory (which has `a.ts` and `b.ts`) but supply synthesized
// `ParsedPackageSettings` with a static `.` → `./a.ts` entry AND a dynamic
// `./*` → `./*.ts` entry. `a.ts` matches both, producing the throw.

// Package F's settings, with the entry points each test gives
function packageFSettings(
  entryPoints: ParsedPackageSettings['entryPoints']
): ParsedPackageSettings {
  return {
    repoRootDir: MONOREPO_DIR,
    packageRootDir: PACKAGE_F_DIR,
    packageName: '@test/package-f',
    wildcardAliases: {},
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {},
    entryPoints,
    externallyImported: [],
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    testFilePatterns: [],
  };
}

it('Ambiguous static + dynamic entry points throw during package initialization', () => {
  const settings = packageFSettings([
    { type: 'static', subPath: '.', filePath: './a.ts' },
    {
      type: 'dynamic',
      subPathPattern: './*',
      filePattern: /^\.\/(.*)\.ts$/,
    },
  ]);

  expect(() => initializePackage(settings)).toThrow(
    /Multiple entry points matched for file ".*a\.ts"\. Entry points must not be ambiguous\./
  );
});

it('Ambiguous dynamic + dynamic entry points throw during package initialization', () => {
  // Two wildcard patterns that both match the same file. Regardless of which
  // subpath prefixes they use (`./*` vs. `./alt/*`), the underlying file
  // pattern collides on `a.ts`, so the factory must throw before settling on
  // a specifier.
  const settings = packageFSettings([
    {
      type: 'dynamic',
      subPathPattern: './*',
      filePattern: /^\.\/(.*)\.ts$/,
    },
    {
      type: 'dynamic',
      subPathPattern: './alt/*',
      filePattern: /^\.\/(.*)\.ts$/,
    },
  ]);

  expect(() => initializePackage(settings)).toThrow(
    /Multiple entry points matched for file ".*\.ts"\. Entry points must not be ambiguous\./
  );
});

it('Dynamic entry point: a file the pattern does not match is no entry point', () => {
  initializePackage(
    packageFSettings([
      {
        type: 'dynamic',
        subPathPattern: './*',
        filePattern: /^\.\/(a)\.ts$/,
      },
    ])
  );
  const pkgFInfo = getPackageInfo(PACKAGE_F_DIR);
  const specifierOf = (filePath: string) => {
    const fileDetails = pkgFInfo.files.get(filePath);
    return fileDetails?.fileType === 'code'
      ? fileDetails.entryPointSpecifier
      : 'not code';
  };
  expect(specifierOf(FILE_F_A)).toBe('@test/package-f/a');
  expect(specifierOf(FILE_F_B)).toBeUndefined();
});

// ─── Package discovered after initialization ────────────────────────────────
//
// In editor mode, a package created after startup is picked up when the file
// watcher marks settings for refresh and the next lint re-runs discovery.
// initializeRepo then sees a mix of already-initialized packages and one new
// one. It must initialize only the new package and recompute cross-package
// info so that existing packages see the new importer.

describe('Package discovered after initialization', () => {
  const PACKAGE_I_DIR = join(PACKAGES_DIR, 'packageI');
  const FILE_I = join(PACKAGE_I_DIR, 'i.ts');

  afterEach(() => {
    rmSync(PACKAGE_I_DIR, { recursive: true, force: true });
  });

  it('Initializes a package discovered after the initial repo initialization', () => {
    initialize();

    // Create a new workspace package on disk
    mkdirSync(PACKAGE_I_DIR, { recursive: true });
    writeFileSync(
      join(PACKAGE_I_DIR, 'package.json'),
      JSON.stringify({ name: '@test/package-i' })
    );
    writeFileSync(
      FILE_I,
      `// @ts-expect-error — cross-package import fixture
import type { A } from '@test/package-a';

export type I = A;
`
    );

    // Simulate a file watcher tick followed by the next lint
    markSettingsForRefresh(PACKAGE_A_DIR);
    initialize();

    const pkgIInfo = getPackageInfo(PACKAGE_I_DIR);
    expect(pkgIInfo.files.has(FILE_I)).toBe(true);

    // Cross-package info was recomputed: packageA's entry point now sees the
    // importer in the new package, exactly once
    const pkgAInfo = getPackageInfo(PACKAGE_A_DIR);
    const fileA = getEntryPoints(pkgAInfo).get('@test/package-a');
    assertDefined(fileA, '@test/package-a entry point missing on packageA');
    const aExport = findExport(fileA, 'A');
    assertDefined(aExport, 'A export missing on @test/package-a');
    const newImporters = aExport.externallyImportedBy.filter(
      (entry) => entry.filePath === FILE_I
    );
    expect(newImporters).toHaveLength(1);
    expect(newImporters[0]).toMatchObject({
      packageRootDir: PACKAGE_I_DIR,
      filePath: FILE_I,
      importEntry: {
        type: 'singleImport',
        importName: 'A',
        moduleSpecifier: '@test/package-a',
      },
    });
    expectNoDuplicateExternalImporters(aExport.externallyImportedBy);
  });
});

// An `import()` gives a module's namespace object, which holds its values and
// none of its types, so a cross-package `import()` reaches an entry point's
// runtime view. These build two packages in memory, a library and an app that
// imports it, so the folder needn't exist.
describe('What another package reaches in an entry point', () => {
  const ROOT = join(import.meta.dirname, 'project', 'runtime-view');
  const LIB_DIR = join(ROOT, 'lib');
  const APP_DIR = join(ROOT, 'app');

  function analyzePackage(
    packageRootDir: string,
    packageName: string,
    sources: Record<string, string>,
    entryPointFile?: string,
    externallyImportedFiles: string[] = []
  ) {
    const baseInfo: BasePackageInfo = {
      files: new Map(),
      packageName,
      packageRootDir,
      subpathImports: { exact: {}, wildcard: [] },
      fixedAliases: {},
      wildcardAliases: {},
      availableThirdPartyDependencies: new Map(),
    };
    for (const [file, fileContents] of Object.entries(sources)) {
      setFileDetails(
        {
          filePath: join(packageRootDir, file),
          fileContents,
          getEntryPointSpecifier: (filePath) =>
            entryPointFile !== undefined &&
            filePath === join(packageRootDir, entryPointFile)
              ? packageName
              : undefined,
          isExternallyImportedCheck: (filePath) =>
            externallyImportedFiles.some(
              (file) => filePath === join(packageRootDir, file)
            ),
        },
        baseInfo
      );
    }
    return computeAnalyzedInfo(computeResolvedInfo(baseInfo));
  }

  // How many statements of the app reach each export and re-export of the
  // library's entry point, keyed by the text of its statement
  function analyzeRepo(
    entryPointFile: string,
    entryPoint: string,
    app: string,
    otherLibSources: Record<string, string> = {}
  ) {
    const lib = analyzePackage(
      LIB_DIR,
      'lib',
      { ...otherLibSources, [entryPointFile]: entryPoint },
      entryPointFile
    );
    computeRepoInfo(
      new Map([
        [LIB_DIR, lib],
        [APP_DIR, analyzePackage(APP_DIR, 'app', { 'app.ts': app })],
      ])
    );
    const fileDetails = lib.files.get(join(LIB_DIR, entryPointFile));
    assertDefined(fileDetails, 'The entry point should be analyzed');
    if (fileDetails.fileType !== 'code') {
      throw new Error('The entry point should be a code file');
    }
    return Object.fromEntries(
      [
        ...fileDetails.exports,
        ...fileDetails.singleReexports,
        ...fileDetails.barrelReexports,
      ].map((entry) => [
        entryPoint.slice(...entry.statementNodeRange),
        entry.externallyImportedBy.length,
      ])
    );
  }

  it('reaches value exports, and no type exports, through `import()`', () => {
    expect(
      analyzeRepo(
        'index.ts',
        `export const value = 1;\nexport interface Iface {}`,
        `void import('lib');`
      )
    ).toEqual({ 'export const value = 1;': 1, 'export interface Iface {}': 0 });
  });

  it('reaches value re-exports, and no type re-exports, through `import()`', () => {
    expect(
      analyzeRepo(
        'index.ts',
        [
          `export { value } from './impl';`,
          `export type { Iface } from './impl';`,
          `export type * as ns from './impl';`,
        ].join('\n'),
        `void import('lib');`,
        { 'impl.ts': `export const value = 1;\nexport interface Iface {}` }
      )
    ).toEqual({
      "export { value } from './impl';": 1,
      "export type { Iface } from './impl';": 0,
      "export type * as ns from './impl';": 0,
    });
  });

  it('reaches every export of a declaration file through `import()`', () => {
    // A declaration's type flags can't tell a value from a type: the parser
    // flags `foo` as a type, though it describes a function
    expect(
      analyzeRepo(
        'index.d.ts',
        `export declare function foo(): void;\nexport interface Bar {}`,
        `void import('lib');`
      )
    ).toEqual({
      'export declare function foo(): void;': 1,
      'export interface Bar {}': 1,
    });
  });

  describe('with a declaration beside a JavaScript entry point', () => {
    const JS = `export function run() {}\nexport const unused = 1;`;
    const DECLARATION = [
      'export declare function run(): void;',
      'export declare const unused: number;',
      'export interface Options {}',
      'export interface Unused {}',
    ].join('\n');

    // How many statements of the app reach each export of index.js and of the
    // declaration beside it, by file and by the text of its statement. Each
    // file is fetched by its path, since both carry the entry point's
    // specifier.
    function analyzeRepoWithDeclaration(app: string) {
      const lib = analyzePackage(
        LIB_DIR,
        'lib',
        { 'index.js': JS, 'index.d.ts': DECLARATION },
        'index.js'
      );
      computeRepoInfo(
        new Map([
          [LIB_DIR, lib],
          [APP_DIR, analyzePackage(APP_DIR, 'app', { 'app.ts': app })],
        ])
      );
      return Object.fromEntries(
        Object.entries({ 'index.js': JS, 'index.d.ts': DECLARATION }).map(
          ([file, source]) => {
            const fileDetails = lib.files.get(join(LIB_DIR, file));
            if (fileDetails?.fileType !== 'code') {
              throw new Error(`${file} should be a code file`);
            }
            return [
              file,
              Object.fromEntries(
                fileDetails.exports.map((entry) => [
                  source.slice(...entry.statementNodeRange),
                  entry.externallyImportedBy.length,
                ])
              ),
            ];
          }
        )
      );
    }

    it('reaches the name in both files through an import by name', () => {
      expect(
        analyzeRepoWithDeclaration(
          `import { run } from 'lib';\nimport type { Options } from 'lib';\nrun();`
        )
      ).toEqual({
        'index.js': {
          'export function run() {}': 1,
          'export const unused = 1;': 0,
        },
        'index.d.ts': {
          'export declare function run(): void;': 1,
          'export declare const unused: number;': 0,
          'export interface Options {}': 1,
          'export interface Unused {}': 0,
        },
      });
    });

    it('reaches every export of both files through a namespace import', () => {
      expect(
        analyzeRepoWithDeclaration(
          `import * as lib from 'lib';\nconsole.log(lib);`
        )
      ).toEqual({
        'index.js': {
          'export function run() {}': 1,
          'export const unused = 1;': 1,
        },
        'index.d.ts': {
          'export declare function run(): void;': 1,
          'export declare const unused: number;': 1,
          'export interface Options {}': 1,
          'export interface Unused {}': 1,
        },
      });
    });

    it('reaches the values of the JavaScript file and the whole declaration through `import()`', () => {
      expect(analyzeRepoWithDeclaration(`void import('lib');`)).toEqual({
        'index.js': {
          'export function run() {}': 1,
          'export const unused = 1;': 1,
        },
        'index.d.ts': {
          'export declare function run(): void;': 1,
          'export declare const unused: number;': 1,
          'export interface Options {}': 1,
          'export interface Unused {}': 1,
        },
      });
    });
  });

  it('reaches both exports of a name with a value and a type through an import by name', () => {
    expect(
      analyzeRepo(
        'index.ts',
        `export const User = { name: '' };\nexport type User = typeof User;`,
        `import { User } from 'lib';\nconsole.log(User);`
      )
    ).toEqual({
      "export const User = { name: '' };": 1,
      'export type User = typeof User;': 1,
    });
  });

  // An import of the package's own name is first party, so only the app's
  // import is another package's
  it("never counts a package's import of its own name", () => {
    expect(
      analyzeRepo(
        'index.ts',
        `export const value = 1;\nexport const other = 2;`,
        `import { value } from 'lib';\nconsole.log(value);`,
        {
          'self.ts': [
            `import { other } from 'lib';`,
            `import * as all from 'lib';`,
            `console.log(other, all, import('lib'));`,
          ].join('\n'),
        }
      )
    ).toEqual({
      'export const value = 1;': 1,
      'export const other = 2;': 0,
    });
  });

  describe('through re-exports', () => {
    type PackageSpec = {
      files: Record<string, string>;
      entryPoint?: string;
      externallyImported?: string[];
    };

    // Analyzes each package, named by its key, and runs the cross-package pass
    // over all of them. The function it returns gives the named exports and
    // re-exports of one file, each with the files of the uses that reach it
    // from another package, such as `c/c.ts`, sorted, so a use listed twice
    // shows twice
    function analyzeMonorepo(packages: Record<string, PackageSpec>) {
      const infos = new Map(
        Object.entries(packages).map(
          ([name, { files, entryPoint, externallyImported }]) => {
            const packageRootDir = join(ROOT, name);
            return [
              packageRootDir,
              analyzePackage(
                packageRootDir,
                name,
                files,
                entryPoint,
                externallyImported
              ),
            ] as const;
          }
        )
      );
      computeRepoInfo(infos);
      return (name: string, file: string) => {
        const packageRootDir = join(ROOT, name);
        const fileDetails = infos
          .get(packageRootDir)
          ?.files.get(join(packageRootDir, file));
        if (fileDetails?.fileType !== 'code') {
          throw new Error(`${name}/${file} should be a code file`);
        }
        return Object.fromEntries(
          [
            ...fileDetails.exports,
            ...fileDetails.singleReexports,
            ...fileDetails.barrelReexports,
          ].map((entry) => {
            expectNoDuplicateExternalImporters(entry.externallyImportedBy);
            return [
              entry.exportName ?? '*',
              entry.externallyImportedBy
                .map(({ filePath }) =>
                  relative(ROOT, filePath).split(sep).join('/')
                )
                .sort(),
            ] as const;
          })
        );
      };
    }

    const A = {
      files: { 'index.ts': 'export const x = 1;\nexport const y = 2;' },
      entryPoint: 'index.ts',
    };
    const C = { files: { 'c.ts': `import { x } from 'b';\nconsole.log(x);` } };

    it('reaches the export a re-export names, and not one only a re-export reaches', () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: { 'index.ts': `export { x, y } from 'a';` },
          entryPoint: 'index.ts',
        },
        c: C,
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['c/c.ts'], y: [] });
      expect(uses('b', 'index.ts')).toEqual({ x: ['c/c.ts'], y: [] });
    });

    it("reaches through the package's own files", () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: {
            'index.ts': `export { x } from './internal';`,
            'internal.ts': `export { x } from 'a';`,
          },
          entryPoint: 'index.ts',
        },
        c: C,
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['c/c.ts'], y: [] });
    });

    it("reaches from an import inside the package through the package's own re-export", () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: {
            'foo.ts': `import { x } from './internal';\nconsole.log(x);`,
            'internal.ts': `export { x } from 'a';`,
          },
        },
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['b/foo.ts'], y: [] });
    });

    it('reaches the export a renamed re-export names', () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: { 'index.ts': `export { x as z } from 'a';` },
          entryPoint: 'index.ts',
        },
        c: { files: { 'c.ts': `import { z } from 'b';\nconsole.log(z);` } },
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['c/c.ts'], y: [] });
    });

    it('reaches every named export through a named barrel, and only values through `import()`', () => {
      const packages = (app: string) => ({
        a: {
          files: { 'index.ts': 'export const x = 1;\nexport interface I {}' },
          entryPoint: 'index.ts',
        },
        b: {
          files: { 'index.ts': `export * as ns from 'a';` },
          entryPoint: 'index.ts',
        },
        c: { files: { 'c.ts': app } },
      });
      expect(
        analyzeMonorepo(packages(`import { ns } from 'b';\nconsole.log(ns);`))(
          'a',
          'index.ts'
        )
      ).toEqual({ x: ['c/c.ts'], I: ['c/c.ts'] });
      expect(
        analyzeMonorepo(packages(`void import('b');`))('a', 'index.ts')
      ).toEqual({ x: ['c/c.ts'], I: [] });
    });

    it('reaches through the re-exports of a namespace import', () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: { 'index.ts': `export { x } from 'a';` },
          entryPoint: 'index.ts',
        },
        c: {
          files: { 'c.ts': `import * as b from 'b';\nconsole.log(b);` },
        },
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['c/c.ts'], y: [] });
    });

    it('reaches through more than one package', () => {
      const uses = analyzeMonorepo({
        d: {
          files: { 'index.ts': 'export const x = 1;' },
          entryPoint: 'index.ts',
        },
        a: {
          files: { 'index.ts': `export { x } from 'd';` },
          entryPoint: 'index.ts',
        },
        b: {
          files: { 'index.ts': `export { x } from 'a';` },
          entryPoint: 'index.ts',
        },
        c: C,
      });
      expect(uses('d', 'index.ts')).toEqual({ x: ['c/c.ts'] });
      expect(uses('a', 'index.ts')).toEqual({ x: ['c/c.ts'] });
    });

    it('ends a walk that loops between packages', () => {
      const uses = analyzeMonorepo({
        a: {
          files: { 'index.ts': `export { x } from 'b';` },
          entryPoint: 'index.ts',
        },
        b: {
          files: { 'index.ts': `export { x } from 'a';` },
          entryPoint: 'index.ts',
        },
        c: C,
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['c/c.ts'] });
      expect(uses('b', 'index.ts')).toEqual({ x: ['c/c.ts'] });
    });

    it('lists a use once when a module and its declaration both re-export the name', () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: {
            'index.js': `export { x } from 'a';`,
            'index.d.ts': `export { x } from 'a';`,
          },
          entryPoint: 'index.js',
        },
        c: C,
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['c/c.ts'], y: [] });
    });

    it('counts a re-export in a file a framework imports, and not one in an entry point', () => {
      const packages = (externallyImported: string[]) => ({
        a: A,
        b: {
          files: { 'page.ts': `export { x } from 'a';` },
          entryPoint: 'page.ts',
          externallyImported,
        },
      });
      expect(analyzeMonorepo(packages(['page.ts']))('a', 'index.ts')).toEqual({
        x: ['b/page.ts'],
        y: [],
      });
      expect(analyzeMonorepo(packages([]))('a', 'index.ts')).toEqual({
        x: [],
        y: [],
      });
    });

    it('lists a use inside the package once, though other uses come between its re-exports', () => {
      // The pass scans `internal.d.ts`, then `mid.ts`, then `internal.js`, and
      // `foo.ts`'s import reaches the re-exports of both files of `./internal`
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: {
            'internal.d.ts': `export { x } from 'a';`,
            'mid.ts': `export { x } from 'a';`,
            'internal.js': `export { x } from 'a';`,
            'foo.ts': `import { x } from './internal';\nconsole.log(x);`,
            'bar.ts': `import { x } from './mid';\nconsole.log(x);`,
          },
        },
      });
      expect(uses('a', 'index.ts')).toEqual({
        x: ['b/bar.ts', 'b/foo.ts'],
        y: [],
      });
    });

    it("reaches another package from a package's import of its own name", () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: {
            'index.ts': `export { x } from 'a';`,
            'self.ts': `import { x } from 'b';\nconsole.log(x);`,
          },
          entryPoint: 'index.ts',
        },
      });
      expect(uses('a', 'index.ts')).toEqual({ x: ['b/self.ts'], y: [] });
      expect(uses('b', 'index.ts')).toEqual({ x: [] });
    });

    it("doesn't count a use on its own package when a walk comes back to it", () => {
      const uses = analyzeMonorepo({
        a: {
          files: {
            'index.ts': 'export const x = 1;',
            'foo.ts': `import { x } from './internal';\nconsole.log(x);`,
            'internal.ts': `export { x } from 'b';`,
          },
          entryPoint: 'index.ts',
        },
        b: {
          files: { 'index.ts': `export { x } from 'a';` },
          entryPoint: 'index.ts',
        },
      });
      expect(uses('a', 'index.ts')).toEqual({ x: [] });
      expect(uses('b', 'index.ts')).toEqual({ x: ['a/foo.ts'] });
    });

    it("doesn't follow a type re-export from an `import()`", () => {
      // A declaration file's runtime view keeps its types
      const uses = analyzeMonorepo({
        a: {
          files: { 'index.d.ts': 'export interface T {}' },
          entryPoint: 'index.d.ts',
        },
        b: {
          files: {
            'index.ts': `export * as ns from './internal';`,
            'internal.ts': `export type { T } from 'a';`,
          },
          entryPoint: 'index.ts',
        },
        c: { files: { 'c.ts': `void import('b');` } },
      });
      expect(uses('b', 'index.ts')).toEqual({ ns: ['c/c.ts'] });
      expect(uses('a', 'index.d.ts')).toEqual({ T: [] });
    });

    it('carries a use on through an entry point that a framework also imports', () => {
      const uses = analyzeMonorepo({
        a: A,
        b: {
          files: { 'index.ts': `export { x } from 'a';` },
          entryPoint: 'index.ts',
          externallyImported: ['index.ts'],
        },
        c: C,
      });
      expect(uses('a', 'index.ts')).toEqual({
        x: ['b/index.ts', 'c/c.ts'],
        y: [],
      });
    });

    it("reaches through a named barrel in the package's own file", () => {
      const uses = analyzeMonorepo({
        a: {
          files: { 'index.ts': 'export const v = 1;' },
          entryPoint: 'index.ts',
        },
        b: {
          files: {
            'index.ts': `export * as ns from './internal';`,
            'internal.ts': `export { v } from 'a';`,
            'use.ts': `import * as m from './internal';\nconsole.log(m);`,
          },
          entryPoint: 'index.ts',
        },
        c: { files: { 'c.ts': `import { ns } from 'b';\nconsole.log(ns);` } },
      });
      expect(uses('a', 'index.ts')).toEqual({ v: ['b/use.ts', 'c/c.ts'] });
    });

    it("counts a re-export in a file a framework imports, through the package's own file", () => {
      const uses = analyzeMonorepo({
        a: {
          files: { 'index.ts': 'export default 1;' },
          entryPoint: 'index.ts',
        },
        b: {
          files: {
            'page.ts': `export { default } from './local';`,
            'local.ts': `export { default } from 'a';`,
          },
          externallyImported: ['page.ts'],
        },
      });
      expect(uses('a', 'index.ts')).toEqual({ default: ['b/page.ts'] });
    });
  });
});
