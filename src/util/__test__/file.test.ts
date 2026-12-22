import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  _testOnlyResetFiles,
  convertToUnixishPath,
  findConfigFileIn,
  getDependenciesFromPackageJson,
  getFiles,
  getMonorepoPackages,
  getRelativePathFromRoot,
  isDefaultIgnoredPath,
  isFileIgnored,
  isListedDependency,
  resolveModulePathOnDisk,
  splitPathIntoSegments,
  toAbsoluteAliasTarget,
  toDotRelativePath,
  trimTrailingPathSeparator,
} from '../files.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const ROOT_DIR = resolve(join(import.meta.dirname, '..', '..', '..'));

// Each major monorepo fixture across the test suite intentionally uses a
// different package-manager marker so @manypkg's detection paths all get
// exercised somewhere:
//   - util/.../monorepoDiscovery, monorepoConflict,
//     no-unresolved-imports/.../project,
//     no-unlisted-dependencies/.../project: npm (package-lock.json + workspaces)
//   - module/.../cache/project/monorepo: pnpm (pnpm-workspace.yaml)
//   - module/.../packageInfo/repo/project/monorepo: yarn (yarn.lock + workspaces)
//   - rules/no-unused-package-exports/.../project: lerna (lerna.json)
//   - settings/.../baseConfig/project/singlerepo: bun (bun.lock + workspaces)
//   - settings/.../baseConfig/project/monorepo: rush (rush.json)
// The marker files are load-bearing for detection — keep them in place even
// when they look empty.
beforeEach(() => {
  _testOnlyResetFiles();
});

it('Fetches files asynchronously, respecting ignorePatterns', async () => {
  const files = await getFiles(
    join(TEST_PACKAGE_DIR, 'src'),
    [{ dir: join(TEST_PACKAGE_DIR, 'src'), contents: 'src/c.ts' }],
    [],
    []
  );
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  expect(files.files.map(({ latestUpdatedAt, ...rest }) => rest)).toEqual([
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/a.ts'),
    },
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/b.ts'),
    },
  ]);

  // .ignored.ts is not included in this list, which means this expect also
  // verifies that .ignored.ts is filtered out
  expect(files.packageJsons).toEqual([
    join(TEST_PACKAGE_DIR, 'package.json'),
    join(ROOT_DIR, 'package.json'),
  ]);
});

it('ignoreOverridePatterns overrides .gitignore patterns', async () => {
  // The test package's .gitignore contains 'src/c.ts', so c.ts is ignored by default.
  // First verify that without override, src/c.ts is ignored
  const filesWithoutOverride = await getFiles(
    join(TEST_PACKAGE_DIR, 'src'),
    [{ dir: join(TEST_PACKAGE_DIR, 'src'), contents: 'src/c.ts' }],
    [],
    []
  );
  expect(
    filesWithoutOverride.files.map(({ filePath }) => filePath)
  ).not.toContain(join(TEST_PACKAGE_DIR, 'src/c.ts'));

  // Reset to clear the cached ignore data
  _testOnlyResetFiles();

  // Now verify that ignoreOverridePatterns brings back the ignored file.
  // The override pattern 'src/c.ts' is relative to TEST_PACKAGE_DIR (the package root)
  // to match the .gitignore pattern structure
  const filesWithOverride = await getFiles(
    join(TEST_PACKAGE_DIR, 'src'),
    [{ dir: join(TEST_PACKAGE_DIR, 'src'), contents: 'src/c.ts' }],
    [{ dir: TEST_PACKAGE_DIR, contents: 'src/c.ts' }],
    []
  );
  expect(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    filesWithOverride.files.map(({ latestUpdatedAt, ...rest }) => rest)
  ).toEqual([
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/a.ts'),
    },
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/b.ts'),
    },
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/c.ts'),
    },
  ]);
});

it('ignoreOverridePatterns works with glob patterns', async () => {
  // Verify that a glob pattern in ignoreOverridePatterns works.
  // The .gitignore pattern 'src/c.ts' is overridden by 'src/*.ts' glob
  const files = await getFiles(
    join(TEST_PACKAGE_DIR, 'src'),
    [{ dir: join(TEST_PACKAGE_DIR, 'src'), contents: 'src/c.ts' }],
    [{ dir: TEST_PACKAGE_DIR, contents: 'src/*.ts' }],
    []
  );
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  expect(files.files.map(({ latestUpdatedAt, ...rest }) => rest)).toEqual([
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/a.ts'),
    },
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/b.ts'),
    },
    {
      filePath: join(TEST_PACKAGE_DIR, 'src/c.ts'),
    },
  ]);
});

