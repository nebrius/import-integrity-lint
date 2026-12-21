import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  setFileDetails,
  type StrippedBaseFileDetails,
} from '../../../../__test__/util.js';
import {
  computeBaseInfo,
  computeFileDetails,
  getFileChange,
} from '../../../computeBaseInfo.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_B = join(TEST_PACKAGE_DIR, 'b.ts');
const FILE_C = join(TEST_PACKAGE_DIR, 'c.ts');
const FILE_D = join(TEST_PACKAGE_DIR, 'd.ts');
const FILE_E = join(TEST_PACKAGE_DIR, 'e.json');
const FILE_E_TS = join(TEST_PACKAGE_DIR, 'e.ts');

const EXPECTED_FILE_A: StrippedBaseFileDetails = {
  fileType: 'code',
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'Foo',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: true,
    },
    {
      type: 'export',
      exportName: 'Bar',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: true,
    },
    {
      type: 'export',
      exportName: 'a1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a2',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a3',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a4',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a5',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a6',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'A7',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a8',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a9',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a10_1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a10_2alias',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a10_rest',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a11_1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a11_2',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a11_rest',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a twelve',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a13',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a14',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a15alias',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a16alias',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'default',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a18_1',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a18_2',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'a18_3',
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

const EXPECTED_FILE_B: StrippedBaseFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'default',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  fileType: 'code',
  singleImports: [
    {
      type: 'singleImport',
      importAlias: 'defaultExport1',
      importName: 'default',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'a1',
      importName: 'a1',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'a1Alias',
      importName: 'a1',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'defaultAlias',
      importName: 'default',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'stringAlias',
      importName: 'a twelve',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'defaultExport2',
      importName: 'default',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'a1WithDefault',
      importName: 'a1',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'defaultExport3',
      importName: 'default',
      isTypeImport: false,
      moduleSpecifier: './a',
    },
    {
      type: 'singleImport',
      importAlias: 'e1',
      importName: 'e1',
      isTypeImport: false,
      moduleSpecifier: './e',
    },
  ],
  barrelImports: [
    {
      type: 'barrelImport',
      isTypeImport: false,
      importAlias: 'barrel1',
      moduleSpecifier: './a',
    },
    {
      type: 'barrelImport',
      isTypeImport: false,
      importAlias: 'barrel2',
      moduleSpecifier: './a',
    },
  ],
  dynamicImports: [
    {
      type: 'dynamicImport',
      moduleSpecifier: './a.js',
    },
  ],
  sideEffectImports: [
    {
      type: 'sideEffectImport',
      moduleSpecifier: './a',
    },
  ],
  singleReexports: [],
  barrelReexports: [],
};

const EXPECTED_FILE_C: StrippedBaseFileDetails = {
  fileType: 'code',
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'default',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: false,
    },
  ],
  singleImports: [],
  barrelImports: [],
  dynamicImports: [],
  sideEffectImports: [],
  singleReexports: [
    {
      type: 'singleReexport',
      exportName: 'a1',
      importName: 'a1',
      isTypeReexport: false,
      moduleSpecifier: './a',
      isEntryPoint: false,
      isExternallyImported: false,
    },
    {
      type: 'singleReexport',
      exportName: 'c1',
      importName: 'default',
      isTypeReexport: false,
      moduleSpecifier: './a',
      isEntryPoint: false,
      isExternallyImported: false,
    },
    {
      type: 'singleReexport',
      exportName: 'c2',
      importName: 'a1',
      isTypeReexport: false,
      moduleSpecifier: './a',
      isEntryPoint: false,
      isExternallyImported: false,
    },
    {
      type: 'singleReexport',
      exportName: 'Foo',
      importName: 'Foo',
      isTypeReexport: true,
      moduleSpecifier: './a',
      isEntryPoint: false,
      isExternallyImported: false,
    },
  ],
  barrelReexports: [
    {
      type: 'barrelReexport',
      isTypeReexport: false,
      exportName: undefined,
      moduleSpecifier: './a',
      isEntryPoint: false,
      isExternallyImported: false,
    },
    {
      type: 'barrelReexport',
      isTypeReexport: false,
      exportName: 'c',
      moduleSpecifier: './a',
      isEntryPoint: false,
      isExternallyImported: false,
    },
  ],
};

