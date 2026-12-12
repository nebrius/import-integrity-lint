import { join } from 'node:path';

import type { ParsedPackageSettings } from '../settings/settings.js';

export type Aliases = Pick<
  ParsedPackageSettings,
  'fixedAliases' | 'wildcardAliases'
>;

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
