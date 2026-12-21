import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll } from 'vitest';

import { computeFileDetails } from '../module/computeBaseInfo.js';
import type {
  AnalyzedBarrelImport,
  AnalyzedBarrelReexport,
  AnalyzedCodeFileDetails,
  AnalyzedDynamicImport,
  AnalyzedExport,
  AnalyzedOtherFileDetails,
  AnalyzedPackageInfo,
  AnalyzedSideEffectImport,
  AnalyzedSingleImport,
  AnalyzedSingleReexport,
} from '../types/analyzed.js';
import type {
  BaseBarrelImport,
  BaseBarrelReexport,
  BaseCodeFileDetails,
  BaseDynamicImport,
  BaseExport,
  BaseOtherFileDetails,
  BasePackageInfo,
  BaseSideEffectImport,
  BaseSingleImport,
  BaseSingleReexport,
  BaseUnparseableFileDetails,
} from '../types/base.js';
import type {
  ResolvedBarrelImport,
  ResolvedBarrelReexport,
  ResolvedCodeFileDetails,
  ResolvedDynamicImport,
  ResolvedExport,
  ResolvedOtherFileDetails,
  ResolvedSideEffectImport,
  ResolvedSingleImport,
  ResolvedSingleReexport,
} from '../types/resolved.js';

// The positions an entry carries, which expectations leave out
type RangeKey =
  'statementNodeRange' | 'moduleSpecifierNodeRange' | 'symbolNodeRange';

// Omit applied to each member of a union on its own. A plain Omit keeps only
// the keys that every member shares, so it would drop a field that only one
// variant of `resolvedModuleType` has, such as `builtinProvider`
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

type StrippedFileDetails<
  OtherFileDetails extends BaseOtherFileDetails,
  CodeFileDetails extends BaseCodeFileDetails,
  SingleImport extends BaseSingleImport,
  BarrelImport extends BaseBarrelImport,
  DynamicImport extends BaseDynamicImport,
  SideEffectImport extends BaseSideEffectImport,
  Export extends BaseExport,
  SingleReexport extends BaseSingleReexport,
  BarrelReexport extends BaseBarrelReexport,
> =
  | OtherFileDetails
  | (DistributiveOmit<
      CodeFileDetails,
      | 'singleImports'
      | 'barrelImports'
      | 'dynamicImports'
      | 'sideEffectImports'
      | 'exports'
      | 'singleReexports'
      | 'barrelReexports'
      | 'lastUpdatedAt'
    > & {
      singleImports: Array<DistributiveOmit<SingleImport, RangeKey>>;
      barrelImports: Array<DistributiveOmit<BarrelImport, RangeKey>>;
      dynamicImports: Array<DistributiveOmit<DynamicImport, RangeKey>>;
      sideEffectImports: Array<DistributiveOmit<SideEffectImport, RangeKey>>;
      exports: Array<DistributiveOmit<Export, RangeKey>>;
      singleReexports: Array<DistributiveOmit<SingleReexport, RangeKey>>;
      barrelReexports: Array<DistributiveOmit<BarrelReexport, RangeKey>>;
    });

// Only base info has `unparseable` files. The later phases see them as `other`
export type StrippedBaseFileDetails =
  | StrippedFileDetails<
      BaseOtherFileDetails,
      BaseCodeFileDetails,
      BaseSingleImport,
      BaseBarrelImport,
      BaseDynamicImport,
      BaseSideEffectImport,
      BaseExport,
      BaseSingleReexport,
      BaseBarrelReexport
    >
  | BaseUnparseableFileDetails;

export type StrippedResolvedFileDetails = StrippedFileDetails<
  ResolvedOtherFileDetails,
  ResolvedCodeFileDetails,
  ResolvedSingleImport,
  ResolvedBarrelImport,
  ResolvedDynamicImport,
  ResolvedSideEffectImport,
  ResolvedExport,
  ResolvedSingleReexport,
  ResolvedBarrelReexport
>;

// An "origin" is the import/reexport entry recorded in an export's
// importedBy, barrelImportedBy, or externallyImportedBy list.
// toMatchAnalyzedSpec strips every origin down to a shallow object (no ranges,
// no rootExportEntry, no lists of its own) so that expectations stay one level
// deep and never recurse back through the import graph. These types are the
// expectation-side mirror of that stripping, so the matcher and the types
// always agree on what an origin contains.
type StrippedOrigin<T> = DistributiveOmit<
  T,
  | RangeKey
  | 'rootExportEntry'
  | 'indirectExportOf'
  | 'importedBy'
  | 'barrelImportedBy'
  | 'externallyImportedBy'
>;
type StrippedSingleOrigin =
  StrippedOrigin<AnalyzedSingleImport> | StrippedOrigin<AnalyzedSingleReexport>;
