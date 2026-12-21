import { join, relative, resolve } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { preferAliasImports } from '../../rule.js';

// A package whose only aliases are its package.json `imports`, shaped like a
// SvelteKit 3 project. Node.js and TypeScript read an `imports` target as
// written, `.js` standing for `.ts`, so the rule writes a specifier through
// one only when its target names the file that way. Every specifier the rule
// writes here is also resolved with TypeScript, below.
const PACKAGE_DIR = join(import.meta.dirname, 'project');
const src = (...segments: string[]) => join(PACKAGE_DIR, 'src', ...segments);

// Under no alias, so no import in it is local
const PAGE = src('routes', 'page.ts');
const LIB_A = src('lib', 'x', 'a.ts');
// Directly in the folder of `#lib/*`, so a sibling isn't nearby through it
const LIB_ROOT_A = src('lib', 'a.ts');
const U_A = src('u', 'x', 'a.ts');
const CW_A = src('cw', 'x', 'a.ts');
const STAR_OTHER = src('star', 'q', 'other.ts');
const DB_RUN = src('server', 'db', 'migrate', 'run.ts');
// scripts/ has a package.json of its own, without `imports`
const SCRIPTS_RUN = join(PACKAGE_DIR, 'scripts', 'run.ts');

// A tsconfig `paths` catch-all, which every `#` name tries first and which
// reaches no file for one, so the name goes on to `imports`, as in TypeScript.
// It also puts every file under an alias, so that an import of a nearby file
// through a conditional entry, or one whose target has two `*`, is local.
const CATCH_ALL_ALIAS = { '*': './src/*' };

// A tsconfig `paths` entry whose folder holds `#lib/*`'s. The longer target
// decides which files are nearby, so `#lib/*` does for src/lib.
const PATHS_ALIAS = { '@/*': './src/*' };

type Import = {
  filename: string;
  specifier: string;
  alias?: Record<string, string>;
};

type Rewrite = {
  filename: string;
  written: string;
  rewritten: string;
  // The file both specifiers name
  file: string;
  alias?: Record<string, string>;
};

// Reported in both modes
const TO_ALIAS: Rewrite[] = [
  {
    filename: PAGE,
    written: '../lib/utils.js',
    rewritten: '#lib/utils.js',
    file: src('lib', 'utils.ts'),
  },
  {
    filename: PAGE,
    written: '../lib/utils.js',
    rewritten: '#lib/utils.js',
    file: src('lib', 'utils.ts'),
    alias: CATCH_ALL_ALIAS,
  },
  // The exact entry SvelteKit's `sv` scaffolds
  {
    filename: PAGE,
    written: '../lib/index.js',
    rewritten: '#lib',
    file: src('lib', 'index.ts'),
  },
  {
    filename: PAGE,
    written: '../lib',
    rewritten: '#lib',
    file: src('lib', 'index.ts'),
  },
  // `"#u/*": "./src/u/*.js"` adds the extension
  {
    filename: PAGE,
    written: '../u/x/b',
    rewritten: '#u/x/b',
    file: src('u', 'x', 'b.ts'),
  },
  {
    filename: PAGE,
    written: '../u/x/b.js',
    rewritten: '#u/x/b',
    file: src('u', 'x', 'b.ts'),
  },
  // `"#i/*.js": "./src/i/*.js"` matches only names with the extension
  {
    filename: PAGE,
    written: '../i/c',
    rewritten: '#i/c.js',
    file: src('i', 'c.ts'),
  },
  {
    filename: PAGE,
    written: '../i/c.js',
    rewritten: '#i/c.js',
    file: src('i', 'c.ts'),
  },
  // Beside `"#internal/private/*": null`
  {
    filename: PAGE,
    written: '../internal/y.js',
    rewritten: '#internal/y.js',
    file: src('internal', 'y.ts'),
  },
  // An exact entry is never local, as for a fixed alias
  {
    filename: DB_RUN,
    written: '../index.js',
    rewritten: '#db',
    file: src('server', 'db', 'index.ts'),
  },
  {
    filename: LIB_ROOT_A,
    written: './b.js',
    rewritten: '#lib/b.js',
    file: src('lib', 'b.ts'),
    alias: PATHS_ALIAS,
  },
];

// Reported in both modes. `#lib/b` names src/lib/b with no extension, so the
// `paths` entry spells it. TypeScript's `nodenext` resolves neither specifier,
// since an ES module's relative and `paths` specifiers need their extension,
// so these are checked under `bundler` alone.
const TO_ALIAS_WITHOUT_EXTENSION: Rewrite[] = [
  {
    filename: LIB_ROOT_A,
    written: './b',
    rewritten: '@/lib/b',
    file: src('lib', 'b.ts'),
    alias: PATHS_ALIAS,
  },
];

// Reported in `relative-if-local` mode, and left alone in `always` mode
const TO_RELATIVE: Rewrite[] = [
  {
    filename: U_A,
    written: '#u/x/b',
    rewritten: './b.js',
    file: src('u', 'x', 'b.ts'),
  },
  {
    filename: U_A,
    written: '#u/x/b',
    rewritten: './b.js',
    file: src('u', 'x', 'b.ts'),
    alias: CATCH_ALL_ALIAS,
  },
  {
    filename: LIB_A,
    written: '#lib/x/b.js',
    rewritten: './b.js',
    file: src('lib', 'x', 'b.ts'),
  },
  // `"#star/*": "./src/star/*/*.js"` has two `*` in its target, which only
  // this direction writes through
  {
    filename: STAR_OTHER,
    written: '#star/q',
    rewritten: './q.js',
    file: src('star', 'q', 'q.ts'),
    alias: CATCH_ALL_ALIAS,
  },
];

