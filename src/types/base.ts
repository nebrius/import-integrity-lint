import type { TSESTree } from '@typescript-eslint/utils';

import type { ParsedPackageSettings } from '../settings/settings.js';

/*
 * An entry carries up to three ranges, and a rule reports at the one its
 * problem is about: the statement for a problem with the statement's own form,
 * the module specifier for a problem with the module it names, and the symbol
 * for a problem with one name.
 */

export type BaseESMStatement = {
  /**
   * The AST node range of the complete ESM statement for this entry, e.g. all
   * of:
   *
   * ```
   * import { foo } from './bar'
   * ```
   */
  statementNodeRange: TSESTree.Node['range'];
};

export type BaseModuleSpecifierNodeRange = {
  /**
   * The AST node range of the module specifier as written, quotes and any query
   * hint included, e.g. `'./bar?raw'` in:
   *
   * ```
   * import { foo } from './bar?raw'
   * ```
   *
   * For a dynamic import it is the expression passed to `import()`, even when
   * that isn't a string.
   */
  moduleSpecifierNodeRange: TSESTree.Node['range'];
};

type BaseSymbolNodeRange = {
  /**
   * The AST node range of the names this entry writes, from the first to the
   * last, e.g. `foo` in `import { foo } from './bar'`, `foo as baz` in
   * `import { foo as baz } from './bar'`, `foo` in `export const foo = 1`, or
   * `default` in `export default 1`
   */
  symbolNodeRange: TSESTree.Node['range'];
};

export type BaseModuleSpecifierQuery = {
  /**
   * A query hint written after the module specifier, such as `?raw` in:
   *
   * ```
   * import text from './file.txt?raw'
   * ```
   *
   * Bundlers such as Vite read it as an instruction for how to load the
   * module. It names no part of the module, so `moduleSpecifier` holds only
   * what comes before it. Absent when there is no hint, and for a URL, whose
   * query is part of the address and stays in `moduleSpecifier`.
   */
  moduleSpecifierQuery?: string;
};

/* Imports */

export type BaseSingleImport = BaseESMStatement &
  BaseModuleSpecifierNodeRange &
  BaseSymbolNodeRange &
  BaseModuleSpecifierQuery & {
    /**
     * A top-level type that can be used at runtime to see what type of ESM
     * statement this is
     */
    type: 'singleImport';

    /**
     * Where we're importing from, e.g. `'./bar'` in:
     *
     * ```
     * import { foo } from './bar'
     * ```
     *
     * A query hint such as `?raw` is not part of it (see `moduleSpecifierQuery`).
     */
    moduleSpecifier: string;

    /**
     * What we're importing, e.g. `foo` in:
     *
     * ```
     * import { foo } from './bar'
     * ```
     */
    importName: string;

    /**
     * What we're calling the import locally. This is usually the same as
     * `importName`, but can sometimes be different. If we do:
     *
     * ```
     * import { foo as alias } from './bar'
     * ```
     *
     * then `importName` equals `foo` and `importAlias` equals `alias`
     */
    importAlias: string;

    /**
     * If true, then this is a TypeScript type import, e.g.
     *
     * ```
     * import type { Foo } from './bar'
     * ```
     */
    isTypeImport: boolean;
  };

export type BaseBarrelImport = BaseESMStatement &
  BaseModuleSpecifierNodeRange &
  BaseSymbolNodeRange &
  BaseModuleSpecifierQuery & {
    /**
     * A top-level type that can be used at runtime to see what type of ESM
     * statement this is
     */
    type: 'barrelImport';

    /**
     * Where we're importing from, e.g. `'./bar'` in:
     *
     * ```
     * import * as foo from './bar'
     * ```
     *
     * A query hint such as `?raw` is not part of it (see `moduleSpecifierQuery`).
     */
    moduleSpecifier: string;

    /**
     * What we're calling the import, named for consistency with single imports. If
     * we do:
     *
     * ```
     * import * as foo from './bar'
     * ```
     *
     * then `importAlias` equals `foo`
     */
    importAlias: string;

    /**
     * If true, then this is a TypeScript type import, e.g.
     *
     * ```
     * import type * as foo from './bar'
     * ```
     */
    isTypeImport: boolean;
  };

export type BaseDynamicImport = BaseESMStatement &
  BaseModuleSpecifierNodeRange &
  BaseModuleSpecifierQuery & {
    /**
     * A top-level type that can be used at runtime to see what type of ESM
     * statement this is
     */
    type: 'dynamicImport';

    /**
     * Where we're importing from, e.g. `'./bar'` in:
     *
     * ```
     * import('./bar')
     * ```
     *
     * Note: `undefined` when the specifier is not a string literal, e.g.
     * `import(someVariable)`. The statement is still recorded, so that every
     * import has an entry, but it cannot be resolved.
     *
     * A query hint such as `?raw` is not part of it (see `moduleSpecifierQuery`).
     */
    moduleSpecifier: string | undefined;
  };

