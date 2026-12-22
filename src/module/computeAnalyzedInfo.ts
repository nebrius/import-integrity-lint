import type {
  AnalyzedBarrelImport,
  AnalyzedBarrelReexport,
  AnalyzedCodeFileDetails,
  AnalyzedDynamicImport,
  AnalyzedExport,
  AnalyzedPackageInfo,
  AnalyzedSingleImport,
  AnalyzedSingleReexport,
} from '../types/analyzed.js';
import type { ResolvedPackageInfo } from '../types/resolved.js';
import { isDeclarationFile } from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';

// A file's single and namespace imports by alias. A valid module binds each
// alias once. The parser checks no duplicate bindings, so a file that isn't one
// can bind an alias twice, and the first import keeps it.
function getImportsByAlias(fileInfo: AnalyzedCodeFileDetails) {
  const importsByAlias = new Map<
    string,
    AnalyzedSingleImport | AnalyzedBarrelImport
  >();
  for (const importEntry of [
    ...fileInfo.singleImports,
    ...fileInfo.barrelImports,
  ]) {
    if (!importsByAlias.has(importEntry.importAlias)) {
      importsByAlias.set(importEntry.importAlias, importEntry);
    }
  }
  return importsByAlias;
}

export function computeAnalyzedInfo(
  resolvedPackageInfo: ResolvedPackageInfo
): AnalyzedPackageInfo {
  const analyzedPackageInfo: AnalyzedPackageInfo = {
    ...resolvedPackageInfo,
    files: new Map(),
  };

  // First we initialize each detail with placeholder data, since we need a
  // completely initialized `analyzedInfo` object available before we can start
  // traversing/populating analyzed info.
  //
  // Note: externallyImportedBy is not initialized in this phase directly
  // because we need the entire package to be fully analyzed before we can
  // populate it. This will happen in the computePackageInfo phase. We define
  // the types as part of the analyzed phase for simplicity, and having a split
  // phase as more of an implementation detail.
  for (const [filePath, fileDetails] of resolvedPackageInfo.files) {
    if (fileDetails.fileType !== 'code') {
      analyzedPackageInfo.files.set(filePath, {
        fileType: 'other',
      });
      continue;
    }

    const analyzedFileInfo: AnalyzedCodeFileDetails = {
      fileType: 'code',
      entryPointSpecifier: fileDetails.entryPointSpecifier,
      isExternallyImported: fileDetails.isExternallyImported,
      lastUpdatedAt: fileDetails.lastUpdatedAt,
      exports: [],
      singleImports: [],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
    };
    analyzedPackageInfo.files.set(filePath, analyzedFileInfo);

    for (const reexportDetails of fileDetails.singleReexports) {
      analyzedFileInfo.singleReexports.push({
        ...reexportDetails,
        // If this reexport is a builtin or thirdparty reexport, we know
        // what the root module type is. However, if it's first party then
        // we don't know what the type is yet. In this case, once we
        // determine the type we'll change this value and potentially fill
        // in other details
        rootModuleType:
          reexportDetails.resolvedModuleType === 'builtin' ||
          reexportDetails.resolvedModuleType === 'thirdParty'
            ? reexportDetails.resolvedModuleType
            : undefined,
        importedBy: [],
        barrelImportedBy: [],
        externallyImportedBy: [],
      });
    }

    for (const reexportDetails of fileDetails.barrelReexports) {
      analyzedFileInfo.barrelReexports.push({
        ...reexportDetails,
        importedBy: [],
        barrelImportedBy: [],
        externallyImportedBy: [],
      });
    }

    for (const importDetails of fileDetails.singleImports) {
      analyzedFileInfo.singleImports.push({
        ...importDetails,
        // If this import is a builtin or thirdParty import, we know what
        // the root module type is. Otherwise, once we determine the type
        // during traversal we'll change this value and potentially fill
        // in other details.
        rootModuleType:
          importDetails.resolvedModuleType === 'builtin' ||
          importDetails.resolvedModuleType === 'thirdParty'
            ? importDetails.resolvedModuleType
            : undefined,
      });
    }

    for (const importDetails of fileDetails.barrelImports) {
      analyzedFileInfo.barrelImports.push({
        ...importDetails,
      });
    }

    for (const importDetails of fileDetails.dynamicImports) {
      analyzedFileInfo.dynamicImports.push({
        ...importDetails,
      });
    }

    for (const importDetails of fileDetails.sideEffectImports) {
      analyzedFileInfo.sideEffectImports.push({
        ...importDetails,
      });
    }

    // Exports come after the imports, so that an export of an imported name can
    // link to the import's analyzed entry, which carries how it resolved.
    // Phase 1 named that import by its alias, which is only for finding it, so
    // the analyzed export, which rules read, leaves it out
    let importsByAlias: ReturnType<typeof getImportsByAlias> | undefined;
    for (const {
      indirectExportOfAlias: alias,
      ...exportDetails
    } of fileDetails.exports) {
      const analyzedExport: AnalyzedExport = {
        ...exportDetails,
        importedBy: [],
        barrelImportedBy: [],
        externallyImportedBy: [],
      };
      if (alias !== undefined) {
        importsByAlias ??= getImportsByAlias(analyzedFileInfo);
        const indirectExportOf = importsByAlias.get(alias);
        // Phase 1 records an alias only for an import it also records
        /* istanbul ignore if */
        if (!indirectExportOf) {
          exitWithInternalError(
            `Export ${exportDetails.exportName} names no import of ${alias}`,
            { filePath, range: exportDetails.statementNodeRange }
          );
        }
        analyzedExport.indirectExportOf = indirectExportOf;
      }
      analyzedFileInfo.exports.push(analyzedExport);
    }
  }

  // Now that we have placeholder values for each entry, we're ready to
  // analyze/traverse the tree
  const run: Run = {
    analyzedPackageInfo,
    nameIndex: new Map(),
    runtimeViews: new Map(),
  };
  for (const [filePath, fileDetails] of analyzedPackageInfo.files) {
    // Nothing to do if this isn't a code file
    if (fileDetails.fileType !== 'code') {
      continue;
    }

    // First, analyze all imports
    // Note: we don't analyze side effect imports, since there is no imported
    // symbol to correlate to an export
    for (const importEntry of fileDetails.singleImports) {
      analyzeOrigin({ type: 'single', filePath, importEntry }, run);
    }
    for (const importEntry of fileDetails.barrelImports) {
      analyzeOrigin({ type: 'barrel', filePath, importEntry }, run);
    }
    for (const importEntry of fileDetails.dynamicImports) {
      analyzeOrigin({ type: 'barrel', filePath, importEntry }, run);
    }

    // Now, treat reexports that are also entry points as an import, so that we
    // can mark the relevant exports they point to as being imported too (since
    // in reality they are)
    for (const reexportEntry of fileDetails.singleReexports) {
      if (!reexportEntry.isEntryPoint && !reexportEntry.isExternallyImported) {
        continue;
      }
      analyzeOrigin(
        { type: 'single', filePath, importEntry: reexportEntry },
        run
      );
    }
    for (const reexportEntry of fileDetails.barrelReexports) {
      if (!reexportEntry.isEntryPoint && !reexportEntry.isExternallyImported) {
        continue;
      }
      analyzeOrigin(
        { type: 'barrel', filePath, importEntry: reexportEntry },
        run
      );
    }
  }

  return analyzedPackageInfo;
}

