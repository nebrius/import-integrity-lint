import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { parseSync } from 'oxc-parser';

import type { ParsedPackageSettings } from '../settings/settings.js';
import type {
  BaseCodeFileDetails,
  BaseESMStatement,
  BasePackageInfo,
} from '../types/base.js';
import {
  getTextForRange,
  isCodeFile,
  splitSpecifierQuery,
} from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';
import { getDependenciesFromPackageJson, getFilesSync } from '../util/files.js';
import { debug } from '../util/logging.js';

type GetEntryPointSpecifier = (filePath: string) => string | undefined;
type IsExternallyImportedCheck = (filePath: string) => boolean;

type ComputeBaseInfoOptions = Pick<
  ParsedPackageSettings,
  | 'packageRootDir'
  | 'fixedAliases'
  | 'wildcardAliases'
  | 'ignorePatterns'
  | 'ignoreOverridePatterns'
  | 'defaultIgnoreOverrides'
  | 'packageName'
> & {
  getEntryPointSpecifier: GetEntryPointSpecifier;
  isExternallyImportedCheck: IsExternallyImportedCheck;
};

/**
 * Computes base ESM info for all source files recursively found in basePath
 */
export function computeBaseInfo({
  packageRootDir,
  fixedAliases,
  wildcardAliases,
  ignorePatterns,
  ignoreOverridePatterns,
  defaultIgnoreOverrides,
  packageName,
  getEntryPointSpecifier,
  isExternallyImportedCheck,
}: ComputeBaseInfoOptions): BasePackageInfo {
  const info: BasePackageInfo = {
    files: new Map(),
    packageRootDir,
    packageName,
    fixedAliases,
    wildcardAliases,
    availableThirdPartyDependencies: new Map(),
  };

  const { files, packageJsons } = getFilesSync(
    packageRootDir,
    ignorePatterns,
    ignoreOverridePatterns,
    defaultIgnoreOverrides
  );

  for (const packageJson of packageJsons) {
    info.availableThirdPartyDependencies.set(
      dirname(packageJson),
      getDependenciesFromPackageJson(packageJson)
    );
  }

  for (const { filePath } of files) {
    if (isCodeFile(filePath)) {
      const fileContents = readFileSync(filePath, 'utf-8');
      const fileDetails = computeFileDetails({
        filePath,
        fileContents,
        getEntryPointSpecifier,
        isExternallyImportedCheck,
      });
      if (fileDetails) {
        info.files.set(filePath, fileDetails);
      }
    } else {
      info.files.set(filePath, {
        fileType: 'other',
      });
    }
  }

  return info;
}

type ComputeFileDetailsOptions = {
  filePath: string;
  fileContents: string;
  getEntryPointSpecifier: GetEntryPointSpecifier;
  isExternallyImportedCheck: IsExternallyImportedCheck;
};

export function addBaseInfoForFile(
  {
    filePath,
    fileContents,
    getEntryPointSpecifier,
    isExternallyImportedCheck,
  }: ComputeFileDetailsOptions,
  basePackageInfo: BasePackageInfo
) {
  if (isCodeFile(filePath)) {
    const fileDetails = computeFileDetails({
      filePath,
      fileContents,
      getEntryPointSpecifier,
      isExternallyImportedCheck,
    });
    if (fileDetails) {
      basePackageInfo.files.set(filePath, fileDetails);
    }
  } else {
    basePackageInfo.files.set(filePath, { fileType: 'other' });
  }
}

function hasEsmEntryChanged<T extends BaseESMStatement>(
  previous: T,
  updated: T
) {
  for (const key of Object.keys(previous)) {
    if (key === 'statementNodeRange' || key === 'reportNodeRange') {
      continue;
    }
    if (
      (previous as Record<string, unknown>)[key] !==
      (updated as Record<string, unknown>)[key]
    ) {
      return true;
    }
  }
  return false;
}

