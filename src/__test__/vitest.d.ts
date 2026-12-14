import type {
  StrippedAnalyzedFileDetails,
  StrippedBaseFileDetails,
  StrippedResolvedFileDetails,
} from './util.ts';

// The matchers that setup.ts adds with expect.extend
declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface Matchers<R, T> {
    toMatchBaseSpec(baseSpec: Record<string, StrippedBaseFileDetails>): R;
    toMatchResolvedSpec(
      resolvedSpec: Record<string, StrippedResolvedFileDetails>
    ): R;
    toMatchAnalyzedSpec(
      analyzedSpec: Record<string, StrippedAnalyzedFileDetails>
    ): R;
  }
}
