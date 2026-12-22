import { createReporter, createRule, getESMInfo } from '../util.js';

export const noExternalBarrelReexports = createRule({
  name: 'no-external-barrel-reexports',
  meta: {
    docs: {
      description:
        'Ensures that code does not barrel reexport external modules',
    },
    schema: [],
    fixable: undefined,
    type: 'problem',
    messages: {
      noExternalBarrelReexports:
        'Barrel reexporting an external module, such as a built-in module, an npm package or another package in the same monorepo, is not supported',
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

    // Now check reexports
    for (const reexportEntry of fileInfo.barrelReexports) {
      if (
        reexportEntry.resolvedModuleType === 'builtin' ||
        reexportEntry.resolvedModuleType === 'thirdParty'
      ) {
        report({
          range: reexportEntry.moduleSpecifierNodeRange,
          messageId: 'noExternalBarrelReexports',
        });
      }
    }

    return {};
  },
});