function hasFileChanged(
  previousFileDetails: BaseCodeFileDetails,
  updatedFileDetails: BaseCodeFileDetails
) {
  // First, check if the number of esm statements have changed
  if (
    updatedFileDetails.exports.length !== previousFileDetails.exports.length ||
    updatedFileDetails.singleImports.length !==
      previousFileDetails.singleImports.length ||
    updatedFileDetails.barrelImports.length !==
      previousFileDetails.barrelImports.length ||
    updatedFileDetails.dynamicImports.length !==
      previousFileDetails.dynamicImports.length ||
    updatedFileDetails.sideEffectImports.length !==
      previousFileDetails.sideEffectImports.length ||
    updatedFileDetails.singleReexports.length !==
      previousFileDetails.singleReexports.length ||
    updatedFileDetails.barrelReexports.length !==
      previousFileDetails.barrelReexports.length
  ) {
    return true;
  }

  // Now, compare each ESM statement to see if any of their details changed
  for (let i = 0; i < previousFileDetails.exports.length; i++) {
    const previousExport = previousFileDetails.exports[i];
    const updatedExport = updatedFileDetails.exports[i];
    if (hasEsmEntryChanged(previousExport, updatedExport)) {
      return true;
    }
  }
  for (let i = 0; i < previousFileDetails.singleReexports.length; i++) {
    const previousReexport = previousFileDetails.singleReexports[i];
    const updatedReexport = updatedFileDetails.singleReexports[i];
    if (hasEsmEntryChanged(previousReexport, updatedReexport)) {
      return true;
    }
  }
  for (let i = 0; i < previousFileDetails.barrelReexports.length; i++) {
    const previousReexport = previousFileDetails.barrelReexports[i];
    const updatedReexport = updatedFileDetails.barrelReexports[i];
    if (hasEsmEntryChanged(previousReexport, updatedReexport)) {
      return true;
    }
  }
  for (let i = 0; i < previousFileDetails.singleImports.length; i++) {
    const previousImport = previousFileDetails.singleImports[i];
    const updatedImport = updatedFileDetails.singleImports[i];
    if (hasEsmEntryChanged(previousImport, updatedImport)) {
      return true;
    }
  }
  for (let i = 0; i < previousFileDetails.barrelImports.length; i++) {
    const previousImport = previousFileDetails.barrelImports[i];
    const updatedImport = updatedFileDetails.barrelImports[i];
    if (hasEsmEntryChanged(previousImport, updatedImport)) {
      return true;
    }
  }
  for (let i = 0; i < previousFileDetails.dynamicImports.length; i++) {
    const previousImport = previousFileDetails.dynamicImports[i];
    const updatedImport = updatedFileDetails.dynamicImports[i];
    if (hasEsmEntryChanged(previousImport, updatedImport)) {
      return true;
    }
  }
  for (let i = 0; i < previousFileDetails.sideEffectImports.length; i++) {
    const previousImport = previousFileDetails.sideEffectImports[i];
    const updatedImport = updatedFileDetails.sideEffectImports[i];
    if (hasEsmEntryChanged(previousImport, updatedImport)) {
      return true;
    }
  }
  return false;
}

export function updateBaseInfoForFile(
  {
    filePath,
    fileContents,
    getEntryPointSpecifier,
    isExternallyImportedCheck,
  }: ComputeFileDetailsOptions,
  basePackageInfo: BasePackageInfo
): boolean {
  const previousFileDetails = basePackageInfo.files.get(filePath);
  /* istanbul ignore if */
  if (!isCodeFile(filePath)) {
    exitWithInternalError(
      `updateBaseInfoForFile called for non-code file ${filePath}`
    );
  }
  /* istanbul ignore if */
  if (!previousFileDetails) {
    exitWithInternalError(
      `updateBaseInfoForFile called for file ${filePath} that didn't previously exist`
    );
  }
  /* istanbul ignore if */
  if (previousFileDetails.fileType !== 'code') {
    exitWithInternalError(
      `previous file type was not code for file ${filePath}`
    );
  }
  const updatedFileDetails = computeFileDetails({
    filePath,
    fileContents,
    getEntryPointSpecifier,
    isExternallyImportedCheck,
  });

  if (updatedFileDetails) {
    basePackageInfo.files.set(filePath, updatedFileDetails);
  }
  return (
    !!updatedFileDetails &&
    hasFileChanged(previousFileDetails, updatedFileDetails)
  );
}

export function deleteBaseInfoForFile(
  filePath: string,
  basePackageInfo: BasePackageInfo
) {
  basePackageInfo.files.delete(filePath);
}

// The range from the first name an import or export entry writes to the last:
// `a`, `a as b`, a declared name, or `default` through the name of a default
// export. oxc gives null positions for a name that isn't written, such as the
// imported name of a namespace import. An entry that writes no name at all, as
// in `export * from './a'`, gets the range of its statement.
function getNamesRange(
  names: { start: number | null; end: number | null }[],
  statementNodeRange: [number, number]
): [number, number] {
  const written = names.filter(
    (name): name is { start: number; end: number } =>
      name.start !== null && name.end !== null
  );
  if (written.length === 0) {
    return statementNodeRange;
  }
  return [
    Math.min(...written.map(({ start }) => start)),
    Math.max(...written.map(({ end }) => end)),
  ];
}