// Left alone in both modes
const LEFT_ALONE: Import[] = [
  // `#lib/utils` names src/lib/utils with no extension, which TypeScript
  // doesn't resolve
  { filename: PAGE, specifier: '../lib/utils' },
  // `#i/d.json.js` names no file
  { filename: PAGE, specifier: '../i/d.json' },
  // `"#folder": "./src/folder"` names the folder, which TypeScript doesn't
  // resolve to its index file
  { filename: PAGE, specifier: '../folder/index.js' },
  // `"#internal/private/*": null` blocks `#internal/private/x.js`
  { filename: PAGE, specifier: '../internal/private/x.js' },
  // `#c` names a different file for each condition
  { filename: PAGE, specifier: '../c/default.js' },
  // So does `#lib/server/*`, which `#lib/server/db.js` goes through
  { filename: PAGE, specifier: '../lib/server/db.js' },
  // A file under scripts/package.json reads that one, which has no `imports`
  { filename: SCRIPTS_RUN, specifier: '../src/lib/utils.js' },
  { filename: SCRIPTS_RUN, specifier: '../src/lib/index.js' },
  // The other direction rewrites `../index.js` to `#db`, so `#db` stays
  { filename: DB_RUN, specifier: '#db' },
  // src/lib/b.ts isn't nearby through `#lib/*`
  { filename: LIB_ROOT_A, specifier: '@/lib/b', alias: PATHS_ALIAS },
];

// Local, and left alone in both modes
const LEFT_ALONE_IF_LOCAL: Import[] = [
  // `#cw/*` holds conditions
  { filename: CW_A, specifier: '#cw/x/b.js', alias: CATCH_ALL_ALIAS },
];

function getSettings(alias: Record<string, string> | undefined) {
  return {
    'import-integrity': { packageRootDir: PACKAGE_DIR, alias, mode: 'fix' },
  };
}

const ruleTester = new RuleTester();

for (const mode of ['always', 'relative-if-local'] as const) {
  const valid = [
    ...LEFT_ALONE,
    ...LEFT_ALONE_IF_LOCAL,
    ...(mode === 'always'
      ? TO_RELATIVE.map(({ filename, written, alias }) => ({
          filename,
          specifier: written,
          alias,
        }))
      : []),
  ];
  const invalid = [
    ...TO_ALIAS,
    ...TO_ALIAS_WITHOUT_EXTENSION,
    ...(mode === 'always' ? [] : TO_RELATIVE),
  ];
  ruleTester.run(
    `prefer-alias-imports (package.json imports, ${mode})`,
    preferAliasImports,
    {
      valid: valid.map(({ filename, specifier, alias }) => ({
        code: `import '${specifier}';\n`,
        filename,
        settings: getSettings(alias),
        options: [{ mode }],
      })),
      invalid: invalid.map(({ filename, written, rewritten, alias }) => ({
        code: `import '${written}';\n`,
        filename,
        settings: getSettings(alias),
        options: [{ mode }],
        errors: [
          {
            messageId: written.startsWith('.')
              ? ('preferAlias' as const)
              : ('preferRelative' as const),
          },
        ],
        output: `import '${rewritten}';\n`,
      })),
    }
  );
}

// The file TypeScript resolves a specifier to, given the module resolution
// and the package's aliases as tsconfig `paths`. Under `nodenext` the
// importing file's module format decides how, as it does in a program.
function resolveInTypeScript(
  specifier: string,
  filename: string,
  moduleResolution: 'bundler' | 'nodenext',
  alias: Record<string, string> | undefined
) {
  const { options } = ts.parseJsonConfigFileContent(
    {
      compilerOptions: {
        module: moduleResolution === 'bundler' ? 'preserve' : 'nodenext',
        moduleResolution,
        paths:
          alias &&
          Object.fromEntries(
            Object.entries(alias).map(([key, target]) => [key, [target]])
          ),
      },
    },
    ts.sys,
    PACKAGE_DIR
  );
  const resolutionMode = ts.getImpliedNodeFormatForFile(
    filename,
    undefined,
    ts.sys,
    options
  );
  const { resolvedModule } = ts.resolveModuleName(
    specifier,
    filename,
    options,
    ts.sys,
    undefined,
    undefined,
    resolutionMode
  );
  return resolvedModule && resolve(resolvedModule.resolvedFileName);
}

describe('prefer-alias-imports (package.json imports) writes what TypeScript resolves', () => {
  it.each(
    [
      ...[...TO_ALIAS, ...TO_RELATIVE].map(
        (rewrite) => [rewrite, ['bundler', 'nodenext']] as const
      ),
      ...TO_ALIAS_WITHOUT_EXTENSION.map(
        (rewrite) => [rewrite, ['bundler']] as const
      ),
    ].map(([rewrite, moduleResolutions]) => [
      `${relative(PACKAGE_DIR, rewrite.filename)}: ${rewrite.written} to ${rewrite.rewritten}${rewrite.alias ? ` with ${JSON.stringify(rewrite.alias)}` : ''}`,
      rewrite,
      moduleResolutions,
    ])
  )(
    '%s',
    (
      _name,
      { filename, written, rewritten, file, alias },
      moduleResolutions
    ) => {
      expect(resolveInTypeScript(written, filename, 'bundler', alias)).toBe(
        file
      );
      for (const moduleResolution of moduleResolutions) {
        expect(
          resolveInTypeScript(rewritten, filename, moduleResolution, alias)
        ).toBe(file);
      }
    }
  );
});
