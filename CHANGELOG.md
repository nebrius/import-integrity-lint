# CHANGELOG

## 3.2.0 (2026-12-22)

- Added a warning when a linted file isn't analyzed because of a symlink, such as in an editor that opened the project through one ([#52](https://github.com/nebrius/import-integrity-lint/issues/52)). Every rule silently did nothing for such a file. The warning gives the real paths to use instead
- Added the reason a linted file isn't analyzed, such as being ignored or in no package, to the [`debugLogging`](https://nebrius.github.io/import-integrity-lint/configuration/repo-level-options#debuglogging) output. See [Why does a file get no reports?](https://nebrius.github.io/import-integrity-lint/guide/faq#why-does-a-file-get-no-reports)
- Added a warning when a package declares entry points, in `entryPointFiles` or through `exports` or `main` in `package.json`, but has no name. Entry points are named by the package's name, so such a package has none, and `no-unused-exports` reports their exports
- Clarified that another package in the same monorepo is external to the package that imports it, the same as an npm package ([#51](https://github.com/nebrius/import-integrity-lint/issues/51)). The docs now say "external package" where they said third party, and [define it](https://nebrius.github.io/import-integrity-lint/guide/how-it-works#external-packages-and-modules). No option or property is renamed
  - `no-unresolved-imports` has a new message for a name that may come from an `export *` of an external module, which isn't followed. It names the module and says how to fix the import
  - `no-unresolved-imports` names the name that an entry point's re-export takes, not the one it exports: `gone`, not `Foo`, for `export { gone as Foo } from './b'`
  - The messages of `no-unlisted-dependencies` and `no-external-barrel-reexports` now mention other packages in the monorepo
  - For custom rules, an unresolved import or entry point re-export has the module specifiers of those `export *` statements in `unfollowedBarrelSpecifiers`
- Fixed `no-entry-point-imports` missing imports of an entry point. It now reports every import and re-export that names an entry point or externally imported file, not only an import of a name defined there, so projects may see new reports:
  - New: an import of a name that the entry point re-exports or doesn't export, and a re-export such as `export { x } from './index'` in a file that isn't itself an entry point or externally imported
  - Gone: an import that reaches an entry point through an internal file's re-export. The re-export is reported instead
  - Moved: reports are now on the module specifier, once for each statement, so a disable comment may have to move. The message is also reworded
- Fixed a declaration file beside a JavaScript entry point or externally imported file, such as `index.d.ts` beside `index.js`, not counting as part of it:
  - Gone: `no-unused-exports` reporting a type that only the declaration re-exports
  - New: `no-unnamed-entry-point-exports`, `no-empty-entry-points`, `no-entry-point-imports`, `no-unused-package-exports` and the re-export check in `no-unresolved-imports` now cover the declaration. A name in both files that no other package imports is reported in each
  - For custom rules, `entryPointSpecifier`, `isEntryPoint`, `isExternallyImported` and `externallyImportedBy` are now set for such a declaration as they are for its JavaScript file
- Fixed `no-unused-package-exports` reporting an export that another package uses through a re-export, such as `x` in `one` when `two` has `export { x } from 'one'` and `three` imports `x` from `two`. A re-export alone still isn't a use, except in a file a framework imports, such as a Next.js page with `export { default } from 'ui/page'`
  - For custom rules, `externallyImportedBy` now lists these uses too
- Fixed a `packageRootDir` written with `..`, such as `${import.meta.dirname}/..`, matching no file, so every rule did nothing. On Windows, a root can now also mix `/` and `\`
- Fixed a path that contains both `/` and `\`, such as a file whose name holds a `\` on Linux, being reported as an internal error. It still ends the lint run, now with a message that says how to fix it
- Fixed an empty module specifier, such as `export * from ''` in an unfinished edit, counting as an external package. It is now treated like a relative path to a missing file, so `no-unresolved-imports` reports only the empty specifier itself, and `no-external-barrel-reexports` doesn't report it
  - For custom rules, its `resolvedModuleType` is now `firstPartyOther`, with no path, where it was `thirdParty`

## 3.1.0 (2026-12-20)

- Added SvelteKit support ([#49](https://github.com/nebrius/import-integrity-lint/issues/49)):
  - A module specifier that starts with `$` and that no alias claims, such as `$app/navigation`, is a built-in module that SvelteKit provides, with the provider `sveltekit`. `no-unlisted-dependencies` no longer reports it, and `no-builtin-modules` reports it unless its `allow` option includes `'sveltekit'`. See [no-builtin-modules](https://nebrius.github.io/import-integrity-lint/rules/no-builtin-modules/)
  - In a package whose `package.json` lists `@sveltejs/kit` and that has a `src/routes` folder, the files SvelteKit reads, such as `+page.ts` and `hooks.server.ts`, are inferred as externally imported, so `no-unused-exports` and `no-test-only-imports` stop reporting their exports, such as `load`. Being externally imported also brings new reports: `no-entry-point-imports` reports an import of one of these files, such as a test that imports `./+server`, and `no-empty-entry-points` reports one with no exports. See [`externallyImportedFiles`](https://nebrius.github.io/import-integrity-lint/configuration/package-level-options#externallyimportedfiles)
- Added support for the `imports` field of `package.json`, such as `"#lib/*": "./src/lib/*"`, which every package's module specifiers that start with `#` go through. See [`imports` in `package.json`](https://nebrius.github.io/import-integrity-lint/configuration/package-level-options#imports-in-package-json). Such imports were third party before, and now reach files, so:
  - Every rule that follows first party imports follows them: `no-cycle`, `no-unused-exports`, `no-unused-package-exports`, `no-test-only-imports`, `no-test-imports-in-prod`, `no-entry-point-imports`, `no-named-as-default`, `no-unresolved-imports` (which reports a name that the target doesn't export), and the `first-party` entries of `no-restricted-imports`
  - `prefer-alias-imports` reports a relative import that an `imports` entry can name, and writes only module specifiers that TypeScript and Node.js resolve to the same file. In its default `relative-if-local` mode, it also reports an import through an `imports` entry of a nearby file, such as `#lib/x/b.js` in `src/lib/x/a.ts`, which it makes `./b.js`
  - An `imports` entry also decides which files `prefer-alias-imports` treats as nearby, as a `paths` entry does. Files directly in an alias's folder aren't nearby each other, so in a package with `"@/*": ["./src/*"]` in `paths` and `"#lib/*": "./src/lib/*"` in `imports`, `import './b'` in `src/lib/a.ts` is now reported, and rewritten to `@/lib/b`
  - `no-unlisted-dependencies` no longer reports a module specifier that starts with `#`, and `no-external-barrel-reexports` no longer reports an `export *` from one
- Fixed a `package.json` whose `exports` is a string, an array or an object of conditions, which ended the lint run with an `Entry point subpath pattern` error, and one with a `null` subpath, which ended it with `Cannot read properties of null (reading 'node-addons')`. The first three are now read as the `.` entry point, and a `null` subpath is left out
- A subpath of `exports` with nested conditions, such as `"./utils": { "import": { "types": "./dist/utils.d.ts", "default": "./dist/utils.js" } }`, is now an inferred entry point, where it was skipped with a warning. So `no-unused-exports` and `no-test-only-imports` stop reporting its exports, and the entry point rules (`no-entry-point-imports`, `no-unused-package-exports`, `no-unnamed-entry-point-exports`, `no-empty-entry-points` and the re-export check in `no-unresolved-imports`) check it
- Fixed `.js`, `.mjs` and `.cjs` files that contain JSX failing to parse, which hid their imports and exports from every rule. Projects with such files may see new reports
- Fixed slow linting of files outside `packageRootDir` or `monorepoRootDir`, which read and parsed the settings again for every such file
- Improved performance: the plugin no longer loads ESLint when Oxlint runs it, and looks up the settings once each time a rule lints a file, instead of three times

## 3.0.0 (2026-12-17)

### New features

- Added `no-unlisted-dependencies`, in the recommended config, which reports a third party import or re-export of a package that no `package.json` covering the file lists. The usual cause is a transitive dependency, installed only because another package depends on it. See [its docs](https://nebrius.github.io/import-integrity-lint/rules/no-unlisted-dependencies/)
- Added the `allow` option to `no-builtin-modules`, renamed from `no-node-builtins`, for projects with code for more than one environment. It names the environments the code runs in, such as `'node'`, `['bun', 'node']` or `'cloudflare'`, and the rule reports a built-in module of any other. See [its docs](https://nebrius.github.io/import-integrity-lint/rules/no-builtin-modules/)
- Bun's `bun`, and any specifier with a prefix that no alias claims, such as `bun:test`, `astro:content`, `cloudflare:workers` or `virtual:pwa-register`, are built-in modules, like Node.js's. 2.x reported them as not listed in `package.json`, which nothing could fix
- tsconfig's `extends` may be an array, `extends` written without `.json` is followed (2.x skipped it with a warning), and `${configDir}` in `paths`, `rootDir` and `outDir` is understood (TypeScript 5.5 or later)
- Added `createReporter` for custom rules, which reports at a range and drops a report identical to one it has already made, so a statement with several names is reported once. See [Creating rules](https://nebrius.github.io/import-integrity-lint/guide/creating-rules#createreporter-context)
- Added two fields to the data `getESMInfo` returns to custom rules: `builtinProvider` on a built-in module, its provider as [`no-builtin-modules`](https://nebrius.github.io/import-integrity-lint/rules/no-builtin-modules/) defines it, and `indirectExportOf` on an export of an imported name (`import { z } from 'zod'; export { z };`), the entry of that import. See [Creating rules](https://nebrius.github.io/import-integrity-lint/guide/creating-rules#getesminfo-context)
- Resolution is faster: a full resolve of a synthetic package of 20,800 files and 280,000 imports takes about 260 ms, against 345 ms in 2.1.0
- Files are parsed faster and with less memory, through oxc-parser's raw transfer. A runtime that doesn't support it, such as Electron, parses files as before

### Breaking changes

- The check that a third party module specifier is listed in `package.json` moved from `no-unresolved-imports` to `no-unlisted-dependencies`. A config that enables rules one by one needs `no-unlisted-dependencies` added to keep the check, and an `eslint-disable` comment that names `no-unresolved-imports` for an unlisted package needs the new name
- `no-node-builtins` is renamed `no-builtin-modules`, and its message changed. ESLint rejects a config that still names `no-node-builtins` (`Could not find "no-node-builtins" in plugin "import-integrity"`), and reports an `eslint-disable` comment that names it (`Definition for rule 'import-integrity/no-node-builtins' was not found`)
- A report about the module a statement names is on its module specifier, which in a statement that spans lines is on the last line, so an `eslint-disable` comment for it may have to move. A `// eslint-disable-next-line` above such a statement no longer applies, and is reported as unused where unused directives are reported. A `// eslint-disable-line` after the statement applies however the statement is wrapped. The reports that moved:
  - From the statement's first line: `no-builtin-modules`, `require-node-prefix`, `no-unlisted-dependencies`, `no-restricted-imports`, `no-cycle`, an empty module specifier in `no-unresolved-imports`, and the rules in the next item for a side effect import, `import()` or an `export *` with no name
  - From a name's line: `prefer-alias-imports` and an import of a test file in `no-test-imports-in-prod`, which reported at each name, and a namespace import or `export * as ns` in `no-entry-point-imports`, in `no-external-barrel-reexports`, and in `no-test-imports-in-prod` when it reaches a `_testOnly` export without naming it, which reported at `ns`
- A report on an export of an imported name (`import { z } from 'zod'; export { z };`) by `no-unused-exports`, `no-test-only-imports` or `no-unused-package-exports` is on the `export` statement, where 2.x reported it on the import statement, so an `eslint-disable` comment for it may have to move
- An import of a name that another file imports and then exports is no longer followed past that file, so three reports on the importing file are gone. In each, the exporting file's own import is still reported:
  - `no-entry-point-imports`, when the name comes from an entry point
  - `no-test-imports-in-prod`, when the name is a `_testOnly` export that the other file exports under another name
  - `no-unresolved-imports`, when the other file's import doesn't resolve
- Rules report cases that 2.x missed, so some projects will see new errors after upgrading. Each comes from a change described elsewhere in this release:
  - `no-unlisted-dependencies`: every unlisted package, in a config that takes `recommended` and sets `no-unresolved-imports` to `off` or `warn`, or in a file that disables `no-unresolved-imports`; a re-export of an unlisted package; an import through an alias that TypeScript doesn't apply, such as one from a base tsconfig whose `paths` the child config replaces, or `@lib` under `"@lib/"`; and a value import of a package listed only as `@types/...`, under an alias with no file behind it that claims the package's name
  - `no-unresolved-imports`: a name imported through a bare `export *` of a package that an alias with no file behind it claims, which no longer resolves. `no-external-barrel-reexports` reports that `export *`, and `no-unused-exports` can report it as unused
  - `no-builtin-modules`: `bun`, a `node:` module newer than the Node.js running the linter, a prefixed specifier such as `bun:test`, and a Node.js module imported with a query hint, such as `fs?raw`, which `require-node-prefix` now reports too
  - `no-restricted-imports`: a restricted package imported with a query hint, such as `some-pkg?worker`
  - `prefer-alias-imports`: a relative import of a file that a fixed alias reaches through another extension, such as an alias to `./x.ts` beside only `x.tsx`, or to `./x.d.ts` beside `x.ts` or `x.js`
  - `no-unused-exports` and `no-unused-package-exports`: a type export that only an `import()` reaches, directly or through a type re-export, and each declaration of a name declared as both a value and a type that nothing imports. Some of these reports are false, as [Types and `import()`](https://nebrius.github.io/import-integrity-lint/rules/no-unused-exports/#types-and-import) lists
  - `no-test-only-imports`: a value export that only tests import, when a type of the same name is declared after it
  - The entry point rules (`no-entry-point-imports`, `no-unused-package-exports`, `no-unnamed-entry-point-exports`, `no-empty-entry-points`, and the re-export check in `no-unresolved-imports`), in packages whose entry points are now inferred: those whose tsconfig inherits `rootDir` and `outDir` through `extends`, or sets `rootDir` to `.` or `${configDir}`. `no-unused-exports` and `no-test-only-imports` stop reporting those entry points' exports. An entry point set by hand for the same subpath still wins
  - An import of the package's own name gets the reports an import of its entry point by path gets, from `no-cycle`, `no-entry-point-imports`, `no-unresolved-imports`, `no-named-as-default`, `no-test-imports-in-prod` and first-party entries of `no-restricted-imports`. `no-unused-package-exports` reports an entry point export that only its own package imports
- Module specifiers resolve the way TypeScript resolves them in more cases, so some reach a different file than in 2.x, or none. [How a path names a file](https://nebrius.github.io/import-integrity-lint/guide/how-it-works#how-a-path-names-a-file) gives the order. What changed:
  - `./foo.js` with both `foo.js` and `foo.ts` reaches `foo.ts` (was `foo.js`), and the same holds for `.jsx`, `.mjs` and `.cjs`. A written extension reaches only files of its own module format, so `./x.js` no longer reaches `x.mjs` or `x.css`
  - A specifier written with a TypeScript or declaration extension reaches what its JavaScript counterpart does. `./button.ts` beside only `button.tsx` reaches it, where 2.x reached nothing and `no-unused-exports` reported `Button` as unused, and `./x.d.ts` reaches `x.ts`, or `x.js` with its declaration
  - An extensionless import no longer ends the lint run as ambiguous. It never reaches a `.cts` file, and reaches a file that isn't code only for `.json`, `.css`, `.wasm` and `.node`, after every code file and declaration, so `./logo` with only `logo.svg` names no file
  - A relative specifier that ends in `/`, `.` or `..`, and an alias specifier that ends in `/` under an alias with a `*`, name only a folder's index, never a file with the folder's name
  - An alias specifier that leaves nothing for the `*`, such as `@/` under `"@/*": ["./src/*"]`, names no file, as in TypeScript. 2.x resolved it to a root-level `src.ts` when one existed
  - An alias without a `*` matches its key as written, so `"@lib/"` matches `@lib/` and not `@lib` (2.x dropped a trailing `/` from the key)
  - A tsconfig `paths` target with no extension is tried with the extensions an import is, and prefers a file to a folder of the same name (was the folder)
  - A specifier that starts with a dot is relative only when it starts with `./` or `../`, or is exactly `.` or `..`, as in TypeScript. Any other, such as `.storybook/x`, goes through the aliases, and is third party when none claims it, so `no-unlisted-dependencies` reports it where 2.x resolved it relative to the importing file
- `no-restricted-imports` path rules and entry points written against the `.d.ts` of a JavaScript file with a declaration beside it stop matching its type imports, and ones written against the JavaScript file start matching. A fixed alias written against the `.d.ts` names the JavaScript file with its declaration, so it matches every import of the file
- `no-restricted-imports` matches a `moduleSpecifier` pattern against the module specifier without its query hint, so a pattern written to match a hint, such as `/\?raw$/`, stops matching. Messages that print a module specifier print it without the hint
- `no-restricted-imports` no longer accepts `type: 'built-in'`, which was undocumented and matched exactly like `type: 'third-party'`. A config that uses it fails with a configuration error (`Invalid discriminator value. Expected 'first-party' | 'third-party'`). `type: 'third-party'` restricts built-in modules by name, as it always has
- `no-unused-package-exports` no longer has its `ignorePackages` option, which shared its name with the repo-level `ignorePackages` setting and did something different. ESLint and Oxlint reject a config that still passes it (`Value [{"ignorePackages":[...]}] should NOT have more than 0 items` in ESLint, `Rule 'import-integrity/no-unused-package-exports' does not accept options` in Oxlint). For a package used outside the monorepo, [turn the rule off for that package's files](https://nebrius.github.io/import-integrity-lint/rules/no-unused-package-exports/#packages-used-outside-the-monorepo) instead
- The default test file pattern `.spec` is now `.spec.`, and `.test-d.` and `.spec-d.`, Vitest's type tests, are new defaults. A file that matched only `.spec`, such as `a.specs.ts` or `user.specification.ts`, is now a production file for `no-test-imports-in-prod` and `no-test-only-imports`, unless `testFilePatterns` names it
- Nested `.gitignore` files combine the way git combines them, so a `!` pattern in a deeper `.gitignore` brings back a file or folder that one above it ignores, where 2.x left it out. Files brought back this way are analyzed, so rules report on them, and `ignorePatterns` keeps them out
- The data `getESMInfo` returns to custom rules changed. [Creating rules](https://nebrius.github.io/import-integrity-lint/guide/creating-rules) describes it as it is now:
  - `reportNodeRange` is replaced by `symbolNodeRange`, which covers the names an entry writes and is absent on a side effect import, `import()` and an `export *` with no name, and `moduleSpecifierNodeRange`, on every import and re-export. Report through `createReporter` at the range the problem is about
  - `resolvedModuleType` and `rootModuleType` are `builtin` (were `thirdParty`) for `bun`, any `node:` specifier, and a specifier with any other prefix that no alias claims, other than a URL, and `thirdParty` (were `firstPartyOther`) for a listed package named through an alias with no file behind it
  - A statement that names the package's own name has `resolvedModuleType` `firstPartyCode` with the entry point as `resolvedModulePath`, or `firstPartyOther` with no path when no entry point has that specifier. It was `thirdParty`, and in a monorepo it was in the entry point's `externallyImportedBy`
  - A statement that reaches a JavaScript file with a declaration beside it has the JavaScript file as `resolvedModulePath` and `rootModulePath`, however it is spelled, and the declaration in the new `resolvedDeclarationPath`. `rootExportEntry` can belong to the declaration
  - `moduleSpecifier` no longer includes a query hint such as `?raw`, which is in the new `moduleSpecifierQuery`
  - Aliases are stored as written (tsconfig `paths` entries were stored as the file they named), and an alias whose key is a relative path is in neither `fixedAliases` nor `wildcardAliases`
  - An export of an imported name is an entry in `exports`, with the range of its `export` statement and an `indirectExportOf` (was an entry in `singleReexports`, with the range of the import). An import of the name in another file has the exporting file as `rootModulePath`, and the original module's export no longer lists it in `importedBy`
  - A name declared as both a value and a type has an entry for each in `exports` (2.x kept the last). An import of the name is in both entries' `importedBy`, and its `rootExportEntry` is the value's
  - `barrelImportedBy` and `externallyImportedBy` no longer list an `import()` on a type export, or on an entry the `import()` reaches only through a type re-export
  - A source phase import (`import source m from './m.wasm'`) is a side effect import (was a single import of `default`)
  - A code file with a syntax error when it is first read is in `packageInfo.files` with `fileType: 'other'` until it parses (it was absent), and an import of it has `resolvedModuleType` `firstPartyOther` with that file as `resolvedModulePath`
  - `packageEntryPointExports` is removed, since a code file's `entryPointSpecifier` says which entry point it is, and `entryPointPathBySpecifier`, the path of each entry point file by its specifier, is new

### Fixes

- Fixed reports on imports and exports. A statement was reported once for each name, so `import { readFileSync, writeFileSync } from 'fs'` got two identical `require-node-prefix` reports. Every report also had an empty range at the start of the first name, so VS Code underlined `a` in `export { a as b }`, where the message names `b`. A report now covers the names it is about, the module specifier, or the whole statement, and a problem with the module is reported once per statement. A problem with each of two names is still reported at each name
- Fixed a package listed only in `optionalDependencies` being reported as not listed in `package.json`
- Fixed a type-only import of a subpath (`react/jsx-runtime`) or of a scoped package (`@babel/core`) being reported as not listed in `package.json` when only its DefinitelyTyped package (`@types/react`, `@types/babel__core`) was
- Fixed aliases resolving through the first matching wildcard alias in declaration order. With `"@/*": ["./src/*"]` declared before `"@/tests/*": ["./tests/e2e/*"]`, `@/tests/setup/helper` resolved to `src/tests/setup/helper`, which doesn't exist, so the real target's exports were reported as unused. An alias is now picked as TypeScript picks one: an exact alias first, else the wildcard alias with the longest prefix
- Fixed an alias with no file behind it hiding the package it names. A specifier claimed by such an alias is third party when it names a package listed in `package.json`, as TypeScript falls through to `node_modules`. An import of a sibling workspace package under an alias that claims its name (`@app/ui` under `@app/*`) now counts as a use of that package's exports, so `no-unused-package-exports` stops reporting them, and `no-test-imports-in-prod` stops reporting a `_testOnly` name imported from it. A package that isn't listed is still not reported
- Fixed an import of the package's own name, such as `import { x } from 'my-package'` inside `my-package`, being reported as not listed in `package.json`. Node.js and TypeScript resolve it through the package's own `exports`, and it now resolves to the entry point with that specifier, so rules check it as an import of that file by path. A subpath that no entry point has names no file, which TypeScript reports. `no-external-barrel-reexports` no longer reports an `export *` of the package's own name
- Fixed tsconfig `paths` being read differently than TypeScript reads them: a child's `paths` replace its base's (they were merged, with the base winning), an inherited `baseUrl` applies to the child's `paths`, and `paths` inherited from a base config in another folder are kept when the child declares no `rootDir` (they were dropped without a warning)
- Fixed tsconfig aliases that TypeScript applies being dropped, so that a shorter alias or the `package.json` check took over their imports, which could then be reported as not listed in `package.json`:
  - An alias whose target doesn't exist yet, such as one into generated code. It is kept, with a warning, and imports through it name no file until the target exists
  - An alias into a folder Import Integrity never analyzes, such as `dist` or `.velite`, which was dropped without a warning. It is kept, and imports through it name no file
  - An alias into the package and outside tsconfig's `rootDir`, which constrains only what TypeScript emits. `packageRootDir` is the only bound on aliases now, and an alias into a sibling of the package is still dropped
  - A wildcard whose target ends in a filename prefix, such as `"icons/*": ["./src/icon-*"]`
- Fixed tsconfig `paths` entries that TypeScript accepts ending the lint run with a configuration error about a setting the user never wrote, such as `"some-lib/*": ["./src/stub.ts"]` or `"@/*.js": ["./src/*"]`. They are dropped with a warning, as is a target with text after its `*`
- Fixed entry points not being inferred when tsconfig's `rootDir` and `outDir` come from a base config, or when `rootDir` is `.`
- Fixed `prefer-alias-imports` suggesting rewrites that don't work:
  - A rewrite, to an alias or to a relative path, that resolves to a different file than the one written, with overlapping aliases, a file and a folder of the same name, or a fixed alias named after a Node.js module
  - A rewrite to an alias with nothing after its prefix (`./src` to `@/`), which TypeScript can't resolve
  - A broken relative path for an import through one wildcard alias when another has a longer target containing the file: with `@/*` and `@c/*` for `src/components/*`, `@/components/x/b` was rewritten to `../omponents/x/b`
  - A relative import rewritten to the key of an alias whose key is a relative path, such as `../config` to `./config`. No import goes through such an alias, so it is now ignored
- Fixed `prefer-alias-imports` slowing down with the number of aliases
- Fixed a query hint such as `?raw` or `?worker` being read as part of the module specifier in some places. `prefer-alias-imports` dropped the hint when it rewrote a relative import to a fixed alias, `no-unresolved-imports` reported a listed package imported with a hint as not listed in `package.json`, an import of a sibling workspace package with a hint didn't count as a use of its exports, a Node builtin imported with a hint was treated as third party, and `no-restricted-imports` didn't apply a restriction on a package to an import of it with a hint
- Fixed `.mjs`, `.cjs` and `.jsx` specifiers not resolving to their TypeScript sources and declarations (`./foo.mjs` to `foo.mts`, `./foo.cjs` to `foo.cts`, `./view.jsx` to `view.tsx`), as `.js` specifiers already did. A tsconfig `paths` entry written with a JavaScript extension resolves to its TypeScript source, and one whose target is declaration-only resolves to the declaration (both were dropped with a warning)
- Fixed a JavaScript file and the declaration beside it being treated as two modules. Every statement that reaches the pair now reads both files: a declaration-only type resolves through an unmarked import (`import { Options } from './api.js'`), through a bare `export *` over the pair, and from an import written in a declaration file, and a value import of a name only the declaration declares is no longer reported. A type import of the pair marks the JavaScript file's export as used as well as the declaration's. A type reached only as `ns.Deep` through a value namespace import no longer leaves its source export looking unused. With a `.ts` file and a `.d.ts` beside it, a type import resolves to the `.ts` file (was the `.d.ts`)
- Fixed rules missing the pair in some spellings: `no-named-as-default` checks a default import of a pair against both files' named exports, `no-test-imports-in-prod` reports a production namespace import of a pair whose declaration declares a `_testOnly` name the JavaScript file lacks, and `prefer-alias-imports`, `no-restricted-imports` and `no-entry-point-imports` apply to its extensionless type imports. `no-unused-exports` and `no-test-only-imports` skip `.d.mts` and `.d.cts` files, as they already skipped `.d.ts`
- Fixed a `package.json` export of `./dist/x.mjs` or `./dist/x.d.mts` not mapping back to `./src/x.mts`, and the `.cjs` forms to `.cts`
- Fixed a settings alias needing its extension, and a target renamed or created after startup not being found in editor mode. An import through an alias to a JavaScript file with a declaration beside it now reads the declaration too
- Fixed importers keeping their old resolution in editor mode until edited, when a file they name is first seen in the editor
- Fixed an export of an imported name (`import fs from 'fs'; export { fs };`) being treated as a re-export of the imported module, attached to the import statement. Rules that read imports and re-exports alike, such as `no-node-builtins`, reported the import statement twice, and `no-unresolved-imports` reported `import { d } from './a'` when `a.ts` exported a default import as `d`. The export is now an export of the file, and only the import names the module
- Fixed a file that is ignored by default, such as one in a dot folder or in `dist`, being analyzed when it was linted in `fix` or `editor` mode. Rules reported problems on it that `one-shot` mode did not, and its imports counted as uses of other files' exports. A package whose own path has such a folder, such as a git worktree in a dot folder, now gets no reports in `fix` and `editor` mode either, as in `one-shot` mode. `defaultIgnoreOverrides` is the way to analyze it
- Fixed `import()` counting a module's type exports as used, though the namespace object it gives holds only values. `no-unused-exports` and `no-unused-package-exports` report an unused type that only an `import()` reaches, and `no-test-imports-in-prod` no longer reports an `import()` for a `_testOnly` export that is a type. A type counts as one when it is exported where it is declared or with `type`, and [Types and `import()`](https://nebrius.github.io/import-integrity-lint/rules/no-unused-exports/#types-and-import) lists the cases this gets wrong
- Fixed a name declared as both a value and a type, such as `export const User = z.object({})` beside `export type User = z.infer<typeof User>`, being recorded as only its last declaration. `no-test-only-imports` skipped the value as a type when the type came last
- Fixed the `no-unused-package-exports` message, which began "Export point export" where it means "Entry point export"
- Fixed four crashes:
  - A tsconfig whose `extends` chain is circular, which ended the lint run with "Maximum call stack size exceeded". It now warns, and the config's own `paths` apply
  - A file or folder named after an `Object.prototype` member, such as `constructor.ts`
  - In editor mode, a code file that had a syntax error when the plugin first read it, such as one with merge conflict markers, and was later changed on disk
  - In `fix` and `editor` mode, the plugin's rules running on a file that isn't JavaScript or TypeScript, such as a JSON file linted through another plugin
- Fixed file discovery slowing down with the number of `.gitignore` files in a package, a slowdown since 1.3.0
- Changed dependencies:
  - Raised the minimum version of `@typescript-eslint/utils` to 8.74.0, which depends on a `minimatch` without two known vulnerabilities: a denial of service through brace patterns, and an `escape()` whose output matched more or less than its input. `@typescript-eslint/typescript-estree` is no longer a direct dependency
  - Raised the minimum version of `ignore` to 7.0.17. Earlier 7.0 versions read some `.gitignore` lines differently, such as a line of only a tab or a `**/` line, which left every file in that folder out of the analysis
  - `typescript` is now a peer dependency, with the range typescript-eslint declares, `>=4.8.4 <6.1.0`, so the plugin uses the project's own TypeScript. It reads tsconfig files with TypeScript at runtime, and had it only through typescript-eslint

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