it('defaultIgnoreOverrides brings back files in overridden dot directories', async () => {
  const files = await getFiles(
    join(TEST_PACKAGE_DIR, 'src'),
    [{ dir: join(TEST_PACKAGE_DIR, 'src'), contents: 'src/c.ts' }],
    [],
    ['.worktrees']
  );
  const filePaths = files.files.map(({ filePath }) => filePath);
  expect(filePaths).toContain(join(TEST_PACKAGE_DIR, 'src/.worktrees/d.ts'));
});

it('defaultIgnoreOverrides brings back dot files overridden by exact name', async () => {
  const files = await getFiles(
    join(TEST_PACKAGE_DIR, 'src'),
    [{ dir: join(TEST_PACKAGE_DIR, 'src'), contents: 'src/c.ts' }],
    [],
    ['.ignored.ts']
  );
  const filePaths = files.files.map(({ filePath }) => filePath);
  expect(filePaths).toContain(join(TEST_PACKAGE_DIR, 'src/.ignored.ts'));
});

it('Applies .gitignore files nested inside the package tree', async () => {
  const files = await getFiles(
    join(TEST_PACKAGE_DIR, 'src'),
    [{ dir: join(TEST_PACKAGE_DIR, 'src'), contents: 'src/c.ts' }],
    [],
    []
  );
  const filePaths = files.files.map(({ filePath }) => filePath);
  // src/nested/.gitignore ignores its sibling sibling.ts
  expect(filePaths).not.toContain(
    join(TEST_PACKAGE_DIR, 'src/nested/sibling.ts')
  );
  expect(filePaths).toContain(join(TEST_PACKAGE_DIR, 'src/a.ts'));
});

// The tree is built in a temporary directory, where a file that is ignored
// exists on every checkout, since nothing has to be committed
describe('Ignored files in a tree', () => {
  let rootDir: string;
  beforeAll(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'import-integrity-test-'));
    mkdirSync(join(rootDir, '.git'));
    const files: Record<string, string> = {
      '.gitignore': '*.gen.ts\n',
      'a.gen.ts': '',
      'kept/.gitignore': '!*.gen.ts\n',
      'kept/b.gen.ts': '',
      'foo/.gitignore': '*.ts\n',
      'foo/ignored.ts': '',
      'foo-bar/kept.ts': '',
      '.hidden/x.ts': '',
      'dist/x.ts': '',
    };
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(rootDir, path)), { recursive: true });
      writeFileSync(join(rootDir, path), contents);
    }
  });
  afterAll(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  async function getFilePaths(
    ignorePatterns: string[] = [],
    ignoreOverridePatterns: string[] = [],
    defaultIgnoreOverrides: string[] = []
  ) {
    const toPatterns = (patterns: string[]) =>
      patterns.map((contents) => ({ dir: rootDir, contents }));
    const { files } = await getFiles(
      rootDir,
      toPatterns(ignorePatterns),
      toPatterns(ignoreOverridePatterns),
      defaultIgnoreOverrides
    );
    return files.map(({ filePath }) => filePath);
  }

  it('Lets a nested .gitignore bring back a file that one above ignores', async () => {
    const filePaths = await getFilePaths();
    expect(filePaths).toContain(join(rootDir, 'kept/b.gen.ts'));
    expect(filePaths).not.toContain(join(rootDir, 'a.gen.ts'));
  });

  it('Applies ignorePatterns over a nested .gitignore, and ignoreOverridePatterns over both', async () => {
    const filePaths = await getFilePaths(['kept/b.gen.ts'], ['a.gen.ts']);
    expect(filePaths).not.toContain(join(rootDir, 'kept/b.gen.ts'));
    expect(filePaths).toContain(join(rootDir, 'a.gen.ts'));
  });

  it('Answers for a file outside the folder the .gitignore files were read up to', async () => {
    // The ignore package throws on a path that starts with `../`
    await getFilePaths();
    expect(
      isFileIgnored(rootDir, join(dirname(rootDir), 'outside.gen.ts'))
    ).toBe(false);
  });

  // A file that is linted is asked about with the same check the files are
  // listed with, so it can't be analyzed when the listing leaves it out
  it('Ignores a file that is ignored by default, whatever the patterns say', async () => {
    const filePaths = await getFilePaths([], ['.hidden/x.ts', 'dist/x.ts']);
    for (const path of ['.hidden/x.ts', 'dist/x.ts']) {
      expect(filePaths).not.toContain(join(rootDir, path));
      expect(isFileIgnored(rootDir, join(rootDir, path))).toBe(true);
    }
  });

  it('Brings back a file that is ignored by default with defaultIgnoreOverrides', async () => {
    const filePaths = await getFilePaths([], [], ['.hidden']);
    expect(filePaths).toContain(join(rootDir, '.hidden/x.ts'));
    expect(isFileIgnored(rootDir, join(rootDir, '.hidden/x.ts'))).toBe(false);
    expect(isFileIgnored(rootDir, join(rootDir, 'dist/x.ts'))).toBe(true);
  });

  it("Doesn't apply a nested .gitignore to a sibling directory that shares its name prefix", async () => {
    // foo/.gitignore ignores *.ts. The path of foo-bar/kept.ts starts with the
    // string `foo`, but kept.ts is not inside foo/
    const filePaths = await getFilePaths();
    expect(filePaths).toContain(join(rootDir, 'foo-bar/kept.ts'));
    expect(filePaths).not.toContain(join(rootDir, 'foo/ignored.ts'));
  });
});

