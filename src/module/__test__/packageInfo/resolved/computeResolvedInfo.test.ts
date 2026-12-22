import { join, relative, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  setFileDetails,
  type StrippedResolvedFileDetails,
} from '../../../../__test__/util.js';
import type { SubpathImports } from '../../../../settings/package.js';
import { computeBaseInfo } from '../../../computeBaseInfo.js';
import {
  computeResolvedInfo,
  updateResolvedInfoForFile,
} from '../../../computeResolvedInfo.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const NEW_FILE_PATH = join(TEST_PACKAGE_DIR, 'newFile.ts');
const FILE_INDEX = join(TEST_PACKAGE_DIR, 'index.ts');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_B = join(TEST_PACKAGE_DIR, 'one', 'b.ts');
const FILE_C = join(TEST_PACKAGE_DIR, 'one', 'c', 'index.ts');
const FILE_C_DATA = join(TEST_PACKAGE_DIR, 'one', 'c', 'data.json');
const FILE_D = join(TEST_PACKAGE_DIR, 'two', 'd.js');
const FILE_D_DECLARATION = join(TEST_PACKAGE_DIR, 'two', 'd.d.ts');
const FILE_E = join(TEST_PACKAGE_DIR, 'two', 'e.js');
const FILE_F = join(TEST_PACKAGE_DIR, 'two', 'f', 'index.js');
const FILE_F_DECLARATION = join(TEST_PACKAGE_DIR, 'two', 'f', 'index.d.ts');

const EXPECTED_FILE_A: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [],
  fileType: 'code',
  singleImports: [
    {
      type: 'singleImport',
      importAlias: 'b1',
      importName: 'b1',
      isTypeImport: false,
      moduleSpecifier: '@/one/b',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_B,
    },
    {
      type: 'singleImport',
      importAlias: 'data',
      importName: 'default',
      isTypeImport: false,
      moduleSpecifier: './one/c/data',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: FILE_C_DATA,
    },
    {
      type: 'singleImport',
      importAlias: 'D2',
      importName: 'D2',
      isTypeImport: true,
      moduleSpecifier: './two/d',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_D,
      resolvedDeclarationPath: FILE_D_DECLARATION,
    },
    {
      type: 'singleImport',
      importAlias: 'getD1',
      importName: 'getD1',
      isTypeImport: false,
      moduleSpecifier: './two/d',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_D,
      resolvedDeclarationPath: FILE_D_DECLARATION,
    },
    {
      type: 'singleImport',
      importAlias: 'e1',
      importName: 'e1',
      isTypeImport: false,
      moduleSpecifier: './two/e',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_E,
    },
    {
      type: 'singleImport',
      importAlias: 'F1',
      importName: 'F1',
      isTypeImport: true,
      moduleSpecifier: './two/f',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_F,
      resolvedDeclarationPath: FILE_F_DECLARATION,
    },
    {
      type: 'singleImport',
      importAlias: 'getF1',
      importName: 'getF1',
      isTypeImport: false,
      moduleSpecifier: './two/f',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_F,
      resolvedDeclarationPath: FILE_F_DECLARATION,
    },
    {
      type: 'singleImport',
      importAlias: 'join',
      importName: 'join',
      isTypeImport: false,
      moduleSpecifier: 'path',
      resolvedModuleType: 'builtin',
      builtinProvider: 'node',
    },
    {
      type: 'singleImport',
      importAlias: 'resolve',
      importName: 'resolve',
      isTypeImport: false,
      moduleSpecifier: 'node:path',
      resolvedModuleType: 'builtin',
      builtinProvider: 'node',
    },
    {
      type: 'singleImport',
      importAlias: 'parser',
      importName: 'parser',
      isTypeImport: false,
      moduleSpecifier: 'typescript-eslint',
      resolvedModuleType: 'thirdParty',
    },
    {
      type: 'singleImport',
      importAlias: 'index',
      importName: 'index',
      isTypeImport: false,
      moduleSpecifier: '.',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_INDEX,
    },
    {
      type: 'singleImport',
      importAlias: 'b1',
      importName: 'b1',
      isTypeImport: false,
      moduleSpecifier: '@alias',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_B,
    },
    {
      // A fixed alias names its target file outright. This one points into a
      // dot-folder, which is ignored by default, so the file is not one the
      // plugin analyzes: it must resolve to nothing, not to code that phase 3
      // then can't find.
      type: 'singleImport',
      importAlias: 'h',
      importName: 'h',
      isTypeImport: false,
      moduleSpecifier: '@hidden',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    },
  ],
  // Every statement reads the declaration file beside a JS file
  barrelImports: [
    {
      type: 'barrelImport',
      importAlias: 'dTypes',
      isTypeImport: true,
      moduleSpecifier: './two/d',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_D,
      resolvedDeclarationPath: FILE_D_DECLARATION,
    },
    {
      type: 'barrelImport',
      importAlias: 'dValues',
      isTypeImport: false,
      moduleSpecifier: './two/d',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_D,
      resolvedDeclarationPath: FILE_D_DECLARATION,
    },
  ],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [
    {
      type: 'barrelReexport',
      exportName: undefined,
      isTypeReexport: true,
      isEntryPoint: false,
      isExternallyImported: false,
      moduleSpecifier: './two/f',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_F,
      resolvedDeclarationPath: FILE_F_DECLARATION,
    },
    {
      type: 'barrelReexport',
      exportName: undefined,
      isTypeReexport: false,
      isEntryPoint: false,
      isExternallyImported: false,
      moduleSpecifier: './two/f',
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: FILE_F,
      resolvedDeclarationPath: FILE_F_DECLARATION,
    },
  ],
};

