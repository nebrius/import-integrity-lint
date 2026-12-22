import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { noNamedAsDefault } from '../rule.js';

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

// pair.js has a sibling declaration, pair.d.ts, which also declares the
// interface `Options`. Every import of the pair reads both files.
ruleTester.run('no-named-as-default', noNamedAsDefault, {
  valid: [
    {
      code: `import { b } from './b';
import bDefault from './b';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // A re-export of the default under a name b.ts doesn't export
    {
      code: `export { default as other } from './b';`,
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
    // Reported at the name
    {
      code: `import Options from './pair.js';`,
      filename: FILE_A,
      errors: [
        { messageId: 'noNamedAsDefault', line: 1, column: 8, endColumn: 15 },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `import type Options from './pair.js';`,
      filename: FILE_A,
      errors: [{ messageId: 'noNamedAsDefault' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `import type value from './pair.js';`,
      filename: FILE_A,
      errors: [{ messageId: 'noNamedAsDefault' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `import value from './pair.js';`,
      filename: FILE_A,
      errors: [{ messageId: 'noNamedAsDefault' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `import { b as alias } from './b';
import b from './b';`,
      filename: FILE_A,
      errors: [{ messageId: 'noNamedAsDefault' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `export { default as b } from './b';`,
      filename: FILE_A,
      errors: [{ messageId: 'noNamedAsDefault' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
  ],
});
