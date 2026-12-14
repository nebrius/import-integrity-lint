import importIntegrityPlugin from './dist/plugin.js';

export default {
  plugins: ['typescript', 'vitest'],
  categories: {
    correctness: 'error',
  },
  options: {
    typeAware: true,
  },
  jsPlugins: [
    { name: 'import-integrity', specifier: './dist/plugin.js' },
    'eslint-plugin-simple-import-sort',
  ],
  ignorePatterns: [
    'dist',
    'coverage',
    'node_modules',
    'src/**/__test__/**/project/**/*',
  ],
  overrides: [
    {
      files: ['**/*.test.ts'],
      rules: {
        'vitest/expect-expect': 'error',
        'vitest/no-disabled-tests': 'warn',
        'vitest/no-focused-tests': 'error',
        'vitest/no-identical-title': 'error',
        'vitest/valid-expect': 'error',
      },
    },
  ],
  rules: {
    // Core ESLint rules matching eslint.config.mjs
    'eslint/object-shorthand': 'error',
    'simple-import-sort/imports': 'error',

    // TypeScript rules matching eslint.config.mjs
    'typescript/consistent-type-imports': 'error',
    'typescript/no-unsafe-enum-comparison': 'off',

    ...importIntegrityPlugin.configs.recommended.rules,
  },
  settings: {
    'import-integrity': {
      packageRootDir: import.meta.dirname,
      debugLogging: true,
    },
  },
};
