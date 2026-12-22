import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { Ignore } from 'ignore';
import ignore from 'ignore';

import type { GenericContext } from '../types/context.js';
import {
  escapeRegExp,
  isDeclarationFile,
  isRelativeSpecifier,
} from '../util/code.js';
import { exitWithError, exitWithInternalError } from '../util/error.js';
import {
  getMonorepoPackages,
  isPathWithinDir,
  toAbsoluteAliasTarget,
} from '../util/files.js';
import { getSubpathEntry } from '../util/getSubpathEntry.js';
import { debug, warn } from '../util/logging.js';
import { getInferredFrameworkImportedFiles } from './framework.js';
import type { SubpathImports } from './package.js';
import { getPackageJsonSettings, mapOutDirToRootDir } from './package.js';
import { getTypeScriptSettings } from './typescript.js';
import type { PackageSettings, RepoUserSettings } from './user.js';
import {
  getRepoRootDir,
  getUserRepoSettings,
  layerPackageSettings,
  readBaseSettings,
  readPackageConfigFile,
} from './user.js';

export type IgnorePattern = {
  dir: string;
  contents: string;
};

export type ParsedPackageSettings = Omit<
  PackageSettings,
  | 'ignorePatterns'
  | 'ignoreOverridePatterns'
  | 'defaultIgnoreOverrides'
  | 'wildcardAliases'
  | 'fixedAliases'
  | 'entryPoints'
  | 'testFilePatterns'
> & {
  ignorePatterns: IgnorePattern[];
  ignoreOverridePatterns: IgnorePattern[];
  defaultIgnoreOverrides: string[];
  wildcardAliases: Record<string, string>;
  fixedAliases: Record<string, string>;
  subpathImports: SubpathImports;
  entryPoints: Array<
    | { type: 'dynamic'; subPathPattern: string; filePattern: RegExp }
    | { type: 'static'; subPath: string; filePath: string }
  >;
  externallyImported: Array<{ file: Ignore }>;
  testFilePatterns: string[];
  packageName: string | undefined;
};

export type ParsedRepoSettings = Exclude<RepoUserSettings, 'mode'> & {
  mode: 'editor' | 'fix' | 'one-shot';
  editorUpdateRate: number;
};

// Honestly the process.argv stuff isn't worth the effort to test, since it
// involves mocking process.argv, which is a pain.
/* istanbul ignore next */
function argsInclude(strs: string[]) {
  for (const str of strs) {
    if (process.argv.some((arg) => arg.includes(str))) {
      return true;
    }
  }
  return false;
}
/* istanbul ignore next */
const DEFAULT_MODE =
  // For ESLint we see the original executable path and sniff for the editor
  process.argv[0].includes('Visual Studio Code') ||
  process.argv[0].includes('Cursor') ||
  process.argv[0].includes('Windsurf') ||
  process.argv[0].includes('Devin') ||
  // For Oxlint it's run in a subprocess, so we look for the lsp flag
  process.argv.includes('--lsp')
    ? 'editor'
    : argsInclude(['--fix', '--fix-dry-run', '--fix-type'])
      ? 'fix'
      : 'one-shot';

// The packages of every known repo, keyed by package root. A repo's packages
// are all added at once, when its settings are built, so a file is in one of
// them or in none.
const knownPackages = new Map<string, { settings: ParsedPackageSettings }>();

// Every repo whose settings are built, keyed by the root its settings name
const knownRepos = new Map<
  string,
  { settings: ParsedRepoSettings; refresh: boolean }
>();

// Used for tests
export function _testOnlyResetAllSettings() {
  knownPackages.clear();
  knownRepos.clear();
}

