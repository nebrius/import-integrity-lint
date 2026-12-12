import { builtinModules } from 'node:module';
import { extname, join } from 'node:path';

import type { BaseModuleSpecifierQuery } from '../types/base.js';

const CODE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
];

export function isCodeFile(filePath: string) {
  return CODE_EXTENSIONS.includes(extname(filePath));
}

const DECLARATION_EXTENSIONS = ['.d.ts', '.d.mts', '.d.cts'];

export function isDeclarationFile(filePath: string) {
  return DECLARATION_EXTENSIONS.some((extension) =>
    filePath.endsWith(extension)
  );
}

// What a name written with a JavaScript extension can refer to, in the order
// they are tried. `./foo.js` usually names the output of `foo.ts`, so the
// TypeScript source comes first, ahead of the written file itself. A name only
// ever reaches files of its own module format: `.js` and `.jsx` follow the
// package's `type`, `.mjs` is always ESM, and `.cjs` always CommonJS. The
// declaration comes last and only stands in when no implementation exists.
const SUBSTITUTE_EXTENSIONS: Partial<Record<string, string[]>> = {
  '.js': ['.ts', '.tsx', '.js', '.jsx', '.d.ts'],
  '.jsx': ['.tsx', '.ts', '.jsx', '.js', '.d.ts'],
  '.mjs': ['.mts', '.mjs', '.d.mts'],
  '.cjs': ['.cts', '.cjs', '.d.cts'],
};

// What a name with no extension can refer to, in the order they are tried:
// TypeScript's candidates first, with the declaration after the JavaScript
// files it may describe, then the code extensions some bundler or runtime
// also tries (`.mts` and `.mjs` in Vite and Deno, `.cjs` in Parcel). Last are
// the non-code extensions some tool tries without them being written: `.json`
// everywhere, `.css` in esbuild, `.wasm` in webpack, and `.node` in Node's
// `require`. A name never reaches any other file that merely shares its stem,
// such as `logo.svg` for `./logo`.
const IMPLICIT_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.d.ts',
  '.mts',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.wasm',
  '.node',
];

/**
 * The filenames a name written with a JavaScript extension can refer to, in
 * the order they are tried, e.g. `foo.mjs` gives `foo.mts`, `foo.mjs`,
 * `foo.d.mts`. Returns `undefined` for a name with any other extension.
 */
function getSubstituteCandidates(name: string): string[] | undefined {
  const extension = extname(name);
  const candidateExtensions = SUBSTITUTE_EXTENSIONS[extension];
  if (!candidateExtensions) {
    return undefined;
  }
  const stem = name.slice(0, -extension.length);
  return candidateExtensions.map((candidate) => stem + candidate);
}

/**
 * The filenames a name with no extension can refer to, in the order they are
 * tried, e.g. `foo` gives `foo.ts`, `foo.tsx`, and so on
 */
function getImplicitCandidates(stem: string): string[] {
  return IMPLICIT_EXTENSIONS.map((extension) => stem + extension);
}

/**
 * The file a path names, given a test for whether a file exists. Every
 * resolver here walks these states, in order:
 *
 * - SUBSTITUTE: a name written with a JavaScript extension may name the output
 *   of a TypeScript file, so try its candidates, e.g. `foo.ts` then `foo.tsx`
 *   and so on for `foo.js`.
 * - EXACT: any other name is first tried as written.
 * - IMPLICIT: either way, then try the whole name with each extension, so
 *   `foo` names `foo.ts` and `foo.js` can still name `foo.js.ts`.
 * - INDEX: last, the path as a folder, which names its index file.
 *
 * `namesFolder` skips straight to INDEX, for a specifier that can only name a
 * folder, such as one ending in `/`.
 */
