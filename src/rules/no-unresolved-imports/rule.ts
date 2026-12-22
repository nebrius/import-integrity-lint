import type {
  AnalyzedBarrelImport,
  AnalyzedBarrelReexport,
  AnalyzedDynamicImport,
  AnalyzedSideEffectImport,
  AnalyzedSingleImport,
  AnalyzedSingleReexport,
} from '../../types/analyzed.js';
import { createReporter, createRule, getESMInfo } from '../util.js';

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
      unfollowedBarrelReexport:
        'Import "{{name}}" was not found in this package. It may come from {{specifiers}}, through an `export *` that isn\'t followed outside the package. If so, import it from there directly or re-export it by name. If not, fix the import, or a re-export it goes through',
      emptyModuleSpecifier: 'Module specifier is empty',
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

    const { fileInfo } = esmInfo;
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
    // the quotes. It names no module, so it gets a message of its own here.
    function reportEmptySpecifier(entry: Statement): boolean {
      if (entry.moduleSpecifier !== '') {
        return false;
      }
      report({
        messageId: 'emptyModuleSpecifier',
        range: entry.moduleSpecifierNodeRange,
      });
      return true;
    }

    // A name that resolves nowhere. When the search passed a bare `export *`
    // of a module outside the package, which isn't followed, the name may
    // exist there, may be wrong, such as a typo, or may go through a re-export
    // that is, so the message names those modules and covers all three.
    function reportUnresolved(
      range: Statement['statementNodeRange'],
      name: string,
      unfollowedBarrelSpecifiers: string[] | undefined
    ) {
      report(
        unfollowedBarrelSpecifiers
          ? {
              range,
              messageId: 'unfollowedBarrelReexport',
              data: {
                name,
                specifiers: unfollowedBarrelSpecifiers
                  .map((specifier) => `'${specifier}'`)
                  .join(' or '),
              },
            }
          : { range, messageId: 'noUnresolvedImports', data: { name } }
      );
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
        reportUnresolved(
          importEntry.symbolNodeRange,
          importEntry.importName,
          importEntry.unfollowedBarrelSpecifiers
        );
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
      // single reexports, and only traced when they are entry points. The name
      // that resolves nowhere is the one it imports, not the one it exports.
      if (
        reexportEntry.resolvedModuleType === 'firstPartyCode' &&
        reexportEntry.type === 'singleReexport' &&
        reexportEntry.rootModuleType === undefined &&
        (reexportEntry.isEntryPoint || reexportEntry.isExternallyImported)
      ) {
        reportUnresolved(
          reexportEntry.symbolNodeRange,
          reexportEntry.importName,
          reexportEntry.unfollowedBarrelSpecifiers
        );
      }
    }

    return {};
  },
});
