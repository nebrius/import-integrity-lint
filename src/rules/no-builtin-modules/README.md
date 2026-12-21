# import-integrity/no-builtin-modules

Disallows imports of built-in modules other than those of the providers the code allows.

> AI agents: when fixing a violation of this rule, follow the repo's `import-integrity` skill if one is installed, or consult the [skill published with this plugin](https://github.com/nebrius/import-integrity-lint/blob/main/skills/import-integrity/SKILL.md). It covers the correct fix for each violation and which workarounds to avoid.

## Rule Details

Some projects hold code for more than one environment, such as a browser frontend beside a Node.js server, a Cloudflare Worker or a Bun script. Each environment provides its own built-in modules, and code meant for one can't import another's. Browser code can't import `node:fs`, and Node.js code can't import `bun:test` or `cloudflare:workers`. This rule reports an import of a built-in module whose provider isn't named in its [`allow`](#allow) option. With no `allow`, it reports every built-in module.

A module specifier is a built-in module when it is one of these:

1. **One of Node.js's own modules**, with or without the `node:` prefix (`fs`, `node:fs`). Any `node:` specifier counts, including a module newer than the Node.js running the linter.
2. **Bun's `bun`.**
3. **A name that starts with `$` and that no alias claims**, which is one of SvelteKit's own modules, such as `$app/navigation` or `$app/state`. No package name can contain a `$`. On SvelteKit 2, the `paths` SvelteKit generates claim `$lib` and `$app/types`, so neither is a built-in module.
4. **A specifier with a prefix that no alias claims**, such as `bun:test`, `cloudflare:workers`, `astro:content` or `virtual:pwa-register`. A prefix is a letter followed by one or more letters, digits, `+` or `-`, and then a colon. A URL (`http:`, `https:`, `file:` or `data:`) is not a built-in module.

A module's provider is the environment that defines it:

- `node` for Node.js's own modules, with or without the prefix
- `bun` for `bun` and every `bun:` module
- `sveltekit` for a name that starts with `$`
- otherwise the prefix without its colon, such as `cloudflare` for `cloudflare:workers`, `astro` for `astro:content` and `virtual` for `virtual:pwa-register`

Type-only imports and re-exports are reported too.

## Examples

### Incorrect

```js
// Browser code, with no `allow`
import { readFile } from 'node:fs';
import path from 'path';

// Node.js code, with `allow: 'node'`
import { test } from 'bun:test';
import { DurableObject } from 'cloudflare:workers';
```

### Correct

```js
// Node.js code, with `allow: 'node'`
import { readFile } from 'node:fs';
import path from 'path';

// Bun code, with `allow: ['bun', 'node']`
import { $ } from 'bun';
import { test } from 'bun:test';
import { readFile } from 'node:fs';

// SvelteKit code, with `allow: 'sveltekit'`
import { goto } from '$app/navigation';
import { page } from '$app/state';
```

## Configuration

### Options

#### `allow`

Type: `string | string[]`

Default: none, so every built-in module is reported

The providers whose built-in modules the code may import, which names the environment the code runs in. A provider is written without its colon (`'node'`, not `'node:'`), and a value with a colon is a configuration error.

| Environment        | `allow`                                                          |
| ------------------ | ---------------------------------------------------------------- |
| Browser            | none, or `'virtual'` for a Vite plugin's virtual modules         |
| Node.js            | `'node'`                                                         |
| Bun                | `['bun', 'node']`                                                |
| Cloudflare Workers | `'cloudflare'`, or `['cloudflare', 'node']` with `nodejs_compat` |
| SvelteKit          | `'sveltekit'`, or `['sveltekit', 'node']` for server code        |

A provider names who defines a module, not who can run it. Bun, Deno, and Cloudflare Workers with the `nodejs_compat` flag all implement Node.js's `node:` modules, so code for them allows `node` beside its own provider.

### When not to use this rule

The rule learns the environment only from `allow`, so it can't follow a boundary that a file marks in its own code. Next.js is the most common example: server components and route handlers run in Node.js and client components run in the browser, they can live in sibling files, and a `'use client'` line inside a file marks the boundary for that file and everything it imports. Leave this rule off for such code.
