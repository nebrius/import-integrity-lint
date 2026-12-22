import { dirname, relative, resolve } from 'node:path';

import type { JSONSchema4 } from '@typescript-eslint/utils/json-schema';
import { z } from 'zod';

import {
  resolveAlias,
  resolveModuleSpecifier,
} from '../../module/computeResolvedInfo.js';
import type { AnalyzedPackageInfo } from '../../types/analyzed.js';
import type { BaseModuleSpecifierNodeRange } from '../../types/base.js';
import type { WildcardAlias } from '../../util/alias.js';
import { getWildcardAliasesContaining } from '../../util/alias.js';
import {
  findWrittenModuleFile,
  getTextForRange,
  isRelativeSpecifier,
} from '../../util/code.js';
import { exitWithInternalError } from '../../util/error.js';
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
// The rule reads its options as RuleCreator gives them, with the defaults
// applied, so they are always there
type Options = NonNullable<z.infer<typeof schema>>;

// Whether a table has no keys, found without listing them
function isEmpty(table: Record<string, unknown>) {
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
// relative import rewritten to it could change the file TypeScript reads.
//
// An exact package.json `imports` entry counts when its target names the file
// as written (see `findFileAsWritten`), so `"#lib": "./src/lib"`, which names
// a folder, doesn't, and neither does one with conditions. The fixed aliases of
// `paths` or the `alias` setting come first, and the first alias for a file
// wins.
//
// No alias key is a relative path, so where an alias is resolved from changes
// only whether a name with no file behind it is a listed package, which names
// no file either way, and whether a name that starts with `#` reads the
// package's own package.json, which the rule checks again from the file it
// lints.
//
// The map depends only on the fixed aliases, the `imports` table and which
// files the package has. A package info never gains or loses a file, since a
// change to the set of files builds a new one, so the map is built once per
// package info and not for every file linted.
const fixedAliasByFileCache = new WeakMap<
  AnalyzedPackageInfo,
  Map<string, string>
>();

function getFixedAliasByFile(packageInfo: AnalyzedPackageInfo) {
  let fixedAliasByFile = fixedAliasByFileCache.get(packageInfo);
  if (fixedAliasByFile === undefined) {
    const { fixedAliases, subpathImports, packageRootDir } = packageInfo;
    const withoutOwnName = { ...packageInfo, packageName: undefined };
    const resolveFile = (alias: string) =>
      resolveModuleSpecifier(withoutOwnName, packageRootDir, alias)
        .resolvedModulePath;
    const aliasByFile = new Map<string, string>();
    const addAlias = (alias: string, file: string | undefined) => {
      if (file !== undefined && !aliasByFile.has(file)) {
        aliasByFile.set(file, alias);
      }
    };
    for (const alias of Object.keys(fixedAliases)) {
      addAlias(alias, resolveFile(alias));
    }
    for (const alias of Object.keys(subpathImports.exact)) {
      addAlias(alias, findFileAsWritten(packageInfo, packageRootDir, alias));
    }
    fixedAliasByFile = aliasByFile;
    fixedAliasByFileCache.set(packageInfo, fixedAliasByFile);
  }
  return fixedAliasByFile;
}

// The file a specifier names through the alias it goes through from a file,
// read the way Node.js and TypeScript read a package.json `imports` target:
// as written, with `.js` standing for `.ts`, and no extension or index file
// added (see `findWrittenModuleFile`). `undefined` when no alias claims the
// specifier, or the alias has no target, or has conditions, which may name a
// different file for each tool. The resolver tries a target as written first,
// so a file found here is also the file the specifier resolves to.
function findFileAsWritten(
  packageInfo: AnalyzedPackageInfo,
  filePath: string,
  specifier: string
) {
  const alias = resolveAlias(packageInfo, filePath, specifier);
  return alias?.target === undefined || alias.isConditional
    ? undefined
    : findWrittenModuleFile(alias.target, (candidate) =>
        packageInfo.files.has(candidate)
      );
}

// The specifier that names a path through a wildcard alias whose target's
// text before the `*` starts it: the rest of the path, less the target's text
// after the `*` when the rest ends with it, between the key's text before and
// after the `*`. So `./src/u/b.js` and `./src/u/b` are both `#u/b` through
// `"#u/*": "./src/u/*.js"`, and `./src/i/c` is `#i/c.js` through
// `"#i/*.js": "./src/i/*.js"`.
function spellThrough(
  { keyPrefix, keySuffix, path, pathSuffix }: WildcardAlias,
  absolutePath: string
) {
  const rest = convertToUnixishPath(absolutePath.slice(path.length));
  return (
    keyPrefix +
    (pathSuffix !== '' && rest.endsWith(pathSuffix)
      ? rest.slice(0, -pathSuffix.length)
      : rest) +
    keySuffix
  );
}

function getAliasInternalPathSegments(absolutePath: string, aliasPath: string) {
  // Asked only of the linted file and an import's file, with an alias that
  // contains both
  /* istanbul ignore if */
  if (!absolutePath.startsWith(aliasPath)) {
    exitWithInternalError(`${absolutePath} is not inside ${aliasPath}`);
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
  create(context, [options]) {
    const esmInfo = getESMInfo(context);
    const report = createReporter(context);

    if (!esmInfo) {
      return {};
    }

    const { fileInfo, packageInfo } = esmInfo;
    if (fileInfo.fileType !== 'code') {
      return {};
    }

    // The aliases the resolver used, so that a specifier this rule writes and
    // the check below that resolves it cannot disagree
    const { wildcardAliases, fixedAliases, subpathImports } = packageInfo;

    // No aliases configured — nothing to enforce
    if (
      isEmpty(wildcardAliases) &&
      isEmpty(fixedAliases) &&
      isEmpty(subpathImports.exact) &&
      subpathImports.wildcard.length === 0
    ) {
      return {};
    }
    const fixedAliasByFile = getFixedAliasByFile(packageInfo);

    const {
      mode = MODE_DEFAULT,
      minSharedPathDepth = MIN_SHARED_PATH_DEPTH_DEFAULT,
    } = options;

    // Pre-compute the current file's "home alias" for relative-if-local mode
    const homeAlias = getWildcardAliasesContaining(
      context.filename,
      packageInfo
    ).at(0);

    // Whether a file under a wildcard alias is local to the file being linted:
    // the alias is this file's home alias, and the two share at least
    // minSharedPathDepth folders inside it. The alias passed in is always the
    // one with the longest target containing the file, in both directions, and
    // never the one a specifier is spelled through, so "write this relative
    // import through an alias" and "write this alias import relative" are
    // exact opposites.
    function isLocal(resolvedModulePath: string, alias: WildcardAlias) {
      if (alias !== homeAlias) {
        return false;
      }
      const sharedPathDepth = getSharedPathDepth(
        context.filename,
        resolvedModulePath,
        alias.path
      );
      return sharedPathDepth >= minSharedPathDepth;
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

    // Whether a specifier this rule would write through a package.json
    // `imports` entry names the file the way Node.js and TypeScript read it
    // (see `findFileAsWritten`), which also means it names the same file as
    // the one written
    function namesFileAsWritten(specifier: string, resolvedModulePath: string) {
      return (
        findFileAsWritten(packageInfo, context.filename, specifier) ===
        resolvedModulePath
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
        packageInfo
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
      for (const alias of containingAliases) {
        const spelling = spellThrough(alias, absoluteSpecifierPath);
        if (
          alias.isSubpathImport
            ? namesFileAsWritten(spelling, resolvedModulePath)
            : namesSameFile(spelling, resolvedModulePath)
        ) {
          return spelling;
        }
      }
      return undefined;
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

        // A fixed alias for the file comes first, and is never local. The map
        // was built by resolving each alias, and the alias still has to name
        // the file from here, which an `imports` entry doesn't from a file
        // under a package.json of its own. Otherwise, a wildcard spelling that
        // names the file.
        const fixedAlias = fixedAliasByFile.get(resolvedModulePath);
        const newSpecifier =
          (fixedAlias !== undefined &&
          namesSameFile(fixedAlias, resolvedModulePath)
            ? fixedAlias
            : undefined) ??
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
        // has a fixed alias or an exact `imports` entry, so rewriting the
        // alias import here would make each branch's fix the other's error.
        // The own-property test keeps a specifier such as `constructor` from
        // matching Object.prototype.
        if (
          Object.hasOwn(fixedAliases, moduleSpecifier) ||
          Object.hasOwn(subpathImports.exact, moduleSpecifier)
        ) {
          continue;
        }

        const longestAlias = getWildcardAliasesContaining(
          resolvedModulePath,
          packageInfo
        ).at(0);
        if (
          longestAlias === undefined ||
          !isLocal(resolvedModulePath, longestAlias)
        ) {
          continue;
        }

        // The path the specifier names through the alias it reached the file
        // through, which need not be the alias that decided locality, and for
        // a name that starts with `#` may be an `imports` entry after a
        // `paths` entry gave way. A specifier that no alias claims, though it
        // reaches a file, is the package's own name, which this rule leaves
        // as written, since it rewrites only aliases. An `imports` entry with
        // conditions may name a different file for each tool, so an import
        // through one is left as written. One whose target doesn't hold
        // exactly one `*` is made relative like any other: the other branch
        // never writes through it, and leaves the relative import alone,
        // since it is local.
        const alias = resolveAlias(
          packageInfo,
          context.filename,
          moduleSpecifier
        );
        if (alias?.target === undefined || alias.isConditional) {
          continue;
        }
        const newSpecifier = toDotRelativePath(
          relative(dirname(context.filename), alias.target)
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