/**
 * The import or reexport statement whose reachability is being traced. A
 * "single" origin names one export (`import { a } from`, or an entry-point
 * `export { a } from`). A "barrel" origin yields a whole namespace object
 * (`import * as`, `import()`, or an entry-point `export *` / `export * as`).
 */
type SingleOrigin = {
  type: 'single';
  filePath: string;
  importEntry: AnalyzedSingleImport | AnalyzedSingleReexport;
};
type BarrelOrigin = {
  type: 'barrel';
  filePath: string;
  importEntry:
    AnalyzedBarrelImport | AnalyzedDynamicImport | AnalyzedBarrelReexport;
};
type Origin = SingleOrigin | BarrelOrigin;

/**
 * How an entry was reached from the origin. `single` means the origin names
 * this entry, directly or through a chain of named reexports, and the entry is
 * recorded in `importedBy`. `barrel` means the entry is a member of a
 * namespace object the origin yields, and it is recorded in
 * `barrelImportedBy`. Once a traversal passes through a namespace it stays
 * `barrel`, even when the origin itself is a single import.
 */
type Via = 'single' | 'barrel';

/**
 * Where a first party import or reexport leads: the module, and the
 * declaration file it also reads names from, if any. A module and its
 * declaration are one module split across two files, so the functions that
 * follow a target always look in both. See `resolvedDeclarationPath`.
 */
