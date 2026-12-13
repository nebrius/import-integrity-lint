# CHANGELOG

## 3.0.0 (2026-12-11)

### New features

- Added `no-unlisted-dependencies`, a rule of its own for the check that a third party module specifier is listed in `package.json`, in the recommended config. Its message names a transitive dependency, installed only because another package depends on it, as the usual cause of a package that resolves without being listed. A package in any of `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies` counts as listed
- Added the `allow` option to `no-builtin-modules`, renamed from `no-node-builtins`, for projects with code for more than one environment. The rule reports an import of a built-in module whose provider `allow` doesn't name, such as `node:fs` in browser code or `bun:test` in Node.js code. `allow` names the environment the code runs in, such as `'node'`, `['bun', 'node']` or `'cloudflare'`, so Node.js, Bun and Cloudflare Workers code can use the rule too
- Bun's `bun`, and any specifier with a prefix that no alias claims, such as `bun:test`, `astro:content`, `cloudflare:workers` or `virtual:pwa-register`, are now built-in modules, like Node.js's. They were reported as not listed in `package.json`, which nothing could fix, since no package name can contain a colon. `no-builtin-modules` reports them unless its `allow` option names their provider, and `require-node-prefix` still applies to Node.js's own modules only. An alias whose key has a prefix still applies
- tsconfig's `extends` may be an array, `extends` written without `.json` is followed (2.x skipped it with a warning), and `${configDir}` in `paths`, `rootDir` and `outDir` is understood (TypeScript 5.5 or later)
- Added `builtinProvider` to the data `getESMInfo` returns to custom rules, on a statement whose `resolvedModuleType` is `builtin`. It names the environment that defines the module, which is `node` for Node.js's own modules, with or without `node:`, `bun` for `bun`, and otherwise the prefix without its colon (`bun` for `bun:test`, `astro` for `astro:content`). `no-builtin-modules` compares it with its `allow` option
- Resolution is faster: on a synthetic package of 20,800 files and 280,000 imports, a full resolve takes about 260 ms (220 ms when every specifier is written with `.js`), against 345 ms (365 ms) in 2.1.0

### Breaking changes

- The check that a third party module specifier is listed in `package.json` moved from `no-unresolved-imports` to the new `no-unlisted-dependencies` (see New features). `no-unresolved-imports` no longer reads `package.json`. A config that enables rules one by one needs `no-unlisted-dependencies` added to keep the check, and an `eslint-disable` comment that names `no-unresolved-imports` for an unlisted package needs the new name
- `no-node-builtins` is renamed `no-builtin-modules` (see New features), and its message changed. ESLint rejects a config that still names `no-node-builtins` (`Could not find "no-node-builtins" in plugin "import-integrity"`), and reports an `eslint-disable` comment that names it (`Definition for rule 'import-integrity/no-node-builtins' was not found`)
- Rules report cases that 2.x missed, and some projects will see new errors after upgrading. Each comes from a change under New features or Fixes:
  - `no-unlisted-dependencies` in a config that takes `recommended` and sets `no-unresolved-imports` to `off` or `warn`, or in a file that disables `no-unresolved-imports` entirely: every unlisted package, which 2.x reported only under `no-unresolved-imports`
  - `no-unlisted-dependencies`: a re-export of a third party package that isn't listed in `package.json` (`export * from` and `export { x } from`), as `no-unresolved-imports` already reported imports
  - Under an alias that claims the name of a listed package and has no file behind it, such as a catch-all `"*"` alias: `no-unlisted-dependencies` reports a value import of a package listed only as `@types/...`, and `no-unresolved-imports` reports a name imported through a bare `export *` of the package, which no longer resolves, as documented for an `export *` of an external module. `no-external-barrel-reexports` reports that `export *`, and `no-unused-exports` can report it as unused
  - `no-unlisted-dependencies`: an import through an alias that 2.x took from a base tsconfig whose `paths` the child config replaces. TypeScript never applied those aliases, so imports through them are now third party
  - `no-unlisted-dependencies`: an import that drops the trailing `/` of an alias's key, such as `@lib` under `"@lib/"`, which TypeScript can't resolve either
  - `no-restricted-imports`: an import of a restricted package with a query hint, such as `some-pkg?worker`, which the hint used to slip past. `require-node-prefix` and `no-builtin-modules`: a Node builtin imported with a query hint, such as `fs?raw`, which was treated as third party
  - `no-builtin-modules`: Bun's `bun`, a `node:` module newer than the Node.js running the linter, and a specifier with any other prefix that no alias claims and that isn't a URL, such as `bun:test`, `astro:content`, `cloudflare:workers` or `virtual:pwa-register`. All were treated as third party, and are now built-in modules
  - The entry point rules (`no-entry-point-imports`, `no-unused-package-exports`, `no-unnamed-entry-point-exports`, `no-empty-entry-points`, and the re-export check in `no-unresolved-imports`) apply to packages whose entry points are now inferred: those whose tsconfig inherits `rootDir` and `outDir` through `extends`, or sets `rootDir` to `.` or `${configDir}`. `no-unused-exports` and `no-test-only-imports` stop reporting those entry points' exports. An entry point set by hand for the same subpath still wins