function computeFileDetails({
  filePath,
  fileContents,
  getEntryPointSpecifier,
  isExternallyImportedCheck,
}: ComputeFileDetailsOptions): BaseCodeFileDetails | undefined {
  const result = parseSync(filePath, fileContents, {
    sourceType: 'module',
  });
  if (result.errors.length) {
    debug(
      `${filePath} contains syntax errors and cannot be analyzed. File will be ignored`
    );
    return;
  }

  const fileDetails: BaseCodeFileDetails = {
    fileType: 'code',
    lastUpdatedAt: Date.now(),
    singleImports: [],
    barrelImports: [],
    dynamicImports: [],
    sideEffectImports: [],
    singleReexports: [],
    barrelReexports: [],
    exports: [],
    entryPointSpecifier: getEntryPointSpecifier(filePath),
    isExternallyImported: isExternallyImportedCheck(filePath),
  };

  const isEntryPoint = fileDetails.entryPointSpecifier !== undefined;
  const isExternallyImported = fileDetails.isExternallyImported;

  for (const importEntry of result.module.staticImports) {
    const statementNodeRange: [number, number] = [
      importEntry.start,
      importEntry.end,
    ];
    // A query hint such as `?raw` is recorded apart from the specifier, here
    // and for every other statement, so that later phases and rules read a
    // specifier that names only the module
    const specifierFields = splitSpecifierQuery(
      importEntry.moduleRequest.value
    );

    // Check if this imports no exports: a side effect import, or a source
    // phase import (`import source m from './m.wasm'`), which binds the
    // module's compiled source and none of its exports
    if (
      importEntry.entries.every((entry) => entry.importName.kind === 'Source')
    ) {
      fileDetails.sideEffectImports.push({
        type: 'sideEffectImport',
        statementNodeRange,
        reportNodeRange: statementNodeRange,
        ...specifierFields,
      });
      continue;
    }

    // Otherwise we continue processing regular imports
    for (const entry of importEntry.entries) {
      const reportNodeRange = getNamesRange(
        [entry.importName, entry.localName],
        statementNodeRange
      );
      const importAlias = entry.localName.value;

      // Check if this is a barrel import
      if (entry.importName.kind === 'NamespaceObject') {
        fileDetails.barrelImports.push({
          type: 'barrelImport',
          importAlias,
          statementNodeRange,
          reportNodeRange,
          ...specifierFields,
          isTypeImport: entry.isType,
        });
      } else {
        const importName =
          entry.importName.kind === 'Default'
            ? 'default'
            : entry.importName.name;
        /* istanbul ignore if */
        if (!importName) {
          exitWithInternalError(`importName is undefined`);
        }
        fileDetails.singleImports.push({
          type: 'singleImport',
          importName,
          importAlias,
          statementNodeRange,
          reportNodeRange,
          ...specifierFields,
          isTypeImport: entry.isType,
        });
      }
    }
  }

  for (const importEntry of result.module.dynamicImports) {
    const statementNodeRange: [number, number] = [
      importEntry.start,
      importEntry.end,
    ];

    // Unfortunately OXC only gives us the range of the specifier, but not what
    // it is. We extract this out and reparse it to see what it contains
    const moduleSpecifierText = getTextForRange(fileContents, [
      importEntry.moduleRequest.start,
      importEntry.moduleRequest.end,
    ]);

    const result = parseSync(randomUUID() + '.ts', moduleSpecifierText);

    // Make sure we parsed the text correctly
    /* istanbul ignore if */
    if (result.errors.length || result.program.body.length !== 1) {
      exitWithInternalError(`Error reparsing "${moduleSpecifierText}"`, {
        filePath,
        range: [importEntry.moduleRequest.start, importEntry.moduleRequest.end],
      });
    }

    // Every import statement gets an entry. If the specifier is a string
    // literal we record it. Otherwise (a variable, a template literal, a call)
    // it can't be analyzed statically, and the entry records that with an
    // undefined specifier, so later phases and rules can see that the
    // statement exists without pretending to know where it points.
    const body = result.program.body[0];
    const moduleSpecifier =
      body.type === 'ExpressionStatement' &&
      body.expression.type === 'Literal' &&
      typeof body.expression.value === 'string'
        ? body.expression.value
        : undefined;
    if (moduleSpecifier === undefined) {
      debug(
        `dynamic import ${moduleSpecifierText} in ${filePath} does not have a static specifier and cannot be resolved`
      );
    }
    fileDetails.dynamicImports.push({
      type: 'dynamicImport',
      statementNodeRange,
      reportNodeRange: statementNodeRange,
      ...(moduleSpecifier === undefined
        ? { moduleSpecifier }
        : splitSpecifierQuery(moduleSpecifier)),
    });
  }

  // The parser files an export of an imported name (`import fs from 'fs';
  // export { fs }`) as a re-export of the imported module, attached to the
  // import statement. The export statement names no module, so it is recorded
  // as an export of this file, at its own statement, and only the import names
  // the module. Such an entry's module request is an import statement's
  // specifier, which a written `export ... from` never is.
  const importSpecifierStarts = new Set(
    result.module.staticImports.map(
      (importEntry) => importEntry.moduleRequest.start
    )
  );

  // The range of the top-level statement holding a position. Export statements
  // are always top level, and the AST is only parsed when this is first called
  function getTopLevelStatementRange(position: number): [number, number] {
    const statement = result.program.body.find(
      (node) => node.start <= position && position < node.end
    );
    /* istanbul ignore if */
    if (!statement) {
      exitWithInternalError('Could not find the statement of an export', {
        filePath,
        range: [position, position],
      });
    }
    return [statement.start, statement.end];
  }

  for (const exportEntry of result.module.staticExports) {
    for (const entry of exportEntry.entries) {
      const isExportOfImport =
        entry.moduleRequest !== null &&
        importSpecifierStarts.has(entry.moduleRequest.start);
      const statementNodeRange: [number, number] = isExportOfImport
        ? getTopLevelStatementRange(entry.start)
        : [exportEntry.start, exportEntry.end];
      // An exported import's entry spans its specifier in the export statement
      // (`fs`, or `a as b`), but its imported name points into the import
      // statement, so the names can't give its range
      const reportNodeRange: [number, number] = isExportOfImport
        ? [entry.start, entry.end]
        : getNamesRange(
            [entry.importName, entry.localName, entry.exportName],
            statementNodeRange
          );

      // Check if this is a reexport
      if (entry.moduleRequest && !isExportOfImport) {
        const specifierFields = splitSpecifierQuery(entry.moduleRequest.value);
        const isBarrel =
          // All indicates there is an alias, aka `export * as a from './a'`
          entry.importName.kind === 'All' ||
          // AllButDefault indicates there is not an alias, aka `export * from './a'`
          entry.importName.kind === 'AllButDefault';

        if (isBarrel) {
          const exportName = entry.exportName.name;
          fileDetails.barrelReexports.push({
            type: 'barrelReexport',
            ...specifierFields,
            exportName: exportName ?? undefined,
            isTypeReexport: entry.isType,
            isEntryPoint,
            isExternallyImported,
            statementNodeRange,
            reportNodeRange,
          });
        } else {
          const importName = entry.importName.name;
          /* istanbul ignore if */
          if (!importName) {
            exitWithInternalError(`importName is undefined`);
          }
          const exportName = entry.exportName.name;
          /* istanbul ignore if */
          if (!exportName) {
            exitWithInternalError(`exportName is undefined`);
          }
          fileDetails.singleReexports.push({
            type: 'singleReexport',
            ...specifierFields,
            importName,
            exportName,
            isTypeReexport: entry.isType,
            isEntryPoint,
            isExternallyImported,
            statementNodeRange,
            reportNodeRange,
          });
        }
      }

      // Otherwise this is a standard export, not a reexport
      else {
        const exportName =
          entry.exportName.kind === 'Default'
            ? 'default'
            : entry.exportName.name;
        /* istanbul ignore if */
        if (!exportName) {
          exitWithInternalError(`exportName is undefined`);
        }
        fileDetails.exports.push({
          type: 'export',
          exportName,
          isEntryPoint,
          isExternallyImported,
          isTypeExport: entry.isType,
          statementNodeRange,
          reportNodeRange,
        });
      }
    }
  }

  // De-dupe exports with the same name (e.g. TypeScript function overloads).
  // We keep the last occurrence, which is the actual implementation, because
  // this is the version that users will want to actually see. This is why
  // we filter exports in reverse order after our previous loop, not inline.
  const seenExportNames = new Set<string>();
  for (let i = fileDetails.exports.length - 1; i >= 0; i--) {
    const exportEntry = fileDetails.exports[i];
    if (seenExportNames.has(exportEntry.exportName)) {
      fileDetails.exports.splice(i, 1);
    } else {
      seenExportNames.add(exportEntry.exportName);
    }
  }

  return fileDetails;
}