const EXPECTED_FILE_INDEX: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'index',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_B: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'b1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_C: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  fileType: 'code',
  exports: [
    {
      type: 'export',
      exportName: 'c1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_C_DATA: StrippedResolvedFileDetails = {
  fileType: 'other',
};

const EXPECTED_FILE_D_DECLARATION: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'getD1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'D2',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: true,
    },
  ],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_D: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'getD1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_E: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  fileType: 'code',
  exports: [
    {
      type: 'export',
      exportName: 'e1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_F_DECLARATION: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'F1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: true,
    },
    {
      type: 'export',
      exportName: 'getF1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  fileType: 'code',
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_F: StrippedResolvedFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  fileType: 'code',
  exports: [
    {
      type: 'export',
      exportName: 'getF1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  singleImports: [
    {
      type: 'singleImport',
      importAlias: 'fake',
      importName: 'fake',
      isTypeImport: false,
      moduleSpecifier: './fake',
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    },
  ],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED = {
  [FILE_A]: EXPECTED_FILE_A,
  [FILE_INDEX]: EXPECTED_FILE_INDEX,
  [FILE_B]: EXPECTED_FILE_B,
  [FILE_C]: EXPECTED_FILE_C,
  [FILE_C_DATA]: EXPECTED_FILE_C_DATA,
  [FILE_D_DECLARATION]: EXPECTED_FILE_D_DECLARATION,
  [FILE_D]: EXPECTED_FILE_D,
  [FILE_E]: EXPECTED_FILE_E,
  [FILE_F_DECLARATION]: EXPECTED_FILE_F_DECLARATION,
  [FILE_F]: EXPECTED_FILE_F,
};

function makeBaseInfo() {
  return computeBaseInfo({
    packageRootDir: TEST_PACKAGE_DIR,
    packageName: 'test',
    // This takes in the already formatted version, hence why we join() here
    wildcardAliases: { '@/': TEST_PACKAGE_DIR + sep },
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {
      '@alias': join(TEST_PACKAGE_DIR, 'one/b.ts'),
      // Points at a file in a default-ignored dot-folder
      '@hidden': join(TEST_PACKAGE_DIR, '.hidden/h.ts'),
    },
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });
}

it('Computes resolved into', () => {
  const info = computeResolvedInfo(makeBaseInfo());
  expect(info).toMatchResolvedSpec(EXPECTED);
});

it('Adds and updates resolved info for files', () => {
  const baseInfo = makeBaseInfo();

  // Add a new code file that imports from FILE_B
  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents: `import { b1 } from './one/b';\nexport const newThing = 1;`,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    baseInfo
  );
  const NEW_JSON_PATH = join(TEST_PACKAGE_DIR, 'newData.json');
  baseInfo.files.set(NEW_JSON_PATH, { fileType: 'other' });
  const resolvedInfo = computeResolvedInfo(baseInfo);

  expect(resolvedInfo).toMatchResolvedSpec({
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      exports: [
        {
          type: 'export',
          exportName: 'newThing',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      ],
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'b1',
          importName: 'b1',
          isTypeImport: false,
          moduleSpecifier: './one/b',
          resolvedModuleType: 'firstPartyCode',
          resolvedModulePath: FILE_B,
        },
      ],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
    },
    [NEW_JSON_PATH]: {
      fileType: 'other',
    },
  });

  // Update the code file to have a different import
  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents: `import { c1 } from './one/c';\nexport const newThing = 1;`,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    baseInfo
  );
  updateResolvedInfoForFile(NEW_FILE_PATH, baseInfo, resolvedInfo);

  expect(resolvedInfo).toMatchResolvedSpec({
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      exports: [
        {
          type: 'export',
          exportName: 'newThing',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      ],
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'c1',
          importName: 'c1',
          isTypeImport: false,
          moduleSpecifier: './one/c',
          resolvedModuleType: 'firstPartyCode',
          resolvedModulePath: FILE_C,
        },
      ],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
    },
    [NEW_JSON_PATH]: {
      fileType: 'other',
    },
  });
});

it('Gives every import a resolved entry, including empty and non-literal specifiers', () => {
  const baseInfo = makeBaseInfo();

  // Every base entry must get a resolved counterpart so that the three phases
  // stay index-aligned; the range-only cache patch in module.ts depends on
  // that alignment. An empty specifier (what an editor leaves behind after
  // auto-closing the quotes) and a dynamic import with a non-literal specifier
  // name no module that can be resolved, and land in the "could not resolve"
  // bucket.
  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents: `import { x } from '';
import * as y from '';
import '';
const target = './one/b';
async function load() {
  return [await import(''), await import(target)];
}
console.log(x, y, load);`,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    baseInfo
  );
  const resolvedInfo = computeResolvedInfo(baseInfo);

  expect(resolvedInfo).toMatchResolvedSpec({
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      exports: [],
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'x',
          importName: 'x',
          isTypeImport: false,
          moduleSpecifier: '',
          resolvedModuleType: 'firstPartyOther',
          resolvedModulePath: undefined,
        },
      ],
      barrelImports: [
        {
          type: 'barrelImport',
          isTypeImport: false,
          importAlias: 'y',
          moduleSpecifier: '',
          resolvedModuleType: 'firstPartyOther',
          resolvedModulePath: undefined,
        },
      ],
      dynamicImports: [
        {
          type: 'dynamicImport',
          moduleSpecifier: '',
          resolvedModuleType: 'firstPartyOther',
          resolvedModulePath: undefined,
        },
        {
          type: 'dynamicImport',
          moduleSpecifier: undefined,
          resolvedModuleType: 'firstPartyOther',
          resolvedModulePath: undefined,
        },
      ],
      sideEffectImports: [
        {
          type: 'sideEffectImport',
          moduleSpecifier: '',
          resolvedModuleType: 'firstPartyOther',
          resolvedModulePath: undefined,
        },
      ],
      singleReexports: [],
      barrelReexports: [],
    },
  });
});

// The hint is recorded apart from the specifier for every kind of statement, so
// the specifier resolves as if the hint weren't there, a builtin included. A
// URL's query is part of the address and stays in the specifier.
it('Resolves Vite-style imports with query strings', () => {
  const baseInfo = makeBaseInfo();

  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents: `import { b1 } from './one/b?raw';
import 'https://esm.sh/preact?dev';
import 'data:text/javascript,export const q = "?";';
import 'fs?raw';
export { b1 as b2 } from './one/b?inline';
console.log(b1, import('./one/b?url'));`,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    baseInfo
  );
  const resolvedInfo = computeResolvedInfo(baseInfo);

  expect(resolvedInfo).toMatchResolvedSpec({
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      exports: [],
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'b1',
          importName: 'b1',
          isTypeImport: false,
          moduleSpecifier: './one/b',
          moduleSpecifierQuery: '?raw',
          resolvedModuleType: 'firstPartyCode',
          resolvedModulePath: FILE_B,
        },
      ],
      barrelImports: [],
      dynamicImports: [
        {
          type: 'dynamicImport',
          moduleSpecifier: './one/b',
          moduleSpecifierQuery: '?url',
          resolvedModuleType: 'firstPartyCode',
          resolvedModulePath: FILE_B,
        },
      ],
      sideEffectImports: [
        {
          type: 'sideEffectImport',
          moduleSpecifier: 'https://esm.sh/preact?dev',
          resolvedModuleType: 'thirdParty',
        },
        {
          type: 'sideEffectImport',
          moduleSpecifier: 'data:text/javascript,export const q = "?";',
          resolvedModuleType: 'thirdParty',
        },
        {
          type: 'sideEffectImport',
          moduleSpecifier: 'fs',
          moduleSpecifierQuery: '?raw',
          resolvedModuleType: 'builtin',
          builtinProvider: 'node',
        },
      ],
      singleReexports: [
        {
          type: 'singleReexport',
          moduleSpecifier: './one/b',
          moduleSpecifierQuery: '?inline',
          importName: 'b1',
          exportName: 'b2',
          isTypeReexport: false,
          isEntryPoint: false,
          isExternallyImported: false,
          resolvedModuleType: 'firstPartyCode',
          resolvedModulePath: FILE_B,
        },
      ],
      barrelReexports: [],
    },
  });
});

it('Resolves an extensionless import when one code file shares a basename with a non-code file', () => {
  // Two files with the same basename, only one of which is code. The code
  // file is a candidate and the other is not, so the resolver picks the code
  // file without calling the specifier ambiguous.
  const SHARED_TS = join(TEST_PACKAGE_DIR, 'sharedName.ts');
  const SHARED_JSON = join(TEST_PACKAGE_DIR, 'sharedName.json');
  const CONSUMER_PATH = join(TEST_PACKAGE_DIR, 'consumer.ts');

  const baseInfo = makeBaseInfo();

  setFileDetails(
    {
      filePath: SHARED_TS,
      fileContents: `export const x = 1;`,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    baseInfo
  );
  baseInfo.files.set(SHARED_JSON, { fileType: 'other' });
  setFileDetails(
    {
      filePath: CONSUMER_PATH,
      fileContents: `import { x } from './sharedName';`,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    baseInfo
  );
  const resolvedInfo = computeResolvedInfo(baseInfo);

  expect(resolvedInfo).toMatchResolvedSpec({
    ...EXPECTED,
    [SHARED_TS]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      exports: [
        {
          type: 'export',
          exportName: 'x',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      ],
      singleImports: [],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
    },
    [SHARED_JSON]: {
      fileType: 'other',
    },
    [CONSUMER_PATH]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      exports: [],
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'x',
          importName: 'x',
          isTypeImport: false,
          moduleSpecifier: './sharedName',
          resolvedModuleType: 'firstPartyCode',
          resolvedModulePath: SHARED_TS,
        },
      ],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
    },
  });
});

