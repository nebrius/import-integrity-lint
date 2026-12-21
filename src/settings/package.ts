import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';

import {
  getRelativePathFromRoot,
  isPathWithinDir,
  toAbsoluteAliasTarget,
  toDotRelativePath,
} from '../util/files.js';
import { warn } from '../util/logging.js';
import type { TypeScriptMapping } from './typescript.js';

type PackageJsonValue =
  | string
  | number
  | boolean
  | null
  | PackageJsonValue[]
  | { [key: string]: PackageJsonValue };

type PackageJson = {
  name?: string;
  exports?: PackageJsonValue;
  imports?: PackageJsonValue;
  main?: string;
};

/**
 * The entries of package.json `imports`, as the plugin reads them. An entry
 * the plugin follows has a target made absolute the way a tsconfig `paths`
 * target is. One it doesn't follow, such as a `null` that blocks the names it
 * matches, has none, and still claims those names, as in Node.js.
 */
export type SubpathImports = {
  // Each entry whose key has no `*`, by its key
  exact: Record<string, SubpathImport>;

  // Each entry whose key has one `*`, in the order package.json lists them
  wildcard: WildcardSubpathImport[];
};

export type SubpathImport = {
  target: string | undefined;

  // Whether the target holds conditions, in which case it may name a
  // different module for each tool
  isConditional: boolean;
};

export type WildcardSubpathImport = {
  // The key's text before and after its `*`
  keyPrefix: string;
  keySuffix: string;

  // The target split at each `*`, the first part made absolute. A name the
  // key matches names the parts joined by the text the key's `*` matched, as
  // in Node.js, so a target with no `*` names one file for every name.
  target: string[] | undefined;

  isConditional: boolean;
};

type PackageJsonSettings = {
  packageName: string | undefined;

  // This is a normalized form of package.json "exports", each subpath with the
  // one target `readPackageTarget` reads for it
  exports: Record<string, string> | undefined;

  subpathImports: SubpathImports;
};

// The conditions a conditional target is read by, in this order, whatever
// order the target lists them in. These are the conditions Node.js defines, in
// the precedence documented at
// https://nodejs.org/api/packages.html#conditional-exports. Other conditions,
// such as "browser", are never read. "types" is last. It isn't part of the
// Node.js spec, and is sometimes the only condition of a type-only package
// whose exports we still want to analyze for use.
const CONDITION_PRECEDENCE = [
  'node-addons',
  'node',
  'import',
  'require',
  'module-sync',
  'default',
  'types',
];

/**
 * A target in package.json `exports` or `imports`, read for the one module the
 * plugin links it to.
 */
type PackageTarget = {
  // The target's path or package name, or `null` for a target that blocks the
  // names it matches, as Node.js reads `null`
  target: string | null;

  // Whether the target holds conditions at any depth, in which case it may
  // name a different module for each tool
  isConditional: boolean;
};

/**
 * The target a package.json `exports` or `imports` value gives: a string, a
 * conditions object read by `CONDITION_PRECEDENCE`, nested ones included, or
 * an array, whose first entry that gives a path or name counts, as Node.js
 * reads it.
 * `undefined` when nothing in it gives one, such as conditions none of which
 * are known.
 */
function readPackageTarget(value: PackageJsonValue): PackageTarget | undefined {
  const target = selectTarget(value);
  return target === undefined
    ? undefined
    : { target, isConditional: hasConditions(value) };
}

function selectTarget(value: PackageJsonValue): string | null | undefined {
  if (typeof value === 'string' || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    // Node.js reads an array as its first entry that gives a path or name.
    // Entries that give `null` are passed over, and give the array's result
    // only when no later entry gives one, as does an empty array.
    let hasNull = value.length === 0;
    for (const entry of value) {
      const target = selectTarget(entry);
      if (target === null) {
        hasNull = true;
      } else if (target !== undefined) {
        return target;
      }
    }
    return hasNull ? null : undefined;
  }
  if (typeof value === 'object') {
    for (const condition of CONDITION_PRECEDENCE) {
      if (Object.hasOwn(value, condition)) {
        const target = selectTarget(value[condition]);
        if (target !== undefined) {
          return target;
        }
      }
    }
  }
  return undefined;
}

