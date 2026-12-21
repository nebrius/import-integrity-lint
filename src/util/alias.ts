import { join, sep } from 'node:path';

import type {
  SubpathImport,
  SubpathImports,
  WildcardSubpathImport,
} from '../settings/package.js';
import type { ParsedPackageSettings } from '../settings/settings.js';

export type Aliases = Pick<
  ParsedPackageSettings,
  'fixedAliases' | 'wildcardAliases'
>;

// The wildcard target found for each specifier looked up, per wildcard table.
// The target depends only on the specifier and the table, never on the file
// that imports it, and a package has far fewer distinct specifiers than
// imports. Settings build a table once and never change it, so the table
// itself is the key, and each package's table has entries of its own.
const wildcardTargets = new WeakMap<
  Aliases['wildcardAliases'],
  Map<string, string | undefined>
>();

/**
 * The absolute path a specifier names through an alias, before any extension
 * is resolved, or `undefined` when no alias matches. Selection follows
 * TypeScript's `paths`: an exact alias first, else the wildcard alias with the
 * longest matching prefix. Declaration order is irrelevant, and a shorter
 * wildcard is never tried in place of the selected one.
 */
export function getAliasTarget(
  specifier: string,
  { fixedAliases, wildcardAliases }: Aliases
): string | undefined {
  // Settings store a fixed alias's target as written, and it resolves like any
  // other path, against the files analyzed now, so a target renamed or created
  // after settings were read is found. The own-property test keeps a bare
  // specifier such as `constructor` from matching `Object.prototype`.
  if (Object.hasOwn(fixedAliases, specifier)) {
    return fixedAliases[specifier];
  }

  let targets = wildcardTargets.get(wildcardAliases);
  if (targets === undefined) {
    targets = new Map();
    wildcardTargets.set(wildcardAliases, targets);
  }
  if (targets.has(specifier)) {
    return targets.get(specifier);
  }
  const target = getWildcardTarget(specifier, wildcardAliases);
  targets.set(specifier, target);
  return target;
}

function getWildcardTarget(
  specifier: string,
  wildcardAliases: Aliases['wildcardAliases']
): string | undefined {
  // Wildcard prefixes are the map's keys, so no two are equal and the longest
  // match is unique. The wildcard is a string substitution, so the alias's
  // target need not be a folder: `lib-*` to `src/lib-*` names `src/lib-foo` for
  // `lib-foo`.
  let bestPrefix: string | undefined;
  for (const prefix in wildcardAliases) {
    if (
      specifier.startsWith(prefix) &&
      (bestPrefix === undefined || prefix.length > bestPrefix.length)
    ) {
      bestPrefix = prefix;
    }
  }
  if (bestPrefix === undefined) {
    return undefined;
  }

  // tsc substitutes the `*` only with a non-empty match. A specifier that
  // leaves nothing for it, such as `@/` under `@/*`, keeps the literal `*` in
  // the target and names no file, and the alias still claims it.
  const rest = specifier.slice(bestPrefix.length);
  return join(wildcardAliases[bestPrefix] + (rest === '' ? '*' : rest));
}

// The wildcard entry each specifier looked up selects, and the target it
// gives, per `imports` table, kept for the same reason as `wildcardTargets`
const subpathImportTargets = new WeakMap<
  WildcardSubpathImport[],
  Map<string, SubpathImport | undefined>
>();

/**
 * The package.json `imports` entry a specifier selects, with the absolute path
 * it names before any extension is resolved, or `undefined` when no entry
 * matches. Selection follows Node.js: the entry whose key is the specifier,
 * else, among the wildcard entries whose key's text before and after the `*`
 * start and end the specifier with something left between them for the `*`,
 * the one with the longest text before the `*`, then the longest key. The
 * order package.json lists them in is irrelevant. The target has the text the
 * key's `*` matched in place of each `*` it holds. An entry with no target
 * still selects the specifier.
 */