type Target = {
  resolvedModulePath: string;
  resolvedDeclarationPath?: string;
};

/** Any entry that carries `importedBy` / `barrelImportedBy` lists. */
type Reachable =
  AnalyzedExport | AnalyzedSingleReexport | AnalyzedBarrelReexport;

/**
 * Per-file lookup from export name to the entries that supply it, filled in
 * lazily, once per phase 3 run and once per phase 4 pass. Only a lookup by name
 * consults it, so traversals that never resolve a name (e.g. `import * as` of a
 * module with no reexports) never pay for building it. It is keyed on the file
 * details object, so a runtime view (see `getCachedRuntimeView`) gets an index
 * of its own.
 */
export type NameIndex = Map<AnalyzedCodeFileDetails, Map<string, Reachable[]>>;

/** Each file's runtime view, which the traversals of an `import()` read */
export type RuntimeViews = Map<
  AnalyzedCodeFileDetails,
  AnalyzedCodeFileDetails
>;

/**
 * What every traversal of one phase 3 run shares. The name index and the
 * runtime views are filled in lazily, one file at a time.
 */
type Run = {
  analyzedPackageInfo: AnalyzedPackageInfo;
  nameIndex: NameIndex;
  runtimeViews: RuntimeViews;
};

/**
 * Everything one top-level traversal needs: what the run shares, and the
 * origin and namespace-visited map that belong to this traversal only.
 */
type Context = Run & {
  origin: Origin;
  /**
   * Files whose namespace has already been marked for this origin, mapped to
   * whether that pass included the `default` export. See `markNamespace`.
   */
  namespaceVisited: Map<string, boolean>;
};

/** What a by-name resolution ends at, written onto a single origin. */
type RootInfo =
  | { rootModuleType: 'builtin' | 'thirdParty' }
  | { rootModuleType: 'firstPartyOther'; rootModulePath: string | undefined }
  | {
      rootModuleType: 'firstPartyCode';
      rootModulePath: string;
      rootExportEntry: AnalyzedExport | AnalyzedBarrelReexport;
    };

/**
 * What a by-name resolution writes onto a single origin: where the name ends,
 * or when it ends nowhere, the bare `export *` statements of modules outside
 * the package that the search passed, if any, which may or may not supply it
 */
type Resolution =
  | RootInfo
  | { rootModuleType: undefined; unfollowedBarrelSpecifiers?: string[] };

/**
 * Runs one origin to completion: a single origin resolves the one name it
 * imports, a barrel origin marks the whole namespace it yields. An origin that
 * doesn't point at first party code has nothing to reach.
 */
function analyzeOrigin(origin: Origin, run: Run) {
  if (origin.importEntry.resolvedModuleType !== 'firstPartyCode') {
    return;
  }
  const ctx: Context = { ...run, origin, namespaceVisited: new Map() };
  if (origin.type === 'single') {
    // Only a single origin has a root, and this is the one place it is written
    Object.assign(
      origin.importEntry,
      resolveName(
        ctx,
        origin.importEntry,
        origin.importEntry.importName,
        'single'
      )
    );
  } else {
    markTargetNamespace(
      ctx,
      origin.importEntry,
      namespaceIncludesDefault(origin.importEntry)
    );
  }
}

/**
 * Whether the namespace object a statement yields has a `default` member. A
 * bare `export *` is the one namespace source that never forwards `default`;
 * `import * as`, `import()`, and `export * as` all include it.
 */
function namespaceIncludesDefault(entry: BarrelOrigin['importEntry']) {
  return entry.type !== 'barrelReexport' || entry.exportName !== undefined;
}

