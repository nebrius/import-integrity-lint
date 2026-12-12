import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { noUnresolvedImports } from '../../rule.js';

// Under a catch-all `*` alias every bare specifier is claimed by the alias. One
// with no file behind it gives way to a package listed in package.json (here
// `listed`, and `typed-only` through `@types/typed-only`), as tsc falls
// through to node_modules. One that is not listed stays first party with no
// file, which is not reported.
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

const SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    alias: { '*': './*' },
    mode: 'fix',
  },
};

ruleTester.run('no-unresolved-imports (alias miss)', noUnresolvedImports, {
  valid: [
    {
      code: `import { x } from 'listed';\n`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import type { T } from 'typed-only';\n`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import { x } from 'unlisted';\n`,
      filename: FILE_A,
      settings: SETTINGS,
    },
  ],
  invalid: [
    // star.ts is `export * from 'listed'`, an external module, which supplies
    // no name the plugin can trace
    {
      code: `import { anything } from './star';\n`,
      filename: FILE_A,
      settings: SETTINGS,
      errors: [{ messageId: 'noUnresolvedImports' }],
    },
    // Only the types package is listed, which covers type imports only
    {
      code: `import { x } from 'typed-only';\n`,
      filename: FILE_A,
      settings: SETTINGS,
      errors: [{ messageId: 'noTransientDependencies' }],
    },
  ],
});
