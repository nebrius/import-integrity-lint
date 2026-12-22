import type {
  BaseBarrelImport,
  BaseBarrelReexport,
  BaseCodeFileDetails,
  BaseDynamicImport,
  BaseExport,
  BaseOtherFileDetails,
  BasePackageInfo,
  BaseSideEffectImport,
  BaseSingleImport,
  BaseSingleReexport,
} from './base.js';

export type Resolved =
  | {
      // A module the runtime or a bundler plugin provides: one of Node.js's,
      // with or without `node:`, Bun's `bun`, one of SvelteKit's, a name
      // starting with `$` (`$app/navigation`) that no alias claimed, or a
      // specifier with any other prefix (`bun:test`, `astro:content`) that no
      // alias claimed. A URL (`http:`, `https:`, `file:` or `data:`) is
      // `thirdParty`.
      resolvedModuleType: 'builtin';

      // The environment that defines the module: `node` for Node.js's own
      // modules, with or without `node:`, `bun` for `bun`, `sveltekit` for a
      // name starting with `$`, and otherwise the prefix without its colon
      // (`bun` for `bun:test`, `astro` for `astro:content`)
      builtinProvider: string;

      // Declared so that code can read a statement's paths without first
      // checking `resolvedModuleType`, and get `undefined` when the statement
      // reaches no file.
      resolvedModulePath?: undefined;
      resolvedDeclarationPath?: undefined;
    }
  | {
      // A module from an external package, referred to as `thirdParty` in code
      // for historical reasons: an npm package, or another package in the
      // monorepo, imported by its package name. That holds even when
      // `monorepoRootDir` is set and the plugin analyzes the other package too.
      // A URL has this type as well.
      resolvedModuleType: 'thirdParty';

      // Declared so that code can read a statement's paths without first
      // checking `resolvedModuleType`, and get `undefined` when the statement
      // reaches no file.
      resolvedModulePath?: undefined;
      resolvedDeclarationPath?: undefined;
    }
  | {
      resolvedModuleType: 'firstPartyCode';

      /**
       * The absolute path of the module that the import/reexport points to. For
       * the statement in a file at `/Users/bryan/myProject/src/foo.ts`:
       *
       * ```
       * import { bar } from './bar';
       * ```
       *
       * then `resolvedModulePath` is `/Users/bryan/myProject/src/bar/index.ts`
       *
       * A specifier that names the importing package itself, such as
       * `my-package` or `my-package/foo` in the package `my-package`, resolves
       * to the entry point file with that specifier.
       *
       * When the module is a JavaScript file with a sibling declaration file,
       * this is always the JavaScript file, since that is the module that runs
       * and the one aliases, restrictions, and entry points name. See
       * `resolvedDeclarationPath` for where the statement may read names.
       */
      resolvedModulePath: string;

      /**
       * The absolute path of the declaration file that describes the module,
       * when the module is a JavaScript file with a sibling declaration (e.g.
       * `bar.d.ts` beside `bar.js`). The two are one module split across two
       * files, so every statement that reaches the module reads names from
       * both.
       */
      resolvedDeclarationPath?: string;
    }
  | {
      resolvedModuleType: 'firstPartyOther';

      /**
       * The absolute path of the file that the import/reexport points to. For
       * the statement in a file at `/Users/bryan/myProject/src/foo.ts`:
       *
       * ```
       * import { bar } from './bar';
       * ```
       *
       * then `resolvedModulePath` is `/Users/bryan/myProject/src/bar/index.ts`
       *
       * Note: value is `undefined` if the import can't be resolved, aka the
       * module specifier isn't valid. While the developer's intentions might
       * have been to import a code file, we don't know for sure. Pretending
       * it's always a non-code file is safer. A specifier that names the
       * importing package itself is one of these when no entry point file has
       * that specifier. So is a name starting with `#` that no package.json
       * `imports` entry claims, or that an entry claims without a target the
       * plugin follows, such as `null`. So is an empty specifier, which names
       * no module.
       *
       * This is also how a dynamic import with no static specifier
       * (`import(someVariable)`) is recorded: there is nothing to resolve, so
       * it has a type but no path. Rules tell the two apart by whether
       * `moduleSpecifier` is defined.
       */
      resolvedModulePath: string | undefined;

      // Only a code module can have a declaration file. Declared for the same
      // reason as the paths on the builtin and third party variants.
      resolvedDeclarationPath?: undefined;
    };

/* Imports */

export type ResolvedSingleImport = BaseSingleImport & Resolved;
export type ResolvedBarrelImport = BaseBarrelImport & Resolved;
export type ResolvedDynamicImport = BaseDynamicImport & Resolved;
export type ResolvedSideEffectImport = BaseSideEffectImport & Resolved;

/* Exports */

/**
 * Whether an export or re-export is in an entry point or externally imported
 * file, which each takes from its file's details. The base info has these only
 * for the file, since a declaration beside a JavaScript file takes the
 * JavaScript file's in this phase.
 */
type EntryPointFlags = {
  /**
   * Indicates whether or not this export or re-export is an entry point for
   * the app. For example, if this is a src/index.ts file specified as an export
   * in package.json, then we consider this an entry point export since we'll
   * never see the import itself. It follows the file's `entryPointSpecifier`.
   */
  isEntryPoint: boolean;

  /**
   * Indicates whether or not this export or re-export is externally imported.
   * For example, if we're running a Next.js app and this export is
   * `getServerSideProps` in a page file, then we consider this an externally
   * imported export since we'll never see the import itself. It follows the
   * file's `isExternallyImported`.
   */
  isExternallyImported: boolean;
};

export type ResolvedExport = BaseExport & EntryPointFlags;

/* Reexports */

export type ResolvedSingleReexport = BaseSingleReexport &
  Resolved &
  EntryPointFlags;
export type ResolvedBarrelReexport = BaseBarrelReexport &
  Resolved &
  EntryPointFlags;

/* File Details */

export type ResolvedOtherFileDetails = BaseOtherFileDetails;

export type ResolvedCodeFileDetails = Omit<
  BaseCodeFileDetails,
  | 'exports'
  | 'singleImports'
  | 'barrelImports'
  | 'dynamicImports'
  | 'singleReexports'
  | 'barrelReexports'
> & {
  exports: ResolvedExport[];
  singleImports: ResolvedSingleImport[];
  barrelImports: ResolvedBarrelImport[];
  dynamicImports: ResolvedDynamicImport[];
  sideEffectImports: ResolvedSideEffectImport[];
  singleReexports: ResolvedSingleReexport[];
  barrelReexports: ResolvedBarrelReexport[];
};

type ResolvedFileDetails = ResolvedOtherFileDetails | ResolvedCodeFileDetails;

export type ResolvedPackageInfo = Omit<BasePackageInfo, 'files'> & {
  /**
   * Mapping of _absolute_ file paths to file details
   */
  files: Map<string, ResolvedFileDetails>;

  /**
   * The _absolute_ path of each entry point file, by the specifier other
   * packages import it with (its `entryPointSpecifier`), such as `my-package`
   * or `my-package/foo`. A package with no name has none.
   */
  entryPointPathBySpecifier: Map<string, string>;
};