function getCodeFileDetails(
  ctx: Context,
  filePath: string
): AnalyzedCodeFileDetails {
  const fileDetails = ctx.analyzedPackageInfo.files.get(filePath);

  /* istanbul ignore if */
  if (!fileDetails) {
    exitWithInternalError(`File ${filePath} is missing in package info`, {
      filePath: ctx.origin.filePath,
      range: ctx.origin.importEntry.statementNodeRange,
    });
  }

  // Shouldn't happen in practice, but check anyways to make TypeScript happy,
  // plus "shouldn't happen" has a funny way of coming true sometimes
  /* istanbul ignore if */
  if (fileDetails.fileType !== 'code') {
    exitWithInternalError(
      `moduleType on consumer of ${filePath} is "code", but file type is "${fileDetails.fileType}"`,
      {
        filePath: ctx.origin.filePath,
        range: ctx.origin.importEntry.statementNodeRange,
      }
    );
  }

  // An `import()` gives the module's namespace object, which holds its values
  // and none of its types, so its traversal reads each file's runtime view
  if (ctx.origin.importEntry.type !== 'dynamicImport') {
    return fileDetails;
  }
  return getCachedRuntimeView(ctx.runtimeViews, filePath, fileDetails);
}

/**
 * A file's runtime view (see `getRuntimeView`), made once per run, so that the
 * name index, which is keyed on the file details object, finds it again
 */
export function getCachedRuntimeView(
  runtimeViews: RuntimeViews,
  filePath: string,
  fileDetails: AnalyzedCodeFileDetails
) {
  let runtimeView = runtimeViews.get(fileDetails);
  if (!runtimeView) {
    runtimeView = getRuntimeView(filePath, fileDetails);
    runtimeViews.set(fileDetails, runtimeView);
  }
  return runtimeView;
}

/**
 * The entries of a code file that exist at runtime, which are all an
 * `import()` can reach: the file without its type exports and type
 * re-exports, and so without anything that only a type re-export leads to.
 *
 * A declaration file comes back whole. The parser flags a value written with
 * `declare` as a type, and `export declare function` is how tsc writes every
 * function into a declaration file, so there the flags can't tell a value
 * from a type.
 */
function getRuntimeView(
  filePath: string,
  fileDetails: AnalyzedCodeFileDetails
): AnalyzedCodeFileDetails {
  if (isDeclarationFile(filePath)) {
    return fileDetails;
  }
  return {
    ...fileDetails,
    exports: fileDetails.exports.filter((entry) => !entry.isTypeExport),
    singleReexports: fileDetails.singleReexports.filter(
      (entry) => !entry.isTypeReexport
    ),
    barrelReexports: fileDetails.barrelReexports.filter(
      (entry) => !entry.isTypeReexport
    ),
  };
}

/**
 * The entries that supply `name` in a file, or `undefined` when none does by
 * name. The list holds the file's own exports of the name, a value and a type
 * at most, with the value first, or else the one re-export of it.
 */
export function lookupName(
  nameIndex: NameIndex,
  fileDetails: AnalyzedCodeFileDetails,
  name: string
): Reachable[] | undefined {
  let names = nameIndex.get(fileDetails);
  if (!names) {
    names = new Map();
    // A module's own exports take precedence over what it reexports, and a
    // named reexport over an `export *`. A name with a value and a type
    // declaration has an own export of each, and both supply it. Any other
    // repeat of a name keeps the first. That is a SyntaxError, except for an
    // own type export beside a value re-export of the name
    // (`export type U = 1; export { U } from './b'`), which TypeScript
    // accepts. There TypeScript resolves the value through the re-export,
    // but this index holds only the type, so the plugin never follows it.
    for (const entry of fileDetails.exports) {
      const supplied = names.get(entry.exportName);
      if (!supplied) {
        names.set(entry.exportName, [entry]);
      } else if (entry.isTypeExport) {
        supplied.push(entry);
      } else {
        supplied.unshift(entry);
      }
    }
    for (const entry of fileDetails.singleReexports) {
      if (!names.has(entry.exportName)) {
        names.set(entry.exportName, [entry]);
      }
    }
    for (const entry of fileDetails.barrelReexports) {
      if (entry.exportName !== undefined && !names.has(entry.exportName)) {
        names.set(entry.exportName, [entry]);
      }
    }
    nameIndex.set(fileDetails, names);
  }
  return names.get(name);
}

