# import-integrity/no-unused-package-exports

Ensures entry point exports are imported by other packages in a monorepo.

> AI agents: when fixing a violation of this rule, follow the repo's `import-integrity` skill if one is installed, or consult the [skill published with this plugin](https://github.com/nebrius/import-integrity-lint/blob/main/skills/import-integrity/SKILL.md). It covers the correct fix for each violation and which workarounds to avoid.

## Rule Details

`no-unused-package-exports` looks at all exports in [entry point files](../../configuration/package-level-options#entrypointfiles) and analyzes whether any other package in the monorepo imports them. An export is considered used if it is imported by at least one other package. A package's import of its own name, such as `import { x } from 'my-package'` inside `my-package`, doesn't count, since no other package imports it.

This is the cross-package counterpart to [`no-unused-exports`](../no-unused-exports). Where `no-unused-exports` checks whether a package's internal exports are imported within the same package, `no-unused-package-exports` checks whether the package's public-API exports are imported by other packages.

The rule only applies to files matched by `entryPointFiles`. Files matched by `externallyImportedFiles` are deliberately not checked, because those represent files imported by a framework runtime (e.g. Next.js `page.tsx`) where Import Integrity cannot see the consumer. `entryPointFiles`, by contrast, represent a package's public API intended for use by other packages in the monorepo, which Import Integrity *can* analyze.

A declaration file beside a JavaScript entry point, such as `index.d.ts` beside `index.js`, is part of that entry point, so its exports are checked too. An import from another package reaches the name in both files, and a name that no other package imports is reported in each file that exports it.

### Re-exports

An import reaches an export through re-exports in any package, as an import does inside a package. A re-export alone doesn't count as a use:

```js
/*
.
└── packages/
    ├── one/
    │   └── entry.ts
    ├── two/
    │   └── entry.ts
    └── three/
        └── index.ts
*/

// packages/one/entry.ts
export const used = 1;
export const unused = 2; // Reported

// packages/two/entry.ts
export { used, unused } from 'one'; // `unused` reported

// packages/three/index.ts
import { used } from 'two';
```

`three` imports `used` through `two`'s re-export, so it counts as used in both `one` and `two`. No package imports `unused`, so it is reported in both.

A re-export in a file a framework imports, which `externallyImportedFiles` matches, does count as a use, since the framework imports it. A Next.js page with `export { default } from 'ui/page'` uses the default export of `ui/page`.

This rule is only meaningful in a monorepo. See [Monorepos](../../guide/monorepos) for more info.

## Examples

### Incorrect

```js
/*
.
└── packages/
    ├── one/
    │   └── entry.ts
    └── two/
        └── index.ts
*/

// packages/one/entry.ts
export const Unused = 1;

// packages/two/index.ts
// (does not import from 'one')
```

### Correct

```js
/*
.
└── packages/
    ├── one/
    │   └── entry.ts
    └── two/
        └── index.ts
*/

// packages/one/entry.ts
export const Used = 1;

// packages/two/index.ts
import { Used } from 'one';
```

## Limitations

### Barrel imports

If an entry point export is imported as part of a barrel, the rule may report a false negative and claim the export is used when it isn't. The barrel object is referenced, and the rule can't follow the object through arbitrary code to determine which specific exports get accessed:

```js
// packages/one/entry.ts
export const a1 = 10;
export const a2 = 10;

// packages/two/index.ts
import * as one from 'one';
console.log(one.a1);
```

In this example, `a2` is not actually used, but the rule can't determine that.

An `import('one')` is the exception for types, since the namespace object it gives holds a module's values and none of its types. It doesn't count a type exported where it is declared (`export interface Foo {}`) or with `type` (`export type { Foo }`). See [Types and `import()`](#types-and-import) for the cases this gets wrong. The declaration file beside a JavaScript entry point is the exception to that: an `import()` counts every export in it, types included, since a declaration's values can't be told from its types.

### Types and `import()`

An `import()` tells an entry point's types from its values by how each export is written, which gets some cases wrong:

- A type exported from a list without `type`, such as `interface Foo {}` with `export { Foo }` or `export default Foo`, still counts as used through an `import()`.
- An interface that merges with a class of its name, such as `export class Widget {}` beside `export interface Widget {}`, is reported when only an `import()` from another package loads the entry point, though it is part of the class's type. TypeScript requires both to be exported or neither, so the ways out are a disable comment, or renaming or removing the interface.
- A type named only in a type annotation, such as `let w: import('one').Widget`, isn't counted as used, so it is reported. A type import (`import type { Widget } from 'one'`) is counted. This was already true of an entry point that nothing loads at runtime.
- A function or other value declared under the name of a type import, such as `export function Config() {}` beside `import type { Config } from './types'`, is treated as a type, so an `import()` doesn't count it.
- An `import()` counts another package's export as used when it reaches the export only through a type re-export, such as `export type * as ns from './types'`, in a file between the entry point it names and the export.
- A default export with overloads gets an extra report at its last signature when no other package imports it, and a false one when only an `import()` does. This is a bug in the parser, which flags that signature as a type: [oxc-project/oxc#31574](https://github.com/oxc-project/oxc/issues/31574).

### Non-named barrel reexports

A bare `export * from` in an entry point file has no resolvable name and is skipped by this rule. More importantly, when an entry point uses a bare barrel reexport, Import Integrity cannot track cross-package imports of the reexported names. For example:

```js
// packages/one/entry.ts
export * from 'some-package';

// packages/two/index.ts
import { something } from 'one';
```

The rule won't see the second import. If `packages/two` stops importing `something`, the export won't be flagged as unused.

A bare `export * from` another package isn't followed either, in any file. An import through it doesn't reach that package's exports, so they are reported if nothing else imports them.

The [`no-unnamed-entry-point-exports`](../no-unnamed-entry-point-exports) rule mitigates this by requiring entry points to use named barrels (`export * as foo from ...`) or explicit reexports (`export { foo } from ...`) instead of bare ones. For more context on this limitation, see the [barrel-reexport caveat](../../guide/faq#non-named-barrel-export-entry-points-are-not-tracked) in the FAQ.

## Configuration

### Options

This rule has no options.

### When not to use this rule

This rule is only meaningful in a monorepo, so it's not enabled in the default `recommended` configuration. Enable it via `monorepoRecommended`.

In a package used only inside the monorepo, the cleanest fix for an entry point export that no other package imports is to remove the export from the entry point file rather than disabling the rule. If the value needs to remain in the package for some reason, make it a non-exported value, or export it from a non-entry-point file.

#### Packages used outside the monorepo

A package that is published, or otherwise used outside the monorepo, can have entry point exports that no package inside the monorepo imports. Turn the rule off for that package's files in your linter's config. In ESLint:

```js
import { defineConfig } from 'eslint/config';
import importIntegrityPlugin from 'import-integrity-lint';

export default defineConfig([
  // ...
  importIntegrityPlugin.configs.monorepoRecommended,
  {
    files: ['packages/public-sdk/**'],
    rules: {
      'import-integrity/no-unused-package-exports': 'off',
    },
  },
]);
```

In Oxlint, an entry in `overrides` does the same, with `files` relative to the config file.

The package is still analyzed, and its imports still count as uses of other packages' exports. To leave a package out of analysis entirely, use the [`ignorePackages` setting](../../configuration/repo-level-options#ignorepackages) instead.