// Used when settings files have changed in editor mode
export function markSettingsForRefresh(packageRootDir: string) {
  const knownPackage = knownPackages.get(packageRootDir);
  // The file watcher names the package whose settings started it, and known
  // packages are never removed
  /* istanbul ignore if */
  if (!knownPackage) {
    exitWithInternalError(
      `Could not get the settings of package ${packageRootDir} to refresh`
    );
  }
  const knownRepo = knownRepos.get(knownPackage.settings.repoRootDir);
  /* istanbul ignore if */
  if (!knownRepo) {
    exitWithInternalError('Could not get the repo of a known package');
  }
  // The flag lives on the repo's entry, which getRepoSettings resets after
  // building again, so a refresh costs exactly one build and is picked up by
  // the next lint of any file in the repo
  knownRepo.refresh = true;
}

function compareSettingsObjects(
  a: Record<string, unknown>,
  b: Record<string, unknown> | undefined
) {
  return !!b && JSON.stringify(a) === JSON.stringify(b);
}

// The known repo a file belongs to. A file under a known root belongs to that
// repo, and is answered by its path alone. Only a file under no known root
// reads its settings, to learn which root it belongs to, and that root's repo
// is known unless its settings haven't been built yet. The order matters under
// Oxlint, which parses a file's settings from JSON the first time a rule reads
// them, for every file, so reading them for every file costs time that grows
// with their size.
function getKnownRepo(context: Pick<GenericContext, 'filename' | 'settings'>) {
  const knownRepo = getKnownRepoForFile(context.filename);
  if (knownRepo) {
    return knownRepo;
  }
  const repoRootDir = getRepoRootDir(context.settings);
  return repoRootDir === undefined ? undefined : knownRepos.get(repoRootDir);
}

// A repo's settings, and the settings of all of its packages, are built the
// first time a file of the repo is linted, and again after the repo is marked
// for refresh
function getRepoSettings(
  context: Pick<GenericContext, 'filename' | 'settings'>
): ParsedRepoSettings {
  const knownRepo = getKnownRepo(context);
  if (knownRepo && !knownRepo.refresh) {
    return knownRepo.settings;
  }
  const previousSettings = knownRepo?.settings;

  const { mode: rawMode, ...rest } = getUserRepoSettings(context.settings);

  const mode =
    rawMode === 'auto' || rawMode === undefined ? DEFAULT_MODE : rawMode;
  if (previousSettings?.mode !== mode) {
    if (previousSettings) {
      debug(`Mode change from ${previousSettings.mode} to ${mode}`);
    } else {
      debug(`Running in ${mode} mode`);
    }
  }

  const repoSettings: ParsedRepoSettings = {
    ...rest,
    mode,
  };
  knownRepos.set(rest.repoRootDir, {
    settings: repoSettings,
    refresh: false,
  });

  // If we're in single repo mode, we need to also parse and store the
  // package settings here
  if (rest.type === 'singlerepo') {
    addKnownPackage(rest.packageSettings);
  } else {
    const { workspaceRootDir, packages } = getMonorepoPackages(
      rest.repoRootDir,
      rest.ignorePackages
    );
    const baseSettings = workspaceRootDir
      ? readBaseSettings(workspaceRootDir)
      : undefined;
    for (const { packageRootDir, configFilePath } of packages) {
      addKnownPackage(
        layerPackageSettings({
          baseSettings,
          ownSettings: configFilePath
            ? readPackageConfigFile(configFilePath)
            : undefined,
          repoRootDir: rest.repoRootDir,
          packageRootDir,
        })
      );
    }
  }

  return repoSettings;
}

// The settings of the file's repo, every known package's settings, and the
// settings of the package the file is in. A file in no known package is
// outside every package, which includes a package added to a monorepo since
// its settings were built, until the editor's file watcher marks the repo for
// refresh. A rule asks once for each file it lints, since each lookup by path
// splits the path.
export function getAllPackageSettings(
  context: Pick<GenericContext, 'filename' | 'settings'>
) {
  // Builds the settings of the file's repo, and of its packages, if they
  // aren't built yet
  const repoSettings = getRepoSettings(context);
  return {
    repoSettings,
    allPackageSettings: getKnownPackageSettings(),
    packageSettings: getPackageSettingsForFile(context.filename),
  };
}

