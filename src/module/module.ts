import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { TSError } from '@typescript-eslint/typescript-estree';
import type { TSESTree } from '@typescript-eslint/utils';

import {
  getAllPackageSettings,
  type ParsedPackageSettings,
} from '../settings/settings.js';
import type { AnalyzedPackageInfo } from '../types/analyzed.js';
import type { BasePackageInfo } from '../types/base.js';
import type { GenericContext } from '../types/context.js';
import type { ResolvedPackageInfo } from '../types/resolved.js';
import { isCodeFile } from '../util/code.js';
import {
  exitWithError,
  exitWithException,
  exitWithInternalError,
} from '../util/error.js';
import {
  convertToUnixishPath,
  getDependenciesFromPackageJson,
  getRelativePathFromRoot,
} from '../util/files.js';
import { debug, formatMilliseconds, warn } from '../util/logging.js';
import { computeAnalyzedInfo } from './computeAnalyzedInfo.js';
import {
  addBaseInfoForFile,
  computeBaseInfo,
  deleteBaseInfoForFile,
  updateBaseInfoForFile,
} from './computeBaseInfo.js';
import { computeRepoInfo } from './computeRepoInfo.js';
import {
  computeResolvedInfo,
  updateResolvedInfoForFile,
} from './computeResolvedInfo.js';

// When running in monorepos, we need to track package info for each root dir
// separately, since they have different root dirs, entry points, etc. To
// support this, we use a map from root dir to package info. All three maps are
// always written together for a given root dir and never deleted from
// individually, with analyzedPackageInfos written last, so its presence
// implies the other two exist.
const basePackageInfos = new Map<string, BasePackageInfo>();
const resolvedPackageInfos = new Map<string, ResolvedPackageInfo>();
const analyzedPackageInfos = new Map<string, AnalyzedPackageInfo>();

function getGetEntryPointSpecifier({
  packageRootDir,
  packageName,
  entryPoints,
}: {
  packageRootDir: string;
  packageName: string | undefined;
  entryPoints: ParsedPackageSettings['entryPoints'];
}) {
  if (!packageName) {
    return () => undefined;
  }
  return (filePath: string) => {
    const relativePath =
      './' +
      convertToUnixishPath(getRelativePathFromRoot(packageRootDir, filePath));
    let entryPointSpecifier: string | undefined;
    for (const entryPoint of entryPoints) {
      if (entryPoint.type === 'dynamic') {
        // First we run the regex to see if it matches. If it does match, then
        // the wildcard pattern is the lone matched group
        const filePatternMatch = entryPoint.filePattern.exec(relativePath);
        if (!filePatternMatch) {
          continue;
        }

        if (entryPointSpecifier) {
          exitWithError(
            `Multiple entry points matched for file "${filePath}". Entry points must not be ambiguous.`
          );
        }

        // Now we replace the wildcard pattern with the matched group from the
        // file pattern. Technically speaking
        const subPath = entryPoint.subPathPattern.replace(
          '*',
          filePatternMatch[1]
        );
        entryPointSpecifier = `${packageName}${subPath.slice(1)}`;
      } else {
        if (entryPoint.filePath === relativePath) {
          if (entryPointSpecifier) {
            exitWithError(
              `Multiple entry points matched for file "${filePath}". Entry points must not be ambiguous.`
            );
          }
          entryPointSpecifier = `${packageName}${entryPoint.subPath.slice(1)}`;
        }
      }
    }
    return entryPointSpecifier;
  };
}

function getIsExternallyImportedCheck(
  packageRootDir: string,
  externallyImported: ParsedPackageSettings['externallyImported']
) {
  return (filePath: string) => {
    for (const { file } of externallyImported) {
      // We're using the ignore library in reverse fashion: we're using it to
      // identify when a file is _included_, not _excluded_. We also have to
      // be careful with Windows styled paths, since gitignores use unix paths
      // even on Windows.
      if (
        file.ignores(
          convertToUnixishPath(
            getRelativePathFromRoot(packageRootDir, filePath)
          )
        )
      ) {
        return true;
      }
    }
    return false;
  };
}

