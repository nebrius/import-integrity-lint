import type { TSESTree } from '@typescript-eslint/utils';
// From this entry point, and not the package's root, which loads ESLint and
// everything it depends on. Oxlint runs the plugin without ESLint, and that
// load was about a third of the time the plugin took to load.
import { RuleCreator } from '@typescript-eslint/utils/eslint-utils';
import type {
  ReportFixFunction,
  RuleContext,
} from '@typescript-eslint/utils/ts-eslint';

import {
  getPackageInfo,
  initializeRepo,
  updateCacheForFile,
  updateCacheFromFileSystem,
} from '../module/module.js';
import type {
  ParsedPackageSettings,
  ParsedRepoSettings,
} from '../settings/settings.js';
import {
  getAllPackageSettings,
  getPackageSettingsForFile,
  markSettingsForRefresh,
} from '../settings/settings.js';
import type {
  BaseBarrelImport,
  BaseBarrelReexport,
  BaseDynamicImport,
  BaseExport,
  BaseSideEffectImport,
  BaseSingleImport,
  BaseSingleReexport,
} from '../types/base.js';
import type { GenericContext } from '../types/context.js';
import { isCodeFile } from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';
import {
  convertToUnixishPath,
  getFiles,
  getRelativePathFromRoot,
  isFileIgnored,
} from '../util/files.js';
import {
  explainFileInNoPackage,
  explainUnanalyzedFile,
} from './unanalyzedFile.js';

export const createRule = RuleCreator(
  (name) =>
    `https://github.com/nebrius/import-integrity-lint/tree/main/src/rules/${name}/README.md`
);

const updateListeners = new Set<(packageRootDir: string) => void>();
export function registerUpdateListener(cb: (packageRootDir: string) => void) {
  updateListeners.add(cb);
}

export function getESMInfo(context: GenericContext) {
  const { repoSettings, allPackageSettings, packageSettings } =
    getAllPackageSettings(context);
  initializeRepo(allPackageSettings);

  // If we don't have package settings at this point, that means the file lives
  // outside of a package, and we can't do anything
  if (!packageSettings) {
    explainFileInNoPackage(context.filename, repoSettings.repoRootDir);
    return;
  }

  // We have to call initializePackage first before we can check if this file
  // is ignored, because initializePackage initializes the ignore cache. The
  // check is the one files are listed with, default ignores included, so a
  // file the listing leaves out is never added to the cache below
  if (isFileIgnored(packageSettings.packageRootDir, context.filename)) {
    explainUnanalyzedFile(
      context.filename,
      'it is ignored by default, or by ignorePatterns or .gitignore'
    );
    return;
  }

  // If we're not in one-shot mode, update the cache, and if there were changes
  // call any esm change subscribers
  if (
    repoSettings.mode !== 'one-shot' &&
    updateCacheForFile({
      filePath: context.filename,
      fileContents: context.sourceCode.getText(),
      packageSettings,
    })
  ) {
    for (const updateListener of updateListeners) {
      updateListener(packageSettings.packageRootDir);
    }
  }

  const packageInfo = getPackageInfo(packageSettings.packageRootDir);

  // Initialize file watching if we're in editor mode. Watching is tied to the
  // file system and its timing, like initializeFileWatching itself
  /* istanbul ignore if */
  if (repoSettings.mode === 'editor') {
    void initializeFileWatching(repoSettings, packageSettings);
  }

  // Format and return the ESM info
  const fileInfo = packageInfo.files.get(context.filename);
  if (!fileInfo) {
    explainUnanalyzedFile(
      context.filename,
      `it isn't among the files listed in ${packageSettings.packageRootDir}`
    );
    return;
  }
  // Code with syntax errors has the type `other` here too, and a line of its own
  // in the log
  if (!isCodeFile(context.filename)) {
    explainUnanalyzedFile(
      context.filename,
      'it is not a JavaScript or TypeScript file'
    );
  }
  return {
    fileInfo,
    packageInfo,
    packageSettings,
  };
}

export function getLocFromRange(
  context: GenericContext,
  range: TSESTree.Node['range']
): TSESTree.Node['loc'] {
  const start = context.sourceCode.getLocFromIndex(range[0]);
  const end = context.sourceCode.getLocFromIndex(range[1]);
  return { start, end };
}

/**
 * Returns a `report` that reports at a range, and drops a report with the same
 * range, message and data as one it has already made.
 *
 * A statement that names several things, such as `import { a, b } from 'fs'`,
 * has an entry for each name, and a problem with the module it names is found
 * once per entry, at the same module specifier range. Reporting through this
 * reports it once. Reports that differ in any way are all kept, so two names
 * that each have their own problem are each reported. A fix is not compared:
 * reports with the same range, message and data come from the same problem, so
 * they carry the same fix.
 *
 * Create one per run of a rule, in its `create` function.
 */
export function createReporter<
  MessageIds extends string,
  Options extends readonly unknown[],
>(context: Readonly<RuleContext<MessageIds, Options>>) {
  const reported = new Set<string>();
  return function report({
    range,
    messageId,
    data,
    fix,
  }: {
    range: TSESTree.Node['range'];
    messageId: MessageIds;
    data?: Record<string, unknown>;
    fix?: ReportFixFunction;
  }) {
    const key = JSON.stringify([range, messageId, data]);
    if (reported.has(key)) {
      return;
    }
    reported.add(key);
    context.report({
      loc: getLocFromRange(context, range),
      messageId,
      data,
      fix,
    });
  };
}

