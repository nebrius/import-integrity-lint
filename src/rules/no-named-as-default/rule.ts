import type { AnalyzedPackageInfo } from '../../types/analyzed.js';
import { exitWithInternalError } from '../../util/error.js';
import { createReporter, createRule, getESMInfo } from '../util.js';

/**
 * Whether a file the statement reads has a named export called `name`. A
 * statement reads its module, and also a JavaScript module's declaration file
 * when one is attached (see `resolvedDeclarationPath`), since the two are one
 * module split across two files.
 */
function hasNamedExport(
  packageInfo: AnalyzedPackageInfo,
  entry: { resolvedModulePath: string; resolvedDeclarationPath?: string },
  name: string
) {
  return [entry.resolvedModulePath, entry.resolvedDeclarationPath].some(
    (filePath) => {
      if (filePath === undefined) {
        return false;
      }
      const fileDetails = packageInfo.files.get(filePath);
      // Both paths come from a statement that resolved to first party code,
      // which names a code file, and a declaration only when it is code too
      /* istanbul ignore if */
      if (fileDetails?.fileType !== 'code') {
        exitWithInternalError(
          `${filePath} is not a code file in the package info, though a statement resolved to it as code`
        );
      }
      return [
        ...fileDetails.exports,
        ...fileDetails.singleReexports,
        ...fileDetails.barrelReexports,
      ].some((exportEntry) => exportEntry.exportName === name);
    }
  );
}

export const noNamedAsDefault = createRule({
  name: 'no-named-as-default',
  meta: {
    docs: {
      description:
        'Ensures that default imports do not have the same name as a named export in the file being imported from',
    },
    schema: [],
    fixable: undefined,
    type: 'problem',
    messages: {
      noNamedAsDefault:
        'Default import alias must not have the same name as a named export',
    },
    defaultOptions: [],
  },
  create(context) {
    const esmInfo = getESMInfo(context);
    const report = createReporter(context);

    // No package info means this file wasn't found as part of the package, e.g.
    // because it's ignored
    if (!esmInfo) {
      return {};
    }

    const { fileInfo, packageInfo } = esmInfo;
    if (fileInfo.fileType !== 'code') {
      return {};
    }

    for (const importEntry of fileInfo.singleImports) {
      if (
        importEntry.importName === 'default' &&
        importEntry.resolvedModuleType === 'firstPartyCode' &&
        hasNamedExport(packageInfo, importEntry, importEntry.importAlias)
      ) {
        report({
          range: importEntry.symbolNodeRange,
          messageId: 'noNamedAsDefault',
        });
      }
    }

    for (const reexportEntry of fileInfo.singleReexports) {
      if (
        reexportEntry.importName === 'default' &&
        reexportEntry.resolvedModuleType === 'firstPartyCode' &&
        hasNamedExport(packageInfo, reexportEntry, reexportEntry.exportName)
      ) {
        report({
          range: reexportEntry.symbolNodeRange,
          messageId: 'noNamedAsDefault',
        });
      }
    }

    return {};
  },
});
