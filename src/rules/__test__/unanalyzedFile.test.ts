import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';

import type { ESLint } from 'eslint';
import { Linter } from 'eslint';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { noUnresolvedImports } from '../no-unresolved-imports/rule.js';
import { noUnusedExports } from '../no-unused-exports/rule.js';

// Two rules, since each one asks about every file. ESLint's rule types and
// typescript-eslint's don't line up, though the rules are the same objects at
// runtime
const plugin = {
  rules: {
    'no-unresolved-imports': noUnresolvedImports,
    'no-unused-exports': noUnusedExports,
  },
} as unknown as ESLint.Plugin;

// What `a.js` holds in every project below, and the report it gets when it is
// analyzed
const CODE = `import { gone } from './b.js';\n`;
const REPORT = 'Import "gone" does not point to a valid first party export';

const warnSpy = vi.spyOn(console, 'warn');
const debugSpy = vi.spyOn(console, 'debug');

let tempDir: string;
let linter: Linter;

beforeEach(() => {
  // The temp folder is itself behind a symlink on macOS
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'import-integrity-test-')));
  linter = new Linter({ configType: 'flat', cwd: tempDir });
  warnSpy.mockReset().mockImplementation(() => {});
  debugSpy.mockReset().mockImplementation(() => {});

  writeFiles({
    // A package on its own
    'single/.git/HEAD': '',
    'single/package.json': '{ "name": "single" }',
    'single/src/a.js': CODE,
    'single/src/b.js': '',
    'single/src/c.js': CODE,
    'single/dist/a.js': CODE,
    // A monorepo
    'mono/.git/HEAD': '',
    'mono/package.json':
      '{ "name": "mono", "private": true, "workspaces": ["apps/*", "packages/*"] }',
    'mono/package-lock.json': '{}',
    'mono/scripts/a.js': CODE,
    'mono/apps/web/package.json': '{ "name": "web" }',
    'mono/apps/web/a.js': CODE,
    'mono/apps/web/b.js': '',
    'mono/packages/one/package.json': '{ "name": "one" }',
    'mono/packages/one/a.js': CODE,
    'mono/packages/one/b.js': '',
    // Neither
    'other/a.js': CODE,
  });
  link('single', 'single-link');
  link('single', 'single-link-2');
  link('mono', 'mono-link');
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

function writeFiles(files: Record<string, string>) {
  for (const [path, contents] of Object.entries(files)) {
    const filePath = join(tempDir, path);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents);
  }
}

function link(target: string, path: string) {
  // A junction needs no special rights on Windows. Elsewhere the type is
  // ignored
  symlinkSync(join(tempDir, target), join(tempDir, path), 'junction');
}

function lint(settings: Record<string, unknown>, path: string) {
  return linter
    .verify(
      CODE,
      [
        {
          files: ['**/*.js', '**/*.vue'],
          plugins: { 'import-integrity': plugin },
          rules: {
            'import-integrity/no-unresolved-imports': 'error',
            'import-integrity/no-unused-exports': 'error',
          },
          settings: { 'import-integrity': { mode: 'one-shot', ...settings } },
        },
      ],
      join(tempDir, path)
    )
    .map(({ message }) => message);
}

const getWarnings = () =>
  warnSpy.mock.calls.map(([message]) => String(message));

// The debug lines about files that aren't analyzed, among everything else the
// debug log holds
const getExplanations = () =>
  debugSpy.mock.calls
    .map(([message]) => String(message))
    .filter((message) => message.includes(' is not analyzed, because '));

