---
title: How it works
description: How Import Integrity analyzes imports and exports.
outline: deep
---

# How it works

Import Integrity has to analyze how every file in a codebase imports and exports relative to every other file, while running through a per-file synchronous plugin API. This page describes the four-phase pipelined algorithm it uses to do this efficiently, and how caching at each phase keeps re-runs fast.

The four phases are:

1. Parsing each file's imports and exports into an analysis-friendly form
2. Resolving module specifiers to actual files
3. Traversing the resulting graph to link imports to their ultimate exports
4. Connecting cross-package data for monorepo analysis

Each phase has different caching characteristics, which is why they're isolated. See [Performance and Accuracy](./comparisons.md#performance-and-accuracy) for benchmark numbers showing how this design plays out in practice.

Import Integrity includes an editor mode that tightly integrates with the caching layers at each phase of the algorithm, and also polls the file system for changes. This mode keeps import/export information up to date, even if the LSP server never sees those changes, ensuring you never get stale lint errors and keeping your editor snappy.

## Phase 1: AST analysis

This phase reads in every non-ignored file inside `packageRootDir` with a known JavaScript extension (`.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`) and parses the file into an AST. In monorepos, this happens independently for each discovered package. The AST is then converted into an import/export specific form optimized for import/export analysis. A code file that has a syntax error when Import Integrity first reads it is kept as a file with no imports or exports until it parses, and is parsed again each time it changes. A file that has parsed keeps its last parse while it has a syntax error.

For example, the import statement `import { foo } from './bar'` gets boiled down to:

```js
{
  importAlias: 'foo',
  importName: 'foo',
  importType: 'single',
  isTypeImport: false,
  moduleSpecifier: './bar',
  statementNodeRange: [0, 27],
  moduleSpecifierNodeRange: [20, 27],
  symbolNodeRange: [9, 12]
}
```

A query hint after the module specifier, such as `?raw` in `'./file.txt?raw'`, is recorded apart from it as `moduleSpecifierQuery`, so `moduleSpecifier` names only the module. A URL keeps its query, which is part of the address.

This phase is by far the most performance intensive of the four phases due to file reads and AST parsing, comprising about 84% of total execution time on a cold cache. At the same time, information computed for each file is completely independent of information in any other file. This independence is exploited at the caching layer: changes to any one file do not invalidate the cache for any other file.