export function getSubpathImport(
  specifier: string,
  { exact, wildcard }: SubpathImports
): SubpathImport | undefined {
  // Only the table's own keys count, as in getAliasTarget
  if (Object.hasOwn(exact, specifier)) {
    return exact[specifier];
  }

  let targets = subpathImportTargets.get(wildcard);
  if (targets === undefined) {
    targets = new Map();
    subpathImportTargets.set(wildcard, targets);
  }
  if (targets.has(specifier)) {
    return targets.get(specifier);
  }
  const entry = getWildcardSubpathImport(specifier, wildcard);
  const subpathImport =
    entry === undefined
      ? undefined
      : {
          // The matched text takes the place of each `*` in the target
          target:
            entry.target &&
            join(
              entry.target.join(
                specifier.slice(
                  entry.keyPrefix.length,
                  specifier.length - entry.keySuffix.length
                )
              )
            ),
          isConditional: entry.isConditional,
        };
  targets.set(specifier, subpathImport);
  return subpathImport;
}

function getWildcardSubpathImport(
  specifier: string,
  wildcard: WildcardSubpathImport[]
) {
  // No two keys are equal, and two keys with as long a text before the `*`
  // and as long a key that both match a specifier are equal, so the best
  // match is unique
  let best: WildcardSubpathImport | undefined;
  for (const entry of wildcard) {
    const { keyPrefix, keySuffix } = entry;
    if (
      specifier.length > keyPrefix.length + keySuffix.length &&
      specifier.startsWith(keyPrefix) &&
      specifier.endsWith(keySuffix) &&
      (best === undefined ||
        keyPrefix.length > best.keyPrefix.length ||
        (keyPrefix.length === best.keyPrefix.length &&
          keySuffix.length > best.keySuffix.length))
    ) {
      best = entry;
    }
  }
  return best;
}

type WildcardAlias = { symbol: string; path: string };

// The wildcard aliases arranged for finding the ones whose target contains a
// path. A target that ends in a separator names a folder, and a folder contains
// a path exactly when it is one of the path's own folders, so those are found
// by looking up each folder of the path. Any other target, such as `src/icon-`
// for `icon-*`, is tested against the path. Each list keeps the table's order.
type WildcardIndex = {
  byFolder: Map<string, WildcardAlias[]>;
  others: WildcardAlias[];
};

// Kept per table, for the same reason as `wildcardTargets` above
const wildcardIndexes = new WeakMap<
  Aliases['wildcardAliases'],
  WildcardIndex
>();

function getWildcardIndex(wildcardAliases: Aliases['wildcardAliases']) {
  let index = wildcardIndexes.get(wildcardAliases);
  if (index === undefined) {
    index = { byFolder: new Map(), others: [] };
    for (const [symbol, path] of Object.entries(wildcardAliases)) {
      if (path.endsWith(sep)) {
        const aliases = index.byFolder.get(path);
        if (aliases === undefined) {
          index.byFolder.set(path, [{ symbol, path }]);
        } else {
          aliases.push({ symbol, path });
        }
      } else {
        index.others.push({ symbol, path });
      }
    }
    wildcardIndexes.set(wildcardAliases, index);
  }
  return index;
}

/**
 * The wildcard aliases whose target contains an absolute path, the longest
 * (most specific) target first, and aliases with the same target in the order
 * the table declares them.
 */
export function getWildcardAliasesContaining(
  absolutePath: string,
  wildcardAliases: Aliases['wildcardAliases']
): WildcardAlias[] {
  const { byFolder, others } = getWildcardIndex(wildcardAliases);
  const containing = others.filter(({ path }) => absolutePath.startsWith(path));
  for (
    let end = absolutePath.indexOf(sep);
    end !== -1;
    end = absolutePath.indexOf(sep, end + 1)
  ) {
    const aliases = byFolder.get(absolutePath.slice(0, end + 1));
    if (aliases !== undefined) {
      containing.push(...aliases);
    }
  }

  // Two targets that contain one path and have the same length are the same
  // target, so the stable sort keeps the table's order among them
  return containing.sort((a, b) => b.path.length - a.path.length);
}
