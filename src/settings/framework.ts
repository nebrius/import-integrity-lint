// This function attempts to detect common frameworks that need an externally

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { getDependenciesFromPackageJson } from '../util/files.js';
import { debug } from '../util/logging.js';

function addExtensions(mappings: [string, string[]][]) {
  return mappings.flatMap(([file, extensions]) => {
    return extensions.map((ext) => file + '.' + ext);
  });
}

const CONFIG_EXTENSIONS = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'];
const REACT_EXTENSIONS = ['js', 'jsx', 'ts', 'tsx'];

const NEXT_JS_APP_ROUTER_EXTERNALLY_IMPORTED_FILES = addExtensions([
  // App router special files (UI)
  ['/app/**/page', REACT_EXTENSIONS],
  ['/app/**/layout', REACT_EXTENSIONS],
  ['/app/**/template', REACT_EXTENSIONS],
  ['/app/**/loading', REACT_EXTENSIONS],
  ['/app/**/error', REACT_EXTENSIONS],
  ['/app/**/global-error', REACT_EXTENSIONS],
  ['/app/**/not-found', REACT_EXTENSIONS],
  ['/app/global-not-found', REACT_EXTENSIONS],
  ['/app/**/forbidden', REACT_EXTENSIONS],
  ['/app/**/unauthorized', REACT_EXTENSIONS],
  ['/app/**/default', REACT_EXTENSIONS],
  // Route handlers
  ['/app/**/route', REACT_EXTENSIONS],
  // App router metadata files (dynamic variants)
  ['/app/**/icon', REACT_EXTENSIONS],
  ['/app/**/apple-icon', REACT_EXTENSIONS],
  ['/app/**/opengraph-image', REACT_EXTENSIONS],
  ['/app/**/twitter-image', REACT_EXTENSIONS],
  ['/app/**/sitemap', REACT_EXTENSIONS],
  ['/app/**/robots', REACT_EXTENSIONS],
  ['/app/**/manifest', REACT_EXTENSIONS],
  // Top-level entry points. Next looks for these at either the project
  // root or under src/, which the caller handles via the src/ prefix.
  // proxy is the Next 16+ rename of middleware; both names are kept so
  // pre- and post-16 projects are both covered.
  ['/middleware', REACT_EXTENSIONS],
  ['/proxy', REACT_EXTENSIONS],
  ['/instrumentation', REACT_EXTENSIONS],
  ['/instrumentation-client', REACT_EXTENSIONS],
  // Required by @next/mdx with the App Router; lives at project root or under src/.
  ['/mdx-components', REACT_EXTENSIONS],
]);

const NEXT_JS_PAGES_ROUTER_EXTERNALLY_IMPORTED_FILES = addExtensions([
  // Pages router
  ['/pages/**/*', REACT_EXTENSIONS],
  // Top-level entry points. Next looks for these at either the project
  // root or under src/, which the caller handles via the src/ prefix.
  // proxy is the Next 16+ rename of middleware; both names are kept so
  // pre- and post-16 projects are both covered.
  ['/middleware', REACT_EXTENSIONS],
  ['/proxy', REACT_EXTENSIONS],
  ['/instrumentation', REACT_EXTENSIONS],
  ['/instrumentation-client', REACT_EXTENSIONS],
]);

// SvelteKit's `moduleExtensions` default
const SVELTEKIT_EXTENSIONS = ['js', 'ts'];

// The files SvelteKit reads at its default places, in SvelteKit 2 and 3: the
// route files by their names anywhere under src/routes, and each of the
// others as a file, or as a folder's index file. Folders moved in SvelteKit's
// config aren't followed.
const SVELTEKIT_EXTERNALLY_IMPORTED_FILES = addExtensions([
  ['/src/routes/**/+page', SVELTEKIT_EXTENSIONS],
  ['/src/routes/**/+page.server', SVELTEKIT_EXTENSIONS],
  ['/src/routes/**/+layout', SVELTEKIT_EXTENSIONS],
  ['/src/routes/**/+layout.server', SVELTEKIT_EXTENSIONS],
  ['/src/routes/**/+server', SVELTEKIT_EXTENSIONS],
  ...[
    '/src/hooks',
    '/src/hooks.client',
    '/src/hooks.server',
    '/src/params',
    '/src/service-worker',
    '/src/instrumentation.server',
    '/src/env',
  ].flatMap((entry): [string, string[]][] => [
    [entry, SVELTEKIT_EXTENSIONS],
    [`${entry}/index`, SVELTEKIT_EXTENSIONS],
  ]),
]);

