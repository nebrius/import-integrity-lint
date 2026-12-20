import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { parseSync, rawTransferSupported } from 'oxc-parser';

import { nativeBinding } from '../native/binding.js';
import { decodeExtraction } from '../native/decode.js';
import type { ParsedPackageSettings } from '../settings/settings.js';
import type {
  BaseCodeFileDetails,
  BaseESMStatement,
  BaseFileDetails,
  BasePackageInfo,
} from '../types/base.js';
import {
  getTextForRange,
  isCodeFile,
  isJavaScriptFile,
  splitSpecifierQuery,
} from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';
import { getDependenciesFromPackageJson, getFilesSync } from '../util/files.js';
import { debug } from '../util/logging.js';

// Raw transfer hands the parser's result to JavaScript without turning it into
// JSON first, which is most of what a parse costs. A runtime it doesn't
// support, such as Electron, gets the default transfer, with the same result.
const RAW_TRANSFER = rawTransferSupported();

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

  const filePaths = files.map(({ filePath }) => filePath);
  const filesDetails = computeFilesDetails({
    filePaths,
    getEntryPointSpecifier,
    isExternallyImportedCheck,
  });
  for (let i = 0; i < filePaths.length; i++) {
    info.files.set(filePaths[i], filesDetails[i]);
  }

  return info;
}

type ComputeFilesDetailsOptions = {
  filePaths: string[];
  getEntryPointSpecifier: GetEntryPointSpecifier;
  isExternallyImportedCheck: IsExternallyImportedCheck;
};

// The entries of many files read from disk, in the order given. The native
// binding reads and parses them on every core. Without it, each file goes
// through `computeFileDetails` in turn, which gives the same entries.
function computeFilesDetails({
  filePaths,
  getEntryPointSpecifier,
  isExternallyImportedCheck,
}: ComputeFilesDetailsOptions): BaseFileDetails[] {
  if (!nativeBinding) {
    return filePaths.map((filePath) =>
      computeFileDetails({
        filePath,
        getEntryPointSpecifier,
        isExternallyImportedCheck,
      })
    );
  }
  const codeFilePaths = filePaths.filter(isCodeFile);
  // Taken before the files are read, so a file that changes while the others
  // are read counts as changed since
  const lastUpdatedAt = Date.now();
  const codeFilesDetails = decodeExtraction(
    nativeBinding.extractFiles(codeFilePaths.join('\0')),
    codeFilePaths,
    { getEntryPointSpecifier, isExternallyImportedCheck, lastUpdatedAt }
  );
  let nextCodeFile = 0;
  return filePaths.map((filePath) =>
    isCodeFile(filePath)
      ? codeFilesDetails[nextCodeFile++]
      : { fileType: 'other' }
  );
}

type ComputeFileDetailsOptions = {
  filePath: string;
  /**
   * The file's text, when the caller holds a version that may not be on disk,
   * such as the editor's. Read from disk when absent
   */
  fileContents?: string;
  getEntryPointSpecifier: GetEntryPointSpecifier;
  isExternallyImportedCheck: IsExternallyImportedCheck;
};

/**
 * What differs between a file's entry and the one it had before, named by the
 * outermost property that differs. A file's type comes first, then what only
 * parsed code has: the entry point it is, its statements, and their ranges.
 * Each answer's response covers the ones after it:
 *
 * - `fileType`: the path has its first entry, or a new type. Any file's imports
 *   of it can resolve differently, so every file is resolved again.
 * - `entryPointSpecifier`: the file became an entry point, stopped being one,
 *   or has a new specifier, as when the entry points in the settings change
 *   while the editor runs. An import of the package's own name, in any file or
 *   package, can reach a different file, so every file is resolved again,
 *   which also builds the index of entry points again.
 * - `statements`: an import or export was added, removed or changed, so this
 *   file's imports are resolved again.
 * - `ranges`: the same statements, which may sit at new positions.
 * - `nothing`: nothing to act on, and the new entry isn't stored.
 */
type FileChange =
  'fileType' | 'entryPointSpecifier' | 'statements' | 'ranges' | 'nothing';