// We need to reset settings between runs, since some tests try different settings
export function _testOnlyResetPackageInfo() {
  basePackageInfos.clear();
  resolvedPackageInfos.clear();
  analyzedPackageInfos.clear();
}

export function initializeRepo(
  context: Pick<GenericContext, 'filename' | 'settings'>
) {
  const { allPackageSettings } = getAllPackageSettings(context);
  let hasChanges = false;
  for (const packageSettings of allPackageSettings) {
    const packageHasChanges = initializePackage(packageSettings);
    hasChanges ||= packageHasChanges;
  }
  if (hasChanges) {
    initializeRepoInfo();
  }
}

// Testing this logic through initializeRepo would be more difficult than just
// testing this function directly, since we'd have to create full packages
// eslint-disable-next-line import-integrity/no-test-only-imports
export function initializePackage({
  packageRootDir,
  repoRootDir,
  packageName,
  wildcardAliases,
  fixedAliases,
  ignorePatterns,
  ignoreOverridePatterns,
  defaultIgnoreOverrides,
  entryPoints,
  externallyImported,
}: ParsedPackageSettings): boolean {
  // If we've already analyzed the package, bail
  if (analyzedPackageInfos.has(packageRootDir)) {
    return false;
  }

  const baseStart = performance.now();
  const basePackageInfo = computeBaseInfo({
    packageRootDir,
    packageName,
    wildcardAliases,
    fixedAliases,
    ignorePatterns,
    ignoreOverridePatterns,
    defaultIgnoreOverrides,
    getEntryPointSpecifier: getGetEntryPointSpecifier({
      packageRootDir,
      packageName,
      entryPoints,
    }),
    isExternallyImportedCheck: getIsExternallyImportedCheck(
      packageRootDir,
      externallyImported
    ),
  });
  basePackageInfos.set(packageRootDir, basePackageInfo);
  const baseEnd = performance.now();

  const resolveStart = performance.now();
  const resolvedPackageInfo = computeResolvedInfo(basePackageInfo);
  resolvedPackageInfos.set(packageRootDir, resolvedPackageInfo);
  const resolveEnd = performance.now();

  const analyzestart = performance.now();
  const analyzedPackageInfo = computeAnalyzedInfo(resolvedPackageInfo);
  analyzedPackageInfos.set(packageRootDir, analyzedPackageInfo);
  const analyzeEnd = performance.now();

  if (packageRootDir !== repoRootDir) {
    debug(
      `Initial computation files complete for ${getRelativePathFromRoot(repoRootDir, packageRootDir)}`
    );
  } else {
    debug(`Initial computation files complete :`);
  }
  debug(`  total:         ${formatMilliseconds(analyzeEnd - baseStart)}`);
  debug(`  base info:     ${formatMilliseconds(baseEnd - baseStart)}`);
  debug(`  resolved info: ${formatMilliseconds(resolveEnd - resolveStart)}`);
  debug(`  analyzed info: ${formatMilliseconds(analyzeEnd - analyzestart)}`);

  let numCodeFiles = 0;
  let numImports = 0;
  let numExports = 0;
  let numReexports = 0;
  for (const [, fileDetails] of analyzedPackageInfo.files) {
    if (fileDetails.fileType !== 'code') {
      continue;
    }
    numCodeFiles++;
    numImports += fileDetails.singleImports.length;
    numImports += fileDetails.barrelImports.length;
    numImports += fileDetails.dynamicImports.length;
    numImports += fileDetails.sideEffectImports.length;
    numExports += fileDetails.exports.length;
    numReexports += fileDetails.singleReexports.length;
    numReexports += fileDetails.barrelReexports.length;
  }

  debug(
    `  Package contains ${analyzedPackageInfo.files.size.toLocaleString()} files with:`
  );
  debug(`    ${numImports.toLocaleString()} imports`);
  debug(`    ${numExports.toLocaleString()} exports`);
  debug(`    ${numReexports.toLocaleString()} reexports`);

  // A package with nothing analyzed is almost always a misconfiguration, such
  // as a packageRootDir that points at the wrong directory, and every rule
  // silently does nothing for it. The ignorePackages hint only applies in
  // monorepo mode, the only place the setting exists
  if (numCodeFiles === 0) {
    warn(
      `No code files in package ${packageRootDir} were analyzed. Files are skipped when their path contains a folder or file name that is ignored by default (see defaultIgnoreOverrides), when they match .gitignore or ignorePatterns (see ignoreOverridePatterns), or when they have syntax errors` +
        (packageRootDir !== repoRootDir
          ? '. If this package has no code to analyze, add it to ignorePackages'
          : '')
    );
  }

  return true;
}