function addKnownPackage(userPackageSettings: PackageSettings) {
  const { packageRootDir } = userPackageSettings;
  const defaultIgnoreOverrides =
    userPackageSettings.defaultIgnoreOverrides ?? [];

  // Get TypeScript supplied settings
  const { mapping, ...typeScriptSettings } =
    getTypeScriptSettings(packageRootDir);

  // Get package.json settings
  const {
    exports: packageJsonExports,
    subpathImports,
    ...packageJsonSettings
  } = getPackageJsonSettings(packageRootDir, mapping);

  // Get frameworks-specific settings
  const inferredFrameworkImportedFiles =
    getInferredFrameworkImportedFiles(packageRootDir);

  // Merge TypeScript and user settings, with user settings taking precedence
  const mergedSettings = {
    ...typeScriptSettings,
    ...packageJsonSettings,
    ...userPackageSettings,
  };

  // Compute a mapping from compiled package exports to source, if possible
  const inferredEntryPoints: Record<string, string> = {};
  if (packageJsonExports) {
    for (const [key, value] of Object.entries(packageJsonExports)) {
      // Declaration files are compiled artifacts, never source, so they're
      // excluded from both direct-use branches below (the mapping branch
      // rewrites them back to source instead)
      const isDeclaration = isDeclarationFile(value);
      const baseFile = mapOutDirToRootDir(value, mapping);

      // If this is a TypeScript file, we know it's not mapped and can use its
      // entry directly
      if (
        (value.endsWith('.ts') ||
          value.endsWith('.mts') ||
          value.endsWith('.cts')) &&
        !isDeclaration
      ) {
        inferredEntryPoints[key] = value;
      }
      // Exports under TypeScript's outDir get mapped back to source
      else if (baseFile !== undefined) {
        // Strip an extension. Treats `.d.ts`, `.d.mts`, `.d.cts` as single
        // units so the types-only-package case (`exports: { '.': { types:
        // './dist/index.d.ts' } }`, source at `./src/index.ts`) survives the
        // dist→src rewrite. The alternation tries `.d.<ext>` first so the
        // declaration-extension family is matched before the single-extension
        // fallback.
        function stripExtension(path: string): string {
          return path.replace(/\.d\.(?:ts|mts|cts)$|\.[^/.]+$/, '');
        }
        const withoutExt = stripExtension(baseFile);
        // An ESM or CommonJS output most likely comes from the same flavor of
        // TypeScript, but bundlers also emit `.mjs` and `.cjs` from plain `.ts`
        const sameFlavorSources = /\.(?:mjs|d\.mts)$/.test(baseFile)
          ? [`${withoutExt}.mts`]
          : /\.(?:cjs|d\.cts)$/.test(baseFile)
            ? [`${withoutExt}.cts`]
            : [];
        const srcFile = [
          baseFile,
          ...sameFlavorSources,
          `${withoutExt}.ts`,
          `${withoutExt}.tsx`,
        ].find((candidate) => existsSync(join(packageRootDir, candidate)));

        if (srcFile) {
          inferredEntryPoints[key] = srcFile;
        }
      }
      // If the export points at a file that exists in the package as-is (e.g. a
      // pure-JavaScript package whose exports reference source files directly)
      // we can use its entry directly
      else if (!isDeclaration && existsSync(join(packageRootDir, value))) {
        inferredEntryPoints[key] = value;
      }
      // Otherwise, with a tsconfig mapping in play, the export points at
      // nothing we can trace back to source
      else if (mapping) {
        warn(
          `Export ${key} in ${packageRootDir} in package.json export doesn't start with TypeScript's outDir ${mapping.outDir}`
        );
      }
    }
  }

  const { alias = {}, externallyImportedFiles = [] } = mergedSettings;

  const entryPointFiles = {
    ...inferredEntryPoints,
    ...mergedSettings.entryPointFiles,
  };

  // Entry points are named by the package's name, so a package without one has
  // none. One declared anyway, or one `exports` or `main` may give though
  // nothing was inferred from it, is almost certainly a mistake
  if (
    !packageJsonSettings.packageName &&
    (Object.keys(entryPointFiles).length > 0 ||
      Object.keys(packageJsonExports ?? {}).length > 0)
  ) {
    warn(
      `Package ${packageRootDir} declares entry points, in entryPointFiles or through exports or main in package.json, but has no package name, since it has no package.json or its package.json has no name. Entry points are named by the package's name, so none of its files is an entry point. Give the package a name in its package.json.`
    );
  }

  // Clean up any aliases
  const wildcardAliases: ParsedPackageSettings['wildcardAliases'] = {};
  const fixedAliases: ParsedPackageSettings['fixedAliases'] = {};
  for (const [symbol, target] of Object.entries(alias)) {
    // A key is matched as written, as tsc matches a `paths` key, so `@lib/`
    // never claims `@lib`. TypeScript's targets arrive absolute, made so by
    // the same helper.
    const path = toAbsoluteAliasTarget(packageRootDir, target);

    // Filter out paths that don't resolve to files inside packageRootDir, since
    // they're either third party or doing something not supported. A key that
    // is a relative path names no alias, since a specifier written that way
    // is always resolved relative to the file that imports it.
    if (!isPathWithinDir(packageRootDir, path) || isRelativeSpecifier(symbol)) {
      continue;
    }

    // Determine if this is a wildcard or fixed alias, and validate consistency
    if (symbol.endsWith('*')) {
      if (!path.endsWith('*')) {
        exitWithError(
          `Alias path ${path} must end with "*" when ${symbol} ends with "*"`
        );
      }
      wildcardAliases[symbol.replace(/\*$/, '')] = path.replace(/\*$/, '');
    } else {
      if (path.endsWith('*')) {
        exitWithError(
          `Alias path ${path} must not end with "*" when ${symbol} does not end with "*"`
        );
      }
      // Stored as written. The resolver turns it into a file at each
      // resolution, against the files analyzed at that moment, so a target
      // renamed or created after settings were read is still found.
      fixedAliases[symbol] = path;
    }
  }

  // Clean up any entry points
  const parsedEntryPoints: ParsedPackageSettings['entryPoints'] = [];
  for (const [subPathPattern, filePattern] of Object.entries(entryPointFiles)) {
    if (subPathPattern !== '.' && !subPathPattern.startsWith('./')) {
      exitWithError(
        `Entry point subpath pattern ${subPathPattern} must equal "." or start with "./"`
      );
    }
    if (!filePattern.startsWith('./')) {
      exitWithError(
        `Entry point file pattern ${filePattern} must start with "./"`
      );
    }
    if (subPathPattern.includes('*')) {
      // Node.js requires that subpaths only contain 1 wildcard, so this is just
      // a sanity check in practice.
      if (subPathPattern.split('*').length > 2) {
        exitWithError(
          `Entry point subpath pattern ${subPathPattern} must not contain more than one wildcard`
        );
      }
      // Technically speaking, file patterns can be repeated, but supporting
      // them is intractible, because the process is not fully reversible
      // and would require a significant rearchitect that would hurt performance
      if (filePattern.split('*').length > 2 || !filePattern.includes('*')) {
        exitWithError(
          `Entry point file pattern ${filePattern} must contain exactly one wildcard`
        );
      }
      parsedEntryPoints.push({
        type: 'dynamic',
        // Node.js only supports a single wildcard in the subpath pattern, so we
        // can split on '*' and join back on the capture group. Escape each side
        // of the split so regex metacharacters in the path (most commonly `.`
        // in directory names and file extensions, but also `()`, `+`, `$`,
        // etc.) match literally instead of being interpreted as regex syntax.
        subPathPattern,
        filePattern: new RegExp(
          `^${filePattern.split('*').map(escapeRegExp).join('(.*)')}$`
        ),
      });
    } else {
      parsedEntryPoints.push({
        type: 'static',
        subPath: subPathPattern,
        filePath: filePattern,
      });
    }
  }

  const externallyImportedFilesToUse = Array.from(
    new Set([
      // Always ignore config files in the root directory
      '/*.config.*',
      ...(inferredFrameworkImportedFiles ?? []),
      ...externallyImportedFiles,
    ])
  );
  const parsedExternallyImported: ParsedPackageSettings['externallyImported'] =
    [];
  for (const filePattern of externallyImportedFilesToUse) {
    parsedExternallyImported.push({
      file: ignore().add(filePattern),
    });
  }

  // Known packages are keyed by their root, so a package's previous settings
  // have the same root
  const previousSettings = knownPackages.get(packageRootDir)?.settings;
  if (!previousSettings) {
    debug(`Setting package root dir to ${packageRootDir}`);
  }

  if (
    !compareSettingsObjects(wildcardAliases, previousSettings?.wildcardAliases)
  ) {
    // Only logs a refresh that changed the aliases, which only a spy on the
    // console could check
    /* istanbul ignore if */
    if (previousSettings) {
      debug(`Wildcard aliases changed`);
    }
    if (!Object.keys(wildcardAliases).length) {
      debug(`No wildcard aliases defined`);
    } else {
      debug(`Wildcard aliases:`);
      for (const [symbol, path] of Object.entries(wildcardAliases)) {
        debug(`  ${symbol}: ${path}`);
      }
    }
  }

  if (!compareSettingsObjects(fixedAliases, previousSettings?.fixedAliases)) {
    // Only logs a refresh that changed the aliases, which only a spy on the
    // console could check
    /* istanbul ignore if */
    if (previousSettings) {
      debug(`Fixed aliases changed`);
    }
    if (!Object.keys(fixedAliases).length) {
      debug(`No fixed aliases defined`);
    } else {
      debug(`Fixed aliases:`);
      for (const [symbol, path] of Object.entries(fixedAliases)) {
        debug(`  ${symbol}: ${path}`);
      }
    }
  }

  if (Object.keys(inferredEntryPoints).length > 0) {
    debug(`Inferred entry points:`);
    for (const [key, value] of Object.entries(inferredEntryPoints)) {
      debug(`  ${key} -> ${value}`);
    }
  }

  const ignorePatterns = (mergedSettings.ignorePatterns ?? []).map((p) => ({
    dir: packageRootDir,
    contents: p,
  }));

  const ignoreOverridePatterns = (
    mergedSettings.ignoreOverridePatterns ?? []
  ).map((p) => ({
    dir: packageRootDir,
    contents: p,
  }));

  // Apply defaults and add the package to the known packages
  const newSettings: ParsedPackageSettings = {
    repoRootDir: mergedSettings.repoRootDir,
    packageName: packageJsonSettings.packageName,
    packageRootDir,
    wildcardAliases,
    fixedAliases,
    subpathImports,
    entryPoints: parsedEntryPoints,
    externallyImported: parsedExternallyImported,
    ignorePatterns,
    ignoreOverridePatterns,
    defaultIgnoreOverrides,
    testFilePatterns: mergedSettings.testFilePatterns ?? [],
  };
  knownPackages.set(packageRootDir, {
    settings: newSettings,
  });
}

// The known repo whose root is the deepest one above the file
function getKnownRepoForFile(filePath: string) {
  return getSubpathEntry({
    filePath,
    data: knownRepos,
  });
}

// The settings of the known package whose root is the deepest one above the
// file, if any
export function getPackageSettingsForFile(filePath: string) {
  const result = getSubpathEntry({
    filePath,
    data: knownPackages,
  });
  return result?.settings;
}

function getKnownPackageSettings() {
  return Array.from(knownPackages.values().map(({ settings }) => settings));
}
