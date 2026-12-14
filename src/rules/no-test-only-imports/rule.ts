import { isDeclarationFile } from '../../util/code.js';
import {
  createRule,
  getESMInfo,
  getLocFromRange,
  isNonTestFile,
  isTestOnlyName,
  isTypeOnly,
} from '../util.js';

export const noTestOnlyImports = createRule({
  name: 'no-test-only-imports',
  meta: {
    docs: {
      description:
        'Flags exports in production code that are only imported by test code',
    },
    schema: [],
    fixable: undefined,
    type: 'problem',
    messages: {
      noTestOnlyImports: 'Export "{{name}}" must be imported by non-test files',
    },
    defaultOptions: [],
  },
  create(context) {
    // Declaration files (.d.ts, .d.mts, .d.cts) are not typically referenced
    // directly, and instead are used to type ambient modules. Sometimes they
    // are used directly though when paired with a neighboring vanilla JS file.
    // Either way, we're making the tradeoff of potentially missing an unused
    // type export for better DX.
    if (isDeclarationFile(context.filename)) {
      return {};
    }

    const esmInfo = getESMInfo(context);

    // No package info means this file wasn't found as part of the package, e.g.
    // because it's ignored
    /* istanbul ignore if */
    if (!esmInfo) {
      return {};
    }

    const { fileInfo } = esmInfo;
    if (fileInfo.fileType !== 'code' || !isNonTestFile(context.filename)) {
      return {};
    }

    // Check each export and reexport to make sure it's being used
    for (const exportEntry of [
      ...fileInfo.exports,
      ...fileInfo.singleReexports,
      ...fileInfo.barrelReexports,
    ]) {
      // If this is an entry point, then it's being imported externally by definition
      if (exportEntry.isEntryPoint || exportEntry.isExternallyImported) {
        continue;
      }

      // Type exports and type re-exports are exempt: they help surface issues
      // in tests and have no runtime cost.
      if (isTypeOnly(exportEntry)) {
        continue;
      }

      if (
        exportEntry.exportName !== undefined &&
        isTestOnlyName(exportEntry.exportName)
      ) {
        continue;
      }

      // An export is imported if something names it or holds a namespace
      // object that contains it. Nothing importing it at all is
      // no-unused-exports' concern, not ours; otherwise it is test-only when
      // no non-test file imports it either way.
      if (
        exportEntry.importedBy.length === 0 &&
        exportEntry.barrelImportedBy.length === 0
      ) {
        continue;
      }
      if (
        exportEntry.importedBy.some((i) => isNonTestFile(i.filePath)) ||
        exportEntry.barrelImportedBy.some((i) => isNonTestFile(i.filePath))
      ) {
        continue;
      }

      context.report({
        messageId: 'noTestOnlyImports',
        // An `export *` with no name writes no symbol, so it is reported at
        // its statement
        loc: getLocFromRange(
          context,
          exportEntry.symbolNodeRange ?? exportEntry.statementNodeRange
        ),
        data: {
          name: exportEntry.exportName || '<unnamed>',
        },
      });
    }

    return {};
  },
});
