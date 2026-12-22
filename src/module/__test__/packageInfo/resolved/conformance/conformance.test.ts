import { join, relative } from 'node:path';

import { beforeAll, describe, expect, it, vi } from 'vitest';

import { getAllPackageSettings } from '../../../../../settings/settings.js';
import { computeBaseInfo } from '../../../../computeBaseInfo.js';
import {
  computeResolvedInfo,
  resolveModuleSpecifier,
} from '../../../../computeResolvedInfo.js';

// What Node.js 26.13.1, TypeScript 6.0.3 and Vite 8.4.1 resolve each
// specifier to through package.json `imports`, and what the plugin gives. The
// fixture packages are in `project`, `node_modules/some-dep` aside, which the
// tools found and the plugin never reads.
//
// - Node.js adds no extension, so its column holds the path it computes,
//   marked `(missing)` when no file is there, or the error it throws.
// - TypeScript's column holds what both `bundler` and `nodenext` give, which
//   agree on every row, and `-` where it resolves nothing.
// - Vite's column holds the client and SSR environments' answer, split where
//   they differ, and `-` where it resolves nothing. Vite read the tsconfig
//   `paths` through `resolve.tsconfigPaths`.
//
// The plugin's precedence is TypeScript's: a `paths` entry that reaches a
// file wins, and one that reaches none gives way to `imports`. So is its
// reading of a target under `outDir`. A conditional target gives the one the
// plugin's precedence of conditions picks. Where the tools differ only in how
// loosely they read a path, the plugin reads it as Vite does. Each row where
// the plugin differs from TypeScript says why.

const PROJECT_DIR = join(import.meta.dirname, 'project');

// Why the plugin's answer differs from TypeScript's
const FOLDER = 'A folder reaches its index file, as in Vite';
const EXTENSION = 'An extension is added through a wildcard, as in Vite';
const ANY_FILE =
  'A file that is not code is reached, as in Vite, where TypeScript reaches only a module it has types for';
const PACKAGE_TARGET =
  'A target that names a package, or a module of the runtime, is not followed';
const NESTED = "Only the package's own package.json is read";

type Row = {
  package: string;
  from: string;
  specifier: string;
  node: string;
  typeScript: string;
  vite: string | { client: string; ssr: string };
  plugin: string;
  differsFromTypeScript?: string;
};

