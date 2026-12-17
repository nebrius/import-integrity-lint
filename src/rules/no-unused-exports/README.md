# import-integrity/no-unused-exports

Ensures exports are imported elsewhere in the package.

> AI agents: when fixing a violation of this rule, follow the repo's `import-integrity` skill if one is installed, or consult the [skill published with this plugin](https://github.com/nebrius/import-integrity-lint/blob/main/skills/import-integrity/SKILL.md). It covers the correct fix for each violation and which workarounds to avoid.

## Rule Details

`no-unused-exports` looks at all exports and analyzes who imports them. An export is considered used if it is [in an entry point file or externally imported file](../../configuration/package-level-options.html#entrypointfiles), or if it is imported by another file in the package.

## Examples

### Incorrect

```js
/*
.
└── a.ts
*/

// a.ts
export const a = 10;
```

### Correct

```js
/*
.
└── a.ts
*/

// a.ts
const a = 10;
```

```js
/*
.
├── a.ts
└── b.ts
*/

// a.ts
export const a = 10;

// b.ts
import { a } from './a';
```

```js
/*
.
├── a.ts
└── __test__/
    └── b.ts
*/

// a.ts
export interface Foo {
  bar: string
}

// __test__/b.ts
import type { Foo } from '../a';
```

## Behavior

### Test files count as usage

An import from a test file satisfies this rule like any other import. If a production export's only consumers are tests, this rule stays quiet and [`no-test-only-imports`](../no-test-only-imports) reports it instead. To mark an export as deliberately test-only, use the `_testOnly` prefix; `no-test-only-imports` enforces that exports with that prefix are only imported by tests, so the marker stays accurate (similar to how `@ts-expect-error` in TypeScript verifies that the suppressed error actually exists, unlike `@ts-ignore`).

### Namespace imports count as usage

`import * as`, `import()`, and barrel re-exports in entry-point files count every export they can reach as used, since the rule can't see which members of the namespace object the code touches. See [Limitations](#barrel-imports) for what "can reach" means.

`import()` doesn't count types, since the namespace object it gives holds a module's values and none of its types. A type counts as one when it is exported where it is declared (`export interface Foo {}`) or with `type` (`export type { Foo }`, `export type * from './foo'`). See [Limitations](#types-and-import) for the cases this gets wrong.

### Type imports count as usage

Exports imported with `import type` (or `export type from`) satisfy this rule even though they're erased at compile time. The third "correct" example above demonstrates this.

## Limitations

### Declaration file exports

Exports listed in declaration files (`.d.ts`, `.d.mts`, `.d.cts`) are not checked. This is intentional for the common case where declaration files declare ambient types for third-party modules. The downside: if a declaration file declares types for a neighboring JavaScript file (`.js`, `.mjs`, `.cjs`) and exports types not present in the JavaScript file, those declaration-only exports won't be flagged as unused even if they actually are.

### Barrel imports

If an export is later imported as part of a barrel, the rule may report a false negative and claim the export is used when it isn't. The barrel object is referenced, and the rule can't follow the object through arbitrary code to determine which specific exports get accessed:

```js
// a.ts
export const a1 = 10;
export const a2 = 10;

// b.ts
import * as a from './a';
console.log(a.a1);
```

In this example, `a2` is not used, but the rule can't determine that.

Namespace membership is tracked precisely, so this only applies to exports that are genuinely members of the namespace: a re-export chain is followed by name (an `export { a1 } from './a'` inside a barrel exposes only `a1`), a bare `export *` never forwards a default export, and an `export *` that nothing imports through is itself reported as unused. Name shadowing is not modeled: when a barrel declares a local export with the same name as one it receives through `export *`, the shadowed export is still treated as reachable.

### Types and `import()`

An `import()` tells a module's types from its values by how each export is written, which gets some cases wrong:

- A type exported from a list without `type`, such as `interface Foo {}` with `export { Foo }` or `export default Foo`, still counts as used through an `import()`.
- An interface that merges with a class of its name, such as `export class Widget {}` beside `export interface Widget {}`, is reported when only an `import()` loads the module, though it is part of the class's type. TypeScript requires both to be exported or neither, so the ways out are a disable comment, or renaming or removing the interface.
- A type named only in a type annotation, such as `let w: import('./widget').Widget`, isn't counted as used, so it is reported. A type import (`import type { Widget } from './widget'`) is counted. This was already true of a module that nothing loads at runtime.
- A function or other value declared under the name of a type import, such as `export function Config() {}` beside `import type { Config } from './types'`, is treated as a type, so an `import()` doesn't count it.
- A default export with overloads gets an extra report at its last signature when nothing imports it, and a false one when only an `import()` does. This is a bug in the parser, which flags that signature as a type: [oxc-project/oxc#31574](https://github.com/oxc-project/oxc/issues/31574).

## Configuration

### Options

This rule has no options.

### When not to use this rule

We don't recommend disabling this rule. If you have an export that's deliberately not consumed by the current codebase (e.g. a public API that external code will use), declare it in [`entryPointFiles`](../../configuration/package-level-options#entrypointfiles) or [`externallyImportedFiles`](../../configuration/package-level-options#externallyimportedfiles) instead.