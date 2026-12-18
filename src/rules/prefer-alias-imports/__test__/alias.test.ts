import { join } from 'node:path';

import { RuleTester } from '@typescript-eslint/rule-tester';

import { preferAliasImports } from '../rule.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');
const FILE_INDEX = join(TEST_PACKAGE_DIR, 'src', 'index.ts');
const FILE_BUTTON = join(TEST_PACKAGE_DIR, 'src', 'components', 'Button.ts');
const FILE_LABEL = join(
  TEST_PACKAGE_DIR,
  'src',
  'components',
  'internal',
  'Label.ts'
);
const FILE_STANDALONE = join(TEST_PACKAGE_DIR, 'standalone.ts');
const FILE_ICON = join(
  TEST_PACKAGE_DIR,
  'src',
  'components',
  'internal',
  'Icon.ts'
);
const FILE_BAZ = join(TEST_PACKAGE_DIR, 'src', 'components', 'x', 'baz.ts');
// src/a/ holds both utils.ts and utils/index.ts
const FILE_A_X = join(TEST_PACKAGE_DIR, 'src', 'a', 'x.ts');
const FILE_A_UTILS_DEEP = join(
  TEST_PACKAGE_DIR,
  'src',
  'a',
  'utils',
  'deep',
  'x.ts'
);

const ruleTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      projectService: {
        allowDefaultProject: [
          '*.ts*',
          'src/*.ts*',
          'src/components/*.ts*',
          'src/utils/*.ts*',
          'src/components/internal/*.ts*',
          'src/components/x/*.ts*',
          'src/a/*.ts*',
          'src/a/utils/deep/*.ts*',
        ],
        maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 32,
      },
      tsconfigRootDir: TEST_PACKAGE_DIR,
    },
  },
});

const WILDCARD_SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    alias: {
      '@/*': './src/*',
    },
    mode: 'fix',
  },
};

const WILDCARD_AND_FIXED_SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    alias: {
      '@/*': './src/*',
      '@standalone': './standalone.ts',
    },
    mode: 'fix',
  },
};

// config.js has a sibling declaration, config.d.ts
const PAIR_ALIAS_SETTINGS = {
  'import-integrity': {
    packageRootDir: TEST_PACKAGE_DIR,
    alias: {
      '@config': './config.js',
    },
    mode: 'fix',
  },
};

// =============================================================================
// mode: 'always'
// =============================================================================

