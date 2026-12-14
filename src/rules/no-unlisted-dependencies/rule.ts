import { isRelativeSpecifier, isUrlSpecifier } from '../../util/code.js';
import { exitWithInternalError } from '../../util/error.js';
import { isListedDependency } from '../../util/files.js';
import { createReporter, createRule, getESMInfo, isTypeOnly } from '../util.js';

export const noUnlistedDependencies = createRule({
  name: 'no-unlisted-dependencies',
  meta: {
    docs: {
      description:
        'Ensures that third party module specifiers are listed in package.json',
    },
    schema: [],
    fixable: undefined,
    type: 'problem',
    messages: {
      unlistedDependency:
        'Third party module specifier "{{specifier}}" is not listed in package.json. If it resolves anyway, the usual cause is a transitive dependency, installed only because another package depends on it.',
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

    // A third party specifier, imported or re-exported, must name a package
    // listed in a package.json that covers this file. Which list it is in is
    // not this rule's concern. A type-only statement may instead be covered by
    // the package's DefinitelyTyped entry, for someone who uses only the types
    // without the implementation installed.
    for (const statement of [
      ...fileInfo.singleImports,
      ...fileInfo.barrelImports,
      ...fileInfo.dynamicImports,
      ...fileInfo.sideEffectImports,
      ...fileInfo.singleReexports,
      ...fileInfo.barrelReexports,
    ]) {
      // An empty specifier, what an editor leaves behind after auto-closing
      // the quotes, resolves as third party. no-unresolved-imports reports it
      // with its own message.
      if (
        statement.resolvedModuleType !== 'thirdParty' ||
        statement.moduleSpecifier === ''
      ) {
        continue;
      }

      // Only a dynamic import with no static specifier lacks one, and that
      // never resolves as third party, nor does a relative specifier
      /* istanbul ignore if */
      if (
        statement.moduleSpecifier === undefined ||
        isRelativeSpecifier(statement.moduleSpecifier)
      ) {
        exitWithInternalError(
          `Module specifier ${String(statement.moduleSpecifier)} was misclassified as a third party import`
        );
      }

      // URL dependencies (Deno, k6, etc.) have no package.json entry
      if (
        isUrlSpecifier(statement.moduleSpecifier) ||
        isListedDependency({
          availableThirdPartyDependencies:
            packageInfo.availableThirdPartyDependencies,
          filePath: context.filename,
          specifier: statement.moduleSpecifier,
          countTypesPackage: isTypeOnly(statement),
        })
      ) {
        continue;
      }

      report({
        messageId: 'unlistedDependency',
        range: statement.moduleSpecifierNodeRange,
        data: {
          specifier: statement.moduleSpecifier,
        },
      });
    }

    return {};
  },
});
