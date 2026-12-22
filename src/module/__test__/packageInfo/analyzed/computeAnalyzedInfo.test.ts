import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  getEntryPoints,
  setFileDetails,
  type StrippedAnalyzedFileDetails,
} from '../../../../__test__/util.js';
import type { BasePackageInfo } from '../../../../types/base.js';
import { computeAnalyzedInfo } from '../../../computeAnalyzedInfo.js';
import { computeBaseInfo } from '../../../computeBaseInfo.js';
import { computeResolvedInfo } from '../../../computeResolvedInfo.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project', 'default');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_B = join(TEST_PACKAGE_DIR, 'b.ts');
const FILE_C = join(TEST_PACKAGE_DIR, 'c.ts');
const FILE_D = join(TEST_PACKAGE_DIR, 'd.ts');
const FILE_E = join(TEST_PACKAGE_DIR, 'e.ts');
const FILE_F = join(TEST_PACKAGE_DIR, 'f.ts');
const FILE_G = join(TEST_PACKAGE_DIR, 'g.ts');
const FILE_H = join(TEST_PACKAGE_DIR, 'h.json');
const FILE_PACKAGE_JSON = join(TEST_PACKAGE_DIR, 'package.json');

const CYCLE_FILE_A = join(TEST_PACKAGE_DIR, 'cycle-a.js');
const CYCLE_FILE_B = join(TEST_PACKAGE_DIR, 'cycle-b.js');
const CYCLE_FILE_C = join(TEST_PACKAGE_DIR, 'cycle-c.js');

const EXPECTED_FILE_A: StrippedAnalyzedFileDetails = {
  fileType: 'code',
  entryPointSpecifier: 'test',
  isExternallyImported: false,
  singleImports: [
    {
      type: 'singleImport',
      moduleSpecifier: './b',
      importName: 'c1',
      importAlias: 'c1',
      isTypeImport: false,
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_B,
      rootModuleType: 'firstPartyCode',
      rootModulePath: FILE_C,
      rootExportEntry: {
        type: 'export',
        exportName: 'c1',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
      },
    },
    {
      type: 'singleImport',
      moduleSpecifier: './e',
      importName: 'd1',
      importAlias: 'd1',
      isTypeImport: false,
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_E,
      rootModuleType: 'firstPartyCode',
      rootModulePath: FILE_D,
      rootExportEntry: {
        type: 'export',
        exportName: 'd1',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
      },
    },
    {
      type: 'singleImport',
      moduleSpecifier: './e',
      importName: 'f',
      importAlias: 'f',
      isTypeImport: false,
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_E,
      rootModuleType: 'firstPartyCode',
      rootModulePath: FILE_E,
      rootExportEntry: {
        type: 'barrelReexport',
        isTypeReexport: false,
        exportName: 'f',
        isEntryPoint: false,
        isExternallyImported: false,
        moduleSpecifier: './f',
        resolvedModulePath: FILE_F,
        resolvedModuleType: 'firstPartyCode',
      },
    },
    {
      type: 'singleImport',
      moduleSpecifier: './f',
      importName: 'join',
      importAlias: 'join',
      isTypeImport: false,
      resolvedModulePath: FILE_F,
      resolvedModuleType: 'firstPartyCode',
      rootModuleType: 'builtin',
    },
    {
      type: 'singleImport',
      moduleSpecifier: './g',
      moduleSpecifierQuery: '?raw',
      importName: 'SourceCode',
      importAlias: 'SourceCode',
      isTypeImport: false,
      resolvedModulePath: FILE_G,
      resolvedModuleType: 'firstPartyCode',
      rootModuleType: undefined,
      // g.ts is `export * from 'eslint'`, which isn't followed outside the
      // package
      unfollowedBarrelSpecifiers: ['eslint'],
    },
    {
      type: 'singleImport',
      importAlias: 'h',
      importName: 'default',
      isTypeImport: false,
      moduleSpecifier: './h.json',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: FILE_H,
      rootModuleType: undefined,
    },
  ],
  barrelImports: [
    {
      type: 'barrelImport',
      isTypeImport: false,
      importAlias: 'b',
      moduleSpecifier: './b',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_B,
    },
  ],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [],
  singleReexports: [
    {
      type: 'singleReexport',
      exportName: 'ASourceCode',
      importName: 'SourceCode',
      importedBy: [],
      barrelImportedBy: [],
      externallyImportedBy: [],
      isEntryPoint: true,
      isExternallyImported: false,
      isTypeReexport: true,
      moduleSpecifier: './f',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_F,
      rootModuleType: 'thirdParty',
    },
  ],
  barrelReexports: [],
};

const EXPECTED_FILE_B: StrippedAnalyzedFileDetails = {
  fileType: 'code',
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [],
  singleReexports: [],
  barrelReexports: [
    {
      type: 'barrelReexport',
      isTypeReexport: false,
      moduleSpecifier: './c',
      exportName: undefined,
      isEntryPoint: false,
      isExternallyImported: false,
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_C,
      // a.ts's `import { c1 } from './b'` resolves through this `export *`,
      // so the statement that supplies the name is recorded as imported.
      importedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './b',
            importName: 'c1',
            importAlias: 'c1',
            isTypeImport: false,
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_B,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_C,
          },
        },
      ],
      // a.ts's `import * as b from './b'` reaches every member of b's
      // namespace, including its re-export statements.
      barrelImportedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'barrelImport',
            isTypeImport: false,
            moduleSpecifier: './b',
            importAlias: 'b',
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_B,
          },
        },
      ],
      externallyImportedBy: [],
    },
    {
      type: 'barrelReexport',
      isTypeReexport: false,
      moduleSpecifier: './d',
      exportName: undefined,
      isEntryPoint: false,
      isExternallyImported: false,
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_D,
      // d1 is imported through e.ts, not through this `export *`, so no
      // by-name import passes through here.
      importedBy: [],
      barrelImportedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'barrelImport',
            isTypeImport: false,
            moduleSpecifier: './b',
            importAlias: 'b',
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_B,
          },
        },
      ],
      externallyImportedBy: [],
    },
  ],
};

const EXPECTED_FILE_C: StrippedAnalyzedFileDetails = {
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
      exportName: 'c1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
      importedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './b',
            importName: 'c1',
            importAlias: 'c1',
            isTypeImport: false,
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_B,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_C,
          },
        },
      ],
      barrelImportedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'barrelImport',
            isTypeImport: false,
            moduleSpecifier: './b',
            importAlias: 'b',
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_B,
          },
        },
      ],
      externallyImportedBy: [],
    },
  ],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_CYCLE_FILE_A: StrippedAnalyzedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [
    {
      type: 'singleReexport',
      exportName: 'a',
      importName: 'a',
      importedBy: [],
      barrelImportedBy: [],
      externallyImportedBy: [],
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeReexport: false,
      moduleSpecifier: './cycle-b',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: CYCLE_FILE_B,
      rootModuleType: undefined,
    },
  ],
  barrelReexports: [],
};

const EXPECTED_CYCLE_FILE_B: StrippedAnalyzedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [
    {
      type: 'singleReexport',
      exportName: 'a',
      importName: 'a',
      importedBy: [],
      barrelImportedBy: [],
      externallyImportedBy: [],
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeReexport: false,
      moduleSpecifier: './cycle-c',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: CYCLE_FILE_C,
      rootModuleType: undefined,
    },
  ],
  barrelReexports: [],
};

const EXPECTED_CYCLE_FILE_C: StrippedAnalyzedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [
    {
      type: 'singleReexport',
      exportName: 'a',
      importName: 'a',
      importedBy: [],
      barrelImportedBy: [],
      externallyImportedBy: [],
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeReexport: false,
      moduleSpecifier: './cycle-a',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: CYCLE_FILE_A,
      rootModuleType: undefined,
    },
  ],
  barrelReexports: [],
};