const fileWatchingInitialized = new Set<string>();
// This code is too dynamic w.r.t. the filesystem to effectively test
/* istanbul ignore next */
async function initializeFileWatching(
  repoSettings: ParsedRepoSettings,
  packageSettings: ParsedPackageSettings
) {
  if (fileWatchingInitialized.has(packageSettings.packageRootDir)) {
    return;
  }
  fileWatchingInitialized.add(packageSettings.packageRootDir);

  async function getUpdatedAtTimes() {
    const packageInfo = getPackageInfo(packageSettings.packageRootDir);
    const { files, packageJsons } = await getFiles(
      packageInfo.packageRootDir,
      packageSettings.ignorePatterns,
      packageSettings.ignoreOverridePatterns,
      packageSettings.defaultIgnoreOverrides
    );
    return {
      files: new Map(
        files.map(({ filePath, latestUpdatedAt }) => [
          filePath,
          latestUpdatedAt,
        ])
      ),
      packageJsons,
    };
  }

  let updatedAtTimes = await getUpdatedAtTimes();

  async function refresh() {
    try {
      // Reset settings in case package.json, tsconfig.json, eslint.config.js,
      // or other files that control users settings have changed
      markSettingsForRefresh(packageSettings.packageRootDir);
      const start = performance.now();
      const latestUpdatedTimes = await getUpdatedAtTimes();

      // First, find files that were deleted, represented by entries that are in
      // the previous list of modified times but are not in the new list
      const deleted: string[] = [];
      for (const [filePath] of updatedAtTimes.files) {
        if (!latestUpdatedTimes.files.has(filePath)) {
          deleted.push(filePath);
        }
      }

      // Now, find files that were added, represented by entries that are in
      // the new list of modified times but are not in the previous list
      const added: Array<{
        filePath: string;
        latestUpdatedAt: number;
      }> = [];
      for (const [filePath, latestUpdatedAt] of latestUpdatedTimes.files) {
        if (!updatedAtTimes.files.has(filePath)) {
          added.push({ filePath, latestUpdatedAt });
        }
      }

      // Finally, find files that were modified, represented by entries that are
      // in both the previous and new list of modified times but have different
      // last modified at times
      const modified: Array<{
        filePath: string;
        latestUpdatedAt: number;
      }> = [];
      for (const [filePath, latestUpdatedAt] of latestUpdatedTimes.files) {
        if (
          updatedAtTimes.files.has(filePath) &&
          updatedAtTimes.files.get(filePath) !== latestUpdatedAt
        ) {
          modified.push({ filePath, latestUpdatedAt });
        }
      }

      // Update the cache
      if (
        updateCacheFromFileSystem({
          repoRootDir: packageSettings.repoRootDir,
          packageRootDir: packageSettings.packageRootDir,
          changes: {
            added,
            deleted,
            modified,
          },
          packageJsons: latestUpdatedTimes.packageJsons,
          packageSettings,
          operationStart: start,
        })
      ) {
        for (const updateListener of updateListeners) {
          updateListener(packageSettings.packageRootDir);
        }
      }

      // Set up for the next refresh
      updatedAtTimes = latestUpdatedTimes;
    } finally {
      setTimeout(() => void refresh(), repoSettings.editorUpdateRate);
    }
  }

  setTimeout(() => void refresh(), repoSettings.editorUpdateRate);
}

// Name patterns end in a dot, so `.spec.` matches `a.spec.ts` and not
// `a.specification.ts`. `.test-d.` and `.spec-d.` are Vitest's type tests.
const DEFAULT_TEST_FILE_PATTERNS = [
  '.test.',
  '.spec.',
  '.test-d.',
  '.spec-d.',
  '__test__',
  '__tests__',
  '__fixture__',
  '/test/',
  '/tests/',
];
export function isNonTestFile(filePath: string) {
  const packageSettings = getPackageSettingsForFile(filePath);
  // Each built-in rule asks only about files in a package: the linted file
  // once it has package info, and the files its imports name
  /* istanbul ignore if */
  if (!packageSettings) {
    exitWithInternalError('package settings are unexpectedly undefined');
  }
  // We want to ignore folders named __test__ outside of this package, in case
  // the entire package is itself a test (e.g. the unit tests for import-integrity)
  // We add a leading slash to cover test patterns that start with a slash,
  // such as the built-in '/test/' and '/tests/' patterns
  const relativeFilePath =
    '/' +
    convertToUnixishPath(
      getRelativePathFromRoot(packageSettings.packageRootDir, filePath)
    );
  for (const pattern of [
    ...DEFAULT_TEST_FILE_PATTERNS,
    ...packageSettings.testFilePatterns,
  ]) {
    if (relativeFilePath.includes(pattern)) {
      return false;
    }
  }
  return true;
}

/**
 * Whether an export name marks the export as test-only. `_testOnly`-prefixed
 * exports live in production files but may only be imported by tests; see
 * no-test-only-imports and no-test-imports-in-prod.
 */
export function isTestOnlyName(name: string) {
  return name.startsWith('_testOnly');
}

/**
 * Whether a statement is type-only (`import type`, `export type`, or an inline
 * `type` modifier), and so erased at compile time. Each kind of statement names
 * its flag differently and dynamic and side-effect imports have no type form,
 * so rules ask here instead of checking whichever flag they remember.
 */
export function isTypeOnly(
  entry:
    | BaseSingleImport
    | BaseBarrelImport
    | BaseDynamicImport
    | BaseSideEffectImport
    | BaseExport
    | BaseSingleReexport
    | BaseBarrelReexport
): boolean {
  switch (entry.type) {
    case 'singleImport':
    case 'barrelImport':
      return entry.isTypeImport;
    case 'export':
      return entry.isTypeExport;
    case 'singleReexport':
    case 'barrelReexport':
      return entry.isTypeReexport;
    case 'dynamicImport':
    case 'sideEffectImport':
      return false;
  }
}
