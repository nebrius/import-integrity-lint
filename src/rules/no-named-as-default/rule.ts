import type { AnalyzedPackageInfo } from '../../types/analyzed.js';
import { createRule, getESMInfo, getLocFromRange } from '../util.js';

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
      /* istanbul ignore if */
      if (fileDetails?.fileType !== 'code') {
        return false;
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

    // No package info means this file wasn't found as part of the package, e.g.
    // because it's ignored
    /* istanbul ignore if */
    if (!esmInfo) {
      return {};
    }

    const { fileInfo, packageInfo } = esmInfo;
    /* istanbul ignore if */
    if (fileInfo.fileType !== 'code') {
      return {};
    }

    for (const importEntry of fileInfo.singleImports) {
      if (
        importEntry.importName === 'default' &&
        importEntry.resolvedModuleType === 'firstPartyCode' &&
        hasNamedExport(packageInfo, importEntry, importEntry.importAlias)
      ) {
        context.report({
          loc: getLocFromRange(context, importEntry.reportNodeRange),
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
        context.report({
          loc: getLocFromRange(context, reexportEntry.reportNodeRange),
          messageId: 'noNamedAsDefault',
        });
      }
    }

    return {};
  },
});
