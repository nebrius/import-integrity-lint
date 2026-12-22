import { join, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import type {
  SubpathImports,
  WildcardSubpathImport,
} from '../../settings/package.js';
import {
  getAliasTarget,
  getSubpathImport,
  getWildcardAliasesContaining,
} from '../alias.js';

const ROOT = join('/', 'project');
const SRC = join(ROOT, 'src') + '/';
const TESTS = join(ROOT, 'tests', 'e2e') + '/';

// A wildcard `imports` entry as settings store one: the key and the absolute
// target, each split at its `*`
function wildcard(
  key: string,
  target: string | null,
  isConditional = false
): WildcardSubpathImport {
  const [keyPrefix, keySuffix] = key.split('*');
  return {
    keyPrefix,
    keySuffix,
    target: target === null ? undefined : splitTarget(target),
    isConditional,
  };
}

function splitTarget(target: string) {
  const [first, ...rest] = target.split('*');
  return [join(ROOT, first), ...rest];
}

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
    return getWildcardAliasesContaining(path, {
      wildcardAliases,
      subpathImports: { exact: {}, wildcard: [] },
    }).map(({ keyPrefix }) => keyPrefix);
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

  it('leaves out a target that is not a folder when the path does not start with it', () => {
    expect(
      getSymbols(join(ROOT, 'src', 'other', 'x.ts'), {
        'icons/': join(ROOT, 'src', 'i'),
      })
    ).toEqual([]);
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

  describe('with package.json `imports`', () => {
    function getKeys(
      path: string,
      wildcardAliases: Record<string, string>,
      subpathImportWildcards: WildcardSubpathImport[]
    ) {
      return getWildcardAliasesContaining(path, {
        wildcardAliases,
        subpathImports: { exact: {}, wildcard: subpathImportWildcards },
      }).map(({ keyPrefix, keySuffix }) => `${keyPrefix}*${keySuffix}`);
    }

    it('splits the key and the target at the `*`', () => {
      expect(
        getWildcardAliasesContaining(join(ROOT, 'src', 'u', 'b.ts'), {
          wildcardAliases: {},
          subpathImports: {
            exact: {},
            wildcard: [wildcard('#u/*.js', 'src/u/*.js')],
          },
        })
      ).toEqual([
        {
          keyPrefix: '#u/',
          keySuffix: '.js',
          path: join(ROOT, 'src', 'u') + sep,
          pathSuffix: '.js',
          isSubpathImport: true,
        },
      ]);
    });

    it('puts the longest target first, and `paths` before `imports`', () => {
      expect(
        getKeys(BUTTON, { '@/': SRC_DIR }, [
          wildcard('#/*', 'src/*'),
          wildcard('#c/*', 'src/components/*'),
        ])
      ).toEqual(['#c/*', '@/*', '#/*']);
    });

    it('leaves out an entry that a specifier is never written through', () => {
      // Conditions, no target, and a target without exactly one `*`
      expect(
        getKeys(BUTTON, {}, [
          wildcard('#a/*', 'src/*', true),
          wildcard('#b/*', null),
          wildcard('#c/*', 'src/*/*.ts'),
          wildcard('#d/*', 'src/components/Button.ts'),
        ])
      ).toEqual([]);
    });
  });
});

describe('getSubpathImport', () => {
  function getTarget(specifier: string, subpathImports: SubpathImports) {
    return getSubpathImport(specifier, subpathImports)?.target;
  }

  it('reads the text after the `*` on both sides', () => {
    const subpathImports = {
      exact: {},
      wildcard: [
        wildcard('#u/*', 'src/u/*.js'),
        wildcard('#i/*.js', 'src/i/*.js'),
      ],
    };
    expect(getTarget('#u/b', subpathImports)).toBe(join(ROOT, 'src/u/b.js'));
    expect(getTarget('#u/b.js', subpathImports)).toBe(
      join(ROOT, 'src/u/b.js.js')
    );
    expect(getTarget('#i/c.js', subpathImports)).toBe(join(ROOT, 'src/i/c.js'));
    expect(getSubpathImport('#i/c', subpathImports)).toBeUndefined();
  });

  it('puts the matched text in place of each `*` in the target', () => {
    const subpathImports = {
      exact: {},
      wildcard: [
        wildcard('#star/*', 'src/star/*/*.js'),
        wildcard('#half/*', 'src/half.js'),
      ],
    };
    expect(getTarget('#star/q', subpathImports)).toBe(
      join(ROOT, 'src/star/q/q.js')
    );
    expect(getTarget('#half/a', subpathImports)).toBe(
      join(ROOT, 'src/half.js')
    );
    expect(getTarget('#half/b/c', subpathImports)).toBe(
      join(ROOT, 'src/half.js')
    );
  });

  it('keeps two keys that share the text before the `*`', () => {
    const subpathImports = {
      exact: {},
      wildcard: [
        wildcard('#i/*.js', 'src/js/*.js'),
        wildcard('#i/*.css', 'src/css/*.css'),
      ],
    };
    expect(getTarget('#i/a.js', subpathImports)).toBe(
      join(ROOT, 'src/js/a.js')
    );
    expect(getTarget('#i/a.css', subpathImports)).toBe(
      join(ROOT, 'src/css/a.css')
    );
  });

  it.each([
    ['in the order listed', ['#a/*', '#a/*.js', '#a/b/*']],
    ['in the reverse order', ['#a/b/*', '#a/*.js', '#a/*']],
  ])(
    'picks the longest text before the `*`, then the longest key, %s',
    (_order, keys) => {
      const targets: Record<string, string> = {
        '#a/*': 'short/*',
        '#a/*.js': 'long/*.js',
        '#a/b/*': 'deep/*',
      };
      const subpathImports = {
        exact: {},
        wildcard: keys.map((key) => wildcard(key, targets[key])),
      };
      expect(getTarget('#a/x', subpathImports)).toBe(join(ROOT, 'short/x'));
      expect(getTarget('#a/x.js', subpathImports)).toBe(
        join(ROOT, 'long/x.js')
      );
      expect(getTarget('#a/b/x.js', subpathImports)).toBe(
        join(ROOT, 'deep/x.js')
      );
    }
  );

  it('leaves nothing to the `*` unmatched', () => {
    const subpathImports = {
      exact: {},
      wildcard: [wildcard('#lib/*', 'src/lib/*')],
    };
    expect(getSubpathImport('#lib/', subpathImports)).toBeUndefined();
    expect(getTarget('#lib/x/', subpathImports)).toBe(
      join(ROOT, 'src/lib/x') + sep
    );
  });

  it('lets an entry with no target claim the names it matches', () => {
    // A `null` under a broader pattern blocks the names it matches
    const subpathImports = {
      exact: {},
      wildcard: [
        wildcard('#internal/*', 'src/internal/*'),
        wildcard('#internal/private/*', null),
      ],
    };
    expect(getSubpathImport('#internal/private/x.js', subpathImports)).toEqual({
      target: undefined,
      isConditional: false,
    });
    expect(getTarget('#internal/x.js', subpathImports)).toBe(
      join(ROOT, 'src/internal/x.js')
    );
  });

  it('prefers an exact entry, even one with no target, to a wildcard', () => {
    // As settings store `"#dep": "some-package"` beside `"#*": "./src/*"`
    const subpathImports = {
      exact: { '#dep': { target: undefined, isConditional: false } },
      wildcard: [wildcard('#*', 'src/*')],
    };
    expect(getSubpathImport('#dep', subpathImports)).toEqual({
      target: undefined,
      isConditional: false,
    });
    expect(getTarget('#other', subpathImports)).toBe(join(ROOT, 'src/other'));
  });

  it('carries whether the entry holds conditions', () => {
    const subpathImports = {
      exact: {
        '#c': { target: join(ROOT, 'src/c.js'), isConditional: true },
      },
      wildcard: [wildcard('#w/*', 'src/w/*', true)],
    };
    expect(getSubpathImport('#c', subpathImports)?.isConditional).toBe(true);
    expect(getSubpathImport('#w/x', subpathImports)?.isConditional).toBe(true);
  });

  it('matches only names the table lists, not members of Object.prototype', () => {
    expect(
      getSubpathImport('constructor', { exact: {}, wildcard: [] })
    ).toBeUndefined();
  });
});
