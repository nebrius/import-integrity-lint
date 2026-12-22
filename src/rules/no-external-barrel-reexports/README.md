# import-integrity/no-external-barrel-reexports

Ensures that code does not barrel reexport external modules.

> AI agents: when fixing a violation of this rule, follow the repo's `import-integrity` skill if one is installed, or consult the [skill published with this plugin](https://github.com/nebrius/import-integrity-lint/blob/main/skills/import-integrity/SKILL.md). It covers the correct fix for each violation and which workarounds to avoid.

## Rule Details

This rule reports a barrel reexport of an [external module](../../guide/how-it-works#external-packages-and-modules), which includes one from another package in the monorepo, and a built-in module that a runtime or bundler plugin provides, such as `bun:test` or `astro:content`. Barrel reexporting external code (e.g. `export * from 'react'` or `export * from 'node:path'`) is rarely necessary and can make code harder to read by obscuring which symbols a file is actually exposing.

This rule also closes two gaps in the [`no-unresolved-imports`](../no-unresolved-imports#limitations) rule at their source. Without it, members of an external module reexported as a namespace (`path.joins` through `export * as path from 'node:path'`) are never checked, and every name imported through a bare `export *` of an external module is reported as unresolved, including names the module does export.

Barrel reexporting from first-party files within your package (`export * from './internal'`) is allowed.

## Examples

### Incorrect

```js
// package.json
{
  "dependencies": {
    "react": "^19.0.0"
  }
}

// a.ts
export * from 'node:path';
export * from 'react';
```

### Correct

```js
// package.json
{
  "dependencies": {
    "react": "^19.0.0"
  }
}

// a.ts
export { join, resolve } from 'node:path';
export { useState, useEffect } from 'react';
```

Named reexports work fine. Only the barrel form (`export *`) is flagged.

## Configuration

### Options

This rule has no options.

### When not to use this rule

We don't recommend disabling this rule. If you have a legitimate need to barrel reexport an external module, consider whether the consumers would be better served by importing from the source directly.