it('Ignores default directories and dot directories', () => {
  // Ordinary paths are analyzed
  expect(
    isDefaultIgnoredPath(join('/home/me/projects/my-repo/src/bar.js'), [])
  ).toBe(false);

  // Dot directories are ignored, whether inside the package or as an ancestor
  expect(
    isDefaultIgnoredPath(join('/home/me/my-repo/src/.generated/bar.js'), [])
  ).toBe(true);
  expect(
    isDefaultIgnoredPath(join('/home/me/.worktrees/my-repo/src/bar.js'), [])
  ).toBe(true);

  // Default ignore directories are ignored
  expect(
    isDefaultIgnoredPath(join('/home/me/my-repo/node_modules/foo'), [])
  ).toBe(true);
  expect(isDefaultIgnoredPath(join('/home/me/my-repo/dist/bar.js'), [])).toBe(
    true
  );
  expect(isDefaultIgnoredPath(join('/home/me/my-repo/build/bar.js'), [])).toBe(
    true
  );
  expect(isDefaultIgnoredPath(join('/home/me/my-repo/out/bar.js'), [])).toBe(
    true
  );
});

it('Exempts directory names listed in defaultIgnoreOverrides', () => {
  // .worktrees is exempted whether it's an ancestor of the checkout or inside
  // the repo (see https://github.com/nebrius/import-integrity-lint/issues/46)
  expect(
    isDefaultIgnoredPath(join('/home/me/.worktrees/my-repo/src/bar.js'), [
      '.worktrees',
    ])
  ).toBe(false);
  expect(
    isDefaultIgnoredPath(
      join('/home/me/my-repo/.worktrees/feat-1/src/bar.js'),
      ['.worktrees']
    )
  ).toBe(false);

  // Other dot directories are still ignored, even alongside an override
  expect(
    isDefaultIgnoredPath(
      join('/home/me/my-repo/.worktrees/feat-1/src/.generated/bar.js'),
      ['.worktrees']
    )
  ).toBe(true);
  expect(
    isDefaultIgnoredPath(join('/home/me/.checkouts/my-repo/src/bar.js'), [
      '.worktrees',
    ])
  ).toBe(true);

  // Default ignore directories are still ignored with an unrelated override
  expect(
    isDefaultIgnoredPath(
      join('/home/me/.worktrees/feat-1/node_modules/foo/bar.js'),
      ['.worktrees']
    )
  ).toBe(true);

  // Default ignore directories can be exempted too
  expect(
    isDefaultIgnoredPath(join('/home/me/my-repo/dist/bar.js'), ['dist'])
  ).toBe(false);

  // Dot files are ignored by default and exemptable by exact name, same as
  // folders
  expect(isDefaultIgnoredPath(join('/home/me/my-repo/src/.env'), [])).toBe(
    true
  );
  expect(
    isDefaultIgnoredPath(join('/home/me/my-repo/src/.env'), ['.env'])
  ).toBe(false);
});

