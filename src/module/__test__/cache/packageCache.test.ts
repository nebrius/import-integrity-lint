import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import ignore from 'ignore';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  copyTestProject,
  type StrippedAnalyzedFileDetails,
} from '../../../__test__/util.js';
import type { ParsedPackageSettings } from '../../../settings/settings.js';
import {
  _testOnlyResetPackageInfo,
  getPackageInfo,
  initializePackage,
  updateCacheForFile,
  updateCacheFromFileSystem,
} from '../../module.js';

const TEST_PACKAGE_DIR = copyTestProject(
  join(import.meta.dirname, 'project', 'singlerepo')
);
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_B = join(TEST_PACKAGE_DIR, 'b.ts');
const FILE_TS_NEW = join(TEST_PACKAGE_DIR, 'new.ts');
const FILE_JSON_NEW = join(TEST_PACKAGE_DIR, 'new.json');

const packageSettings: ParsedPackageSettings = {
  repoRootDir: TEST_PACKAGE_DIR,
  packageRootDir: TEST_PACKAGE_DIR,
  packageName: 'singlerepo',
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

function getCodeFile(filePath: string) {
  const fileDetails = getPackageInfo(TEST_PACKAGE_DIR).files.get(filePath);
  if (!fileDetails || fileDetails.fileType !== 'code') {
    throw new Error(`${filePath} is missing or is not a code file`);
  }
  return fileDetails;
}

const EXPECTED_FILE_A: StrippedAnalyzedFileDetails = {
  fileType: 'code',
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [
    {
      type: 'export',
      exportName: 'One',
      isTypeExport: true,
      importedBy: [
        {
          filePath: FILE_B,
          importEntry: {
            type: 'singleImport',
            importAlias: 'One',
            importName: 'One',
            isTypeImport: true,
            moduleSpecifier: './a',
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_A,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_A,
          },
        },
      ],
      barrelImportedBy: [],
      externallyImportedBy: [],
      isEntryPoint: false,
      isExternallyImported: false,
    },
  ],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_B: StrippedAnalyzedFileDetails = {
  fileType: 'code',
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  singleImports: [
    {
      type: 'singleImport',
      importAlias: 'One',
      importName: 'One',
      isTypeImport: true,
      moduleSpecifier: './a',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_A,
      rootModuleType: 'firstPartyCode',
      rootModulePath: FILE_A,
      rootExportEntry: {
        type: 'export',
        exportName: 'One',
        isTypeExport: true,
        isEntryPoint: false,
        isExternallyImported: false,
      },
    },
  ],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED = {
  [FILE_A]: EXPECTED_FILE_A,
  [FILE_B]: EXPECTED_FILE_B,
};

// A sync reads a modified code file again only when it changed after the
// file's last read, which can fall in the same millisecond as the change
// given here, so a modification is given a time after any read
const afterAnyRead = () => Date.now() + 1000;

afterEach(() => {
  if (existsSync(FILE_TS_NEW)) {
    unlinkSync(FILE_TS_NEW);
  }
  if (existsSync(FILE_JSON_NEW)) {
    unlinkSync(FILE_JSON_NEW);
  }
});

it("Doesn't warn about a package whose code files were analyzed", () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  initializePackage(packageSettings);
  expect(warnSpy).not.toHaveBeenCalled();
  warnSpy.mockRestore();
});

it('Updates package cache when a new file is added', () => {
  initializePackage(packageSettings);

  let packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec(EXPECTED);

  updateCacheForFile({
    filePath: FILE_TS_NEW,
    fileContents: '',
    packageSettings,
  });

  const EXPECTED_FILE_TS_NEW: StrippedAnalyzedFileDetails = {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  };

  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec({
    [FILE_A]: EXPECTED_FILE_A,
    [FILE_B]: EXPECTED_FILE_B,
    [FILE_TS_NEW]: EXPECTED_FILE_TS_NEW,
  });
});

it('Updates package cache when an unused export is added to an existing file', () => {
  initializePackage(packageSettings);

  let packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec(EXPECTED);

  const FILE_A_UPDATED_CONTENTS = `export type One = string;
export type Two = string;
`;

  updateCacheForFile({
    filePath: FILE_A,
    fileContents: FILE_A_UPDATED_CONTENTS,
    packageSettings,
  });

  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);

  const EXPECTED_FILE_A_UPDATED: StrippedAnalyzedFileDetails = {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [
      {
        type: 'export',
        exportName: 'One',
        isTypeExport: true,
        importedBy: [
          {
            filePath: FILE_B,
            importEntry: {
              type: 'singleImport',
              importAlias: 'One',
              importName: 'One',
              isTypeImport: true,
              moduleSpecifier: './a',
              resolvedModuleType: 'firstPartyCode',
              resolvedModulePath: FILE_A,
              rootModuleType: 'firstPartyCode',
              rootModulePath: FILE_A,
            },
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
        isEntryPoint: false,
        isExternallyImported: false,
      },
      {
        type: 'export',
        exportName: 'Two',
        isTypeExport: true,
        importedBy: [],
        barrelImportedBy: [],
        externallyImportedBy: [],
        isEntryPoint: false,
        isExternallyImported: false,
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  };
  const EXPECTED_FILE_B_UPDATED: StrippedAnalyzedFileDetails = {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [
      {
        type: 'singleImport',
        importAlias: 'One',
        importName: 'One',
        isTypeImport: true,
        moduleSpecifier: './a',
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: FILE_A,
        rootModulePath: FILE_A,
        rootModuleType: 'firstPartyCode',
        rootExportEntry: {
          type: 'export',
          exportName: 'One',
          isTypeExport: true,
          isEntryPoint: false,
          isExternallyImported: false,
        },
      },
    ],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  };
  expect(packageInfo).toMatchAnalyzedSpec({
    [FILE_A]: EXPECTED_FILE_A_UPDATED,
    [FILE_B]: EXPECTED_FILE_B_UPDATED,
  });
});

it('Updates package cache in bulk for a code file', () => {
  initializePackage(packageSettings);

  let packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec(EXPECTED);

  // Add a new file
  writeFileSync(FILE_TS_NEW, '');
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [
        {
          filePath: FILE_TS_NEW,
          latestUpdatedAt: Date.now(),
        },
      ],
      modified: [],
      deleted: [],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });
  const EXPECTED_FILE_TS_NEW: StrippedAnalyzedFileDetails = {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  };
  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec({
    [FILE_A]: EXPECTED_FILE_A,
    [FILE_B]: EXPECTED_FILE_B,
    [FILE_TS_NEW]: EXPECTED_FILE_TS_NEW,
  });

  // Modify the new new file
  writeFileSync(FILE_TS_NEW, `console.log()`);
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [],
      modified: [
        {
          filePath: FILE_TS_NEW,
          latestUpdatedAt: afterAnyRead(),
        },
      ],
      deleted: [],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });
  const EXPECTED_FILE_TS_NEW_UPDATED: StrippedAnalyzedFileDetails = {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  };
  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec({
    [FILE_A]: EXPECTED_FILE_A,
    [FILE_B]: EXPECTED_FILE_B,
    [FILE_TS_NEW]: EXPECTED_FILE_TS_NEW_UPDATED,
  });

  // Modify the new file with invalid code (testing fallback to ensure package
  // info isn't changed in any way)
  writeFileSync(FILE_TS_NEW, `+_)(*&^%$%)`);
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [],
      modified: [
        {
          filePath: FILE_TS_NEW,
          latestUpdatedAt: afterAnyRead(),
        },
      ],
      deleted: [],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });
  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec({
    [FILE_A]: EXPECTED_FILE_A,
    [FILE_B]: EXPECTED_FILE_B,
    [FILE_TS_NEW]: EXPECTED_FILE_TS_NEW_UPDATED,
  });

  // Delete the file
  unlinkSync(FILE_TS_NEW);
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [],
      modified: [],
      deleted: [FILE_TS_NEW],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });
  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec(EXPECTED);
});

