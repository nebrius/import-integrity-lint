import { dirname, resolve, sep } from 'node:path';

import type {
  BaseCodeFileDetails,
  BaseOtherFileDetails,
  BasePackageInfo,
  BaseUnparseableFileDetails,
} from '../types/base.js';
import type {
  Resolved,
  ResolvedCodeFileDetails,
  ResolvedPackageInfo,
} from '../types/resolved.js';
import type { Aliases } from '../util/alias.js';
import { getAliasTarget, getSubpathImport } from '../util/alias.js';
import {
  findModuleFile,
  getDeclarationPathFor,
  getImplementationPathsFor,
  hasSpecifierPrefix,
  isNodeBuiltinSpecifier,
  isRelativeSpecifier,
  isUrlSpecifier,
} from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';
import { isListedDependency } from '../util/files.js';
import { getSubpathKey } from '../util/getSubpathEntry.js';

export function computeResolvedInfo(
  basePackageInfo: BasePackageInfo
): ResolvedPackageInfo {
  const entryPointPathBySpecifier =
    getEntryPointPathBySpecifier(basePackageInfo);
  const resolutionInputs = { ...basePackageInfo, entryPointPathBySpecifier };
  const resolvedPackageInfo: ResolvedPackageInfo = {
    ...basePackageInfo,
    files: new Map(),
    entryPointPathBySpecifier,
  };
  for (const [filePath, baseFileDetails] of basePackageInfo.files) {
    resolvedPackageInfo.files.set(
      filePath,
      baseFileDetails.fileType === 'code'
        ? resolveFile(resolutionInputs, filePath, baseFileDetails)
        : { fileType: 'other' }
    );
  }
  return resolvedPackageInfo;
}

// Each entry point file by its specifier, which a package's own name resolves
// through. A file's specifier comes from its path and the package's settings
// when the file is read, and only parsed code has one. The index reads the
// base info, where only the file the settings name has the specifier, because
// from the resolved info on a declaration beside a JavaScript entry point
// carries the same one. The index changes only when a file is added, deleted,
// parses for the first time, or is read with another specifier, and each of
// those computes the resolved info again, so the index always agrees with the
// files. Entry points changed in the settings while the editor runs reach a
// file, and the index with it, when the file is next read or ESLint is
// reloaded. When two files have one specifier, the last wins.
function getEntryPointPathBySpecifier(basePackageInfo: BasePackageInfo) {
  const entryPointPathBySpecifier = new Map<string, string>();
  for (const [filePath, fileDetails] of basePackageInfo.files) {
    if (
      fileDetails.fileType === 'code' &&
      fileDetails.entryPointSpecifier !== undefined
    ) {
      entryPointPathBySpecifier.set(fileDetails.entryPointSpecifier, filePath);
    }
  }
  return entryPointPathBySpecifier;
}

// Where an import resolves depends on its specifier, the files that exist,
// the aliases, the entry point files, and the dependencies listed in
// package.json files (an alias with no file behind it gives way to the
// package's own name and to a listed package). Editing a code file changes
// none of those, so an edit only re-resolves the edited file's own imports.
// Adding or deleting a file, changing a file's entry point, or changing a
// dependency list, is what can move other files' imports, and that recomputes
// everything. So when this runs, the
// resolved info has the same files as the base info, and the edited file is
// resolved against it, entry points included.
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
    resolveFile(resolvedPackageInfo, filePath, baseFileInfo)
  );
}

/**
 * Whether a code file is part of an entry point, or of an externally imported
 * file. A file's own path decides, as in the base info, except that a
 * declaration beside a JavaScript file is one module with it, as
 * `resolveFirstPartyFile` pairs them, so the declaration takes the JavaScript
 * file's entry point when it has none of its own, and is externally imported
 * when either file is. A declaration with no JavaScript file beside it keeps
 * its own answer.
 */
function getModuleEntryPoint(
  resolutionInputs: ResolutionInputs,
  filePath: string,
  { entryPointSpecifier, isExternallyImported }: BaseCodeFileDetails
) {
  for (const implementationPath of getImplementationPathsFor(filePath)) {
    const implementation = resolutionInputs.files.get(implementationPath);
    if (implementation?.fileType === 'code') {
      entryPointSpecifier ??= implementation.entryPointSpecifier;
      isExternallyImported ||= implementation.isExternallyImported;
    }
  }
  return { entryPointSpecifier, isExternallyImported };
}

/**
 * A code file's resolved details. Every base entry gets a resolved
 * counterpart at the same index: the range-only cache update in module.ts
 * patches resolved and analyzed entries by index from the base entries. Each
 * export and re-export gets its entry point flags here, from the file's, which
 * for a declaration can be its module's (see `getModuleEntryPoint`).
 */
