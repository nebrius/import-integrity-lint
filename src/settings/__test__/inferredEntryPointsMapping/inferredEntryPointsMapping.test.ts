import { join } from 'node:path';

import { expect, it } from 'vitest';

import { getAllPackageSettings } from '../../settings.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_INDEX = join(TEST_PACKAGE_DIR, 'src', 'index.ts');

it('Infers entry points by mapping outDir to rootDir, with same-flavor, .ts, and .tsx fallbacks', () => {
  const { packageSettings } = getAllPackageSettings({
    filename: FILE_INDEX,
    settings: {
      'import-integrity': {
        mode: 'one-shot',
        packageRootDir: TEST_PACKAGE_DIR,
      },
    },
  });

  if (!packageSettings) {
    throw new Error('packageSettings should be defined');
  }

  expect(packageSettings.entryPoints).toEqual([
    // .ts substitution from the .js export
    { type: 'static', subPath: '.', filePath: './src/index.ts' },
    // .tsx substitution after .ts substitution misses
    { type: 'static', subPath: './tsx-sub', filePath: './src/comp.tsx' },
    // direct existsSync match without substitution
    { type: 'static', subPath: './direct', filePath: './src/raw.js' },
    // .ts substitution works against non-.js source extensions too
    { type: 'static', subPath: './mjs-sub', filePath: './src/legacy.ts' },
    // .d.ts exports are not used directly (they're compiled artifacts) — they
    // go through the outDir/rootDir mapping like any other compiled path
    { type: 'static', subPath: './decl', filePath: './src/decl.d.ts' },
    // types-only conditional exports map .d.ts → .ts source (the package only
    // declares a `types` condition, so package.ts resolves the export value to
    // the .d.ts path; the dist→src rewrite must strip `.d.ts` cleanly to find
    // the real source).
    {
      type: 'static',
      subPath: './types-only',
      filePath: './src/types-entry.ts',
    },
    // An ESM or CommonJS output maps to the same flavor of TypeScript first,
    // for both the output and its declaration
    { type: 'static', subPath: './esm', filePath: './src/esm.mts' },
    { type: 'static', subPath: './cjs', filePath: './src/cjs.cts' },
    {
      type: 'static',
      subPath: './esm-types-only',
      filePath: './src/esm.mts',
    },
  ]);
});
