import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { getAllPackageSettings } from '../../settings.js';

const PROJECTS_DIR = join(import.meta.dirname, 'project');

function getSettings(projectName: string) {
  const packageRootDir = join(PROJECTS_DIR, projectName);
  const { packageSettings } = getAllPackageSettings({
    filename: join(packageRootDir, 'src', 'index.ts'),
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
  // Includes the "doesn't start with TypeScript's outDir" warning
  expect(warnSpy).not.toHaveBeenCalled();
  return { packageRootDir, packageSettings };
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

const INDEX_ENTRY_POINT = {
  type: 'static',
  subPath: '.',
  filePath: './src/index.ts',
};

it('Maps exports back to source with a rootDir of the config folder', () => {
  const { packageSettings } = getSettings('rootDirDot');
  expect(packageSettings.entryPoints).toEqual([INDEX_ENTRY_POINT]);
});

it('Maps exports back to source from a nested outDir', () => {
  const { packageSettings } = getSettings('nestedOutDir');
  expect(packageSettings.entryPoints).toEqual([INDEX_ENTRY_POINT]);
});

it('Maps exports back to source with rootDir and outDir inherited from a base in the same folder', () => {
  const { packageSettings } = getSettings('sameFolderBase');
  expect(packageSettings.entryPoints).toEqual([INDEX_ENTRY_POINT]);
});

// `${configDir}` is the folder of the config being parsed, the package's, even
// when it is written in a base config in a parent folder
it('Maps exports back to source with rootDir, outDir and paths inherited through ${configDir}', () => {
  const { packageRootDir, packageSettings } = getSettings(
    join('configDirBase', 'pkg')
  );
  expect(packageSettings.entryPoints).toEqual([INDEX_ENTRY_POINT]);
  expect(packageSettings.wildcardAliases).toEqual({
    '@/': join(packageRootDir, 'src/'),
  });
});