// SvelteKit 3 reads one params entry, `src/params` as a file or a folder's
// index file, which the list above has. SvelteKit 2 reads each param matcher
// from a file of its own in `src/params`, whose name is letters, digits and
// `_`, passes over a matcher's test there (`slug.test.ts`), and refuses to
// build with any other name. So without SvelteKit 3's entry, each file in
// `src/params` with one dot in its name is a matcher. Each externally
// imported files entry is read as a .gitignore of its own, so these lines are
// one entry, which lets the `!` lines leave out a name with more dots. Whether
// SvelteKit 3's entry exists is read with the settings, and the pattern
// matches a matcher added later.
const SVELTEKIT_2_PARAM_MATCHERS = addExtensions([
  ['/src/params/*', SVELTEKIT_EXTENSIONS],
  ['!/src/params/*.*', SVELTEKIT_EXTENSIONS],
]).join('\n');

function hasSvelteKit3ParamsEntry(packageRootDir: string) {
  return addExtensions([
    ['params', SVELTEKIT_EXTENSIONS],
    ['params/index', SVELTEKIT_EXTENSIONS],
  ]).some((entry) => existsSync(join(packageRootDir, 'src', entry)));
}

type Framework = {
  name: string;
  isUsedBy(packageRootDir: string): boolean;
  getExternallyImportedFiles(packageRootDir: string): string[];
};

const NEXT_JS_CONFIG_FILES = addExtensions([
  ['next.config', CONFIG_EXTENSIONS],
]);

const FRAMEWORKS: Framework[] = [
  {
    name: 'Next.js',
    isUsedBy(packageRootDir) {
      const directoryFiles = readdirSync(packageRootDir);
      return NEXT_JS_CONFIG_FILES.some((configFile) =>
        directoryFiles.includes(configFile)
      );
    },
    getExternallyImportedFiles(packageRootDir) {
      // Detect Next's "src layout" specifically by the presence of src/app or
      // src/pages, mirroring Next.js's own loader. A bare src/ folder used for
      // unrelated source files should not trigger src-dir prefixing.
      const hasRootApp = existsSync(join(packageRootDir, 'app'));
      const hasSrcApp = existsSync(join(packageRootDir, 'src', 'app'));
      const hasSrcPages = existsSync(join(packageRootDir, 'src', 'pages'));
      const files =
        hasRootApp || hasSrcApp
          ? NEXT_JS_APP_ROUTER_EXTERNALLY_IMPORTED_FILES
          : NEXT_JS_PAGES_ROUTER_EXTERNALLY_IMPORTED_FILES;
      const prefix = hasSrcApp || hasSrcPages ? '/src' : '';
      return files.map((f) => prefix + f);
    },
  },
  {
    // No config file marks a SvelteKit project: SvelteKit 3 has none, and a
    // Svelte project without SvelteKit has one. SvelteKit's adapters and
    // libraries list the package too, and have no routes.
    name: 'SvelteKit',
    isUsedBy(packageRootDir) {
      return (
        getDependenciesFromPackageJson(
          join(packageRootDir, 'package.json')
        ).includes('@sveltejs/kit') &&
        existsSync(join(packageRootDir, 'src', 'routes'))
      );
    },
    getExternallyImportedFiles(packageRootDir) {
      return hasSvelteKit3ParamsEntry(packageRootDir)
        ? SVELTEKIT_EXTERNALLY_IMPORTED_FILES
        : [...SVELTEKIT_EXTERNALLY_IMPORTED_FILES, SVELTEKIT_2_PARAM_MATCHERS];
    },
  },
];

// Attempts to detect common frameworks that need an externally
// imported files entry, and supplies them
export function getInferredFrameworkImportedFiles(packageRootDir: string) {
  const framework = FRAMEWORKS.find((candidate) =>
    candidate.isUsedBy(packageRootDir)
  );
  if (framework === undefined) {
    return undefined;
  }
  debug(`Applying ${framework.name} externally imported files`);
  return framework.getExternallyImportedFiles(packageRootDir);
}
