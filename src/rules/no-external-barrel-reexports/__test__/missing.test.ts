import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { noExternalBarrelReexports } from '../rule.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');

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

ruleTester.run('no-external-barrel-reexports', noExternalBarrelReexports, {
  valid: [
    // An empty specifier names no module, and is no-unresolved-imports' to
    // report
    {
      code: `export * from '';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // An exported namespace import is an export of this file, not a barrel
    // re-export of the module
    {
      code: `import * as path from 'node:path';\nexport { path };`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // A name that starts with `#` is first party, through a package.json
    // `imports` entry or with no file
    {
      code: `export * from '#lib/x.js';\nexport * from '#nowhere';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: ``,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
  ],

  invalid: [
    // Reported at the module specifier, so a statement that spans lines is
    // reported on the specifier's line
    {
      code: `export * from\n  'node:path';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'noExternalBarrelReexports',
          line: 2,
          column: 3,
          endColumn: 14,
        },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `export * from 'node:path';`,
      filename: FILE_A,
      errors: [{ messageId: 'noExternalBarrelReexports' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // One of SvelteKit's modules is a builtin
    {
      code: `export * from '$app/navigation';`,
      filename: FILE_A,
      errors: [{ messageId: 'noExternalBarrelReexports' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `export * from 'express';`,
      filename: FILE_A,
      errors: [{ messageId: 'noExternalBarrelReexports' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
  ],
});