it('Updates package cache in bulk for a non-code file', () => {
  initializePackage(packageSettings);

  let packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec(EXPECTED);

  // Add a new file
  writeFileSync(FILE_JSON_NEW, '{}');
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [
        {
          filePath: FILE_JSON_NEW,
          latestUpdatedAt: Date.now(),
        },
      ],
      modified: [],
      deleted: [],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });
  const EXPECTED_FILE_JSON_NEW: StrippedAnalyzedFileDetails = {
    fileType: 'other',
  };
  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec({
    [FILE_A]: EXPECTED_FILE_A,
    [FILE_B]: EXPECTED_FILE_B,
    [FILE_JSON_NEW]: EXPECTED_FILE_JSON_NEW,
  });

  // Modify the new new file
  writeFileSync(FILE_JSON_NEW, `{ "foo": 10 }`);
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [],
      modified: [
        {
          filePath: FILE_JSON_NEW,
          latestUpdatedAt: Date.now(),
        },
      ],
      deleted: [],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });
  const EXPECTED_FILE_JSON_NEW_UPDATED: StrippedAnalyzedFileDetails = {
    fileType: 'other',
  };
  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec({
    [FILE_A]: EXPECTED_FILE_A,
    [FILE_B]: EXPECTED_FILE_B,
    [FILE_JSON_NEW]: EXPECTED_FILE_JSON_NEW_UPDATED,
  });

  // Delete the file
  unlinkSync(FILE_JSON_NEW);
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [],
      modified: [],
      deleted: [FILE_JSON_NEW],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });
  packageInfo = getPackageInfo(TEST_PACKAGE_DIR);
  expect(packageInfo).toMatchAnalyzedSpec(EXPECTED);
});

