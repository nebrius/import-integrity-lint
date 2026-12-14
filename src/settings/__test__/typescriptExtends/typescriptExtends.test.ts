import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { getAllPackageSettings } from '../../settings.js';

const PROJECTS_DIR = join(import.meta.dirname, 'project');

// The tsconfig's `extends` chain is read by TypeScript's own config parser, so
// these follow what tsc does
function getSettings(projectName: string, fileName = 'src/a.ts') {
  const packageRootDir = join(PROJECTS_DIR, projectName);
  const { packageSettings } = getAllPackageSettings({
    filename: join(packageRootDir, fileName),
    settings: {
      'import-integrity': {
        mode: 'one-shot',
        packageRootDir,
      },
    },
  });
  if (!packageSettings) {
    throw new Error('packageSettings should be defined');
  }
  return {
    packageRootDir,
    wildcardAliases: packageSettings.wildcardAliases,
    fixedAliases: packageSettings.fixedAliases,
  };
}

function spyOnWarnings() {
  return vi.spyOn(console, 'warn').mockImplementation(() => {});
}
let warnSpy: ReturnType<typeof spyOnWarnings>;
beforeEach(() => {
  warnSpy = spyOnWarnings();
});
afterEach(() => {
  warnSpy.mockRestore();
});
function getWarnings() {
  return warnSpy.mock.calls.map(([msg]) => msg as string);
}

it('Resolves paths from one base against a baseUrl inherited from another', () => {
  const { packageRootDir, wildcardAliases, fixedAliases } = getSettings(
    'arrayExtends',
    'src/x.ts'
  );
  expect(wildcardAliases).toEqual({
    '@/': join(packageRootDir, 'src/'),
  });
  expect(fixedAliases).toEqual({
    '@x': join(packageRootDir, 'src', 'x.ts'),
  });
  expect(getWarnings()).toEqual([]);
});

it('Follows extends written without .json', () => {
  const { packageRootDir, wildcardAliases } = getSettings('noJsonExtension');
  expect(wildcardAliases).toEqual({
    '@/': join(packageRootDir, 'src/'),
  });
  expect(getWarnings()).toEqual([]);
});

// The bound on aliases used to be the folder of the config that declared them
// when the child declared no rootDir, which dropped these
it('Keeps paths inherited from a base in another folder', () => {
  const { packageRootDir, wildcardAliases } = getSettings('baseInOtherFolder');
  expect(wildcardAliases).toEqual({
    '@pkg/': join(packageRootDir, 'src/'),
  });
});

it('Warns about a base config with a syntax error and keeps the child paths', () => {
  const { packageRootDir, wildcardAliases } = getSettings('syntaxError');
  expect(wildcardAliases).toEqual({
    '@/': join(packageRootDir, 'src/'),
  });
  const warnings = getWarnings();
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain(join(packageRootDir, 'base.json'));
});

it('Warns about a circular extends and keeps the config own paths', () => {
  const { packageRootDir, wildcardAliases } = getSettings('circular');
  expect(wildcardAliases).toEqual({
    '@/': join(packageRootDir, 'src/'),
  });
  const warnings = getWarnings();
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain('Circularity');
});

it('Warns about each extends target that cannot be found', () => {
  const { packageRootDir, wildcardAliases } = getSettings('missingExtends');
  expect(wildcardAliases).toEqual({
    '@/': join(packageRootDir, 'src/'),
  });
  const warnings = getWarnings();
  expect(warnings).toHaveLength(2);
  expect(warnings.some((m) => m.includes('missing.json'))).toBe(true);
  expect(warnings.some((m) => m.includes('no-such-package'))).toBe(true);
});

// A wildcard is a string substitution, so its target may end in a filename
// prefix. A target in a folder that doesn't exist yet is kept with a warning,
// as tsc keeps it. A `*` anywhere but the end, or on one side only, is not
// supported, and the entry is dropped with a warning instead of ending the run.
it('Keeps a wildcard target that ends in a filename prefix', () => {
  const { packageRootDir, wildcardAliases, fixedAliases } = getSettings(
    'wildcardTargets',
    'src/icon-star.ts'
  );
  expect(wildcardAliases).toEqual({
    'icons/': join(packageRootDir, 'src', 'icon-'),
    'gone/': join(packageRootDir, 'missing', 'icon-'),
  });
  expect(fixedAliases).toEqual({});
  const warnings = getWarnings();
  expect(warnings).toHaveLength(5);
  for (const symbol of [
    '"gone/*"',
    'typed/*',
    'one-sided/*',
    '@/*.js',
    'fixed-key',
  ]) {
    expect(warnings.some((m) => m.includes(symbol))).toBe(true);
  }
});

// tsconfig's rootDir no longer bounds aliases, and packageRootDir still does
it('Drops a tsconfig alias whose target is outside packageRootDir', () => {
  const { packageRootDir, wildcardAliases } = getSettings(
    join('outsidePackage', 'pkg')
  );
  expect(wildcardAliases).toEqual({
    '@/': join(packageRootDir, 'src/'),
  });
});