// The tests below lay out in-memory files in a folder of their own, resolve a
// single statement against them, and describe the result relative to that
// folder: `x.ts`, `x.js + x.d.ts` for a module and the declaration it reads,
// `unresolved` for first party with no file, or `third party` or `builtin`.
// The package is named `test` unless a test names it, has an entry point for
// each layout file in `entryPoints`, and lists only `dependencies`.
const LAYOUT_DIR = join(TEST_PACKAGE_DIR, 'layout');

function resolveStatement(
  layout: string[],
  statement: string,
  {
    consumer = 'consumer.ts',
    fixedAliases = {},
    wildcardAliases = {},
    dependencies = [],
    packageName,
    entryPoints = {},
    subpathImports,
  }: {
    consumer?: string;
    fixedAliases?: Record<string, string>;
    wildcardAliases?: Record<string, string>;
    dependencies?: string[];
    packageName?: string;
    entryPoints?: Record<string, string>;
    subpathImports?: SubpathImports;
  } = {}
) {
  const baseInfo = makeBaseInfo();
  if (packageName !== undefined) {
    baseInfo.packageName = packageName;
  }
  if (subpathImports !== undefined) {
    baseInfo.subpathImports = subpathImports;
  }
  Object.assign(baseInfo.fixedAliases, fixedAliases);
  Object.assign(baseInfo.wildcardAliases, wildcardAliases);
  baseInfo.availableThirdPartyDependencies.clear();
  baseInfo.availableThirdPartyDependencies.set(TEST_PACKAGE_DIR, dependencies);
  for (const file of layout) {
    setFileDetails(
      {
        filePath: join(LAYOUT_DIR, file),
        fileContents: '',
        getEntryPointSpecifier: () =>
          Object.hasOwn(entryPoints, file) ? entryPoints[file] : undefined,
        isExternallyImportedCheck: () => false,
      },
      baseInfo
    );
  }
  const consumerPath = join(LAYOUT_DIR, consumer);
  setFileDetails(
    {
      filePath: consumerPath,
      fileContents: statement,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    baseInfo
  );

  const fileDetails = computeResolvedInfo(baseInfo).files.get(consumerPath);
  if (fileDetails?.fileType !== 'code') {
    throw new Error('The consumer should be a code file');
  }
  const [entry, ...rest] = [
    ...fileDetails.singleImports,
    ...fileDetails.barrelImports,
    ...fileDetails.dynamicImports,
    ...fileDetails.sideEffectImports,
    ...fileDetails.singleReexports,
    ...fileDetails.barrelReexports,
  ];
  if (rest.length) {
    throw new Error('Each statement should produce exactly one entry');
  }
  if (entry.resolvedModuleType === 'thirdParty') {
    return 'third party';
  }
  if (entry.resolvedModuleType === 'builtin') {
    return `builtin from ${entry.builtinProvider}`;
  }
  if (!entry.resolvedModulePath) {
    return 'unresolved';
  }
  const modulePath = relative(LAYOUT_DIR, entry.resolvedModulePath);
  return entry.resolvedDeclarationPath
    ? `${modulePath} + ${relative(LAYOUT_DIR, entry.resolvedDeclarationPath)}`
    : modulePath;
}

describe('SUBSTITUTE: a name written with a code or declaration extension', () => {
  it.each([
    // Each row's candidates, in order
    [['x.ts'], './x.js', 'x.ts'],
    [['x.tsx'], './x.js', 'x.tsx'],
    [['x.js'], './x.js', 'x.js'],
    [['x.jsx'], './x.js', 'x.jsx'],
    [['x.ts', 'x.tsx'], './x.js', 'x.ts'],
    [['x.tsx', 'x.ts'], './x.jsx', 'x.tsx'],
    [['x.ts'], './x.jsx', 'x.ts'],
    [['x.js'], './x.jsx', 'x.js'],
    [['x.mts'], './x.mjs', 'x.mts'],
    [['x.mjs'], './x.mjs', 'x.mjs'],
    [['x.cts'], './x.cjs', 'x.cts'],
    [['x.cjs'], './x.cjs', 'x.cjs'],
    // A TypeScript sibling wins over the written file
    [['x.js', 'x.ts'], './x.js', 'x.ts'],
    [['x.jsx', 'x.tsx'], './x.jsx', 'x.tsx'],
    [['x.mjs', 'x.mts'], './x.mjs', 'x.mts'],
    [['x.cjs', 'x.cts'], './x.cjs', 'x.cts'],
    // A declaration stands in when there is no implementation
    [['x.d.ts'], './x.js', 'x.d.ts'],
    [['x.d.ts'], './x.jsx', 'x.d.ts'],
    [['x.d.mts'], './x.mjs', 'x.d.mts'],
    [['x.d.cts'], './x.cjs', 'x.d.cts'],
    // Each flavor finds its own source, and the two never compete
    [['dual.mts', 'dual.cts'], './dual.mjs', 'dual.mts'],
    [['dual.mts', 'dual.cts'], './dual.cjs', 'dual.cts'],
    // A TypeScript extension has the same candidates as its JavaScript
    // counterpart, as in tsc
    [['x.ts'], './x.ts', 'x.ts'],
    [['x.tsx'], './x.ts', 'x.tsx'],
    [['x.js'], './x.ts', 'x.js'],
    [['x.jsx'], './x.ts', 'x.jsx'],
    [['x.d.ts'], './x.ts', 'x.d.ts'],
    [['x.ts', 'x.tsx'], './x.ts', 'x.ts'],
    [['x.ts', 'x.tsx'], './x.tsx', 'x.tsx'],
    [['x.ts'], './x.tsx', 'x.ts'],
    [['x.js', 'x.tsx'], './x.ts', 'x.tsx'],
    [['x.mjs'], './x.mts', 'x.mjs'],
    [['x.d.mts'], './x.mts', 'x.d.mts'],
    [['x.cjs'], './x.cts', 'x.cjs'],
    [['x.d.cts'], './x.cts', 'x.d.cts'],
    // So does a declaration extension, which names the module it describes,
    // with an implementation ahead of the declaration
    [['x.ts'], './x.d.ts', 'x.ts'],
    [['x.tsx'], './x.d.ts', 'x.tsx'],
    [['x.ts', 'x.d.ts'], './x.d.ts', 'x.ts'],
    [['x.d.ts'], './x.d.ts', 'x.d.ts'],
    [['x.mts'], './x.d.mts', 'x.mts'],
    [['x.d.mts'], './x.d.mts', 'x.d.mts'],
    [['x.cts'], './x.d.cts', 'x.cts'],
    [['x.d.cts'], './x.d.cts', 'x.d.cts'],
    // A failed substitution falls through to IMPLICIT with the whole name
    [['x.js.ts'], './x.js', 'x.js.ts'],
    [['x.js/index.ts'], './x.js', 'x.js/index.ts'],
  ])('%j: %s resolves to %s', (layout, specifier, expected) => {
    expect(resolveStatement(layout, `import '${specifier}';`)).toBe(expected);
  });
});

describe('EXACT: any other name', () => {
  it.each([
    [['styles.css'], './styles.css', 'styles.css'],
    // A dotted name with no file of that name falls through to IMPLICIT
    [['user.service.ts'], './user.service', 'user.service.ts'],
    [['styles.css.ts'], './styles.css', 'styles.css.ts'],
    [['types.d.ts'], './types.d', 'types.d.ts'],
  ])('%j: %s resolves to %s', (layout, specifier, expected) => {
    expect(resolveStatement(layout, `import '${specifier}';`)).toBe(expected);
  });
});

describe('IMPLICIT: a name with no extension', () => {
  it.each([
    // Competing code files resolve by the extension order
    [['bar.ts', 'bar.tsx'], './bar', 'bar.ts'],
    [['foo.ts', 'foo.js'], './foo', 'foo.ts'],
    [['foo.js', 'foo.mts'], './foo', 'foo.js'],
    [['foo.mjs'], './foo', 'foo.mjs'],
    [['foo.cjs'], './foo', 'foo.cjs'],
    // A declaration alone
    [['types.d.ts'], './types', 'types.d.ts'],
    // TypeScript's candidates, the declaration included, come before the
    // extensions only bundlers try
    [['x.cjs', 'x.d.ts'], './x', 'x.d.ts'],
    [['x.mjs', 'x.d.ts'], './x', 'x.d.ts'],
    [['x.mts', 'x.d.ts'], './x', 'x.d.ts'],
    // The non-code extensions some tool tries without them being written,
    // after every code file and declaration
    [['data.json'], './data', 'data.json'],
    [['styles.css'], './styles', 'styles.css'],
    [['mod.wasm'], './mod', 'mod.wasm'],
    [['addon.node'], './addon', 'addon.node'],
    [['data.json', 'data.css'], './data', 'data.json'],
    [['data.ts', 'data.json'], './data', 'data.ts'],
    // Any other file that shares the stem is never a candidate, so a folder's
    // index wins over it however many there are
    [['icons.svg', 'icons/index.ts'], './icons', 'icons/index.ts'],
    [['icons.svg', 'icons.png', 'icons/index.ts'], './icons', 'icons/index.ts'],
    // A folder's index file, after any file with that name
    [['dir/index.ts'], './dir', 'dir/index.ts'],
    [['foo.ts', 'foo/index.ts'], './foo', 'foo.ts'],
  ])('%j: %s resolves to %s', (layout, specifier, expected) => {
    expect(resolveStatement(layout, `import '${specifier}';`)).toBe(expected);
  });
});

describe('A specifier that names a folder', () => {
  // A trailing `/`, `.` or `..` names the folder's index, even beside a file
  // of the same name, and never falls back to that file
  it.each([
    ['utils/sub/consumer.ts', '..', 'utils/index.ts'],
    ['utils/consumer.ts', '.', 'utils/index.ts'],
    ['consumer.ts', './utils/', 'utils/index.ts'],
    ['consumer.ts', './utils/.', 'utils/index.ts'],
  ])('%s: %s resolves to %s', (consumer, specifier, expected) => {
    expect(
      resolveStatement(
        ['utils.ts', 'utils/index.ts'],
        `import '${specifier}';`,
        {
          consumer,
        }
      )
    ).toBe(expected);
  });

  it('is unresolved when the folder has no index', () => {
    expect(resolveStatement(['utils.ts'], `import './utils/';`)).toBe(
      'unresolved'
    );
  });
});

describe('Names of Object.prototype members', () => {
  it.each([
    [['constructor.ts'], './constructor', 'constructor.ts'],
    [['valueOf.ts'], './valueOf.js', 'valueOf.ts'],
    [['toString.json'], './toString', 'toString.json'],
    [['constructor/index.ts'], './constructor', 'constructor/index.ts'],
    [['x.ts'], './__proto__/x', 'unresolved'],
    [['x.ts'], './hasOwnProperty', 'unresolved'],
  ])('%j: %s resolves to %s', (layout, specifier, expected) => {
    expect(resolveStatement(layout, `import '${specifier}';`)).toBe(expected);
  });

  // A bare specifier is looked up among the fixed aliases, which are a plain
  // object, so it must match only an alias that was configured
  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])(
    '%s is third party with fixed aliases configured',
    (specifier) => {
      expect(
        resolveStatement(['x.ts'], `import '${specifier}';`, {
          fixedAliases: { '@x': join(LAYOUT_DIR, 'x.ts') },
        })
      ).toBe('third party');
    }
  );
});

