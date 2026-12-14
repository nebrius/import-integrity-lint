import { dirname, resolve, sep } from 'node:path';

import type {
  BaseCodeFileDetails,
  BaseFileDetails,
  BasePackageInfo,
} from '../types/base.js';
import type {
  Resolved,
  ResolvedCodeFileDetails,
  ResolvedPackageInfo,
} from '../types/resolved.js';
import type { Aliases } from '../util/alias.js';
import { getAliasTarget } from '../util/alias.js';
import {
  findModuleFile,
  getDeclarationPathFor,
  hasSpecifierPrefix,
  isNodeBuiltinSpecifier,
  isRelativeSpecifier,
  isUrlSpecifier,
} from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';
import { isListedDependency } from '../util/files.js';

export function computeResolvedInfo(
  basePackageInfo: BasePackageInfo
): ResolvedPackageInfo {
  const resolvedPackageInfo: ResolvedPackageInfo = {
    ...basePackageInfo,
    files: new Map(),
  };
  for (const [filePath, baseFileDetails] of basePackageInfo.files) {
    resolvedPackageInfo.files.set(
      filePath,
      baseFileDetails.fileType === 'code'
        ? resolveFile(basePackageInfo, filePath, baseFileDetails)
        : { fileType: 'other' }
    );
  }
  return resolvedPackageInfo;
}

// Where an import resolves depends on its specifier, the files that exist,
// the aliases, and the dependencies listed in package.json files (an alias
// with no file behind it gives way to a listed package). Editing a code file
// changes none of those, so an edit only re-resolves the edited file's own
// imports. Adding or deleting a file, or changing a dependency list, is what
// can move other files' imports, and that recomputes everything.
export function updateResolvedInfoForFile(
  filePath: string,
  basePackageInfo: BasePackageInfo,
  resolvedPackageInfo: ResolvedPackageInfo
) {
  const baseFileInfo = basePackageInfo.files.get(filePath);
  /* istanbul ignore if */
  if (!baseFileInfo) {
    exitWithInternalError(`Could not get base file info for ${filePath}`);
  }
  /* istanbul ignore if */
  if (baseFileInfo.fileType !== 'code') {
    exitWithInternalError(`Mismatched file types for ${filePath}`);
  }
  resolvedPackageInfo.files.set(
    filePath,
    resolveFile(basePackageInfo, filePath, baseFileInfo)
  );
}

/**
 * A code file's resolved details. Every base entry gets a resolved
 * counterpart at the same index: the range-only cache update in module.ts
 * patches resolved and analyzed entries by index from the base entries.
 */
function resolveFile(
  basePackageInfo: BasePackageInfo,
  filePath: string,
  baseFileDetails: BaseCodeFileDetails
): ResolvedCodeFileDetails {
  const resolveStatement = <
    Statement extends { moduleSpecifier: string | undefined },
  >(
    statement: Statement
  ) => ({
    ...statement,
    ...resolveModuleSpecifier(
      basePackageInfo,
      filePath,
      statement.moduleSpecifier
    ),
  });
  return {
    fileType: 'code',
    entryPointSpecifier: baseFileDetails.entryPointSpecifier,
    isExternallyImported: baseFileDetails.isExternallyImported,
    lastUpdatedAt: baseFileDetails.lastUpdatedAt,
    exports: baseFileDetails.exports.map((exportDetails) => ({
      ...exportDetails,
    })),
    singleImports: baseFileDetails.singleImports.map(resolveStatement),
    barrelImports: baseFileDetails.barrelImports.map(resolveStatement),
    dynamicImports: baseFileDetails.dynamicImports.map(resolveStatement),
    sideEffectImports: baseFileDetails.sideEffectImports.map(resolveStatement),
    singleReexports: baseFileDetails.singleReexports.map(resolveStatement),
    barrelReexports: baseFileDetails.barrelReexports.map(resolveStatement),
  };
}

/**
 * What resolution reads from a package. The base, resolved and analyzed
 * package infos all fit, so a rule can resolve a specifier it is about to
 * write the same way the specifiers already written were resolved.
 */
type ResolutionInputs = Aliases &
  Pick<BasePackageInfo, 'availableThirdPartyDependencies'> & {
    files: Pick<Map<string, Pick<BaseFileDetails, 'fileType'>>, 'has' | 'get'>;
  };

