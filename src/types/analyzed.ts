import type {
  ResolvedBarrelImport,
  ResolvedBarrelReexport,
  ResolvedCodeFileDetails,
  ResolvedDynamicImport,
  ResolvedExport,
  ResolvedOtherFileDetails,
  ResolvedPackageInfo,
  ResolvedSideEffectImport,
  ResolvedSingleImport,
  ResolvedSingleReexport,
} from './resolved.js';

type AnalyzedImportBase =
  | {
      /**
       * A rootModuleType of `undefined` indicates that either:
       * 1. The statement is a reexport statement that is not an entry point,
       * 2. The root export could not be resolved
       */
      rootModuleType: undefined;

      /**
       * The module specifiers of the bare `export *` statements of external
       * modules, which are built-in or `thirdParty`, that the search for an
       * unresolved name passed, in the order met and without repeats. A name is
       * resolved within the importing package, so these aren't followed, and
       * whether one of them supplies the name isn't known. Absent when the
       * search passed none.
       */
      unfollowedBarrelSpecifiers?: string[];

      // Similar to the resolved equivalent, we have to add this to narrow down
      // types properly in test code
      rootModulePath?: undefined;
      rootExportEntry?: undefined;
    }
  | {
      rootModuleType: 'builtin';

      // Similar to the resolved equivalent, we have to add this to narrow down
      // types properly in test code
      rootModulePath?: undefined;
      rootExportEntry?: undefined;
    }
  | {
      rootModuleType: 'thirdParty';

      // Similar to the resolved equivalent, we have to add this to narrow down
      // types properly in test code
      rootModulePath?: undefined;
      rootExportEntry?: undefined;
    }
  | {
      rootModuleType: 'firstPartyOther';

      /**
       * The absolute path of the root file with the export that the
       * import/reexport statement ultimately resolves to. In other words, if we
       * have:
       *
       * ```
       * // foo.ts
       * import { baz } from './bar'
       *
       * // bar.ts
       * export { baz } from './baz'
       *
       * // baz.ts
       * export const baz = 10;
       * ```
       *
       * then `rootModulePath` in `foo.ts` is `/path/to/baz.ts`. Contrast this
       * with `resolvedModulePath` which equals `/path/to/bar.ts`.
       *
       * Note: value is `undefined` when the last reexport in the chain points
       * at a module specifier that can't be resolved, same as
       * `resolvedModulePath` on that reexport. The plugin only knows the files
       * it analyzes, so the target may be an ignored file such as build
       * output rather than a missing one.
       */
      rootModulePath: string | undefined;

      // Similar to the resolved equivalent, we have to add this to narrow down
      // types properly in test code
      rootExportEntry?: undefined;
    }
  | {
      rootModuleType: 'firstPartyCode';

      /**
       * The absolute path of the root file with the export that the
       * import/reexport statement ultimately resolves to. In other words, if we
       * have:
       *
       * ```
       * // foo.ts
       * import { baz } from './bar'
       *
       * // bar.ts
       * export { baz } from './baz'
       *
       * // baz.ts
       * export const baz = 10;
       * ```
       *
       * then `rootModulePath` in `foo.ts` is `/path/to/baz.ts`. Contrast this
       * with `resolvedModulePath` which equals `/path/to/bar.ts`.
       *
       * Like `resolvedModulePath`, this names the module. When the root is a
       * JavaScript file with a sibling declaration, it is the JavaScript file
       * even if `rootExportEntry` comes from the declaration.
       */
      rootModulePath: string;

      /**
       * The root export entry that this import/reexport statement ultimately
       * resolves to.
       *
       * Most of the time this is an export statement, but on occasion it can
       * be a named barrel reexportin the middle of the reexport chain.
       *
       * Consider this code:
       *
       * ```
       * // foo.ts
       * import { baz } from './bar'
       *
       * // bar.ts
       * export * as baz from './baz'
       * ```
       *
       * In this case, there is a named export we found, but we can't go any
       * further because there is nothing named, or singular, past this point
       *
       * A name with a value and a type declaration has an export of each, and
       * an import of it by name reaches both. This is the value's.
       */
      rootExportEntry: AnalyzedExport | AnalyzedBarrelReexport;
    };