it('Treats a package as listed by its name, and its types package for type-only imports', () => {
  const availableThirdPartyDependencies = new Map([
    [
      join('/repo', 'pkg'),
      ['listed', '@scope/listed', '@types/typed', '@types/scope__typed'],
    ],
  ]);
  const filePath = join('/repo', 'pkg', 'src', 'a.ts');
  function isListed(specifier: string, countTypesPackage: boolean) {
    return isListedDependency({
      availableThirdPartyDependencies,
      filePath,
      specifier,
      countTypesPackage,
    });
  }

  // A package covers itself and its subpaths
  expect(isListed('listed', false)).toBe(true);
  expect(isListed('listed/sub/path', false)).toBe(true);
  expect(isListed('@scope/listed', false)).toBe(true);
  expect(isListed('@scope/listed/sub', false)).toBe(true);
  expect(isListed('listed-not', false)).toBe(false);
  expect(isListed('@scope/listed-not', false)).toBe(false);

  // A types package covers its package and the package's subpaths, scoped
  // packages through `@types/scope__name`, for type-only imports only
  expect(isListed('typed', true)).toBe(true);
  expect(isListed('typed/sub', true)).toBe(true);
  expect(isListed('@scope/typed', true)).toBe(true);
  expect(isListed('@scope/typed/sub', true)).toBe(true);
  expect(isListed('typed', false)).toBe(false);
  expect(isListed('@scope/typed', false)).toBe(false);

  // A package.json covers only the files under its folder
  expect(
    isListedDependency({
      availableThirdPartyDependencies,
      filePath: join('/repo', 'other', 'a.ts'),
      specifier: 'listed',
      countTypesPackage: false,
    })
  ).toBe(false);
});

it('Can split paths into segments', () => {
  expect(splitPathIntoSegments('a/b/c')).toEqual(['a', 'b', 'c']);
  expect(splitPathIntoSegments('C:\\a\\b\\c')).toEqual(['a', 'b', 'c']);
  expect(() => {
    splitPathIntoSegments('a/b\\c');
  }).toThrow('contains both / and \\');
});

it('Can convert to unixish path', () => {
  expect(convertToUnixishPath('a/b/c')).toEqual('a/b/c');
  expect(convertToUnixishPath('/a/b/c')).toEqual('/a/b/c');
  expect(convertToUnixishPath('a\\b\\c')).toEqual('a/b/c');
  expect(convertToUnixishPath('C:\\a\\b\\c')).toEqual('/a/b/c');
});

it('Can format a relative path the way specifiers and exports write it', () => {
  expect(toDotRelativePath('src/a.ts')).toEqual('./src/a.ts');
  expect(toDotRelativePath('src\\a.ts')).toEqual('./src/a.ts');
  expect(toDotRelativePath('../src/a.ts')).toEqual('../src/a.ts');
  expect(toDotRelativePath('..\\src\\a.ts')).toEqual('../src/a.ts');
  expect(toDotRelativePath('..')).toEqual('..');
  expect(toDotRelativePath('')).toEqual('./');
  // A name that starts with a dot is still inside the folder
  expect(toDotRelativePath('.hidden/a.ts')).toEqual('./.hidden/a.ts');
  expect(toDotRelativePath('..a.ts')).toEqual('./..a.ts');
});

it('Can trim trailing path separators', () => {
  expect(trimTrailingPathSeparator('a/b/c')).toEqual('a/b/c');
  expect(trimTrailingPathSeparator('a/b/c/')).toEqual('a/b/c');
  expect(trimTrailingPathSeparator('C:\\a\\b\\c')).toEqual('C:\\a\\b\\c');
  expect(trimTrailingPathSeparator('C:\\a\\b\\c\\')).toEqual('C:\\a\\b\\c');
});

it('Makes an alias target absolute the way tsc reads it', () => {
  const base = join('/', 'base');
  // A trailing separator names only a folder, so it is kept
  expect(toAbsoluteAliasTarget(base, './src/lib/')).toEqual(
    join(base, 'src', 'lib') + sep
  );
  expect(toAbsoluteAliasTarget(base, './src/lib')).toEqual(
    join(base, 'src', 'lib')
  );
  // An absolute target, as TypeScript gives for `${configDir}`, is not joined
  // to the base a second time
  expect(toAbsoluteAliasTarget(base, '/other/src/lib/')).toEqual(
    join('/', 'other', 'src', 'lib') + sep
  );
  // A final `.` or `..` is normalized away, and names no folder
  expect(toAbsoluteAliasTarget(base, './src/lib/..')).toEqual(
    join(base, 'src')
  );
});

it('Can get relative path to root', () => {
  expect(getRelativePathFromRoot(`/base`, '/base/src/a.ts')).toEqual(
    'src/a.ts'
  );
  expect(getRelativePathFromRoot(`/base`, '/base')).toEqual('');
  expect(getRelativePathFromRoot(`/base`, '/src/a.ts')).toEqual('src/a.ts');
  expect(getRelativePathFromRoot(`/base`, 'src/a.ts')).toEqual('src/a.ts');
});