// A range-only update (whitespace, comments, function bodies) must not replace
// the entry objects: cross-file references built in phase 3 (`importedBy[i]
// .importEntry`, `rootExportEntry`) point at them, and rules correlate entries
// across files by identity. It must only refresh the ranges, and every
// reference must see the refreshed ranges.
it('Preserves entry identity and refreshes cross-file ranges on a range-only update', () => {
  initializePackage(packageSettings);

  const exportBefore = getCodeFile(FILE_A).exports[0];
  const importBefore = getCodeFile(FILE_B).singleImports[0];
  expect(importBefore.rootExportEntry).toBe(exportBefore);
  const [start, end] = exportBefore.statementNodeRange;

  const shiftedContents = `\n\n${readFileSync(FILE_A, 'utf8')}`;
  expect(
    updateCacheForFile({
      filePath: FILE_A,
      fileContents: shiftedContents,
      packageSettings,
    })
  ).toBe(false);

  const exportAfter = getCodeFile(FILE_A).exports[0];
  expect(exportAfter).toBe(exportBefore);
  expect(exportAfter.statementNodeRange).toEqual([start + 2, end + 2]);

  const importAfter = getCodeFile(FILE_B).singleImports[0];
  expect(importAfter.rootExportEntry).toBe(exportBefore);
  expect(importAfter.rootExportEntry?.statementNodeRange).toEqual([
    start + 2,
    end + 2,
  ]);
});

