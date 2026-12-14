import { join, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import { getAliasTarget, getWildcardAliasesContaining } from '../alias.js';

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

  // A wildcard result is remembered per table, so these pin what it is keyed
  // on: the specifier and the table, and never a fixed alias
  describe('a lookup repeated', () => {
    it.each([
      ['a match', '@/x', join(SRC, 'x')],
      ['no match', 'react', undefined],
    ])('gives the same answer for %s', (_case, specifier, target) => {
      const aliases = { fixedAliases: {}, wildcardAliases: { '@/': SRC } };
      expect(getAliasTarget(specifier, aliases)).toBe(target);
      expect(getAliasTarget(specifier, aliases)).toBe(target);
    });

    it("gives each table's own target", () => {
      const src = { fixedAliases: {}, wildcardAliases: { '@/': SRC } };
      const tests = { fixedAliases: {}, wildcardAliases: { '@/': TESTS } };
      expect(getAliasTarget('@/x', src)).toBe(join(SRC, 'x'));
      expect(getAliasTarget('@/x', tests)).toBe(join(TESTS, 'x'));
      expect(getAliasTarget('@/x', src)).toBe(join(SRC, 'x'));
    });

    it('still prefers a fixed alias that the first lookup did not have', () => {
      const wildcardAliases = { '@/': SRC };
      expect(getAliasTarget('@/x', { fixedAliases: {}, wildcardAliases })).toBe(
        join(SRC, 'x')
      );
      expect(
        getAliasTarget('@/x', {
          fixedAliases: { '@/x': join(ROOT, 'fixed.ts') },
          wildcardAliases,
        })
      ).toBe(join(ROOT, 'fixed.ts'));
      expect(getAliasTarget('@/x', { fixedAliases: {}, wildcardAliases })).toBe(
        join(SRC, 'x')
      );
    });
  });
});

describe('getWildcardAliasesContaining', () => {
  // Targets as settings store them: native, with a trailing separator for a
  // folder
  const SRC_DIR = join(ROOT, 'src') + sep;
  const COMPONENTS_DIR = join(ROOT, 'src', 'components') + sep;
  const BUTTON = join(ROOT, 'src', 'components', 'Button.ts');

  function getSymbols(path: string, wildcardAliases: Record<string, string>) {
    return getWildcardAliasesContaining(path, wildcardAliases).map(
      ({ symbol }) => symbol
    );
  }

  it.each([
    ['shorter first', { '@/': SRC_DIR, '@c/': COMPONENTS_DIR }],
    ['longer first', { '@c/': COMPONENTS_DIR, '@/': SRC_DIR }],
  ])(
    'puts the longest target first, declared %s',
    (_order, wildcardAliases: Record<string, string>) => {
      expect(getSymbols(BUTTON, wildcardAliases)).toEqual(['@c/', '@/']);
    }
  );

  it('keeps the declared order of aliases with the same target', () => {
    expect(getSymbols(BUTTON, { '~/': SRC_DIR, '@/': SRC_DIR })).toEqual([
      '~/',
      '@/',
    ]);
    expect(getSymbols(BUTTON, { '@/': SRC_DIR, '~/': SRC_DIR })).toEqual([
      '@/',
      '~/',
    ]);
  });

  it('leaves out a folder whose name only starts the same way', () => {
    expect(
      getSymbols(join(ROOT, 'src-extra', 'x.ts'), { '@/': SRC_DIR })
    ).toEqual([]);
  });

  it('orders a target that is not a folder by length among folders', () => {
    // `icons/*` to `src/i*` names `src/icons/x.ts` for `icons/cons/x.ts`
    const wildcardAliases = {
      '@/': SRC_DIR,
      'icons/': join(ROOT, 'src', 'i'),
      '@icons/': join(ROOT, 'src', 'icons') + sep,
    };
    expect(
      getSymbols(join(ROOT, 'src', 'icons', 'x.ts'), wildcardAliases)
    ).toEqual(['@icons/', 'icons/', '@/']);
  });

  it('returns nothing for a path under no target', () => {
    expect(getSymbols(join(ROOT, 'tests', 'x.ts'), { '@/': SRC_DIR })).toEqual(
      []
    );
  });

  it("gives each table's own answer for one path", () => {
    expect(getSymbols(BUTTON, { '@/': SRC_DIR })).toEqual(['@/']);
    expect(getSymbols(BUTTON, { '@c/': COMPONENTS_DIR })).toEqual(['@c/']);
    expect(getSymbols(BUTTON, { '@/': SRC_DIR })).toEqual(['@/']);
  });
});
