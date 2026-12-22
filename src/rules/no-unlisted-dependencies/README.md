# import-integrity/no-unlisted-dependencies

Ensures that imported external packages are listed in `package.json`.

> AI agents: when fixing a violation of this rule, follow the repo's `import-integrity` skill if one is installed, or consult the [skill published with this plugin](https://github.com/nebrius/import-integrity-lint/blob/main/skills/import-integrity/SKILL.md). It covers the correct fix for each violation and which workarounds to avoid.

## Rule Details

Every package a file imports should be listed in a `package.json` that covers the file. This rule reports one that isn't.

The case it is most useful for is a transitive dependency: a package your code imports that you never installed yourself, but that another of your dependencies depends on. npm and Yarn's `node_modules` linker hoist it to where Node.js finds it, so the import works, and nothing else complains. It keeps working until that other dependency drops it or moves to a different major version, and then your code breaks without any change of yours. pnpm, by default, and Yarn Plug'n'Play don't resolve such an import at all, so a project that switches to one of them finds out then. Bundlers and TypeScript don't report it either, because the package really is there.

An import is considered listed when one of the following is true:

1. **The package is in any of `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`.** Which of the four it is in is not this rule's concern.
2. **The import reaches into a listed package.** `react/jsx-runtime` is covered by `react`, and `@babel/core/lib/config` by `@babel/core`.
3. **The import is type-only and the package's DefinitelyTyped package is listed.** `import type { JSX } from 'react'` and `import type { JSX } from 'react/jsx-runtime'` are covered by `@types/react`. A scoped package's types are named `@types/scope__name`, so `@babel/core` is covered by `@types/babel__core`. A value import needs the package itself.

## Examples

### Incorrect

```js
/*
.
├── package.json
└── a.ts
*/

// package.json
{
  "dependencies": {
    "react": "^19.0.0"
  },
  "devDependencies": {
    "@types/node": "^24.0.0"
  }
}

// a.ts
import glob from 'glob';                // 'glob' isn't in package.json
import type { Node } from 'estree';     // neither 'estree' nor '@types/estree' is listed
```

### Correct

```js
/*
.
├── package.json
└── a.ts
*/

// package.json
{
  "dependencies": {
    "react": "^19.0.0"
  },
  "devDependencies": {
    "@types/estree": "^1.0.0"
  }
}

// a.ts
import { useState } from 'react';
import { jsx } from 'react/jsx-runtime';  // a subpath of a listed package
import type { Node } from 'estree';       // type-only, and @types/estree is listed
import { readFile } from 'node:fs';       // a builtin
```

## Behavior

### `package.json` resolution

Every `package.json` in a folder that contains the importing file is consulted, from the file's own folder up to the filesystem root, which is as far as Node.js looks for `node_modules`. In a monorepo, that includes the workspace root's `package.json`, which often lists shared dependencies. A `package.json` nested inside a package covers the files under its own folder, and not a sibling folder whose name starts the same way.

### Other packages in a monorepo

Another package in the monorepo, imported by its package name, is an [external package](../../guide/how-it-works#external-packages-and-modules), so it has to be listed like any other. List it the way the workspace already lists its own packages, such as `"@acme/ds": "workspace:*"` with pnpm.

### What it doesn't check

- **Builtins**, which no `package.json` lists:
  - Node.js modules, with or without `node:`.
  - Bun's `bun`. Bun's documentation has projects install `@types/bun`, not `bun`.
  - Any specifier with a prefix, such as `bun:test`, `astro:content`, `cloudflare:workers` or `virtual:pwa-register`. Runtimes and bundler plugins name the modules they provide this way, and no package name can contain a colon. An alias whose key has a prefix still applies.
  - A name that starts with `$`, such as `$app/navigation`, which is one of SvelteKit's own modules. No package name can contain a `$`. An alias whose key starts with `$` still applies.
- **A name that starts with `#`**, such as `#lib/utils.js`, which names a file through the [`imports` field](../../configuration/package-level-options#imports-in-package-json) of `package.json`, or nothing when no entry matches it. No package name can contain a `#`.
- **URLs**: `http:`, `https:`, `file:` and `data:`.
- **The package's own name**, such as `my-package` or `my-package/utils` inside `my-package`. Node.js and TypeScript resolve it through the package's own `exports`, so Import Integrity resolves it to the [entry point](../../configuration/package-level-options#entrypointfiles) with that specifier, and other rules check it as they check an import of that file by path. A subpath that no entry point has names no file, which TypeScript reports.
- **An empty module specifier.** [`no-unresolved-imports`](../no-unresolved-imports) reports it with its own message.
- **A query hint**, such as `?worker` in `some-pkg?worker`. Only the part before it names the package.

## Limitations

### An alias can hide an unlisted package

```js
// tsconfig.json: "paths": { "*": ["./src/*"] }
import debounce from 'lodash/debounce'; // not reported, even if lodash isn't listed
```

When an alias claims a specifier and has no file behind it, Import Integrity treats the specifier as a listed package if it is one, as TypeScript falls back to `node_modules`. When it isn't listed, Import Integrity can't tell a package from a file it doesn't analyze, such as generated code, without reading the filesystem, which it avoids for speed. So the import is treated as a first party file it can't see, and is not reported.

### A module a runtime provides under a plain name is reported

A runtime other than Node.js or Bun that provides modules under plain names, such as k6's `k6` and `k6/http`, gets reports for them unless they are listed. npm has a placeholder `k6` package that can be listed for this.

### An alias that Import Integrity drops is reported

An alias that points outside [`packageRootDir`](../../configuration/repo-level-options#packagerootdir) is dropped, so imports through it look like imports of an external package and are reported here, though TypeScript still resolves them. Keep a package's aliases inside it.

### Dynamic imports with non-literal specifiers are not checked

`import(someVariable)` or ``import(`./locales/${lang}`)`` has no specifier to check against `package.json`. The statement is recorded like any other import, but this rule does not report it.

### Installation is not checked

The rule checks that a package is listed, not that it is installed.

## Configuration

### Options

This rule has no options.

### When not to use this rule

We don't recommend disabling this rule. An unlisted package works until something else changes, and the failure then shows up far from its cause.
