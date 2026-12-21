import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';
import { beforeEach } from 'vitest';

import { _testOnlyResetPackageInfo } from '../../../module/module.js';
import { _testOnlyResetAllSettings } from '../../../settings/settings.js';
import { getRelativePathFromRoot } from '../../../util/files.js';
import { noEntryPointImports } from '../rule.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_B = join(TEST_PACKAGE_DIR, 'b.ts');
const FILE_C = join(TEST_PACKAGE_DIR, 'c.ts');
const FILE_E = join(TEST_PACKAGE_DIR, 'e.ts');
// barrel.ts re-exports `a` from a.ts
const FILE_BARREL = join(TEST_PACKAGE_DIR, 'barrel.ts');
const FILE_B_CONTENTS = readFileSync(FILE_B, 'utf-8');
const FILE_C_CONTENTS = readFileSync(FILE_C, 'utf-8');
const FILE_E_CONTENTS = readFileSync(FILE_E, 'utf-8');

// api.js is an entry point with a sibling declaration, api.d.ts. Each of these
// files takes a type that exists only in the declaration: the first two from
// api.js, and the third through type-reexport.ts, which re-exports it.
const API_ENTRY_POINT_SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    mode: 'fix',
    entryPointFiles: { '.': './api.js' },
  },
};
function readFixture(file: string) {
  const filename = join(TEST_PACKAGE_DIR, file);
  return { filename, code: readFileSync(filename, 'utf-8') };
}
const TYPE_CONSUMERS = [
  'type-consumer.ts',
  'type-namespace-consumer.ts',
  'type-reexport-consumer.ts',
].map(readFixture);
const [TYPE_CONSUMER, TYPE_NAMESPACE_CONSUMER, TYPE_REEXPORT_CONSUMER] =
  TYPE_CONSUMERS;
const TYPE_REEXPORT = readFixture('type-reexport.ts');

const FILE_A_ENTRY_POINT = getRelativePathFromRoot(TEST_PACKAGE_DIR, FILE_A);

// a.ts is the entry point
const A_ENTRY_POINT_SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    mode: 'fix',
    entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
  },
};

// a.ts and the files it re-exports from are all entry points
const A_INNER_STAR_ENTRY_POINT_SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    mode: 'fix',
    entryPointFiles: {
      '.': `./${FILE_A_ENTRY_POINT}`,
      './inner': './inner.ts',
      './star': './star.ts',
    },
  },
};

// The rule reads no types, so files are parsed without a TypeScript project
const ruleTester = new RuleTester();

beforeEach(() => {
  _testOnlyResetAllSettings();
  _testOnlyResetPackageInfo();
});

