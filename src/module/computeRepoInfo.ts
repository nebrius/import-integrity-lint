import type {
  AnalyzedBarrelImport,
  AnalyzedBarrelReexport,
  AnalyzedCodeFileDetails,
  AnalyzedDynamicImport,
  AnalyzedExport,
  AnalyzedPackageInfo,
  AnalyzedSingleImport,
  AnalyzedSingleReexport,
} from '../types/analyzed.js';
import { exitWithInternalError } from '../util/error.js';
import {
  getCachedRuntimeView,
  lookupName,
  type NameIndex,
  type RuntimeViews,
} from './computeAnalyzedInfo.js';
import { resolveFirstPartyFile } from './computeResolvedInfo.js';

/** An entry point of a package, as another package imports it */
type EntryPointModule = {
  packageRootDir: string;
  /**
   * The entry point file, and the declaration beside it when there is one.
   * Each file's path goes with it, since that is how a runtime view tells a
   * declaration file.
   */
  files: Array<{ filePath: string; fileDetails: AnalyzedCodeFileDetails }>;
};

/** A statement that can name another package's entry point */
type Statement =
  | AnalyzedSingleImport
  | AnalyzedBarrelImport
  | AnalyzedDynamicImport
  | AnalyzedSingleReexport
  | AnalyzedBarrelReexport;

/** An entry that another package's use can reach */
type Reachable =
  AnalyzedExport | AnalyzedSingleReexport | AnalyzedBarrelReexport;

/** A use from another package, as an entry's `externallyImportedBy` lists it */
type ExternalUse = AnalyzedExport['externallyImportedBy'][number];

/**
 * A statement that leaves its package: one that names another package's entry
 * point, with that entry point
 */
type LeavingStatement = { statement: Statement; target: EntryPointModule };

/** A statement, where it is, and the statements leaving its package it reaches */
type Reach = {
  packageRootDir: string;
  filePath: string;
  leaving: LeavingStatement[];
};

/** What every walk of one pass shares */
type Walk = {
  reaches: Map<Statement, Reach>;
  nameIndex: NameIndex;
  runtimeViews: RuntimeViews;
};

/**
 * Computes cross-package import info. Each use of another package reaches the
 * entries an import of it would reach inside that package: through any
 * re-exports, in the package the use is in and in the ones it reaches. A
 * re-export alone isn't a use, as inside a package, except in a file a
 * framework imports, which phase 3 also counts as an import.
 */
export function computeRepoInfo(
  analyzedPackageInfos: Map<string, AnalyzedPackageInfo>
) {
  // Each entry point by the specifier other packages import it with. Each
  // comes from the index that phase 2 resolves a package's own name through,
  // and is resolved the same way, so an import of a specifier from another
  // package reaches the same files as one from the package itself: the entry
  // point file, and the declaration beside it when there is one. An import
  // marks the entries of both, as an import from inside the package does.
  const packageImportMap = new Map<string, EntryPointModule>();
  for (const [, analyzedPackageInfo] of analyzedPackageInfos) {
    for (const [
      specifier,
      entryPointPath,
    ] of analyzedPackageInfo.entryPointPathBySpecifier) {
      const { resolvedDeclarationPath } = resolveFirstPartyFile(
        analyzedPackageInfo,
        entryPointPath
      );
      const files = [entryPointPath, resolvedDeclarationPath]
        .filter((filePath) => filePath !== undefined)
        .map((filePath) => {
          const fileDetails = analyzedPackageInfo.files.get(filePath);
          /* istanbul ignore if */
          if (fileDetails?.fileType !== 'code') {
            exitWithInternalError(
              `Entry point ${filePath} is not a code file in the package info`
            );
          }
          return { filePath, fileDetails };
        });
      packageImportMap.set(specifier, {
        packageRootDir: analyzedPackageInfo.packageRootDir,
        files,
      });
    }
  }

  // Reset externallyImportedBy arrays. Since we don't do more intelligent cache
  // updates for package info, we have to first reset externallyImportedBy
  // arrays, otherwise we end up with duplicates. Reexport entries receive
  // pushes below just like exports do, so they need the same reset.
  for (const [, analyzedPackageInfo] of analyzedPackageInfos) {
    for (const [, fileDetails] of analyzedPackageInfo.files) {
      if (fileDetails.fileType !== 'code') {
        continue;
      }
      for (const exportEntry of [
        ...fileDetails.exports,
        ...fileDetails.singleReexports,
        ...fileDetails.barrelReexports,
      ]) {
        exportEntry.externallyImportedBy = [];
      }
    }
  }

  const walk: Walk = {
    reaches: getReaches(analyzedPackageInfos, packageImportMap),
    nameIndex: new Map(),
    runtimeViews: new Map(),
  };
  for (const [
    statement,
    { packageRootDir, filePath, leaving },
  ] of walk.reaches) {
    if (!isUse(statement)) {
      continue;
    }
    // One record for the use, and all of its walks run here, before the next
    // use's start. The guard in `reach` relies on both
    const use: ExternalUse = {
      packageRootDir,
      filePath,
      importEntry: statement,
    };
    for (const leavingStatement of leaving) {
      follow(walk, use, leavingStatement);
    }
  }
}

/**
 * Every statement that reaches a statement leaving its package, from one scan
 * of every file. A leaving statement reaches itself. A leaving re-export is
 * reached by every statement phase 3 traced through it, which it lists in
 * `importedBy` or `barrelImportedBy`: imports in its package, and re-exports
 * in entry points and externally imported files, which phase 3 traces as
 * imports. Keyed on the statement, so one statement's leaving statements are
 * all under one key, though the scan meets it once on each.
 */
