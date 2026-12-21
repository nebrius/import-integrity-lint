import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { noBuiltinModules } from '../rule.js';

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

ruleTester.run('no-builtin-modules', noBuiltinModules, {
  valid: [
    // First-party import
    {
      code: `import { foo } from './b';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Third-party import
    {
      code: `import lodash from 'lodash';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Node's modules, with or without the prefix, are `node`'s
    {
      code: `import fs from 'fs';
import { join } from 'node:path';
import x from 'node:not-yet-a-module';`,
      filename: FILE_A,
      options: [{ allow: 'node' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // The bare `bun` and `bun:` modules are `bun`'s
    {
      code: `import { $ } from 'bun';
import { test } from 'bun:test';
import fs from 'node:fs';`,
      filename: FILE_A,
      options: [{ allow: ['bun', 'node'] }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // SvelteKit's modules, the names that start with `$`
    {
      code: `import { goto } from '$app/navigation';`,
      filename: FILE_A,
      options: [{ allow: 'sveltekit' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // A bundler plugin's modules are its prefix's
    {
      code: `import { registerSW } from 'virtual:pwa-register';`,
      filename: FILE_A,
      options: [{ allow: 'virtual' }],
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
      code: `import { readFileSync, writeFileSync } from 'node:fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `import fs, * as ns from 'node:fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Reported at the module specifier, so a statement that spans lines is
    // reported on the specifier's line
    {
      code: `import {\n  readFileSync,\n} from 'node:fs';`,
      filename: FILE_A,
      errors: [
        { messageId: 'noBuiltinModules', line: 3, column: 8, endColumn: 17 },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Other runtimes' and bundlers' modules are builtins too
    {
      code: `import { $ } from 'bun';
import { test } from 'bun:test';
import { getCollection } from 'astro:content';
import { DurableObject } from 'cloudflare:workers';`,
      filename: FILE_A,
      errors: [
        { messageId: 'noBuiltinModules' },
        { messageId: 'noBuiltinModules' },
        { messageId: 'noBuiltinModules' },
        { messageId: 'noBuiltinModules' },
      ],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // A `node:` module newer than the Node.js running the linter. The name is
    // invented, since Node's list differs between versions.
    {
      code: `import x from 'node:not-yet-a-module';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Builtin with node: prefix
    {
      code: `import fs from 'node:fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Builtin without node: prefix
    {
      code: `import fs from 'fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Named import from builtin
    {
      code: `import { join } from 'path';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Barrel import from builtin
    {
      code: `import * as path from 'node:path';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Reexport from builtin
    {
      code: `export { readFile } from 'node:fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Side-effect import of builtin
    {
      code: `import 'node:fs';`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Another environment's module, with the provider in the message
    {
      code: `import { test } from 'bun:test';`,
      filename: FILE_A,
      options: [{ allow: 'node' }],
      errors: [
        {
          messageId: 'noBuiltinModules',
          data: { specifier: 'bun:test', provider: 'bun' },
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
      code: `import { goto } from '$app/navigation';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'noBuiltinModules',
          data: { specifier: '$app/navigation', provider: 'sveltekit' },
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
      code: `import { DurableObject } from 'cloudflare:workers';`,
      filename: FILE_A,
      options: [{ allow: ['bun', 'node'] }],
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `import fs from 'fs';`,
      filename: FILE_A,
      options: [{ allow: 'virtual' }],
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // An empty list allows nothing, the same as no list
    {
      code: `import fs from 'fs';`,
      filename: FILE_A,
      options: [{ allow: [] }],
      errors: [{ messageId: 'noBuiltinModules' }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
    // Exporting the imported name names no module, so only the import is
    // reported
    {
      code: `import fs from 'fs';\nexport { fs };`,
      filename: FILE_A,
      errors: [{ messageId: 'noBuiltinModules', line: 1 }],
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
    },
  ],
});