describe('An export of an imported name in the editor', () => {
  it('Keeps its link to the live import entry on a range-only update', () => {
    initializePackage(packageSettings);
    const contents = `import type { One } from './a';\nexport type { One };\n`;
    expect(
      updateCacheForFile({
        filePath: FILE_B,
        fileContents: contents,
        packageSettings,
      })
    ).toBe(true);
    const importEntry = getCodeFile(FILE_B).singleImports[0];
    expect(getCodeFile(FILE_B).exports[0].indirectExportOf).toBe(importEntry);
    const [start, end] = importEntry.statementNodeRange;

    expect(
      updateCacheForFile({
        filePath: FILE_B,
        fileContents: `\n\n${contents}`,
        packageSettings,
      })
    ).toBe(false);
    const exportEntry = getCodeFile(FILE_B).exports[0];
    expect(exportEntry.indirectExportOf).toBe(importEntry);
    expect(exportEntry.indirectExportOf?.statementNodeRange).toEqual([
      start + 2,
      end + 2,
    ]);
    // The update copies only ranges, so the alias that only phases 1 and 2
    // have stays off the analyzed export
    expect(exportEntry).not.toHaveProperty('indirectExportOfAlias');
  });

  // The export's count, name and kind don't change, so only the alias it
  // gains tells the edit apart from one that moves statements
  it('Gains its link when an export of a local becomes one of an import', () => {
    initializePackage(packageSettings);
    updateCacheForFile({
      filePath: FILE_B,
      fileContents: `import type { One } from './a';\nexport type Bar = One;\n`,
      packageSettings,
    });
    expect(getCodeFile(FILE_B).exports[0].indirectExportOf).toBeUndefined();

    expect(
      updateCacheForFile({
        filePath: FILE_B,
        fileContents: `import type { One } from './a';\nexport type { One as Bar };\n`,
        packageSettings,
      })
    ).toBe(true);
    const fileDetails = getCodeFile(FILE_B);
    expect(fileDetails.exports[0].indirectExportOf).toBe(
      fileDetails.singleImports[0]
    );
  });
});

// Every import statement gets an entry in every phase, even ones that can't be
// resolved: an empty specifier (the normal editor state after auto-closed
// quotes) and a dynamic import with a non-literal specifier. Base, resolved,
// and analyzed arrays must stay index-aligned, because the range-only update
// patches entries by index.
it('Keeps every import entry aligned across phases and range-only updates when specifiers are empty or non-literal', () => {
  initializePackage(packageSettings);

  const contents = `import type { One } from './a';
import { x } from '';

const target = './a';
async function load() {
  return import(target);
}

console.log(x, load);
`;
  expect(
    updateCacheForFile({
      filePath: FILE_B,
      fileContents: contents,
      packageSettings,
    })
  ).toBe(true);

  function expectAligned() {
    const { singleImports, dynamicImports } = getCodeFile(FILE_B);
    expect(singleImports).toHaveLength(2);
    expect(singleImports[0]).toMatchObject({
      importName: 'One',
      resolvedModuleType: 'firstPartyCode',
    });
    expect(singleImports[1]).toMatchObject({
      importName: 'x',
      moduleSpecifier: '',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    });
    expect(dynamicImports).toHaveLength(1);
    expect(dynamicImports[0]).toMatchObject({
      moduleSpecifier: undefined,
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    });
  }
  expectAligned();

  const shiftedContents = `\n${contents}`;
  expect(
    updateCacheForFile({
      filePath: FILE_B,
      fileContents: shiftedContents,
      packageSettings,
    })
  ).toBe(false);
  expectAligned();
});