// As in TypeScript, only `.` and `..`, alone or followed by a separator, are
// relative. Any other name that starts with a dot goes through the aliases, and
// is third party when none claims it, even beside a file it would name as a
// relative path.
describe('A name that starts with a dot', () => {
  it.each<
    [Record<string, string>, Record<string, string>, string[], string, string]
  >([
    [{}, {}, ['.storybook/x.ts'], '.storybook/x', 'third party'],
    [{}, {}, ['.config.ts'], '.config', 'third party'],
    [
      {},
      { '.storybook/': join(LAYOUT_DIR, 'stories') + sep },
      ['stories/x.ts'],
      '.storybook/x',
      'stories/x.ts',
    ],
    [
      { '.config': join(LAYOUT_DIR, 'config.ts') },
      {},
      ['config.ts'],
      '.config',
      'config.ts',
    ],
  ])(
    'with fixed %j and wildcard %j aliases and %j: %s resolves to %s',
    (fixedAliases, wildcardAliases, layout, specifier, expected) => {
      expect(
        resolveStatement(layout, `import '${specifier}';`, {
          fixedAliases,
          wildcardAliases,
        })
      ).toBe(expected);
    }
  );
});

describe('Unresolved', () => {
  it.each([
    // A written JavaScript extension never names a folder's index
    [['dir/index.ts'], './dir.js'],
    // Each flavor only ever names its own module format
    [['x.ts'], './x.mjs'],
    [['x.mts'], './x.js'],
    [['x.mts'], './x.jsx'],
    [['x.mts'], './x.cjs'],
    [['x.cts'], './x.js'],
    [['x.mjs'], './x.js'],
    [['x.cjs'], './x.js'],
    [['x.mts'], './x.ts'],
    [['x.cts'], './x.ts'],
    [['x.ts'], './x.mts'],
    [['x.mts'], './x.d.ts'],
    // A name with an extension never names a file that only shares its stem
    [['x.css'], './x.js'],
    // A name with no extension never names a non-code file outside the list
    [['logo.svg'], './logo'],
    [['logo.svg', 'logo.png'], './logo'],
    // Nor a `.cts` file, which no tool tries without it being written
    [['foo.cts'], './foo'],
    // A path that leaves the package names nothing the package holds
    [[], '../../outside.js'],
  ])('%j: %s', (layout, specifier) => {
    expect(resolveStatement(layout, `import '${specifier}';`)).toBe(
      'unresolved'
    );
  });
});