type StrippedAnyOrigin =
  | StrippedSingleOrigin
  | StrippedOrigin<AnalyzedBarrelImport>
  | StrippedOrigin<AnalyzedBarrelReexport>
  | StrippedOrigin<AnalyzedDynamicImport>;

type StrippedAnalyzedExport = DistributiveOmit<
  AnalyzedExport,
  | RangeKey
  | 'indirectExportOf'
  | 'importedBy'
  | 'barrelImportedBy'
  | 'externallyImportedBy'
>;
type StrippedAnalyzedBarrelReexport = DistributiveOmit<
  AnalyzedBarrelReexport,
  RangeKey | 'importedBy' | 'barrelImportedBy' | 'externallyImportedBy'
>;

// importedBy origins are always single imports or entry-point single reexports
// (the only statements that name a specific export); the other two lists can
// hold any import/reexport kind.
type StrippedImportedBy = Array<{
  filePath: string;
  importEntry: StrippedSingleOrigin;
}>;
type StrippedBarrelImportedBy = Array<{
  filePath: string;
  importEntry: StrippedAnyOrigin;
}>;
type StrippedExternallyImportedBy = Array<{
  packageRootDir: string;
  filePath: string;
  importEntry: StrippedAnyOrigin;
}>;

export type StrippedAnalyzedFileDetails = StrippedFileDetails<
  AnalyzedOtherFileDetails,
  AnalyzedCodeFileDetails,
  DistributiveOmit<AnalyzedSingleImport, 'rootExportEntry'> & {
    rootExportEntry?: StrippedAnalyzedExport | StrippedAnalyzedBarrelReexport;
  },
  AnalyzedBarrelImport,
  AnalyzedDynamicImport,
  AnalyzedSideEffectImport,
  DistributiveOmit<
    AnalyzedExport,
    | 'indirectExportOf'
    | 'importedBy'
    | 'barrelImportedBy'
    | 'externallyImportedBy'
  > & {
    indirectExportOf?:
      | StrippedOrigin<AnalyzedSingleImport>
      | StrippedOrigin<AnalyzedBarrelImport>;
    importedBy?: StrippedImportedBy;
    barrelImportedBy?: StrippedBarrelImportedBy;
    externallyImportedBy?: StrippedExternallyImportedBy;
  },
  DistributiveOmit<
    AnalyzedSingleReexport,
    | 'rootExportEntry'
    | 'importedBy'
    | 'barrelImportedBy'
    | 'externallyImportedBy'
  > & {
    importedBy?: StrippedImportedBy;
    barrelImportedBy?: StrippedBarrelImportedBy;
    externallyImportedBy?: StrippedExternallyImportedBy;
    rootExportEntry?: StrippedAnalyzedExport | StrippedAnalyzedBarrelReexport;
  },
  DistributiveOmit<
    AnalyzedBarrelReexport,
    | 'rootExportEntry'
    | 'importedBy'
    | 'barrelImportedBy'
    | 'externallyImportedBy'
  > & {
    rootExportEntry?: StrippedAnalyzedExport | StrippedAnalyzedBarrelReexport;
    importedBy?: StrippedImportedBy;
    barrelImportedBy?: StrippedBarrelImportedBy;
    externallyImportedBy?: StrippedExternallyImportedBy;
  }
>;

// Stores a file's entry, read from the given contents, as the cache does when
// it reads a file
export function setFileDetails(
  options: Parameters<typeof computeFileDetails>[0],
  info: BasePackageInfo
) {
  info.files.set(options.filePath, computeFileDetails(options));
}

/**
 * A package's entry point files, by the specifier another package imports each
 * with, read from each code file's `entryPointSpecifier`
 */
export function getEntryPoints(info: AnalyzedPackageInfo) {
  const entryPoints = new Map<string, AnalyzedCodeFileDetails>();
  for (const [, fileDetails] of info.files) {
    if (fileDetails.fileType === 'code' && fileDetails.entryPointSpecifier) {
      entryPoints.set(fileDetails.entryPointSpecifier, fileDetails);
    }
  }
  return entryPoints;
}

/**
 * A copy of a test project in a new temp folder, for a test that writes files
 * on disk. Test files run in parallel, and others read the checked-in test
 * projects, so no test changes them. The copy has an empty `.git` folder at its
 * root, as a repository does, so the walk for `.gitignore` files stops there.
 * It is removed after the tests of the file, or the describe block, that made
 * it.
 */
export function copyTestProject(projectDir: string) {
  const copyDir = mkdtempSync(join(tmpdir(), 'import-integrity-test-'));
  cpSync(projectDir, copyDir, { recursive: true });
  mkdirSync(join(copyDir, '.git'));
  afterAll(() => {
    rmSync(copyDir, { recursive: true, force: true });
  });
  return copyDir;
}
