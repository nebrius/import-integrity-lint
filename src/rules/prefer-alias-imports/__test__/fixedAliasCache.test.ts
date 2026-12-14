import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ESLint } from 'eslint';
import { Linter } from 'eslint';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { updateCacheFromFileSystem } from '../../../module/module.js';
import { getAllPackageSettings } from '../../../settings/settings.js';
import { preferAliasImports } from '../rule.js';

// ESLint's rule types and typescript-eslint's don't line up, though the rule
// is the same object at runtime
const plugin = {
  rules: { 'prefer-alias-imports': preferAliasImports },
} as unknown as ESLint.Plugin;

const IMPORTER_CODE = `import { target } from './lib/target';\n`;
const TARGET_CODE = 'export const target = 1;\n';

// The rule works out the file each fixed alias names once per package info.
// These cases add the alias's target after the first lint, through each of the
// two paths that update the cache, and expect the next lint to use the alias.
// The package is built in a temporary directory, so that the target can be
// created during the test.
let packageRootDir: string;
let importerPath: string;
let targetPath: string;
let settings: Record<string, unknown>;
let linter: Linter;

beforeEach(() => {
  packageRootDir = mkdtempSync(join(tmpdir(), 'import-integrity-test-'));
  mkdirSync(join(packageRootDir, '.git'));
  mkdirSync(join(packageRootDir, 'src', 'lib'), { recursive: true });
  writeFileSync(join(packageRootDir, 'package.json'), '{ "name": "app" }');
  importerPath = join(packageRootDir, 'src', 'importer.ts');
  writeFileSync(importerPath, IMPORTER_CODE);
  targetPath = join(packageRootDir, 'src', 'lib', 'target.ts');
  settings = {
    'import-integrity': {
      packageRootDir,
      alias: { '@target': './src/lib/target.ts' },
      mode: 'fix',
    },
  };
  // A file outside the linter's working directory gets no config
  linter = new Linter({ configType: 'flat', cwd: packageRootDir });
});

afterEach(() => {
  rmSync(packageRootDir, { recursive: true, force: true });
});

function lint(filePath: string, code: string) {
  return linter.verify(
    code,
    [
      {
        files: ['**/*.ts'],
        plugins: { 'import-integrity': plugin },
        rules: { 'import-integrity/prefer-alias-imports': 'error' },
        settings,
      },
    ],
    filePath
  );
}

function getMessages(filePath: string, code: string) {
  return lint(filePath, code).map(({ message }) => message);
}

const ALIAS_MESSAGE =
  'Use alias import "@target" instead of relative path "./lib/target"';

it('Uses a fixed alias whose target is first seen in the editor', () => {
  expect(getMessages(importerPath, IMPORTER_CODE)).toEqual([]);

  // A new file, open in the editor and not yet saved
  expect(getMessages(targetPath, TARGET_CODE)).toEqual([]);

  expect(getMessages(importerPath, IMPORTER_CODE)).toEqual([ALIAS_MESSAGE]);
});

it('Uses a fixed alias whose target is created on disk', () => {
  expect(getMessages(importerPath, IMPORTER_CODE)).toEqual([]);

  // A new file written by another program, such as an AI agent, which reaches
  // the cache through the file watcher's sync
  writeFileSync(targetPath, TARGET_CODE);
  const { packageSettings } = getAllPackageSettings({
    filename: importerPath,
    settings,
  });
  if (!packageSettings) {
    throw new Error('packageSettings should be defined');
  }
  updateCacheFromFileSystem({
    repoRootDir: packageSettings.repoRootDir,
    packageRootDir: packageSettings.packageRootDir,
    changes: {
      added: [{ filePath: targetPath, latestUpdatedAt: Date.now() }],
      modified: [],
      deleted: [],
    },
    packageJsons: [],
    packageSettings,
    operationStart: Date.now(),
  });

  expect(getMessages(importerPath, IMPORTER_CODE)).toEqual([ALIAS_MESSAGE]);
});