describe('A file first seen in the editor re-resolves existing imports', () => {
  // These files only ever exist in memory, through the editor path
  function addInEditor(filePath: string, fileContents: string) {
    updateCacheForFile({
      filePath,
      fileContents,
      packageSettings,
    });
  }

  const CONSUMER = join(TEST_PACKAGE_DIR, 'consumer.ts');

  it('moves an import to a TypeScript sibling created beside its JavaScript file', () => {
    initializePackage(packageSettings);
    const FOO_JS = join(TEST_PACKAGE_DIR, 'foo.js');
    const FOO_TS = join(TEST_PACKAGE_DIR, 'foo.ts');

    addInEditor(FOO_JS, 'export const x = 1;');
    addInEditor(CONSUMER, `import { x } from './foo.js';\nconsole.log(x);`);
    expect(getCodeFile(CONSUMER).singleImports[0].resolvedModulePath).toBe(
      FOO_JS
    );

    addInEditor(FOO_TS, 'export const x = 1;');
    expect(getCodeFile(CONSUMER).singleImports[0].resolvedModulePath).toBe(
      FOO_TS
    );
  });

  it('attaches a declaration created beside a JavaScript file, and detaches it once deleted', () => {
    initializePackage(packageSettings);
    const X_JS = join(TEST_PACKAGE_DIR, 'x.js');
    const X_DTS = join(TEST_PACKAGE_DIR, 'x.d.ts');

    addInEditor(X_JS, 'export const x = 1;');
    addInEditor(CONSUMER, `import type { X } from './x.js';\nlet y: X;`);
    expect(
      getCodeFile(CONSUMER).singleImports[0].resolvedDeclarationPath
    ).toBeUndefined();

    addInEditor(X_DTS, 'export type X = number;');
    let [entry] = getCodeFile(CONSUMER).singleImports;
    expect(entry.resolvedModulePath).toBe(X_JS);
    expect(entry.resolvedDeclarationPath).toBe(X_DTS);
    expect(entry.rootModuleType).toBe('firstPartyCode');

    // A delete is followed by a full recompute of resolutions
    updateCacheFromFileSystem({
      repoRootDir: packageSettings.repoRootDir,
      packageRootDir: packageSettings.packageRootDir,
      changes: { added: [], modified: [], deleted: [X_DTS] },
      packageJsons: [],
      packageSettings,
      operationStart: Date.now(),
    });
    [entry] = getCodeFile(CONSUMER).singleImports;
    expect(entry.resolvedModulePath).toBe(X_JS);
    expect(entry.resolvedDeclarationPath).toBeUndefined();
  });
});

// The settings change while the editor runs, and the JavaScript file is read
// again with them. Its declaration takes its flag, and isn't read again
it('Gives a declaration the externally imported flag its JavaScript file gains in the editor', () => {
  const X_JS = join(TEST_PACKAGE_DIR, 'x.js');
  const X_DTS = join(TEST_PACKAGE_DIR, 'x.d.ts');
  function lintInEditor(
    filePath: string,
    fileContents: string,
    settings: ParsedPackageSettings
  ) {
    updateCacheForFile({ filePath, fileContents, packageSettings: settings });
  }
  function getDeclarationFlags() {
    const { isExternallyImported, exports } = getCodeFile(X_DTS);
    return {
      isExternallyImported,
      exports: exports.map((entry) => entry.isExternallyImported),
    };
  }

  _testOnlyResetPackageInfo();
  initializePackage(packageSettings);
  lintInEditor(X_JS, 'export const x = 1;', packageSettings);
  lintInEditor(X_DTS, 'export declare const x: number;', packageSettings);
  expect(getDeclarationFlags()).toEqual({
    isExternallyImported: false,
    exports: [false],
  });

  lintInEditor(X_JS, 'export const x = 1;', {
    ...packageSettings,
    externallyImported: [{ file: ignore().add('/x.js') }],
  });
  expect(getDeclarationFlags()).toEqual({
    isExternallyImported: true,
    exports: [true],
  });
  _testOnlyResetPackageInfo();
});

// The editor's text wins over a change on disk it read after: the sync skips a
// file whose last read is newer than the change
it('Keeps the editor read of a file over an older change on disk', () => {
  initializePackage(packageSettings);
  updateCacheForFile({
    filePath: FILE_A,
    fileContents: `export type One = string;\nexport const fromEditor = 1;`,
    packageSettings,
  });
  expect(
    updateCacheFromFileSystem({
      repoRootDir: packageSettings.repoRootDir,
      packageRootDir: packageSettings.packageRootDir,
      changes: {
        added: [],
        modified: [{ filePath: FILE_A, latestUpdatedAt: Date.now() - 1000 }],
        deleted: [],
      },
      packageJsons: [],
      packageSettings,
      operationStart: Date.now(),
    })
  ).toBe(false);
  expect(
    getCodeFile(FILE_A).exports.map(({ exportName }) => exportName)
  ).toEqual(['One', 'fromEditor']);
});

