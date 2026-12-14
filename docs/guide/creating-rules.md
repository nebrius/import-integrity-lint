---
title: Creating rules
description: Extend Import Integrity with custom rules.
outline: deep
---

# Creating new rules

Import Integrity is designed to be extended. For a complete example, check out the source code for the [no-unused-exports](https://github.com/nebrius/import-integrity-lint/blob/main/src/rules/no-unused-exports/rule.ts) lint rule for a relatively simple example, or the source code for the [no-cycle](https://github.com/nebrius/import-integrity-lint/blob/main/src/rules/no-cycle/rule.ts) rule for a more complex example. Import Integrity exports a few helper functions used to write rules.

## `getESMInfo(context)`

This is the most important of the five functions. If the file represented by the ESLint context has been analyzed by Import Integrity, an object with the following properties is returned, otherwise `undefined` is returned:

- `fileInfo`: analyzed ESM info for the current file
- `packageInfo`: analyzed ESM info for the current package
- `packageSettings`: the computed package settings, with defaults applied, used by Import Integrity for the current file

In monorepos, `packageSettings` may come from a package-local Import Integrity config file while repo-level settings such as `mode` still come from the root ESLint or Oxlint config.

See the TypeScript types for full details, which are reasonably well commented.

Each ESM entry includes up to three AST node ranges. A range is the start and end string indices of the node in the original source code. Report at the range your problem is about:

- `statementNodeRange`, on every entry, covers the whole statement. Use it for a problem with the statement's own form, such as an `export *` with no name in an entry point.
- `moduleSpecifierNodeRange`, on every import and re-export, covers the module specifier as written, quotes and any query hint included (`'./bar?raw'`). For `import()` it covers the expression passed in, even when that isn't a string. Use it for a problem with the module a statement names, such as a package that isn't listed in `package.json`.
- `symbolNodeRange` covers the names an entry writes: `foo` in `import { foo } from './bar'`, both names in `foo as baz`, `foo` in `export const foo = 1`, and `default` in `export default 1`. Use it for a problem with one name. A side effect import, `import()` and an `export *` with no name write no name, so they don't have it, and the types say so.

An import or re-export statement that names several things, such as `import { a, b } from './bar'`, has an entry for each name, and every one of them has the same statement and module specifier ranges. A rule that reports a problem with the module once per entry reports the same thing once per name, unless it reports through [`createReporter`](#createreportercontext).

See [`createReporter`](#createreportercontext) and [`getLocFromRange`](#getlocfromrangecontext-range) for more information on using ranges to report errors.

When creating a rule, you shouldn't traverse the AST yourself, since the AST has already been traversed for you. Each `context` callback should look something like this:

```js
create(context) {
  const esmInfo = getESMInfo(context);
  if (!esmInfo) {
    return {};
  }

  const { fileInfo } = esmInfo;
  // fileType indicates if this is a JS parseable file, or something else such as a JSON, PNG, etc
  if (fileInfo.fileType !== 'code') {
    return {};
  }

  // Do checks here

  // Always return an empty object
  return {};
}
```

Note that an empty object is returned, indicating we don't want to traverse the AST.

## `createReporter(context)`

`createReporter` returns a `report` function that takes a range in place of a location, and drops a report with the same range, message and data as one it has already made. Create one in your rule's `create` function, and report through it:

```js
create(context) {
  const report = createReporter(context);
  // ...
  for (const importEntry of fileInfo.singleImports) {
    if (isProblem(importEntry)) {
      report({
        range: importEntry.moduleSpecifierNodeRange,
        messageId: 'someMessageId',
      });
    }
  }
}
```

It takes the same `messageId`, `data` and `fix` as `context.report`. A rule about the module a statement names needs it to report a statement once: `import { a, b } from './bar'` has an entry for each name, and both find the same problem at the same module specifier. Reports that differ in any way are all kept, so a problem with each of two names is reported twice, once at each name.

## `getLocFromRange(context, range)`

As we read in the [`getESMInfo`](#getesminfocontext) section, Import Integrity provides AST ranges for reporting errors. `context.report` however doesn't accept ranges directly, so we need to convert it first, which `createReporter` does for you. `getLocFromRange` is a small wrapper around ESLint's built-in utilities for converting ranges to locations, which `context.report` _can_ accept. Reporting an error using this function looks like this:

```js
context.report({
  messageId: 'someMessageId',
  loc: getLocFromRange(context, someImportEntry.symbolNodeRange),
});
```

## `registerUpdateListener(listener)`

Some rules may compute their own derived information that is also performance sensitive, such as the `no-cycle` rule. In these cases, you can rely on `registerUpdateListener` to be notified any time Import Integrity refreshes the cache for a package. The callback receives the affected `packageRootDir`.

## `isNonTestFile(filePath)`

A helper function to determine whether or not a given file path should be treated as a non-test file. It uses the default test-file patterns (`.test.`, `__test__`, and `__tests__`) plus any additional entries from `packageSettings.testFilePatterns`.

Example:

```js
if (isNonTestFile(context.filename)) {
  // production-only logic
}
```