- Module specifiers resolve the way TypeScript resolves them in more cases, so some resolve to a different file than in 2.x, or to none:
  - `./foo.js` with both `foo.js` and `foo.ts` resolves to `foo.ts` (was `foo.js`), and the same holds for `.jsx`, `.mjs` and `.cjs`. A written extension only reaches files of its own module format, so `./x.js` no longer resolves to `x.css`, `x.mts`, `x.cts`, `x.mjs` or `x.cjs`, and `./dir.js` no longer resolves to `dir/index.*`
  - An extensionless import resolves by a fixed order (`.ts .tsx .js .jsx .d.ts .mts .mjs .cjs`) and no longer ends the lint run as ambiguous. It never reaches a `.cts` file, and reaches a non-code file only for `.json`, `.css`, `.wasm` and `.node`, after every code file and declaration, so `./logo` with only `logo.svg` stops resolving and `./icons` beside `icons.svg` and `icons/index.ts` resolves to the index
  - A relative specifier ending in `/`, `.` or `..`, and an alias specifier ending in `/` under an alias with a `*`, name only the folder's index, never a file with the folder's name
  - An alias specifier that leaves nothing for the `*`, such as `@/` under `"@/*": ["./src/*"]`, names no file, as in TypeScript. 2.x resolved it to a file, a root-level `src.ts` when one existed
  - An alias without a `*` matches its key as written, so `"@lib/"` matches `@lib/` and not `@lib`. 2.x dropped a trailing `/` from the key. Whether such an alias names a folder comes from its target, as in TypeScript. A target ending in `/` names only the folder's index, and a key ending in `/` changes nothing
  - A tsconfig `paths` entry with no extension tries `.js` and `.jsx` before `.mts`, never tries `.cts`, reaches `.json`, `.css`, `.wasm` and `.node` files, and, unless it ends in `/`, prefers a file to a folder of the same name (was the folder)
  - CommonJS is not supported. `.cjs` and `.cts` paths resolve, so path-based rules see them, but only ESM exports are recorded