// A deleted file the cache never recorded, such as one created after the
// package was read and deleted before anything read it, changes nothing
it('Ignores the deletion of a file it never recorded', () => {
  initializePackage(packageSettings);
  expect(
    updateCacheFromFileSystem({
      repoRootDir: packageSettings.repoRootDir,
      packageRootDir: packageSettings.packageRootDir,
      changes: {
        added: [],
        modified: [],
        deleted: [join(TEST_PACKAGE_DIR, 'never-recorded.ts')],
      },
      packageJsons: [],
      packageSettings,
      operationStart: Date.now(),
    })
  ).toBe(false);
});

it('Ends the process when a file it lists is gone by the time it reads it', () => {
  initializePackage(packageSettings);
  expect(() =>
    updateCacheFromFileSystem({
      repoRootDir: packageSettings.repoRootDir,
      packageRootDir: packageSettings.packageRootDir,
      changes: {
        added: [
          {
            filePath: join(TEST_PACKAGE_DIR, 'gone.ts'),
            latestUpdatedAt: Date.now(),
          },
        ],
        modified: [],
        deleted: [],
      },
      packageJsons: [],
      packageSettings,
      operationStart: Date.now(),
    })
  ).toThrow(/ENOENT.*gone\.ts/);
});

// A first entry changes what the path resolves to, so it is a change. Reading
// the same unparseable contents again changes nothing
it('Records a new file in the editor that the parser rejects', () => {
  initializePackage(packageSettings);
  const UNPARSEABLE = join(TEST_PACKAGE_DIR, 'unparseable.ts');
  function lintUnparseable() {
    return updateCacheForFile({
      filePath: UNPARSEABLE,
      fileContents: '+_)(*&^%$%)',
      packageSettings,
    });
  }
  expect(lintUnparseable()).toBe(true);
  expect(getPackageInfo(TEST_PACKAGE_DIR).files.get(UNPARSEABLE)).toEqual({
    fileType: 'other',
  });
  expect(lintUnparseable()).toBe(false);
});

it('Resolves a fixed alias to its target after the target is renamed', () => {
  // Settings store the alias as written, so the resolver finds whatever file
  // it names now, not the file it named when settings were read
  const settings: ParsedPackageSettings = {
    ...packageSettings,
    fixedAliases: { '@config': join(TEST_PACKAGE_DIR, 'config') },
  };
  const CONFIG_TS = join(TEST_PACKAGE_DIR, 'config.ts');
  const CONFIG_TSX = join(TEST_PACKAGE_DIR, 'config.tsx');
  const CONSUMER = join(TEST_PACKAGE_DIR, 'consumer.ts');
  function addInEditor(filePath: string, fileContents: string) {
    updateCacheForFile({
      filePath,
      fileContents,
      packageSettings: settings,
    });
  }

  _testOnlyResetPackageInfo();
  initializePackage(settings);
  addInEditor(CONFIG_TS, 'export const config = 1;');
  addInEditor(
    CONSUMER,
    `import { config } from '@config';\nconsole.log(config);`
  );
  expect(getCodeFile(CONSUMER).singleImports[0].resolvedModulePath).toBe(
    CONFIG_TS
  );

  // The rename: the new file appears in the editor, then the old one is
  // deleted on disk
  addInEditor(CONFIG_TSX, 'export const config = 1;');
  updateCacheFromFileSystem({
    repoRootDir: settings.repoRootDir,
    packageRootDir: settings.packageRootDir,
    changes: { added: [], modified: [], deleted: [CONFIG_TS] },
    packageJsons: [],
    packageSettings: settings,
    operationStart: Date.now(),
  });
  expect(getCodeFile(CONSUMER).singleImports[0].resolvedModulePath).toBe(
    CONFIG_TSX
  );
  _testOnlyResetPackageInfo();
});

