import type {
  AnalyzedBarrelImport,
  AnalyzedBarrelReexport,
  AnalyzedDynamicImport,
  AnalyzedSideEffectImport,
  AnalyzedSingleImport,
  AnalyzedSingleReexport,
} from '../../types/analyzed.js';
import { createRule, getESMInfo, getLocFromRange } from '../util.js';

// Every statement that carries a module specifier
type Statement =
  | AnalyzedSingleImport
  | AnalyzedBarrelImport
  | AnalyzedDynamicImport
  | AnalyzedSideEffectImport
  | AnalyzedSingleReexport
  | AnalyzedBarrelReexport;

export const noUnresolvedImports = createRule({
  name: 'no-unresolved-imports',
  meta: {
    docs: {
      description: 'Ensures that imports point to valid exports',
    },
    schema: [],
    fixable: undefined,
    type: 'problem',
    messages: {
      noUnresolvedImports:
        'Import "{{name}}" does not point to a valid first party export',
      emptyModuleSpecifier: 'Module specifier is empty',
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

    const { fileInfo } = esmInfo;
    /* istanbul ignore if */
    if (fileInfo.fileType !== 'code') {
      return {};
    }

    // Whether a module specifier points at a file at all is deliberately not
    // checked here. TypeScript and bundlers already report that for every
    // statement shape, and this plugin only knows the files it analyzes, so it
    // could not tell a missing file from an ignored one such as build output.
    // The check below is the one nothing else does: a named import or entry
    // point re-export of first party code must land on an export that exists.
    // Whether a third party specifier is listed in package.json is
    // no-unlisted-dependencies' job.

    // An empty specifier is what an editor leaves behind after auto-closing
    // the quotes. It resolves as an unknown bare specifier, which
    // no-unlisted-dependencies skips, so it is reported here with its own
    // message.
    function reportEmptySpecifier(entry: Statement): boolean {
      if (entry.moduleSpecifier !== '') {
        return false;
      }
      context.report({
        messageId: 'emptyModuleSpecifier',
        loc: getLocFromRange(context, entry.moduleSpecifierNodeRange),
      });
      return true;
    }

    // First check imports
    for (const importEntry of [
      ...fileInfo.singleImports,
      ...fileInfo.barrelImports,
      ...fileInfo.dynamicImports,
      ...fileInfo.sideEffectImports,
    ]) {
      if (reportEmptySpecifier(importEntry)) {
        continue;
      }

      // Barrel, dynamic, and side effect imports name no symbol: the whole
      // module is bound to one namespace object (or to nothing), and the only
      // way to know whether a member exists is to follow how that object is
      // used at runtime, which isn't tractable. A single import names a symbol,
      // so check that its root export could be resolved.
      if (
        importEntry.resolvedModuleType === 'firstPartyCode' &&
        importEntry.type === 'singleImport' &&
        importEntry.rootModuleType === undefined
      ) {
        context.report({
          loc: getLocFromRange(context, importEntry.symbolNodeRange),
          messageId: 'noUnresolvedImports',
          data: {
            name: importEntry.importName,
          },
        });
      }
    }

    // Now check reexports
    for (const reexportEntry of [
      ...fileInfo.singleReexports,
      ...fileInfo.barrelReexports,
    ]) {
      if (reportEmptySpecifier(reexportEntry)) {
        continue;
      }

      // Check if the root export could be resolved, which is only available for
      // single reexports, and only traced when they are entry points
      if (
        reexportEntry.resolvedModuleType === 'firstPartyCode' &&
        reexportEntry.type === 'singleReexport' &&
        reexportEntry.rootModuleType === undefined &&
        (reexportEntry.isEntryPoint || reexportEntry.isExternallyImported)
      ) {
        context.report({
          loc: getLocFromRange(context, reexportEntry.symbolNodeRange),
          messageId: 'noUnresolvedImports',
          data: {
            name: reexportEntry.exportName,
          },
        });
      }
    }

    return {};
  },
});
