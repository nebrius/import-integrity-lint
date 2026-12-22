import { describe, expect, it } from 'vitest';

import { describeError, exitWithException } from '../error.js';

describe('describeError', () => {
  it("gives an Error's message", () => {
    expect(describeError(new Error('broken'))).toBe('broken');
  });

  it('gives any other thrown value as a string', () => {
    expect(describeError('broken')).toBe('broken');
  });
});

it('exitWithException reports a thrown value that is not an Error', () => {
  expect(() => exitWithException('broken')).toThrow('broken');
});