/**
 * Records that the origin reaches `entry`, in the list that `via` selects.
 *
 * Phase 3 runs one origin to completion before starting the next, so every
 * push for an origin into any one list is contiguous. That is the only reason
 * checking the last element is an exact dedupe. If traversal order ever
 * interleaves origins, this has to become a per-origin set instead.
 */
function markImported(ctx: Context, entry: Reachable, via: Via) {
  const { origin } = ctx;
  if (via === 'single') {
    /* istanbul ignore if */
    if (origin.type !== 'single') {
      exitWithInternalError(
        'Attempted to record a by-name import from a namespace origin',
        {
          filePath: origin.filePath,
          range: origin.importEntry.statementNodeRange,
        }
      );
    }
    if (entry.importedBy.at(-1)?.importEntry === origin.importEntry) {
      return;
    }
    entry.importedBy.push({
      filePath: origin.filePath,
      importEntry: origin.importEntry,
    });
  } else {
    if (entry.barrelImportedBy.at(-1)?.importEntry === origin.importEntry) {
      return;
    }
    entry.barrelImportedBy.push({
      filePath: origin.filePath,
      importEntry: origin.importEntry,
    });
  }
}

/**
 * Finds what `name`, imported through `target`, refers to, recording every
 * entry the lookup passes through as reached by the origin. Returns what the
 * name ultimately resolves to, or if it wasn't found, the bare `export *`
 * statements outside the package that the searches passed.
 *
 * Code the plugin can see always wins. Only when it supplies nothing does a
 * second search let a bare `export *` of a module the plugin can't look
 * inside count as supplying the name. A single search can't do this: it is
 * depth-first, so trusting such an `export *` found under the first branch
 * would end it before a later branch that does supply the name was tried.
 */
function resolveName(
  ctx: Context,
  target: Target,
  name: string,
  via: Via
): Resolution {
  const unfollowed = new Set<string>();
  const root =
    searchTarget(ctx, target, name, {
      via,
      visited: new Set(),
      opaque: false,
      unfollowed,
    }) ??
    searchTarget(ctx, target, name, {
      via,
      visited: new Set(),
      opaque: true,
      unfollowed,
    });
  if (root) {
    return root;
  }
  return unfollowed.size
    ? { rootModuleType: undefined, unfollowedBarrelSpecifiers: [...unfollowed] }
    : { rootModuleType: undefined };
}

/**
 * One search for `name` where `target` leads. With a declaration attached,
 * both files are searched so that both files' entries are recorded as
 * reached: a JavaScript export that is only ever imported as a type is still
 * used. The declaration's answer wins, since it describes the module, but
 * when the declaration itself holds the export the root is still reported as
 * the module, since `rootModulePath` names a module, as `resolvedModulePath`
 * does.
 */
function searchTarget(
  ctx: Context,
  target: Target,
  name: string,
  search: NameSearch
): RootInfo | undefined {
  const fromModule = searchName(ctx, target.resolvedModulePath, name, search);
  const { resolvedDeclarationPath } = target;
  if (resolvedDeclarationPath === undefined) {
    return fromModule;
  }
  const fromDeclaration = searchName(
    ctx,
    resolvedDeclarationPath,
    name,
    search
  );
  if (!fromDeclaration) {
    return fromModule;
  }
  if (
    fromDeclaration.rootModuleType === 'firstPartyCode' &&
    fromDeclaration.rootModulePath === resolvedDeclarationPath
  ) {
    return { ...fromDeclaration, rootModulePath: target.resolvedModulePath };
  }
  return fromDeclaration;
}

/** One of `resolveName`'s searches. */
type NameSearch = {
  via: Via;
  visited: Set<string>;
  /**
   * Whether a bare `export *` of a first party module the plugin can't look
   * inside may supply the name
   */
  opaque: boolean;
  /**
   * The module specifiers of the bare `export *` statements of modules outside
   * the package that the search passed. Both of a resolution's searches share
   * it, and a set keeps the order met and drops a repeat, such as the same
   * `export *` in a JavaScript module and in the declaration beside it.
   */
  unfollowed: Set<string>;
};

