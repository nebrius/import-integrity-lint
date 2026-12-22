import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { getPackageJsonSettings } from '../../package.js';

const TEST_DIR = import.meta.dirname;

it('Reads a string as the target of "."', () => {
  expect(getPackageJsonSettings(join(TEST_DIR, 'string'))).toEqual({
    packageName: 'exports-string',
    subpathImports: { exact: {}, wildcard: [] },
    exports: { '.': './index.js' },
  });
});

it('Reads an array as the target of ".", from its first entry that gives one', () => {
  expect(getPackageJsonSettings(join(TEST_DIR, 'array'))).toEqual({
    packageName: 'exports-array',
    subpathImports: { exact: {}, wildcard: [] },
    exports: { '.': './index.js' },
  });
});

it('Reads top-level conditions as the target of "."', () => {
  expect(getPackageJsonSettings(join(TEST_DIR, 'conditions'))).toEqual({
    packageName: 'exports-conditions',
    subpathImports: { exact: {}, wildcard: [] },
    exports: { '.': './index.mjs' },
  });
});

it('Reads no entry points from an object that mixes subpaths and conditions', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(getPackageJsonSettings(join(TEST_DIR, 'mixed'))).toEqual({
    packageName: 'exports-mixed',
    subpathImports: { exact: {}, wildcard: [] },
    exports: {},
  });
  expect(warnSpy).toHaveBeenCalledTimes(1);
  expect(warnSpy.mock.calls[0][0]).toContain('mixes subpaths and conditions');
  warnSpy.mockRestore();
});

it('Reads nested conditions and arrays in subpaths, and leaves out null targets', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(getPackageJsonSettings(join(TEST_DIR, 'subpaths'))).toEqual({
    packageName: 'exports-subpaths',
    subpathImports: { exact: {}, wildcard: [] },
    exports: {
      '.': './index.js',
      './nested': './nested.mjs',
      './array': './array.js',
      // Node.js passes over a `null` in an array
      './null-first': './null-first.js',
      './*': './src/*.ts',
    },
  });
  // An empty array is `null` in Node.js, and gives no warning
  expect(warnSpy).toHaveBeenCalledTimes(2);
  expect(warnSpy.mock.calls[0][0]).toContain('"./unknown"');
  expect(warnSpy.mock.calls[0][0]).toContain('"worker"');
  expect(warnSpy.mock.calls[1][0]).toContain('"./unknown-array"');
  warnSpy.mockRestore();
});

it('Reads the next known condition when one gives no target, and leaves out a target that is not a path', () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(getPackageJsonSettings(join(TEST_DIR, 'fallthrough'))).toEqual({
    packageName: 'exports-fallthrough',
    subpathImports: { exact: {}, wildcard: [] },
    exports: { '.': './index.js' },
  });
  expect(warnSpy).toHaveBeenCalledTimes(1);
  expect(warnSpy.mock.calls[0][0]).toContain('"./number"');
  warnSpy.mockRestore();
});
