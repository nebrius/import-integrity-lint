---
title: Package-level options
description: Package-level Import Integrity configuration options.
outline: deep
---

# Package-level options

The remaining options are package-scoped. In single-repo mode, place them in `settings['import-integrity']` or in a `import-integrity.config.json`/`import-integrity.config.jsonc` file in `packageRootDir` (but not both). In monorepo mode, place them in a package's Import Integrity config if that package needs non-default values. To set an option for every package in a monorepo at once, use a [base config](./#base-config) at the monorepo root. The examples below use the single-repo form.

## `alias`

Type: `Record<string, string>`

Default: aliases in `tsconfig.json`

`alias` defines a set of module specifier aliases. For example, if you use Next.js with its default configuration, you're probably familiar with the alias it creates: `@/*` points to `src/*`, such that a file inside of `src` can import `src/components/foo/index.ts` with `@/components/foo`.

Import Integrity defaults to the `paths` in `tsconfig.json`, if present, read the way TypeScript reads them: through `extends`, so a config's own `paths` replace its base's and an inherited `baseUrl` applies. There are a few limitations:

- Aliases that point to files outside of `packageRootDir` are ignored
- Aliases whose key is a relative path (starting with `./` or `../`, or exactly `.` or `..`) are ignored, since a relative module specifier is always resolved relative to the importing file
- Aliases with more than one file, e.g. `"@/": ["a.ts", "b.ts"]`, are ignored
- Aliases whose key and file don't both end with a `*`, unless neither contains one, are ignored with a warning, e.g. `"@/*": ["./src/index.ts"]` or `"@/*.js": ["./src/*.js"]`

An alias whose file doesn't exist yet, such as one into a folder of generated code, is kept, as TypeScript keeps it, and imports through it name no file until the file exists. Import Integrity warns about it. An alias into a folder Import Integrity never analyzes, such as `dist` or a folder whose name starts with a `.`, is kept too, and imports through it name no file.

Example:

```js
{
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      alias: {
        '@/*': 'src/*',
        'foo': 'src/foo.ts',
      },
    },
  },
}
```

Note: patterns with a single star after them will match any symbols/files that start with the symbol/filepath. An alias without a star matches only that module specifier, as written, so `"@lib/"` matches `@lib/` and not `@lib`. Its target names a folder when it ends with `/`, as in TypeScript.

An alias's target names a file the way a relative import does (see [How a path names a file](../guide/how-it-works#how-a-path-names-a-file)), so a target of `./src/x.js` names `src/x.ts`. That differs from TypeScript in one case: a target written as a `.d.ts` beside a TypeScript file of the same name, such as `./x.d.ts` beside `x.ts`, names `x.ts`, where TypeScript takes the `.d.ts`.