export function findModuleFile(
  path: string,
  hasFile: (candidate: string) => boolean,
  namesFolder = false
): string | undefined {
  const file = namesFolder
    ? undefined
    : ((getSubstituteCandidates(path) ?? [path]).find(hasFile) ??
      getImplicitCandidates(path).find(hasFile));
  return file ?? getImplicitCandidates(join(path, 'index')).find(hasFile);
}

const DECLARATION_EXTENSION_BY_IMPLEMENTATION: Partial<Record<string, string>> =
  {
    '.js': '.d.ts',
    '.jsx': '.d.ts',
    '.mjs': '.d.mts',
    '.cjs': '.d.cts',
  };

/**
 * The declaration file that describes a JavaScript implementation, e.g.
 * `foo.d.ts` for `foo.js` or `foo.d.mts` for `foo.mjs`. A TypeScript file
 * carries its own types, so it has none, and neither does a declaration.
 */
export function getDeclarationPathFor(
  implementationPath: string
): string | undefined {
  const extension = extname(implementationPath);
  const declarationExtension =
    DECLARATION_EXTENSION_BY_IMPLEMENTATION[extension];
  if (!declarationExtension) {
    return undefined;
  }
  return implementationPath.slice(0, -extension.length) + declarationExtension;
}

// Node's own modules. Names starting with `_` are internal to Node and not
// meant to be imported. Some newer modules are listed only with their `node:`
// prefix (`node:sea`, `node:test`).
const NODE_BUILTIN_MODULES = new Set(
  builtinModules.filter((name) => !name.startsWith('_'))
);

/**
 * Whether a module specifier names one of Node's own modules: one Node lists,
 * or any `node:` specifier, which also covers a module newer than the Node.js
 * running the linter.
 */
export function isNodeBuiltinSpecifier(moduleSpecifier: string) {
  return (
    NODE_BUILTIN_MODULES.has(moduleSpecifier) ||
    moduleSpecifier.startsWith('node:')
  );
}

/**
 * Whether a module specifier starts with a prefix such as `node:`, `bun:`,
 * `astro:` or `virtual:`, the way runtimes and bundler plugins name the
 * modules they provide. No package name can contain a colon. One letter is
 * not a prefix, so a Windows drive letter isn't one, and nothing before the
 * colon may be a `.` or `/`, so `./a:b` and `some-pkg/sub:x` have none. A
 * URL's scheme is a prefix too.
 */
export function hasSpecifierPrefix(moduleSpecifier: string) {
  return /^[a-z][a-z0-9+-]+:/i.test(moduleSpecifier);
}

const URL_SCHEMES = ['http:', 'https:', 'file:', 'data:'];

/**
 * Whether a module specifier is a URL that a runtime loads by its address:
 * `http:`, `https:`, `file:` or `data:`. No package.json lists one, and its
 * query is part of the address.
 */
export function isUrlSpecifier(moduleSpecifier: string) {
  return URL_SCHEMES.some((scheme) => moduleSpecifier.startsWith(scheme));
}

/**
 * A module specifier as written, split the way phase 1 records it: the part
 * that names a module, and a query hint such as Vite's `?raw`, which names
 * nothing. The hint keeps its `?` and is absent when there is none. A URL is
 * kept whole, since its query is part of the address.
 */
export function splitSpecifierQuery(
  moduleSpecifierAsWritten: string
): { moduleSpecifier: string } & BaseModuleSpecifierQuery {
  const queryStart = moduleSpecifierAsWritten.indexOf('?');
  if (queryStart === -1 || isUrlSpecifier(moduleSpecifierAsWritten)) {
    return { moduleSpecifier: moduleSpecifierAsWritten };
  }
  return {
    moduleSpecifier: moduleSpecifierAsWritten.slice(0, queryStart),
    moduleSpecifierQuery: moduleSpecifierAsWritten.slice(queryStart),
  };
}

export function getTextForRange(fileContents: string, range: [number, number]) {
  return fileContents.substring(range[0], range[1]);
}

// Escape a string so it matches itself literally when used in a RegExp source
export function escapeRegExp(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
