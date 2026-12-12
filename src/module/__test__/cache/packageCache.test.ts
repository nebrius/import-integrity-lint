import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import { jest } from '@jest/globals';
import { parse } from '@typescript-eslint/typescript-estree';

import type { StrippedAnalyzedFileDetails } from '../../../__test__/util.js';
import type { ParsedPackageSettings } from '../../../settings/settings.js';
import {
  _testOnlyResetPackageInfo,
  getPackageInfo,
  initializePackage,
  updateCacheForFile,
  updateCacheFromFileSystem,
} from '../../module.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project', 'singlerepo');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_B = join(TEST_PACKAGE_DIR, 'b.ts');
const FILE_TS_NEW = join(TEST_PACKAGE_DIR, 'new.ts');
const FILE_JSON_NEW = join(TEST_PACKAGE_DIR, 'new.json');

const packageSettings: ParsedPackageSettings = {
  repoRootDir: TEST_PACKAGE_DIR,
  packageRootDir: TEST_PACKAGE_DIR,
  packageName: 'singlerepo',
  wildcardAliases: {},
  fixedAliases: {},
  entryPoints: [],
  externallyImported: [],
  ignorePatterns: [],
  ignoreOverridePatterns: [],
  defaultIgnoreOverrides: [],
  testFilePatterns: [],
};

function parseContents(contents: string) {
  return parse(contents, {
    loc: true,
    range: true,
    tokens: true,
    jsx: true,
  });
}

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

afterEach(() => {
  if (existsSync(FILE_TS_NEW)) {
    unlinkSync(FILE_TS_NEW);
  }
  if (existsSync(FILE_JSON_NEW)) {
    unlinkSync(FILE_JSON_NEW);
  }
});

it("Doesn't warn about a package whose code files were analyzed", () => {
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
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
    ast: parse('', {
      loc: true,
      range: true,
      tokens: true,
      jsx: true,
    }),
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
    ast: parse(FILE_A_UPDATED_CONTENTS, {
      loc: true,
      range: true,
      tokens: true,
      jsx: true,
    }),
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
          latestUpdatedAt: Date.now(),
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
          latestUpdatedAt: Date.now(),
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
      ast: parseContents(shiftedContents),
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
      ast: parseContents(contents),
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
      resolvedModuleType: 'thirdParty',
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
      ast: parseContents(shiftedContents),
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
      ast: parseContents(fileContents),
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

it('Skips a new file in the editor that the parser rejects', () => {
  initializePackage(packageSettings);
  const UNPARSEABLE = join(TEST_PACKAGE_DIR, 'unparseable.ts');
  const changed = updateCacheForFile({
    filePath: UNPARSEABLE,
    fileContents: '+_)(*&^%$%)',
    ast: parseContents(''),
    packageSettings,
  });
  expect(changed).toBe(false);
  expect(getPackageInfo(TEST_PACKAGE_DIR).files.has(UNPARSEABLE)).toBe(false);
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
      ast: parseContents(fileContents),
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
      ast: parseContents(contents),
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