describe('COMPLEMENT: a JavaScript module with a sibling declaration', () => {
  const PAIRS = [
    ['x.js', 'x.d.ts', './x.js'],
    ['x.jsx', 'x.d.ts', './x.jsx'],
    ['x.mjs', 'x.d.mts', './x.mjs'],
    ['x.cjs', 'x.d.cts', './x.cjs'],
    // The declaration's own spelling names the pair, as does a TypeScript one
    ['x.js', 'x.d.ts', './x.d.ts'],
    ['x.mjs', 'x.d.mts', './x.d.mts'],
    ['x.cjs', 'x.d.cts', './x.d.cts'],
    ['x.js', 'x.d.ts', './x.ts'],
  ];

  describe.each(PAIRS)(
    '%s + %s, written %s',
    (implementation, declaration, written) => {
      const layout = [implementation, declaration];
      const pair = `${implementation} + ${declaration}`;

      it.each([written, './x'])('every statement reads both for %s', (spec) => {
        for (const statement of [
          `import { A } from '${spec}';`,
          `import type { A } from '${spec}';`,
          `import * as A from '${spec}';`,
          `import type * as A from '${spec}';`,
          `void import('${spec}');`,
          `import '${spec}';`,
          `export { A } from '${spec}';`,
          `export type { A } from '${spec}';`,
          `export * from '${spec}';`,
          `export type * from '${spec}';`,
          `export * as A from '${spec}';`,
        ]) {
          expect(resolveStatement(layout, statement)).toBe(pair);
        }
      });

      it('reads both for any import written in a declaration file', () => {
        expect(
          resolveStatement(layout, `import { A } from '${written}';`, {
            consumer: 'consumer.d.ts',
          })
        ).toBe(pair);
      });
    }
  );

  it('never pairs a TypeScript file with a declaration', () => {
    const layout = ['x.ts', 'x.d.ts'];
    expect(resolveStatement(layout, `import type { A } from './x';`)).toBe(
      'x.ts'
    );
    expect(resolveStatement(layout, `import type { A } from './x.js';`)).toBe(
      'x.ts'
    );
    expect(resolveStatement(layout, `import { A } from './x';`)).toBe('x.ts');
    expect(resolveStatement(layout, `import { A } from './x.ts';`)).toBe(
      'x.ts'
    );
    expect(resolveStatement(layout, `import type { A } from './x.d.ts';`)).toBe(
      'x.ts'
    );
  });
});