it("Resolves the package's own name to its entry point as the entry point comes and goes", () => {
  // The entry point is new.ts, which the cleanup after each test deletes
  const settings: ParsedPackageSettings = {
    ...packageSettings,
    entryPoints: [{ type: 'static', subPath: '.', filePath: './new.ts' }],
  };
  const CONSUMER = join(TEST_PACKAGE_DIR, 'consumer.ts');
  function addInEditor(filePath: string, fileContents: string) {
    updateCacheForFile({
      filePath,
      fileContents,
      packageSettings: settings,
    });
  }
  function syncFromDisk(
    changes: Parameters<typeof updateCacheFromFileSystem>[0]['changes']
  ) {
    updateCacheFromFileSystem({
      repoRootDir: settings.repoRootDir,
      packageRootDir: settings.packageRootDir,
      changes,
      packageJsons: [],
      packageSettings: settings,
      operationStart: Date.now(),
    });
  }
  function getSelfImport() {
    return getCodeFile(CONSUMER).singleImports[0];
  }

  _testOnlyResetPackageInfo();
  initializePackage(settings);
  addInEditor(CONSUMER, `import { x } from 'singlerepo';\nconsole.log(x);`);
  expect(getSelfImport()).toMatchObject({
    resolvedModuleType: 'firstPartyOther',
    resolvedModulePath: undefined,
  });

  // First seen in the editor
  addInEditor(FILE_TS_NEW, 'export const x = 1;');
  expect(getSelfImport()).toMatchObject({
    resolvedModuleType: 'firstPartyCode',
    resolvedModulePath: FILE_TS_NEW,
    rootModulePath: FILE_TS_NEW,
  });

  // An edit to the importing file re-resolves only its own imports
  addInEditor(
    CONSUMER,
    `import { x as y } from 'singlerepo';\nconsole.log(y);`
  );
  expect(getSelfImport()).toMatchObject({
    importAlias: 'y',
    resolvedModuleType: 'firstPartyCode',
    resolvedModulePath: FILE_TS_NEW,
  });

  // Deleted on disk
  syncFromDisk({ added: [], modified: [], deleted: [FILE_TS_NEW] });
  expect(getSelfImport()).toMatchObject({
    resolvedModuleType: 'firstPartyOther',
    resolvedModulePath: undefined,
  });

  // Added on disk
  writeFileSync(FILE_TS_NEW, 'export const x = 1;');
  syncFromDisk({
    added: [{ filePath: FILE_TS_NEW, latestUpdatedAt: Date.now() }],
    modified: [],
    deleted: [],
  });
  expect(getSelfImport()).toMatchObject({
    resolvedModuleType: 'firstPartyCode',
    resolvedModulePath: FILE_TS_NEW,
  });
  _testOnlyResetPackageInfo();
});

it('Re-resolves every file when a dependency list changes', () => {
  // A catch-all alias claims every bare specifier, and one with no file behind
  // it gives way to a package listed in package.json
  const settings: ParsedPackageSettings = {
    ...packageSettings,
    wildcardAliases: { '': TEST_PACKAGE_DIR + sep },
  };
  const CONSUMER = join(TEST_PACKAGE_DIR, 'consumer.ts');
  const PACKAGE_JSON = join(TEST_PACKAGE_DIR, 'package.json');
  function syncFromFileSystem() {
    return updateCacheFromFileSystem({
      repoRootDir: settings.repoRootDir,
      packageRootDir: settings.packageRootDir,
      changes: { added: [], modified: [], deleted: [] },
      packageJsons: [PACKAGE_JSON],
      packageSettings: settings,
      operationStart: Date.now(),
    });
  }

  _testOnlyResetPackageInfo();
  initializePackage(settings);
  try {
    const contents = `import { x } from 'alias-miss-dep';\nconsole.log(x);`;
    updateCacheForFile({
      filePath: CONSUMER,
      fileContents: contents,
      packageSettings: settings,
    });
    expect(getCodeFile(CONSUMER).singleImports[0].resolvedModuleType).toBe(
      'firstPartyOther'
    );

    writeFileSync(
      PACKAGE_JSON,
      JSON.stringify({ dependencies: { 'alias-miss-dep': '*' } })
    );
    expect(syncFromFileSystem()).toBe(true);
    expect(getCodeFile(CONSUMER).singleImports[0].resolvedModuleType).toBe(
      'thirdParty'
    );

    // The same list again changes nothing
    expect(syncFromFileSystem()).toBe(false);
  } finally {
    if (existsSync(PACKAGE_JSON)) {
      unlinkSync(PACKAGE_JSON);
    }
    _testOnlyResetPackageInfo();
  }
});

