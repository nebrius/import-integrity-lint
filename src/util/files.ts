import type { Stats } from 'node:fs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  normalize,
  relative,
  sep,
} from 'node:path';

import { getPackagesSync } from '@manypkg/get-packages';
import type { Ignore } from 'ignore';
import ignore from 'ignore';

import { nativeBinding } from '../native/binding.js';
import type { IgnorePattern } from '../settings/settings.js';
import { findModuleFile } from './code.js';
import { exitWithError, exitWithInternalError } from './error.js';
import { createGitignoreMatcher } from './gitignore.js';
import { debug, warn } from './logging.js';

type PotentialFile = {
  filePath: string;
  stats: Stats;
};

// Remember to update the docs when changing this list (see
// docs/configuration/repo-level-options.md and package-level-options.md)
const DEFAULT_IGNORE_DIRECTORIES = ['node_modules', 'dist', 'build', 'out'];

// Check if a single path component (a folder name or file basename) is ignored
// by default: any name that starts with a dot (e.g. .git, .next) or is in
// DEFAULT_IGNORE_DIRECTORIES, unless it's explicitly overridden
function isDefaultIgnoredSegment(
  segment: string,
  defaultIgnoreOverrides: string[]
) {
  return (
    !defaultIgnoreOverrides.includes(segment) &&
    (segment.startsWith('.') || DEFAULT_IGNORE_DIRECTORIES.includes(segment))
  );
}

// Check if a path should be ignored by default because any of its segments is
// a dot-prefixed name or one of DEFAULT_IGNORE_DIRECTORIES and is not exempted
// via defaultIgnoreOverrides. Its callers are in this file, and it is exported
// so that its cases can be tested without building a package for each.
// eslint-disable-next-line import-integrity/no-test-only-imports
export function isDefaultIgnoredPath(
  path: string,
  defaultIgnoreOverrides: string[]
) {
  return splitPathIntoSegments(path).some((segment) =>
    isDefaultIgnoredSegment(segment, defaultIgnoreOverrides)
  );
}

// The per-package config file, and the base config at the root of a workspace
const CONFIG_FILE_STEMS = {
  config: 'import-integrity.config',
  base: 'import-integrity.base',
};

// Look for a single config file of the given type directly inside dir, as
// either .json or .jsonc. Returns the absolute path if exactly one is present,
// undefined if none, and exits if both filename variants exist in dir.
export function findConfigFileIn(
  dir: string,
  type: keyof typeof CONFIG_FILE_STEMS
): string | undefined {
  const stem = CONFIG_FILE_STEMS[type];
  const configFiles = readdirSync(dir, { withFileTypes: true }).filter(
    (item) => item.name === `${stem}.json` || item.name === `${stem}.jsonc`
  );
  if (configFiles.length === 0) {
    return undefined;
  }
  if (configFiles.length > 1) {
    exitWithError(`Multiple ${stem}.json(c) files found in ${dir}`);
  }
  return join(dir, configFiles[0].name);
}