function hasConditions(value: PackageJsonValue): boolean {
  return Array.isArray(value)
    ? value.some(hasConditions)
    : typeof value === 'object' && value !== null;
}

// The value of each subpath in `exports`. An object whose keys all start with
// `.` lists subpaths. Any other value, a string, an array or an object of
// conditions, is the target of `.`. Node.js rejects an object that mixes the
// two, so it gives no subpaths.
function getExportsBySubpath(
  exports: PackageJsonValue,
  packageJsonPath: string
): Record<string, PackageJsonValue> {
  if (
    typeof exports !== 'object' ||
    exports === null ||
    Array.isArray(exports)
  ) {
    return { '.': exports };
  }
  const keys = Object.keys(exports);
  const subpathCount = keys.filter((key) => key.startsWith('.')).length;
  if (subpathCount === keys.length) {
    return exports;
  }
  if (subpathCount === 0) {
    return { '.': exports };
  }
  warn(
    `"exports" in ${packageJsonPath} mixes subpaths and conditions, which Node.js rejects, so no entry points are read from it`
  );
  return {};
}

/**
 * A path in the form package.json uses, with the tsconfig's `outDir` swapped
 * for its `rootDir`, the way tsc reads a target in `exports` or `imports` that
 * names a compiled file, or `undefined` for a path outside `outDir`. The rest
 * of the path is kept as written.
 */
export function mapOutDirToRootDir(
  path: string,
  mapping: TypeScriptMapping | undefined
) {
  if (!mapping || !isPathWithinDir(mapping.outDir, path, '/')) {
    return undefined;
  }
  // Joined, not concatenated, so that a rootDir of `./` (the config's own
  // folder) gives `./src/index.js` and not `.//src/index.js`. Both sides use
  // `/`, as package.json does.
  return toDotRelativePath(
    posix.join(mapping.rootDir, getRelativePathFromRoot(mapping.outDir, path))
  );
}

// Each entry of package.json `imports`, with its target read for the plugin
function getSubpathImports({
  imports,
  packageRootDir,
  packageJsonPath,
  mapping,
}: {
  imports: PackageJsonValue | undefined;
  packageRootDir: string;
  packageJsonPath: string;
  mapping: TypeScriptMapping | undefined;
}): SubpathImports {
  const subpathImports: SubpathImports = { exact: {}, wildcard: [] };
  if (
    typeof imports !== 'object' ||
    imports === null ||
    Array.isArray(imports)
  ) {
    return subpathImports;
  }
  for (const [key, value] of Object.entries(imports)) {
    // Node.js reads `imports` only for a name that starts with `#`
    if (!key.startsWith('#')) {
      continue;
    }
    const keyStarCount = countStars(key);
    if (keyStarCount > 1) {
      warn(
        `Import "${key}" in ${packageJsonPath} has more than one "*" in its key, which Node.js never matches, so it is ignored`
      );
      continue;
    }
    const { target, isConditional } = getSubpathImportTarget({
      key,
      value,
      packageRootDir,
      packageJsonPath,
      mapping,
    });
    if (keyStarCount === 0) {
      // Node.js reads the target of a key with no `*` as written, a `*` in it
      // included
      subpathImports.exact[key] = {
        target:
          target === undefined
            ? undefined
            : toAbsoluteAliasTarget(packageRootDir, target),
        isConditional,
      };
    } else {
      const star = key.indexOf('*');
      subpathImports.wildcard.push({
        keyPrefix: key.slice(0, star),
        keySuffix: key.slice(star + 1),
        target:
          target === undefined
            ? undefined
            : splitTargetAtStars(packageRootDir, target),
        isConditional,
      });
    }
  }
  return subpathImports;
}

function countStars(text: string) {
  return text.split('*').length - 1;
}

// A wildcard entry's target split at each `*`, where Node.js puts the text the
// key's `*` matched, in no place, one or several. The first part is made
// absolute after the split, so a `*` in the package's own folder is never
// taken for one.
function splitTargetAtStars(packageRootDir: string, target: string) {
  const [first, ...rest] = target.split('*');
  return [toAbsoluteAliasTarget(packageRootDir, first), ...rest];
}