export function resolveModuleSpecifier(
  packageInfo: ResolutionInputs,
  filePath: string,
  moduleSpecifier: string | undefined
): Resolved {
  // A dynamic import with no static specifier (`import(someVariable)`) can't
  // be resolved at all and lands in the "could not resolve" bucket. An empty
  // specifier, what an editor leaves behind after auto-closing the quotes,
  // resolves to a third party module like any other unknown specifier.
  if (moduleSpecifier === undefined) {
    return {
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    };
  }

  // A module the runtime provides under a fixed name: one of Node's, or Bun's
  // `bun`, which Bun's docs have projects use without listing. These are
  // tested before aliases, so no alias can claim them.
  if (isNodeBuiltinSpecifier(moduleSpecifier)) {
    return {
      resolvedModuleType: 'builtin',
      builtinProvider: 'node',
    };
  }
  if (moduleSpecifier === 'bun') {
    return {
      resolvedModuleType: 'builtin',
      builtinProvider: 'bun',
    };
  }

  // A relative path is always first party. Anything else is first party only
  // when an alias claims it. A relative specifier ending in `/`, `.` or `..`
  // names only a folder, as in tsc. Resolving it drops that signal, so a
  // trailing separator carries it on.
  const isRelative = isRelativeSpecifier(moduleSpecifier);
  const firstPartyPath = isRelative
    ? resolve(dirname(filePath), moduleSpecifier) +
      (/(?:^|\/)\.{1,2}$|\/$/.test(moduleSpecifier) ? sep : '')
    : getAliasTarget(moduleSpecifier, packageInfo);
  if (firstPartyPath === undefined) {
    // A specifier with a prefix that no alias claimed names a module a
    // runtime or bundler plugin provides (`bun:test`, `astro:content`,
    // `virtual:pwa-register`), since no package name can contain a colon. The
    // prefix names its provider. A URL (`http:`, `https:`, `file:` or `data:`)
    // is third party.
    if (
      hasSpecifierPrefix(moduleSpecifier) &&
      !isUrlSpecifier(moduleSpecifier)
    ) {
      return {
        resolvedModuleType: 'builtin',
        builtinProvider: moduleSpecifier.slice(0, moduleSpecifier.indexOf(':')),
      };
    }
    return {
      resolvedModuleType: 'thirdParty',
    };
  }

  // Candidates are looked up in the files we analyze, so a path into a folder
  // we don't analyze, such as `dist/` or a dot-folder, or outside the package,
  // resolves to nothing. A path ending in a separator names only a folder,
  // even beside a file of the same name. It ends in one for a relative
  // specifier ending in `/`, `.` or `..`, and for an alias whose target ends
  // in one, as an alias specifier ending in `/` under a `*` does. As in tsc, a
  // `/` at the end of the key of an alias without a `*` plays no part.
  const resolvedModulePath = findModuleFile(firstPartyPath, (candidate) =>
    packageInfo.files.has(candidate)
  );
  if (!resolvedModulePath) {
    // An alias with no file behind it gives way to a package listed in
    // package.json, as TypeScript falls through to node_modules: `react` under
    // a catch-all `*` alias, or a sibling workspace package under `@app/*`.
    // Only listed packages fall through, since telling an installed package
    // from a file we ignore (generated code, say) would mean reading the
    // filesystem. A listed `@types/` package counts, so that
    // no-unlisted-dependencies applies its own check for value imports.
    if (
      !isRelative &&
      isListedDependency({
        availableThirdPartyDependencies:
          packageInfo.availableThirdPartyDependencies,
        filePath,
        specifier: moduleSpecifier,
        countTypesPackage: true,
      })
    ) {
      return {
        resolvedModuleType: 'thirdParty',
      };
    }
    return {
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    };
  }
  // A file is code here only once it parses. A code file the parser rejects
  // exists, but has no names to check, like a file that isn't code.
  if (packageInfo.files.get(resolvedModulePath)?.fileType !== 'code') {
    return {
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath,
    };
  }

  // COMPLEMENT: a JavaScript module and the declaration beside it are one
  // module, whose code comes from the first and whose types come from the
  // second. Every statement that reaches the module reads both. A declaration
  // the parser rejects has no types to give.
  const declarationPath = getDeclarationPathFor(resolvedModulePath);
  if (
    declarationPath !== undefined &&
    packageInfo.files.get(declarationPath)?.fileType === 'code'
  ) {
    return {
      resolvedModuleType: 'firstPartyCode',
      resolvedModulePath,
      resolvedDeclarationPath: declarationPath,
    };
  }
  return {
    resolvedModuleType: 'firstPartyCode',
    resolvedModulePath,
  };
}