- `no-restricted-imports` path rules, fixed aliases and entry points written against the `.d.ts` of a JavaScript file with a declaration beside it stop matching its type imports, and ones written against the JavaScript file start matching (see the declaration fixes below)
- `no-restricted-imports` matches a `moduleSpecifier` pattern against the module specifier without its query hint, so a pattern written to match a hint, such as `/\?raw$/`, stops matching. A URL is matched with its query. Messages that print a module specifier print it without the hint
- `no-restricted-imports` no longer accepts `type: 'built-in'`, which was undocumented and matched exactly like `type: 'third-party'`. A config that uses it fails with a configuration error (`Invalid discriminator value. Expected 'first-party' | 'third-party'`). `type: 'third-party'` restricts built-in modules by name, as it always has
- The data `getESMInfo` returns to custom rules changed, following the changes under New features and Fixes:
  - A statement that reaches a JavaScript file with a declaration beside it (`.js` or `.jsx` with `.d.ts`, `.mjs` with `.d.mts`, `.cjs` with `.d.cts`) has the JavaScript file as `resolvedModulePath` and `rootModulePath`, and the declaration in the new `resolvedDeclarationPath`, however it is spelled and whether or not it is type-only. This reverses the 2.0.0 entry saying a type-only namespace import or star re-export of such a pair resolves to the `.d.ts`. `rootModulePath` can name the JavaScript file while `rootExportEntry` belongs to its declaration
  - An import that names a listed package through an alias with no file behind it has `resolvedModuleType` and `rootModuleType` `thirdParty` (was `firstPartyOther`)
  - Aliases are stored as written, including tsconfig `paths` entries, which used to be stored as the file they named, and a key or target ending in `/` keeps it. This matters to rules that read `fixedAliases`
  - `moduleSpecifier` no longer includes a query hint such as `?raw`, which is in the new `moduleSpecifierQuery` (absent when there is none). A URL keeps its query in `moduleSpecifier`
  - An export of an imported name (`import d from './x'; export { d };`) is an entry in `exports`, with the range of its `export` statement, and the import is recorded on its own. It was an entry in `singleReexports`, with the range of the import statement
  - A source phase import (`import source m from './m.wasm'`) is a side effect import (was a single import of `default`)
  - `resolvedModuleType` and `rootModuleType` are `builtin` (were `thirdParty`) for Bun's `bun`, for any `node:` specifier, and for a specifier with any other prefix, such as `bun:test`, `astro:content` or `virtual:pwa-register`, that no alias claims. A URL (`http:`, `https:`, `file:` or `data:`) is still `thirdParty`
  - A code file that has a syntax error when it is first read is in `packageInfo.files` as a file with `fileType: 'other'` until it parses (it was absent), and an import of it has `resolvedModuleType` `firstPartyOther` with the file as `resolvedModulePath`. It resolved to nothing, or to the next candidate, such as `x/index.ts` for `./x`

### Fixes