const EXPECTED_FILE_D: StrippedAnalyzedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [
    {
      type: 'export',
      exportName: 'd1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
      importedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './e',
            importName: 'd1',
            importAlias: 'd1',
            isTypeImport: false,
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_E,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_D,
          },
        },
      ],
      barrelImportedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'barrelImport',
            isTypeImport: false,
            moduleSpecifier: './b',
            importAlias: 'b',
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_B,
          },
        },
      ],
      externallyImportedBy: [],
    },
  ],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_E: StrippedAnalyzedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [],
  singleReexports: [
    {
      type: 'singleReexport',
      moduleSpecifier: './d',
      importName: 'd1',
      exportName: 'd1',
      isTypeReexport: false,
      isEntryPoint: false,
      isExternallyImported: false,
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_D,
      importedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './e',
            importName: 'd1',
            importAlias: 'd1',
            isTypeImport: false,
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_E,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_D,
          },
        },
      ],
      barrelImportedBy: [],
      externallyImportedBy: [],
      rootModuleType: undefined,
    },
  ],
  barrelReexports: [
    {
      type: 'barrelReexport',
      isTypeReexport: false,
      moduleSpecifier: './f',
      exportName: 'f',
      isEntryPoint: false,
      isExternallyImported: false,
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_F,
      importedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './e',
            importName: 'f',
            importAlias: 'f',
            isTypeImport: false,
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_E,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_E,
          },
        },
      ],
      barrelImportedBy: [],
      externallyImportedBy: [],
    },
  ],
};

const EXPECTED_FILE_F: StrippedAnalyzedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [],
  singleReexports: [
    {
      type: 'singleReexport',
      moduleSpecifier: 'path',
      importName: 'join',
      exportName: 'join',
      isTypeReexport: false,
      isEntryPoint: false,
      isExternallyImported: false,
      resolvedModuleType: 'builtin',
      builtinProvider: 'node',
      // a.ts's `import { join } from './f'` lands on this re-export; the
      // target being a builtin does not make the re-export itself unused.
      importedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './f',
            importName: 'join',
            importAlias: 'join',
            isTypeImport: false,
            resolvedModulePath: FILE_F,
            resolvedModuleType: 'firstPartyCode',
            rootModuleType: 'builtin',
          },
        },
      ],
      // a.ts's `import { f } from './e'` resolves to `export * as f from
      // './f'`, whose namespace includes every re-export in f.ts.
      barrelImportedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './e',
            importName: 'f',
            importAlias: 'f',
            isTypeImport: false,
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_E,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_E,
          },
        },
      ],
      externallyImportedBy: [],
      rootModuleType: 'builtin',
    },
    {
      type: 'singleReexport',
      exportName: 'SourceCode',
      importName: 'SourceCode',
      // a.ts's entry-point `export type { SourceCode as ASourceCode } from
      // './f'` acts as an import of this re-export.
      importedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleReexport',
            exportName: 'ASourceCode',
            importName: 'SourceCode',
            isEntryPoint: true,
            isExternallyImported: false,
            isTypeReexport: true,
            moduleSpecifier: './f',
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_F,
            rootModuleType: 'thirdParty',
          },
        },
      ],
      barrelImportedBy: [
        {
          filePath: FILE_A,
          importEntry: {
            type: 'singleImport',
            moduleSpecifier: './e',
            importName: 'f',
            importAlias: 'f',
            isTypeImport: false,
            resolvedModuleType: 'firstPartyCode',
            resolvedModulePath: FILE_E,
            rootModuleType: 'firstPartyCode',
            rootModulePath: FILE_E,
          },
        },
      ],
      externallyImportedBy: [],
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeReexport: true,
      moduleSpecifier: 'eslint',
      resolvedModuleType: 'thirdParty',
      rootModuleType: 'thirdParty',
    },
  ],
  barrelReexports: [],
};

const EXPECTED_FILE_G: StrippedAnalyzedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  exports: [],
  singleReexports: [],
  barrelReexports: [
    {
      type: 'barrelReexport',
      isTypeReexport: false,
      moduleSpecifier: 'eslint',
      exportName: undefined,
      isEntryPoint: false,
      isExternallyImported: false,
      resolvedModuleType: 'thirdParty',
      importedBy: [],
      barrelImportedBy: [],
      externallyImportedBy: [],
    },
  ],
};

const EXPECTED_FILE_H: StrippedAnalyzedFileDetails = {
  fileType: 'other',
};

const EXPECTED_FILE_PACKAGE_JSON: StrippedAnalyzedFileDetails = {
  fileType: 'other',
};

const EXPECTED = {
  [FILE_A]: EXPECTED_FILE_A,
  [FILE_B]: EXPECTED_FILE_B,
  [FILE_C]: EXPECTED_FILE_C,
  [FILE_D]: EXPECTED_FILE_D,
  [FILE_E]: EXPECTED_FILE_E,
  [FILE_F]: EXPECTED_FILE_F,
  [FILE_G]: EXPECTED_FILE_G,
  [FILE_H]: EXPECTED_FILE_H,
  [FILE_PACKAGE_JSON]: EXPECTED_FILE_PACKAGE_JSON,
  [CYCLE_FILE_A]: EXPECTED_CYCLE_FILE_A,
  [CYCLE_FILE_B]: EXPECTED_CYCLE_FILE_B,
  [CYCLE_FILE_C]: EXPECTED_CYCLE_FILE_C,
};

it('Computes analyzed info', () => {
  const info = computeAnalyzedInfo(
    computeResolvedInfo(
      computeBaseInfo({
        packageRootDir: TEST_PACKAGE_DIR,
        packageName: 'test',
        wildcardAliases: {},
        subpathImports: { exact: {}, wildcard: [] },
        fixedAliases: {},
        ignorePatterns: [],
        ignoreOverridePatterns: [],
        defaultIgnoreOverrides: [],
        getEntryPointSpecifier: (filePath) =>
          filePath === FILE_A ? 'test' : undefined,
        isExternallyImportedCheck: () => false,
      })
    )
  );
  // This lookup gets two package.json files: this test and the root import-integrity
  // package.json. We only look at the test package's dependencies in this test.
  expect(info.availableThirdPartyDependencies.size).toBe(2);
  expect(info.availableThirdPartyDependencies.get(TEST_PACKAGE_DIR)).toEqual([
    'typescript',
  ]);

  // The entry point is the one code file with an `entryPointSpecifier`, which
  // is the package's module specifier.
  expect([...getEntryPoints(info).keys()]).toEqual(['test']);
  const registeredFileA = getEntryPoints(info).get('test');
  expect(registeredFileA).toBe(info.files.get(FILE_A));
  expect(registeredFileA?.entryPointSpecifier).toBe('test');

  expect(info.packageName).toEqual('test');
  expect(info.packageRootDir).toEqual(TEST_PACKAGE_DIR);
  expect(info).toMatchAnalyzedSpec(EXPECTED);
});

