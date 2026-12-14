import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { ESLint } from 'eslint';
import { Linter } from 'eslint';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { noUnusedExports } from '../no-unused-exports/rule.js';

// ESLint's rule types and typescript-eslint's don't line up, though the rule
// is the same object at runtime
const plugin = {
  rules: { 'no-unused-exports': noUnusedExports },
} as unknown as ESLint.Plugin;

// A file that is ignored by default is never analyzed, so linting it reports
// nothing and leaves it out of the graph. These lint in `fix` mode, where the
// cache takes in a file it hasn't seen as one the editor just created, which is
// how an ignored file used to get in. The package is built in a temporary
// directory, so that it can sit inside a folder that is ignored by default.
let rootDir: string;
let linter: Linter;
const contentsByPath = new Map<string, string>();

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'import-integrity-test-'));
  mkdirSync(join(rootDir, '.git'));
  contentsByPath.clear();
  // A file outside the linter's working directory gets no config
  linter = new Linter({ configType: 'flat', cwd: rootDir });
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

function writeFiles(files: Record<string, string>) {
  for (const [path, contents] of Object.entries(files)) {
    const filePath = join(rootDir, path);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents);
    contentsByPath.set(filePath, contents);
  }
}

function getMessages(
  packageRootDir: string,
  path: string,
  defaultIgnoreOverrides: string[] = []
) {
  const filePath = join(rootDir, path);
  return linter
    .verify(
      contentsByPath.get(filePath) ?? '',
      [
        {
          files: ['**/*.js'],
          plugins: { 'import-integrity': plugin },
          rules: { 'import-integrity/no-unused-exports': 'error' },
          settings: {
            'import-integrity': {
              packageRootDir,
              defaultIgnoreOverrides,
              mode: 'fix',
            },
          },
        },
      ],
      filePath
    )
    .map(({ message }) => message);
}

const unused = (name: string) =>
  `Export "${name}" must be imported in another file`;

describe('A file ignored by default inside a package', () => {
  // Each ignored file imports `used` and has a default export of its own
  it.each([
    ['it is in a dot folder', '.hidden/tool.js', '../src/used.js'],
    ['it is in dist', 'dist/tool.js', '../src/used.js'],
    ['its name starts with a dot', 'src/.tool.js', './used.js'],
  ])('is not analyzed when %s', (_description, path, specifier) => {
    writeFiles({
      'package.json': '{ "name": "app" }',
      'src/used.js': 'export const used = 1;\n',
      [path]: `import { used } from '${specifier}';\nexport default function tool() {\n  return used;\n}\n`,
    });

    expect(getMessages(rootDir, path)).toEqual([]);

    // The ignored file's import doesn't count as a use
    expect(getMessages(rootDir, 'src/used.js')).toEqual([unused('used')]);
  });

  it('is analyzed when defaultIgnoreOverrides names its folder', () => {
    writeFiles({
      'package.json': '{ "name": "app" }',
      'src/used.js': 'export const used = 1;\n',
      '.hidden/tool.js': `import { used } from '../src/used.js';\nexport default function tool() {\n  return used;\n}\n`,
    });

    expect(getMessages(rootDir, '.hidden/tool.js', ['.hidden'])).toEqual([
      unused('default'),
    ]);
    expect(getMessages(rootDir, 'src/used.js', ['.hidden'])).toEqual([]);
  });
});

describe('A package inside a folder ignored by default', () => {
  // Such as a git worktree checked out in a dot folder
  const PACKAGE = join('.worktrees', 'app');

  beforeEach(() => {
    writeFiles({
      [join(PACKAGE, 'package.json')]: '{ "name": "app" }',
      [join(PACKAGE, 'src', 'a.js')]: 'export const a = 1;\n',
    });
  });

  it('is not analyzed', () => {
    expect(
      getMessages(join(rootDir, PACKAGE), join(PACKAGE, 'src', 'a.js'))
    ).toEqual([]);
  });

  it('is analyzed when defaultIgnoreOverrides names the folder', () => {
    expect(
      getMessages(join(rootDir, PACKAGE), join(PACKAGE, 'src', 'a.js'), [
        '.worktrees',
      ])
    ).toEqual([unused('a')]);
  });
});
