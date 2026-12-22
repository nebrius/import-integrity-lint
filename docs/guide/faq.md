---
title: FAQ and caveats
description: Frequently asked questions and known limitations for Import Integrity.
outline: deep
---

# FAQ and caveats

## Frequently Asked Questions

### Is Import Integrity a replacement for eslint-plugin-import / eslint-plugin-import-x?

No, not for the most part. Import Integrity replaces a few select rules from `eslint-plugin-import` and `eslint-plugin-import-x` that are known to be slow, such as `no-cycle`, but otherwise strives to coexist with these packages. It is recommended that you continue to use rules these packages provide that Import Integrity does not.

### Does Import Integrity support CommonJS?

No. If your codebase mixes CommonJS and ESM, Import Integrity will report any imports of CommonJS exports as invalid imports. If you use mixed CommonJS/ESM or CommonJS only, you should not use this plugin.

### Does Import Integrity support user-supplied resolvers like eslint-plugin-import does?

No, by design. Off-the-shelf resolvers work by reading the filesystem to see what files are available, which is inherently slow. By contrast, Import Integrity uses its own resolution algorithm that reuses information already in memory so that it never has to touch the filesystem. This resolution algorithm is one of the key reasons Import Integrity is able to achieve the performance it does.

If Import Integrity's resolution algorithm does not support your use case, please file an issue and I'll try to add support for it.