function searchName(
  ctx: Context,
  currentFile: string,
  name: string,
  search: NameSearch
): RootInfo | undefined {
  const { via, visited } = search;
  // Keyed by file *and* name. A renaming reexport can legitimately bring the
  // search back to a file that was already probed under a different name:
  // `export * from './impl'` beside `export * from './rename'`, where rename
  // is `export { a as b } from './impl'`, probes impl for `b` and then again
  // for `a`. Keying by file alone refused that second visit and left the
  // import unresolved. The state space is finite, so cycles still terminate.
  const visitKey = `${currentFile}\0${name}`;
  if (visited.has(visitKey)) {
    return undefined;
  }
  visited.add(visitKey);
  const fileDetails = getCodeFileDetails(ctx, currentFile);

  const hits = lookupName(ctx.nameIndex, fileDetails, name);
  if (hits) {
    const [hit] = hits;
    switch (hit.type) {
      // We found the root export. A name with a value and a type export
      // supplies both, since even a type import can name the value through
      // `typeof`, and the value, which is listed first, is the root.
      case 'export': {
        for (const entry of hits) {
          markImported(ctx, entry, via);
        }
        return {
          rootModuleType: 'firstPartyCode',
          rootModulePath: currentFile,
          rootExportEntry: hit,
        };
      }

      // A named reexport: follow it by name. The reexport statement itself is
      // reached whatever its target turns out to be.
      case 'singleReexport': {
        markImported(ctx, hit, via);
        if (hit.resolvedModuleType !== 'firstPartyCode') {
          return resolveNonCodeTarget(hit);
        }
        const root = searchTarget(ctx, hit, hit.importName, search);
        if (root) {
          return root;
        }
        // Nothing past this reexport supplies the name. Keep looking through
        // this file's `export *` statements before giving up. Two kinds of
        // module get here. One is invalid: its named reexport is broken, so it
        // fails to link, which TypeScript and bundlers report, and looking on
        // is deliberately lenient. The other is valid, and only an `import()`
        // reaches it this way: a reexport of a type written without `type`
        // (`export { I } from './i'` of an interface), which the runtime view
        // past it leaves out. TypeScript drops that reexport from its output,
        // so an `export *` here may be what supplies the name at runtime.
        break;
      }

      // A named barrel reexport (`export * as name`) is as far as a name can be
      // followed: past it lies a namespace object, so everything in it is
      // reached as a namespace member.
      case 'barrelReexport': {
        markImported(ctx, hit, via);
        if (hit.resolvedModuleType !== 'firstPartyCode') {
          return resolveNonCodeTarget(hit);
        }
        markTargetNamespace(ctx, hit, namespaceIncludesDefault(hit));
        return {
          rootModuleType: 'firstPartyCode',
          rootModulePath: currentFile,
          rootExportEntry: hit,
        };
      }
    }
  }

  // No named entry supplies `name`, so it can only come through a bare
  // `export *`. Those never forward `default`, and we don't know what they
  // contain, so search each one depth-first. The statement that turns out to
  // supply the name is itself reached.
  if (name === 'default') {
    return undefined;
  }
  for (const reexportEntry of fileDetails.barrelReexports) {
    if (reexportEntry.exportName !== undefined) {
      continue;
    }
    // A name is resolved within the importing package, so an `export *` of a
    // built-in or third party module, another package in the monorepo
    // included, isn't followed, as in `import { join } from './foo'` where
    // foo.ts has `export * from 'node:path'`. Its specifier is recorded, for
    // no-unresolved-imports to name if nothing in the package supplies the
    // name, and no-external-barrel-reexports reports the `export *` itself.
    // First party modules the plugin can't look inside are handled by the
    // opaque search below.
    if (
      reexportEntry.resolvedModuleType === 'builtin' ||
      reexportEntry.resolvedModuleType === 'thirdParty'
    ) {
      search.unfollowed.add(reexportEntry.moduleSpecifier);
      continue;
    }
    if (reexportEntry.resolvedModuleType !== 'firstPartyCode') {
      continue;
    }
    const root = searchTarget(ctx, reexportEntry, name, search);
    if (root) {
      markImported(ctx, reexportEntry, via);
      return root;
    }
  }

  // In the opaque search, a bare `export *` of a first party module the
  // plugin can't look inside (a file it doesn't analyze, or a non-code file)
  // may supply the name. Any of them could, so each one is reached, and the
  // name resolves to the first.
  if (!search.opaque) {
    return undefined;
  }
  let root: RootInfo | undefined;
  for (const reexportEntry of fileDetails.barrelReexports) {
    if (
      reexportEntry.exportName === undefined &&
      reexportEntry.resolvedModuleType === 'firstPartyOther'
    ) {
      markImported(ctx, reexportEntry, via);
      root ??= resolveNonCodeTarget(reexportEntry);
    }
  }
  return root;
}