// An `imports` entry's target as written, with a compiled file's path swapped
// for its source's, or `undefined` for an entry the plugin doesn't follow.
// Each entry that isn't followed gets a warning, apart from a `null`, which
// blocks its names on purpose.
function getSubpathImportTarget({
  key,
  value,
  packageRootDir,
  packageJsonPath,
  mapping,
}: {
  key: string;
  value: PackageJsonValue;
  packageRootDir: string;
  packageJsonPath: string;
  mapping: TypeScriptMapping | undefined;
}): SubpathImport {
  const notFollowed = (reason: string): SubpathImport => {
    warn(
      `Import "${key}" in ${packageJsonPath} ${reason}. The plugin doesn't follow it, so imports through it name no file.`
    );
    return { target: undefined, isConditional: false };
  };

  const packageTarget = readPackageTarget(value);
  if (packageTarget === undefined) {
    return notFollowed(
      `has no target for a known Node.js condition (got ${JSON.stringify(value)})`
    );
  }
  const { target, isConditional } = packageTarget;
  if (target === null) {
    return { target: undefined, isConditional };
  }
  // Node.js reads any other target as the name of a package, such as
  // `some-package`, or rejects it, such as `../x.js` or `node:crypto`
  if (!target.startsWith('./')) {
    return notFollowed(
      `has the target "${target}", which doesn't start with "./"`
    );
  }
  // A target under outDir names a compiled file, whose source tsc reads
  // through rootDir. The swap runs on the whole target, before a wildcard is
  // split at its `*`, since the text before the `*` may be the whole outDir.
  const sourceTarget = mapOutDirToRootDir(target, mapping) ?? target;
  if (
    !isPathWithinDir(
      packageRootDir,
      toAbsoluteAliasTarget(packageRootDir, sourceTarget)
    )
  ) {
    return notFollowed(
      `has the target "${target}", which is outside the package`
    );
  }
  return { target: sourceTarget, isConditional };
}

export function getPackageJsonSettings(
  packageRootDir: string,
  mapping?: TypeScriptMapping
): PackageJsonSettings {
  const packageJsonPath = `${packageRootDir}/package.json`;
  if (existsSync(packageJsonPath)) {
    const packageJson = JSON.parse(
      readFileSync(packageJsonPath, 'utf-8')
    ) as PackageJson;
    let parsedExports: Record<string, string> | undefined;
    if (packageJson.exports) {
      parsedExports = {};
      for (const [key, value] of Object.entries(
        getExportsBySubpath(packageJson.exports, packageJsonPath)
      )) {
        const packageTarget = readPackageTarget(value);
        if (packageTarget === undefined) {
          warn(
            `Could not identify a valid target for export "${key}" in ${packageJsonPath}. Got ${JSON.stringify(value)}, but expected a path, or conditions that include a known Node.js condition`
          );
        }
        // A `null` target blocks the subpaths it matches, and gives no entry
        // point. The block isn't kept, so a subpath it blocks under a wildcard
        // entry point still counts as one.
        else if (packageTarget.target !== null) {
          parsedExports[key] = packageTarget.target;
        }
      }
    }

    // Fall back to "main" if no exports are defined for the root subpath
    if (packageJson.main) {
      // unlike "exports", "main" is not required to start with `./`
      if (!packageJson.main.startsWith('./')) {
        packageJson.main = `./${packageJson.main}`;
      }
      parsedExports = {
        // We set the main entry first so that packages.exports takes precedence
        // if it also defines a "." entry
        '.': packageJson.main,
        ...parsedExports,
      };
    }

    return {
      packageName: packageJson.name,
      exports: parsedExports,
      subpathImports: getSubpathImports({
        imports: packageJson.imports,
        packageRootDir,
        packageJsonPath,
        mapping,
      }),
    };
  }
  return {
    packageName: undefined,
    exports: undefined,
    subpathImports: { exact: {}, wildcard: [] },
  };
}
