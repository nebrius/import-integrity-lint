import { builtinModules } from 'node:module';
import { extname, join, sep } from 'node:path';

import type { BaseModuleSpecifierQuery } from '../types/base.js';

const JAVASCRIPT_EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs'];
const CODE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  ...JAVASCRIPT_EXTENSIONS,
];

export function isCodeFile(filePath: string) {
  return CODE_EXTENSIONS.includes(extname(filePath));
}

export function isJavaScriptFile(filePath: string) {
  return JAVASCRIPT_EXTENSIONS.includes(extname(filePath));
}

const DECLARATION_EXTENSIONS = ['.d.ts', '.d.mts', '.d.cts'];

export function isDeclarationFile(filePath: string) {
  return DECLARATION_EXTENSIONS.some((extension) =>
    filePath.endsWith(extension)
  );
}

// What a name written with a code or declaration extension can refer to, in
// the order they are tried. `./foo.js` usually names the output of `foo.ts`, so
// the TypeScript source comes first, ahead of the written file itself. A name
// only ever reaches files of its own module format: `.js` and `.jsx` follow the
// package's `type`, `.mjs` is always ESM, and `.cjs` always CommonJS. The
// declaration comes last and only stands in when no implementation exists.
//
// As in tsc, a TypeScript extension has the same candidates as its JavaScript
// counterpart, and so does a declaration extension, which names the module it
// describes: `./foo.ts` and `./foo.d.ts` reach `foo.ts` as `./foo.js` does.
const JS_CANDIDATES = ['.ts', '.tsx', '.js', '.jsx', '.d.ts'];
const JSX_CANDIDATES = ['.tsx', '.ts', '.jsx', '.js', '.d.ts'];
const MJS_CANDIDATES = ['.mts', '.mjs', '.d.mts'];
const CJS_CANDIDATES = ['.cts', '.cjs', '.d.cts'];
const SUBSTITUTE_EXTENSIONS: Partial<Record<string, string[]>> = {
  '.js': JS_CANDIDATES,
  '.ts': JS_CANDIDATES,
  '.d.ts': JS_CANDIDATES,
  '.jsx': JSX_CANDIDATES,
  '.tsx': JSX_CANDIDATES,
  '.mjs': MJS_CANDIDATES,
  '.mts': MJS_CANDIDATES,
  '.d.mts': MJS_CANDIDATES,
  '.cjs': CJS_CANDIDATES,
  '.cts': CJS_CANDIDATES,
  '.d.cts': CJS_CANDIDATES,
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
 * The filenames a name written with a code or declaration extension can refer
 * to, in the order they are tried, e.g. `foo.mjs`, `foo.mts` and `foo.d.mts`
 * each give `foo.mts`, `foo.mjs`, `foo.d.mts`. Returns `undefined` for a name
 * with any other extension, or none.
 */
function getSubstituteCandidates(name: string): string[] | undefined {
  // `extname` reads only the last part of `foo.d.ts`, so a declaration
  // extension is recognized first
  const extension =
    DECLARATION_EXTENSIONS.find((declaration) => name.endsWith(declaration)) ??
    extname(name);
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
 * - SUBSTITUTE: a name written with a code or declaration extension may name
 *   another file of its module format, so try its candidates, e.g. `foo.ts`
 *   then `foo.tsx` and so on for `foo.js`, `foo.ts` or `foo.d.ts`.
 * - EXACT: any other name is first tried as written.
 * - IMPLICIT: either way, then try the whole name with each extension, so
 *   `foo` names `foo.ts` and `foo.js` can still name `foo.js.ts`.
 * - INDEX: last, the path as a folder, which names its index file.
 *
 * A path that ends in a separator can only name a folder, so it skips straight
 * to INDEX, as in tsc.
 */
export function findModuleFile(
  path: string,
  hasFile: (candidate: string) => boolean
): string | undefined {
  const file = path.endsWith(sep)
    ? undefined
    : (findWrittenModuleFile(path, hasFile) ??
      getImplicitCandidates(path).find(hasFile));
  return file ?? getImplicitCandidates(join(path, 'index')).find(hasFile);
}

/**
 * The file a path names as written, given a test for whether a file exists:
 * the SUBSTITUTE and EXACT states of `findModuleFile`, with no extension or
 * index file added. TypeScript reads a package.json `imports` target this
 * way, and so does Node.js, which runs the `.js` file a `.ts` one compiles to.
 */
export function findWrittenModuleFile(
  path: string,
  hasFile: (candidate: string) => boolean
): string | undefined {
  return path.endsWith(sep)
    ? undefined
    : (getSubstituteCandidates(path) ?? [path]).find(hasFile);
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

/**
 * The JavaScript implementations a declaration file can describe, the reverse
 * of `getDeclarationPathFor`, e.g. `foo.js` and `foo.jsx` for `foo.d.ts`, or
 * `foo.mjs` for `foo.d.mts`. Any other file describes none.
 */
export function getImplementationPathsFor(declarationPath: string): string[] {
  const implementationPaths: string[] = [];
  for (const [implementationExtension, declarationExtension] of Object.entries(
    DECLARATION_EXTENSION_BY_IMPLEMENTATION
  )) {
    if (
      declarationExtension !== undefined &&
      declarationPath.endsWith(declarationExtension)
    ) {
      implementationPaths.push(
        declarationPath.slice(0, -declarationExtension.length) +
          implementationExtension
      );
    }
  }
  return implementationPaths;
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

/**
 * Whether a module specifier is read as a path relative to the file that
 * imports it: `.` or `..`, alone or followed by a separator, as TypeScript
 * reads it. Such a specifier never goes through an alias, so an alias whose
 * key is one is ignored. Any other specifier that starts with a dot, such as
 * `.storybook/x`, is a name like any other.
 */
export function isRelativeSpecifier(moduleSpecifier: string) {
  return /^\.\.?(?:$|[\\/])/.test(moduleSpecifier);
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