function initializeRepoInfo() {
  const analyzestart = performance.now();
  computeRepoInfo(analyzedPackageInfos);
  const analyzeEnd = performance.now();
  debug(
    `Initialized cross-package info in ${formatMilliseconds(analyzeEnd - analyzestart)}`
  );
}

export function getPackageInfo(packageRootDir: string) {
  const analyzedPackageInfo = analyzedPackageInfos.get(packageRootDir);
  /* istanbul ignore if */
  if (!analyzedPackageInfo) {
    exitWithInternalError('Package info requested before initialization');
  }
  return analyzedPackageInfo;
}

type Changes = {
  added: Array<{
    filePath: string;
    latestUpdatedAt: number;
  }>;
  deleted: string[];
  modified: Array<{
    filePath: string;
    latestUpdatedAt: number;
  }>;
};

// Batch updates file changes. Note that the order of operations (delete, then
// add, then modified) is critical
export function updateCacheFromFileSystem({
  repoRootDir,
  packageRootDir,
  changes,
  packageJsons,
  packageSettings,
  operationStart,
}: {
  repoRootDir: string;
  packageRootDir: string;
  changes: Changes;
  packageJsons: string[];
  packageSettings: ParsedPackageSettings;
  operationStart: number;
}) {
  const basePackageInfo = basePackageInfos.get(packageRootDir);
  let resolvedPackageInfo = resolvedPackageInfos.get(packageRootDir);
  let analyzedPackageInfo = analyzedPackageInfos.get(packageRootDir);

  // This shouldn't be possible and is just to make sure TypeScript is happy
  /* istanbul ignore if */
  if (!basePackageInfo || !resolvedPackageInfo || !analyzedPackageInfo) {
    exitWithInternalError('Package info not initialized');
  }

  // First update the dependency lists. Resolution reads them, so a list that
  // actually changed re-resolves every file, the same as an added or deleted
  // file. The base, resolved and analyzed package infos share this one map,
  // so each new list is compared with the stored one before it is set. Only
  // package.json files that exist are visited, so a deleted one keeps its
  // list until the editor restarts.
  let numDependencyChanges = 0;
  for (const packageJson of packageJsons) {
    const dir = dirname(packageJson);
    const dependencies = getDependenciesFromPackageJson(packageJson);
    const previousDependencies =
      analyzedPackageInfo.availableThirdPartyDependencies.get(dir);
    if (
      !previousDependencies ||
      previousDependencies.length !== dependencies.length ||
      previousDependencies.some((dep, i) => dep !== dependencies[i])
    ) {
      numDependencyChanges++;
      analyzedPackageInfo.availableThirdPartyDependencies.set(
        dir,
        dependencies
      );
    }
  }

  // We may have a list of added/deleted/modified files from the file system,
  // but there's a chance we've already processed those changes through an
  // editor change. We track whether or not the list actually caused in changes.
  // We use this counter to track these actual changes
  let numDeletes = 0;
  let numAdditions = 0;
  let numModified = 0;

  // First, process any file deletes. Resolutions are recomputed below.
  const baseStart = performance.now();
  for (const filePath of changes.deleted) {
    if (basePackageInfo.files.has(filePath)) {
      numDeletes++;
      deleteBaseInfoForFile(filePath, basePackageInfo);
    }
  }
  const baseEnd = performance.now();

  // Next, process any file adds
  const resolveStart = performance.now();
  for (const { filePath } of changes.added) {
    // We might already have this new file in memory if it was created in editor
    // and previously linted while it was only in memory
    if (!basePackageInfo.files.has(filePath)) {
      try {
        if (isCodeFile(filePath)) {
          const fileContents = readFileSync(filePath, 'utf-8');
          addBaseInfoForFile(
            {
              filePath,
              fileContents,
              getEntryPointSpecifier: getGetEntryPointSpecifier({
                packageRootDir: packageSettings.packageRootDir,
                packageName: packageSettings.packageName,
                entryPoints: packageSettings.entryPoints,
              }),
              isExternallyImportedCheck: getIsExternallyImportedCheck(
                packageSettings.packageRootDir,
                packageSettings.externallyImported
              ),
            },
            basePackageInfo
          );
        } else {
          basePackageInfo.files.set(filePath, {
            fileType: 'other',
          });
        }
        numAdditions++;
      } catch (e) {
        // If we failed to parse due to a syntax error, bail silently since this
        // is due to user-error and we don't want to clutter up the output
        if (e instanceof TSError) {
          debug(`Could not parse ${filePath}, reusing previously parsed info`);
          return;
        }
        exitWithException(e);
      }
    }
  }

  // If we added or deleted any files, we fully recompute resolutions to take
  // these changes into account, since files may have been renamed. Renames are
  // especially tricky since it may just be an extension change(.js->.ts), and
  // we might have already seen the new .ts file in a previous update. A changed
  // dependency list can move any alias import, so it does the same.
  // TODO: it's probably possible to do a more performant+surgical recomputation
  if (numDeletes || numAdditions || numDependencyChanges) {
    resolvedPackageInfo = computeResolvedInfo(basePackageInfo);
    resolvedPackageInfos.set(packageRootDir, resolvedPackageInfo);
  }
  const resolveEnd = performance.now();

  // Next, process any modified files
  for (const { filePath, latestUpdatedAt } of changes.modified) {
    const previousFileInfo = basePackageInfo.files.get(filePath);
    if (
      isCodeFile(filePath) &&
      (!previousFileInfo ||
        (previousFileInfo.fileType === 'code' &&
          previousFileInfo.lastUpdatedAt < latestUpdatedAt))
    ) {
      numModified++;
      try {
        const fileContents = readFileSync(filePath, 'utf-8');
        updateBaseInfoForFile(
          {
            filePath,
            fileContents,
            getEntryPointSpecifier: getGetEntryPointSpecifier({
              packageRootDir: packageSettings.packageRootDir,
              packageName: packageSettings.packageName,
              entryPoints: packageSettings.entryPoints,
            }),
            isExternallyImportedCheck: getIsExternallyImportedCheck(
              packageSettings.packageRootDir,
              packageSettings.externallyImported
            ),
          },
          basePackageInfo
        );
      } catch (e) {
        // If we failed to parse due to a syntax error, bail silently since this
        // is due to user-error and we don't want to clutter up the output
        if (e instanceof TSError) {
          debug(`Could not parse ${filePath}, reusing previously parsed info`);
          return;
        }
        exitWithException(e);
      }
      updateResolvedInfoForFile(filePath, basePackageInfo, resolvedPackageInfo);
    }
  }

  // Finally, recompute analyzed info
  if (numDeletes || numAdditions || numModified || numDependencyChanges) {
    const analyzestart = performance.now();
    analyzedPackageInfo = computeAnalyzedInfo(resolvedPackageInfo);
    analyzedPackageInfos.set(packageRootDir, analyzedPackageInfo);
    const analyzeEnd = performance.now();

    // Note: it's not the most efficient to recompute this here, since this can
    // lead to multiple recomputations if multiple files across packages are
    // modified at once. However, rearchitecting this would be complicated, and
    // given how fast this operation is to begin with, it's not worth the effort.
    const packageInfoStart = performance.now();
    initializeRepoInfo();
    const packageInfoEnd = performance.now();

    const packageLabel =
      repoRootDir !== packageRootDir
        ? ` for ${getRelativePathFromRoot(repoRootDir, packageRootDir)}`
        : '';
    debug(
      `Synchronized changes${packageLabel} from filesystem (deleted=${numDeletes.toLocaleString()} added=${numAdditions.toLocaleString()} modified=${numModified.toLocaleString()} dependencyLists=${numDependencyChanges.toLocaleString()}):`
    );
    debug(
      `  total:         ${formatMilliseconds(analyzeEnd - operationStart)}`
    );
    debug(`  base info:     ${formatMilliseconds(baseEnd - baseStart)}`);
    debug(`  resolved info: ${formatMilliseconds(resolveEnd - resolveStart)}`);
    debug(`  analyzed info: ${formatMilliseconds(analyzeEnd - analyzestart)}`);
    debug(
      `  package info:  ${formatMilliseconds(packageInfoEnd - packageInfoStart)}`
    );

    return true;
  }
  return false;
}