export type BaseSideEffectImport = BaseESMStatement &
  BaseModuleSpecifierNodeRange &
  BaseModuleSpecifierQuery & {
    /**
     * A top-level type that can be used at runtime to see what type of ESM
     * statement this is
     */
    type: 'sideEffectImport';

    /**
     * Where we're importing from, e.g. `'./bar'` in:
     *
     * ```
     * import './bar';
     * ```
     *
     * Import declarations only accept a string literal, so this is always set.
     * A query hint such as `?raw` is not part of it (see `moduleSpecifierQuery`).
     */
    moduleSpecifier: string;
  };

/* Exports */

export type BaseExport = BaseESMStatement &
  BaseSymbolNodeRange & {
    /**
     * A top-level type that can be used at runtime to see what type of ESM
     * statement this is
     */
    type: 'export';

    /**
     * What we're export, e.g. `foo` in:
     *
     * ```
     * export const foo = 10;
     * ```
     *
     * A file has one export of a name, with two exceptions. Declarations that
     * TypeScript merges, such as a function's overloads or two interfaces of
     * one name, are one export, at the last of them. A name with a value and a
     * type declaration, such as
     *
     * ```
     * export const User = z.object({});
     * export type User = z.infer<typeof User>;
     * ```
     *
     * has an export of each kind, told apart by `isTypeExport`.
     */
    exportName: string; // Default exports are represented by the string "default"

    /**
     * Indicates whether or not this rexport is an entry point for the app. For
     * example, if this is a src/index.ts file specified as an export in
     * package.json, the we consider this an an entry point export since we'll
     * never see the import itself
     */
    isEntryPoint: boolean;

    /**
     * Indicates whether or not this reexport is externally imported. For example,
     * if we're running a Next.js app and this export is `getServerSideProps` in a
     * page file, the we consider this an externally imported export since we'll
     * never see the import itself
     */
    isExternallyImported: boolean;

    /**
     * If true, then this is a TypeScript type export, e.g.
     *
     * ```
     * export type Foo = 10;
     * ```
     *
     * This is the parser's flag. It is also true for a declaration exported
     * under the name of a type import, such as `export function Config() {}`
     * beside `import type { Config } from './types'`, since the parser matches
     * an export to an import by local name, and marks the export a type when
     * the import is one.
     */
    isTypeExport: boolean;

    /**
     * On an export of an imported name, which the ECMAScript spec calls an
     * indirect export, the alias the import gives the name: `z` in
     *
     * ```
     * import { z } from 'zod';
     * export { z };
     * ```
     *
     * and `b` in `import { z as b } from 'zod'; export { b as c };`. Absent on
     * every other export, including `export default z`, which exports a new
     * binding that holds the value, as `export default z + 1` would.
     * `export { z as default }` passes the imported name on as the default.
     *
     * Only phases 1 and 2 have this. Phase 3 uses it to find the import, gives
     * the analyzed export the import's entry as `indirectExportOf`, and leaves
     * this out, so rules never see it.
     */
    indirectExportOfAlias?: string;
  };

/* Reexports */

export type BaseSingleReexport = BaseESMStatement &
  BaseModuleSpecifierNodeRange &
  BaseSymbolNodeRange &
  BaseModuleSpecifierQuery & {
    /**
     * A top-level type that can be used at runtime to see what type of ESM
     * statement this is
     */
    type: 'singleReexport';

    /**
     * Where we're reexporting from, e.g. `'./bar'` in:
     *
     * ```
     * export { foo } from './bar'
     * ```
     *
     * A query hint such as `?raw` is not part of it (see `moduleSpecifierQuery`).
     */
    moduleSpecifier: string;

    /**
     * What we're reexporting, e.g. `foo` in:
     *
     * ```
     * export { foo } from './bar'
     * ```
     */
    importName: string;

    /**
     * What we're naming the reexport. This is usually the same as `importName`,
     * but can sometimes be different. If we do:
     *
     * ```
     * export { foo as alias } from './bar'
     * ```
     *
     * then `importName` equals `foo` and `exportName` equals `alias`
     */
    exportName: string;

    /**
     * If true, then this is a TypeScript type reexport, e.g.
     *
     * ```
     * export type { Foo } from './bar'
     * ```
     */
    isTypeReexport: boolean;

    /**
     * Indicates whether or not this rexport is an entry point for the app. For
     * example, if this is a src/index.ts file specified as an export in
     * package.json, the we consider this an an entry point export since we'll
     * never see the import itself
     */
    isEntryPoint: boolean;

    /**
     * Indicates whether or not this reexport is externally imported. For example,
     * if we're running a Next.js app and this export is `getServerSideProps` in a
     * page file, the we consider this an externally imported export since we'll
     * never see the import itself
     */
    isExternallyImported: boolean;
  };

