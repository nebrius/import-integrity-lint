import type { Ignore } from 'ignore';
import ignore from 'ignore';

import { nativeBinding } from '../native/binding.js';

const BYTE_ORDER_MARK = '﻿';

/**
 * Whether a path is ignored by the `.gitignore` files of a tree, combined the
 * way git combines them: a pattern in a deeper file overrides one above it,
 * and nothing inside a folder that stays ignored can be brought back.
 *
 * Paths here are relative to the top of the tree and in the form patterns use,
 * with `/` separators. `gitignores` maps each folder that has a `.gitignore`
 * (`''` for the top) to the file's text, and the returned function takes the
 * path of a file below the top.
 */
export function createGitignoreMatcher(
  gitignores: ReadonlyMap<string, string>
): (path: string) => boolean {
  // The native binding reads the files the same way, and its listing decides
  // with the same matcher, so the two always agree
  if (nativeBinding) {
    const matcher = new nativeBinding.GitignoreMatcher(
      [...gitignores.keys()],
      [...gitignores.values()]
    );
    return (path) => matcher.ignores(path);
  }

  // The rules that apply in each folder: those of every .gitignore above it,
  // then its own. The package lets the last matching rule decide, and settles
  // a path's parent folders before the path, which is git's precedence. So a
  // folder's set gives git's answer for anything in it. A folder with no
  // .gitignore shares its parent's set.
  const sets = new Map<string, Ignore>();
  function getSet(folder: string): Ignore {
    let set = sets.get(folder);
    if (set === undefined) {
      const parentSet =
        folder === '' ? undefined : getSet(getParentFolder(folder));
      const text = gitignores.get(folder);
      if (text === undefined) {
        set = parentSet ?? ignore();
      } else {
        set = ignore();
        if (parentSet !== undefined) {
          set.add(parentSet);
        }
        set.add(folder === '' ? text : rewritePatterns(text, folder));
      }
      sets.set(folder, set);
    }
    return set;
  }

  return (path) => getSet(getParentFolder(path)).ignores(path);
}

function getParentFolder(path: string) {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

// Glob characters in a folder's name stand for themselves in its patterns.
// A set is only asked about paths under its folder, where an unescaped `*` or
// `?` would still match itself, so only `[` and `]` change an answer. All four
// are escaped so that a pattern names exactly its folder.
function escapeGlob(segment: string) {
  return segment.replace(/[[\]*?]/g, '\\$&');
}

// A nested .gitignore's patterns are relative to its own folder, and the set
// they join tests paths relative to the top, so each pattern gets its folder
// put in front. Reading the lines is then this function's job, where the
// package does it for a file it is given whole, so the steps follow the
// package's own (`createRule` in `ignore`), which follow git. The trimming
// below only decides whether a line is a pattern and whether it is tied to its
// folder. The pattern is passed on as written, so the package still trims it,
// and an escaped trailing space stays the package's business.
function rewritePatterns(text: string, folder: string) {
  // The pattern starts with `/`, which ties it to the top, and keeps a folder
  // named `#x` or `!x` from making a comment or a negation of it
  const prefix = `/${folder.split('/').map(escapeGlob).join('/')}/`;
  const patterns: string[] = [];
  const contents = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
  for (const rawLine of contents.split('\n')) {
    // Git drops one CR before each LF, and one at the end of a last line that
    // has no LF after it
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.startsWith('#')) {
      continue;
    }
    const isNegation = line.startsWith('!');
    const pattern = isNegation ? line.slice(1) : line;

    // Trailing spaces don't count, unlike a tab. A line with nothing else,
    // a lone `!` included, is no pattern, where with the folder in front it
    // would become one that matches every folder below it
    const trimmed = pattern.replace(/ +$/, '');
    if (trimmed === '') {
      continue;
    }

    // A slash at the start or in the middle ties a pattern to its folder.
    // Any other pattern matches at any depth below it.
    const isTied = trimmed.replace(/\/+$/, '').includes('/');
    patterns.push(
      (isNegation ? '!' : '') +
        prefix +
        (isTied ? pattern.replace(/^\/+/, '') : `**/${pattern}`)
    );
  }
  return patterns.join('\n');
}
