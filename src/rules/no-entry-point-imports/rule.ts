import type {
  AnalyzedCodeFileDetails,
  AnalyzedOtherFileDetails,
} from '../../types/analyzed.js';
import { createReporter, createRule, getESMInfo } from '../util.js';

// Whether a file is one the package's users or a framework import: an entry
// point, or an externally imported file
function isEntryPointFile(
  fileDetails: AnalyzedCodeFileDetails | AnalyzedOtherFileDetails | undefined
) {
  return (
    fileDetails?.fileType === 'code' &&
    (fileDetails.entryPointSpecifier !== undefined ||
      fileDetails.isExternallyImported)
  );
}

export const noEntryPointImports = createRule({
  name: 'no-entry-point-imports',
  meta: {
    docs: {
      description:
        'Ensures that entry point files are not imported or re-exported from inside their package',
    },
    schema: [],
    fixable: undefined,
    type: 'problem',
    messages: {
      noEntryPointImports:
        'Entry point files should not be imported from inside their package',
    },
    defaultOptions: [],
  },
  create(context) {
    const esmInfo = getESMInfo(context);
    const report = createReporter(context);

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

    // The file a statement names decides, whatever the statement takes from
    // it, a type-only statement included, and not the file a name comes from.
    // A dynamic import is left out, as the README explains. So are an entry
    // point's own re-exports: one entry point that re-exports another, such as
    // a Next.js page that re-exports another page, hides nothing, since an
    // import of either from inside the package is reported where it is
    // written. A declaration beside a JavaScript entry point carries the entry
    // point's flags, as the two are one module.
    for (const { resolvedModulePath, moduleSpecifierNodeRange } of [
      ...fileInfo.singleImports,
      ...fileInfo.barrelImports,
      ...fileInfo.sideEffectImports,
      ...(isEntryPointFile(fileInfo)
        ? []
        : [...fileInfo.singleReexports, ...fileInfo.barrelReexports]),
    ]) {
      if (
        resolvedModulePath !== undefined &&
        isEntryPointFile(packageInfo.files.get(resolvedModulePath))
      ) {
        report({
          messageId: 'noEntryPointImports',
          range: moduleSpecifierNodeRange,
        });
      }
    }

    return {};
  },
});
