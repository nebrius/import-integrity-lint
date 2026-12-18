import { dirname, relative, resolve } from 'node:path';

import type { JSONSchema4 } from '@typescript-eslint/utils/json-schema';
import { z } from 'zod';

import { resolveModuleSpecifier } from '../../module/computeResolvedInfo.js';
import type { AnalyzedPackageInfo } from '../../types/analyzed.js';
import type { BaseModuleSpecifierNodeRange } from '../../types/base.js';
import {
  getAliasTarget,
  getWildcardAliasesContaining,
} from '../../util/alias.js';
import { getTextForRange, isRelativeSpecifier } from '../../util/code.js';
import {
  convertToUnixishPath,
  splitPathIntoSegments,
  toDotRelativePath,
} from '../../util/files.js';
import { createReporter, createRule, getESMInfo } from '../util.js';

const MODE_DEFAULT = 'relative-if-local';
const MIN_SHARED_PATH_DEPTH_DEFAULT = 1;

const schema = z
  .strictObject({
    mode: z.enum(['always', 'relative-if-local']).optional(),
    minSharedPathDepth: z.number().int().min(0).optional(),
  })
  .optional();
type Options = z.infer<typeof schema>;

// Whether a table has no keys, found without listing them
function isEmpty(table: Record<string, string>) {
  for (const _key in table) {
    return false;
  }
  return true;
}

// The file each fixed alias names, found by resolving the alias as an import
// with the package's own name left out, so it is the file the alias's target
// reaches. An alias that reaches no file, such as one named after a Node
// builtin, stays out and can't hide another alias for the same file. So does
// an alias keyed on the package's own name with no file behind it, such as a
// tsconfig `paths` entry into build output. An import through it reaches the
// entry point, but TypeScript reads the alias's target once that exists, so a
// relative import rewritten to it could change the file TypeScript reads. The
// first alias for a file wins. No alias key is a relative path, so
// where it is resolved from changes only whether a name with no file behind it
// is a listed package, and it names no file either way.
//
// The map depends only on the fixed aliases and on which files the package
// has. A package info never gains or loses a file, since a change to the set
// of files builds a new one, so the map is built once per package info and not
// for every file linted.
const fixedAliasByFileCache = new WeakMap<
  AnalyzedPackageInfo,
  Map<string, string>
>();

function getFixedAliasByFile(packageInfo: AnalyzedPackageInfo) {
  let fixedAliasByFile = fixedAliasByFileCache.get(packageInfo);
  if (fixedAliasByFile === undefined) {
    const { fixedAliases, packageRootDir } = packageInfo;
    const withoutOwnName = { ...packageInfo, packageName: undefined };
    fixedAliasByFile = new Map();
    for (const alias of Object.keys(fixedAliases)) {
      const file = resolveModuleSpecifier(
        withoutOwnName,
        packageRootDir,
        alias
      ).resolvedModulePath;
      if (file !== undefined && !fixedAliasByFile.has(file)) {
        fixedAliasByFile.set(file, alias);
      }
    }
    fixedAliasByFileCache.set(packageInfo, fixedAliasByFile);
  }
  return fixedAliasByFile;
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
    const report = createReporter(context);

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
    if (isEmpty(wildcardAliases) && isEmpty(fixedAliases)) {
      return {};
    }
    const fixedAliasByFile = getFixedAliasByFile(packageInfo);

    const {
      mode = MODE_DEFAULT,
      minSharedPathDepth = MIN_SHARED_PATH_DEPTH_DEFAULT,
    } = context.options[0] ?? {};

    // Pre-compute the current file's "home alias" for relative-if-local mode
    const homeAlias = getWildcardAliasesContaining(
      context.filename,
      wildcardAliases
    ).at(0);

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
      { moduleSpecifierNodeRange }: BaseModuleSpecifierNodeRange,
      messageId: 'preferAlias' | 'preferRelative',
      moduleSpecifier: string,
      newSpecifier: string
    ) {
      report({
        messageId,
        range: moduleSpecifierNodeRange,
        data:
          messageId === 'preferAlias'
            ? { alias: newSpecifier, relative: moduleSpecifier }
            : { relative: newSpecifier, alias: moduleSpecifier },
        fix(fixer) {
          // The specifier is recorded without its quotes or a query hint such
          // as `?raw`, so replacing it within the text as written keeps both
          return fixer.replaceTextRange(
            moduleSpecifierNodeRange,
            getTextForRange(
              context.sourceCode.text,
              moduleSpecifierNodeRange
            ).replace(moduleSpecifier, newSpecifier)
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

      if (isRelativeSpecifier(moduleSpecifier)) {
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
        // which need not be the alias that decided locality. A specifier that
        // no alias claims, though it reaches a file, is the package's own
        // name, which this rule leaves as written, since it rewrites only
        // aliases.
        const aliasTarget = getAliasTarget(moduleSpecifier, packageInfo);
        if (aliasTarget === undefined) {
          continue;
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