const EXPECTED_FILE_D: StrippedBaseFileDetails = {
  entryPointSpecifier: undefined,
  isExternallyImported: false,
  exports: [
    {
      type: 'export',
      exportName: 'default',
      isEntryPoint: false,
      isExternallyImported: false,
      isTypeExport: true,
    },
    {
      type: 'export',
      exportName: 'MyNamespace',
      isEntryPoint: false,
      isExternallyImported: false,

      // Namespaces are like enums, and so are actually runtime things
      isTypeExport: false,
    },
    {
      type: 'export',
      exportName: 'd',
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

const EXPECTED_FILE_E: StrippedBaseFileDetails = {
  fileType: 'other',
};

// e.ts has a syntax error, so it is recorded with no imports or exports
const EXPECTED_FILE_E_TS: StrippedBaseFileDetails = {
  fileType: 'unparseable',
};

const EXPECTED = {
  [FILE_A]: EXPECTED_FILE_A,
  [FILE_B]: EXPECTED_FILE_B,
  [FILE_C]: EXPECTED_FILE_C,
  [FILE_D]: EXPECTED_FILE_D,
  [FILE_E]: EXPECTED_FILE_E,
  [FILE_E_TS]: EXPECTED_FILE_E_TS,
};

it('Computes base info', () => {
  const info = computeBaseInfo({
    packageRootDir: TEST_PACKAGE_DIR,
    packageName: 'test',
    wildcardAliases: {},
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {},
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });
  expect(info).toMatchBaseSpec(EXPECTED);
});

const NEW_FILE_PATH = join(TEST_PACKAGE_DIR, 'newFile.ts');
// The dynamic import has a non-literal specifier: it can't be resolved, but
// every import statement still gets an entry.
const NEW_FILE_CONTENTS_ADD = `import { a1 } from './a';
const target = './a';
void import(target);`;
const NEW_FILE_CONTENTS_MODIFY = `import { a2 } from './a';
import { a1 } from './a';
export { a1 } from './a';
export const newFile1 = 10;`;
const NEW_FILE_CONTENTS_MODIFY_2 = `import { a1 } from './a';
import { a2 } from './a';
export { a1 } from './a';
export const newFile1 = 10;`;

it('Adds, modifies, and deletes a new file', () => {
  const info = computeBaseInfo({
    packageRootDir: TEST_PACKAGE_DIR,
    packageName: 'test',
    wildcardAliases: {},
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {},
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });

  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents: NEW_FILE_CONTENTS_ADD,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    info
  );
  expect(info).toMatchBaseSpec({
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      fileType: 'code',
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'a1',
          importName: 'a1',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
      ],
      barrelImports: [],
      dynamicImports: [
        {
          type: 'dynamicImport',
          moduleSpecifier: undefined,
        },
      ],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
      exports: [],
    },
  });

  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents: NEW_FILE_CONTENTS_MODIFY,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    info
  );
  expect(info).toMatchBaseSpec({
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      fileType: 'code',
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'a2',
          importName: 'a2',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
        {
          type: 'singleImport',
          importAlias: 'a1',
          importName: 'a1',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
      ],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [
        {
          type: 'singleReexport',
          exportName: 'a1',
          importName: 'a1',
          isTypeReexport: false,
          moduleSpecifier: './a',
          isEntryPoint: false,
          isExternallyImported: false,
        },
      ],
      barrelReexports: [],
      exports: [
        {
          type: 'export',
          exportName: 'newFile1',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      ],
    },
  });
  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents: NEW_FILE_CONTENTS_MODIFY_2,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    info
  );
  expect(info).toMatchBaseSpec({
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      fileType: 'code',
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'a1',
          importName: 'a1',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
        {
          type: 'singleImport',
          importAlias: 'a2',
          importName: 'a2',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
      ],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [
        {
          type: 'singleReexport',
          exportName: 'a1',
          importName: 'a1',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeReexport: false,
          moduleSpecifier: './a',
        },
      ],
      barrelReexports: [],
      exports: [
        {
          type: 'export',
          exportName: 'newFile1',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      ],
    },
  });

  info.files.delete(NEW_FILE_PATH);
  expect(info).toMatchBaseSpec(EXPECTED);
});