When more than one alias matches a module specifier, Import Integrity picks one the way TypeScript does, whatever order they are declared in: an alias without a star that matches exactly, else the starred alias with the longest prefix. It never tries a second alias, though an alias ignored for one of the reasons above doesn't claim any module specifiers, so another alias can. A module specifier that leaves nothing for the star, such as `@/` for `"@/*"`, names no file, as in TypeScript. If the alias it picks points at no file, and the module specifier is the package's own name or a subpath of it, the import reaches the [entry point](#entrypointfiles) with that specifier, as TypeScript tries the package's own name next. Otherwise, if the module specifier names a package listed in a `package.json`, the import is treated as an import of that package, the way TypeScript falls back to `node_modules`. This matters for a catch-all `"*"` alias, and for an alias such as `@app/*` whose prefix is shared with workspace packages.

`alias` replaces the `paths` in `tsconfig.json`. The `imports` field of `package.json` is read either way.

### `imports` in `package.json`

Import Integrity reads the [`imports` field](https://nodejs.org/api/packages.html#subpath-imports) of each package's `package.json`, as aliases for module specifiers that start with `#`. A SvelteKit 3 project imports its `src/lib` folder through one:

```json
{
  "imports": {
    "#lib": "./src/lib/index.js",
    "#lib/*": "./src/lib/*"
  }
}
```

An entry's key either has no `*`, or has one `*` anywhere. Its target can hold any number of `*`, and the text the key's `*` matched takes the place of each, as in Node.js. So `"#u/*": "./src/u/*.js"` reaches `src/u/b.ts` for `#u/b`, and `"#i/*.js": "./src/i/*.js"` matches only names that end in `.js`. A target with conditions gives the one target that the precedence of conditions below picks, and an array gives the first of its entries that names a target. A target under the `outDir` of `tsconfig.json` is read under `rootDir` instead, as TypeScript reads it, so `./dist/lib/*` reaches `src/lib`.

The conditions are read in this order, whatever order the target lists them in: `node-addons`, `node`, `import`, `require`, `module-sync`, `default`, `types`. Import Integrity reads `exports` the same way.

A target names files the way any alias's target does (see [How a path names a file](../guide/how-it-works#how-a-path-names-a-file)). So `#lib/x` reaches `src/lib/x.ts` under `"#lib/*": "./src/lib/*"`, as Vite resolves it, though TypeScript and Node.js read only `#lib/x.js` that way. [prefer-alias-imports](../rules/prefer-alias-imports/) writes only module specifiers that TypeScript and Node.js read.

When an `alias` or `paths` entry and an `imports` entry both match a module specifier, the `alias` or `paths` entry wins, as TypeScript tries `paths` first. If it points at no file, the `imports` entry is used instead. Among `imports` entries, the one whose key is the module specifier wins, else the one with the longest text before the `*`, then the one with the longest key, as in Node.js.

A file reads the `imports` of the nearest `package.json` above it, as in Node.js and TypeScript, and Import Integrity reads only the package's own. So in a file under another `package.json` in the package, such as `scripts/package.json` holding only `"type": "module"`, a module specifier that starts with `#` names no file.

An entry whose target is `null` blocks the names it matches, as in Node.js, even beside a broader pattern that would match them. Import Integrity doesn't follow an entry whose target names a package (`"#dep": "some-package"`), a module of the runtime (`node:crypto`), or a file outside the package, and warns about it. Such an entry still claims the names it matches, which name no file. A key with more than one `*` is ignored with a warning, since Node.js never matches it. A module specifier that starts with `#` and that no entry matches names no file, and is never reported as an unlisted package.

## `entryPointFiles`

Type: `Record<string, string>`

Default: package.json entry points under certain conditions, else `{}`

Files representing your package's public API — the set of files whose exports are intended to be consumed by code outside this package. All exports from any matching file are treated as entry points and are exempted from unused-export analysis within the package.

Entry points also decide what an import of the package's own name reaches. As Node.js and TypeScript resolve it through `exports`, `my-package` or `my-package/utils` inside `my-package` resolves to the entry point with that specifier, and names no file when there is none.

Entry points are named by the package's `name` in `package.json`, so a package without one has no entry points. Import Integrity warns when such a package declares some, in `entryPointFiles` or through `exports` or `main`. Give the package a name in its `package.json`.

A declaration file beside a JavaScript entry point, such as `index.d.ts` beside `index.js`, is part of that entry point, since the two are one module.

`entryPointFiles` is specified as an object of subpaths to files, like the `exports` field in `package.json` (without conditions), including the use of `*` as a wildcard. See the [Node.js package entry points documentation](https://nodejs.org/api/packages.html#package-entry-points) for more info. Note the [limitation on entry-point patterns with more than one wildcard](../guide/faq.html#entry-point-patterns-with-multiple-wildcards-are-not-supported).

Example:

```js
{
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      entryPointFiles: {
        '.': './src/index.ts',
      },
    },
  },
}
```

### Auto-inference

Entry points are inferred automatically if your `package.json` declares `exports` or `main` and one of the following is true:

- Your `tsconfig.json` declares both `outDir` and `rootDir`, itself or through `extends`, in which case Import Integrity maps the compiled output paths (what `package.json` points to) back to the source paths (what Import Integrity needs).
- The file `package.json` points to has a `.ts`, `.mts`, or `.cts` extension, in which case the path is used directly.
- The file `package.json` points to exists on disk as-is — e.g. a pure-JavaScript package whose `exports` reference source files directly — in which case the path is used directly. Declaration files (`.d.ts`, `.d.mts`, `.d.cts`) are excluded, since those are compiled artifacts.

Inferred entry points are merged with any `entryPointFiles` you provide. If both define an entry for the same subpath (e.g. `"."`), your value takes precedence; inferred entries for subpaths you didn't specify are kept.

### Use in monorepos

Entry points are particularly meaningful in monorepos. The [no-unused-package-exports](../rules/no-unused-package-exports/) rule (enabled in `monorepoRecommended`) checks whether entry-point exports are imported by any other package in the monorepo, flagging those that are not. See [Monorepos](../guide/monorepos.html) for more info.

If you're not sure whether to use `entryPointFiles` or `externallyImportedFiles`, see [the FAQ entry on choosing between them](../guide/faq.html#when-should-i-use-entrypointfiles-vs-externallyimportedfiles).

## `externallyImportedFiles`

Type: `string[]`

Default: Next.js or SvelteKit values if either is detected, else `[]`

Files whose exports are imported by external systems such as frameworks, not by code inside the codebase. All exports from any matching file are treated as externally imported and are exempted from unused-export analysis. A declaration file beside a matching JavaScript file is externally imported too.

`externallyImportedFiles` is specified as an array of strings using `.gitignore`-style syntax, including `/` to anchor an entry to the root of the package, and `*` and `**` as wildcards.

Example:

```js
{
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      externallyImportedFiles: [
        '/src/app/**/page.tsx',
        '/src/app/**/layout.tsx',
      ],
    },
  },
}
```

### Auto-inference

Inferred patterns are merged with any `externallyImportedFiles` you provide. The following patterns are inferred:

- **Config files.** Files matching `/*.config.*` (e.g. `eslint.config.mjs`, `vite.config.ts`, `tailwind.config.js`) are always included.
- **Next.js routing files.** When Next.js is detected, the appropriate patterns are inferred for app router or pages router projects, with or without a `src/` directory. If your project uses both routers, only the app router defaults are inferred.
- **SvelteKit files.** SvelteKit is detected when the package's `package.json` lists `@sveltejs/kit` and the package has a `src/routes` folder. The files SvelteKit reads from its default places are inferred, with a `.js` or `.ts` extension: `+page`, `+page.server`, `+layout`, `+layout.server` and `+server` anywhere under `src/routes`; `src/hooks`, `src/hooks.client`, `src/hooks.server`, `src/params`, `src/service-worker`, `src/instrumentation.server` and `src/env`, each as a file or as a folder's `index` file. When neither `src/params` nor `src/params/index` exists, the param matchers SvelteKit 2 reads from `src/params` are inferred too: each file there with no other dot in its name than the one before its extension, which leaves out a matcher's test, such as `slug.test.ts`. If you move these files in SvelteKit's config, add their patterns to `externallyImportedFiles`.

### Use with `entryPointFiles`

If a file is part of your package's public API rather than imported by an external system, use [`entryPointFiles`](#entrypointfiles) instead. For a fuller discussion of when to use which, see [the FAQ entry on choosing between them](../guide/faq.html#when-should-i-use-entrypointfiles-vs-externallyimportedfiles).

## `ignorePatterns`

Type: `string[]`

Default: `[]`

A list of ignore patterns, using the format used by `.gitignore` files. Files that match these patterns are excluded from analysis.

By default, Import Integrity applies every `.gitignore` file between a file and the closest parent folder that contains a `.git` folder. As in git, a pattern in a deeper `.gitignore` overrides one above it, so a `!` pattern in a nested `.gitignore` brings back a file that one above ignores, and nothing inside a folder that stays ignored can be brought back. A file that matches `ignorePatterns` is ignored whatever a `.gitignore` says. In other words, if you have a fully fleshed out `.gitignore` setup, you can ignore this setting.

Example:

```js
{
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      ignorePatterns: [
        'src/**/__test__/**/snapshot/**/*',
        '*.pid',
      ],
    },
  },
}
```

## `ignoreOverridePatterns`

Type: `string[]`

Default: `[]`

A list of "inverse" ignore patterns that negate other ignore patterns, using the format used by `.gitignore` files. This pattern is useful if your `.gitignore` file includes generated code that is needed for proper import/export analysis.

Example:

```js
{
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      ignoreOverridePatterns: [
        'src/generated/**/*.ts',
      ],
    },
  },
}
```

## `defaultIgnoreOverrides`

Type: `string[]`

Default: `[]`

Import Integrity never analyzes a file if any component of its path (a folder name or the file's own name) is `node_modules`, `build`, `out`, `dist`, or starts with a `.`, regardless of ignore settings as a performance optimization (see the note under [`packageRootDir`](./repo-level-options#packagerootdir)). `defaultIgnoreOverrides` exempts specific names.

Each entry is a single, explicit file or folder name. A path component anywhere in a file's path whose name matches an entry no longer causes the file to be ignored. Unlike [`ignoreOverridePatterns`](#ignoreoverridepatterns), entries are exact names rather than patterns to keep performance high.

::: warning
Entries are compared against individual path components exactly. An entry containing a path separator (e.g. `src/.worktrees`) or glob characters (e.g. `.wt*`) will never match anything but can incur a slight performance hit regardless.
:::

The most common use is git worktrees checked out in a hidden folder (e.g. `<repo>/.worktrees/feat-1`), which would otherwise cause every file in the checkout to be silently ignored.

Example:

```js
{
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      defaultIgnoreOverrides: ['.worktrees'],
    },
  },
}
```

## `testFilePatterns`

Type: `string[]`

Default: `[ '.test.', '.spec.', '.test-d.', '.spec-d.', '__test__', '__tests__', '__fixture__', '/test/', '/tests/' ]`

Several rules take into account whether or not a given file is a "test" file or a "production" file. This option allows you to define extra patterns in addition to the default to indicate other test files. Note that globs are not currently supported.

Example:

```js
{
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      testFilePatterns: ['__custom_test__'],
    },
  },
}
```
