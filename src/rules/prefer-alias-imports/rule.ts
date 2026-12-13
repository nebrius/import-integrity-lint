import { dirname, relative, resolve } from 'node:path';

import type { TSESTree } from '@typescript-eslint/utils';
import type { JSONSchema4 } from '@typescript-eslint/utils/json-schema';
import { z } from 'zod';

import { resolveModuleSpecifier } from '../../module/computeResolvedInfo.js';
import type { BaseESMStatement } from '../../types/base.js';
import { getAliasTarget } from '../../util/alias.js';
import { exitWithInternalError } from '../../util/error.js';
import {
  convertToUnixishPath,
  splitPathIntoSegments,
  toDotRelativePath,
} from '../../util/files.js';
import { createRule, getESMInfo, getLocFromRange } from '../util.js';

type ImportDeclaration = TSESTree.ImportDeclaration | TSESTree.ImportExpression;
type ReexportDeclaration =
  TSESTree.ExportNamedDeclarationWithSource | TSESTree.ExportAllDeclaration;

const MODE_DEFAULT = 'relative-if-local';
const MIN_SHARED_PATH_DEPTH_DEFAULT = 1;

const schema = z
  .strictObject({
    mode: z.enum(['always', 'relative-if-local']).optional(),
    minSharedPathDepth: z.number().int().min(0).optional(),
  })
  .optional();
type Options = z.infer<typeof schema>;

/**
 * The wildcard aliases whose target contains an absolute path, the longest
 * (most specific) target first.
 */
function getWildcardAliasesContaining(
  absolutePath: string,
  wildcardAliases: Record<string, string>
): Array<{ symbol: string; path: string }> {
  return Object.entries(wildcardAliases)
    .filter(([, path]) => absolutePath.startsWith(path))
    .map(([symbol, path]) => ({ symbol, path }))
    .sort((a, b) => b.path.length - a.path.length);
}

function getAliasInternalPathSegments(absolutePath: string, aliasPath: string) {
  if (!absolutePath.startsWith(aliasPath)) {
    return;
  }

  return splitPathIntoSegments(absolutePath.slice(aliasPath.length));
}

function getSharedPathDepth(
  sourcePath: string,
  targetPath: string,
  aliasPath: string
) {
  const sourceSegments = getAliasInternalPathSegments(sourcePath, aliasPath);
  const targetSegments = getAliasInternalPathSegments(targetPath, aliasPath);

  if (!sourceSegments || !targetSegments) {
    return;
  }

  let sharedPathDepth = 0;
  while (
    sharedPathDepth < sourceSegments.length &&
    sharedPathDepth < targetSegments.length &&
    sourceSegments[sharedPathDepth] === targetSegments[sharedPathDepth]
  ) {
    sharedPathDepth++;
  }

  return sharedPathDepth;
}

export const preferAliasImports = createRule<
  [Options],
  'preferAlias' | 'preferRelative'
