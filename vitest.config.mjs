import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Only the sources: dist/ holds the compiled copies of every test
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/__test__/setup.ts'],
    // A rule test's first lint of a package starts a TypeScript program, which
    // takes several seconds on CI's runners. Vitest fails a test that runs
    // longer than this, even one that runs synchronously.
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      // Every source file, so one that no test imports is reported at 0%
      // instead of being left out
      include: ['src/**/*.ts'],
      exclude: ['src/**/__test__/**'],
      // The reports CI uploads to Codecov
      reporter: ['text', 'lcov', 'clover', 'json'],
    },
  },
});
