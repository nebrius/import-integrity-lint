import type { JSONSchema4 } from '@typescript-eslint/utils/json-schema';
import { z } from 'zod';

import { createReporter, createRule, getESMInfo } from '../util.js';

// A provider is written as its prefix without the colon, so a value with one
// (`node:`) fails validation instead of never matching
const providerSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9+-]+$/);

const schema = z
  .strictObject({
    allow: z.union([providerSchema, z.array(providerSchema)]).optional(),
  })
  .optional();
// The rule reads its options as RuleCreator gives them, with the defaults
// applied, so they are always there
type Options = NonNullable<z.infer<typeof schema>>;

export const noBuiltinModules = createRule<[Options], 'noBuiltinModules'>({
  name: 'no-builtin-modules',
  meta: {
    docs: {
      description:
        'Disallows imports of built-in modules other than those of the allowed providers',
    },
    schema: [schema.toJSONSchema() as JSONSchema4],
    type: 'problem',
    messages: {
      noBuiltinModules:
        'Import of built-in module "{{specifier}}" is not allowed. Its provider, "{{provider}}", is not in this rule\'s allow option.',
    },
    defaultOptions: [{}],
  },
  create(context, [options]) {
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

    const { allow = [] } = options;
    const allowedProviders = typeof allow === 'string' ? [allow] : allow;

    for (const importEntry of [
      ...fileInfo.singleImports,
      ...fileInfo.barrelImports,
      ...fileInfo.dynamicImports,
      ...fileInfo.sideEffectImports,
      ...fileInfo.singleReexports,
      ...fileInfo.barrelReexports,
    ]) {
      if (
        importEntry.resolvedModuleType === 'builtin' &&
        !allowedProviders.includes(importEntry.builtinProvider)
      ) {
        report({
          range: importEntry.moduleSpecifierNodeRange,
          messageId: 'noBuiltinModules',
          data: {
            specifier: importEntry.moduleSpecifier,
            provider: importEntry.builtinProvider,
          },
        });
      }
    }

    return {};
  },
});
