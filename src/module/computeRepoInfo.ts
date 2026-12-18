import type {
  AnalyzedCodeFileDetails,
  AnalyzedPackageInfo,
} from '../types/analyzed.js';
import { exitWithInternalError } from '../util/error.js';
import { getRuntimeView } from './computeAnalyzedInfo.js';

/**
 * Computes cross-package import info.
 */
export function computeRepoInfo(
  analyzedPackageInfos: Map<string, AnalyzedPackageInfo>
) {
  // Each entry point file by the specifier other packages import it with,
  // from the index that phase 2 resolves a package's own name through, so an
  // import of a specifier from another package reaches the same file as one
  // from the package itself. Its path goes with it, since that is how
  // `getRuntimeView` tells a declaration file.
  const packageImportMap = new Map<
    string,
    { entryPointPath: string; entryPointDetails: AnalyzedCodeFileDetails }
  >();
  for (const [, analyzedPackageInfo] of analyzedPackageInfos) {
    for (const [
      specifier,
      entryPointPath,
    ] of analyzedPackageInfo.entryPointPathBySpecifier) {
      const entryPointDetails = analyzedPackageInfo.files.get(entryPointPath);
      /* istanbul ignore if */
      if (entryPointDetails?.fileType !== 'code') {
        exitWithInternalError(
          `Entry point ${entryPointPath} is not a code file in the package info`
        );
      }
      packageImportMap.set(specifier, { entryPointPath, entryPointDetails });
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
        const entryPoint = packageImportMap.get(importEntry.moduleSpecifier);
        if (!entryPoint) {
          continue;
        }
        switch (importEntry.type) {
          // For single imports, we need to find the specific export so we can
          // mark it as externally imported
          case 'singleImport': {
            for (const exportEntry of getEntriesSupplying(
              entryPoint.entryPointDetails,
              importEntry.importName
            )) {
              exportEntry.externallyImportedBy.push({
                packageRootDir: analyzedPackageInfo.packageRootDir,
                filePath: importingPath,
                importEntry,
              });
            }
            break;
          }
          // For barrel imports and dynamic imports, we mark all exports as
          // externally imported. An `import()` gives the module's namespace
          // object, which holds its values and none of its types, so it marks
          // the entry point's runtime view.
          case 'dynamicImport':
          case 'barrelImport': {
            const { exports, singleReexports, barrelReexports } =
              importEntry.type === 'dynamicImport'
                ? getRuntimeView(
                    entryPoint.entryPointPath,
                    entryPoint.entryPointDetails
                  )
                : entryPoint.entryPointDetails;
            for (const exportEntry of [
              ...exports,
              ...singleReexports,
              ...barrelReexports,
            ]) {
              if (!exportEntry.exportName) {
                continue;
              }
              exportEntry.externallyImportedBy.push({
                packageRootDir: analyzedPackageInfo.packageRootDir,
                filePath: importingPath,
                importEntry,
              });
            }
            break;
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
