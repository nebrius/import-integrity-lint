import { readFileSync, statSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';

import ts from 'typescript';

import {
  resolveModulePathOnDisk,
  toAbsoluteAliasTarget,
  toDotRelativePath,
} from '../util/files.js';
import { warn } from '../util/logging.js';
import type { PackageSettings } from './user.js';

type TypeScriptSettings = Pick<PackageSettings, 'alias'> & {
  rootDir?: string;
  outDir?: string;
};

// Where tsc reads the source of a compiled file, each folder in the form
// package.json uses, relative to the config's folder
export type TypeScriptMapping = {
  rootDir: string;
  outDir: string;
};

type ExtendedTypeScriptSettings = Pick<PackageSettings, 'alias'> & {
  mapping: TypeScriptMapping | undefined;
};

export function getTypeScriptSettings(
  packageRootDir: string
): ExtendedTypeScriptSettings {
  // Read in the file. Note: we don't support the full breadth of tsconfigs,
  // notably we don't support multiple nested configs and only look at the
  // config found in the eslint config file's directory
  const configPath = ts.findConfigFile(
    packageRootDir,
    ts.sys.fileExists.bind(ts.sys),
    'tsconfig.json'
  );
  // Since we've got a tsconfig.json file for this repo, it's not actually
  // possible to test this code path
  /* istanbul ignore if */
  if (!configPath) {
    return {
      mapping: undefined,
    };
  }

  const { alias, rootDir, outDir } = parseTsConfig(configPath);

  if (rootDir && outDir) {
    return {
      alias,
      mapping: {
        rootDir,
        outDir,
      },
    };
  } else {
    return {
      alias,
      mapping: undefined,
    };
  }
}

// Make an absolute path from the parsed config relative to the config's folder,
// in the form package.json exports use: starting with ./ or ../ and with /
// separators on every platform, since the mapping compares the two
function normalizePath(
  path: string | undefined,
  configPath: string
): string | undefined {
  if (!path) {
    return undefined;
  }
  return toDotRelativePath(relative(dirname(configPath), path));
}

// Whether a tsconfig `paths` entry names anything on disk yet. It only decides
// whether to warn: the alias is kept either way, and the resolver turns it into
// a file at each resolution.
//
// - A wildcard entry ends in `*` (the caller drops any other) and is a string
//   substitution, so the text before the `*` need not be a folder: both
//   `src/*` and `src/icon-*` name something when `src/` exists.
// - Any other entry names a module the same way an import does (see
//   `resolveModulePathOnDisk`).
function tsConfigPathEntryExists(absolutePathEntry: string) {
  if (absolutePathEntry.endsWith('*')) {
    const prefix = absolutePathEntry.slice(0, -1);
    const folder = prefix.endsWith(sep) ? prefix : dirname(prefix);
    return statSync(folder, { throwIfNoEntry: false })?.isDirectory() ?? false;
  }
  return resolveModulePathOnDisk(absolutePathEntry) !== undefined;
}

// What the parser reports about a config's `extends` chain, by diagnostic code.
// Every other diagnostic is ignored, including "no inputs found" (18003),
// which the host below causes on purpose by listing no source files.
const EXTENDS_NOT_FOUND_CODES = new Set([
  // A package name, or a relative path written without `.json`
  6053,
  // A relative path written with `.json`
  5083,
  // A chain that leads back to a config already in it
  18000,
]);
// A JSON syntax error in a config the chain extends. The parser still returns
// the rest of the chain's settings, so without a warning it would be silent.
function isSyntaxErrorCode(code: number) {
  return code >= 1000 && code < 2000;
}

// Read the config's own settings and those it inherits through `extends`, the
// way tsc does, so a child's `paths` replace its base's, an inherited `baseUrl`
// applies, `extends` may be an array, and `${configDir}` is substituted. Only
// TypeScript's config parser is used here, never its module resolver.
function parseTsConfig(configPath: string): TypeScriptSettings {
  const config = ts.readConfigFile(configPath, (file) =>
    readFileSync(file, 'utf-8')
  );

  // Handle errors in reading the file
  if (config.error) {
    // Technically there could be multiple errors in a chain, but we pretend as
    // if there's only one, since users will have other, more detailed errors in
    // their editor
    const errorText =
      typeof config.error.messageText === 'string'
        ? config.error.messageText
        : config.error.messageText.messageText;
    warn(
      `Could not load TypeScript config from ${configPath}, skipping settings analysis:\n  ${errorText}`
    );
    return {};
  }

  // I'm pretty sure this is impossible since we already checked error above,
  // and the TS types for config are just too loose, but check just in case
  /* istanbul ignore if */
  if (!config.config) {
    warn(
      `Could not load TypeScript config from ${configPath}, skipping settings analysis:\n  empty config`
    );
    return {};
  }

  // The host reads config files and lists no source files, so following the
  // chain scans nothing. Paths in the result are absolute.
  const { options, errors } = ts.parseJsonConfigFileContent(
    config.config,
    {
      useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
      fileExists: ts.sys.fileExists.bind(ts.sys),
      readFile: ts.sys.readFile.bind(ts.sys),
      readDirectory: () => [],
    },
    dirname(configPath),
    undefined,
    configPath
  );
  // A config with several syntax errors is reported once, for its first
  const filesWithSyntaxErrors = new Set<string>();
  for (const { code, file, messageText } of errors) {
    const errorText = ts.flattenDiagnosticMessageText(messageText, ' ');
    if (EXTENDS_NOT_FOUND_CODES.has(code)) {
      warn(
        `Could not follow tsconfig extends in ${configPath}, its own settings still apply:\n  ${errorText}`
      );
    } else if (isSyntaxErrorCode(code)) {
      const fileName = file?.fileName ?? configPath;
      if (!filesWithSyntaxErrors.has(fileName)) {
        filesWithSyntaxErrors.add(fileName);
        warn(
          `TypeScript config ${fileName} has a syntax error, so settings read from it may be incomplete:\n  ${errorText}`
        );
      }
    }
  }

  // tsc resolves `paths` against `baseUrl` when one is set anywhere in the
  // chain, and otherwise against the folder of the config that declared
  // `paths`. The parser records that folder as `pathsBasePath`, which is not
  // in TypeScript's public types. `baseUrl` is deprecated as of TypeScript 6,
  // and tsc still applies it in configs that set it.
  const pathsBaseDir =
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    options.baseUrl ??
    (typeof options.pathsBasePath === 'string'
      ? options.pathsBasePath
      : dirname(configPath));

  const parsedPaths: Record<string, string> = {};
  for (const [symbol, path] of Object.entries(options.paths ?? {})) {
    if (path.length !== 1) {
      warn(
        `import-integrity only supports tsconfig.compilerOptions.paths entries with exactly one path. ${symbol} in ${configPath} will be ignored.`
      );
      continue;
    }
    // An alias substitutes a wildcard only at the end, and on both sides or on
    // neither. tsc accepts other shapes, which the alias settings would reject
    // as a configuration error, so they are dropped here instead.
    const [target] = path;
    if (
      (symbol.includes('*') && !symbol.endsWith('*')) ||
      (target.includes('*') && !target.endsWith('*')) ||
      symbol.endsWith('*') !== target.endsWith('*')
    ) {
      warn(
        `import-integrity only supports tsconfig.compilerOptions.paths entries whose key and path both end with "*", or neither contains one. ${symbol} in ${configPath} will be ignored.`
      );
      continue;
    }

    // tsc keeps an entry whose target doesn't exist, and imports through it
    // name no file, so the alias is kept too. It still claims its specifiers,
    // and a target created later, such as generated code, is found. An alias
    // into a folder that is never analyzed, such as dist or node_modules, is
    // kept for the same reason, and imports through it name no file. One
    // outside the package is dropped later, with aliases from every other
    // source (see settings.ts).
    const absolutePathEntry = toAbsoluteAliasTarget(pathsBaseDir, target);
    if (!tsConfigPathEntryExists(absolutePathEntry)) {
      warn(
        `tsconfig path "${target}" for alias "${symbol}" in ${configPath} does not exist (resolved as "${absolutePathEntry}"), so imports through the alias name no file until it does`
      );
    }

    parsedPaths[symbol] = absolutePathEntry;
  }

  return {
    alias: parsedPaths,
    rootDir: normalizePath(options.rootDir, configPath),
    outDir: normalizePath(options.outDir, configPath),
  };
}