type AnalyzedExportBase = {
  /**
   * The single imports whose by-name resolution ends at or passes through this
   * entry. An export is listed when an import names it, directly or through a
   * chain of named reexports; a named reexport is listed when it is a link in
   * that chain; a bare `export *` is listed when it is the statement that
   * supplied the name. When no code the plugin can see supplies the name,
   * every bare `export *` of a first party module the plugin can't look
   * inside is listed, since any of them may.
   *
   * This also includes reexports that are entry points, since they are acting
   * like an import for the purposes of this plugin
   */
  importedBy: Array<{
    filePath: string;
    importEntry: AnalyzedSingleImport | AnalyzedSingleReexport;
  }>;

  // Note: this data is not computed until phase 4
  /**
   * The uses from other packages in the same monorepo that reach this entry,
   * directly or through re-exports in either package, as `importedBy` lists
   * the imports that reach an export inside a package. A use is an import, or
   * a re-export in a file a framework imports (`externallyImportedFiles`),
   * which counts as an import, as it does inside a package. Any other
   * re-export is no use by itself. A package's own use is never listed.
   *
   * An `import()` gives the module's namespace object, which holds its values
   * and none of its types, so it is not listed on a type export or a type
   * reexport. In a declaration file, whose type flags can't tell a value from
   * a type, it is listed on every export. It can still be listed on another
   * package's export that it reaches only through a type re-export in a file
   * between the entry point it names and the export.
   *
   * This list is an empty array of monorepoRootDir is not set by the user.
   */
  externallyImportedBy: Array<{
    packageRootDir: string;
    filePath: string;
    importEntry:
      | AnalyzedSingleImport
      | AnalyzedSingleReexport
      | AnalyzedBarrelImport
      | AnalyzedBarrelReexport
      | AnalyzedDynamicImport;
  }>;

  /**
   * Every import whose namespace object contains this entry: `import * as`,
   * `import()`, an entry-point `export *` / `export * as`, or a single import
   * that resolves to an `export * as` namespace. Namespace membership is
   * followed precisely: a single reexport inside a namespace contributes only
   * the export it names, a nested `export * as` contributes its whole
   * namespace, and a bare `export *` never forwards `default`. Reexport
   * statements inside the namespace are members too and are recorded here.
   *
   * The namespace object an `import()` gives holds the module's values and
   * none of its types, so an `import()` is not listed on a type export or a
   * type reexport, or on anything it could reach only through a type reexport.
   * In a declaration file, whose type flags can't tell a value from a type, it
   * is listed on every export, as other namespace imports are.
   *
   * This also includes reexports that are entry points, since they are acting
   * like an import for the purposes of this plugin
   *
   * Note: unlike `importedBy`, entries here do not actually guarantee this
   * export is actually used, since the code holding the namespace object may
   * never touch it
   */
  barrelImportedBy: Array<{
    filePath: string;
    importEntry:
      | AnalyzedBarrelReexport
      | AnalyzedSingleImport
      | AnalyzedSingleReexport
      | AnalyzedBarrelImport
      | AnalyzedDynamicImport;
  }>;
};

/* Imports */

// Note: barrel and dynamic imports can't be resolved to a single file, since
// they bundle up multiple exports that could resolve to different files
export type AnalyzedSingleImport = ResolvedSingleImport & AnalyzedImportBase;
export type AnalyzedBarrelImport = ResolvedBarrelImport;
export type AnalyzedDynamicImport = ResolvedDynamicImport;
export type AnalyzedSideEffectImport = ResolvedSideEffectImport;

/* Exports */

// An indirect export's alias is how phase 3 finds its import, and the analyzed
// export has the import itself, as indirectExportOf
export type AnalyzedExport = Omit<ResolvedExport, 'indirectExportOfAlias'> &
  AnalyzedExportBase & {
    /**
     * On an export of an imported name, which the ECMAScript spec calls an
     * indirect export, the entry of that import in the same file:
     *
     * ```
     * import { z } from 'zod';
     * import * as ns from './ns';
     * export { z, ns };
     * ```
     *
     * Here `z` has its `singleImports` entry and `ns` its `barrelImports`
     * entry. Absent on every other export, including `export default z`,
     * which exports a new binding that holds the value
     * (`export { z as default }` is linked). Such an export is the file's own
     * export, so an import of it in another file has this file as its root
     * and goes no further. Follow this property to see where the name comes
     * from. A namespace import, which names a module and nothing in it, has
     * only `resolvedModuleType`. A single import's `rootModuleType` follows
     * first party re-exports to where the name is defined, or to another
     * file's export of an imported name, where the path stops. That export's
     * `indirectExportOf` is the next step, and two files can each export a
     * name imported from the other, so a loop over these steps has to stop at
     * an entry it has seen.
     */
    indirectExportOf?: AnalyzedSingleImport | AnalyzedBarrelImport;
  };

/* Reexports */

export type AnalyzedSingleReexport = ResolvedSingleReexport &
  AnalyzedImportBase &
  AnalyzedExportBase;
export type AnalyzedBarrelReexport = ResolvedBarrelReexport &
  AnalyzedExportBase;

/* File Details */

export type AnalyzedOtherFileDetails = ResolvedOtherFileDetails;

export type AnalyzedCodeFileDetails = Omit<
  ResolvedCodeFileDetails,
  | 'exports'
  | 'singleImports'
  | 'barrelImports'
  | 'dynamicImports'
  | 'singleReexports'
  | 'barrelReexports'
> & {
  exports: AnalyzedExport[];
  singleImports: AnalyzedSingleImport[];
  barrelImports: AnalyzedBarrelImport[];
  dynamicImports: AnalyzedDynamicImport[];
  sideEffectImports: AnalyzedSideEffectImport[];
  singleReexports: AnalyzedSingleReexport[];
  barrelReexports: AnalyzedBarrelReexport[];
};

type AnalyzedFileDetails = AnalyzedOtherFileDetails | AnalyzedCodeFileDetails;

export type AnalyzedPackageInfo = Omit<ResolvedPackageInfo, 'files'> & {
  /**
   * Mapping of _absolute_ file paths to file details
   */
  files: Map<string, AnalyzedFileDetails>;
};
