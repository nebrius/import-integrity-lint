import type {
  AnalyzedCodeFileDetails,
  AnalyzedPackageInfo,
} from '../types/analyzed.js';
import { exitWithInternalError } from '../util/error.js';
import { getRuntimeView } from './computeAnalyzedInfo.js';
import { resolveFirstPartyFile } from './computeResolvedInfo.js';

/**
 * Computes cross-package import info.
 */
export function computeRepoInfo(
  analyzedPackageInfos: Map<string, AnalyzedPackageInfo>
) {
  // The files of each entry point module by the specifier other packages
  // import it with. Each comes from the index that phase 2 resolves a
  // package's own name through, and is resolved the same way, so an import of
  // a specifier from another package reaches the same files as one from the
  // package itself: the entry point file, and the declaration beside it when
  // there is one. An import marks the entries of both, as an import from
  // inside the package does. Each file's path goes with it, since that is how
  // `getRuntimeView` tells a declaration file.
  const packageImportMap = new Map<
    string,
    { filePath: string; fileDetails: AnalyzedCodeFileDetails }[]
  >();
  for (const [, analyzedPackageInfo] of analyzedPackageInfos) {
    for (const [
      specifier,
      entryPointPath,
    ] of analyzedPackageInfo.entryPointPathBySpecifier) {
      const { resolvedDeclarationPath } = resolveFirstPartyFile(
        analyzedPackageInfo,
        entryPointPath
      );
      const moduleFiles = [entryPointPath, resolvedDeclarationPath]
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
      packageImportMap.set(specifier, moduleFiles);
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

  // Mark entry points as imported in the monorepo
  for (const [, analyzedPackageInfo] of analyzedPackageInfos) {
    for (const [importingPath, importingDetails] of analyzedPackageInfo.files) {
      if (importingDetails.fileType !== 'code') {
        continue;
      }

      // We don't include side effect imports because they don't import any
      // actual exports, and thus we should make any of them as exprted
      for (const importEntry of [
        ...importingDetails.singleImports,
        ...importingDetails.barrelImports,
        ...importingDetails.dynamicImports,
      ]) {
        // A package's import of its own name resolves as first party, so an
        // entry point here is always another package's
        if (importEntry.resolvedModuleType !== 'thirdParty') {
          continue;
        }

        // A dynamic import with a non-literal specifier is never third party
        // (it can't be resolved at all), but the type doesn't know that
        /* istanbul ignore if */
        if (importEntry.moduleSpecifier === undefined) {
          continue;
        }

        // Check if this is a known package in the monorepo or not. If it's not
        // then that means it's a true third party module from npm
        const moduleFiles = packageImportMap.get(importEntry.moduleSpecifier);
        if (!moduleFiles) {
          continue;
        }
        const importedBy = {
          packageRootDir: analyzedPackageInfo.packageRootDir,
          filePath: importingPath,
          importEntry,
        };
        for (const { filePath, fileDetails } of moduleFiles) {
          switch (importEntry.type) {
            // For single imports, we need to find the specific export so we
            // can mark it as externally imported
            case 'singleImport': {
              for (const exportEntry of getEntriesSupplying(
                fileDetails,
                importEntry.importName
              )) {
                exportEntry.externallyImportedBy.push(importedBy);
              }
              break;
            }
            // For barrel imports and dynamic imports, we mark all exports as
            // externally imported. An `import()` gives the module's namespace
            // object, which holds its values and none of its types, so it
            // marks the file's runtime view.
            case 'dynamicImport':
            case 'barrelImport': {
              const { exports, singleReexports, barrelReexports } =
                importEntry.type === 'dynamicImport'
                  ? getRuntimeView(filePath, fileDetails)
                  : fileDetails;
              for (const exportEntry of [
                ...exports,
                ...singleReexports,
                ...barrelReexports,
              ]) {
                if (exportEntry.exportName) {
                  exportEntry.externallyImportedBy.push(importedBy);
                }
              }
              break;
            }
          }
        }
      }
    }
  }
}

/**
 * The entries of an entry point that supply a name to an import of it by name.
 * A name with a value and a type declaration has an export of each, and both
 * supply it. A re-export supplies it only when no export of the file does, and
 * this pass follows it no further.
 */
function getEntriesSupplying(
  fileDetails: AnalyzedCodeFileDetails,
  name: string
) {
  const namedExports = fileDetails.exports.filter(
    (exportEntry) => exportEntry.exportName === name
  );
  if (namedExports.length > 0) {
    return namedExports;
  }
  const namedReexport = [
    ...fileDetails.singleReexports,
    ...fileDetails.barrelReexports,
  ].find((reexportEntry) => reexportEntry.exportName === name);
  return namedReexport ? [namedReexport] : [];
}
