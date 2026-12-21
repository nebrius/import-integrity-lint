import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';
import { beforeEach } from 'vitest';

import { _testOnlyResetPackageInfo } from '../../module/module.js';
import { _testOnlyResetAllSettings } from '../../settings/settings.js';
import { noEmptyEntryPoints } from '../no-empty-entry-points/rule.js';
import { noUnnamedEntryPointExports } from '../no-unnamed-entry-point-exports/rule.js';
import { noUnresolvedImports } from '../no-unresolved-imports/rule.js';
import { noUnusedExports } from '../no-unused-exports/rule.js';
import { noUnusedPackageExports } from '../no-unused-package-exports/rule.js';

// A JavaScript entry point, api.js, with the declaration beside it, api.d.ts.
// The two are one module, so the declaration is part of the entry point too,
// and each rule that reads entry points reads it as one. Each case is also run
// with no entry points, where the declaration is part of none.
const PACKAGE_DIR = join(
  import.meta.dirname,
  'project',
  'declarationEntryPoint'
);
const API_DECLARATION = join(PACKAGE_DIR, 'api.d.ts');
const KINDS = join(PACKAGE_DIR, 'kinds.ts');

const ENTRY_POINT_SETTINGS = {
  'import-integrity': {
    packageRootDir: PACKAGE_DIR,
    mode: 'fix',
    entryPointFiles: { '.': './api.js' },
  },
};
const EXTERNALLY_IMPORTED_SETTINGS = {
  'import-integrity': {
    packageRootDir: PACKAGE_DIR,
    mode: 'fix',
    externallyImportedFiles: ['/api.js'],
  },
};
const NO_ENTRY_POINT_SETTINGS = {
  'import-integrity': { packageRootDir: PACKAGE_DIR, mode: 'fix' },
};

// Package a's entry point is api.js, and package b imports `run` from it
const MONOREPO_ROOT_DIR = join(
  import.meta.dirname,
  'project',
  'declarationEntryPointMonorepo'
);
const PACKAGE_A_DIR = join(MONOREPO_ROOT_DIR, 'packages', 'a');
const MONOREPO_SETTINGS = {
  'import-integrity': { monorepoRootDir: MONOREPO_ROOT_DIR, mode: 'fix' },
};

const ruleTester = new RuleTester();

beforeEach(() => {
  _testOnlyResetAllSettings();
  _testOnlyResetPackageInfo();
});

function fixture(filename: string) {
  return { filename, code: readFileSync(filename, 'utf-8') };
}

// The declaration re-exports a type that kinds.ts defines, which no other file
// imports
ruleTester.run(
  'no-unused-exports (a declaration beside a JavaScript entry point)',
  noUnusedExports,
  {
    valid: [
      { ...fixture(KINDS), settings: ENTRY_POINT_SETTINGS },
      { ...fixture(KINDS), settings: EXTERNALLY_IMPORTED_SETTINGS },
    ],
    invalid: [
      {
        ...fixture(KINDS),
        settings: NO_ENTRY_POINT_SETTINGS,
        errors: [{ messageId: 'noUnusedExports' }],
      },
    ],
  }
);

const BARE_EXPORT_STAR = `export * from './star.js';\nexport declare function run(): void;\n`;

ruleTester.run(
  'no-unnamed-entry-point-exports (a declaration beside a JavaScript entry point)',
  noUnnamedEntryPointExports,
  {
    valid: [
      {
        code: BARE_EXPORT_STAR,
        filename: API_DECLARATION,
        settings: NO_ENTRY_POINT_SETTINGS,
      },
    ],
    invalid: [
      {
        code: BARE_EXPORT_STAR,
        filename: API_DECLARATION,
        settings: ENTRY_POINT_SETTINGS,
        errors: [{ messageId: 'noUnnamedEntryPointExports' }],
      },
    ],
  }
);

const MISSING_NAME = `export { nope } from './helper.js';\nexport declare function run(): void;\n`;

ruleTester.run(
  'no-unresolved-imports (a declaration beside a JavaScript entry point)',
  noUnresolvedImports,
  {
    valid: [
      {
        code: MISSING_NAME,
        filename: API_DECLARATION,
        settings: NO_ENTRY_POINT_SETTINGS,
      },
    ],
    invalid: [
      {
        code: MISSING_NAME,
        filename: API_DECLARATION,
        settings: ENTRY_POINT_SETTINGS,
        errors: [{ messageId: 'noUnresolvedImports' }],
      },
    ],
  }
);

const NO_EXPORTS = `declare const internal: number;\n`;

ruleTester.run(
  'no-empty-entry-points (a declaration beside a JavaScript entry point)',
  noEmptyEntryPoints,
  {
    valid: [
      {
        code: NO_EXPORTS,
        filename: API_DECLARATION,
        settings: NO_ENTRY_POINT_SETTINGS,
      },
    ],
    invalid: [
      {
        code: NO_EXPORTS,
        filename: API_DECLARATION,
        settings: ENTRY_POINT_SETTINGS,
        errors: [{ messageId: 'noEmptyEntryPoints' }],
      },
      {
        code: NO_EXPORTS,
        filename: API_DECLARATION,
        settings: EXTERNALLY_IMPORTED_SETTINGS,
        errors: [{ messageId: 'noEmptyExternallyImportedFiles' }],
      },
    ],
  }
);

// Package b's import of `run` reaches both files of the module, and nothing
// imports `unusedValue` or `UnusedType`
ruleTester.run(
  'no-unused-package-exports (a declaration beside a JavaScript entry point)',
  noUnusedPackageExports,
  {
    valid: [],
    invalid: [
      {
        ...fixture(join(PACKAGE_A_DIR, 'api.js')),
        settings: MONOREPO_SETTINGS,
        errors: [{ messageId: 'noUnusedPackageExports', line: 2 }],
      },
      {
        ...fixture(join(PACKAGE_A_DIR, 'api.d.ts')),
        settings: MONOREPO_SETTINGS,
        errors: [
          { messageId: 'noUnusedPackageExports', line: 2 },
          { messageId: 'noUnusedPackageExports', line: 3 },
        ],
      },
    ],
  }
);