describe('A declaration beside a JavaScript entry point', () => {
  const DECLARATION = [
    'export declare const a: number;',
    "export { b } from './b.js';",
    "export * from './c.js';",
  ].join('\n');

  // Each file's entry point flags as resolved, and those of its exports and
  // re-exports, given each file's contents, and the files the settings make
  // an entry point or externally imported by their own paths. Phase 1 reads
  // only a file's own path, and phase 2 pairs a declaration with its
  // JavaScript file.
  function resolveEntryPoints(
    files: Record<string, string>,
    {
      entryPoints = {},
      externallyImported = [],
    }: {
      entryPoints?: Record<string, string>;
      externallyImported?: string[];
    }
  ) {
    const baseInfo = makeBaseInfo();
    for (const [file, fileContents] of Object.entries(files)) {
      setFileDetails(
        {
          filePath: join(LAYOUT_DIR, file),
          fileContents,
          getEntryPointSpecifier: () =>
            Object.hasOwn(entryPoints, file) ? entryPoints[file] : undefined,
          isExternallyImportedCheck: () => externallyImported.includes(file),
        },
        baseInfo
      );
    }
    const resolvedInfo = computeResolvedInfo(baseInfo);
    return (file: string) => {
      const fileDetails = resolvedInfo.files.get(join(LAYOUT_DIR, file));
      if (fileDetails?.fileType !== 'code') {
        throw new Error(`${file} should be a code file`);
      }
      return {
        entryPointSpecifier: fileDetails.entryPointSpecifier,
        isExternallyImported: fileDetails.isExternallyImported,
        entries: [
          ...fileDetails.exports,
          ...fileDetails.singleReexports,
          ...fileDetails.barrelReexports,
        ].map(({ isEntryPoint, isExternallyImported }) => ({
          isEntryPoint,
          isExternallyImported,
        })),
      };
    };
  }

  function flags(
    entryPointSpecifier: string | undefined,
    isExternallyImported: boolean,
    entryCount: number
  ) {
    return {
      entryPointSpecifier,
      isExternallyImported,
      entries: Array.from({ length: entryCount }, () => ({
        isEntryPoint: entryPointSpecifier !== undefined,
        isExternallyImported,
      })),
    };
  }

  it.each([
    ['x.js', 'x.d.ts'],
    ['x.jsx', 'x.d.ts'],
    ['x.mjs', 'x.d.mts'],
    ['x.cjs', 'x.d.cts'],
  ])('%s gives %s its entry point', (implementation, declaration) => {
    const resolved = resolveEntryPoints(
      { [implementation]: 'export const a = 1;', [declaration]: DECLARATION },
      { entryPoints: { [implementation]: 'test' } }
    );
    expect(resolved(declaration)).toEqual(flags('test', false, 3));
    expect(resolved(implementation)).toEqual(flags('test', false, 1));
  });

  it('gives it its externally imported flag', () => {
    const resolved = resolveEntryPoints(
      { 'x.js': 'export const a = 1;', 'x.d.ts': DECLARATION },
      { externallyImported: ['x.js'] }
    );
    expect(resolved('x.d.ts')).toEqual(flags(undefined, true, 3));
  });

  it("keeps the declaration's own entry point", () => {
    const resolved = resolveEntryPoints(
      { 'x.js': 'export const a = 1;', 'x.d.ts': DECLARATION },
      { entryPoints: { 'x.js': 'test', 'x.d.ts': 'test/types' } }
    );
    expect(resolved('x.d.ts')).toEqual(flags('test/types', false, 3));
  });

  it.each([
    ['stands alone', { 'x.d.ts': DECLARATION }],
    [
      'sits beside a JavaScript file the parser rejects',
      { 'x.js': 'export const = ;', 'x.d.ts': DECLARATION },
    ],
    [
      'sits beside a TypeScript file, which is no pair',
      { 'x.ts': 'export const a = 1;', 'x.d.ts': DECLARATION },
    ],
  ])('gives nothing to a declaration that %s', (_case, files) => {
    const resolved = resolveEntryPoints(files, {
      entryPoints: { 'x.js': 'test', 'x.ts': 'test' },
      externallyImported: ['x.js', 'x.ts'],
    });
    expect(resolved('x.d.ts')).toEqual(flags(undefined, false, 3));
  });

  // A package whose entry point `test` is x.js, read and edited a file at a
  // time, as the editor path reads them
  function makeEditablePackage() {
    const baseInfo = makeBaseInfo();
    const write = (file: string, fileContents: string) => {
      setFileDetails(
        {
          filePath: join(LAYOUT_DIR, file),
          fileContents,
          getEntryPointSpecifier: () => (file === 'x.js' ? 'test' : undefined),
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    };
    let resolvedInfo: ReturnType<typeof computeResolvedInfo>;
    return {
      write,
      resolve: () => {
        resolvedInfo = computeResolvedInfo(baseInfo);
      },
      edit: (file: string, fileContents: string) => {
        write(file, fileContents);
        updateResolvedInfoForFile(
          join(LAYOUT_DIR, file),
          baseInfo,
          resolvedInfo
        );
      },
      get: (file: string) => {
        const fileDetails = resolvedInfo.files.get(join(LAYOUT_DIR, file));
        if (fileDetails?.fileType !== 'code') {
          throw new Error(`${file} should be a code file`);
        }
        return fileDetails;
      },
    };
  }

  it('keeps the pairing when the declaration alone is resolved again', () => {
    const { write, resolve, edit, get } = makeEditablePackage();
    write('x.js', 'export const a = 1;');
    write('x.d.ts', DECLARATION);
    resolve();

    edit('x.d.ts', `${DECLARATION}\nexport declare const d: number;`);
    const fileDetails = get('x.d.ts');
    expect(fileDetails.entryPointSpecifier).toBe('test');
    expect(fileDetails.exports.map(({ isEntryPoint }) => isEntryPoint)).toEqual(
      [true, true]
    );
  });

  // Both files carry the specifier once resolved, and the declaration is read
  // last, so an index of entry points built from anything but the base info
  // would give the declaration. An edit resolves the importing file alone,
  // through the index the full resolve built
  it("resolves the package's own name to the JavaScript file after an edit of the importing file", () => {
    const { write, resolve, edit, get } = makeEditablePackage();
    write('x.js', 'export const a = 1;');
    write('x.d.ts', DECLARATION);
    write('consumer.ts', `import { a } from 'test';`);
    resolve();
    const expected = {
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: join(LAYOUT_DIR, 'x.js'),
      resolvedDeclarationPath: join(LAYOUT_DIR, 'x.d.ts'),
    };
    expect(get('consumer.ts').singleImports[0]).toMatchObject(expected);

    edit('consumer.ts', `import { a as b } from 'test';`);
    expect(get('consumer.ts').singleImports[0]).toMatchObject({
      importAlias: 'b',
      ...expected,
    });
  });
});

describe('A code file the parser rejects', () => {
  // The first import of the consumer, after each file is read from its contents
  function resolveImport(files: Record<string, string>, statement: string) {
    const baseInfo = makeBaseInfo();
    for (const [file, fileContents] of Object.entries({
      ...files,
      'consumer.ts': statement,
    })) {
      setFileDetails(
        {
          filePath: join(LAYOUT_DIR, file),
          fileContents,
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    }
    const consumer = computeResolvedInfo(baseInfo).files.get(
      join(LAYOUT_DIR, 'consumer.ts')
    );
    if (consumer?.fileType !== 'code') {
      throw new Error('The consumer should be a code file');
    }
    return consumer.singleImports[0];
  }

  // It exists, so an import of it names it and no later candidate, but it has
  // no names to check, like a file that isn't code
  it('is what an import of it resolves to, as a file that is not code', () => {
    const entry = resolveImport(
      { 'x.ts': '+_)(*&^%$%)', 'x/index.ts': '' },
      `import { a } from './x';`
    );
    expect(entry).toMatchObject({
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: join(LAYOUT_DIR, 'x.ts'),
    });
  });

  it('has no types to give the JavaScript file beside it', () => {
    const entry = resolveImport(
      { 'x.js': 'export const a = 1;', 'x.d.ts': '+_)(*&^%$%)' },
      `import { a } from './x.js';`
    );
    expect(entry).toMatchObject({
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: join(LAYOUT_DIR, 'x.js'),
    });
    expect(entry.resolvedDeclarationPath).toBeUndefined();
  });
});

describe('Wildcard aliases', () => {
  // The wildcard is a string substitution, as in TypeScript's `paths`, so the
  // target need not be a folder
  it.each([
    [
      { 'lib-': join(LAYOUT_DIR, 'lib-') },
      ['lib-foo.ts'],
      'lib-foo',
      'lib-foo.ts',
    ],
    [
      { 'lib-': join(LAYOUT_DIR, 'lib-') },
      ['lib-/foo.ts'],
      'lib-foo',
      'unresolved',
    ],
    [{ '~': LAYOUT_DIR + sep }, ['foo.ts'], '~foo', 'foo.ts'],
    [
      { 'icons/': join(LAYOUT_DIR, 'icon-') },
      ['icon-home.ts'],
      'icons/home',
      'icon-home.ts',
    ],
  ])(
    '%j with %j: %s resolves to %s',
    (wildcardAliases, layout, specifier, expected) => {
      expect(
        resolveStatement(layout, `import '${specifier}';`, { wildcardAliases })
      ).toBe(expected);
    }
  );
});

describe('Fixed aliases', () => {
  it('reads the declaration through an alias to a pair', () => {
    const fixedAliases = { '@pair': join(LAYOUT_DIR, 'x.js') };
    const layout = ['x.js', 'x.d.ts'];
    expect(
      resolveStatement(layout, `import { A } from '@pair';`, { fixedAliases })
    ).toBe('x.js + x.d.ts');
  });

  // Settings store an alias as written, so its target resolves the same way
  // an import's path does, against the files analyzed at that moment
  it.each([
    ['x.js', ['x.ts'], 'x.ts'],
    ['x.js', ['x.js', 'x.ts'], 'x.ts'],
    ['types', ['types.d.ts'], 'types.d.ts'],
    ['utils', ['utils.ts', 'utils/index.ts'], 'utils.ts'],
    ['utils', ['utils/index.ts'], 'utils/index.ts'],
    ['data', ['data.json'], 'data.json'],
    // Written with a TypeScript or declaration extension, a target substitutes
    // like an import's path. tsc tries a written target exactly first, so the
    // alias to `x.d.ts` beside `x.ts` is where the two differ.
    ['x.ts', ['x.tsx'], 'x.tsx'],
    ['x.d.ts', ['x.ts'], 'x.ts'],
    ['x.d.ts', ['x.ts', 'x.d.ts'], 'x.ts'],
    ['x.d.ts', ['x.js', 'x.d.ts'], 'x.js + x.d.ts'],
  ])('an alias to %s with %j resolves to %s', (target, layout, expected) => {
    expect(
      resolveStatement(layout, `import '@alias';`, {
        fixedAliases: { '@alias': join(LAYOUT_DIR, target) },
      })
    ).toBe(expected);
  });

  it('resolves an alias to the package root to its index file', () => {
    expect(
      resolveStatement([], `import '@root';`, {
        fixedAliases: { '@root': TEST_PACKAGE_DIR },
      })
    ).toBe(relative(LAYOUT_DIR, FILE_INDEX));
  });
});

describe('A folder named through an alias', () => {
  // As in tsc, an alias names only a folder when the path it substitutes ends
  // in a separator. That comes from the target of an alias without a `*`,
  // never its key, and from the specifier's tail under a `*`, after `.` and
  // `..` are normalized away. Aliases are given here as settings store them.
  const LIB = join(LAYOUT_DIR, 'lib');
  const WILDCARD = { wildcardAliases: { '@w/': LAYOUT_DIR + sep } };
  it.each([
    ['@lib/', { fixedAliases: { '@lib/': LIB + sep } }, 'lib/index.ts'],
    ['@lib', { fixedAliases: { '@lib/': LIB + sep } }, 'third party'],
    ['@slash/', { fixedAliases: { '@slash/': LIB } }, 'lib.ts'],
    ['@lib', { fixedAliases: { '@lib': LIB + sep } }, 'lib/index.ts'],
    ['@w/lib/', WILDCARD, 'lib/index.ts'],
    ['@w/lib', WILDCARD, 'lib.ts'],
    ['@w/lib/x/..', WILDCARD, 'lib.ts'],
    ['@w/lib/x/../', WILDCARD, 'lib/index.ts'],
  ])('%s under %j resolves to %s', (specifier, aliases, expected) => {
    expect(
      resolveStatement(
        ['lib.ts', 'lib/index.ts'],
        `import '${specifier}';`,
        aliases
      )
    ).toBe(expected);
  });
});

describe('Alias selection', () => {
  // An exact alias first, else the wildcard alias with the longest prefix, in
  // any declaration order, as in TypeScript's `paths`
  const SRC = join(LAYOUT_DIR, 'src') + sep;
  const E2E = join(LAYOUT_DIR, 'tests', 'e2e') + sep;
  it.each([
    ['shorter first', { '@/': SRC, '@/tests/': E2E }],
    ['longer first', { '@/tests/': E2E, '@/': SRC }],
  ])(
    'resolves through the longest prefix, %s',
    (_order, wildcardAliases: Record<string, string>) => {
      expect(
        resolveStatement(
          ['tests/e2e/setup/helper.ts', 'src/tests/setup/helper.ts'],
          `import '@/tests/setup/helper';`,
          { wildcardAliases }
        )
      ).toBe('tests/e2e/setup/helper.ts');
    }
  );

  it('never falls back to a shorter prefix', () => {
    expect(
      resolveStatement(
        ['src/tests/setup/helper.ts'],
        `import '@/tests/setup/helper';`,
        { wildcardAliases: { '@/': SRC, '@/tests/': E2E } }
      )
    ).toBe('unresolved');
  });

  // tsc substitutes the `*` only with a non-empty match, so these name no
  // file, and the alias still claims them
  it.each([
    ['@/', { '@/': SRC }],
    ['@c/', { '@/': SRC, '@c/': join(SRC, 'components') + sep }],
  ])(
    '%s leaves nothing for the wildcard and is unresolved',
    (specifier, wildcardAliases: Record<string, string>) => {
      expect(
        resolveStatement(
          ['src/index.ts', 'src/components/index.ts'],
          `import '${specifier}';`,
          { wildcardAliases }
        )
      ).toBe('unresolved');
    }
  );

  it('never falls back from an exact alias with no file to a wildcard', () => {
    expect(
      resolveStatement(['src/x.ts'], `import '@/x';`, {
        wildcardAliases: { '@/': SRC },
        fixedAliases: { '@/x': join(LAYOUT_DIR, 'fixed.ts') },
      })
    ).toBe('unresolved');
  });

  it('prefers an exact alias to a wildcard alias that also matches', () => {
    expect(
      resolveStatement(['fixed.ts', 'src/x.ts'], `import '@/x';`, {
        wildcardAliases: { '@/': SRC },
        fixedAliases: { '@/x': join(LAYOUT_DIR, 'fixed.ts') },
      })
    ).toBe('fixed.ts');
  });
});

describe('An alias with no file behind it', () => {
  // A catch-all alias claims every bare specifier. One with no file behind it
  // gives way to a package listed in package.json, a listed `@types/` package
  // included, and is otherwise first party with no file.
  const CATCH_ALL = { '': join(LAYOUT_DIR, 'src') + sep };
  const DEPENDENCIES = ['listed', '@types/typed-only'];
  it.each([
    [[], 'listed', 'third party'],
    [[], 'listed/sub/path', 'third party'],
    [[], 'typed-only', 'third party'],
    [[], 'unlisted', 'unresolved'],
    [['src/listed.ts'], 'listed', 'src/listed.ts'],
    // A relative specifier never falls through
    [[], './listed', 'unresolved'],
    // A builtin is never claimed by an alias
    [[], 'node:fs', 'builtin from node'],
    [[], 'bun', 'builtin from bun'],
    // A prefix is a builtin only when no alias claims the specifier, so the
    // catch-all alias claims these, and they name no file
    [[], 'astro:content', 'unresolved'],
    // Under the catch-all alias, `@types/typed-only` covers a subpath of
    // `typed-only` too
    [[], 'typed-only/sub', 'third party'],
  ])('%j: %s resolves to %s', (layout, specifier, expected) => {
    expect(
      resolveStatement(layout, `import '${specifier}';`, {
        wildcardAliases: CATCH_ALL,
        dependencies: DEPENDENCIES,
      })
    ).toBe(expected);
  });
});

describe('Builtins', () => {
  // Node's own modules and Bun's `bun`, which no alias can claim, and any
  // specifier with a prefix that no alias claims, since no package name can
  // contain a colon. A URL is third party.
  it.each([
    ['fs', 'builtin from node'],
    ['node:fs', 'builtin from node'],
    // A `node:` module newer than the Node.js running the linter. The name is
    // invented, since Node's list differs between versions.
    ['node:not-yet-a-module', 'builtin from node'],
    ['bun', 'builtin from bun'],
    ['bun:test', 'builtin from bun'],
    ['astro:content', 'builtin from astro'],
    ['virtual:pwa-register', 'builtin from virtual'],
    ['cloudflare:workers', 'builtin from cloudflare'],
    ['https://example.com/mod.js', 'third party'],
    ['http://example.com/mod.js', 'third party'],
    ['file:///abs/mod.js', 'third party'],
    ['data:text/javascript,export default 1', 'third party'],
    // Deno's registry specifiers fall under the prefix rule like any other
    ['npm:react', 'builtin from npm'],
    // Not a prefix: one letter, a `/` before the colon, or a `.` first
    ['c:/mod', 'third party'],
    ['some-pkg/sub:x', 'third party'],
    ['./a:b', 'unresolved'],
    // Node's internal modules are not builtins
    ['_http_agent', 'third party'],
  ])('%s is %s', (specifier, expected) => {
    expect(resolveStatement([], `import '${specifier}';`)).toBe(expected);
  });

  it('lets an alias claim a specifier with a prefix', () => {
    expect(
      resolveStatement(['src/foo.ts'], `import 'virtual:foo';`, {
        fixedAliases: { 'virtual:foo': join(LAYOUT_DIR, 'src', 'foo.ts') },
      })
    ).toBe('src/foo.ts');
  });

  it("never lets an alias claim one of Node's modules or bun", () => {
    expect(
      resolveStatement(['src/bun.ts'], `import 'bun';`, {
        fixedAliases: { bun: join(LAYOUT_DIR, 'src', 'bun.ts') },
      })
    ).toBe('builtin from bun');
  });
});

describe("The package's own name", () => {
  // As Node.js and TypeScript resolve a package's own name through its
  // `exports`, the name and its subpaths reach the entry point files
  const LAYOUT = ['src/index.ts', 'src/feature.ts', 'src/internal.ts'];
  const ENTRY_POINTS = {
    'src/index.ts': 'test',
    'src/feature.ts': 'test/feature',
  };

  it.each([
    ['test', 'src/index.ts'],
    ['test/feature', 'src/feature.ts'],
    // A subpath that no entry point has, such as one `exports` leaves out,
    // names no file
    ['test/internal', 'unresolved'],
    ['test/src/internal.ts', 'unresolved'],
    // A package whose name only starts the same is another package
    ['test-utils', 'third party'],
    ['testing/feature', 'third party'],
  ])('%s resolves to %s', (specifier, expected) => {
    expect(
      resolveStatement(LAYOUT, `import '${specifier}';`, {
        entryPoints: ENTRY_POINTS,
      })
    ).toBe(expected);
  });

  it('names nothing in a package whose name is empty', () => {
    expect(resolveStatement([], `import '/abs/x';`, { packageName: '' })).toBe(
      'third party'
    );
  });

  it('names no file in a package with no entry points', () => {
    expect(resolveStatement(LAYOUT, `import 'test';`)).toBe('unresolved');
  });

  it('resolves a scoped name and its subpaths', () => {
    const options = {
      packageName: '@scope/test',
      entryPoints: {
        'src/index.ts': '@scope/test',
        'src/feature.ts': '@scope/test/feature',
      },
    };
    expect(resolveStatement(LAYOUT, `import '@scope/test';`, options)).toBe(
      'src/index.ts'
    );
    expect(
      resolveStatement(LAYOUT, `import '@scope/test/feature';`, options)
    ).toBe('src/feature.ts');
    expect(
      resolveStatement(LAYOUT, `import '@scope/test-utils';`, options)
    ).toBe('third party');
  });

  it('reads the declaration beside a JavaScript entry point', () => {
    expect(
      resolveStatement(['src/index.js', 'src/index.d.ts'], `import 'test';`, {
        entryPoints: { 'src/index.js': 'test' },
      })
    ).toBe('src/index.js + src/index.d.ts');
  });

  it('gives way to an alias that reaches a file', () => {
    expect(
      resolveStatement([...LAYOUT, 'lib/index.ts'], `import 'test';`, {
        entryPoints: ENTRY_POINTS,
        fixedAliases: { test: join(LAYOUT_DIR, 'lib', 'index.ts') },
      })
    ).toBe('lib/index.ts');
    expect(
      resolveStatement(
        [...LAYOUT, 'lib/feature.ts'],
        `import 'test/feature';`,
        {
          entryPoints: ENTRY_POINTS,
          wildcardAliases: { 'test/': join(LAYOUT_DIR, 'lib') + sep },
        }
      )
    ).toBe('lib/feature.ts');
  });

  // As TypeScript tries the package's own name when a `paths` entry reaches
  // no file, before it looks in node_modules
  it('wins over an alias with no file behind it, and over a listed package', () => {
    expect(
      resolveStatement(LAYOUT, `import 'test';`, {
        entryPoints: ENTRY_POINTS,
        fixedAliases: { test: join(LAYOUT_DIR, 'dist', 'index.js') },
      })
    ).toBe('src/index.ts');
    expect(
      resolveStatement(LAYOUT, `import 'test/feature';`, {
        entryPoints: ENTRY_POINTS,
        wildcardAliases: { '': join(LAYOUT_DIR, 'nowhere') + sep },
        dependencies: ['test'],
      })
    ).toBe('src/feature.ts');
    expect(
      resolveStatement(LAYOUT, `import 'test';`, {
        entryPoints: ENTRY_POINTS,
        dependencies: ['test'],
      })
    ).toBe('src/index.ts');
  });

  it("resolves an edited file's new import of the package", () => {
    const baseInfo = makeBaseInfo();
    for (const [file, specifier] of Object.entries(ENTRY_POINTS)) {
      setFileDetails(
        {
          filePath: join(LAYOUT_DIR, file),
          fileContents: 'export const a = 1;',
          getEntryPointSpecifier: () => specifier,
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    }
    const consumerPath = join(LAYOUT_DIR, 'consumer.ts');
    const consumer = {
      filePath: consumerPath,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    };
    setFileDetails({ ...consumer, fileContents: '' }, baseInfo);
    const resolvedInfo = computeResolvedInfo(baseInfo);

    setFileDetails(
      { ...consumer, fileContents: `import { a } from 'test/feature';` },
      baseInfo
    );
    updateResolvedInfoForFile(consumerPath, baseInfo, resolvedInfo);
    const fileDetails = resolvedInfo.files.get(consumerPath);
    if (fileDetails?.fileType !== 'code') {
      throw new Error('The consumer should be a code file');
    }
    expect(fileDetails.singleImports[0]).toMatchObject({
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: join(LAYOUT_DIR, 'src', 'feature.ts'),
    });
  });
});

describe('SvelteKit modules and package.json imports', () => {
  // `#lib` and `#lib/*`, the entries SvelteKit's `sv` scaffolds
  const SUBPATH_IMPORTS: SubpathImports = {
    exact: {
      '#lib': {
        target: join(LAYOUT_DIR, 'src', 'lib', 'index.js'),
        isConditional: false,
      },
    },
    wildcard: [
      {
        keyPrefix: '#lib/',
        keySuffix: '',
        target: [join(LAYOUT_DIR, 'src', 'lib') + sep, ''],
        isConditional: false,
      },
    ],
  };

  it.each([
    // A name that starts with `$` and that no alias claims is one of
    // SvelteKit's own modules
    ['$app/navigation', 'builtin from sveltekit'],
    ['$app/state', 'builtin from sveltekit'],
    ['$env/static/private', 'builtin from sveltekit'],
    ['$service-worker', 'builtin from sveltekit'],
    // A name that starts with `#` and that no entry claims names nothing
    ['#nowhere', 'unresolved'],
    ['#nowhere/x.js', 'unresolved'],
    // Through `imports`
    ['#lib', 'src/lib/index.ts'],
    ['#lib/x.js', 'src/lib/x.ts'],
    ['#lib/missing.js', 'unresolved'],
  ])('%s is %s', (specifier, expected) => {
    expect(
      resolveStatement(
        ['src/lib/index.ts', 'src/lib/x.ts'],
        `import '${specifier}';`,
        { subpathImports: SUBPATH_IMPORTS }
      )
    ).toBe(expected);
  });

  it('lets an alias claim a name that starts with `$`', () => {
    // As SvelteKit 2's generated `paths` claim `$lib`
    const wildcardAliases = { '$lib/': join(LAYOUT_DIR, 'src', 'lib') + sep };
    expect(
      resolveStatement(['src/lib/x.ts'], `import '$lib/x';`, {
        wildcardAliases,
      })
    ).toBe('src/lib/x.ts');
    expect(
      resolveStatement([], `import '$lib/missing';`, { wildcardAliases })
    ).toBe('unresolved');
  });

  it.each([
    ['fixedAliases', { '#lib/x.js': join(LAYOUT_DIR, 'other', 'x.ts') }, {}],
    ['wildcardAliases', {}, { '#lib/': join(LAYOUT_DIR, 'other') + sep }],
  ])(
    'prefers an alias in %s that reaches a file to an imports entry',
    (_table, fixedAliases, wildcardAliases) => {
      expect(
        resolveStatement(
          ['src/lib/x.ts', 'other/x.ts'],
          `import '#lib/x.js';`,
          { fixedAliases, wildcardAliases, subpathImports: SUBPATH_IMPORTS }
        )
      ).toBe('other/x.ts');
    }
  );

  it('gives way from an alias that reaches no file to an imports entry', () => {
    // A catch-all alias, as `"*": ["./src/*"]` in `paths`
    expect(
      resolveStatement(['src/lib/x.ts'], `import '#lib/x.js';`, {
        wildcardAliases: { '': join(LAYOUT_DIR, 'src') + sep },
        subpathImports: SUBPATH_IMPORTS,
      })
    ).toBe('src/lib/x.ts');
  });

  it('reads no imports entry for a file under a package.json of its own', () => {
    const baseInfo = makeBaseInfo();
    baseInfo.subpathImports = SUBPATH_IMPORTS;
    // The package's own package.json, as resolveStatement lists it, and one
    // in `scripts`
    baseInfo.availableThirdPartyDependencies.clear();
    baseInfo.availableThirdPartyDependencies.set(TEST_PACKAGE_DIR, []);
    baseInfo.availableThirdPartyDependencies.set(
      join(LAYOUT_DIR, 'scripts'),
      []
    );
    for (const [file, fileContents] of [
      ['src/lib/x.ts', ''],
      ['src/a.ts', `import '#lib/x.js';`],
      ['scripts/a.ts', `import '#lib/x.js';`],
    ]) {
      setFileDetails(
        {
          filePath: join(LAYOUT_DIR, file),
          fileContents,
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        },
        baseInfo
      );
    }
    const resolvedInfo = computeResolvedInfo(baseInfo);
    const getResolvedPath = (file: string) => {
      const fileDetails = resolvedInfo.files.get(join(LAYOUT_DIR, file));
      if (fileDetails?.fileType !== 'code') {
        throw new Error(`${file} should be a code file`);
      }
      return fileDetails.sideEffectImports[0];
    };
    expect(getResolvedPath('src/a.ts')).toMatchObject({
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath: join(LAYOUT_DIR, 'src', 'lib', 'x.ts'),
    });
    expect(getResolvedPath('scripts/a.ts')).toMatchObject({
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    });
  });
});