function resolveFile(
  resolutionInputs: ResolutionInputs,
  filePath: string,
  baseFileDetails: BaseCodeFileDetails
): ResolvedCodeFileDetails {
  const { entryPointSpecifier, isExternallyImported } = getModuleEntryPoint(
    resolutionInputs,
    filePath,
    baseFileDetails
  );
  const entryPointFlags = {
    isEntryPoint: entryPointSpecifier !== undefined,
    isExternallyImported,
  };
  const resolveStatement = <
    Statement extends { moduleSpecifier: string | undefined },
  >(
    statement: Statement
  ) => ({
    ...statement,
    ...resolveModuleSpecifier(
      resolutionInputs,
      filePath,
      statement.moduleSpecifier
    ),
  });
  return {
    fileType: 'code',
    entryPointSpecifier,
    isExternallyImported,
    lastUpdatedAt: baseFileDetails.lastUpdatedAt,
    exports: baseFileDetails.exports.map((exportDetails) => ({
      ...exportDetails,
      ...entryPointFlags,
    })),
    singleImports: baseFileDetails.singleImports.map(resolveStatement),
    barrelImports: baseFileDetails.barrelImports.map(resolveStatement),
    dynamicImports: baseFileDetails.dynamicImports.map(resolveStatement),
    sideEffectImports: baseFileDetails.sideEffectImports.map(resolveStatement),
    singleReexports: baseFileDetails.singleReexports.map((statement) => ({
      ...resolveStatement(statement),
      ...entryPointFlags,
    })),
    barrelReexports: baseFileDetails.barrelReexports.map((statement) => ({
      ...resolveStatement(statement),
      ...entryPointFlags,
    })),
  };
}

/**
 * What resolution reads from a package. The resolved and analyzed package
 * infos fit, as does the base info with the index of its entry points, so a
 * rule can resolve a specifier it is about to write the same way the
 * specifiers already written were resolved.
 */
type ResolutionInputs = Aliases &
  Pick<
    BasePackageInfo,
    | 'availableThirdPartyDependencies'
    | 'packageName'
    | 'packageRootDir'
    | 'subpathImports'
  > &
  Pick<ResolvedPackageInfo, 'entryPointPathBySpecifier'> & {
    files: Pick<Map<string, ResolutionFileDetails>, 'has' | 'get'>;
  };

/**
 * What resolution reads of a file: its type, and for a code file, the entry
 * point flags a declaration beside it takes
 */
type ResolutionFileDetails =
  | Pick<BaseOtherFileDetails, 'fileType'>
  | Pick<BaseUnparseableFileDetails, 'fileType'>
  | Pick<
      BaseCodeFileDetails,
      'fileType' | 'entryPointSpecifier' | 'isExternallyImported'
    >;

/**
 * What an alias makes of a specifier it claims
 */
type AliasResolution = {
  // The absolute path the alias names, before any extension or index file is
  // tried, or `undefined` for an `imports` entry the plugin doesn't follow,
  // such as a `null`
  target: string | undefined;

  // The file the target reaches, if any
  file: string | undefined;

  // Whether the alias is an `imports` entry with conditions, which may name a
  // different file for each tool
  isConditional: boolean;
};

/**
 * The file a path names among the files we analyze (see `findModuleFile`), so
 * a path into a folder we don't analyze, such as `dist/` or a dot-folder, or
 * outside the package, names nothing. A path ending in a separator names only
 * a folder, even beside a file of the same name.
 */
function findPackageFile(packageInfo: ResolutionInputs, path: string) {
  return findModuleFile(path, (candidate) => packageInfo.files.has(candidate));
}

/**
 * The alias a bare specifier goes through, or `undefined` when none claims
 * it. A tsconfig `paths` or `alias` setting entry is tried first, as
 * TypeScript tries `paths` first. For a name that starts with `#`, one that
 * reaches no file gives way to the package.json `imports` entry that matches,
 * as in TypeScript, when the importing file reads the package's own
 * package.json (see `readsOwnPackageJson`). An `imports` entry claims the
 * names it matches even when it has no target.
 *
 * A target ending in a separator names only a folder, as one does for an
 * alias specifier ending in `/` under a `*`. As in tsc, a `/` at the end of
 * the key of an alias without a `*` plays no part.
 */
export function resolveAlias(
  packageInfo: ResolutionInputs,
  filePath: string,
  specifier: string
): AliasResolution | undefined {
  const target = getAliasTarget(specifier, packageInfo);
  const file =
    target === undefined ? undefined : findPackageFile(packageInfo, target);
  if (file === undefined && specifier.startsWith('#')) {
    const subpathImport = getSubpathImport(
      specifier,
      packageInfo.subpathImports
    );
    if (
      subpathImport !== undefined &&
      readsOwnPackageJson(packageInfo, filePath)
    ) {
      return {
        ...subpathImport,
        file:
          subpathImport.target === undefined
            ? undefined
            : findPackageFile(packageInfo, subpathImport.target),
      };
    }
  }
  return target === undefined
    ? undefined
    : { target, file, isConditional: false };
}