const ROWS: Row[] = [
  // basic/src/routes/page.ts
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#exact',
    node: 'src/exact.js (missing)',
    typeScript: 'src/exact.ts',
    vite: 'src/exact.ts',
    plugin: 'src/exact.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#exact-ts',
    node: 'src/exact.ts',
    typeScript: 'src/exact.ts',
    vite: 'src/exact.ts',
    plugin: 'src/exact.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#arr',
    node: 'src/exact.js (missing)',
    typeScript: 'src/exact.ts',
    vite: 'src/exact.ts',
    plugin: 'src/exact.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#folder',
    node: 'src/lib (folder)',
    typeScript: '-',
    vite: 'src/lib/index.ts',
    plugin: 'src/lib/index.ts',
    differsFromTypeScript: FOLDER,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#folder-slash',
    node: 'src/lib/ (folder)',
    typeScript: '-',
    vite: 'src/lib/index.ts',
    plugin: 'src/lib/index.ts',
    differsFromTypeScript: FOLDER,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#idx',
    node: 'src/lib/index.js (missing)',
    typeScript: 'src/lib/index.ts',
    vite: 'src/lib/index.ts',
    plugin: 'src/lib/index.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/a',
    node: 'src/lib/a (missing)',
    typeScript: '-',
    vite: 'src/lib/a.ts',
    plugin: 'src/lib/a.ts',
    differsFromTypeScript: EXTENSION,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/a.js',
    node: 'src/lib/a.js (missing)',
    typeScript: 'src/lib/a.ts',
    vite: 'src/lib/a.ts',
    plugin: 'src/lib/a.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/a.ts',
    node: 'src/lib/a.ts',
    typeScript: 'src/lib/a.ts',
    vite: 'src/lib/a.ts',
    plugin: 'src/lib/a.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/sub',
    node: 'src/lib/sub (folder)',
    typeScript: '-',
    vite: 'src/lib/sub/index.ts',
    plugin: 'src/lib/sub/index.ts',
    differsFromTypeScript: FOLDER,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/sub/',
    node: 'ERR_INVALID_MODULE_SPECIFIER',
    typeScript: '-',
    vite: 'src/lib/sub/index.ts',
    plugin: 'src/lib/sub/index.ts',
    differsFromTypeScript: FOLDER,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/sub/index.js',
    node: 'src/lib/sub/index.js (missing)',
    typeScript: 'src/lib/sub/index.ts',
    vite: 'src/lib/sub/index.ts',
    plugin: 'src/lib/sub/index.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/',
    node: 'ERR_INVALID_MODULE_SPECIFIER',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#lib/missing.js',
    node: 'src/lib/missing.js (missing)',
    typeScript: '-',
    vite: '-',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#u/b',
    node: 'src/u/b.js (missing)',
    typeScript: 'src/u/b.ts',
    vite: 'src/u/b.ts',
    plugin: 'src/u/b.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#u/b.js',
    node: 'src/u/b.js.js (missing)',
    typeScript: '-',
    vite: '-',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#i/c',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#i/c.js',
    node: 'src/i/c.js (missing)',
    typeScript: 'src/i/c.ts',
    vite: 'src/i/c.ts',
    plugin: 'src/i/c.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#i/d.json',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#i/s.css',
    node: 'src/i/s.css',
    typeScript: '-',
    vite: 'src/i/s.css',
    plugin: 'src/i/s.css',
    differsFromTypeScript: ANY_FILE,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#a/x',
    node: 'src/a/x (missing)',
    typeScript: '-',
    vite: 'src/a/x.ts',
    plugin: 'src/a/x.ts',
    differsFromTypeScript: EXTENSION,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#a/x.js',
    node: 'src/a2/x.js (missing)',
    typeScript: '-',
    vite: '-',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#a/y.js',
    node: 'src/a2/y.js (missing)',
    typeScript: 'src/a2/y.ts',
    vite: 'src/a2/y.ts',
    plugin: 'src/a2/y.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#internal/pub.js',
    node: 'src/internal/pub.js (missing)',
    typeScript: 'src/internal/pub.ts',
    vite: 'src/internal/pub.ts',
    plugin: 'src/internal/pub.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#internal/private/x.js',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#c',
    node: 'src/c-default.js (missing)',
    typeScript: 'src/c-default.ts',
    vite: { client: 'src/c-browser.ts', ssr: 'src/c-default.ts' },
    plugin: 'src/c-default.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#cn',
    node: 'src/cn.js (missing)',
    typeScript: 'src/cn.ts',
    vite: 'src/cn.ts',
    plugin: 'src/cn.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#dep',
    node: 'node_modules/some-dep/index.js',
    typeScript: 'node_modules/some-dep/index.js',
    vite: 'node_modules/some-dep/index.js',
    plugin: 'unresolved',
    differsFromTypeScript: PACKAGE_TARGET,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#dep/sub.js',
    node: 'node_modules/some-dep/sub.js',
    typeScript: 'node_modules/some-dep/sub.js',
    vite: 'node_modules/some-dep/sub.js',
    plugin: 'unresolved',
    differsFromTypeScript: PACKAGE_TARGET,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#cdep',
    node: 'ERR_INVALID_PACKAGE_TARGET',
    typeScript: 'src/crypto.ts',
    vite: { client: 'src/crypto.ts', ssr: 'node:crypto (external)' },
    plugin: 'unresolved',
    differsFromTypeScript: PACKAGE_TARGET,
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#/x.js',
    node: 'src/x.js (missing)',
    typeScript: 'src/x.ts',
    vite: 'src/x.ts',
    plugin: 'src/x.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#two/a/b',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: '-',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#star/q',
    node: 'src/star/q/q.js (missing)',
    typeScript: 'src/star/q/q.ts',
    vite: 'src/star/q/q.ts',
    plugin: 'src/star/q/q.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#half/z',
    node: 'src/half.js (missing)',
    typeScript: 'src/half.ts',
    vite: 'src/half.ts',
    plugin: 'src/half.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#half2',
    node: 'src/*.js (missing)',
    typeScript: '-',
    vite: '-',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#out/lib/a.js',
    node: 'dist/lib/a.js (missing)',
    typeScript: 'src/lib/a.ts',
    vite: '-',
    plugin: 'src/lib/a.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#outlib/a.js',
    node: 'dist/lib/a.js (missing)',
    typeScript: 'src/lib/a.ts',
    vite: '-',
    plugin: 'src/lib/a.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#outx',
    node: 'dist/x.js (missing)',
    typeScript: 'src/x.ts',
    vite: '-',
    plugin: 'src/x.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#outd',
    node: 'dist/x.d.ts (missing)',
    typeScript: 'src/x.ts',
    vite: '-',
    plugin: 'src/x.ts',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#up',
    node: 'ERR_INVALID_PACKAGE_TARGET',
    typeScript: '-',
    vite: '-',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#em/',
    node: 'ERR_INVALID_MODULE_SPECIFIER',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#missing',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  {
    package: 'basic',
    from: 'src/routes/page.ts',
    specifier: '#',
    node: 'ERR_INVALID_MODULE_SPECIFIER',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  // paths/src/routes/page.ts
  {
    package: 'paths',
    from: 'src/routes/page.ts',
    specifier: '#lib/x.js',
    node: 'src/lib/x.js (missing)',
    typeScript: 'src/lib/x.ts',
    vite: 'src/lib/x.ts',
    plugin: 'src/lib/x.ts',
  },
  {
    package: 'paths',
    from: 'src/routes/page.ts',
    specifier: '#shared/y.js',
    node: 'src/shared-imports/y.js (missing)',
    typeScript: 'src/shared-paths/y.ts',
    vite: 'src/shared-imports/y.ts',
    plugin: 'src/shared-paths/y.ts',
  },
  {
    package: 'paths',
    from: 'src/routes/page.ts',
    specifier: '#shared/z.js',
    node: 'src/shared-imports/z.js (missing)',
    typeScript: 'src/shared-imports/z.ts',
    vite: 'src/shared-imports/z.ts',
    plugin: 'src/shared-imports/z.ts',
  },
  {
    package: 'paths',
    from: 'src/routes/page.ts',
    specifier: '#both',
    node: 'src/both-imports.js (missing)',
    typeScript: 'src/both-paths.ts',
    vite: 'src/both-imports.ts',
    plugin: 'src/both-paths.ts',
  },
  {
    package: 'paths',
    from: 'src/routes/page.ts',
    specifier: '#weird.js',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: 'src/#weird.ts',
    vite: 'missing specifier',
    plugin: 'src/#weird.ts',
  },
  {
    package: 'paths',
    from: 'src/routes/page.ts',
    specifier: '#nope.js',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: 'missing specifier',
    plugin: 'unresolved',
  },
  // nested/src/a.ts
  {
    package: 'nested',
    from: 'src/a.ts',
    specifier: '#lib/x.js',
    node: 'src/lib/x.js (missing)',
    typeScript: 'src/lib/x.ts',
    vite: 'src/lib/x.ts',
    plugin: 'src/lib/x.ts',
  },
  // nested/scripts/a.ts
  {
    package: 'nested',
    from: 'scripts/a.ts',
    specifier: '#lib/x.js',
    node: 'ERR_PACKAGE_IMPORT_NOT_DEFINED',
    typeScript: '-',
    vite: '-',
    plugin: 'unresolved',
  },
  // nested/tools/a.ts
  {
    package: 'nested',
    from: 'tools/a.ts',
    specifier: '#lib/x.js',
    node: 'tools/tlib/x.js (missing)',
    typeScript: 'tools/tlib/x.ts',
    vite: 'tools/tlib/x.ts',
    plugin: 'unresolved',
    differsFromTypeScript: NESTED,
  },
];

