import { sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  findWrittenModuleFile,
  getDeclarationPathFor,
  getImplementationPathsFor,
} from '../code.js';

describe('getImplementationPathsFor', () => {
  it.each([
    ['foo.d.ts', ['foo.js', 'foo.jsx']],
    ['foo.d.mts', ['foo.mjs']],
    ['foo.d.cts', ['foo.cjs']],
    ['foo.ts', []],
    ['foo.js', []],
    ['foo.d.json', []],
  ])('gives the implementations %s describes', (declaration, expected) => {
    expect(getImplementationPathsFor(declaration)).toEqual(expected);
  });

  it('reverses getDeclarationPathFor', () => {
    for (const implementation of ['a.js', 'a.jsx', 'a.mjs', 'a.cjs']) {
      const declaration = getDeclarationPathFor(implementation);
      expect(declaration).toBeDefined();
      expect(getImplementationPathsFor(declaration ?? '')).toContain(
        implementation
      );
    }
  });
});

describe('findWrittenModuleFile', () => {
  // A path that ends in a separator names a folder, never a file
  it('names no file for a path that ends in a separator', () => {
    expect(findWrittenModuleFile(`src${sep}lib${sep}`, () => true)).toBe(
      undefined
    );
  });
});