For example, this phase takes 2.2 seconds on a cold cache running on the VS Code codebase out of 2.6 seconds total, when run on the same system used in [the comparisons benchmarks](./comparisons.md#performance-and-accuracy). Subsequent file edits in the editor only take ~1ms due to the high cacheability of this phase.

Details for the information computed in this stage can be viewed in the [types file for base information](https://github.com/nebrius/import-integrity-lint/blob/main/src/types/base.ts).

## Phase 2: Module specifier resolution

This phase goes through every import/reexport entry from the first phase and resolves the module specifier. This phase is the second most performance intensive phase, taking around 10% of total execution time. On VS Code, this phase takes 0.26 seconds, out of 2.6 seconds total.

Import Integrity uses its own high-performance resolver to achieve this speed. It resolves module specifiers to one of three types (built-in, first party or external package) in a very specific order:

1. A built-in module that has a fixed name: one of Node.js's, as reported by `builtinModules` in the `node:module` module, or any `node:` specifier, or Bun's `bun`
2. A file within the current `packageRootDir`, aka first party, through a relative path, an alias, or the package's own name, which reaches the entry point with that specifier. An alias is a `paths` or [`alias`](../configuration/package-level-options#alias) entry, or for a name that starts with `#`, an entry of the [`imports` field](../configuration/package-level-options#imports-in-package-json) of `package.json`, which comes after a `paths` or `alias` entry that points at no file
3. A module specifier that no alias claimed and that no package name can have, since none can contain a `$`, `#` or colon:
   - A name that starts with `$` is one of SvelteKit's own modules, such as `$app/navigation`, a built-in module that SvelteKit provides
   - A name that starts with `#` names no file, since no `imports` entry matched it
   - Any other specifier with a prefix is a built-in module that a runtime or bundler plugin provides, such as `bun:test`, `astro:content` or `virtual:pwa-register`. A URL (`http:`, `https:`, `file:` or `data:`) is not a built-in.
4. A module from an [external package](#external-packages-and-modules), or a URL

Module specifiers are resolved in this order because we already have a list of built-in modules and first party files _in memory_, meaning we never have to touch the filesystem. By skipping file I/O, resolving is significantly faster than it would be otherwise, and is even on par with [OXC's Rust-based resolver](https://github.com/oxc-project/oxc-resolver) despite being written in JavaScript. We can get away with this because we move external packages to the end, and can "default" to imports being of an external package if not found in memory (the only case where file-system lookups are usually needed).

In this phase, where an import resolves depends only on its module specifier, the set of files in the package, the aliases, the entry point files, and the dependencies listed in `package.json` files (an alias that points at no file gives way to the package's own name and to a listed package). Editing a code file changes none of these, so an edit only re-resolves that file's own imports. Adding or deleting a file, making a file an entry point or no longer one, or changing the dependencies in a `package.json` file, can change where other files' imports resolve, so it re-resolves every file. The edit is by far the more common case, so caching still measurably improves performance in this phase.

Details for the information computed in this stage can be viewed in the [types file for resolved information](https://github.com/nebrius/import-integrity-lint/blob/main/src/types/resolved.ts).

### External packages and modules

An external package is any package other than the importing one: an npm package, or another package in the monorepo, imported by its package name. That holds even when [`monorepoRootDir`](../configuration/repo-level-options#monoreporootdir) is set and Import Integrity analyzes the other package too.

An external module is any module outside the package: a built-in module, a URL, or a module from an external package.

Custom rules see an import of an external package with a `resolvedModuleType` of `'thirdParty'`. For [`no-unused-package-exports`](../rules/no-unused-package-exports/), [phase 4](#phase-4-monorepo-analysis) follows imports and re-exports of another package into its entry point, except a bare `export *`, which nothing follows. For a relative path or an alias into another package's folder, see [`packageRootDir`](../configuration/repo-level-options#packagerootdir).

### How a path names a file

A relative module specifier, and an alias's target, name a file the way they do in TypeScript, tried against the files in the package:

1. A name written with a code or declaration extension can name any file of its module format, tried in this order:
   - `.js`, `.ts` and `.d.ts`: `.ts`, `.tsx`, `.js`, `.jsx`, `.d.ts`
   - `.jsx` and `.tsx`: `.tsx`, `.ts`, `.jsx`, `.js`, `.d.ts`
   - `.mjs`, `.mts` and `.d.mts`: `.mts`, `.mjs`, `.d.mts`
   - `.cjs`, `.cts` and `.d.cts`: `.cts`, `.cjs`, `.d.cts`

   So `./foo.js` names `foo.ts` when both `foo.js` and `foo.ts` exist, and `./x.ts` names `x.tsx` when only that exists. A name with any other extension is tried as written.

2. Then the whole name with each of these added, in this order: `.ts`, `.tsx`, `.js`, `.jsx`, `.d.ts`, `.mts`, `.mjs`, `.cjs`, `.json`, `.css`, `.wasm`, `.node`. So a name with no extension never names a `.cts` file, names a file that isn't code only when no code file or declaration matches, and never names a file with any other extension, such as `logo.svg` for `./logo`.
3. Last, the path as a folder, which names its index file, tried with the same extensions as step 2.

A relative specifier that ends in `/`, `.` or `..`, and an alias whose target ends in `/`, name only a folder's index. A JavaScript file with a declaration beside it (`foo.js` with `foo.d.ts`, `foo.mjs` with `foo.d.mts`, `foo.cjs` with `foo.d.cts`) is one module: a specifier that names either file resolves to the JavaScript file, and rules read both. The declaration is part of an entry point or externally imported file when the JavaScript file is one.

## Phase 3: Import graph analysis

This third phase traverses the import/export graph created in the second phase to determine the ultimate source of all imports/reexports. In addition, we store other useful pieces of information, such as collecting a list of every file that imports a specific export, and linking each import statement to a specific export statement.

This phase is the second least performance intensive, representing only about 6% of total run time. On the VS Code Codebase, this phase takes 156ms, out of 2.6 seconds total.

Linking imports to exports can be non-trivial, especially if there are a lot of reexports. For example:

```js
// a.ts
import b from './b'; // points to file d.ts!

// b.ts
export { default } from './c';

// c.ts
export { default } from './d';

// d.ts
export default 10; // Export for import in file a.ts!
```

As we've seen, this phase is not performance intensive due to all the heavy lifting we've done in the first two phases. It is also the most entangled and difficult to cache, as we saw in the example above. As a result, Import Integrity does not do any caching during this phase, since it has little effect on overall performance anyways.

Details for the information computed in this stage can be viewed in the [types file for analyzed information](https://github.com/nebrius/import-integrity-lint/blob/main/src/types/analyzed.ts).

## Phase 4: Monorepo analysis

This fourth phase collects the import graph analysis from each package in the monorepo to analyze cross-package imports and exports. This phase produces data similar to the third phase, except it utilizes information from the third phase to short-circuit many of its computations.

This phase is the least performance intensive, representing less than 1% of total run time. On the VS Code Codebase, this phase takes 14ms, out of 2.6 seconds total. Similar to the third phase, this phase is not easily cached, but any caching would have negligible effect on total performance.

Details for the information computed in this stage can also be viewed in the [types file for analyzed information](https://github.com/nebrius/import-integrity-lint/blob/main/src/types/analyzed.ts). Data populated by this phase have comments indicating that they are phase 4 data.
