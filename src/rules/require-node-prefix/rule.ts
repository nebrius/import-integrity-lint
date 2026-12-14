import {
  getTextForRange,
  hasSpecifierPrefix,
  isNodeBuiltinSpecifier,
} from '../../util/code.js';
import { createReporter, createRule, getESMInfo } from '../util.js';

export const requireNodePrefix = createRule({
  name: 'require-node-prefix',
  meta: {
    docs: {
      description:
        'Ensures that imports of Node.js modules use the `node:` prefix',
    },
    schema: [],
    fixable: 'code',
    type: 'problem',
    messages: {
      missingNodePrefix:
        'Import of Node.js built-in modules must use the `node:` prefix',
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

    const { fileInfo } = esmInfo;
    /* istanbul ignore if */
    if (fileInfo.fileType !== 'code') {
      return {};
    }

    for (const importEntry of [
      ...fileInfo.singleImports,
      ...fileInfo.barrelImports,
      ...fileInfo.dynamicImports,
      ...fileInfo.sideEffectImports,
      ...fileInfo.singleReexports,
      ...fileInfo.barrelReexports,
    ]) {
      const { moduleSpecifier } = importEntry;
      // Only Node's own modules have a `node:` form. Other builtins, such as
      // Bun's `bun` or `bun:test` and Astro's `astro:content`, are left alone
      if (
        // A dynamic import with a non-literal specifier can't be a builtin
        moduleSpecifier !== undefined &&
        isNodeBuiltinSpecifier(moduleSpecifier) &&
        !hasSpecifierPrefix(moduleSpecifier)
      ) {
        const { moduleSpecifierNodeRange } = importEntry;
        report({
          range: moduleSpecifierNodeRange,
          messageId: 'missingNodePrefix',
          fix(fixer) {
            // The specifier is recorded without its quotes or a query hint
            // such as `?raw`, so replacing it within the text as written keeps
            // both
            return fixer.replaceTextRange(
              moduleSpecifierNodeRange,
              getTextForRange(
                context.sourceCode.text,
                moduleSpecifierNodeRange
              ).replace(moduleSpecifier, `node:${moduleSpecifier}`)
            );
          },
        });
      }
    }

    return {};
  },
});
