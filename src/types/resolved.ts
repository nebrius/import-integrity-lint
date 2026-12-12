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
      // with or without `node:`, Bun's `bun`, or a specifier with any other
      // prefix (`bun:test`, `astro:content`) that no alias claimed. A URL
      // (`http:`, `https:`, `file:` or `data:`) is third party.
      resolvedModuleType: 'builtin';

      // For some reason, passing `Resolved` when intersected with Base through
      // an Omit (aka what we do in tests) causes `resolvedModulePath` to never
      // be an allowed property. So we set this as optional+undefined to help.
      resolvedModulePath?: undefined;
      resolvedDeclarationPath?: undefined;
    }
  | {
      resolvedModuleType: 'thirdParty';

      // For some reason, passing `Resolved` when intersected with Base through
      // an Omit (aka what we do in tests) causes `resolvedModulePath` to never
      // be an allowed property. So we set this as optional+undefined to help.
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
       * it's always a non-code file is safer.
       *
       * This is also how a dynamic import with no static specifier
       * (`import(someVariable)`) is recorded: there is nothing to resolve, so
       * it has a type but no path. Rules tell the two apart by whether
       * `moduleSpecifier` is defined.
       */
      resolvedModulePath: string | undefined;

      // Only a code module can have a declaration file. Declared for the same
      // reason as `resolvedModulePath` on the builtin and third party variants.
      resolvedDeclarationPath?: undefined;
    };

/* Imports */

export type ResolvedSingleImport = BaseSingleImport & Resolved;
export type ResolvedBarrelImport = BaseBarrelImport & Resolved;
export type ResolvedDynamicImport = BaseDynamicImport & Resolved;
export type ResolvedSideEffectImport = BaseSideEffectImport & Resolved;

/* Exports */

export type ResolvedExport = BaseExport;

/* Reexports */

export type ResolvedSingleReexport = BaseSingleReexport & Resolved;
export type ResolvedBarrelReexport = BaseBarrelReexport & Resolved;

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
};
