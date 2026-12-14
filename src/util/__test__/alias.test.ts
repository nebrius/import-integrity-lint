import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { getAliasTarget } from '../alias.js';

const ROOT = join('/', 'project');
const SRC = join(ROOT, 'src') + '/';
const TESTS = join(ROOT, 'tests', 'e2e') + '/';

describe('getAliasTarget', () => {
  it('prefers an exact alias to a wildcard alias that also matches', () => {
    expect(
      getAliasTarget('@/x', {
        fixedAliases: { '@/x': join(ROOT, 'fixed.ts') },
        wildcardAliases: { '@/': SRC },
      })
    ).toBe(join(ROOT, 'fixed.ts'));
  });

  it.each([
    ['shorter first', { '@/': SRC, '@/tests/': TESTS }],
    ['longer first', { '@/tests/': TESTS, '@/': SRC }],
  ])(
    'takes the longest wildcard prefix, %s',
    (_order, wildcardAliases: Record<string, string>) => {
      expect(
        getAliasTarget('@/tests/setup', { fixedAliases: {}, wildcardAliases })
      ).toBe(join(TESTS, 'setup'));
    }
  );

  it('compares prefixes as text, so `@` is shorter than `@/`', () => {
    const wildcardAliases = { '@': join(ROOT, 'at') + '/', '@/': SRC };
    expect(getAliasTarget('@/x', { fixedAliases: {}, wildcardAliases })).toBe(
      join(SRC, 'x')
    );
    expect(getAliasTarget('@x', { fixedAliases: {}, wildcardAliases })).toBe(
      join(ROOT, 'at', 'x')
    );
  });

  it('substitutes the rest of the specifier as text', () => {
    expect(
      getAliasTarget('icons/home', {
        fixedAliases: {},
        wildcardAliases: { 'icons/': join(SRC, 'icon-') },
      })
    ).toBe(join(SRC, 'icon-home'));
  });

  // As in tsc, which substitutes the `*` only with a non-empty match
  it('names a literal `*` when nothing is left for the wildcard', () => {
    expect(
      getAliasTarget('@/', { fixedAliases: {}, wildcardAliases: { '@/': SRC } })
    ).toBe(join(SRC, '*'));
  });

  it('returns undefined when no alias matches', () => {
    expect(
      getAliasTarget('react', {
        fixedAliases: { '@a': join(SRC, 'a.ts') },
        wildcardAliases: { '@/': SRC },
      })
    ).toBeUndefined();
  });

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'matches no alias for %s, a name on Object.prototype',
    (specifier) => {
      expect(
        getAliasTarget(specifier, {
          fixedAliases: { '@a': join(SRC, 'a.ts') },
          wildcardAliases: {},
        })
      ).toBeUndefined();
    }
  );
});
