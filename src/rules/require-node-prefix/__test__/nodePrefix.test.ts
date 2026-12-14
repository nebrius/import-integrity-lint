import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { requireNodePrefix } from '../rule.js';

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

ruleTester.run('require-node-prefix', requireNodePrefix, {
  valid: [
    {
      code: `import fs from 'node:fs';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // A dynamic import with a non-literal specifier can't be checked, even
    // when the variable happens to hold a builtin name.
    {
      code: `const target = 'fs';\nvoid import(target);`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Other runtimes' builtins have no `node:` form, so they are left alone
    {
      code: `import { $ } from 'bun';
import { test } from 'bun:test';
import { getCollection } from 'astro:content';
import { DurableObject } from 'cloudflare:workers';`,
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
    // A problem with the module a statement names is reported once, however
    // many names the statement imports
    {
      code: `import { readFileSync, writeFileSync } from 'fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'missingNodePrefix' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
      output: `import { readFileSync, writeFileSync } from 'node:fs';`,
    },
    // Reported at the module specifier, so a statement that spans lines is
    // reported on the specifier's line
    {
      code: `import {\n  readFileSync,\n} from 'fs';`,
      filename: FILE_A,
      errors: [
        { messageId: 'missingNodePrefix', line: 3, column: 8, endColumn: 12 },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
      output: `import {\n  readFileSync,\n} from 'node:fs';`,
    },
    {
      code: `import fs from 'fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'missingNodePrefix' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
      output: `import fs from 'node:fs';`,
    },
    {
      // A query hint is not part of the module specifier, and is kept
      code: `import fs from 'fs?raw';`,
      filename: FILE_A,
      errors: [{ messageId: 'missingNodePrefix' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
      output: `import fs from 'node:fs?raw';`,
    },
    {
      // Make sure quote style is retained
      code: `import fs from "fs";`,
      filename: FILE_A,
      errors: [{ messageId: 'missingNodePrefix' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
      output: `import fs from "node:fs";`,
    },
    {
      code: `import 'fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'missingNodePrefix' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
      output: `import 'node:fs';`,
    },
  ],
});