export function updateCacheForFile({
  filePath,
  fileContents,
  ast,
  packageSettings: {
    entryPoints,
    externallyImported,
    packageRootDir,
    repoRootDir,
    packageName,
  },
}: {
  filePath: string;
  fileContents: string;
  ast: TSESTree.Program;
  packageSettings: ParsedPackageSettings;
}) {
  const basePackageInfo = basePackageInfos.get(packageRootDir);
  const resolvedPackageInfo = resolvedPackageInfos.get(packageRootDir);
  const analyzedPackageInfo = analyzedPackageInfos.get(packageRootDir);

  // This shouldn't be possible and is just to make sure TypeScript is happy
  /* istanbul ignore if */
  if (!basePackageInfo || !resolvedPackageInfo || !analyzedPackageInfo) {
    exitWithInternalError('Package info not initialized');
  }

  const baseOptions = {
    filePath,
    fileContents,
    ast,
    getEntryPointSpecifier: getGetEntryPointSpecifier({
      packageRootDir,
      packageName,
      entryPoints,
    }),
    isExternallyImportedCheck: getIsExternallyImportedCheck(
      packageRootDir,
      externallyImported
    ),
  };

  // Check if we're updating file info or adding a new file
  if (analyzedPackageInfo.files.has(filePath)) {
    const baseStart = performance.now();
    const shouldUpdateDerivedPackageInfo = updateBaseInfoForFile(
      baseOptions,
      basePackageInfo
    );
    const baseEnd = performance.now();

    // If we don't need to update
    if (shouldUpdateDerivedPackageInfo) {
      const resolveStart = performance.now();
      updateResolvedInfoForFile(filePath, basePackageInfo, resolvedPackageInfo);
      const resolveEnd = performance.now();

      const analyzeStart = performance.now();
      const analyzedPackageInfo = computeAnalyzedInfo(resolvedPackageInfo);
      analyzedPackageInfos.set(packageRootDir, analyzedPackageInfo);
      const analyzeEnd = performance.now();

      const packageInfoStart = performance.now();
      initializeRepoInfo();
      const packageInfoEnd = performance.now();

      debug(
        `Update for ${getRelativePathFromRoot(packageRootDir, filePath)} complete:`
      );
      debug(`  total:         ${formatMilliseconds(analyzeEnd - baseStart)}`);
      debug(`  base info:     ${formatMilliseconds(baseEnd - baseStart)}`);
      debug(
        `  resolved info: ${formatMilliseconds(resolveEnd - resolveStart)}`
      );
      debug(
        `  analyzed info: ${formatMilliseconds(analyzeEnd - analyzeStart)}`
      );
      debug(
        `  package info:  ${formatMilliseconds(packageInfoEnd - packageInfoStart)}`
      );

      return true;
    } else {
      // Nothing we compute changed, but the statements may have moved, so the
      // resolved and analyzed entries need the fresh ranges from the base
      // entries. This must happen in place: phase 3 wires entries together by
      // object reference (`importedBy[i].importEntry`, `rootExportEntry`), and
      // rules correlate entries across files by identity, so replacing the
      // objects would strand every reference on a stale copy.
      //
      // `hasFileChanged` only returns false when every statement is identical
      // apart from ranges, and phase 2 keeps every base entry (see
      // computeResolvedInfo), so the three arrays are index-aligned here.
      const baseFileInfo = basePackageInfo.files.get(filePath);
      const resolvedFileInfo = resolvedPackageInfo.files.get(filePath);
      const analyzedFileInfo = analyzedPackageInfo.files.get(filePath);
      /* istanbul ignore if */
      if (
        !baseFileInfo ||
        baseFileInfo.fileType !== 'code' ||
        !resolvedFileInfo ||
        resolvedFileInfo.fileType !== 'code' ||
        !analyzedFileInfo ||
        analyzedFileInfo.fileType !== 'code'
      ) {
        exitWithInternalError(`Could not get file info for "${filePath}"`);
      }
      for (const key of [
        'exports',
        'singleImports',
        'barrelImports',
        'dynamicImports',
        'sideEffectImports',
        'singleReexports',
        'barrelReexports',
      ] as const) {
        for (let i = 0; i < baseFileInfo[key].length; i++) {
          Object.assign(resolvedFileInfo[key][i], baseFileInfo[key][i]);
          Object.assign(analyzedFileInfo[key][i], baseFileInfo[key][i]);
        }
      }

      return false;
    }
  } else {
    const baseStart = performance.now();
    addBaseInfoForFile(baseOptions, basePackageInfo);
    const baseEnd = performance.now();

    // A file the parser rejects is skipped, as at startup. Nothing changed,
    // and recomputing here would repeat on every lint of the file.
    if (!basePackageInfo.files.has(filePath)) {
      return false;
    }

    // A new file can change where other files' imports resolve, e.g. `foo.ts`
    // created beside `foo.js` takes over `./foo.js`, so every import is
    // resolved again, as when the filesystem sync sees an added file.
    // TODO: like the filesystem sync, this could recompute only the imports
    // whose last path segment could name the new file
    const resolveStart = performance.now();
    const resolvedPackageInfoWithFile = computeResolvedInfo(basePackageInfo);
    resolvedPackageInfos.set(packageRootDir, resolvedPackageInfoWithFile);
    const resolveEnd = performance.now();

    const anazlyzeStart = performance.now();
    const analyzedPackageInfo = computeAnalyzedInfo(
      resolvedPackageInfoWithFile
    );
    analyzedPackageInfos.set(packageRootDir, analyzedPackageInfo);
    const analyzeEnd = performance.now();

    const packageInfoStart = performance.now();
    initializeRepoInfo();
    const packageInfoEnd = performance.now();

    debug(`${getRelativePathFromRoot(repoRootDir, filePath)} add complete:`);
    debug(`  total:         ${formatMilliseconds(analyzeEnd - baseStart)}`);
    debug(`  base info:     ${formatMilliseconds(baseEnd - baseStart)}`);
    debug(`  resolved info: ${formatMilliseconds(resolveEnd - resolveStart)}`);
    debug(`  analyzed info: ${formatMilliseconds(analyzeEnd - anazlyzeStart)}`);
    debug(
      `  package info:  ${formatMilliseconds(packageInfoEnd - packageInfoStart)}`
    );

    return true;
  }
}