// Parse one file's contents beside the fixture
function parseNewFile(fileContents: string) {
  const info = computeBaseInfo({
    packageRootDir: TEST_PACKAGE_DIR,
    packageName: 'test',
    wildcardAliases: {},
    subpathImports: { exact: {}, wildcard: [] },
    fixedAliases: {},
    ignorePatterns: [],
    ignoreOverridePatterns: [],
    defaultIgnoreOverrides: [],
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });
  setFileDetails(
    {
      filePath: NEW_FILE_PATH,
      fileContents,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    },
    info
  );
  return info;
}

// The fixture as expected, with the parsed file's details added
function withNewFile(
  details: Omit<
    Extract<StrippedBaseFileDetails, { fileType: 'code' }>,
    'fileType' | 'entryPointSpecifier' | 'isExternallyImported'
  >
): Record<string, StrippedBaseFileDetails> {
  return {
    ...EXPECTED,
    [NEW_FILE_PATH]: {
      fileType: 'code',
      entryPointSpecifier: undefined,
      isExternallyImported: false,
      ...details,
    },
  };
}

const EXPORTED_IMPORTS = `import d from './a';
import { a as b } from './a';
import * as ns from './a';
import type { T } from './a';
export { d, b as c, ns };
export type { T };`;

// An export of an imported name names no module. The import is recorded on its
// own, and the export is an export of this file
it('Records an exported import as an import and an export of this file', () => {
  expect(parseNewFile(EXPORTED_IMPORTS)).toMatchBaseSpec(
    withNewFile({
      singleImports: [
        {
          type: 'singleImport',
          importAlias: 'd',
          importName: 'default',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
        {
          type: 'singleImport',
          importAlias: 'b',
          importName: 'a',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
        {
          type: 'singleImport',
          importAlias: 'T',
          importName: 'T',
          isTypeImport: true,
          moduleSpecifier: './a',
        },
      ],
      barrelImports: [
        {
          type: 'barrelImport',
          importAlias: 'ns',
          isTypeImport: false,
          moduleSpecifier: './a',
        },
      ],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
      exports: [
        {
          type: 'export',
          exportName: 'd',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
          indirectExportOfAlias: 'd',
        },
        {
          type: 'export',
          exportName: 'c',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
          indirectExportOfAlias: 'b',
        },
        {
          type: 'export',
          exportName: 'ns',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
          indirectExportOfAlias: 'ns',
        },
        {
          type: 'export',
          exportName: 'T',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: true,
          indirectExportOfAlias: 'T',
        },
      ],
    })
  );
});

// The parser gives an export of an imported name the import's module and
// imported name, so only the export's own specifier says which alias it is
it('Records which alias each export of one imported name exports', () => {
  const details = computeFileDetails({
    filePath: NEW_FILE_PATH,
    fileContents: `import { z as a, z as b } from './a';\nexport { b as first, a as second };\n`,
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });
  if (details.fileType !== 'code') {
    throw new Error('Expected code');
  }
  expect(
    details.exports.map(({ exportName, indirectExportOfAlias }) => [
      exportName,
      indirectExportOfAlias,
    ])
  ).toEqual([
    ['first', 'b'],
    ['second', 'a'],
  ]);
});

it.each([
  // The way to pass on an imported name as the default export, where
  // `export default d` is a plain export
  [
    'an imported name exported as the default',
    `import d from './a';\nexport { d as default };\n`,
    [['default', 'd']],
  ],
  // A specifier is linked to the import whatever else the name is, here a
  // local value too, since the file's local declarations aren't tracked
  [
    'a name that is both an imported type and a local value',
    `import type { Button } from './types';\nfunction Button(props: Button) {}\nexport { Button };\n`,
    [['Button', 'Button']],
  ],
])('Records the alias for %s', (_description, fileContents, expected) => {
  const details = computeFileDetails({
    filePath: NEW_FILE_PATH,
    fileContents,
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });
  if (details.fileType !== 'code') {
    throw new Error('Expected code');
  }
  expect(
    details.exports.map(({ exportName, indirectExportOfAlias }) => [
      exportName,
      indirectExportOfAlias,
    ])
  ).toEqual(expected);
});

it.each([
  [
    'a default export of an imported name',
    `import d from './a';\nexport default d;\n`,
  ],
  ['an export of a declaration', `export const x = 1;\n`],
  ['a re-export', `export { x } from './a';\n`],
  [
    'an export of a source phase import, which is recorded as a side effect import',
    `import source m from './m.wasm';\nexport { m };\n`,
  ],
  [
    'an export of a declaration whose name is also imported, which is no valid module',
    `import { foo } from './a';\nexport const foo = 1;\n`,
  ],
  [
    'a default export of a function whose name is also an imported type',
    `import type { Button } from './types';\nexport default function Button(props: Button) {}\n`,
  ],
  [
    'a default export of a class whose name is also an imported type',
    `import type { Button } from './types';\nexport default class Button {}\n`,
  ],
])('Records no alias for %s', (_description, fileContents) => {
  const details = computeFileDetails({
    filePath: NEW_FILE_PATH,
    fileContents,
    getEntryPointSpecifier: () => undefined,
    isExternallyImportedCheck: () => false,
  });
  if (details.fileType !== 'code') {
    throw new Error('Expected code');
  }
  const entries = [...details.exports, ...details.singleReexports];
  expect(entries.length).toBeGreaterThan(0);
  for (const entry of entries) {
    expect(entry).not.toHaveProperty('indirectExportOfAlias');
  }
});

// Each export carries its own export statement, and its specifier there, so
// nothing about it points into the import statements
it('Gives an exported import the range of its export statement', () => {
  const info = parseNewFile(EXPORTED_IMPORTS);
  const fileDetails = info.files.get(NEW_FILE_PATH);
  if (fileDetails?.fileType !== 'code') {
    throw new Error('The new file should be a code file');
  }
  expect(
    fileDetails.exports.map(({ statementNodeRange, symbolNodeRange }) => [
      EXPORTED_IMPORTS.slice(...statementNodeRange),
      EXPORTED_IMPORTS.slice(...symbolNodeRange),
    ])
  ).toEqual([
    ['export { d, b as c, ns };', 'd'],
    ['export { d, b as c, ns };', 'b as c'],
    ['export { d, b as c, ns };', 'ns'],
    ['export type { T };', 'T'],
  ]);
});

const NAMED_ENTRIES = `import d, { a, b as c, 'x y' as s } from './m';
import * as ns from './m';
export const e = 1,
  f = 2;
export function g() {}
export type T = string;
const h = 1;
export { h as i };
export default class K {}
export { j, k as l } from './m';
export * from './m';
export * as m from './m';
`;

// A symbol range covers the names an entry writes, so a message that names
// either side of an `as` points at it. An `export *` with no name writes none.
it('Gives each import and export the range of the names it writes', () => {
  const info = parseNewFile(NAMED_ENTRIES);
  const fileDetails = info.files.get(NEW_FILE_PATH);
  if (fileDetails?.fileType !== 'code') {
    throw new Error('The new file should be a code file');
  }
  const symbolTexts = (
    entries: { symbolNodeRange?: [number, number] | undefined }[]
  ) =>
    entries.map(
      ({ symbolNodeRange }) =>
        symbolNodeRange && NAMED_ENTRIES.slice(...symbolNodeRange)
    );
  expect({
    singleImports: symbolTexts(fileDetails.singleImports),
    barrelImports: symbolTexts(fileDetails.barrelImports),
    exports: symbolTexts(fileDetails.exports),
    singleReexports: symbolTexts(fileDetails.singleReexports),
    barrelReexports: symbolTexts(fileDetails.barrelReexports),
  }).toEqual({
    singleImports: ['d', 'a', 'b as c', "'x y' as s"],
    barrelImports: ['ns'],
    exports: ['e', 'f', 'g', 'T', 'h as i', 'default class K'],
    singleReexports: ['j', 'k as l'],
    barrelReexports: [undefined, 'm'],
  });
});

const EVERY_KIND = `import d, { a as b } from './m?raw';
import * as ns from './m';
import './side';
const x = await import('./dyn');
const y = await import(name);
export { e, f as g } from './r';
export * from './s';
export * as t from './s';
export * as '' from './s';
export const k = 1;
`;

// Each kind of entry carries the ranges it has something to point at: every
// one its statement, every one that names a module its specifier as written,
// and every one that writes a name its symbol
it('Gives each kind of entry its statement, module specifier and symbol ranges', () => {
  const info = parseNewFile(EVERY_KIND);
  const fileDetails = info.files.get(NEW_FILE_PATH);
  if (fileDetails?.fileType !== 'code') {
    throw new Error('The new file should be a code file');
  }
  const rangeTexts = (
    entries: {
      statementNodeRange: [number, number];
      moduleSpecifierNodeRange?: [number, number];
      symbolNodeRange?: [number, number] | undefined;
    }[]
  ) =>
    entries.map((entry) => ({
      statement: EVERY_KIND.slice(...entry.statementNodeRange),
      moduleSpecifier:
        entry.moduleSpecifierNodeRange &&
        EVERY_KIND.slice(...entry.moduleSpecifierNodeRange),
      symbol:
        entry.symbolNodeRange && EVERY_KIND.slice(...entry.symbolNodeRange),
    }));
  const IMPORT = "import d, { a as b } from './m?raw';";
  const REEXPORT = "export { e, f as g } from './r';";
  expect({
    singleImports: rangeTexts(fileDetails.singleImports),
    barrelImports: rangeTexts(fileDetails.barrelImports),
    sideEffectImports: rangeTexts(fileDetails.sideEffectImports),
    dynamicImports: rangeTexts(fileDetails.dynamicImports),
    singleReexports: rangeTexts(fileDetails.singleReexports),
    barrelReexports: rangeTexts(fileDetails.barrelReexports),
    exports: rangeTexts(fileDetails.exports),
  }).toEqual({
    singleImports: [
      { statement: IMPORT, moduleSpecifier: "'./m?raw'", symbol: 'd' },
      { statement: IMPORT, moduleSpecifier: "'./m?raw'", symbol: 'a as b' },
    ],
    barrelImports: [
      {
        statement: "import * as ns from './m';",
        moduleSpecifier: "'./m'",
        symbol: 'ns',
      },
    ],
    sideEffectImports: [
      {
        statement: "import './side';",
        moduleSpecifier: "'./side'",
        symbol: undefined,
      },
    ],
    // A specifier that isn't a string still has a range, of its expression
    dynamicImports: [
      {
        statement: "import('./dyn')",
        moduleSpecifier: "'./dyn'",
        symbol: undefined,
      },
      { statement: 'import(name)', moduleSpecifier: 'name', symbol: undefined },
    ],
    singleReexports: [
      { statement: REEXPORT, moduleSpecifier: "'./r'", symbol: 'e' },
      { statement: REEXPORT, moduleSpecifier: "'./r'", symbol: 'f as g' },
    ],
    barrelReexports: [
      {
        statement: "export * from './s';",
        moduleSpecifier: "'./s'",
        symbol: undefined,
      },
      {
        statement: "export * as t from './s';",
        moduleSpecifier: "'./s'",
        symbol: 't',
      },
      // An empty string is a name, and is written
      {
        statement: "export * as '' from './s';",
        moduleSpecifier: "'./s'",
        symbol: "''",
      },
    ],
    exports: [
      {
        statement: 'export const k = 1;',
        moduleSpecifier: undefined,
        symbol: 'k',
      },
    ],
  });
});

// A default export with no name writes only `default`, and a file has one
// default export, so each case is a file of its own
it.each(['export default function () {}\n', 'export default [1];\n'])(
  'Gives the unnamed default export in %j the range of `default`',
  (source) => {
    const info = parseNewFile(source);
    const fileDetails = info.files.get(NEW_FILE_PATH);
    if (fileDetails?.fileType !== 'code') {
      throw new Error('The new file should be a code file');
    }
    expect(
      fileDetails.exports.map(({ symbolNodeRange }) =>
        source.slice(...symbolNodeRange)
      )
    ).toEqual(['default']);
  }
);

// A source phase import binds the module's compiled source and none of its
// exports, so it is a side effect import, and exporting its binding exports a
// value of this file
it('Records a source phase import as a side effect import', () => {
  expect(
    parseNewFile(`import source m from './m.wasm';\nexport { m };`)
  ).toMatchBaseSpec(
    withNewFile({
      singleImports: [],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [
        {
          type: 'sideEffectImport',
          moduleSpecifier: './m.wasm',
        },
      ],
      singleReexports: [],
      barrelReexports: [],
      exports: [
        {
          type: 'export',
          exportName: 'm',
          isEntryPoint: false,
          isExternallyImported: false,
          isTypeExport: false,
        },
      ],
    })
  );
});

// Every JavaScript extension parses as JSX, and a TypeScript extension keeps
// its own language, so `<T>value` in a `.ts` file is a type assertion and not
// JSX. As in tsc, `.mts` and `.cts` reject both.
describe('Language of each extension', () => {
  function fileTypeOf(extension: string, fileContents: string) {
    return computeFileDetails({
      filePath: join(TEST_PACKAGE_DIR, `newFile${extension}`),
      fileContents,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    }).fileType;
  }

  it.each(['.js', '.jsx', '.mjs', '.cjs', '.tsx'])(
    'Parses JSX in a %s file',
    (extension) => {
      expect(
        fileTypeOf(extension, `export const A = () => <div>{1}</div>;`)
      ).toBe('code');
    }
  );

  it('Parses a type assertion in a .ts file', () => {
    expect(fileTypeOf('.ts', `export const a = <number>b;`)).toBe('code');
  });
});

describe('Exports of one name', () => {
  // Each export of a file, by its name, its kind, and the text of its
  // statement and symbol
  function exportsOf(fileContents: string) {
    const details = computeFileDetails({
      filePath: NEW_FILE_PATH,
      fileContents,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    });
    if (details.fileType !== 'code') {
      throw new Error('Expected code');
    }
    return details.exports.map((entry) => ({
      exportName: entry.exportName,
      isTypeExport: entry.isTypeExport,
      statement: fileContents.slice(...entry.statementNodeRange),
      symbol: fileContents.slice(...entry.symbolNodeRange),
    }));
  }

  it.each([
    [
      'a value and then a type',
      `export const User = { name: '' };\nexport type User = typeof User;\n`,
      [
        {
          exportName: 'User',
          isTypeExport: false,
          statement: `export const User = { name: '' };`,
          symbol: 'User',
        },
        {
          exportName: 'User',
          isTypeExport: true,
          statement: 'export type User = typeof User;',
          symbol: 'User',
        },
      ],
    ],
    [
      'a type and then a value',
      `export type User = typeof User;\nexport const User = { name: '' };\n`,
      [
        {
          exportName: 'User',
          isTypeExport: true,
          statement: 'export type User = typeof User;',
          symbol: 'User',
        },
        {
          exportName: 'User',
          isTypeExport: false,
          statement: `export const User = { name: '' };`,
          symbol: 'User',
        },
      ],
    ],
    [
      'a class and an interface',
      `export class Widget {}\nexport interface Widget { extra: string }\n`,
      [
        {
          exportName: 'Widget',
          isTypeExport: false,
          statement: 'export class Widget {}',
          symbol: 'Widget',
        },
        {
          exportName: 'Widget',
          isTypeExport: true,
          statement: 'export interface Widget { extra: string }',
          symbol: 'Widget',
        },
      ],
    ],
  ])(
    'Records %s of one name as an export of each kind',
    (_d, code, expected) => {
      expect(exportsOf(code)).toEqual(expected);
    }
  );

  it.each([
    [
      "a named function's overloads",
      `export function f(a: string): void;\nexport function f(a: unknown) {}\n`,
      {
        exportName: 'f',
        isTypeExport: false,
        statement: 'export function f(a: unknown) {}',
        symbol: 'f',
      },
    ],
    [
      'two interfaces',
      `export interface I { a: string }\nexport interface I { b: string }\n`,
      {
        exportName: 'I',
        isTypeExport: true,
        statement: 'export interface I { b: string }',
        symbol: 'I',
      },
    ],
    [
      "a declared function's overloads",
      `export declare function g(a: string): void;\nexport declare function g(a: number): void;\n`,
      {
        exportName: 'g',
        isTypeExport: true,
        statement: 'export declare function g(a: number): void;',
        symbol: 'g',
      },
    ],
  ])('Records %s as one export, the last', (_d, code, expected) => {
    expect(exportsOf(code)).toEqual([expected]);
  });

  // The parser flags a default export's overload signature as a type, though
  // it flags a named one as a value, so the last signature is kept as a type
  // export beside the implementation. This states the design, and is marked
  // as failing until the parser's bug is fixed:
  // https://github.com/oxc-project/oxc/issues/31574
  it.fails(
    "Records a default export's overloads as one export, the implementation",
    () => {
      expect(
        exportsOf(
          `export default function h(a: string): void;\nexport default function h(a: unknown) {}\n`
        ).map(({ exportName, isTypeExport, statement }) => ({
          exportName,
          isTypeExport,
          statement,
        }))
      ).toEqual([
        {
          exportName: 'default',
          isTypeExport: false,
          statement: 'export default function h(a: unknown) {}',
        },
      ]);
    }
  );

  // The parser matches an export to an import by local name, and marks the
  // export a type when the import is one, a declaration included. Kept as the
  // parser gives it, which the rule READMEs list among their limitations.
  it.each([
    [
      'a default export of a function',
      `import type { Button } from './types';\nexport default function Button(props: Button) {}\n`,
    ],
    [
      'an export of a function',
      `import type { Config } from './types';\nexport function Config() {}\n`,
    ],
  ])(
    'Flags %s that shares its name with a type import as a type',
    (_d, code) => {
      expect(exportsOf(code).map((entry) => entry.isTypeExport)).toEqual([
        true,
      ]);
    }
  );
});

describe('getFileChange', () => {
  function read(fileContents: string) {
    return computeFileDetails({
      filePath: NEW_FILE_PATH,
      fileContents,
      getEntryPointSpecifier: () => undefined,
      isExternallyImportedCheck: () => false,
    });
  }
  const CODE = read(`import { a1 } from './a';`);
  const UNPARSEABLE = read('+_)(*&^%$%)');
  const OTHER = { fileType: 'other' } as const;

  // Each answer names the outermost property of the entry that differs: its
  // type, then its statements, then their ranges
  it.each([
    {
      name: 'a first entry for code',
      previous: undefined,
      updated: CODE,
      expected: 'fileType',
    },
    {
      name: 'a first entry for unparseable code',
      previous: undefined,
      updated: UNPARSEABLE,
      expected: 'fileType',
    },
    {
      name: 'a first entry for a file that is not code',
      previous: undefined,
      updated: OTHER,
      expected: 'fileType',
    },
    {
      name: 'unparseable code that now parses',
      previous: UNPARSEABLE,
      updated: CODE,
      expected: 'fileType',
    },
    {
      name: 'parsed code that no longer parses',
      previous: CODE,
      updated: UNPARSEABLE,
      expected: 'nothing',
    },
    {
      name: 'unparseable code that still fails',
      previous: UNPARSEABLE,
      updated: read('+_)('),
      expected: 'nothing',
    },
    {
      name: 'a file that is not code',
      previous: OTHER,
      updated: OTHER,
      expected: 'nothing',
    },
    {
      name: 'a changed import',
      previous: CODE,
      updated: read(`import { a2 } from './a';`),
      expected: 'statements',
    },
    {
      name: 'an added export',
      previous: CODE,
      updated: read(`import { a1 } from './a';\nexport const x = 1;`),
      expected: 'statements',
    },
    {
      name: 'an export of a local that becomes an export of an import',
      previous: read(`import { foo } from './a';\nexport const bar = foo;`),
      updated: read(`import { foo } from './a';\nexport { foo as bar };`),
      expected: 'statements',
    },
    {
      name: 'an export of an import that becomes an export of a local',
      previous: read(`import { foo } from './a';\nexport { foo as bar };`),
      updated: read(`import { foo } from './a';\nexport const bar = foo;`),
      expected: 'statements',
    },
    {
      name: 'an import that gains a query hint',
      previous: CODE,
      updated: read(`import { a1 } from './a?raw';`),
      expected: 'statements',
    },
    {
      name: 'the same import, moved',
      previous: CODE,
      updated: read(`\n\nimport { a1 } from './a';`),
      expected: 'ranges',
    },
    {
      name: 'the same contents',
      previous: CODE,
      updated: read(`import { a1 } from './a';`),
      expected: 'ranges',
    },
  ] as const)('$name: $expected', ({ previous, updated, expected }) => {
    expect(getFileChange(previous, updated)).toBe(expected);
  });
});
