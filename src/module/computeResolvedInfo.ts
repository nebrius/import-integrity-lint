import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import type { BaseCodeFileDetails, BasePackageInfo } from '../types/base.js';
import type {
  Resolved,
  ResolvedCodeFileDetails,
  ResolvedPackageInfo,
} from '../types/resolved.js';
import {
  findModuleFile,
  getDeclarationPathFor,
  isCodeFile,
} from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';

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
// and the aliases, and editing a file changes none of those. So an edit only
// re-resolves the edited file's own imports. Adding or deleting a file is what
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

const formattedBuiltinModules = builtinModules.filter(
  (m) => !m.startsWith('_')
);
for (let i = formattedBuiltinModules.length - 1; i >= 0; i--) {
  const builtinModule = formattedBuiltinModules[i];
  formattedBuiltinModules.push(`node:${builtinModule}`);
}

function resolveModuleSpecifier(
  basePackageInfo: BasePackageInfo,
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

  // Check if this is a built-in module
  if (formattedBuiltinModules.includes(moduleSpecifier)) {
    return {
      resolvedModuleType: 'builtin',
    };
  }

  // Strip Vite style import hints, e.g. `?raw`
  const specifier = moduleSpecifier.split('?')[0];
  const firstPartyPath = getFirstPartyPath(
    basePackageInfo,
    filePath,
    specifier
  );
  if (firstPartyPath === undefined) {
    return {
      resolvedModuleType: 'thirdParty',
    };
  }

  // Candidates are looked up in the files we analyze, so a path into a folder
  // we don't analyze, such as `dist/` or a dot-folder, or outside the package,
  // resolves to nothing. A specifier ending in `/`, `.` or `..` names a
  // folder, even beside a file of the same name. Making the path absolute
  // drops that signal, so it is read from the specifier.
  const resolvedModulePath = findModuleFile(
    firstPartyPath,
    (candidate) => basePackageInfo.files.has(candidate),
    /(?:^|\/)\.{1,2}$|\/$/.test(specifier)
  );
  if (!resolvedModulePath) {
    return {
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath: undefined,
    };
  }
  if (!isCodeFile(resolvedModulePath)) {
    return {
      resolvedModuleType: 'firstPartyOther',
      resolvedModulePath,
    };
  }

  // COMPLEMENT: a JavaScript module and the declaration beside it are one
  // module, whose code comes from the first and whose types come from the
  // second. Every statement that reaches the module reads both.
  const declarationPath = getDeclarationPathFor(resolvedModulePath);
  if (
    declarationPath !== undefined &&
    basePackageInfo.files.has(declarationPath)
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

/**
 * The absolute path a first party specifier names, before any extension is
 * resolved, or `undefined` if the specifier is third party
 */
function getFirstPartyPath(
  { fixedAliases, wildcardAliases }: BasePackageInfo,
  filePath: string,
  specifier: string
): string | undefined {
  // A relative path is always first party
  if (specifier.startsWith('.')) {
    return resolve(dirname(filePath), specifier);
  }

  // So is anything under a wildcard alias. The wildcard is a string
  // substitution, as in TypeScript's `paths`, so the alias's target need not
  // be a folder: `lib-*` to `src/lib-*` names `src/lib-foo` for `lib-foo`.
  for (const [alias, path] of Object.entries(wildcardAliases)) {
    if (specifier.startsWith(alias)) {
      return join(path + specifier.slice(alias.length));
    }
  }

  // And a fixed alias names its target outright. Settings store the target as
  // written, and it resolves like any other path, against the files analyzed
  // now, so a target renamed or created after settings were read is found.
  for (const [alias, path] of Object.entries(fixedAliases)) {
    if (specifier === alias) {
      return path;
    }
  }

  return undefined;
}
