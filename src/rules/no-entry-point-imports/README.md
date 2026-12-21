# import-integrity/no-entry-point-imports

Ensures that entry point files are not imported or re-exported from inside their package.

> AI agents: when fixing a violation of this rule, follow the repo's `import-integrity` skill if one is installed, or consult the [skill published with this plugin](https://github.com/nebrius/import-integrity-lint/blob/main/skills/import-integrity/SKILL.md). It covers the correct fix for each violation and which workarounds to avoid.

## Rule Details

Files matched by [`entryPointFiles`](../../configuration/package-level-options#entrypointfiles) or [`externallyImportedFiles`](../../configuration/package-level-options#externallyimportedfiles) are treated as package entry points, as is the declaration file beside a matching JavaScript file. Because these files typically sit at the top of the dependency graph and often import large parts of the package, code inside the package should not import them. Doing so makes imports harder to reason about, often leads to circular dependencies (see [`no-cycle`](../no-cycle)), and contributes to bundle bloat.

A statement is reported when the file it names is an entry point, whatever it takes from the file. So an import of a name that an entry point only re-exports from another file is reported too. Import the name from the file that defines it instead.

## Examples

The examples below assume `entryPointFiles: { '.': './a.ts' }`.

### Incorrect

```js
/*
.
├── a.ts
├── b.ts
└── c.ts
*/

// a.ts
export const publicApi = 10;
export { internalValue } from './c';

// c.ts
export const internalValue = 20;

// b.ts
import { publicApi } from './a';
import { internalValue } from './a'; // a.ts only re-exports it, but this still names a.ts
export { publicApi as api } from './a';
```

### Correct

```js
/*
.
├── a.ts
├── b.ts
└── c.ts
*/

// a.ts
export const publicApi = 10;
export { internalValue } from './c';

// c.ts
export const internalValue = 20;

// b.ts
import { internalValue } from './c';
```

## Behavior

### Re-exports

A re-export that names an entry point is reported like an import. So an import from an internal file that re-exports a name from an entry point isn't reported, since it names the internal file, and that file's re-export is reported instead.

A re-export in a file that is itself an entry point, or externally imported, isn't reported. An example is a Next.js page that re-exports another page, as [Next.js's docs](https://nextjs.org/docs/messages/export-all-in-page) show. Such a re-export hides nothing, since an import of either file from inside the package is reported where it is written. An import of one entry point by another is reported.

### Type-only imports and re-exports

`import type` and `export type ... from` statements are reported too, though TypeScript erases them. They still name the entry point, and a type can be imported from the file that defines it, as a value can.

### The declaration beside a JavaScript entry point

A declaration file beside a JavaScript entry point, such as `api.d.ts` beside `api.js`, is part of the entry point, since the two are one module. A specifier such as `./api`, `./api.js` or `./api.d.ts` names the JavaScript file, and `./api.d` names the declaration itself. Each is reported.

### Who imports

Every file in the package is checked, whatever it is: an entry point, a test and a config file are all reported when they import an entry point. A root config file is externally imported, so `vitest.config.ts` importing `./vite.config.ts` is reported. Move the settings they share to a file of their own that both import.

### The package's own name

An import of the package's own name, or of a subpath of it, reaches the entry point with that specifier, as Node.js and TypeScript resolve it through the package's `exports`. So with `"name": "my-package"` in `package.json`, `import { publicApi } from 'my-package'` in `b.ts` is reported like `import { publicApi } from './a'`.

### Dynamic imports are excluded

Dynamic imports of entry-point files (`import('./a')`) are not flagged. Their dynamic nature means they don't contribute to bundle bloat and can't cause deadlocks in circular dependencies the same way static imports do.

## Configuration

### Options

This rule has no options.

### When not to use this rule

We don't recommend disabling this rule. If you genuinely need to import a file that's listed as an entry point, it likely shouldn't be an entry point. Remove it from [`entryPointFiles`](../../configuration/package-level-options#entrypointfiles) or [`externallyImportedFiles`](../../configuration/package-level-options#externallyimportedfiles) instead.