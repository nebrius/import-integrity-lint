import { createReporter, createRule, getESMInfo } from '../util.js';

export const noEntryPointImports = createRule({
  name: 'no-entry-point-imports',
  meta: {
    docs: {
      description: 'Ensures that exports in entry point files are not imported',
    },
    schema: [],
    fixable: undefined,
    type: 'problem',
    messages: {
      noEntryPointImports: 'Entry point exports should not be imported',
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

    for (const importEntry of fileInfo.singleImports) {
      if (importEntry.rootModuleType !== 'firstPartyCode') {
        continue;
      }
      // The root module, not the root export, decides, since a JavaScript
      // entry point's types live in its declaration file, which is not itself
      // an entry point
      const rootFileDetails = packageInfo.files.get(importEntry.rootModulePath);
      if (
        rootFileDetails?.fileType === 'code' &&
        (rootFileDetails.entryPointSpecifier !== undefined ||
          rootFileDetails.isExternallyImported)
      ) {
        report({
          messageId: 'noEntryPointImports',
          range: importEntry.symbolNodeRange,
        });
      }
    }

    for (const importEntry of [
      ...fileInfo.barrelImports,
      ...fileInfo.sideEffectImports,
    ]) {
      if (!importEntry.resolvedModulePath) {
        continue;
      }
      const fileDetails = packageInfo.files.get(importEntry.resolvedModulePath);
      if (fileDetails?.fileType !== 'code') {
        continue;
      }
      if (fileDetails.entryPointSpecifier || fileDetails.isExternallyImported) {
        report({
          messageId: 'noEntryPointImports',
          range: importEntry.moduleSpecifierNodeRange,
        });
      }
    }

    return {};
  },
});