export function getFileChange(
  previous: BaseFileDetails | undefined,
  updated: BaseFileDetails
): FileChange {
  // A parsed file keeps its last parse when its new contents don't parse, so a
  // save in the middle of an edit changes nothing elsewhere
  if (previous?.fileType === 'code' && updated.fileType === 'unparseable') {
    return 'nothing';
  }
  if (previous?.fileType !== updated.fileType) {
    return 'fileType';
  }
  // Only parsed code has an entry point and statements to compare
  if (previous.fileType !== 'code' || updated.fileType !== 'code') {
    return 'nothing';
  }
  if (previous.entryPointSpecifier !== updated.entryPointSpecifier) {
    return 'entryPointSpecifier';
  }
  if (haveStatementsChanged(previous, updated)) {
    return 'statements';
  }
  // The same statements, which may have moved
  return 'ranges';
}

// The positions of an entry, which a ranges-only change moves without changing
// what the entry says
const RANGE_KEYS = new Set([
  'statementNodeRange',
  'moduleSpecifierNodeRange',
  'symbolNodeRange',
]);

// Gives an entry the positions of another entry for the same statement, which
// is all that differs between them when a change moves statements and nothing
// else. Any other property stays as it is, so one that only an earlier phase
// has, such as an indirect export's alias, isn't copied onto a later one.
export function copyRanges(from: BaseESMStatement, to: BaseESMStatement) {
  for (const key of RANGE_KEYS) {
    if (key in from) {
      (to as Record<string, unknown>)[key] = (from as Record<string, unknown>)[
        key
      ];
    }
  }
}