it('Returns one entry per workspace package and finds each package config file', () => {
  const fixtureDir = join(TEST_PACKAGE_DIR, 'monorepoDiscovery');
  const { workspaceRootDir, packages: result } =
    getMonorepoPackages(fixtureDir);

  // The workspace root @manypkg resolved, where the base config is looked for
  expect(workspaceRootDir).toBe(fixtureDir);

  // Sorted by directory per @manypkg's expandPackageGlobsSync.
  expect(result).toHaveLength(3);
  expect(result.map((r) => r.packageRootDir)).toEqual([
    join(fixtureDir, 'packages', 'noConfig'),
    join(fixtureDir, 'packages', 'withJson'),
    join(fixtureDir, 'packages', 'withJsonc'),
  ]);

  // Packages without an import-integrity config have no config file path
  const noConfig = result.find((r) => r.packageRootDir.endsWith('noConfig'));
  expect(noConfig?.configFilePath).toBeUndefined();

  // Both the .json and .jsonc filenames are found
  const withJson = result.find((r) => r.packageRootDir.endsWith('withJson'));
  expect(withJson?.configFilePath).toBe(
    join(fixtureDir, 'packages', 'withJson', 'import-integrity.config.json')
  );
  const withJsonc = result.find((r) => r.packageRootDir.endsWith('withJsonc'));
  expect(withJsonc?.configFilePath).toBe(
    join(fixtureDir, 'packages', 'withJsonc', 'import-integrity.config.jsonc')
  );
});

it('Ignores import-integrity config files outside declared workspace globs', () => {
  const fixtureDir = join(TEST_PACKAGE_DIR, 'monorepoDiscovery');
  const { packages: result } = getMonorepoPackages(fixtureDir);

  expect(result.map((r) => r.packageRootDir)).not.toContain(
    join(fixtureDir, 'notWorkspace')
  );
});

it('Throws when both import-integrity.config.json and .jsonc exist in the same package', () => {
  const fixtureDir = join(TEST_PACKAGE_DIR, 'monorepoConflict');
  expect(() => getMonorepoPackages(fixtureDir)).toThrow(
    `Multiple import-integrity.config.json(c) files found in ${join(fixtureDir, 'packages', 'conflict')}`
  );
});

// @manypkg throws, and Oxlint would swallow the exception, so discovery has to
// exit with a message that says what was being done
it('Exits with context when workspace package discovery fails', () => {
  const fixtureDir = join(TEST_PACKAGE_DIR, 'monorepoMissingName');
  const discover = () => getMonorepoPackages(fixtureDir);
  expect(discover).toThrow(
    `Could not discover the packages of the monorepo at ${fixtureDir}:`
  );
  expect(discover).toThrow('missing the "name" field');
});

it('Throws when both import-integrity.base.json and .jsonc exist in the same directory', () => {
  const fixtureDir = join(TEST_PACKAGE_DIR, 'baseConflict');
  expect(() => findConfigFileIn(fixtureDir, 'base')).toThrow(
    `Multiple import-integrity.base.json(c) files found in ${fixtureDir}`
  );
});

it('Returns the root as a single package when the root has no workspaces config', () => {
  const fixtureDir = join(TEST_PACKAGE_DIR, 'singlePackageRoot');
  const { workspaceRootDir, packages: result } =
    getMonorepoPackages(fixtureDir);

  // Without a workspace there's no workspace root, so no base config
  expect(workspaceRootDir).toBeUndefined();
  expect(result).toHaveLength(1);
  expect(result[0].packageRootDir).toBe(fixtureDir);
  expect(result[0].configFilePath).toBe(
    join(fixtureDir, 'import-integrity.config.json')
  );
});

describe('Files written for one test', () => {
  let tempDir: string;
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'import-integrity-test-'));
  });
  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  // A module path that names a folder with no index file still names the
  // folder, since it exists
  it('Resolves a module path on disk to a folder it names', () => {
    const folder = join(tempDir, 'empty-folder');
    mkdirSync(folder);
    expect(resolveModulePathOnDisk(folder)).toBe(folder);
  });

  it('Warns about a package.json that is not valid JSON, and reads no dependencies from it', () => {
    const packageJsonPath = join(tempDir, 'package.json');
    writeFileSync(packageJsonPath, '{ "dependencies": ');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(getDependenciesFromPackageJson(packageJsonPath)).toEqual([]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain(
      `Failed to parse ${packageJsonPath}`
    );
    warnSpy.mockRestore();
  });
});
