import { join, sep } from 'node:path';

import { expect, it, vi } from 'vitest';

import type { SubpathImports } from '../../package.js';
import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_A = join(TEST_PACKAGE_DIR, 'src', 'a.ts');

function path(relativePath: string) {
  return join(TEST_PACKAGE_DIR, relativePath);
}

function notFollowed() {
  return { target: undefined, isConditional: false };
}

it('Reads package.json imports, and warns about each entry it does not follow', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

  const { packageSettings } = getAllPackageSettings({
    filename: FILE_A,
    settings: {
      'import-integrity': {
        mode: 'one-shot',
        packageRootDir: TEST_PACKAGE_DIR,
      },
    },
  });

  const expected: SubpathImports = {
    exact: {
      // The two entries SvelteKit's `sv` scaffolds, here and in `wildcard`
      '#lib': { target: path('src/lib/index.js'), isConditional: false },
      '#folder': { target: path('src/lib'), isConditional: false },
      // A target under outDir names its source under rootDir
      '#outx': { target: path('src/x.js'), isConditional: false },
      '#both': { target: path('src/both-imports.js'), isConditional: false },
      // Conditions give the target the precedence of conditions picks
      '#c': { target: path('src/c-default.js'), isConditional: true },
      // Node.js passes over a `null` in an array
      '#null-first': {
        target: path('src/null-first.js'),
        isConditional: false,
      },
      // Not followed, and still claiming their names
      '#dep': notFollowed(),
      '#cdep': notFollowed(),
      '#up': notFollowed(),
      '#escape': notFollowed(),
      // A key with no `*` takes its target as written, so this names a file
      // whose name holds a `*`
      '#half2': { target: path('src/*.js'), isConditional: false },
      '#unknown': notFollowed(),
    },
    wildcard: [
      {
        keyPrefix: '#lib/',
        keySuffix: '',
        target: [path('src/lib') + sep, ''],
        isConditional: false,
      },
      {
        keyPrefix: '#u/',
        keySuffix: '',
        target: [path('src/u') + sep, '.js'],
        isConditional: false,
      },
      {
        keyPrefix: '#i/',
        keySuffix: '.js',
        target: [path('src/i') + sep, '.js'],
        isConditional: false,
      },
      {
        keyPrefix: '#i/',
        keySuffix: '.css',
        target: [path('src/i') + sep, '.css'],
        isConditional: false,
      },
      // outDir is the whole text before the `*`, and the swap keeps the
      // separator after rootDir
      {
        keyPrefix: '#out/',
        keySuffix: '',
        target: [path('src') + sep, ''],
        isConditional: false,
      },
      // A `null` blocks its names on purpose, so it gets no warning
      {
        keyPrefix: '#internal/private/',
        keySuffix: '',
        target: undefined,
        isConditional: false,
      },
      // The text the key's `*` matches takes the place of each `*` in the
      // target, in no place, one or several
      {
        keyPrefix: '#star/',
        keySuffix: '',
        target: [path('src/star') + sep, '/', '.js'],
        isConditional: false,
      },
      {
        keyPrefix: '#half/',
        keySuffix: '',
        target: [path('src/half.js')],
        isConditional: false,
      },
    ],
  };
  expect(packageSettings?.subpathImports).toEqual(expected);

  // A name in both `paths` and `imports` is kept in both
  expect(packageSettings?.fixedAliases).toEqual({
    '#both': path('src/both-paths.ts'),
  });

  const warnings = warnSpy.mock.calls.map(([message]) => String(message));
  for (const [key, reason] of [
    ['#dep', 'has the target "some-package", which doesn\'t start with "./"'],
    ['#cdep', 'has the target "node:crypto", which doesn\'t start with "./"'],
    ['#up', 'has the target "../outside.js", which doesn\'t start with "./"'],
    ['#escape', 'which is outside the package'],
    ['#unknown', 'has no target for a known Node.js condition'],
    ['#two/*/*', 'has more than one "*" in its key'],
  ]) {
    expect(
      warnings.filter(
        (warning) => warning.includes(`"${key}"`) && warning.includes(reason)
      )
    ).toHaveLength(1);
  }
  expect(warnings).toHaveLength(6);

  warnSpy.mockRestore();
});
