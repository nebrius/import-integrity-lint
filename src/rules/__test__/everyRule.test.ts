import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';
import { expect, it } from 'vitest';

// The plugin's own entry point, whose rules and configs this checks
// eslint-disable-next-line import-integrity/no-entry-point-imports
import plugin from '../../plugin.js';

// A package with one source file, src/a.ts
const PACKAGE_DIR = join(import.meta.dirname, 'project', 'everyRule');

function getSettings(mode: 'fix' | 'one-shot') {
  return { 'import-integrity': { packageRootDir: PACKAGE_DIR, mode } };
}

// The options a rule needs to run at all
const OPTIONS: Partial<Record<string, unknown[]>> = {
  'no-restricted-imports': [
    {
      rules: [{ type: 'third-party', moduleSpecifier: 'node:fs', allowed: [] }],
    },
  ],
};

const ruleTester = new RuleTester();

// Every rule does nothing on a file it has no information about: one the
// package's ignores leave out, one outside the package, one that isn't code,
// and, in one-shot mode, one that wasn't on disk when the package was read
for (const [name, rule] of Object.entries(plugin.rules)) {
  const options = OPTIONS[name] ?? [];
  const code = `import { readFileSync } from 'node:fs';\nexport const b = readFileSync;\n`;
  // Each rule's type names its own options and messages, so the types `run`
  // checks a case against are given as the widest ones
  ruleTester.run<string, readonly unknown[]>(name, rule, {
    valid: [
      {
        code,
        filename: join(PACKAGE_DIR, 'dist', 'ignored.ts'),
        options,
        settings: getSettings('fix'),
      },
      {
        code,
        filename: join(import.meta.dirname, 'outside.ts'),
        options,
        settings: getSettings('fix'),
      },
      {
        code,
        filename: join(PACKAGE_DIR, 'notes.md'),
        options,
        settings: getSettings('fix'),
      },
      {
        code,
        filename: join(PACKAGE_DIR, 'src', 'not-on-disk.ts'),
        options,
        settings: getSettings('one-shot'),
      },
    ],
    invalid: [],
  });
}

// What AGENTS.md asks of the configs: every rule can be turned off, and no
// rule is in both recommended configs
it('Lists every rule in the off config, and no rule in both recommended configs', () => {
  const ruleNames = Object.keys(plugin.rules).map(
    (name) => `import-integrity/${name}`
  );
  const { recommended, monorepoRecommended, off } = plugin.configs;
  expect(Object.keys(off.rules).sort()).toEqual([...ruleNames].sort());
  expect(
    Object.keys(recommended.rules).filter((name) =>
      Object.hasOwn(monorepoRecommended.rules, name)
    )
  ).toEqual([]);
  for (const name of [
    ...Object.keys(recommended.rules),
    ...Object.keys(monorepoRecommended.rules),
  ]) {
    expect(ruleNames).toContain(name);
  }
});
