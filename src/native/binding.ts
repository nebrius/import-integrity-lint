import { createRequire } from 'node:module';

/**
 * What the native binding returns for a list of files, in the wire format that
 * `native/src/lib.rs` writes and `decode.ts` reads
 */
export type NativeExtraction = {
  /** Every file's numbers, in the order the files were given */
  numbers: Uint32Array;
  /** For each string a record refers to, in order: its index in `strings` */
  stringIds: Uint32Array;
  /** A JSON array of the distinct strings */
  strings: string;
};

/** Patterns in `.gitignore` syntax, relative to `dir` */
type NativeIgnorePatterns = { dir: string; contents: string };

type NativeListing = {
  /**
   * Every file below the root that isn't in a folder ignored by default, in
   * the order the TypeScript listing gives, separated by `\0`
   */
  paths: string;
  /** For each path: 1 when the analysis leaves the file out */
  ignored: Uint8Array;
};

/** The `.gitignore` files of a tree, asked about one path at a time */
type NativeGitignoreMatcher = { ignores: (path: string) => boolean };

type NativeBinding = {
  /** Reads and extracts files on every core, from paths joined by `\0` */
  extractFiles: (paths: string) => NativeExtraction;
  /** Extracts one file from text the caller holds */
  extractSource: (path: string, source: string) => NativeExtraction;
  /** Lists a package's files on every core */
  listFiles: (options: {
    root: string;
    defaultIgnoreOverrides: string[];
    ignorePatterns: NativeIgnorePatterns[];
    ignoreOverridePatterns: NativeIgnorePatterns[];
  }) => NativeListing;
  /**
   * `folders` and `texts` are parallel: each folder that has a `.gitignore`,
   * relative to the top with `/` separators (`''` for the top), and its text
   */
  GitignoreMatcher: new (
    folders: string[],
    texts: string[]
  ) => NativeGitignoreMatcher;
};

// The binding is built by `native/build.sh` for the machine it runs on. Without
// one for this platform, or with `IMPORT_INTEGRITY_NATIVE=0`, the TypeScript
// path does the same work.
function loadNativeBinding(): NativeBinding | undefined {
  if (process.env.IMPORT_INTEGRITY_NATIVE === '0') {
    return undefined;
  }
  try {
    const require = createRequire(import.meta.url);
    return require(
      `../../native/import-integrity-native.${process.platform}-${process.arch}.node`
    ) as NativeBinding;
  } catch {
    return undefined;
  }
}

export const nativeBinding = loadNativeBinding();