ruleTester.run('no-entry-point-imports', noEntryPointImports, {
  valid: [
    ...TYPE_CONSUMERS.map(({ filename, code }) => ({
      code,
      filename,
      settings: {
        'import-integrity': { packageRootDir: TEST_PACKAGE_DIR, mode: 'fix' },
      },
    })),
    {
      code: FILE_B_CONTENTS,
      filename: FILE_B,
      settings: {
        'import-integrity': { packageRootDir: TEST_PACKAGE_DIR, mode: 'fix' },
      },
    },
    {
      code: FILE_C_CONTENTS,
      filename: FILE_C,
      settings: {
        'import-integrity': { packageRootDir: TEST_PACKAGE_DIR, mode: 'fix' },
      },
    },
    {
      code: FILE_E_CONTENTS,
      filename: FILE_E,
      settings: {
        'import-integrity': { packageRootDir: TEST_PACKAGE_DIR, mode: 'fix' },
      },
    },
    // The statement names type-reexport.ts, which isn't an entry point, though
    // the type comes from one. type-reexport.ts's own re-export is reported.
    { ...TYPE_REEXPORT_CONSUMER, settings: API_ENTRY_POINT_SETTINGS },
    // The statement names barrel.ts, which isn't an entry point, though `a`
    // comes from one. barrel.ts's own re-export is reported.
    {
      code: `import { a } from './barrel';\n\nconsole.log(a);\n`,
      filename: FILE_B,
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // A dynamic import is loaded later
    {
      code: `void import('./a');\n`,
      filename: FILE_B,
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // An entry point's re-exports of other entry points hide nothing
    {
      code: readFileSync(FILE_A, 'utf-8'),
      filename: FILE_A,
      settings: A_INNER_STAR_ENTRY_POINT_SETTINGS,
    },
    // So do the re-exports in the declaration beside a JavaScript entry
    // point, which is one module with it
    {
      code: `export * from './inner';\nexport declare const run: () => void;\n`,
      filename: join(TEST_PACKAGE_DIR, 'api.d.ts'),
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': './api.js', './inner': './inner.ts' },
        },
      },
    },
    // So do an externally imported file's, such as a Next.js page that
    // re-exports another page
    {
      code: `export { a } from './a';\nexport * from './a';\n`,
      filename: FILE_B,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
          externallyImportedFiles: ['/b.ts'],
        },
      },
    },
  ],
  invalid: [
    // A statement that names an entry point is reported once, at its module
    // specifier, however many names it imports
    {
      code: `import { a, a as other } from './a';\n\nconsole.log(a, other);\n`,
      filename: FILE_B,
      errors: [
        {
          messageId: 'noEntryPointImports',
          line: 1,
          column: 31,
          endColumn: 36,
        },
      ],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // The entry point is the module, so a type import that reads the module's
    // declaration still names the entry point
    ...[TYPE_CONSUMER, TYPE_NAMESPACE_CONSUMER].map(({ filename, code }) => ({
      code,
      filename,
      errors: [{ messageId: 'noEntryPointImports' as const }],
      settings: API_ENTRY_POINT_SETTINGS,
    })),
    {
      ...TYPE_REEXPORT,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: API_ENTRY_POINT_SETTINGS,
    },
    // `./api.d` names the declaration itself, which is part of the entry point
    {
      code: `import type { Options } from './api.d';\n\nconst options: Options = { x: 1 };\nconsole.log(options);\n`,
      filename: FILE_B,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: API_ENTRY_POINT_SETTINGS,
    },
    // Reported at the module specifier
    {
      code: FILE_B_CONTENTS,
      filename: FILE_B,
      errors: [
        {
          messageId: 'noEntryPointImports',
          line: 1,
          column: 19,
          endColumn: 24,
        },
      ],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // A name the entry point re-exports from another file, takes from a bare
    // `export *`, re-exports from a Node.js module, or doesn't export at all
    // still comes through the entry point
    {
      code: `import { inner } from './a';\nimport { star } from './a';\nimport { join } from './a';\nimport { nope } from './a';\n\nconsole.log(inner, star, join, nope);\n`,
      filename: FILE_B,
      errors: [1, 2, 3, 4].map((line) => ({
        messageId: 'noEntryPointImports' as const,
        line,
      })),
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // A re-export loads the entry point as an import does
    {
      code: `export { a } from './a';\nexport * from './a';\nexport * as ns from './a';\n`,
      filename: FILE_B,
      errors: [1, 2, 3].map((line) => ({
        messageId: 'noEntryPointImports' as const,
        line,
      })),
      settings: A_ENTRY_POINT_SETTINGS,
    },
    {
      code: readFileSync(FILE_BARREL, 'utf-8'),
      filename: FILE_BARREL,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // A declaration beside a JavaScript file that isn't an entry point is no
    // part of one, so its re-exports are reported
    {
      code: `export { a } from './a';\nexport declare const run: () => void;\n`,
      filename: join(TEST_PACKAGE_DIR, 'api.d.ts'),
      errors: [{ messageId: 'noEntryPointImports', line: 1, column: 19 }],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // An entry point's imports of another entry point are reported, though its
    // re-exports aren't
    {
      code: `import { inner } from './inner';\nexport { star } from './star';\n\nexport const a = inner;\n`,
      filename: FILE_A,
      errors: [{ messageId: 'noEntryPointImports', line: 1 }],
      settings: A_INNER_STAR_ENTRY_POINT_SETTINGS,
    },
    // The package's own name resolves to the entry point, so an import by
    // it is an import of the entry point
    {
      code: `import { a } from '@test/no-entry-point-imports';\nimport '@test/no-entry-point-imports';\n\nconsole.log(a);\n`,
      filename: FILE_B,
      errors: [
        {
          messageId: 'noEntryPointImports',
          line: 1,
          column: 19,
          endColumn: 49,
        },
        { messageId: 'noEntryPointImports', line: 2 },
      ],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    // A namespace import takes the whole module, so it is reported at the
    // module specifier, on the line it is on
    {
      code: `import * as a from\n  './a';\n\nconsole.log(a);\n`,
      filename: FILE_B,
      errors: [
        { messageId: 'noEntryPointImports', line: 2, column: 3, endColumn: 8 },
      ],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    {
      code: FILE_B_CONTENTS,
      filename: FILE_B,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          externallyImportedFiles: [FILE_A_ENTRY_POINT],
        },
      },
    },
    {
      code: FILE_C_CONTENTS,
      filename: FILE_C,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    {
      code: FILE_C_CONTENTS,
      filename: FILE_C,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          externallyImportedFiles: [FILE_A_ENTRY_POINT],
        },
      },
    },
    {
      code: FILE_E_CONTENTS,
      filename: FILE_E,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: A_ENTRY_POINT_SETTINGS,
    },
    {
      code: FILE_E_CONTENTS,
      filename: FILE_E,
      errors: [{ messageId: 'noEntryPointImports' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          externallyImportedFiles: [FILE_A_ENTRY_POINT],
        },
      },
    },
  ],
});
