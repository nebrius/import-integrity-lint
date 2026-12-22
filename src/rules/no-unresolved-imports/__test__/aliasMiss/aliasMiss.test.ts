import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { noUnresolvedImports } from '../../rule.js';

// Under a catch-all `*` alias every bare specifier is claimed by the alias. One
// with no file behind it gives way to a package listed in package.json (here
// `listed`), as tsc falls through to node_modules, and is then an external
// module.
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
  valid: [],
  invalid: [
    // star.ts is `export * from 'listed'`, an external module, which supplies
    // no name the plugin can trace, so the report names it
    {
      code: `import { anything } from './star';\n`,
      filename: FILE_A,
      settings: SETTINGS,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'anything', specifiers: "'listed'" },
        },
      ],
    },
  ],
});