- Fixed a package listed only in `optionalDependencies` being reported as not listed in `package.json`
- Fixed a type-only import of a subpath (`react/jsx-runtime`) or of a scoped package (`@babel/core`) being reported as not listed in `package.json` when only its DefinitelyTyped package (`@types/react`, `@types/babel__core`) was
- Fixed aliases resolving through the first matching wildcard alias in declaration order. With `"@/*": ["./src/*"]` declared before `"@/tests/*": ["./tests/e2e/*"]`, `@/tests/setup/helper` resolved to `src/tests/setup/helper`, which doesn't exist, and the real target's exports were reported as unused. An alias is now picked the way TypeScript picks one: an exact alias first, else the wildcard alias with the longest prefix, and a shorter one is never tried in its place
- Fixed an alias with no file behind it hiding the package it names. A specifier claimed by such an alias is third party when it names a package listed in `package.json`, as TypeScript falls through to `node_modules`. An import of a sibling workspace package under an alias that claims its name (`@app/ui` under `@app/*`) now counts as a use of that package's exports, so `no-unused-package-exports` stops reporting them, and `no-test-imports-in-prod` stops reporting a `_testOnly` name imported from it. A package that isn't listed is still not reported
- Fixed tsconfig `paths` being read differently than TypeScript reads them. The `extends` chain is now read by TypeScript's own config parser, so a child's `paths` replace its base's (they were merged, with the base winning), and an inherited `baseUrl` applies to the child's `paths`. `paths` inherited from a base config in another folder are kept when the child declares no `rootDir` (they were dropped without a warning)
- Fixed a tsconfig wildcard whose target ends in a filename prefix, such as `"icons/*": ["./src/icon-*"]`, being dropped with a warning
- Fixed a tsconfig alias being dropped when its target doesn't exist as the lint run starts. A shorter alias or the `package.json` check took over its imports, so an import through an alias into generated code was reported as not listed in `package.json` until code generation had run, and in editor mode until a restart. The alias is now kept, as TypeScript keeps it, and imports through it name no file until the target exists. The warning about the missing target remains
- Fixed a tsconfig alias being dropped, without a warning, when its target is in a folder Import Integrity never analyzes (`node_modules`, `dist`, `build`, `out`, or a folder whose name starts with a `.`). As with a missing target, a shorter alias or the `package.json` check took over its imports: with `"#site/content": ["./.velite"]`, `#site/content` was reported as not listed in `package.json`, and with `"@/*"` beside `"@/gen/*": ["./dist/gen/*"]`, `@/gen/x` resolved through `@/*` to `src/gen/x`. The alias is now kept, and imports through it name no file. Aliases from the `alias` setting were already kept
- Fixed tsconfig `paths` entries that TypeScript accepts ending the lint run with a configuration error about a setting the user never wrote: a key and target where only one ends in `*`, such as `"some-lib/*": ["./src/stub.ts"]`, and a key with text after its `*`, such as `"@/*.js": ["./src/*"]`. They are dropped with a warning, as is a target with text after its `*`
- Fixed a tsconfig alias whose target is inside the package and outside tsconfig's `rootDir` being dropped, after which its imports were reported as missing from `package.json`. tsconfig's `rootDir` only constrains the files TypeScript emits, and the plugin analyzes every file under `packageRootDir`, which is the only bound on aliases now. This reverses the part of the 2.0.0 entries that drops an alias into a sibling of tsconfig's `rootDir`. An alias into a sibling of the package is still dropped
- Fixed entry points not being inferred when tsconfig's `rootDir` and `outDir` come from a base config, or when `rootDir` is `.`
- Fixed a crash: a tsconfig whose `extends` chain is circular ended the lint run with "Maximum call stack size exceeded". It now warns, and the config's own `paths` apply
- Fixed `prefer-alias-imports` suggesting a rewrite, to an alias or to a relative path, that resolves to a different file than the one written. This happened with overlapping aliases, with a file and a folder of the same name, and with a fixed alias named after a Node builtin. Each rewrite is now resolved before it is reported, which also stops rewrites to an alias with nothing after its prefix (`./src` to `@/`), which TypeScript can't resolve. When one alias's spelling names a different file, the rule tries the next alias whose target contains the file, longest target first, so with `@/*` and `@c/*` for `src/components/*`, `../components` is rewritten to `@/components`, where `@c/` would name no file
- Fixed a query hint such as `?raw` or `?worker` being read as part of the module specifier in some places. `prefer-alias-imports` dropped the hint when it rewrote a relative import to a fixed alias, `no-unresolved-imports` reported a listed package imported with a hint as not listed in `package.json`, an import of a sibling workspace package with a hint didn't count as a use of its exports, a Node builtin imported with a hint was treated as third party, and `no-restricted-imports` didn't apply a restriction on a package to an import of it with a hint. The hint is now recorded apart from the specifier when the file is parsed, and everything after reads the specifier without it. A URL keeps its query, which is part of the address
- Fixed `prefer-alias-imports` writing a broken relative path for an import written through one wildcard alias when another alias has a longer target containing the file. With `@/*` and `@c/*` for `src/components/*`, `@/components/x/b` was rewritten to `../omponents/x/b`
- Fixed `.mjs`, `.cjs` and `.jsx` specifiers not resolving to their TypeScript sources and declarations (`./foo.mjs` to `foo.mts`, `./foo.cjs` to `foo.cts`, `./view.jsx` to `view.tsx`), as `.js` specifiers already did. A tsconfig `paths` entry written with a JavaScript extension resolves to its TypeScript source, and one whose target is declaration-only resolves to the declaration (both were dropped with a warning). `./x.js` can name `x.js.ts` or `x.js/index.ts`, `./types.d` resolves to `types.d.ts`, and an extensionless `./x` beside `x.d.ts` and only `x.mts`, `x.mjs` or `x.cjs` resolves to `x.d.ts`, as in TypeScript
- Fixed a JavaScript file and the declaration beside it being treated as two modules. Every statement that reaches the pair now reads both files, value or type: a declaration-only type resolves through an unmarked import (`import { Options } from './api.js'`), through a bare `export *` over the pair, and from an import written in a declaration file, and a value import of a name only the declaration declares is no longer reported. A type import of the pair marks the JavaScript file's export as used as well as the declaration's, which reverses the 2.0.0 entry under which `no-unused-exports` newly reported such an export. A type reached only as `ns.Deep` through a value namespace import no longer leaves its source export looking unused. With a `.ts` file and a `.d.ts` beside it, a type import resolves to the `.ts` file (was the `.d.ts`)
- Fixed rules missing the pair in some spellings: `no-named-as-default` checks a default import of a pair against both files' named exports, `no-test-imports-in-prod` reports a production namespace import of a pair whose declaration declares a `_testOnly` name the JavaScript file lacks, and `prefer-alias-imports`, `no-restricted-imports` and `no-entry-point-imports` apply to its extensionless type imports. `no-unused-exports` and `no-test-only-imports` skip `.d.mts` and `.d.cts` files, as they already skipped `.d.ts`
- Fixed a `package.json` export of `./dist/x.mjs` or `./dist/x.d.mts` not mapping back to `./src/x.mts`, and the `.cjs` forms to `.cts`. They are now tried before the existing `.ts` and `.tsx` candidates
- Fixed a settings alias needing its extension, and a target renamed or created after startup not being found in editor mode. Aliases now resolve at each resolution against the current files, the same way an import does, so an import through an alias to a JavaScript file with a declaration beside it reads the declaration
- Fixed importers keeping their old resolution in editor mode until edited, when a file they name is first seen in the editor. Editing a file now re-resolves only its own imports, where it used to rescan the package for files that reference it
- Fixed a crash on a file or folder named after an `Object.prototype` member, such as `constructor.ts`
- Fixed an export of an imported name (`import fs from 'fs'; export { fs };`) being treated as a re-export of the imported module, attached to the import statement. Rules that read imports and re-exports alike, such as `no-node-builtins`, reported the import statement twice, and `no-unresolved-imports` reported `import { d } from './a'` when `a.ts` exported a default import as `d`. The export is now an export of the file, and only the import names the module
- Fixed the range of every report on an import or export. It was empty, at the start of the first name, so VS Code, which widens an empty range to a word, underlined `a` in `export { a as b }`, where the message names `b`, and `a as ` in `import { a as b }`. A report now covers the names written: `a`, `a as b`, a declaration's name, and `default` for an `export default` with no name. `export * from` names nothing and keeps the whole statement. The `reportNodeRange` that `getESMInfo` gives custom rules changes the same way
- Fixed a crash in editor mode when a code file that had a syntax error when the plugin first read it, at startup or when it appeared on disk, was later changed on disk. A file with merge conflict markers is one way to get there
- Fixed a crash in `fix` and `editor` mode when the plugin's rules ran on a file that isn't JavaScript or TypeScript, such as a JSON file linted through another plugin
- Raised the minimum version of the `@typescript-eslint/utils` dependency to 8.74.0, which depends on a `minimatch` without two known vulnerabilities: a denial of service through brace patterns, and an `escape()` whose output matched more or less than its input. `@typescript-eslint/typescript-estree` is no longer a direct dependency, and comes through `@typescript-eslint/utils`
- Fixed `typescript` missing from the plugin's declared dependencies, though it reads tsconfig files with TypeScript at runtime. It came only through typescript-eslint. It is now a peer dependency with the range typescript-eslint declares, `>=4.8.4 <6.1.0`, so the plugin keeps using the project's own TypeScript