function getReaches(
  analyzedPackageInfos: Map<string, AnalyzedPackageInfo>,
  packageImportMap: Map<string, EntryPointModule>
) {
  const reaches = new Map<Statement, Reach>();
  function add(
    statement: Statement,
    packageRootDir: string,
    filePath: string,
    leavingStatement: LeavingStatement
  ) {
    let found = reaches.get(statement);
    if (!found) {
      found = { packageRootDir, filePath, leaving: [] };
      reaches.set(statement, found);
    }
    found.leaving.push(leavingStatement);
  }

  for (const [, { packageRootDir, files }] of analyzedPackageInfos) {
    for (const [filePath, fileDetails] of files) {
      if (fileDetails.fileType !== 'code') {
        continue;
      }
      // Side effect imports are left out, since they take no names
      for (const statement of [
        ...fileDetails.singleImports,
        ...fileDetails.barrelImports,
        ...fileDetails.dynamicImports,
        ...fileDetails.singleReexports,
        ...fileDetails.barrelReexports,
      ]) {
        const target = getLeavingTarget(statement, packageImportMap);
        if (!target) {
          continue;
        }
        const leavingStatement = { statement, target };
        add(statement, packageRootDir, filePath, leavingStatement);
        if (
          statement.type === 'singleReexport' ||
          statement.type === 'barrelReexport'
        ) {
          for (const { filePath: originPath, importEntry } of [
            ...statement.importedBy,
            ...statement.barrelImportedBy,
          ]) {
            add(importEntry, packageRootDir, originPath, leavingStatement);
          }
        }
      }
    }
  }
  return reaches;
}

/** The entry point of another package a statement names, if it names one */
function getLeavingTarget(
  statement: Statement,
  packageImportMap: Map<string, EntryPointModule>
) {
  // A package's import of its own name resolves as first party, so an entry
  // point here is always another package's
  if (statement.resolvedModuleType !== 'thirdParty') {
    return undefined;
  }
  // A bare `export *` names nothing, so nothing says which names it supplies
  if (
    statement.type === 'barrelReexport' &&
    statement.exportName === undefined
  ) {
    return undefined;
  }
  // A dynamic import with a non-literal specifier is never third party (it
  // can't be resolved at all), but the type doesn't know that
  /* istanbul ignore if */
  if (statement.moduleSpecifier === undefined) {
    return undefined;
  }
  // A specifier that names no package in the monorepo is a true third party
  // module from npm
  return packageImportMap.get(statement.moduleSpecifier);
}

/**
 * Whether a statement uses what it reaches: an import, or a re-export in a file
 * a framework imports, which phase 3 counts as an import too. A re-export in
 * an entry point only passes a use on.
 */
function isUse(statement: Statement) {
  return (
    statement.type === 'singleImport' ||
    statement.type === 'barrelImport' ||
    statement.type === 'dynamicImport' ||
    statement.isExternallyImported
  );
}

/**
 * Follows a statement leaving its package into the entry point it names. A
 * single import or re-export reaches the entries that supply its name, and a
 * namespace import, `import()` or named barrel every named entry. An `import()`
 * gives the module's namespace object, which holds its values and none of its
 * types, so its walk reads each file's runtime view, and doesn't follow a type
 * re-export. The walk knows where it started, not the path it took, so a value
 * re-export it reaches only through a type re-export in a file between still
 * passes.
 */
function follow(
  walk: Walk,
  use: ExternalUse,
  { statement, target }: LeavingStatement
) {
  const isImportCall = use.importEntry.type === 'dynamicImport';
  if (
    isImportCall &&
    (statement.type === 'singleReexport' ||
      statement.type === 'barrelReexport') &&
    statement.isTypeReexport
  ) {
    return;
  }
  for (const { filePath, fileDetails } of target.files) {
    const view = isImportCall
      ? getCachedRuntimeView(walk.runtimeViews, filePath, fileDetails)
      : fileDetails;
    const entries =
      statement.type === 'singleImport' || statement.type === 'singleReexport'
        ? (lookupName(walk.nameIndex, view, statement.importName) ?? [])
        : [
            ...view.exports,
            ...view.singleReexports,
            ...view.barrelReexports,
          ].filter((entry) => entry.exportName);
    for (const entry of entries) {
      reach(walk, use, target.packageRootDir, entry);
    }
  }
}

/**
 * Records a use on an entry of a package it reached, then carries on from a
 * re-export through the statements leaving its package that it reaches.
 *
 * A package's own use never counts, so an entry in the use's package isn't
 * marked, though the walk still carries on from it. The first step always
 * goes into another package, so that happens only when a walk comes back.
 *
 * An entry whose last record is this use's was reached by this use already,
 * since each use's walks run together and nothing else marks an entry while
 * they run. Stopping there ends a walk that loops between packages, and keeps
 * two routes to one entry, such as a module and its declaration, from listing
 * the use twice. A walk that comes back through the use's own package still
 * ends, since every step from there goes into another package, whose entries
 * get the record.
 */
function reach(
  walk: Walk,
  use: ExternalUse,
  packageRootDir: string,
  entry: Reachable
) {
  if (packageRootDir !== use.packageRootDir) {
    if (entry.externallyImportedBy.at(-1) === use) {
      return;
    }
    entry.externallyImportedBy.push(use);
  }
  if (entry.type === 'export') {
    return;
  }
  for (const leavingStatement of walk.reaches.get(entry)?.leaving ?? []) {
    follow(walk, use, leavingStatement);
  }
}