function hasEsmEntryChanged<T extends BaseESMStatement>(
  previous: T,
  updated: T
) {
  // A property can be on one entry and not the other, and the loop below only
  // sees the previous entry's. The alias of an indirect export appears when an
  // export of a local becomes an export of an import under the same name, and
  // `moduleSpecifierQuery` when a specifier gains a query hint (`'./a?raw'`).
  // The range refresh copies only ranges, so either one has to rebuild
  if (Object.keys(previous).length !== Object.keys(updated).length) {
    return true;
  }
  for (const key of Object.keys(previous)) {
    if (RANGE_KEYS.has(key)) {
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

function haveStatementsChanged(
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

// The range from the first name an import or export entry writes to the last:
// `a`, `a as b`, a declared name, or `default` through the name of a default
// export. oxc gives null positions for a name that isn't written, such as the
// imported name of a namespace import. Only `export * from './a'` writes no
// name at all, and gets `undefined`.
function getNamesRange(
  names: { start: number | null; end: number | null }[]
): [number, number] | undefined {
  const written = names.filter(
    (name): name is { start: number; end: number } =>
      name.start !== null && name.end !== null
  );
  if (written.length === 0) {
    return undefined;
  }
  return [
    Math.min(...written.map(({ start }) => start)),
    Math.max(...written.map(({ end }) => end)),
  ];
}

/**
 * A file's entry: `other` for a file that isn't code, `unparseable` for code the
 * parser rejects, and its imports and exports otherwise. The file is read from
 * disk when no contents are given, and only when it is code.
 */
export function computeFileDetails({
  filePath,
  fileContents: givenFileContents,
  getEntryPointSpecifier,
  isExternallyImportedCheck,
}: ComputeFileDetailsOptions): BaseFileDetails {
  if (!isCodeFile(filePath)) {
    return { fileType: 'other' };
  }
  if (nativeBinding) {
    const lastUpdatedAt = Date.now();
    const extraction =
      givenFileContents === undefined
        ? nativeBinding.extractFiles(filePath)
        : nativeBinding.extractSource(filePath, givenFileContents);
    return decodeExtraction(extraction, [filePath], {
      getEntryPointSpecifier,
      isExternallyImportedCheck,
      lastUpdatedAt,
    })[0];
  }
  const fileContents = givenFileContents ?? readFileSync(filePath, 'utf-8');
  const result = parseSync(filePath, fileContents, {
    sourceType: 'module',
    // A JavaScript file parses as JSX, which accepts every JavaScript program
    // and reads it the same way, since JavaScript never starts an expression
    // with `<`. Projects often write JSX in `.js` files, and tsc parses them
    // the same way. A TypeScript file keeps the language its extension gives
    // it, because `.tsx` rejects syntax that `.ts` accepts, such as the type
    // assertion `<T>value`.
    lang: isJavaScriptFile(filePath) ? 'jsx' : undefined,
    rawTransfer: RAW_TRANSFER,
  });
  if (result.errors.length) {
    debug(
      `${filePath} contains syntax errors and cannot be analyzed until it changes`
    );
    return { fileType: 'unparseable' };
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

  // The names range of an entry that always writes a name, which is every entry
  // but an `export *` with no name
  function getSymbolNodeRange(
    namesRange: [number, number] | undefined,
    statementNodeRange: [number, number]
  ): [number, number] {
    /* istanbul ignore if */
    if (!namesRange) {
      exitWithInternalError('An import or export entry writes no name', {
        filePath,
        range: statementNodeRange,
      });
    }
    return namesRange;
  }

  for (const importEntry of result.module.staticImports) {
    const statementNodeRange: [number, number] = [
      importEntry.start,
      importEntry.end,
    ];
    const moduleSpecifierNodeRange: [number, number] = [
      importEntry.moduleRequest.start,
      importEntry.moduleRequest.end,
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
        moduleSpecifierNodeRange,
        ...specifierFields,
      });
      continue;
    }

    // Otherwise we continue processing regular imports
    for (const entry of importEntry.entries) {
      const symbolNodeRange = getSymbolNodeRange(
        getNamesRange([entry.importName, entry.localName]),
        statementNodeRange
      );
      const importAlias = entry.localName.value;

      // Check if this is a barrel import
      if (entry.importName.kind === 'NamespaceObject') {
        fileDetails.barrelImports.push({
          type: 'barrelImport',
          importAlias,
          statementNodeRange,
          moduleSpecifierNodeRange,
          symbolNodeRange,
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
          moduleSpecifierNodeRange,
          symbolNodeRange,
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

    const moduleSpecifierNodeRange: [number, number] = [
      importEntry.moduleRequest.start,
      importEntry.moduleRequest.end,
    ];

    // Unfortunately OXC only gives us the range of the specifier, but not what
    // it is. We extract this out and reparse it to see what it contains
    const moduleSpecifierText = getTextForRange(
      fileContents,
      moduleSpecifierNodeRange
    );

    const result = parseSync(randomUUID() + '.ts', moduleSpecifierText, {
      rawTransfer: RAW_TRANSFER,
    });

    // Make sure we parsed the text correctly
    /* istanbul ignore if */
    if (result.errors.length || result.program.body.length !== 1) {
      exitWithInternalError(`Error reparsing "${moduleSpecifierText}"`, {
        filePath,
        range: moduleSpecifierNodeRange,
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
      moduleSpecifierNodeRange,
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

  // The top-level statement holding a position. Export statements are always
  // top level
  function getTopLevelStatement(position: number) {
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
    return statement;
  }

  // The alias of the import that an export of an imported name exports: the
  // local name in its export specifier. The parser gives such an export the
  // import's module and imported name, and not this, which alone tells two
  // aliases of one imported name apart (`import { z as a, z as b }`).
  //
  // The parser matches an export to an import by local name alone, so it also
  // names an import for a declaration that shares a name with one, such as
  // `export const foo` or `export default function foo() {}` beside
  // `import { foo }`. That export is written as a declaration, with no
  // specifier, so it stays a plain export. Beside a type import it is a valid
  // TypeScript module, since a type and a value of one name don't conflict.
  //
  // A specifier is linked whatever else the name is. So `export { Button }`
  // beside `import type { Button }` and a local `function Button` is linked to
  // the type import, though it exports the local value too. Telling the two
  // apart would take the file's local declarations, which aren't tracked.
  function getIndirectExportAlias(
    statement: ReturnType<typeof getTopLevelStatement>,
    position: number
  ) {
    const specifier =
      statement.type === 'ExportNamedDeclaration'
        ? statement.specifiers.find(
            (node) => node.start <= position && position < node.end
          )
        : undefined;
    if (!specifier) {
      return undefined;
    }
    // A string names an export only with a `from` clause, and the parser
    // rejects one as a local name
    const { local } = specifier;
    /* istanbul ignore if */
    if (local.type === 'Literal') {
      exitWithInternalError('An export of an import has a string local name', {
        filePath,
        range: [specifier.start, specifier.end],
      });
    }
    return local.name;
  }

  for (const exportEntry of result.module.staticExports) {
    for (const entry of exportEntry.entries) {
      const isExportOfImport =
        entry.moduleRequest !== null &&
        importSpecifierStarts.has(entry.moduleRequest.start);
      const exportOfImportStatement = isExportOfImport
        ? getTopLevelStatement(entry.start)
        : undefined;
      const statementNodeRange: [number, number] = exportOfImportStatement
        ? [exportOfImportStatement.start, exportOfImportStatement.end]
        : [exportEntry.start, exportEntry.end];
      // An exported import's entry spans its specifier in the export statement
      // (`fs`, or `a as b`), but its imported name points into the import
      // statement, so the names can't give its range
      const namesRange: [number, number] | undefined = isExportOfImport
        ? [entry.start, entry.end]
        : getNamesRange([entry.importName, entry.localName, entry.exportName]);

      // Check if this is a reexport
      if (entry.moduleRequest && !isExportOfImport) {
        const specifierFields = splitSpecifierQuery(entry.moduleRequest.value);
        const moduleSpecifierNodeRange: [number, number] = [
          entry.moduleRequest.start,
          entry.moduleRequest.end,
        ];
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
            // Only `export * as name` writes a symbol. A name can be the empty
            // string (`export * as '' from './a'`), so this tests for null.
            ...(exportName !== null
              ? {
                  exportName,
                  symbolNodeRange: getSymbolNodeRange(
                    namesRange,
                    statementNodeRange
                  ),
                }
              : { exportName: undefined }),
            isTypeReexport: entry.isType,
            isEntryPoint,
            isExternallyImported,
            statementNodeRange,
            moduleSpecifierNodeRange,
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
            moduleSpecifierNodeRange,
            symbolNodeRange: getSymbolNodeRange(namesRange, statementNodeRange),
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
        // Only an export that passes on an imported binding itself is linked,
        // which is an export specifier. `export default <expression>` exports
        // the value of its expression in a new binding, and whether that value
        // is the import's can't be read from the expression's form:
        // `Object.assign(d, {})` returns `d` itself, and `(d)` is `d`, though
        // neither is written as a bare name. So a default export is never
        // linked, `export default d` included, and `export { d as default }`
        // is the way to pass on an import as the default. An export of a
        // source phase import names no import entry to link to either, since
        // that import is recorded as a side effect import.
        const indirectExportOfAlias =
          exportOfImportStatement && entry.importName.kind !== 'Source'
            ? getIndirectExportAlias(exportOfImportStatement, entry.start)
            : undefined;
        fileDetails.exports.push({
          type: 'export',
          exportName,
          isEntryPoint,
          isExternallyImported,
          isTypeExport: entry.isType,
          statementNodeRange,
          symbolNodeRange: getSymbolNodeRange(namesRange, statementNodeRange),
          ...(indirectExportOfAlias !== undefined && { indirectExportOfAlias }),
        });
      }
    }
  }

  // De-dupe exports of one name and kind, which TypeScript merges into one:
  // function overloads, and two interfaces of one name. A value and a type of
  // one name, such as `export const User = z.object({})` beside
  // `export type User = z.infer<typeof User>`, stay two exports, one of each
  // kind, since an `import()` reaches the value and not the type. Of each
  // kind we keep the last occurrence, which for overloads is the actual
  // implementation, because this is the version that users will want to
  // actually see. This is why we filter exports in reverse order after our
  // previous loop, not inline.
  //
  // The parser flags a default export's overload signature as a type, though
  // it flags a named one as a value, so a default export with overloads keeps
  // its last signature as a type export beside the implementation. That is a
  // bug in the parser: https://github.com/oxc-project/oxc/issues/31574
  const seenValueNames = new Set<string>();
  const seenTypeNames = new Set<string>();
  for (let i = fileDetails.exports.length - 1; i >= 0; i--) {
    const exportEntry = fileDetails.exports[i];
    const seenNames = exportEntry.isTypeExport ? seenTypeNames : seenValueNames;
    if (seenNames.has(exportEntry.exportName)) {
      fileDetails.exports.splice(i, 1);
    } else {
      seenNames.add(exportEntry.exportName);
    }
  }

  return fileDetails;
}