it('Computes analyzed info for a package with a file that imports itself', () => {
  const selfImportPackageDir = join(
    import.meta.dirname,
    'project',
    'self-import'
  );
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir: selfImportPackageDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a reexport cycle triggered by an entry point', () => {
  const reexportCyclePackageDir = join(
    import.meta.dirname,
    'project',
    'reexport-cycle'
  );
  const fileA = join(reexportCyclePackageDir, 'a.ts');
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir: reexportCyclePackageDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: (filePath) =>
            filePath === fileA ? 'test' : undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a reexport cycle triggered by an import', () => {
  const reexportCyclePackageDir = join(
    import.meta.dirname,
    'project',
    'reexport-cycle-import'
  );
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir: reexportCyclePackageDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a single reexport of a firstPartyOther module', () => {
  const packageRootDir = join(
    import.meta.dirname,
    'project',
    'single-reexport-of-other'
  );
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a named barrel reexport of a builtin module', () => {
  const packageRootDir = join(
    import.meta.dirname,
    'project',
    'named-barrel-reexport-of-builtin'
  );
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a named barrel reexport of a firstPartyOther module', () => {
  const packageRootDir = join(
    import.meta.dirname,
    'project',
    'named-barrel-reexport-of-other'
  );
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a dynamic import', () => {
  const packageRootDir = join(import.meta.dirname, 'project', 'dynamic-import');
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a side-effect import', () => {
  const packageRootDir = join(
    import.meta.dirname,
    'project',
    'side-effect-import'
  );
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

it('Computes analyzed info for a package with a barrel reexport that is an entry point and forms a cycle', () => {
  const packageRootDir = join(
    import.meta.dirname,
    'project',
    'barrel-reexport-entry-point'
  );
  const fileA = join(packageRootDir, 'a.ts');
  expect(() =>
    computeAnalyzedInfo(
      computeResolvedInfo(
        computeBaseInfo({
          packageRootDir,
          packageName: 'test',
          wildcardAliases: {},
          subpathImports: { exact: {}, wildcard: [] },
          fixedAliases: {},
          ignorePatterns: [],
          ignoreOverridePatterns: [],
          defaultIgnoreOverrides: [],
          getEntryPointSpecifier: (filePath) =>
            filePath === fileA ? 'test' : undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    )
  ).not.toThrow();
});

// Reachability through barrels: `importedBy` / `barrelImportedBy` must record
// exactly the entries an import can reach, by name or through a namespace
// object, including the re-export statements along the way, and nothing more.
const BARREL_DIR = join(import.meta.dirname, 'project', 'barrel-reachability');
const BARREL_ENTRY_STAR = join(BARREL_DIR, 'entry-star.ts');
const BARREL_STAR_IMPL = join(BARREL_DIR, 'star-impl.ts');
const BARREL_ENTRY_NS = join(BARREL_DIR, 'entry-ns.ts');
const BARREL_NS_IMPL = join(BARREL_DIR, 'ns-impl.ts');
const BARREL_CONSUMER = join(BARREL_DIR, 'consumer.ts');
const BARREL_IMPL = join(BARREL_DIR, 'barrel-impl.ts');
const BARREL_ENTRY_CHAIN = join(BARREL_DIR, 'entry-chain.ts');
const BARREL_CHAIN_MID = join(BARREL_DIR, 'chain-mid.ts');
const BARREL_CHAIN_IMPL = join(BARREL_DIR, 'chain-impl.ts');
const BARREL_DEF_CONSUMER = join(BARREL_DIR, 'def-consumer.ts');
const BARREL_DUP_CONSUMER = join(BARREL_DIR, 'dup-consumer.ts');
const BARREL_DUP_BARREL = join(BARREL_DIR, 'dup-barrel.ts');
const BARREL_DUP_IMPL = join(BARREL_DIR, 'dup-impl.ts');
const BARREL_REVISIT_CONSUMER = join(BARREL_DIR, 'revisit-consumer.ts');
const BARREL_REVISIT_BARREL = join(BARREL_DIR, 'revisit-barrel.ts');
const BARREL_REVISIT_IMPL = join(BARREL_DIR, 'revisit-impl.ts');
const BARREL_SIBLING_CONSUMER = join(BARREL_DIR, 'sibling-consumer.ts');
const BARREL_SIBLING_BARREL = join(BARREL_DIR, 'sibling-barrel.ts');
const BARREL_SIBLING_RENAME = join(BARREL_DIR, 'sibling-rename.ts');
const BARREL_SIBLING_IMPL = join(BARREL_DIR, 'sibling-impl.ts');
const BARREL_NODEFAULT_CONSUMER = join(BARREL_DIR, 'nodefault-consumer.ts');
const BARREL_NODEFAULT_BARREL = join(BARREL_DIR, 'nodefault-barrel.ts');
const BARREL_NODEFAULT_SINGLE = join(BARREL_DIR, 'nodefault-single.ts');
const BARREL_NODEFAULT_NS = join(BARREL_DIR, 'nodefault-ns.ts');
const BARREL_NODEFAULT_IMPL = join(BARREL_DIR, 'nodefault-impl.ts');
const BARREL_UNSEEN_CONSUMER = join(BARREL_DIR, 'unseen-consumer.ts');
const BARREL_UNSEEN_BARREL = join(BARREL_DIR, 'unseen-barrel.ts');
const BARREL_UNSEEN_PRECEDENCE = join(BARREL_DIR, 'unseen-precedence.ts');
const BARREL_UNSEEN_IMPL = join(BARREL_DIR, 'unseen-impl.ts');
const BARREL_CYCLE_CONSUMER = join(BARREL_DIR, 'cycle-consumer.ts');
const BARREL_CYCLE_BARREL = join(BARREL_DIR, 'cycle-barrel.ts');
const BARREL_CYCLE_RENAME = join(BARREL_DIR, 'cycle-rename.ts');

const BARREL_ENTRY_POINTS = new Map([
  [BARREL_ENTRY_STAR, 'test/star'],
  [BARREL_ENTRY_NS, 'test/ns'],
  [BARREL_ENTRY_CHAIN, 'test/chain'],
]);

// The origins, as they appear once the matcher has stripped them.
const ORIGIN_ENTRY_STAR = {
  type: 'barrelReexport' as const,
  isTypeReexport: false,
  moduleSpecifier: './star-impl',
  exportName: undefined,
  isEntryPoint: true,
  isExternallyImported: false,
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_STAR_IMPL,
};
const ORIGIN_ENTRY_NS = {
  type: 'barrelReexport' as const,
  isTypeReexport: false,
  moduleSpecifier: './ns-impl',
  exportName: 'ns',
  isEntryPoint: true,
  isExternallyImported: false,
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_NS_IMPL,
};
const ORIGIN_CONSUMER = {
  type: 'barrelImport' as const,
  isTypeImport: false,
  moduleSpecifier: './barrel-impl',
  importAlias: 'b',
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_IMPL,
};
const ORIGIN_ENTRY_CHAIN = {
  type: 'barrelReexport' as const,
  isTypeReexport: false,
  moduleSpecifier: './chain-mid',
  exportName: undefined,
  isEntryPoint: true,
  isExternallyImported: false,
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_CHAIN_MID,
};
const ORIGIN_DUP_CONSUMER = {
  type: 'barrelImport' as const,
  isTypeImport: false,
  moduleSpecifier: './dup-barrel',
  importAlias: 'd',
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_DUP_BARREL,
};
const ORIGIN_REVISIT_CONSUMER = {
  type: 'barrelImport' as const,
  isTypeImport: false,
  moduleSpecifier: './revisit-barrel',
  importAlias: 'r',
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_REVISIT_BARREL,
};
const ORIGIN_SIBLING_CONSUMER = {
  type: 'singleImport' as const,
  moduleSpecifier: './sibling-barrel',
  importName: 'siblingFn',
  importAlias: 'siblingFn',
  isTypeImport: false,
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_SIBLING_BARREL,
  rootModuleType: 'firstPartyCode' as const,
  rootModulePath: BARREL_SIBLING_IMPL,
};
const ORIGIN_NODEFAULT_CONSUMER = {
  type: 'barrelImport' as const,
  isTypeImport: false,
  moduleSpecifier: './nodefault-barrel',
  importAlias: 'n',
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_NODEFAULT_BARREL,
};
const ORIGIN_UNSEEN_CONSUMER = {
  type: 'singleImport' as const,
  moduleSpecifier: './unseen-barrel',
  importName: 'unseenFn',
  importAlias: 'unseenFn',
  isTypeImport: false,
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_UNSEEN_BARREL,
  rootModuleType: 'firstPartyOther' as const,
  rootModulePath: undefined,
};
const ORIGIN_UNSEEN_PRECEDENCE_CONSUMER = {
  type: 'singleImport' as const,
  moduleSpecifier: './unseen-precedence',
  importName: 'visibleFn',
  importAlias: 'visibleFn',
  isTypeImport: false,
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_UNSEEN_PRECEDENCE,
  rootModuleType: 'firstPartyCode' as const,
  rootModulePath: BARREL_UNSEEN_IMPL,
};
const ORIGIN_CYCLE_CONSUMER = {
  type: 'singleImport' as const,
  moduleSpecifier: './cycle-barrel',
  importName: 'cycleAlias',
  importAlias: 'cycleAlias',
  isTypeImport: false,
  resolvedModuleType: 'firstPartyCode' as const,
  resolvedModulePath: BARREL_CYCLE_BARREL,
  rootModuleType: 'firstPartyCode' as const,
  rootModulePath: BARREL_CYCLE_RENAME,
};

const EMPTY_LISTS = {
  importedBy: [],
  barrelImportedBy: [],
  externallyImportedBy: [],
};
const NO_IMPORTS = {
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
};

const EXPECTED_BARREL_REACHABILITY: Record<
  string,
  StrippedAnalyzedFileDetails
> = {
  // Entry-point `export *`: everything in star-impl except its default
  // export is reachable, because `export *` never forwards `default`.
  [BARREL_ENTRY_STAR]: {
    fileType: 'code',
    entryPointSpecifier: 'test/star',
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [{ ...ORIGIN_ENTRY_STAR, ...EMPTY_LISTS }],
  },
  [BARREL_STAR_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'starFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_ENTRY_STAR, importEntry: ORIGIN_ENTRY_STAR },
        ],
        externallyImportedBy: [],
      },
      {
        type: 'export',
        exportName: 'default',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        ...EMPTY_LISTS,
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // Entry-point `export * as ns`: the namespace object includes `default`.
  [BARREL_ENTRY_NS]: {
    fileType: 'code',
    entryPointSpecifier: 'test/ns',
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [{ ...ORIGIN_ENTRY_NS, ...EMPTY_LISTS }],
  },
  [BARREL_NS_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'nsFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_ENTRY_NS, importEntry: ORIGIN_ENTRY_NS },
        ],
        externallyImportedBy: [],
      },
      {
        type: 'export',
        exportName: 'default',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_ENTRY_NS, importEntry: ORIGIN_ENTRY_NS },
        ],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // Plain `import * as b` in a regular file.
  [BARREL_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [ORIGIN_CONSUMER],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },
  [BARREL_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'barrelFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_CONSUMER, importEntry: ORIGIN_CONSUMER },
        ],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // Entry-point `export *` landing on a named re-export one level down. The
  // re-export statement itself is reachable, and through it only the one
  // export it names: chainOther is not part of the namespace.
  [BARREL_ENTRY_CHAIN]: {
    fileType: 'code',
    entryPointSpecifier: 'test/chain',
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [{ ...ORIGIN_ENTRY_CHAIN, ...EMPTY_LISTS }],
  },
  [BARREL_CHAIN_MID]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [
      {
        type: 'singleReexport',
        moduleSpecifier: './chain-impl',
        importName: 'chainFn',
        exportName: 'chainFn',
        isTypeReexport: false,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_CHAIN_IMPL,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_ENTRY_CHAIN, importEntry: ORIGIN_ENTRY_CHAIN },
        ],
        externallyImportedBy: [],
        rootModuleType: undefined,
      },
    ],
    barrelReexports: [],
  },
  [BARREL_CHAIN_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'chainFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_ENTRY_CHAIN, importEntry: ORIGIN_ENTRY_CHAIN },
        ],
        externallyImportedBy: [],
      },
      {
        type: 'export',
        exportName: 'chainOther',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        ...EMPTY_LISTS,
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // `import def from './entry-star'`: `export *` does not forward default,
  // so the import is unresolved and star-impl's default stays unimported.
  [BARREL_DEF_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [
      {
        type: 'singleImport',
        moduleSpecifier: './entry-star',
        importName: 'default',
        importAlias: 'def',
        isTypeImport: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_ENTRY_STAR,
        rootModuleType: undefined,
      },
    ],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },

  // dup-impl is reached both by name (through `export { dupFn }`) and
  // through `export *` from the same origin; each entry records the origin
  // exactly once.
  [BARREL_DUP_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [ORIGIN_DUP_CONSUMER],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },
  [BARREL_DUP_BARREL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [
      {
        type: 'singleReexport',
        moduleSpecifier: './dup-impl',
        importName: 'dupFn',
        exportName: 'dupFn',
        isTypeReexport: false,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_DUP_IMPL,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_DUP_CONSUMER, importEntry: ORIGIN_DUP_CONSUMER },
        ],
        externallyImportedBy: [],
        rootModuleType: undefined,
      },
    ],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './dup-impl',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_DUP_IMPL,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_DUP_CONSUMER, importEntry: ORIGIN_DUP_CONSUMER },
        ],
        externallyImportedBy: [],
      },
    ],
  },
  [BARREL_DUP_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'dupFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_DUP_CONSUMER, importEntry: ORIGIN_DUP_CONSUMER },
        ],
        externallyImportedBy: [],
      },
      {
        type: 'export',
        exportName: 'dupOther',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          { filePath: BARREL_DUP_CONSUMER, importEntry: ORIGIN_DUP_CONSUMER },
        ],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // One origin reaches revisit-impl twice: first through `export *`, which
  // leaves out `default`, then through `export * as nested`, which includes
  // it. The second visit must add exactly the default export.
  [BARREL_REVISIT_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [ORIGIN_REVISIT_CONSUMER],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },
  [BARREL_REVISIT_BARREL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './revisit-impl',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_REVISIT_IMPL,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_REVISIT_CONSUMER,
            importEntry: ORIGIN_REVISIT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './revisit-impl',
        exportName: 'nested',
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_REVISIT_IMPL,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_REVISIT_CONSUMER,
            importEntry: ORIGIN_REVISIT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
    ],
  },
  [BARREL_REVISIT_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'revisitFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_REVISIT_CONSUMER,
            importEntry: ORIGIN_REVISIT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
      {
        type: 'export',
        exportName: 'default',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_REVISIT_CONSUMER,
            importEntry: ORIGIN_REVISIT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // `import { siblingFn } from './sibling-barrel'`: the barrel's first
  // `export *` probes sibling-impl for `siblingFn` and fails; its second
  // reaches sibling-rename, whose `export { siblingImpl as siblingFn }` asks
  // sibling-impl again under the other name. That second visit must not be
  // refused because of the first, so the import resolves to sibling-impl and
  // only the `export *` that supplied the name is recorded as reached.
  [BARREL_SIBLING_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [
      {
        ...ORIGIN_SIBLING_CONSUMER,
        rootExportEntry: {
          type: 'export',
          exportName: 'siblingImpl',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      },
    ],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },
  [BARREL_SIBLING_BARREL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './sibling-impl',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_SIBLING_IMPL,
        ...EMPTY_LISTS,
      },
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './sibling-rename',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_SIBLING_RENAME,
        importedBy: [
          {
            filePath: BARREL_SIBLING_CONSUMER,
            importEntry: ORIGIN_SIBLING_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
    ],
  },
  [BARREL_SIBLING_RENAME]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [
      {
        type: 'singleReexport',
        moduleSpecifier: './sibling-impl',
        importName: 'siblingImpl',
        exportName: 'siblingFn',
        isTypeReexport: false,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_SIBLING_IMPL,
        importedBy: [
          {
            filePath: BARREL_SIBLING_CONSUMER,
            importEntry: ORIGIN_SIBLING_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
        rootModuleType: undefined,
      },
    ],
    barrelReexports: [],
  },
  [BARREL_SIBLING_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'siblingImpl',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [
          {
            filePath: BARREL_SIBLING_CONSUMER,
            importEntry: ORIGIN_SIBLING_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // `import * as n from './nodefault-barrel'`, where the barrel is two bare
  // `export *` statements. One lands on a file whose `default` is a single
  // re-export, the other on a file whose `default` is an `export * as`. A bare
  // `export *` never forwards `default`, so neither default-named re-export is
  // a member of the namespace, and nodefault-impl behind them is not reached
  // at all. Everything else in those files is.
  [BARREL_NODEFAULT_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [],
    barrelImports: [ORIGIN_NODEFAULT_CONSUMER],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },
  [BARREL_NODEFAULT_BARREL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './nodefault-single',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_NODEFAULT_SINGLE,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_NODEFAULT_CONSUMER,
            importEntry: ORIGIN_NODEFAULT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './nodefault-ns',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_NODEFAULT_NS,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_NODEFAULT_CONSUMER,
            importEntry: ORIGIN_NODEFAULT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
    ],
  },
  [BARREL_NODEFAULT_SINGLE]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'nodefaultSingleOwn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_NODEFAULT_CONSUMER,
            importEntry: ORIGIN_NODEFAULT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [
      {
        type: 'singleReexport',
        moduleSpecifier: './nodefault-impl',
        importName: 'nodefaultImpl',
        exportName: 'default',
        isTypeReexport: false,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_NODEFAULT_IMPL,
        ...EMPTY_LISTS,
        rootModuleType: undefined,
      },
    ],
    barrelReexports: [],
  },
  [BARREL_NODEFAULT_NS]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'nodefaultNsOwn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [],
        barrelImportedBy: [
          {
            filePath: BARREL_NODEFAULT_CONSUMER,
            importEntry: ORIGIN_NODEFAULT_CONSUMER,
          },
        ],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './nodefault-impl',
        exportName: 'default',
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_NODEFAULT_IMPL,
        ...EMPTY_LISTS,
      },
    ],
  },
  [BARREL_NODEFAULT_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'nodefaultImpl',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        ...EMPTY_LISTS,
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // unseen-barrel is two `export *` statements into a dot-folder, which is
  // ignored, so the plugin can't see what they export. `unseenFn` may come
  // from either, so the import counts as resolved and both are reached.
  // unseen-precedence is `export *` of unseen-barrel and then of unseen-impl,
  // which has `visibleFn`. A name that visible code supplies resolves to that
  // code, even when an `export *` the plugin can't see is searched first.
  [BARREL_UNSEEN_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [
      ORIGIN_UNSEEN_CONSUMER,
      {
        ...ORIGIN_UNSEEN_PRECEDENCE_CONSUMER,
        rootExportEntry: {
          type: 'export',
          exportName: 'visibleFn',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      },
    ],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },
  [BARREL_UNSEEN_BARREL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './.unseen/first',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyOther',
        resolvedModulePath: undefined,
        importedBy: [
          {
            filePath: BARREL_UNSEEN_CONSUMER,
            importEntry: ORIGIN_UNSEEN_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './.unseen/second',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyOther',
        resolvedModulePath: undefined,
        importedBy: [
          {
            filePath: BARREL_UNSEEN_CONSUMER,
            importEntry: ORIGIN_UNSEEN_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
    ],
  },
  [BARREL_UNSEEN_PRECEDENCE]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './unseen-barrel',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_UNSEEN_BARREL,
        ...EMPTY_LISTS,
      },
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './unseen-impl',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_UNSEEN_IMPL,
        importedBy: [
          {
            filePath: BARREL_UNSEEN_CONSUMER,
            importEntry: ORIGIN_UNSEEN_PRECEDENCE_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
    ],
  },
  [BARREL_UNSEEN_IMPL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'visibleFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [
          {
            filePath: BARREL_UNSEEN_CONSUMER,
            importEntry: ORIGIN_UNSEEN_PRECEDENCE_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [],
    barrelReexports: [],
  },

  // The one cycle in this fixture. cycle-barrel is `export * from
  // './cycle-rename'`, and cycle-rename is `export { cycleFn as cycleAlias }
  // from './cycle-barrel'` beside `export const cycleFn`. Resolving
  // `cycleAlias` passes through cycle-barrel's `export *` twice, once per
  // name, and the import is still recorded on it once.
  [BARREL_CYCLE_CONSUMER]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    singleImports: [
      {
        ...ORIGIN_CYCLE_CONSUMER,
        rootExportEntry: {
          type: 'export',
          exportName: 'cycleFn',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      },
    ],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    exports: [],
    singleReexports: [],
    barrelReexports: [],
  },
  [BARREL_CYCLE_BARREL]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [],
    singleReexports: [],
    barrelReexports: [
      {
        type: 'barrelReexport',
        isTypeReexport: false,
        moduleSpecifier: './cycle-rename',
        exportName: undefined,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_CYCLE_RENAME,
        importedBy: [
          {
            filePath: BARREL_CYCLE_CONSUMER,
            importEntry: ORIGIN_CYCLE_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
    ],
  },
  [BARREL_CYCLE_RENAME]: {
    fileType: 'code',
    entryPointSpecifier: undefined,
    isExternallyImported: false,
    ...NO_IMPORTS,
    exports: [
      {
        type: 'export',
        exportName: 'cycleFn',
        isEntryPoint: false,
        isExternallyImported: false,
        isTypeExport: false,
        importedBy: [
          {
            filePath: BARREL_CYCLE_CONSUMER,
            importEntry: ORIGIN_CYCLE_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
      },
    ],
    singleReexports: [
      {
        type: 'singleReexport',
        moduleSpecifier: './cycle-barrel',
        importName: 'cycleFn',
        exportName: 'cycleAlias',
        isTypeReexport: false,
        isEntryPoint: false,
        isExternallyImported: false,
        resolvedModuleType: 'firstPartyCode',
        resolvedModulePath: BARREL_CYCLE_BARREL,
        importedBy: [
          {
            filePath: BARREL_CYCLE_CONSUMER,
            importEntry: ORIGIN_CYCLE_CONSUMER,
          },
        ],
        barrelImportedBy: [],
        externallyImportedBy: [],
        rootModuleType: undefined,
      },
    ],
    barrelReexports: [],
  },
};

it('Records barrel reachability precisely, including re-export statements along the way', () => {
  const info = computeAnalyzedInfo(
    computeResolvedInfo(
      computeBaseInfo({
        packageRootDir: BARREL_DIR,
        packageName: 'test',
        wildcardAliases: {},
        subpathImports: { exact: {}, wildcard: [] },
        fixedAliases: {},
        ignorePatterns: [],
        ignoreOverridePatterns: [],
        defaultIgnoreOverrides: [],
        getEntryPointSpecifier: (filePath) => BARREL_ENTRY_POINTS.get(filePath),
        isExternallyImportedCheck: () => false,
      })
    )
  );
  expect(info).toMatchAnalyzedSpec(EXPECTED_BARREL_REACHABILITY);
});

// A JavaScript module with a sibling declaration is one module split across
// two files: code in `x.js`, types in `x.d.ts`. These tests build the package
// in memory, so the folder needn't exist.
describe('A JavaScript module with a sibling declaration', () => {
  const PAIR_DIR = join(import.meta.dirname, 'project', 'pairs');
  const JS = join(PAIR_DIR, 'x.js');
  const DTS = join(PAIR_DIR, 'x.d.ts');

  function analyze(
    sources: Record<string, string>,
    entryPoints: Record<string, string> = {}
  ) {
    const baseInfo: BasePackageInfo = {
      files: new Map(),
      packageName: 'pairs',
      packageRootDir: PAIR_DIR,
      subpathImports: { exact: {}, wildcard: [] },
      fixedAliases: {},
      wildcardAliases: {},
      availableThirdPartyDependencies: new Map(),
    };
    for (const [file, fileContents] of Object.entries({
      'x.js': `export class Foo {}\nexport const onlyJs = 1;`,
      'x.d.ts': `export declare class Foo {}\nexport type Bar = string;`,
      ...sources,
    })) {
      setFileDetails(
        {
          filePath: join(PAIR_DIR, file),
          fileContents,
          getEntryPointSpecifier: () =>
            Object.hasOwn(entryPoints, file) ? entryPoints[file] : undefined,
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    }
    const info = computeAnalyzedInfo(computeResolvedInfo(baseInfo));

    function codeFile(filePath: string) {
      const fileDetails = info.files.get(filePath);
      if (fileDetails?.fileType !== 'code') {
        throw new Error(`${filePath} should be a code file`);
      }
      return fileDetails;
    }
    return {
      importOf: (file: string, alias: string) => {
        const entry = codeFile(join(PAIR_DIR, file)).singleImports.find(
          (i) => i.importAlias === alias
        );
        if (!entry) {
          throw new Error(`No import ${alias} in ${file}`);
        }
        return entry;
      },
      exportOf: (filePath: string, name: string) => {
        const entry = codeFile(filePath).exports.find(
          (e) => e.exportName === name
        );
        if (!entry) {
          throw new Error(`No export ${name} in ${filePath}`);
        }
        return entry;
      },
    };
  }

  it('finds a declaration-only type through a type import, reported as the module', () => {
    const { importOf, exportOf } = analyze({
      'consumer.ts': `import type { Bar } from './x.js';`,
      'named.ts': `export type { Bar } from './x.js';`,
      'star.ts': `export type * from './x.js';`,
      'via-named.ts': `import type { Bar } from './named.js';`,
      'via-star.ts': `import type { Bar } from './star.js';`,
    });
    for (const file of ['consumer.ts', 'via-named.ts', 'via-star.ts']) {
      const entry = importOf(file, 'Bar');
      expect(entry.rootModuleType).toBe('firstPartyCode');
      expect(entry.rootModulePath).toBe(JS);
      expect(entry.rootExportEntry).toBe(exportOf(DTS, 'Bar'));
    }
  });

  it('counts a re-export in the declaration of an entry point as an import', () => {
    // Only a declaration can re-export a type, and kinds.ts defines it
    const sources = {
      'x.d.ts': `export declare class Foo {}\nexport type { Square } from './kinds.js';`,
      'kinds.ts': `export interface Square {}\nexport interface Unused {}`,
    };
    const KINDS = join(PAIR_DIR, 'kinds.ts');

    const asEntryPoint = analyze(sources, { 'x.js': 'pairs' });
    expect(asEntryPoint.exportOf(KINDS, 'Square').importedBy).toHaveLength(1);
    expect(asEntryPoint.exportOf(KINDS, 'Unused').importedBy).toEqual([]);

    const asInternal = analyze(sources);
    expect(asInternal.exportOf(KINDS, 'Square').importedBy).toEqual([]);
  });

  it('finds a JavaScript export through a value import', () => {
    const { importOf, exportOf } = analyze({
      'consumer.ts': `import { onlyJs } from './x.js';`,
    });
    const entry = importOf('consumer.ts', 'onlyJs');
    expect(entry.rootModulePath).toBe(JS);
    expect(entry.rootExportEntry).toBe(exportOf(JS, 'onlyJs'));
  });

  it('finds a declaration-only type through a bare `export *`', () => {
    const { importOf } = analyze({
      'all.ts': `export * from './x.js';`,
      'consumer.ts': `import type { Bar } from './all.js';`,
    });
    const entry = importOf('consumer.ts', 'Bar');
    expect(entry.rootModuleType).toBe('firstPartyCode');
    expect(entry.rootModulePath).toBe(JS);
  });

  it('finds a declaration-only type from an unmarked import in a declaration file', () => {
    const { importOf } = analyze({
      'other.d.ts': `import { Bar } from './x.js';\nexport type Baz = Bar;`,
    });
    const entry = importOf('other.d.ts', 'Bar');
    expect(entry.rootModuleType).toBe('firstPartyCode');
    expect(entry.rootModulePath).toBe(JS);
  });

  it('marks both files as used when a type import names an export of both', () => {
    const { importOf, exportOf } = analyze({
      'consumer.ts': `import type { Foo } from './x.js';`,
    });
    const entry = importOf('consumer.ts', 'Foo');
    expect(exportOf(JS, 'Foo').importedBy.map((i) => i.importEntry)).toEqual([
      entry,
    ]);
    expect(exportOf(DTS, 'Foo').importedBy.map((i) => i.importEntry)).toEqual([
      entry,
    ]);
    expect(entry.rootExportEntry).toBe(exportOf(DTS, 'Foo'));
  });

  it('marks both files as used for a type namespace import', () => {
    const { exportOf } = analyze({
      'consumer.ts': `import type * as X from './x.js';`,
    });
    for (const [filePath, name] of [
      [JS, 'Foo'],
      [JS, 'onlyJs'],
      [DTS, 'Foo'],
      [DTS, 'Bar'],
    ]) {
      expect(exportOf(filePath, name).barrelImportedBy).toHaveLength(1);
    }
  });

  it('uses the JavaScript export when only the JavaScript file has the name', () => {
    const { importOf, exportOf } = analyze({
      'consumer.ts': `import type { onlyJs } from './x.js';`,
    });
    const entry = importOf('consumer.ts', 'onlyJs');
    expect(entry.rootModulePath).toBe(JS);
    expect(entry.rootExportEntry).toBe(exportOf(JS, 'onlyJs'));
  });

  it("follows the declaration's own reexports to the file that holds the export", () => {
    const { importOf, exportOf } = analyze({
      'x.d.ts': `export type { Bar } from './types.js';`,
      'types.ts': `export type Bar = string;`,
      'consumer.ts': `import type { Bar } from './x.js';`,
    });
    const entry = importOf('consumer.ts', 'Bar');
    const TYPES = join(PAIR_DIR, 'types.ts');
    expect(entry.rootModulePath).toBe(TYPES);
    expect(entry.rootExportEntry).toBe(exportOf(TYPES, 'Bar'));
  });

  it('marks what the declaration re-exports for a value namespace import', () => {
    // `ns.Deep` used only as a type: nothing names `Deep`, so only the
    // declaration's namespace can reach it
    const { exportOf } = analyze({
      'x.d.ts': `export type { Deep } from './deep.js';`,
      'deep.ts': `export type Deep = string;`,
      'consumer.ts': `import * as ns from './x.js';\nlet deep: ns.Deep;`,
    });
    expect(
      exportOf(join(PAIR_DIR, 'deep.ts'), 'Deep').barrelImportedBy
    ).toHaveLength(1);
  });

  it('finds a declaration-only type through an unmarked import', () => {
    // Every statement reads both files, so the `type` keyword isn't needed
    const { importOf } = analyze({
      'consumer.ts': `import { Bar } from './x.js';`,
    });
    const entry = importOf('consumer.ts', 'Bar');
    expect(entry.rootModuleType).toBe('firstPartyCode');
    expect(entry.rootModulePath).toBe(JS);
  });

  it('marks every export of the declaration for an `import()`', () => {
    // A declaration's type flags can't tell a value from a type, so it is read
    // whole, its type `Bar` included
    const { exportOf } = analyze({
      'consumer.ts': `void import('./x.js');`,
    });
    for (const [filePath, name] of [
      [JS, 'Foo'],
      [JS, 'onlyJs'],
      [DTS, 'Foo'],
      [DTS, 'Bar'],
    ]) {
      expect(exportOf(filePath, name).barrelImportedBy).toHaveLength(1);
    }
  });
});

// An export of an imported name is an export of its file, which the ECMAScript
// spec calls an indirect export, and its indirectExportOf is the import's entry
describe('An export of an imported name', () => {
  const DIR = join(import.meta.dirname, 'project', 'indirect-exports');
  const HELPER = join(DIR, 'helper.ts');
  const BARREL = join(DIR, 'barrel.ts');

  function analyze(sources: Record<string, string>) {
    const baseInfo: BasePackageInfo = {
      files: new Map(),
      packageName: 'indirect-exports',
      packageRootDir: DIR,
      subpathImports: { exact: {}, wildcard: [] },
      fixedAliases: {},
      wildcardAliases: {},
      availableThirdPartyDependencies: new Map([[DIR, ['zod']]]),
    };
    for (const [file, fileContents] of Object.entries({
      'helper.ts': `export const helper = 1;\nexport const other = 2;`,
      'barrel.ts': [
        `import { helper as h } from './helper';`,
        `import { z } from 'zod';`,
        `import * as ns from './helper';`,
        `import * as zodNs from 'zod';`,
        `export { h as renamed, z, ns, zodNs };`,
      ].join('\n'),
      ...sources,
    })) {
      setFileDetails(
        {
          filePath: join(DIR, file),
          fileContents,
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    }
    const info = computeAnalyzedInfo(computeResolvedInfo(baseInfo));

    function codeFile(file: string) {
      const fileDetails = info.files.get(join(DIR, file));
      if (fileDetails?.fileType !== 'code') {
        throw new Error(`${file} should be a code file`);
      }
      return fileDetails;
    }
    function find<T>(entries: T[], matches: (entry: T) => boolean) {
      const entry = entries.find(matches);
      if (!entry) {
        throw new Error('No such entry');
      }
      return entry;
    }
    return {
      importOf: (file: string, alias: string) =>
        find(codeFile(file).singleImports, (i) => i.importAlias === alias),
      barrelImportOf: (file: string, alias: string) =>
        find(codeFile(file).barrelImports, (i) => i.importAlias === alias),
      exportOf: (file: string, name: string) =>
        find(codeFile(file).exports, (e) => e.exportName === name),
    };
  }

  it("links each export to its file's own analyzed import entry", () => {
    const { importOf, barrelImportOf, exportOf } = analyze({});
    expect(exportOf('barrel.ts', 'renamed').indirectExportOf).toBe(
      importOf('barrel.ts', 'h')
    );
    expect(exportOf('barrel.ts', 'z').indirectExportOf).toBe(
      importOf('barrel.ts', 'z')
    );
    expect(exportOf('barrel.ts', 'ns').indirectExportOf).toBe(
      barrelImportOf('barrel.ts', 'ns')
    );
    expect(exportOf('barrel.ts', 'zodNs').indirectExportOf).toBe(
      barrelImportOf('barrel.ts', 'zodNs')
    );
  });

  // Phase 3 finds the import by the alias phase 1 recorded, and rules read the
  // import's entry instead
  it('leaves the alias off the analyzed export', () => {
    const { exportOf } = analyze({});
    for (const name of ['renamed', 'z', 'ns', 'zodNs']) {
      expect(exportOf('barrel.ts', name)).not.toHaveProperty(
        'indirectExportOfAlias'
      );
    }
  });

  // A single import's root follows first party re-exports to where the name
  // is defined, and a namespace import has only the module it names
  it('says where the exported name comes from', () => {
    const { exportOf } = analyze({});
    const renamed = exportOf('barrel.ts', 'renamed').indirectExportOf;
    expect(renamed?.type === 'singleImport' && renamed.rootModulePath).toBe(
      HELPER
    );
    const z = exportOf('barrel.ts', 'z').indirectExportOf;
    expect(z?.type === 'singleImport' && z.rootModuleType).toBe('thirdParty');
    const zodNs = exportOf('barrel.ts', 'zodNs').indirectExportOf;
    expect(zodNs?.type).toBe('barrelImport');
    expect(zodNs?.resolvedModuleType).toBe('thirdParty');
  });

  it('stays an export of its file, where an import of it in another file stops', () => {
    const { importOf, exportOf } = analyze({
      'consumer.ts': `import { renamed } from './barrel';`,
    });
    const consumerImport = importOf('consumer.ts', 'renamed');
    expect(consumerImport.rootModulePath).toBe(BARREL);
    expect(consumerImport.rootExportEntry).toBe(
      exportOf('barrel.ts', 'renamed')
    );
    expect(
      exportOf('helper.ts', 'helper').importedBy.map(({ filePath }) => filePath)
    ).toEqual([BARREL]);
  });

  // That import is recorded as a side effect import, so there is no entry to
  // link to
  it('links nothing for an export of a source phase import', () => {
    const { exportOf } = analyze({
      'source.ts': `import source m from './m.wasm';\nexport { m };`,
    });
    const entry = exportOf('source.ts', 'm');
    expect(entry).not.toHaveProperty('indirectExportOf');
    expect(entry).not.toHaveProperty('indirectExportOfAlias');
  });

  // Two imports that bind one name make no valid module, which the parser
  // doesn't check
  it('links the first of two imports that bind the exported name', () => {
    const { exportOf, importOf } = analyze({
      'duplicate.ts': [
        `import { a } from './helper';`,
        `import { a } from './other';`,
        `export { a };`,
      ].join('\n'),
    });
    expect(exportOf('duplicate.ts', 'a').indirectExportOf).toBe(
      importOf('duplicate.ts', 'a')
    );
    expect(importOf('duplicate.ts', 'a').moduleSpecifier).toBe('./helper');
  });
});

// An `import()` gives a module's namespace object, which holds its values and
// none of its types, so it reaches a file's runtime view
describe('What an `import()` reaches', () => {
  const DIR = join(import.meta.dirname, 'project', 'runtime-view');

  function analyze(sources: Record<string, string>) {
    const baseInfo: BasePackageInfo = {
      files: new Map(),
      packageName: 'runtime-view',
      packageRootDir: DIR,
      subpathImports: { exact: {}, wildcard: [] },
      fixedAliases: {},
      wildcardAliases: {},
      availableThirdPartyDependencies: new Map(),
    };
    for (const [file, fileContents] of Object.entries(sources)) {
      setFileDetails(
        {
          filePath: join(DIR, file),
          fileContents,
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    }
    const info = computeAnalyzedInfo(computeResolvedInfo(baseInfo));

    function codeFile(file: string) {
      const fileDetails = info.files.get(join(DIR, file));
      if (fileDetails?.fileType !== 'code') {
        throw new Error(`${file} should be a code file`);
      }
      return fileDetails;
    }
    return {
      codeFile,
      // What reaches each export and re-export of a file, keyed by the text of
      // its statement: each importing file and the kind of its statement, in
      // sorted order
      reachOf: (file: string) =>
        Object.fromEntries(
          [
            ...codeFile(file).exports,
            ...codeFile(file).singleReexports,
            ...codeFile(file).barrelReexports,
          ].map((entry) => [
            sources[file].slice(...entry.statementNodeRange),
            [...entry.importedBy, ...entry.barrelImportedBy]
              .map(
                ({ filePath, importEntry }) =>
                  `${filePath.slice(DIR.length + 1)} ${importEntry.type}`
              )
              .sort(),
          ])
        ),
    };
  }

  const DYNAMIC = 'consumer.ts dynamicImport';

  it('reaches value exports, and no type exports', () => {
    const { reachOf } = analyze({
      'consumer.ts': `void import('./target');`,
      'target.ts': [
        `export const value = 1;`,
        `export function fn() {}`,
        `export class Cls {}`,
        `export interface Iface {}`,
        `export type Alias = string;`,
        `export default interface DefaultIface {}`,
      ].join('\n'),
    });
    expect(reachOf('target.ts')).toEqual({
      'export const value = 1;': [DYNAMIC],
      'export function fn() {}': [DYNAMIC],
      'export class Cls {}': [DYNAMIC],
      'export interface Iface {}': [],
      'export type Alias = string;': [],
      'export default interface DefaultIface {}': [],
    });
  });

  it('neither reaches nor follows a type re-export', () => {
    const { reachOf } = analyze({
      'consumer.ts': `void import('./target');`,
      'target.ts': [
        `export type { Named } from './named';`,
        `export type * from './star';`,
        `export type * as ns from './ns';`,
      ].join('\n'),
      'named.ts': `export const Named = 1;`,
      'star.ts': `export const fromStar = 1;`,
      'ns.ts': `export const fromNs = 1;`,
    });
    expect(reachOf('target.ts')).toEqual({
      "export type { Named } from './named';": [],
      "export type * from './star';": [],
      "export type * as ns from './ns';": [],
    });
    expect(reachOf('named.ts')).toEqual({ 'export const Named = 1;': [] });
    expect(reachOf('star.ts')).toEqual({ 'export const fromStar = 1;': [] });
    expect(reachOf('ns.ts')).toEqual({ 'export const fromNs = 1;': [] });
  });

  it('follows a value `export *` to the values behind it', () => {
    const { reachOf } = analyze({
      'consumer.ts': `void import('./target');`,
      'target.ts': `export * from './impl';`,
      'impl.ts': `export const value = 1;\nexport interface Iface {}`,
    });
    expect(reachOf('target.ts')).toEqual({
      "export * from './impl';": [DYNAMIC],
    });
    expect(reachOf('impl.ts')).toEqual({
      'export const value = 1;': [DYNAMIC],
      'export interface Iface {}': [],
    });
  });

  it('does not reach an interface through a re-export written without `type`', () => {
    // TypeScript allows this without `isolatedModules`, and drops the
    // re-export from its output. The re-export statement is reached, since
    // its flag says value.
    const { reachOf } = analyze({
      'consumer.ts': `void import('./target');`,
      'target.ts': `export { Iface } from './impl';`,
      'impl.ts': `export interface Iface {}`,
    });
    expect(reachOf('target.ts')).toEqual({
      "export { Iface } from './impl';": [DYNAMIC],
    });
    expect(reachOf('impl.ts')).toEqual({ 'export interface Iface {}': [] });
  });

  it('leaves `import * as` reaching types', () => {
    const { reachOf } = analyze({
      'consumer.ts': `import * as ns from './target';\nconsole.log(ns);`,
      'target.ts': `export const value = 1;\nexport interface Iface {}`,
    });
    expect(reachOf('target.ts')).toEqual({
      'export const value = 1;': ['consumer.ts barrelImport'],
      'export interface Iface {}': ['consumer.ts barrelImport'],
    });
  });

  it('reaches the value of a name with a value and a type, where an import by name reaches both', () => {
    const { reachOf, codeFile } = analyze({
      'consumer.ts': `void import('./target');`,
      'value.ts': `import { User } from './target';\nconsole.log(User);`,
      'type.ts': `import type { User } from './target';\nexport type T = User;`,
      'target.ts': `export type User = typeof User;\nexport const User = { name: '' };`,
    });
    expect(reachOf('target.ts')).toEqual({
      'export type User = typeof User;': [
        'type.ts singleImport',
        'value.ts singleImport',
      ],
      "export const User = { name: '' };": [
        DYNAMIC,
        'type.ts singleImport',
        'value.ts singleImport',
      ],
    });
    // The root is the value's export, whichever way the name is imported
    const valueExport = codeFile('target.ts').exports.find(
      (entry) => !entry.isTypeExport
    );
    for (const file of ['value.ts', 'type.ts']) {
      expect(codeFile(file).singleImports[0].rootExportEntry).toBe(valueExport);
    }
  });

  // These pin limitations the rule READMEs list, so that a parser upgrade that
  // changes a flag they rest on is noticed
  it.each([
    [
      'a type exported from a list without `type`, which it still reaches',
      `interface Foo {}\nexport { Foo };`,
      { 'export { Foo };': [DYNAMIC] },
    ],
    [
      'a type exported as `export default Foo`, which it still reaches',
      `interface Foo {}\nexport default Foo;`,
      { 'export default Foo;': [DYNAMIC] },
    ],
    [
      'a function exported under the name of a type import, which it does not reach',
      `import type { Config } from './types';\nexport function Config() {}`,
      { 'export function Config() {}': [] },
    ],
    [
      'an interface merged with a class, which it does not reach',
      `export class Widget {}\nexport interface Widget { extra: string }`,
      {
        'export class Widget {}': [DYNAMIC],
        'export interface Widget { extra: string }': [],
      },
    ],
  ])('Pins %s', (_d, target, expected) => {
    const { reachOf } = analyze({
      'consumer.ts': `void import('./target');`,
      'target.ts': target,
      'types.ts': `export interface Config {}`,
    });
    expect(reachOf('target.ts')).toEqual(expected);
  });
});

describe('A name a file exports as a type and re-exports as a value', () => {
  const DIR = join(import.meta.dirname, 'project', 'type-beside-reexport');

  // TypeScript accepts the two together and resolves the value through the
  // re-export, but a lookup by name keeps the file's own export over a
  // re-export, so the plugin never follows it
  it('reaches the own type export, and not the re-export', () => {
    const baseInfo: BasePackageInfo = {
      files: new Map(),
      packageName: 'type-beside-reexport',
      packageRootDir: DIR,
      subpathImports: { exact: {}, wildcard: [] },
      fixedAliases: {},
      wildcardAliases: {},
      availableThirdPartyDependencies: new Map(),
    };
    for (const [file, fileContents] of Object.entries({
      'consumer.ts': `import { U } from './target';\nconsole.log(U);`,
      'target.ts': `export type U = 1;\nexport { U } from './impl';`,
      'impl.ts': `export const U = 1;`,
    })) {
      setFileDetails(
        {
          filePath: join(DIR, file),
          fileContents,
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    }
    const info = computeAnalyzedInfo(computeResolvedInfo(baseInfo));
    const target = info.files.get(join(DIR, 'target.ts'));
    const impl = info.files.get(join(DIR, 'impl.ts'));
    if (target?.fileType !== 'code' || impl?.fileType !== 'code') {
      throw new Error('Both files should be code files');
    }
    expect(target.exports[0].importedBy).toHaveLength(1);
    expect(target.singleReexports[0].importedBy).toEqual([]);
    expect(impl.exports[0].importedBy).toEqual([]);
  });
});