For more information, see [Phase 2: Module specifier resolution](./how-it-works.html#phase-2-module-specifier-resolution).

### When should I use `entryPointFiles` vs `externallyImportedFiles`?

Both options exempt files from unused-export analysis, but they signal different things about *who* imports the file's exports:

- Use [`entryPointFiles`](../configuration/package-level-options.html#entrypointfiles) for files that are part of your package's public API — exports intended to be consumed by other code that imports your package (whether other packages in your monorepo or consumers outside it).

- Use [`externallyImportedFiles`](../configuration/package-level-options.html#externallyimportedfiles) for files whose exports are imported by an external system such as a framework — for example, Next.js's `page.tsx` files, which the Next.js runtime imports directly without your code referencing them.

The distinction matters most in monorepos. The [`no-unused-package-exports`](../rules/no-unused-package-exports/) rule (enabled in `monorepoRecommended`) flags entry-point exports that aren't imported by any other package in the monorepo. It doesn't flag externally-imported exports, since by definition those are consumed outside the monorepo.

In single-package setups, these options are the same in practice: both options exempt the file's exports from unused-export checking. Using the right one keeps your intent clear and makes the monorepo check work correctly if you ever add this package to a monorepo.

### Why do I see a warning that no code files in a package were analyzed?

Import Integrity logs this warning when it finished analyzing a package and found no code files in it, so every rule does nothing for that package. The causes, and the fix for each:

- **The package has no files with a supported extension.** This is expected for a package that only holds a shared `tsconfig.json` or ESLint config. In monorepo mode, add the package to [`ignorePackages`](../configuration/repo-level-options#ignorepackages).
- **`packageRootDir` points at the wrong directory**, such as an empty folder or a parent of the package. Point it at the directory that contains the package's `package.json`.
- **Every code file is in a folder or has a name that is ignored by default**, such as `dist`, or a checkout inside a hidden folder like `.worktrees`. See [`defaultIgnoreOverrides`](../configuration/package-level-options#defaultignoreoverrides).
- **Every code file matches `.gitignore` or `ignorePatterns`.** See [`ignoreOverridePatterns`](../configuration/package-level-options#ignoreoverridepatterns).
- **Every code file has a syntax error**, so none of them can be parsed.

The warning is logged once per package each time the linter starts. Under ESLint's `--concurrency` or with Oxlint's threads, each worker logs it once. It has no setting of its own to turn it off; `ignorePackages` is the way to tell Import Integrity a package has nothing to analyze.

### Why does a file get no reports?

Either it has nothing to report, or Import Integrity doesn't analyze it, so every rule does nothing for it. To find out which, turn on [`debugLogging`](../configuration/repo-level-options#debuglogging), restart your editor or its lint server if you use one, and lint the file. A file that isn't analyzed gets a line in the log with the reason:

- **It is in none of the packages analyzed for the root.** This is expected for a file outside every package, such as a script at the root of a monorepo. Otherwise, check these:
  - `packageRootDir` or `monorepoRootDir` points at the wrong directory, or the monorepo's workspace configuration leaves the package out.
  - The package is named in [`ignorePackages`](../configuration/repo-level-options#ignorepackages).
  - The letter case of its path differs from the root in your settings or from the package's folder. See [ESLint inconsistently applies case sensitivity to file paths](#eslint-inconsistently-applies-case-sensitivity-to-file-paths).
  - The root in your settings and the file are reached through different paths, because one of them goes through a symlink. This happens in an editor that opened the project through a symlink, for example. Use the real path in your settings, and open or lint the project at its real path. Import Integrity also logs a warning about this, once for each root and without `debugLogging`.
  - It is reached through a symlink inside the monorepo that points at a package. Lint it at its real path. This gets no warning.
- **It is ignored**, by default or by `ignorePatterns` or `.gitignore`. This is expected for build output. To analyze it anyway, see [`defaultIgnoreOverrides`](../configuration/package-level-options#defaultignoreoverrides) and [`ignoreOverridePatterns`](../configuration/package-level-options#ignoreoverridepatterns).
- **It isn't among the files listed in the package.** Only [`one-shot` mode](../configuration/repo-level-options#mode) logs this, so run the linter from the command line, without `--fix`, to see it. In an editor or with `--fix`, such a file is analyzed at the path it was linted at, so its imports, and other files' imports of it, may not match. The causes:
  - The letter case of its path differs from the one on disk. See [ESLint inconsistently applies case sensitivity to file paths](#eslint-inconsistently-applies-case-sensitivity-to-file-paths).
  - It is in a symlinked folder inside the package. Lint it at its real path.
  - It isn't a file on disk, such as a code block that an ESLint processor takes from a Markdown file. Import Integrity can't analyze these.
- **It is not a JavaScript or TypeScript file.** See [Svelte, Vue and Astro components are not read](#svelte-vue-and-astro-components-are-not-read).
- **It contains syntax errors.** It is analyzed again once they are fixed.

## Caveats

### Non-named barrel export entry points are not tracked

If a barrel export doesn't use `* as foo`, the entry point of that barrel export isn't considered when analyzing cross-package imports. For example:

```js
// package-one/a.ts
export * from 'some-package';

// package-two/b.ts
import { something } from 'package-one/a';
```

Import Integrity won't see the second import. This means rules like [no-unused-package-exports](../rules/no-unused-package-exports/) won't flag this export as unused even if package-two stops importing it.

The [no-unnamed-entry-point-exports](../rules/no-unnamed-entry-point-exports/) rule addresses this caveat.

### ESLint inconsistently applies case sensitivity to file paths

If you pass a file pattern or path to ESLint, ESLint applies case insensitivity inconsistently. For example, given a file at `src/someFile.ts`, running `eslint src/somefile.ts` causes ESLint to parse the file but report the filename internally as `src/somefile.ts`. Import Integrity, however, only knows about the file at `src/someFile.ts`, which can lead to import resolution mismatches.

### Svelte, Vue and Astro components are not read

Import Integrity reads only JavaScript and TypeScript files, so it doesn't see the imports in a `.svelte`, `.vue` or `.astro` file. An export that only components import is reported by [no-unused-exports](../rules/no-unused-exports/), and [no-cycle](../rules/no-cycle/) misses a cycle that runs through a component.

### An `imports` target that names a package is not followed

An entry of the [`imports` field](../configuration/package-level-options#imports-in-package-json) of `package.json` whose target names a package, such as `"#dep": "some-package"`, or a module of the runtime, such as `node:crypto`, is not followed, and Import Integrity warns about it. An import through it names no file, so rules that check packages, such as [no-unlisted-dependencies](../rules/no-unlisted-dependencies/), don't check it.

### Entry-point patterns with multiple wildcards are not supported

According to the Node.js spec, it's legal to define an export pattern with multiple wildcards:

```json
{
  "exports": {
    "./utils/*": "./src/*/utils/*/something/*.ts"
  }
}
```

In this case, the single `*` from the subpath repeats in the file path. Import Integrity doesn't currently support this pattern.