ruleTester.run('prefer-alias-imports (always)', preferAliasImports, {
  valid: [
    // A fixed alias keyed on the package's own name with no file behind it,
    // such as a tsconfig `paths` entry into build output, is not offered for
    // the entry point, since TypeScript reads the alias's target through it
    {
      code: `import { index } from '../index';\n`,
      filename: FILE_BUTTON,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          alias: { 'prefer-alias-fixture': './dist/index.js' },
          entryPointFiles: { '.': './src/index.ts' },
          mode: 'fix',
        },
      },
      options: [{ mode: 'always' }],
    },
    // Already using alias
    {
      code: `import { Button } from '@/components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
    },
    // Third-party import (not first-party)
    {
      code: `import { foo } from 'lodash';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
    },
    // A dynamic import with a non-literal specifier can't be rewritten, even
    // when the literal form would be reported
    {
      code: `const target = './components/Button';\nvoid import(target);\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
    },
    // Relative import outside any alias path
    {
      code: `import { standalone } from '../standalone';\n`,
      filename: FILE_INDEX,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          alias: {
            '@/*': './src/*',
          },
          mode: 'fix',
        },
      },
      options: [{ mode: 'always' }],
    },
    // No aliases configured
    {
      code: `import { Button } from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          mode: 'fix',
        },
      },
      options: [{ mode: 'always' }],
    },
  ],

  invalid: [
    // A problem with the module a statement names is reported once, however
    // many names the statement imports
    {
      code: `import { Button, Button as B } from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { Button, Button as B } from '@/components/Button';\n`,
    },
    // Reported at the module specifier, so a statement that spans lines is
    // reported on the specifier's line
    {
      code: `import {\n  Button,\n} from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias', line: 3, column: 8, endColumn: 29 }],
      output: `import {\n  Button,\n} from '@/components/Button';\n`,
    },
    // Relative import replaceable by wildcard alias (from src/index.ts)
    {
      code: `import { Button } from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { Button } from '@/components/Button';\n`,
    },
    // Deeper relative import (from src/components/Button.ts)
    {
      code: `import { helper } from '../utils/helper';\n`,
      filename: FILE_BUTTON,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { helper } from '@/utils/helper';\n`,
    },
    // Relative import into subdirectory (from src/components/Button.ts)
    {
      code: `import { Label } from './internal/Label';\n`,
      filename: FILE_BUTTON,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { Label } from '@/components/internal/Label';\n`,
    },
    // Label importing Button (parent directory) — converted in always mode
    {
      code: `import { Button } from '../Button';\n`,
      filename: FILE_LABEL,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { Button } from '@/components/Button';\n`,
    },
    // Preserves file extension
    {
      code: `import { Button } from './components/Button.ts';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { Button } from '@/components/Button.ts';\n`,
    },
    // Fixed alias match
    {
      code: `import { standalone } from '../standalone';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_AND_FIXED_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { standalone } from '@standalone';\n`,
    },
    // A fixed alias in settings may leave off the extension, like an import
    {
      code: `import { standalone } from '../standalone';\n`,
      filename: FILE_INDEX,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          alias: { '@standalone': './standalone' },
          mode: 'fix',
        },
      },
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { standalone } from '@standalone';\n`,
    },
    // A type import of a JavaScript module reads its declaration, but still
    // names the module, so an alias to the module matches it
    {
      code: `import type { Config } from './config.js';\n`,
      filename: FILE_STANDALONE,
      settings: PAIR_ALIAS_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import type { Config } from '@config';\n`,
    },
    {
      code: `import type { Config } from './config';\n`,
      filename: FILE_STANDALONE,
      settings: PAIR_ALIAS_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import type { Config } from '@config';\n`,
    },
    // An alias written against the declaration names the module it describes,
    // so it matches a value import of the JavaScript file too
    {
      code: `import { load } from './config.js';\n`,
      filename: FILE_STANDALONE,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          alias: { '@config': './config.d.ts' },
          mode: 'fix',
        },
      },
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import { load } from '@config';\n`,
    },
    // Reexport
    {
      code: `export { Button } from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `export { Button } from '@/components/Button';\n`,
    },
    // Barrel reexport
    {
      code: `export * from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `export * from '@/components/Button';\n`,
    },
    // Side-effect import
    {
      code: `import './components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      options: [{ mode: 'always' }],
      errors: [{ messageId: 'preferAlias' }],
      output: `import '@/components/Button';\n`,
    },
  ],
});

// =============================================================================
// mode: 'relative-if-local' (default)
// =============================================================================

ruleTester.run('prefer-alias-imports (relative-if-local)', preferAliasImports, {
  valid: [
    // The package's own name reaches an entry point local to the file through
    // no alias, so there is no alias to rewrite
    {
      code: `import { components } from 'prefer-alias-fixture/components';\n`,
      filename: FILE_BUTTON,
      settings: {
        'import-integrity': {
          ...WILDCARD_SETTINGS['import-integrity'],
          entryPointFiles: { './components': './src/components/index.ts' },
        },
      },
    },
    // Relative into subdirectory within the same top-level alias folder — should NOT flag
    {
      code: `import { Label } from './internal/Label';\n`,
      filename: FILE_BUTTON,
      settings: WILDCARD_SETTINGS,
    },
    // Relative from subdirectory to parent within the same top-level alias folder — should NOT flag
    {
      code: `import { Button } from '../Button';\n`,
      filename: FILE_LABEL,
      settings: WILDCARD_SETTINGS,
    },
    // Alias used across top-level alias folders — should NOT flag
    {
      code: `import { helper } from '@/utils/helper';\n`,
      filename: FILE_BUTTON,
      settings: WILDCARD_SETTINGS,
    },
    // Alias used from the alias root into a top-level folder — should NOT flag
    {
      code: `import { Button } from '@/components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
    },
    // Third-party import
    {
      code: `import { foo } from 'lodash';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
    },
    // An alias whose key starts with `.` is ignored, since a specifier written
    // that way is always resolved relative to the file that imports it. Each
    // of these was reported as written through the alias, unchanged
    ...[
      `import { Button } from './components/Button';\n`,
      `import { Button } from './components/Button.js';\n`,
    ].map((code) => ({
      code,
      filename: FILE_INDEX,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          alias: { './components/Button': './src/components/Button.ts' },
          mode: 'fix',
        },
      },
    })),
    {
      code: `import { Button } from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: {
        'import-integrity': {
          packageRootDir: TEST_PACKAGE_DIR,
          alias: { './*': './src/*' },
          mode: 'fix',
        },
      },
    },
  ],

  invalid: [
    // Relative import from outside alias scope should use alias
    {
      code: `import { Button } from './src/components/Button';\n`,
      filename: FILE_STANDALONE,
      settings: WILDCARD_SETTINGS,
      errors: [{ messageId: 'preferAlias' }],
      output: `import { Button } from '@/components/Button';\n`,
    },
    // Relative import from the alias root to a top-level folder should use alias
    {
      code: `import { Button } from './components/Button';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_SETTINGS,
      errors: [{ messageId: 'preferAlias' }],
      output: `import { Button } from '@/components/Button';\n`,
    },
    // Relative import across top-level alias folders should use alias
    {
      code: `import { helper } from '../utils/helper';\n`,
      filename: FILE_BUTTON,
      settings: WILDCARD_SETTINGS,
      errors: [{ messageId: 'preferAlias' }],
      output: `import { helper } from '@/utils/helper';\n`,
    },
    // Alias import should be relative when within the same top-level alias folder
    {
      code: `import { Label } from '@/components/internal/Label';\n`,
      filename: FILE_BUTTON,
      settings: WILDCARD_SETTINGS,
      errors: [{ messageId: 'preferRelative' }],
      output: `import { Label } from './internal/Label';\n`,
    },
    // Alias import from subdirectory to parent within the same top-level alias folder should be relative
    {
      code: `import { Button } from '@/components/Button';\n`,
      filename: FILE_LABEL,
      settings: WILDCARD_SETTINGS,
      errors: [{ messageId: 'preferRelative' }],
      output: `import { Button } from '../Button';\n`,
    },
    // Relative import from outside alias scope — fixed alias
    {
      code: `import { standalone } from '../standalone';\n`,
      filename: FILE_INDEX,
      settings: WILDCARD_AND_FIXED_SETTINGS,
      errors: [{ messageId: 'preferAlias' }],
      output: `import { standalone } from '@standalone';\n`,
    },
  ],
});

// =============================================================================
// mode: 'relative-if-local' with minSharedPathDepth: 0
// =============================================================================

ruleTester.run(
  'prefer-alias-imports (relative-if-local, minSharedPathDepth: 0)',
  preferAliasImports,
  {
    valid: [
      // Relative import from the alias root is allowed when any shared alias root is enough
      {
        code: `import { Button } from './components/Button';\n`,
        filename: FILE_INDEX,
        settings: WILDCARD_SETTINGS,
        options: [{ mode: 'relative-if-local', minSharedPathDepth: 0 }],
      },
      // Relative import across top-level alias folders is allowed when any shared alias root is enough
      {
        code: `import { helper } from '../utils/helper';\n`,
        filename: FILE_BUTTON,
        settings: WILDCARD_SETTINGS,
        options: [{ mode: 'relative-if-local', minSharedPathDepth: 0 }],
      },
    ],

    invalid: [
      // Alias import from the alias root should become relative when any shared alias root is enough
      {
        code: `import { Button } from '@/components/Button';\n`,
        filename: FILE_INDEX,
        settings: WILDCARD_SETTINGS,
        options: [{ mode: 'relative-if-local', minSharedPathDepth: 0 }],
        errors: [{ messageId: 'preferRelative' }],
        output: `import { Button } from './components/Button';\n`,
      },
      // Alias import across top-level alias folders should become relative when any shared alias root is enough
      {
        code: `import { helper } from '@/utils/helper';\n`,
        filename: FILE_BUTTON,
        settings: WILDCARD_SETTINGS,
        options: [{ mode: 'relative-if-local', minSharedPathDepth: 0 }],
        errors: [{ messageId: 'preferRelative' }],
        output: `import { helper } from '../utils/helper';\n`,
      },
    ],
  }
);

// =============================================================================
// A rewrite is reported only when the specifier it writes names the same file
// as the one written, resolved the way the resolver resolves it. Towards an
// alias, the rule tries a fixed alias, then each wildcard alias whose target
// contains the file, longest target first, and writes the first that passes.
// Locality is decided on the longest target alone.
// =============================================================================

function settingsWithAliases(alias: Record<string, string>) {
  return {
    'import-integrity': {
      packageRootDir: TEST_PACKAGE_DIR,
      alias,
      mode: 'fix',
    },
  };
}

// `@/components/*` is the longer prefix, so it claims `@/components/Button`
const LONGER_PREFIX_ELSEWHERE_SETTINGS = settingsWithAliases({
  '@/*': './src/*',
  '@/components/*': './elsewhere/*',
});

const NESTED_ALIAS_SETTINGS = settingsWithAliases({
  '@/*': './src/*',
  '@c/*': './src/components/*',
});

// `@c/x/*` is the longer prefix, so it claims `@c/x/foo`
const THREE_ALIAS_SETTINGS = settingsWithAliases({
  '@/*': './src/*',
  '@c/*': './src/components/*',
  '@c/x/*': './elsewhere/*',
});

// The resolver returns a Node builtin before it looks at any alias
const BUILTIN_NAMED_ALIAS_SETTINGS = settingsWithAliases({
  '@/*': './src/*',
  constants: './src/constants.ts',
});

// As above, for a file local to src/components/x/baz.ts under `@/`
const BUILTIN_NAMED_LOCAL_ALIAS_SETTINGS = settingsWithAliases({
  '@/*': './src/*',
  events: './src/components/x/foo.ts',
});

const FIXED_ALIAS_INSIDE_WILDCARD_SETTINGS = settingsWithAliases({
  '@/*': './src/*',
  '@button': './src/components/Button.ts',
});

// A target ending in `/` names only the folder, beside src/a/utils.ts
const FIXED_FOLDER_ALIAS_SETTINGS = settingsWithAliases({
  '@utils': './src/a/utils/',
});

// Two aliases for one file, the first named after a Node builtin, which an
// import through it never reaches
const BUILTIN_NAMED_FIRST_ALIAS_SETTINGS = settingsWithAliases({
  fs: './standalone.ts',
  '@standalone': './standalone.ts',
});

for (const mode of ['always', 'relative-if-local'] as const) {
  ruleTester.run(
    `prefer-alias-imports (same file check, ${mode})`,
    preferAliasImports,
    {
      valid: [
        {
          code: `import { Button } from './src/components/Button';\n`,
          filename: FILE_STANDALONE,
          settings: LONGER_PREFIX_ELSEWHERE_SETTINGS,
          options: [{ mode }],
        },
        // `@/a/utils` would name utils.ts, not the folder's index
        {
          code: `import { utilsIndex } from '..';\n`,
          filename: FILE_A_UTILS_DEEP,
          settings: WILDCARD_SETTINGS,
          options: [{ mode }],
        },
        // `@/` leaves nothing for the `*`, which tsc does not resolve
        {
          code: `import { index } from './src';\n`,
          filename: FILE_STANDALONE,
          settings: WILDCARD_SETTINGS,
          options: [{ mode }],
        },
      ],
      invalid: [
        // A query hint is carried over, and the alias is found without it
        {
          code: `import { Button } from '../Button?raw';\n`,
          filename: FILE_LABEL,
          settings: FIXED_ALIAS_INSIDE_WILDCARD_SETTINGS,
          options: [{ mode }],
          errors: [{ messageId: 'preferAlias' }],
          output: `import { Button } from '@button?raw';\n`,
        },
        // `constants` names the Node module, so the wildcard alias is next
        {
          code: `import { constants } from './constants';\n`,
          filename: FILE_INDEX,
          settings: BUILTIN_NAMED_ALIAS_SETTINGS,
          options: [{ mode }],
          errors: [{ messageId: 'preferAlias' }],
          output: `import { constants } from '@/constants';\n`,
        },
        // `@c/` leaves nothing for the `*`, so `@/` is next
        {
          code: `import { components } from './components';\n`,
          filename: FILE_INDEX,
          settings: NESTED_ALIAS_SETTINGS,
          options: [{ mode }],
          errors: [{ messageId: 'preferAlias' }],
          output: `import { components } from '@/components';\n`,
        },
      ],
    }
  );
}

ruleTester.run(
  'prefer-alias-imports (same file check, always)',
  preferAliasImports,
  {
    valid: [
      // `@utils` names the folder's index, not utils.ts
      {
        code: `import { utilsFile } from './utils';\n`,
        filename: FILE_A_X,
        settings: FIXED_FOLDER_ALIAS_SETTINGS,
        options: [{ mode: 'always' }],
      },
    ],
    invalid: [
      {
        code: `import { utilsIndex } from './utils/index';\n`,
        filename: FILE_A_X,
        settings: FIXED_FOLDER_ALIAS_SETTINGS,
        options: [{ mode: 'always' }],
        errors: [{ messageId: 'preferAlias' }],
        output: `import { utilsIndex } from '@utils';\n`,
      },
      {
        code: `import { utilsIndex } from './utils/';\n`,
        filename: FILE_A_X,
        settings: FIXED_FOLDER_ALIAS_SETTINGS,
        options: [{ mode: 'always' }],
        errors: [{ messageId: 'preferAlias' }],
        output: `import { utilsIndex } from '@utils';\n`,
      },
      {
        code: `import { standalone } from '../standalone';\n`,
        filename: FILE_INDEX,
        settings: BUILTIN_NAMED_FIRST_ALIAS_SETTINGS,
        options: [{ mode: 'always' }],
        errors: [{ messageId: 'preferAlias' }],
        output: `import { standalone } from '@standalone';\n`,
      },
      // `@c/x/foo` goes through `@c/x/*`, so `@/` is next
      {
        code: `import { foo } from './foo';\n`,
        filename: FILE_BAZ,
        settings: THREE_ALIAS_SETTINGS,
        options: [{ mode: 'always' }],
        errors: [{ messageId: 'preferAlias' }],
        output: `import { foo } from '@/components/x/foo';\n`,
      },
      {
        code: `import { foo } from './foo';\n`,
        filename: FILE_BAZ,
        settings: BUILTIN_NAMED_LOCAL_ALIAS_SETTINGS,
        options: [{ mode: 'always' }],
        errors: [{ messageId: 'preferAlias' }],
        output: `import { foo } from '@/components/x/foo';\n`,
      },
    ],
  }
);

ruleTester.run(
  'prefer-alias-imports (same file check, relative-if-local)',
  preferAliasImports,
  {
    valid: [
      // `./utils` would name utils.ts, not the folder's index
      {
        code: `import { utilsIndex } from '@/a/utils/';\n`,
        filename: FILE_A_X,
        settings: WILDCARD_SETTINGS,
      },
      // A relative import of a file with a fixed alias is always rewritten to
      // the alias, so the alias import is never rewritten back
      {
        code: `import { Button } from '@button';\n`,
        filename: FILE_LABEL,
        settings: FIXED_ALIAS_INSIDE_WILDCARD_SETTINGS,
      },
      {
        code: `import { Button } from '@button?raw';\n`,
        filename: FILE_LABEL,
        settings: FIXED_ALIAS_INSIDE_WILDCARD_SETTINGS,
      },
      // Local through `@c/`, whatever alias would spell it
      {
        code: `import { foo } from './foo';\n`,
        filename: FILE_BAZ,
        settings: THREE_ALIAS_SETTINGS,
      },
      // The fixed alias names the Node module, and the wildcard spelling is
      // local, so the import stays relative
      {
        code: `import { foo } from './foo';\n`,
        filename: FILE_BAZ,
        settings: BUILTIN_NAMED_LOCAL_ALIAS_SETTINGS,
      },
    ],
    invalid: [
      // The other direction of the case above
      {
        code: `import { foo } from '@/components/x/foo';\n`,
        filename: FILE_BAZ,
        settings: BUILTIN_NAMED_LOCAL_ALIAS_SETTINGS,
        errors: [{ messageId: 'preferRelative' }],
        output: `import { foo } from './foo';\n`,
      },
      // Written through `@/`, local through `@c/`. The relative path comes from
      // the alias the specifier was written through.
      {
        code: `import { Label } from '@/components/internal/Label';\n`,
        filename: FILE_ICON,
        settings: NESTED_ALIAS_SETTINGS,
        errors: [{ messageId: 'preferRelative' }],
        output: `import { Label } from './Label';\n`,
      },
      {
        code: `import { foo } from '@/components/x/foo';\n`,
        filename: FILE_BAZ,
        settings: THREE_ALIAS_SETTINGS,
        errors: [{ messageId: 'preferRelative' }],
        output: `import { foo } from './foo';\n`,
      },
      {
        code: `import { foo } from '@/components/x/foo?raw';\n`,
        filename: FILE_BAZ,
        settings: THREE_ALIAS_SETTINGS,
        errors: [{ messageId: 'preferRelative' }],
        output: `import { foo } from './foo?raw';\n`,
      },
    ],
  }
);