describe('The warning about a symlink', () => {
  it.each([
    {
      name: 'the file goes through a symlink',
      setting: 'packageRootDir',
      root: 'single',
      path: 'single-link/src/a.js',
      realRoot: 'single',
      realPath: 'single/src/a.js',
    },
    {
      name: 'the root goes through a symlink',
      setting: 'packageRootDir',
      root: 'single-link',
      path: 'single/src/a.js',
      realRoot: 'single',
      realPath: 'single/src/a.js',
    },
    {
      name: 'the root and the file go through different symlinks',
      setting: 'packageRootDir',
      root: 'single-link',
      path: 'single-link-2/src/a.js',
      realRoot: 'single',
      realPath: 'single/src/a.js',
    },
    {
      name: 'the root of a package is written with `..`',
      setting: 'packageRootDir',
      root: ['single', 'src', '..'].join(sep),
      path: 'single-link/src/a.js',
      realRoot: 'single',
      realPath: 'single/src/a.js',
    },
    {
      name: 'the root of a monorepo is written with `..`',
      setting: 'monorepoRootDir',
      root: ['mono', 'scripts', '..'].join(sep),
      path: 'mono-link/packages/one/a.js',
      realRoot: 'mono',
      realPath: 'mono/packages/one/a.js',
    },
    {
      // Every package of the workspace is analyzed, whichever of its folders
      // the root is
      name: 'the package is in the workspace but outside the root',
      setting: 'monorepoRootDir',
      root: join('mono', 'apps'),
      path: 'mono-link/packages/one/a.js',
      realRoot: 'mono/apps',
      realPath: 'mono/packages/one/a.js',
    },
  ])(
    'gives both real paths when $name',
    ({ setting, root, path, realRoot, realPath }) => {
      // Not joined, which would take the `..` out
      const rootDir = `${tempDir}${sep}${root}`;
      expect(lint({ [setting]: rootDir }, path)).toEqual([]);
      expect(getWarnings()).toEqual([
        `[Warn] import-integrity: Files such as ${join(tempDir, path)} aren't analyzed, because a symlink makes their paths differ from the root in your settings, ${join(tempDir, root)}. Use real paths for both: ${join(tempDir, realRoot)} in your settings, and ${join(tempDir, realPath)} for this file, by opening or linting the project at its real path`,
      ]);

      // Doing what it says gets the file analyzed
      expect(lint({ [setting]: join(tempDir, realRoot) }, realPath)).toEqual([
        REPORT,
      ]);
    }
  );

  it('is given once for each root, whatever the number of files', () => {
    const settings = { packageRootDir: join(tempDir, 'single') };
    lint(settings, 'single-link/src/a.js');
    lint(settings, 'single-link/src/c.js');
    expect(getWarnings()).toHaveLength(1);

    // Such as a second folder open in the same editor
    lint({ monorepoRootDir: join(tempDir, 'mono') }, 'mono-link/apps/web/a.js');
    expect(getWarnings()).toHaveLength(2);
    expect(getWarnings()[1]).toContain(join(tempDir, 'mono/apps/web/a.js'));
  });

  it('is not given when the root and the file go through the same symlink', () => {
    expect(
      lint(
        { packageRootDir: join(tempDir, 'single-link') },
        'single-link/src/a.js'
      )
    ).toEqual([REPORT]);
    expect(getWarnings()).toEqual([]);
  });

  it('is not given for a root written with `..`, whose files are analyzed', () => {
    const packageRootDir = [tempDir, 'single', 'src', '..'].join(sep);
    expect(lint({ packageRootDir }, 'single/src/a.js')).toEqual([REPORT]);
    expect(getWarnings()).toEqual([]);
  });

  it.each([
    ['is outside the root, with no symlink', 'other/a.js'],
    ['is ignored at its real path', 'single-link/dist/a.js'],
    ["isn't on disk", 'single-link/src/unsaved.js'],
  ])('is not given for a file that %s', (_name, path) => {
    expect(lint({ packageRootDir: join(tempDir, 'single') }, path)).toEqual([]);
    expect(getWarnings()).toEqual([]);
  });

  it.each([
    ['is in the root but in no package', 'mono/scripts/a.js'],
    ['goes through a symlink inside the root', 'mono/linked/a.js'],
  ])('is not given for a file that %s', (_name, path) => {
    link('mono/packages/one', 'mono/linked');
    expect(lint({ monorepoRootDir: join(tempDir, 'mono') }, path)).toEqual([]);
    expect(getWarnings()).toEqual([]);
  });
});

describe('The debug log', () => {
  it.each([
    {
      name: 'is in no package',
      path: 'other/a.js',
      reason: () =>
        `it is in none of the packages analyzed for the root ${join(tempDir, 'single')}`,
    },
    {
      name: 'is ignored',
      path: 'single/dist/a.js',
      reason: () =>
        'it is ignored by default, or by ignorePatterns or .gitignore',
    },
    {
      // As ESLint passes on a path whose letter case differs from the disk
      name: "isn't one of the package's files",
      path: 'single/src/A.js',
      reason: () =>
        `it isn't among the files listed in ${join(tempDir, 'single')}`,
    },
    {
      name: "isn't JavaScript or TypeScript",
      path: 'single/src/a.vue',
      reason: () => 'it is not a JavaScript or TypeScript file',
    },
  ])('explains a file that $name, once', ({ path, reason }) => {
    writeFiles({ 'single/src/a.vue': '' });
    lint({ packageRootDir: join(tempDir, 'single'), debugLogging: true }, path);
    expect(getExplanations()).toEqual([
      `[Debug] import-integrity: ${join(tempDir, path)} is not analyzed, because ${reason()}`,
    ]);
  });

  it('does not explain a file that is analyzed, or that has a syntax error', () => {
    writeFiles({ 'single/src/c.js': 'export const = 1;\n' });
    const settings = {
      packageRootDir: join(tempDir, 'single'),
      debugLogging: true,
    };
    expect(lint(settings, 'single/src/a.js')).toEqual([REPORT]);
    expect(lint(settings, 'single/src/c.js')).toEqual([]);
    expect(getExplanations()).toEqual([]);

    // The parser's own line covers it
    expect(debugSpy).toHaveBeenCalledWith(
      `[Debug] import-integrity: ${join(tempDir, 'single/src/c.js')} contains syntax errors and cannot be analyzed until it changes`
    );
  });

  it('is empty unless debugLogging is on', () => {
    lint({ packageRootDir: join(tempDir, 'single') }, 'other/a.js');
    expect(debugSpy).not.toHaveBeenCalled();
  });
});