## 2.1.0 (2026-11-08)

- Added a `{ regex, flags }` form for `no-restricted-imports` patterns, so regular expressions can be written in JSON configs and in Oxlint configs, where `RegExp` literals don't survive serialization ([#48](https://github.com/nebrius/import-integrity-lint/issues/48)). A `RegExp` that was serialized to `{}` is now reported as a configuration error instead of silently disabling the rule
- Fixed `no-restricted-imports` capture group substitution treating captured text as regex syntax, so a `.` in a captured folder name matched any character, reading `$10` and above as `$1` followed by a digit, and inserting the text `undefined` for a group that didn't take part in the match. A `$N` reference that can't refer to a `filepath` capture group is now reported as a configuration error instead of matching nothing
- Fixed `no-restricted-imports` regular expressions with the `g` or `y` flag matching some files and not others, because both flags make a regular expression continue from where its previous match ended. A pattern with either flag is now reported as a configuration error
- Added `import-integrity.base.json(c)`, a config at the monorepo root whose package-level options apply to every package unless a package's own settings replace them ([#48](https://github.com/nebrius/import-integrity-lint/issues/48)). Lint runs at the monorepo root and inside individual packages find the same base config
- Added a warning when no code files in a package were analyzed, naming the settings that control which files are ([#48](https://github.com/nebrius/import-integrity-lint/issues/48))
- Added the `ignorePackages` setting for monorepo mode, which leaves the listed packages out of analysis entirely, for packages with no code to analyze such as shared configs, or packages that aren't ready to be linted
- Fixed a failure to discover a monorepo's packages, such as a workspace package without a `name` in its `package.json`, being swallowed under Oxlint, which left the plugin running without the monorepo's packages. It is now reported as a configuration error that names the monorepo root

## 2.0.0 (2026-11-07)

### Breaking changes

- Rules report cases that 1.x missed, and many projects will see new errors after upgrading. Each comes from a false negative fixed below:
  - `no-test-imports-in-prod`: a production import that reaches a `_testOnly` export without naming it (`import * as`, `import()`, an import of an `export * as` namespace, or an import through a renamed re-export), and an entry-point or externally imported re-export that reaches one. Type-only statements are exempt
  - `no-unresolved-imports`: a default import that only reaches a default export through `export *`, which never forwards `default`; an empty module specifier, with its own message; a dependency listed only in a sibling directory's `package.json`; and an import through an alias into a sibling of the package or of `rootDir`, which is now treated as third party and reported as not listed in `package.json`
  - `no-unused-exports`: a default export whose only importer was a default import through `export *`, which never reached it, and an export of a JavaScript file reached only by type-only imports, which now resolve to the `.d.ts` beside it
  - `no-test-only-imports`: an export whose only importer is a test file's `import * as`
- Node.js 22.12 or later is required, declared in `"engines": { "node": ">=22.12.0" }`. 1.x also needed Node.js 22, but didn't say so, and failed on the first file it linted on Node.js 20
- The data `getESMInfo` returns to custom rules changed, following the fixes below:
  - When `rootModuleType` is `firstPartyOther`, `rootModulePath` can now be `undefined`, for an import whose re-export chain ends at a file the plugin doesn't analyze
  - `importedBy` and `barrelImportedBy` were missing entries reached through barrels and re-exports, and listed some a namespace can't reach. An export or re-export now lists every import that reaches it by name in `importedBy`, and every import or entry-point re-export whose namespace contains it in `barrelImportedBy`, including the re-export statements along the way. A bare `export *` never contributes `default`, and a re-export inside a namespace contributes only the export it names
  - Every import and export statement has an entry, including imports with an empty specifier and dynamic imports with a non-literal one, whose `moduleSpecifier` is `undefined`. A side-effect import's `moduleSpecifier` is now always a string
  - Barrel imports carry `isTypeImport` and barrel re-exports carry `isTypeReexport`. A type-only namespace import or star re-export of a JavaScript file with a `.d.ts` beside it resolves to the `.d.ts`
  - A fixed alias to a file the plugin doesn't analyze resolves to `firstPartyOther` with no path instead of `firstPartyCode`, and an alias into a sibling of the package or of tsconfig's `rootDir` whose name starts the same way is dropped, so imports through it are `thirdParty`

### Fixes

- Fixed `no-unused-exports` and `no-test-only-imports` miscounting usage through barrels and re-exports ([#48](https://github.com/nebrius/import-integrity-lint/issues/48)). Namespace imports (`import * as`, `import()`) and entry-point barrel re-exports (`export *`, `export * as`) weren't counted, and re-export statements often weren't recorded as used, so exports used only through them, and the re-exports in between, were reported as unused or test-only. Usage is now tracked by name through every kind of re-export, including renamed ones and ones that point at builtin, third party, or non-code modules. A re-export inside a namespace exposes only the export it names, and a bare `export *` never forwards `default`
- Fixed type-only imports and re-exports being treated as runtime code by some rules. Type-only namespace imports and star re-exports (`import type * as`, `export type *`, `export type * as`) now count as type-only everywhere a type-only named import already did: `no-cycle` ignores them, `no-unresolved-imports` accepts a package listed only as `@types/...`, and they resolve to a `.d.ts` file beside a JavaScript file. Every type-only re-export, `export type { X } from` included, is now exempt in `no-test-only-imports` as type exports already were, and is covered by `excludeTypeImports` in `no-restricted-imports`
- Fixed `no-unresolved-imports` reporting modules the plugin can't see, such as gitignored build output, dot-folders, files outside `packageRootDir`, and non-code files, including through a re-export (`export { x } from './generated/client'`, `export * from './generated/client'`). The plugin can't tell an ignored file from a missing one, and TypeScript and bundlers already report a specifier that resolves to nothing, so the rule now checks only what nothing else does: that a named import of first party code lands on an existing export, and that a third party module is listed in `package.json`
- Fixed three crashes: `Internal error: File … is missing in package info` when a fixed alias such as `"@plugin": ["./dist/plugin.js"]` points at a file the plugin doesn't analyze; ``RangeError: path should be a `path.relative()`d string`` when a directory with its own `.gitignore` has a sibling whose name starts the same way, such as `foo/` and `foo-bar/` (a regression in 1.3.0); and a `TypeError` when `no-restricted-imports` is enabled without options, which under Oxlint left the rule silently doing nothing. A missing configuration for `no-restricted-imports` is now reported as a configuration error
- Fixed directories being treated as inside another directory whose name they only start with, such as `vendor-extra/` and `vendor/`. `no-unresolved-imports` accepted a dependency listed only in the sibling's `package.json`, an alias into a sibling of the package or of tsconfig's `rootDir` was kept instead of dropped like other aliases outside them, and a `package.json` export in a sibling of `outDir` (`./dist-cjs/` for `./dist`) was mapped to a source file that doesn't exist instead of being warned about
- Fixed the cached analysis drifting out of sync in `fix` and `editor` mode. Imports with an empty or non-literal specifier (`import { x } from ''`, `import(someVariable)`) were dropped, which misaligned the cache for the rules that ran after them in the same lint pass, and a whitespace-only edit left cross-file references with stale source ranges. Every statement is now recorded, and a non-literal dynamic import is never reported

## 1.3.1 (2026-10-15)

- Fixed a lint-time slowdown in large monorepos caused by repeatedly re-scanning package root paths on every rule invocation ([#47](https://github.com/nebrius/import-integrity-lint/issues/47))
- Fixed settings being recomputed on every rule invocation in editor mode in monorepos, instead of once after each file watcher update

## 1.3.0 (2026-08-27)

- Added the `defaultIgnoreOverrides` setting for analyzing files and folders that are ignored by default, such as git worktrees in a hidden folder
- Fixed `.gitignore` files above the package root not always being applied
- Improved startup performance in packages containing large hidden folders such as `.git` or `.next`

## 1.2.0 (2026-07-19)

- Added an [agent skill](skills/import-integrity/SKILL.md) that AI can use to fix violations

## 1.1.4 (2026-07-14)

- Fixed a bug where packages without a compile step (e.g. pure JavaScript packages) were not properly being mapped for cross-package import analysis

## 1.1.3 (2026-06-22)

- Fixed a broken link in error reporting

## 1.1.2 (2026-06-03)

- Added support for Windsurf's rebrand to Devin when auto-detecting mode

## 1.1.1 (2026-05-17)

- Added missing Next.js inferred externally imported entries (`/proxy` and `/global-not-found`)

## 1.1.0 (2026-05-17)

- Added `/test/` and `/tests/` to the list of default test patterns
- Improved test pattern matching to handle paths that start with a slash
- Test patterns are now always treated as UNIX file paths, even on Windows, so you don't have to duplicate patterns with slashes in it for both platforms
- `no-unresolved-exports` now treats remote packages (aka module specifiers starting with `http://` or `https://`) as always valid
- Added `ignorePackages` option to `no-unused-package-exports` rule
- Normalized externally imported files merge behavior to match entry point files merge behavior. Technically this is a breaking change, but the package is so new that it's not worth a major version bump.

## 1.0.2 (2026-05-16)

- Follow-up fix for `.d.ts` entry point mapping

## 1.0.1 (2026-05-16)

- Fix: Add support for type-only packages, as indicated by only having a `types` key in `package.json`'s `exports` field
- Fix: `.d.ts` files are no longer being incorrectly flagged as "this file has no compilation, so skip compile mapping step"

## 1.0.0 (2026-05-16)

- Initial release