export type BaseBarrelReexport = BaseESMStatement &
  BaseModuleSpecifierNodeRange &
  BaseModuleSpecifierQuery & {
    /**
     * A top-level type that can be used at runtime to see what type of ESM
     * statement this is
     */
    type: 'barrelReexport';

    /**
     * Where we're reexporting from, e.g. `'./bar'` in:
     *
     * ```
     * export * from './bar'
     * ```
     *
     * A query hint such as `?raw` is not part of it (see `moduleSpecifierQuery`).
     */
    moduleSpecifier: string;

    /**
     * If true, then this is a TypeScript type reexport, e.g.
     *
     * ```
     * export type * from './bar'
     * export type * as foo from './bar'
     * ```
     */
    isTypeReexport: boolean;

    /**
     * Indicates whether or not this rexport is an entry point for the app. For
     * example, if this is a src/index.ts file specified as an export in
     * package.json, the we consider this an an entry point export since we'll
     * never see the import itself
     */
    isEntryPoint: boolean;

    /**
     * Indicates whether or not this reexport is externally imported. For example,
     * if we're running a Next.js app and this export is `getServerSideProps` in a
     * page file, the we consider this an externally imported export since we'll
     * never see the import itself
     */
    isExternallyImported: boolean;
  } & (
    | (BaseSymbolNodeRange & {
        /**
         * The name of the rollup object, e.g. `foo` in:
         *
         * ```
         * export * as foo from './bar'
         * ```
         */
        exportName: string;
      })
    | {
        /**
         * `export * from './bar'` names no rollup object, so it writes no symbol
         */
        exportName: undefined;
        symbolNodeRange?: undefined;
      }
  );

/* File Details */

/**
 * This represents a file that is imported in ESM code, but is not an ESM file.
 * Examples include importing CSS or JSON files. These files get an entry for
 * bookkeeping reasons, but otherwise are not parsed or analyzed.
 *
 * The resolved and analyzed phases, which rules read, also use this type for a
 * code file that hasn't parsed yet in this run (see
 * `BaseUnparseableFileDetails`).
 */
export type BaseOtherFileDetails = {
  fileType: 'other';
};

/**
 * Represents an ESM file and its imports, exports, and reexports.
 */
export type BaseCodeFileDetails = {
  fileType: 'code';

  /**
   * Timestamp of when the file was last updated, or start time of the plugin,
   * whichever is later.
   */
  lastUpdatedAt: number;

  /**
   * If this file is an entry point file, `entryPointSpecifier` will be the
   * module specifier used to import it externally. If this file is not an entry
   * point, `entryPointSpecifier` will be undefined.
   *
   * For example, if this file is `src/foo.ts`, the package name is
   * `my-package`, and package.json "exports" is `{ "./foo": "./dist/foo.js" }`,
   * then `entryPointSpecifier` will be `my-package/foo`.
   */
  entryPointSpecifier: string | undefined;

  /**
   * Indicates whether or not any of this file's exports are externally imported
   */
  isExternallyImported: boolean;

  exports: BaseExport[];
  singleImports: BaseSingleImport[];
  barrelImports: BaseBarrelImport[];
  dynamicImports: BaseDynamicImport[];
  sideEffectImports: BaseSideEffectImport[];
  singleReexports: BaseSingleReexport[];
  barrelReexports: BaseBarrelReexport[];
};

/**
 * A code file the parser rejected, such as one with merge conflict markers, and
 * that hasn't parsed yet in this run. Like an `other` file, it has no imports or
 * exports, and an import of it resolves to it as `firstPartyOther`, so none of
 * its names are checked. Like a `code` file, its extension says it is code, so
 * it is parsed again each time it changes.
 *
 * A file that parsed before keeps its last parse when a later read fails, so a
 * `code` entry never becomes this one. The later phases see this file as
 * `other`, as do rules.
 */
export type BaseUnparseableFileDetails = {
  fileType: 'unparseable';
};

export type BaseFileDetails =
  BaseOtherFileDetails | BaseCodeFileDetails | BaseUnparseableFileDetails;

export type BasePackageInfo = {
  /**
   * Mapping of _absolute_ file paths to file details
   */
  files: Map<string, BaseFileDetails>;

  /**
   * The name of the package
   */
  packageName: string | undefined;

  /**
   * The root path of the package
   */
  packageRootDir: string;

  /**
   * An alias for referencing first party imports absolutely.
   */
  fixedAliases: ParsedPackageSettings['fixedAliases'];

  /**
   * For example, Next.js defaults to `@`, meaning
   * a file at `src/components/foo` can be imported anywhere with `@/components/foo`
   */
  wildcardAliases: ParsedPackageSettings['wildcardAliases'];

  /**
   * The entries of the package's package.json `imports`, such as
   * `"#lib/*": "./src/lib/*"`, through which a name that starts with `#`
   * reaches a file
   */
  subpathImports: ParsedPackageSettings['subpathImports'];

  /**
   * Mapping of available third party dependencies by module specifier name
   * scoped to the folder they're in. For example, in the case of a monorepo
   * with the following structure:
   *
   * myProject
   *   package.json
   *   one
   *     package.json
   *   two
   *     package.json
   *
   * we get:
   *
   * {
   *   '/path/to/myProject' => ['react', 'typescript'],
   *   '/path/to/myProject/one' => ['type-fest'],
   *   '/path/to/myProjecttwo' => ['react-hook-form'],
   * }
   *
   * Note: any sub-paths in module specifiers are not included here, e.g.
   * `foo/dist/file`, just `foo`
   */
  availableThirdPartyDependencies: Map<string, string[]>;
};