/** A reexport whose target is anything but first party code. */
type NonCodeReexport = Exclude<
  AnalyzedSingleReexport | AnalyzedBarrelReexport,
  { resolvedModuleType: 'firstPartyCode' }
>;

/**
 * Terminal step of a by-name resolution whose target is not first party code.
 * Shared by single reexports, named barrel reexports, and the bare `export *`
 * statements of the opaque search: they are identical here, and keeping one
 * copy is what keeps them from drifting apart.
 */
function resolveNonCodeTarget(hit: NonCodeReexport): RootInfo {
  switch (hit.resolvedModuleType) {
    case 'builtin':
    case 'thirdParty': {
      return { rootModuleType: hit.resolvedModuleType };
    }
    case 'firstPartyOther': {
      // A path of `undefined` means the specifier matched no file the plugin
      // knows. That can be an ignored file such as build output rather than a
      // missing one, so the name counts as resolved, just as an import
      // straight from that specifier goes unchecked.
      return {
        rootModuleType: 'firstPartyOther',
        rootModulePath: hit.resolvedModulePath,
      };
    }
  }
}

/**
 * Records every member of `file`'s namespace object as reached by the origin,
 * following reexports: a single reexport contributes exactly the export it
 * names, a named barrel reexport contributes a whole nested namespace, and a
 * bare `export *` contributes everything except `default`.
 *
 * The visited map is three-state per file: unvisited, visited without
 * `default`, visited with `default`. A revisit that now includes `default`
 * only handles the entries the first pass skipped; everything else was already
 * handled with the correct flags, since the flag for each child is determined
 * by the child statement, not by how the container was reached.
 */
function markNamespace(ctx: Context, file: string, includeDefault: boolean) {
  const previous = ctx.namespaceVisited.get(file);
  if (previous === true || previous === includeDefault) {
    return;
  }
  ctx.namespaceVisited.set(file, includeDefault);
  // On a revisit, only what the first pass skipped is new
  const onlyDefaults = previous === false;
  const fileDetails = getCodeFileDetails(ctx, file);

  const skip = (entry: { exportName: string | undefined }) => {
    const isDefault = entry.exportName === 'default';
    return (!includeDefault && isDefault) || (onlyDefaults && !isDefault);
  };

  for (const entry of fileDetails.exports) {
    if (skip(entry)) {
      continue;
    }
    markImported(ctx, entry, 'barrel');
  }
  for (const entry of fileDetails.singleReexports) {
    if (skip(entry)) {
      continue;
    }
    // Every member of the namespace is reached, whatever module it points to
    markImported(ctx, entry, 'barrel');
    // ...but a single reexport only brings the one export it names into the
    // namespace, so follow it by name rather than marking its whole file
    if (entry.resolvedModuleType === 'firstPartyCode') {
      resolveName(ctx, entry, entry.importName, 'barrel');
    }
  }
  for (const entry of fileDetails.barrelReexports) {
    if (skip(entry)) {
      continue;
    }
    markImported(ctx, entry, 'barrel');
    if (entry.resolvedModuleType === 'firstPartyCode') {
      markTargetNamespace(ctx, entry, namespaceIncludesDefault(entry));
    }
  }
}

/**
 * Records every member of the namespace `target` leads to. With a declaration
 * attached, the namespace is the union of both files' namespaces.
 */
function markTargetNamespace(
  ctx: Context,
  target: Target,
  includeDefault: boolean
) {
  markNamespace(ctx, target.resolvedModulePath, includeDefault);
  if (target.resolvedDeclarationPath !== undefined) {
    markNamespace(ctx, target.resolvedDeclarationPath, includeDefault);
  }
}