// @manypkg throws on problems such as a workspace package without a name, or
// a workspace file that can't be parsed. Oxlint swallows exceptions, which
// would leave the plugin running without the package list and failing later
// in a way that doesn't point here, so exit with context instead
function getWorkspacePackages(repoRootDir: string) {
  try {
    return getPackagesSync(repoRootDir);
  } catch (e) {
    exitWithError(
      `Could not discover the packages of the monorepo at ${repoRootDir}: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

// Discover the packages to analyze in a monorepo from its workspace
// configuration, via @manypkg, along with the path to each package's config
// file, if it has one. Also returns the workspace root @manypkg resolved, which
// may sit above repoRootDir, since that's where the base config lives, or
// undefined when there's no workspace. Packages named in ignorePackages are left
// out entirely.
export function getMonorepoPackages(
  repoRootDir: string,
  ignorePackages: string[] = []
) {
  const { rootDir, packages, tool } = getWorkspacePackages(repoRootDir);

  // With no workspace configuration, @manypkg falls back to analyzing the root
  // as the only package. There's no workspace root then, so no base config,
  // the same as for a single package outside a workspace
  const workspaceRootDir = tool.type === 'root' ? undefined : rootDir;
  if (!workspaceRootDir) {
    debug(
      `No workspace found at or above ${repoRootDir}, so the root is analyzed as the only package and no base config applies`
    );
  }

  const monorepoPackages: {
    packageRootDir: string;
    configFilePath: string | undefined;
  }[] = [];
  debug('Packages to analyze:');
  for (const { dir, packageJson } of packages) {
    if (ignorePackages.includes(packageJson.name)) {
      continue;
    }
    debug(`  ${relative(repoRootDir, dir)}`);
    monorepoPackages.push({
      packageRootDir: dir,
      configFilePath: findConfigFileIn(dir, 'config'),
    });
  }

  if (ignorePackages.length > 0) {
    debug(`Ignored packages: ${ignorePackages.join(', ')}`);
  }
  for (const name of ignorePackages) {
    if (!packages.some(({ packageJson }) => packageJson.name === name)) {
      warn(
        `Package "${name}" in ignorePackages was not found in the workspace`
      );
    }
  }

  return { workspaceRootDir, packages: monorepoPackages };
}

export function getFilesSync(
  packageRootDir: string,
  ignorePatterns: IgnorePattern[],
  ignoreOverridePatterns: IgnorePattern[],
  defaultIgnoreOverrides: string[]
): { files: Array<{ filePath: string }>; packageJsons: string[] } {
  // Find all package.json files between packageRootDir and the file system root, since
  // Node.js will always look this far for dependencies
  const parentPackageJsons: string[] = [];
  let currentDir = packageRootDir;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  while (true) {
    const dirContents = readdirSync(currentDir);
    if (dirContents.includes('package.json')) {
      parentPackageJsons.push(join(currentDir, 'package.json'));
    }
    const nextDir = dirname(currentDir);
    if (nextDir === currentDir) {
      break;
    }
    currentDir = nextDir;
  }

  if (nativeBinding) {
    return buildFileListNatively(
      packageRootDir,
      parentPackageJsons,
      ignorePatterns,
      ignoreOverridePatterns,
      defaultIgnoreOverrides
    );
  }

  // Read in the files and their stats, and filter out directories
  const potentialFiles = getPotentialFilesList(
    packageRootDir,
    defaultIgnoreOverrides
  )
    // Stats will be used for multiple checks later, so we want to cache it now.
    // Unfortunately we need more than what {withFileTypes: true} provides, so
    // we still need to call statSync separately
    .map((filePath) => ({ filePath, stats: statSync(filePath) }))

    // Filter out any directories, so that this is only a file list
    .filter((f) => !f.stats.isDirectory());

  // Return the list of files
  return buildFileList(
    packageRootDir,
    parentPackageJsons,
    ignorePatterns,
    ignoreOverridePatterns,
    defaultIgnoreOverrides,
    potentialFiles
  );
}

export async function getFiles(
  packageRootDir: string,
  ignorePatterns: IgnorePattern[],
  ignoreOverridePatterns: IgnorePattern[],
  defaultIgnoreOverrides: string[]
) {
  // First, read in the files and convert the results to absolute path
  const potentialFilePaths = getPotentialFilesList(
    packageRootDir,
    defaultIgnoreOverrides
  );

  // Now add the stats to each file
  const potentialFiles = (
    await Promise.all(
      potentialFilePaths.map(async (filePath) => {
        const stats = await stat(filePath);
        return { filePath, stats };
      })
    )
  )
    // Filter out any directories, so that this is only a file list
    .filter((f) => !f.stats.isDirectory());

  const parentPackageJsons: string[] = [];
  let currentDir = packageRootDir;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  while (true) {
    const dirContents = await readdir(currentDir);
    if (dirContents.includes('package.json')) {
      parentPackageJsons.push(join(currentDir, 'package.json'));
    }
    const nextDir = dirname(currentDir);
    if (nextDir === currentDir) {
      break;
    }
    currentDir = nextDir;
  }

  // Return the list of files
  return buildFileList(
    packageRootDir,
    parentPackageJsons,
    ignorePatterns,
    ignoreOverridePatterns,
    defaultIgnoreOverrides,
    potentialFiles
  );
}

const WINDOWS_ABSOLUTE_PATH_REGEX = /^[A-Z]:\\/;
// A path that holds both `/` and `\` is indeterminate: Node.js accepts `/` as a
// separator on Windows, so it could be a Windows path or a Unix path with a
// backslash in a name, and the current OS doesn't settle it, since a codebase
// can be checked out on either. Every path conversion goes through here, so
// such a path is handled the same way everywhere.
export function convertToUnixishPath(path: string) {
  if (path.includes('/') && path.includes('\\')) {
    exitWithInternalError(`Path ${path} contains both / and \\`);
  }
  if (WINDOWS_ABSOLUTE_PATH_REGEX.test(path)) {
    path = path.substring(2);
  }
  if (path.includes('\\')) {
    return path.replaceAll('\\', '/');
  }
  return path;
}

/**
 * A relative path, as `path.relative()` or `path.posix.join()` returns one, in
 * the form import specifiers and package.json exports use: `/` separators on
 * every platform, and a leading `./` unless the path climbs out with `../`
 */
export function toDotRelativePath(relativePath: string) {
  const path = convertToUnixishPath(relativePath);
  return path === '..' || path.startsWith('../') ? path : `./${path}`;
}

export function trimTrailingPathSeparator(path: string) {
  if (path.endsWith('/')) {
    return path.slice(0, -1);
  } else if (path.endsWith('\\')) {
    return path.slice(0, -1);
  }
  return path;
}

/**
 * An alias target made absolute against `baseDir`, as tsc reads a `paths`
 * target. The result is native, like the paths of the files analyzed, which
 * targets are matched against exactly. A trailing separator is kept, since a
 * target ending in one names only a folder, and a final `.` or `..` is
 * normalized away.
 */
export function toAbsoluteAliasTarget(baseDir: string, target: string) {
  return isAbsolute(target) ? normalize(target) : join(baseDir, target);
}

export function splitPathIntoSegments(path: string) {
  return convertToUnixishPath(path)
    .split('/')
    .filter((s) => s);
}

/**
 * Resolves an absolute path on disk to the module it names, the way the
 * resolver resolves an import against the files it analyzes (see
 * `findModuleFile`). A folder with no index file resolves to the folder
 * itself. Returns `undefined` if nothing on disk matches.
 */
export function resolveModulePathOnDisk(path: string): string | undefined {
  const isFile = (candidate: string) =>
    statSync(candidate, { throwIfNoEntry: false })?.isFile() ?? false;
  return (
    findModuleFile(path, isFile) ??
    (statSync(path, { throwIfNoEntry: false })?.isDirectory()
      ? path
      : undefined)
  );
}

export function getRelativePathFromRoot(
  packageRootDir: string,
  filePath: string
) {
  const relativePath = filePath.replace(packageRootDir, '');
  if (relativePath.startsWith('/') || relativePath.startsWith('\\')) {
    return relativePath.substring(1);
  }
  return relativePath;
}

// Whether `path` is `dir` itself or inside it. A plain `path.startsWith(dir)`
// also matches a sibling whose name starts the same way, such as `foo-bar/`
// for `foo/`. Pass `separator` for paths that use `/` on every platform, such
// as package.json exports.
export function isPathWithinDir(dir: string, path: string, separator = sep) {
  return (
    path.startsWith(dir) &&
    (path.length === dir.length ||
      // The filesystem root already ends with a separator
      dir.endsWith(separator) ||
      path[dir.length] === separator)
  );
}

type IgnoreEntry = {
  // The directory the ignore patterns are relative to
  dir: string;
  ig: Pick<Ignore, 'ignores'>;
};

// A matcher for patterns in .gitignore syntax. The native binding's matcher
// is the one its file listing decides with.
function createPatternsMatcher(contents: string): IgnoreEntry['ig'] {
  return nativeBinding
    ? new nativeBinding.GitignoreMatcher([''], [contents])
    : ignore().add(contents);
}

type IgnoreData = {
  cache: Map<string, boolean>;
  defaultIgnoreOverrides: string[];
  ignores: IgnoreEntry[];
  overrides: IgnoreEntry[];
  // The folder the .gitignore files were read up to, which the paths given to
  // isGitignored are relative to
  gitignoreRootDir: string;
  isGitignored: (path: string) => boolean;
};

// Map from packageRootDir to ignore data
const ignoreData = new Map<string, IgnoreData>();

// Whether a file is left out of the analysis: ignored by default (see
// isDefaultIgnoredPath), else by ignorePatterns or a .gitignore, unless
// ignoreOverridePatterns brings it back. Files are listed through this, and
// rules ask it about the file they lint, so a file the listing leaves out is
// never added to the cache when it is linted.
export function isFileIgnored(packageRootDir: string, filePath: string) {
  const data = ignoreData.get(packageRootDir);
  if (!data) {
    return true;
  }

  // Get the file from the cache, if it's already cached
  const fileCacheResult = data.cache.get(filePath);
  if (typeof fileCacheResult === 'boolean') {
    return fileCacheResult;
  }

  // A file ignored by default stays ignored whatever the patterns say. Only
  // defaultIgnoreOverrides brings it back
  if (isDefaultIgnoredPath(filePath, data.defaultIgnoreOverrides)) {
    data.cache.set(filePath, true);
    return true;
  }

  // Check override patterns first - if matched, file is NOT ignored
  for (const { dir, ig } of data.overrides) {
    if (isPathWithinDir(dir, filePath) && ig.ignores(relative(dir, filePath))) {
      data.cache.set(filePath, false);
      return false;
    }
  }

  // Check ignore patterns, which apply whatever a .gitignore says
  for (const { dir, ig } of data.ignores) {
    // Patterns are relative to the directory they belong to, so the file is
    // tested relative to it. Files outside of that directory must be skipped,
    // since `ignore` throws on paths that start with `../`
    if (isPathWithinDir(dir, filePath) && ig.ignores(relative(dir, filePath))) {
      data.cache.set(filePath, true);
      return true;
    }
  }

  // Then the .gitignore files, which hold nothing for a file outside the
  // folder they were read up to
  const isIgnored =
    isPathWithinDir(data.gitignoreRootDir, filePath) &&
    data.isGitignored(
      convertToUnixishPath(relative(data.gitignoreRootDir, filePath))
    );
  data.cache.set(filePath, isIgnored);
  return isIgnored;
}

export function _testOnlyResetFiles() {
  ignoreData.clear();
}

export function getDependenciesFromPackageJson(packageJsonPath: string) {
  let packageJsonContents: string;

  // If a package.json file gets moved in just the right order, we sometimes
  // get a race condition where the file is missing due to the move. As such
  // we catch the error and return an empty array.
  try {
    packageJsonContents = readFileSync(packageJsonPath, 'utf-8');
  } catch {
    return [];
  }

  // If the package.json file is invalid JSON, we can't parse it but still need
  // to recover gracefully
  let parsedPackageJson: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    workspaces?: string[];
  };
  try {
    parsedPackageJson = JSON.parse(
      packageJsonContents
    ) as typeof parsedPackageJson;
  } catch (e) {
    warn(
      `Failed to parse ${packageJsonPath}: ${e instanceof Error ? e.message : String(e)}`
    );
    return [];
  }

  const dependencies: string[] = [];
  if (parsedPackageJson.dependencies) {
    dependencies.push(...Object.keys(parsedPackageJson.dependencies));
  }
  if (parsedPackageJson.devDependencies) {
    dependencies.push(...Object.keys(parsedPackageJson.devDependencies));
  }
  if (parsedPackageJson.peerDependencies) {
    dependencies.push(...Object.keys(parsedPackageJson.peerDependencies));
  }
  // bundledDependencies is not read, since npm requires a bundled package to
  // be in dependencies as well
  if (parsedPackageJson.optionalDependencies) {
    dependencies.push(...Object.keys(parsedPackageJson.optionalDependencies));
  }

  return dependencies;
}

// The package a bare specifier names: its first segment, or its first two for
// a scoped name (`react/jsx-runtime` is `react`, `@babel/core/lib/x` is
// `@babel/core`)
function getPackageName(specifier: string) {
  const segments = specifier.split('/');
  return specifier.startsWith('@')
    ? segments.slice(0, 2).join('/')
    : segments[0];
}

// The DefinitelyTyped package for a package: `@types/react` for `react`, and
// `@types/babel__core` for `@babel/core`
function getTypesPackageName(packageName: string) {
  return packageName.startsWith('@')
    ? `@types/${packageName.slice(1).replace('/', '__')}`
    : `@types/${packageName}`;
}

/**
 * Whether a bare specifier names a package listed in a package.json that
 * covers the importing file, either exactly (`react`) or by reaching into it
 * (`react/jsx-runtime`). With `countTypesPackage`, the package's listed
 * DefinitelyTyped package (`@types/react`, `@types/babel__core`) also counts,
 * for imports that only need the package's types.
 */
export function isListedDependency({
  availableThirdPartyDependencies,
  filePath,
  specifier,
  countTypesPackage,
}: {
  availableThirdPartyDependencies: Map<string, string[]>;
  filePath: string;
  specifier: string;
  countTypesPackage: boolean;
}) {
  const packageName = getPackageName(specifier);
  const typesPackageName = countTypesPackage
    ? getTypesPackageName(packageName)
    : undefined;
  for (const [dir, dependencies] of availableThirdPartyDependencies) {
    if (
      isPathWithinDir(dir, filePath) &&
      (dependencies.includes(packageName) ||
        (typesPackageName !== undefined &&
          dependencies.includes(typesPackageName)))
    ) {
      return true;
    }
  }
  return false;
}

// Get a potential list of files, skipping directories that are ignored by
// default (see isDefaultIgnoredSegment) during traversal, since some of them
// contain lots of files and we always want to ignore them early on for perf
// reasons. Waiting to check against ignores incurs a big perf hit due to the
// more complex and Regex based logic of ignores.
function getPotentialFilesList(
  packageRootDir: string,
  defaultIgnoreOverrides: string[]
): string[] {
  const potentialFilesList: string[] = [];

  const dirContents = readdirSync(packageRootDir, {
    withFileTypes: true,
  });
  // Node doesn't document the order readdir returns entries in (libuv happens
  // to sort on Unix; elsewhere it is whatever the filesystem hands back). Sort
  // so the file list, and with it the order of every importedBy list, is the
  // same on every platform. Names within a directory are unique, so no ties.
  dirContents.sort((a, b) => (a.name < b.name ? -1 : 1));

  for (const content of dirContents) {
    if (!content.isDirectory()) {
      potentialFilesList.push(join(packageRootDir, content.name));
    } else if (!isDefaultIgnoredSegment(content.name, defaultIgnoreOverrides)) {
      potentialFilesList.push(
        ...getPotentialFilesList(
          join(packageRootDir, content.name),
          defaultIgnoreOverrides
        )
      );
    }
  }

  return potentialFilesList;
}

// The file list, from the native binding's listing, which walks the package
// on every core and decides what is ignored as `isFileIgnored` does. Each
// answer goes into the cache `isFileIgnored` reads, as it does when that
// function decides, so the rules get the listing's answer for a file they lint.
function buildFileListNatively(
  packageRootDir: string,
  parentPackageJsons: string[],
  ignorePatterns: IgnorePattern[],
  ignoreOverridePatterns: IgnorePattern[],
  defaultIgnoreOverrides: string[]
) {
  /* istanbul ignore if */
  if (!nativeBinding) {
    exitWithInternalError('The native binding is not loaded');
  }
  const listing = nativeBinding.listFiles({
    root: packageRootDir,
    defaultIgnoreOverrides,
    ignorePatterns,
    ignoreOverridePatterns,
  });
  const potentialFilePaths =
    listing.paths === '' ? [] : listing.paths.split('\0');

  initializeIgnores(
    packageRootDir,
    ignorePatterns,
    ignoreOverridePatterns,
    defaultIgnoreOverrides,
    potentialFilePaths
  );
  const cache = ignoreData.get(packageRootDir)?.cache;
  /* istanbul ignore if */
  if (!cache) {
    exitWithInternalError(`No ignore data for ${packageRootDir}`);
  }

  const files: Array<{ filePath: string }> = [];
  const packageJsons: string[] = [...parentPackageJsons];
  for (let i = 0; i < potentialFilePaths.length; i++) {
    const filePath = potentialFilePaths[i];
    if (basename(filePath) === 'package.json') {
      packageJsons.push(filePath);
    }
    // An answer given before this listing stands, as it does for the
    // TypeScript listing
    let isIgnored = cache.get(filePath);
    if (isIgnored === undefined) {
      isIgnored = listing.ignored[i] === 1;
      cache.set(filePath, isIgnored);
    }
    if (!isIgnored) {
      files.push({ filePath });
    }
  }

  return { files, packageJsons };
}

function buildFileList(
  packageRootDir: string,
  parentPackageJsons: string[],
  ignorePatterns: IgnorePattern[],
  ignoreOverridePatterns: IgnorePattern[],
  defaultIgnoreOverrides: string[],
  potentialFiles: PotentialFile[]
) {
  // Create the ignore instances for use in filtering
  initializeIgnores(
    packageRootDir,
    ignorePatterns,
    ignoreOverridePatterns,
    defaultIgnoreOverrides,
    potentialFiles.map(({ filePath }) => filePath)
  );

  // Filter out ignored files
  const files: Array<{
    filePath: string;
    latestUpdatedAt: number;
  }> = [];
  const packageJsons: string[] = [...parentPackageJsons];
  for (const { filePath, stats } of potentialFiles) {
    if (basename(filePath) === 'package.json') {
      packageJsons.push(filePath);
    }
    if (isFileIgnored(packageRootDir, filePath)) {
      continue;
    }
    files.push({
      filePath,
      latestUpdatedAt: stats.mtimeMs,
    });
  }

  return { files, packageJsons };
}

function initializeIgnores(
  packageRootDir: string,
  ignorePatterns: IgnorePattern[],
  ignoreOverridePatterns: IgnorePattern[],
  defaultIgnoreOverrides: string[],
  potentialFilePaths: string[]
) {
  if (ignoreData.has(packageRootDir)) {
    return;
  }

  // First, we need to traverse up the folder tree until we find the git root
  // folder. We're often operating in a package where `packageRootDir` is a `src`
  // folder, or even in a monorepo. In these cases, there is likely a gitignore
  // file(s) futher up the tree
  const extraIgnoreFiles: string[] = [];
  let currentDir = packageRootDir;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  while (true) {
    const currentDirContents = readdirSync(currentDir);
    if (currentDirContents.includes('.gitignore')) {
      extraIgnoreFiles.push(join(currentDir, '.gitignore'));
    }
    // If we found the git root folder, bail
    if (currentDirContents.includes('.git')) {
      break;
    }
    const nextDir = dirname(currentDir);
    // If we're at the root folder of the file system, bail. Note: we do the
    // check this way to support both UNIX and Windows filesystems
    if (nextDir === currentDir) {
      break;
    }
    currentDir = nextDir;
  }
  const gitignoreRootDir = currentDir;

  // Read in every .gitignore, keyed by its folder relative to where the walk
  // stopped, in the form patterns use: those above packageRootDir, and those
  // the traversal found inside it. Both find packageRootDir's own .gitignore,
  // so deduplicate
  const gitignores = new Map<string, string>();
  for (const filePath of new Set([
    ...extraIgnoreFiles,
    ...potentialFilePaths.filter(
      (filePath) => basename(filePath) === '.gitignore'
    ),
  ])) {
    gitignores.set(
      splitPathIntoSegments(relative(gitignoreRootDir, dirname(filePath))).join(
        '/'
      ),
      readFileSync(filePath, 'utf-8')
    );
  }

  ignoreData.set(packageRootDir, {
    defaultIgnoreOverrides,
    ignores: ignorePatterns.map((i) => ({
      dir: i.dir,
      ig: createPatternsMatcher(i.contents),
    })),
    overrides: ignoreOverridePatterns.map((i) => ({
      dir: i.dir,
      ig: createPatternsMatcher(i.contents),
    })),
    gitignoreRootDir,
    isGitignored: createGitignoreMatcher(gitignores),
    cache: new Map<string, boolean>(),
  });
}