// Each package's resolution inputs, read the way the plugin reads them
const packageInfos = new Map<string, ReturnType<typeof computeResolvedInfo>>();

beforeAll(() => {
  // Settings warn about the entries they don't follow, which the settings
  // tests check
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const name of new Set(ROWS.map((row) => row.package))) {
    const packageRootDir = join(PROJECT_DIR, name);
    const { packageSettings } = getAllPackageSettings({
      filename: join(packageRootDir, 'package.json'),
      settings: { 'import-integrity': { mode: 'one-shot', packageRootDir } },
    });
    if (!packageSettings) {
      throw new Error(`No settings for ${packageRootDir}`);
    }
    packageInfos.set(
      name,
      computeResolvedInfo(
        computeBaseInfo({
          ...packageSettings,
          getEntryPointSpecifier: () => undefined,
          isExternallyImportedCheck: () => false,
        })
      )
    );
  }
  // Only this spy, since restoring every mock would also undo the setup's
  // shim that turns an exit into a throw
  warnSpy.mockRestore();
});

function resolve({ package: name, from, specifier }: Row) {
  const packageInfo = packageInfos.get(name);
  if (!packageInfo) {
    throw new Error(`No package info for ${name}`);
  }
  const packageRootDir = join(PROJECT_DIR, name);
  const resolved = resolveModuleSpecifier(
    packageInfo,
    join(packageRootDir, from),
    specifier
  );
  if (resolved.resolvedModuleType === 'thirdParty') {
    return 'third party';
  }
  if (resolved.resolvedModuleType === 'builtin') {
    return `builtin from ${resolved.builtinProvider}`;
  }
  return resolved.resolvedModulePath === undefined
    ? 'unresolved'
    : relative(packageRootDir, resolved.resolvedModulePath);
}

describe('package.json imports, beside Node.js, TypeScript and Vite', () => {
  it.each(ROWS)('$package/$from: $specifier is $plugin', (row) => {
    expect(resolve(row)).toBe(row.plugin);

    // A difference from TypeScript is one the row explains
    const typeScript = row.typeScript === '-' ? 'unresolved' : row.typeScript;
    expect(row.plugin === typeScript).toBe(
      row.differsFromTypeScript === undefined
    );
  });
});