// Whether a file reads the package's own package.json for a name that starts
// with `#`. Node.js, TypeScript and Vite read the package.json nearest the
// importing file, so a file under another package.json in the package, such
// as `scripts/package.json` holding only `"type": "module"`, reads that one,
// which the plugin doesn't. The package.json files in the package are the keys
// of its dependency lists, so the nearest is the deepest key above the file.
function readsOwnPackageJson(packageInfo: ResolutionInputs, filePath: string) {
  return (
    getSubpathKey({
      filePath,
      keys: packageInfo.availableThirdPartyDependencies.keys(),
    }) === packageInfo.packageRootDir
  );
}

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

  // A relative path is always first party. A relative specifier ending in
  // `/`, `.` or `..` names only a folder, as in tsc. Resolving it drops that
  // signal, so a trailing separator carries it on.
  if (isRelativeSpecifier(moduleSpecifier)) {
    const relativeFilePath = findPackageFile(
      packageInfo,
      resolve(dirname(filePath), moduleSpecifier) +
        (/(?:^|\/)\.{1,2}$|\/$/.test(moduleSpecifier) ? sep : '')
    );
    return relativeFilePath === undefined
      ? { resolvedModuleType: 'firstPartyOther', resolvedModulePath: undefined }
      : resolveFirstPartyFile(packageInfo, relativeFilePath);
  }

  // Anything else is first party when an alias claims it, or when it names
  // the importing package itself
  const alias = resolveAlias(packageInfo, filePath, moduleSpecifier);
  if (alias?.file !== undefined) {
    return resolveFirstPartyFile(packageInfo, alias.file);
  }

  // The package's own name, or a subpath of it, reaches the entry point file
  // with that specifier, as Node.js and TypeScript resolve it through the
  // package's `exports`. An alias that reaches a file wins, as a tsconfig
  // `paths` entry does in TypeScript, and one with no file behind it gives
  // way, as TypeScript tries the package's own name before node_modules. A
  // specifier that no entry point has names no file we analyze, such as a
  // subpath that `exports` lacks or one whose file isn't code. A package with
  // no name, or an empty one, has no entry points and names nothing.
  const { packageName } = packageInfo;
  if (
    packageName &&
    (moduleSpecifier === packageName ||
      moduleSpecifier.startsWith(`${packageName}/`))
  ) {
    const entryPointPath =
      packageInfo.entryPointPathBySpecifier.get(moduleSpecifier);
    return entryPointPath === undefined
      ? { resolvedModuleType: 'firstPartyOther', resolvedModulePath: undefined }
      : resolveFirstPartyFile(packageInfo, entryPointPath);
  }

  if (alias === undefined) {
    // No package name can contain a `$`, `#` or `:`, so a specifier with one
    // of those that no alias claimed names no package:
    //
    // - A name that starts with `$` is one of SvelteKit's own modules
    //   (`$app/navigation`), which SvelteKit provides through Vite.
    // - A name that starts with `#` means something only through package.json
    //   `imports`, and no entry matched it, so it names nothing.
    // - A specifier with a prefix names a module a runtime or bundler plugin
    //   provides (`bun:test`, `astro:content`, `virtual:pwa-register`), and
    //   the prefix names its provider. A URL (`http:`, `https:`, `file:` or
    //   `data:`) is third party.
    if (moduleSpecifier.startsWith('$')) {
      return {
        resolvedModuleType: 'builtin',
        builtinProvider: 'sveltekit',
      };
    }
    if (moduleSpecifier.startsWith('#')) {
      return {
        resolvedModuleType: 'firstPartyOther',
        resolvedModulePath: undefined,
      };
    }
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

  // An alias with no file behind it gives way to a package listed in
  // package.json, as TypeScript falls through to node_modules: `react` under
  // a catch-all `*` alias, or a sibling workspace package under `@app/*`.
  // Only listed packages fall through, since telling an installed package
  // from a file we ignore (generated code, say) would mean reading the
  // filesystem. A listed `@types/` package counts, so that
  // no-unlisted-dependencies applies its own check for value imports.
  if (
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

/**
 * The resolution of a statement that reaches a file we analyze. The
 * cross-package pass resolves each entry point through this too, so another
 * package's import reaches the same files as one from inside the package.
 */
export function resolveFirstPartyFile(
  packageInfo: ResolutionInputs,
  resolvedModulePath: string
): Resolved {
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
