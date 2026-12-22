import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { noUnresolvedImports } from '../rule.js';

// project/package-lock.json is load-bearing: @manypkg uses it to detect this
// fixture as an npm-workspaces monorepo.
const MONOREPO_ROOT_DIR = join(import.meta.dirname, 'project');
const TEST_PACKAGE_DIR = join(MONOREPO_ROOT_DIR, 'packages', 'one');
const FILE_A = join(TEST_PACKAGE_DIR, 'a.ts');
const FILE_D = join(MONOREPO_ROOT_DIR, 'packages', 'two', 'd.ts');

const ruleTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      projectService: {
        allowDefaultProject: ['*.ts*', '../two/*.ts*'],
      },
      tsconfigRootDir: TEST_PACKAGE_DIR,
    },
  },
});

ruleTester.run('no-unresolved-imports', noUnresolvedImports, {
  valid: [
    {
      code: `import * as b from './b'`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // packages/two is still a known workspace package even without its own
      // import-integrity.config.json. With no module specifiers to resolve, this
      // file should stay quiet.
      code: `export const d = 10`,
      filename: FILE_D,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // e.ts is `export { default as data } from './data.json'`: a single
      // re-export whose target is a non-code file still resolves.
      code: `import { data } from './e'`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // A dynamic import with a non-literal specifier can't be checked
      // statically. It is recorded, but not reported.
      code: `const target = './b';
async function load() {
  return import(target);
}
console.log(load);`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // Namespace and dynamic imports of a non-code file resolve to that file,
      // and there is nothing inside a non-code file to check.
      code: `import * as data from './data.json';
async function load() {
  return import('./data.json');
}
console.log(data, load);`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `export * as data from './data.json'`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // A named or side effect import of a non-code file resolves to that
      // file. There is no symbol to check in a non-code file, so that is the
      // end of it.
      code: `import data from './data.json';
import './data.json';
console.log(data);`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // Whether a module specifier points at a file at all is left to
      // TypeScript and bundlers, which already report it for every one of
      // these shapes. The plugin only knows the files it analyzes, so it could
      // not tell a missing file from an ignored one such as build output.
      // These statements are recorded and never reported.
      code: `import { x } from './unknown';
import * as y from './unknown';
import './unknown';
async function load() {
  return import('./unknown');
}
console.log(x, y, load);`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `export { x } from './unknown';
export * from './unknown';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // h.ts is `export { h } from './missing'`, i.ts is
      // `export * as i from './missing'`, and j.ts is
      // `export * from './missing'`. A file the plugin can't see is just as
      // unknowable one re-export away, so these aren't reported either.
      code: `import { h } from './h';
import { i } from './i';
import { j } from './j';
console.log(h, i, j);`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // Whether a third party specifier is listed in package.json is
    // no-unlisted-dependencies' to report
    {
      code: `import { unknown } from 'unknown';
export * from 'unknown';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // p.ts has `export * from 'eslint'` and `export * from './b'`, and b.ts
    // supplies `b`, so the import resolves there
    {
      code: `import { b } from './p';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // t.ts is `export * from ''`, an unfinished edit. The statement is reported
    // in t.ts, and what it will supply isn't known
    {
      code: `import { x } from './t';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // k.ts exports the default it imports from g.ts, which has no other
    // export, so `g` resolves to g.ts's default
    {
      code: `import { g } from './k';`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // The package's own name resolves to its entry point, a.ts, which is
    // linted here with an export of its own
    {
      code: `export const own = 1;\nimport { own as again } from '@test/one';\nconsole.log(again);`,
      filename: FILE_A,
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
  ],

  invalid: [
    // A problem with the module a statement names is reported once, however
    // many names the statement imports
    {
      code: `import { x, y } from ''`,
      filename: FILE_A,
      errors: [{ messageId: 'emptyModuleSpecifier' }],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // The package's own name resolves to its entry point, a.ts, so a name
    // that a.ts doesn't export is checked like one imported by path
    {
      code: `export const own = 1;\nimport { missing } from '@test/one';\nconsole.log(missing);`,
      filename: FILE_A,
      errors: [{ messageId: 'noUnresolvedImports', data: { name: 'missing' } }],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // Each missing name is a problem of its own, and is reported
    {
      code: `import { unknown1, unknown2 } from './b'`,
      filename: FILE_A,
      errors: [
        { messageId: 'noUnresolvedImports', data: { name: 'unknown1' } },
        { messageId: 'noUnresolvedImports', data: { name: 'unknown2' } },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // q.ts is `export * as ns from './b'`, a named barrel, which supplies
    // only `ns`, so `b` isn't looked for behind it
    {
      code: `import { b } from './q'`,
      filename: FILE_A,
      errors: [{ messageId: 'noUnresolvedImports', data: { name: 'b' } }],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // Reported at the name with no export behind it
    {
      code: `import { unknown } from './b'`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'noUnresolvedImports',
          line: 1,
          column: 10,
          endColumn: 17,
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // c.ts is `export * from 'eslint'`, which isn't followed outside the
    // package, so an entry point's re-export through it names that module
    {
      code: `export { SourceCode } from './c';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'SourceCode', specifiers: "'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // s.ts is `export * from 'node:path'`, a built-in module, which isn't
    // followed either
    {
      code: `import { join } from './s';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'join', specifiers: "'node:path'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // `export *` never forwards `default`, so c.ts's can't supply it, and the
    // report doesn't name that module
    {
      code: `import def from './c';`,
      filename: FILE_A,
      errors: [{ messageId: 'noUnresolvedImports', data: { name: 'default' } }],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // The search can't tell a typo from a name the outside module has: p.ts
    // also has `export * from './b'`, and b.ts exports `b`
    {
      code: `import { bb } from './p';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'bb', specifiers: "'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // r.ts names `gone` in a re-export of b.ts, which doesn't export it, beside
    // `export * from 'eslint'`. The re-export is what's broken, which the end of
    // the message allows for
    {
      code: `import { gone } from './r';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'gone', specifiers: "'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // A renaming re-export is reported under the name it takes, which is the one
    // that resolves nowhere, in both messages
    {
      code: `export { SourceCode as Renamed } from './c';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'SourceCode', specifiers: "'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `export { gone as Renamed } from './b';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'noUnresolvedImports',
          data: { name: 'gone' },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // u.ts is `export { SourceCode as Glyph } from './c'`, and the message gives
    // the name the import uses
    {
      code: `import { Glyph } from './u';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'Glyph', specifiers: "'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // v.ts is `export * from '@test/two'`, another package in the monorepo. It
    // does export `d`, and the plugin analyzes it, but it is outside this package
    {
      code: `import { d } from './v';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'd', specifiers: "'@test/two'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // An import names every `export *` outside the package that the search
    // passed, in the order met: here through n.ts's first party `export *`
    // to c.ts's
    {
      code: `import { SourceCode } from './n';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'SourceCode', specifiers: "'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // l.ts has two, in its order
    {
      code: `import { z } from './l';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'z', specifiers: "'zod' or 'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // m.ts reaches c.ts's before its own, which comes after
    {
      code: `import { z } from './m';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'z', specifiers: "'eslint' or 'zod'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // o.js and the o.d.ts beside it, one module, both `export * from
    // 'eslint'`, which is named once
    {
      code: `import { SourceCode } from './o.js';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'unfollowedBarrelReexport',
          data: { name: 'SourceCode', specifiers: "'eslint'" },
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // f.ts is `export * from './g'` and g.ts only has a default export.
      // `export *` never forwards `default`, so this cannot resolve.
      code: `import def from './f'`,
      filename: FILE_A,
      errors: [{ messageId: 'noUnresolvedImports' }],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      // An empty specifier (what an editor leaves after auto-closing quotes)
      // is reported as such, not skipped and not called an unknown package.
      code: `import { x } from ''`,
      filename: FILE_A,
      errors: [{ messageId: 'emptyModuleSpecifier' }],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    // Reported at the module specifier, so a statement that spans lines is
    // reported on the specifier's line
    {
      code: `import {\n  x,\n} from '';`,
      filename: FILE_A,
      errors: [
        {
          messageId: 'emptyModuleSpecifier',
          line: 3,
          column: 8,
          endColumn: 10,
        },
      ],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
    {
      code: `export { x } from ''`,
      filename: FILE_A,
      errors: [{ messageId: 'emptyModuleSpecifier' }],
      settings: {
        'import-integrity': {
          monorepoRootDir: MONOREPO_ROOT_DIR,
          mode: 'fix',
        },
      },
    },
  ],
});