>({
  name: 'prefer-alias-imports',
  meta: {
    docs: {
      description:
        'Enforces the use of alias imports instead of relative paths when an alias is available, and vice versa for sufficiently local files under the same alias',
    },
    schema: [schema.toJSONSchema() as JSONSchema4],
    fixable: 'code',
    type: 'suggestion',
    messages: {
      preferAlias:
        'Use alias import "{{alias}}" instead of relative path "{{relative}}"',
      preferRelative:
        'Use relative import "{{relative}}" instead of alias "{{alias}}" for local files under the same alias',
    },
    defaultOptions: [{ mode: MODE_DEFAULT }],
  },
  create(context) {
    const esmInfo = getESMInfo(context);

    /* istanbul ignore if */
    if (!esmInfo) {
      return {};
    }

    const { fileInfo, packageInfo } = esmInfo;
    /* istanbul ignore if */
    if (fileInfo.fileType !== 'code') {
      return {};
    }

    // The aliases the resolver used, so that a specifier this rule writes and
    // the check below that resolves it cannot disagree
    const { wildcardAliases, fixedAliases } = packageInfo;

    // No aliases configured — nothing to enforce
    if (
      Object.keys(wildcardAliases).length === 0 &&
      Object.keys(fixedAliases).length === 0
    ) {
      return {};
    }

    const {
      mode = MODE_DEFAULT,
      minSharedPathDepth = MIN_SHARED_PATH_DEPTH_DEFAULT,
    } = context.options[0] ?? {};

    // Pre-compute the current file's "home alias" for relative-if-local mode
    const homeAlias = getWildcardAliasesContaining(
      context.filename,
      wildcardAliases
    ).at(0);

    // The file each fixed alias names, found by resolving the alias as an
    // import, so it is the file an import through the alias reaches. An alias
    // that reaches no file, such as one named after a Node builtin, stays out
    // and can't hide another alias for the same file. The first alias for a
    // file wins.
    const fixedAliasByFile = new Map<string, string>();
    for (const alias of Object.keys(fixedAliases)) {
      const file = resolveModuleSpecifier(
        packageInfo,
        context.filename,
        alias
      ).resolvedModulePath;
      if (file !== undefined && !fixedAliasByFile.has(file)) {
        fixedAliasByFile.set(file, alias);
      }
    }

    // Whether a file under a wildcard alias is local to the file being linted:
    // the alias is this file's home alias, and the two share at least
    // minSharedPathDepth folders inside it. The alias passed in is always the
    // one with the longest target containing the file, in both directions, and
    // never the one a specifier is spelled through, so "write this relative
    // import through an alias" and "write this alias import relative" are
    // exact opposites.
    function isLocal(
      resolvedModulePath: string,
      alias: { symbol: string; path: string }
    ) {
      if (homeAlias === undefined || alias.symbol !== homeAlias.symbol) {
        return false;
      }
      const sharedPathDepth = getSharedPathDepth(
        context.filename,
        resolvedModulePath,
        homeAlias.path
      );
      return (
        sharedPathDepth !== undefined && sharedPathDepth >= minSharedPathDepth
      );
    }

    // Whether a specifier this rule would write names the same file as the
    // one written. One path can name two files: `src/utils` is `src/utils.ts`
    // through `@/utils`, and `src/utils/index.ts` through `..` from inside the
    // folder. A spelling through a catch-all `*` alias can be the name of a
    // Node builtin, such as `events`, which names the builtin. And a longer
    // alias can claim the rewritten specifier. Resolving it the way the
    // written one was resolved covers all of these.
    function namesSameFile(specifier: string, resolvedModulePath: string) {
      return (
        resolveModuleSpecifier(packageInfo, context.filename, specifier)
          .resolvedModulePath === resolvedModulePath
      );
    }

    // The spelling of a relative import through a wildcard alias that names
    // the same file, or `undefined` when there is none or the file is local.
    // Each wildcard alias containing the file is tried, longest target first,
    // and the first spelling that names the file wins. Locality is decided
    // before any spelling is tried, and on the longest target alone, so the
    // import reported here is never one that the alias branch below would
    // rewrite back.
    function getWildcardSpelling(
      moduleSpecifier: string,
      resolvedModulePath: string
    ) {
      const containingAliases = getWildcardAliasesContaining(
        resolvedModulePath,
        wildcardAliases
      );
      const longestAlias = containingAliases.at(0);
      if (
        longestAlias === undefined ||
        (mode === 'relative-if-local' &&
          isLocal(resolvedModulePath, longestAlias))
      ) {
        return undefined;
      }
      const absoluteSpecifierPath = resolve(
        dirname(context.filename),
        moduleSpecifier
      );
      return containingAliases
        .map(
          ({ symbol, path }) =>
            symbol +
            convertToUnixishPath(absoluteSpecifierPath.slice(path.length))
        )
        .find((spelling) => namesSameFile(spelling, resolvedModulePath));
    }

    function reportRewrite(
      { reportNodeRange, statementNodeRange }: BaseESMStatement,
      messageId: 'preferAlias' | 'preferRelative',
      moduleSpecifier: string,
      newSpecifier: string
    ) {
      context.report({
        messageId,
        loc: getLocFromRange(context, reportNodeRange),
        data:
          messageId === 'preferAlias'
            ? { alias: newSpecifier, relative: moduleSpecifier }
            : { relative: newSpecifier, alias: moduleSpecifier },
        fix(fixer) {
          const sourceNode = context.sourceCode.getNodeByRangeIndex(
            statementNodeRange[0]
          ) as ImportDeclaration | ReexportDeclaration;
          /* istanbul ignore if */
          if (!('raw' in sourceNode.source)) {
            exitWithInternalError(
              `Property "raw" is missing in sourceNode.source`
            );
          }
          // The specifier is recorded without a query hint such as `?raw`, so
          // replacing it in the source text leaves the hint as written
          return fixer.replaceText(
            sourceNode.source,
            sourceNode.source.raw.replace(moduleSpecifier, newSpecifier)
          );
        },
      });
    }

    for (const statement of [
      ...fileInfo.singleImports,
      ...fileInfo.barrelImports,
      ...fileInfo.dynamicImports,
      ...fileInfo.sideEffectImports,
      ...fileInfo.singleReexports,
      ...fileInfo.barrelReexports,
    ]) {
      const { moduleSpecifier, resolvedModulePath } = statement;

      // Nothing to rewrite: a dynamic import with a non-literal specifier, or
      // a statement that names no first party file
      if (moduleSpecifier === undefined || resolvedModulePath === undefined) {
        continue;
      }

      if (moduleSpecifier.startsWith('.')) {
        // --- Relative import: check if it should use an alias ---

        // A fixed alias for the file comes first. The map was built by
        // resolving each alias, so it names this file, and a fixed alias is
        // never local. Otherwise, a wildcard spelling that names the file.
        const newSpecifier =
          fixedAliasByFile.get(resolvedModulePath) ??
          getWildcardSpelling(moduleSpecifier, resolvedModulePath);
        if (newSpecifier !== undefined) {
          reportRewrite(
            statement,
            'preferAlias',
            moduleSpecifier,
            newSpecifier
          );
        }
      } else if (mode === 'relative-if-local') {
        // --- Alias import: check if it should be relative ---

        // The other branch always rewrites a relative import of a file that
        // has a fixed alias, so rewriting the alias import here would make
        // each branch's fix the other's error. The own-property test keeps a
        // specifier such as `constructor` from matching Object.prototype.
        if (Object.hasOwn(fixedAliases, moduleSpecifier)) {
          continue;
        }

        const longestAlias = getWildcardAliasesContaining(
          resolvedModulePath,
          wildcardAliases
        ).at(0);
        if (
          longestAlias === undefined ||
          !isLocal(resolvedModulePath, longestAlias)
        ) {
          continue;
        }

        // The path the specifier names through the alias it was written with,
        // which need not be the alias that decided locality
        const aliasTarget = getAliasTarget(moduleSpecifier, packageInfo);
        /* istanbul ignore if */
        if (aliasTarget === undefined) {
          exitWithInternalError(
            `Module specifier ${moduleSpecifier} resolved as first party through no alias`
          );
        }
        const newSpecifier = toDotRelativePath(
          relative(dirname(context.filename), aliasTarget)
        );

        if (namesSameFile(newSpecifier, resolvedModulePath)) {
          reportRewrite(
            statement,
            'preferRelative',
            moduleSpecifier,
            newSpecifier
          );
        }
      }
    }

    return {};
  },
});
