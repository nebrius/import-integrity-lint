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
const FILE_B_CONTENTS = readFileSync(FILE_B, 'utf-8');
const FILE_C_CONTENTS = readFileSync(FILE_C, 'utf-8');
const FILE_E_CONTENTS = readFileSync(FILE_E, 'utf-8');

// api.js is an entry point with a sibling declaration, api.d.ts. Each of these
// files imports a type that exists only in the declaration.
const API_ENTRY_POINT_SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    mode: 'fix',
    entryPointFiles: { '.': './api.js' },
  },
};
const TYPE_CONSUMERS = [
  'type-consumer.ts',
  'type-namespace-consumer.ts',
  'type-reexport-consumer.ts',
].map((file) => {
  const filename = join(TEST_PACKAGE_DIR, file);
  return { filename, code: readFileSync(filename, 'utf-8') };
});

const FILE_A_ENTRY_POINT = getRelativePathFromRoot(TEST_PACKAGE_DIR, FILE_A);

const ruleTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      projectService: {
        allowDefaultProject: ['*.ts*'],
      },
      tsconfigRootDir: TEST_PACKAGE_DIR,
    },
  },
});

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
  ],
  invalid: [
    // Each name that comes from an entry point is a problem of its own, and is
    // reported
    {
      code: `import { a, a as other } from './a';\n\nconsole.log(a, other);\n`,
      filename: FILE_B,
      errors: [
        { messageId: 'noEntryPointImports' },
        { messageId: 'noEntryPointImports' },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
        },
      },
    },
    // The entry point is the module, so a type import that reads the module's
    // declaration still imports from the entry point
    ...TYPE_CONSUMERS.map(({ filename, code }) => ({
      code,
      filename,
      errors: [{ messageId: 'noEntryPointImports' as const }],
      settings: API_ENTRY_POINT_SETTINGS,
    })),
    // Reported at the name that comes from the entry point
    {
      code: FILE_B_CONTENTS,
      filename: FILE_B,
      errors: [
        {
          messageId: 'noEntryPointImports',
          line: 1,
          column: 10,
          endColumn: 11,
        },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
        },
      },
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
          column: 10,
          endColumn: 11,
        },
        { messageId: 'noEntryPointImports', line: 2 },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
        },
      },
    },
    // A namespace import takes the whole module, so it is reported at the
    // module specifier, on the line it is on
    {
      code: `import * as a from\n  './a';\n\nconsole.log(a);\n`,
      filename: FILE_B,
      errors: [
        { messageId: 'noEntryPointImports', line: 2, column: 3, endColumn: 8 },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
        },
      },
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
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
        },
      },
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
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
          entryPointFiles: { '.': `./${FILE_A_ENTRY_POINT}` },
        },
      },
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
