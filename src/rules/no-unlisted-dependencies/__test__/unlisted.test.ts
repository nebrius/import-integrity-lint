import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { noUnlistedDependencies } from '../rule.js';

// project/package-lock.json is load-bearing: @manypkg uses it to detect this
// fixture as an npm-workspaces monorepo.
const MONOREPO_ROOT_DIR = join(import.meta.dirname, 'project');
const TEST_PACKAGE_DIR = join(MONOREPO_ROOT_DIR, 'packages', 'one');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_D = join(MONOREPO_ROOT_DIR, 'packages', 'two', 'd.ts');
// vendor/ has its own package.json listing `vendor-only`. vendor-extra/ is a
// sibling whose name starts with "vendor", and has no package.json of its own.
const FILE_VENDOR = join(TEST_PACKAGE_DIR, 'vendor', 'v.ts');
const FILE_VENDOR_EXTRA = join(TEST_PACKAGE_DIR, 'vendor-extra', 'v.ts');

// The walk for package.json files goes up to the filesystem root, so it also
// reaches this repository's own package.json. A case that needs an unlisted
// name avoids every name listed there, and each list is tested with a name
// that only packages/one/package.json lists.
const SETTINGS = {
  'import-integrity': {
    monorepoRootDir: MONOREPO_ROOT_DIR,
    mode: 'fix',
  },
};

const ruleTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      projectService: {
        allowDefaultProject: ['*.ts*', '../two/*.ts*', 'vendor*/*.ts'],
      },
      tsconfigRootDir: TEST_PACKAGE_DIR,
    },
  },
});

ruleTester.run('no-unlisted-dependencies', noUnlistedDependencies, {
  valid: [
    // A package.json nested inside the package applies to the files in its
    // directory
    {
      code: `import { x } from 'vendor-only'`,
      filename: FILE_VENDOR,
      settings: SETTINGS,
    },
    // Listed in this repository's package.json, which the walk reaches
    {
      code: `import * as tf from 'type-fest'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `export * from 'type-fest'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // A workspace package listed in dependencies
    {
      code: `import { foo } from '@unlisted/two'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `export * from '@unlisted/two';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `export { x } from '@unlisted/two';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // The package's own name resolves to its entry point (a.ts), as Node.js
    // and TypeScript resolve it through `exports`, so it is not a dependency.
    // A subpath that no entry point has names no file, which TypeScript
    // reports.
    {
      code: `import { a } from '@unlisted/one';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import { a } from '@unlisted/one/internal';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // A query hint names no part of the package
    {
      code: `import worker from '@unlisted/two?worker';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // Any list counts
    {
      code: `import x from 'dev-only'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import x from 'peer-only'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import x from 'optional-only'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // A subpath is covered by its package
    {
      code: `import x from 'dev-only/sub/path'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // Only @types/react is listed, which covers type-only statements, of the
    // package and of its subpaths
    {
      code: `import type { JSX } from 'react'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import type * as React from 'react'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `export type { JSX } from 'react';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import type { JSX } from 'react/jsx-runtime'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // DefinitelyTyped names the types of a scoped package @types/scope__name
    {
      code: `import type { PluginItem } from '@babel/core'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // URLs have no package.json entry
    {
      code: `import x from 'https://example.com/mod.js'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import x from 'http://example.com/mod.js'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import 'https://example.com/polyfill.js'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `async function load() { return await import('https://example.com/mod.js'); }`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import * as x from 'https://example.com/mod.js'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    {
      code: `import 'file:///abs/mod.js';
import 'data:text/javascript,export default 1';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // Builtins are not third party: Node's, Bun's `bun`, and any specifier
    // with a prefix, which no package name can have
    {
      code: `import fs from 'fs';
import { readFile } from 'node:fs/promises';
import { $ } from 'bun';
import { test } from 'bun:test';
import { getCollection } from 'astro:content';
import { DurableObject } from 'cloudflare:workers';
import 'virtual:pwa-register';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // No package name can start with `$` or `#`: a `$` name is one of
    // SvelteKit's modules, and a `#` name reaches a package.json `imports`
    // entry or nothing
    {
      code: `import { goto } from '$app/navigation';
import { env } from '$env/static/private';
import { x } from '#lib/x.js';
import '#nowhere';`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // An empty specifier is no-unresolved-imports' to report
    {
      code: `import { x } from ''`,
      filename: FILE_A,
      settings: SETTINGS,
    },
    // So is a first party name that doesn't exist
    {
      code: `import { unknown } from './b'`,
      filename: FILE_A,
      settings: SETTINGS,
    },
  ],

  invalid: [
    // A problem with the module a statement names is reported once, however
    // many names the statement imports
    {
      code: `import { x, y } from 'unknown';`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    // Only @types/react is listed, so the type-only name is covered and the
    // value is not. The statement is reported once, for the value.
    {
      code: `import { type JSX, useState } from 'react';`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    // Reported at the module specifier, so a statement that spans lines is
    // reported on the specifier's line
    {
      code: `import {\n  unknown,\n} from 'unknown';`,
      filename: FILE_A,
      errors: [
        { messageId: 'unlistedDependency', line: 3, column: 8, endColumn: 17 },
      ],
      settings: SETTINGS,
    },
    {
      code: `import { unknown } from 'unknown'`,
      filename: FILE_A,
      errors: [
        { messageId: 'unlistedDependency', data: { specifier: 'unknown' } },
      ],
      settings: SETTINGS,
    },
    {
      code: `import 'unknown'`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    {
      code: `async function load() { return await import('unknown'); }`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    {
      code: `export * from 'unknown';`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    {
      code: `export { x } from 'unknown';`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    {
      code: `import worker from 'unknown?worker';`,
      filename: FILE_A,
      errors: [
        { messageId: 'unlistedDependency', data: { specifier: 'unknown' } },
      ],
      settings: SETTINGS,
    },
    // A nested package.json doesn't apply to a sibling directory whose name
    // starts the same way
    {
      code: `import { x } from 'vendor-only'`,
      filename: FILE_VENDOR_EXTRA,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    // packages/two is still linted even without a package-local config file,
    // so a package missing from that workspace package's package.json is
    // reported
    {
      code: `import React from 'react'`,
      filename: FILE_D,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    // Another package in the monorepo, imported by its name, is third party,
    // and packages/two doesn't list packages/one
    {
      code: `import { a } from '@unlisted/one'`,
      filename: FILE_D,
      errors: [
        {
          messageId: 'unlistedDependency',
          data: { specifier: '@unlisted/one' },
        },
      ],
      settings: SETTINGS,
    },
    // A value statement needs the package itself, not just its types
    {
      code: `import React from 'react'`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    {
      code: `export { useState } from 'react';`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    {
      code: `import { jsx } from 'react/jsx-runtime'`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
    {
      code: `import { transform } from '@babel/core'`,
      filename: FILE_A,
      errors: [{ messageId: 'unlistedDependency' }],
      settings: SETTINGS,
    },
  ],
});