// A file the parser rejects is recorded at its path, so imports of it resolve
// to it, and it is parsed again each time it changes
it('Parses a file that failed to parse once it changes on disk', () => {
  const BROKEN = join(TEST_PACKAGE_DIR, 'broken.ts');
  const IMPORTER = join(TEST_PACKAGE_DIR, 'importer.ts');
  function sync(changes: { added?: string[]; modified?: string[] }) {
    return updateCacheFromFileSystem({
      repoRootDir: packageSettings.repoRootDir,
      packageRootDir: packageSettings.packageRootDir,
      changes: {
        added: (changes.added ?? []).map((filePath) => ({
          filePath,
          latestUpdatedAt: Date.now(),
        })),
        modified: (changes.modified ?? []).map((filePath) => ({
          filePath,
          latestUpdatedAt: afterAnyRead(),
        })),
        deleted: [],
      },
      packageJsons: [],
      packageSettings,
      operationStart: Date.now(),
    });
  }

  initializePackage(packageSettings);
  try {
    writeFileSync(BROKEN, '+_)(*&^%$%)');
    writeFileSync(IMPORTER, `import { x } from './broken';\nconsole.log(x);`);
    expect(sync({ added: [BROKEN, IMPORTER] })).toBe(true);
    expect(getPackageInfo(TEST_PACKAGE_DIR).files.get(BROKEN)).toEqual({
      fileType: 'other',
    });
    expect(getCodeFile(IMPORTER).singleImports[0]).toMatchObject({
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: BROKEN,
    });

    // Still unparseable, so nothing changes
    writeFileSync(BROKEN, '+_)(*&^%$%) again');
    expect(sync({ modified: [BROKEN] })).toBe(false);

    writeFileSync(BROKEN, 'export const x = 1;');
    expect(sync({ modified: [BROKEN] })).toBe(true);
    expect(getCodeFile(IMPORTER).singleImports[0]).toMatchObject({
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: BROKEN,
    });
    expect(getCodeFile(BROKEN).exports[0].importedBy).toHaveLength(1);
  } finally {
    for (const filePath of [BROKEN, IMPORTER]) {
      if (existsSync(filePath)) {
        unlinkSync(filePath);
      }
    }
  }
});

// Startup records every file on disk, code or not, so a rule's first run on a
// non-code file finds an entry for it
it('Lints a non-code file that was on disk at startup', () => {
  writeFileSync(FILE_JSON_NEW, '{}');
  initializePackage(packageSettings);
  expect(
    updateCacheForFile({
      filePath: FILE_JSON_NEW,
      fileContents: '{}',
      packageSettings,
    })
  ).toBe(false);
});

// A non-code file first seen in the editor gets an entry the first time, and
// later runs find it
it('Lints a non-code file first seen in the editor', () => {
  initializePackage(packageSettings);
  function lintJson() {
    return updateCacheForFile({
      filePath: FILE_JSON_NEW,
      fileContents: '{}',
      packageSettings,
    });
  }
  expect(lintJson()).toBe(true);
  expect(lintJson()).toBe(false);
});
