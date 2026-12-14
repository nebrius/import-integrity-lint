import ignore from 'ignore';
import { describe, expect, it } from 'vitest';

import { createGitignoreMatcher } from '../gitignore.js';

function isIgnored(gitignores: Record<string, string>, path: string) {
  return createGitignoreMatcher(new Map(Object.entries(gitignores)))(path);
}

describe('createGitignoreMatcher', () => {
  it.each<[string, Record<string, string>, string, boolean]>([
    // How a nested file's lines are read
    [
      'applies a folder pattern from a file written with CRLF below its own level',
      { a: 'gen/\r\n*.log\r\n' },
      'a/b/gen/x.ts',
      true,
    ],
    [
      'applies a folder pattern on a last line that ends in CR with no LF',
      { a: '*.log\ngen/\r' },
      'a/b/gen/x.ts',
      true,
    ],
    [
      'applies a folder pattern followed by a trailing space',
      { a: 'gen/ \n' },
      'a/b/gen/x.ts',
      true,
    ],
    [
      'keeps a tab after a folder pattern, as git does',
      { a: 'gen/\t\n' },
      'a/gen/x.ts',
      false,
    ],
    [
      'applies the first pattern of a file that starts with a byte-order mark',
      { a: '\uFEFFgen/\n' },
      'a/b/gen/x.ts',
      true,
    ],
    [
      'applies a first-line negation in a file that starts with a byte-order mark',
      { '': '*.log\n', a: '\uFEFF!keep.log\n' },
      'a/keep.log',
      false,
    ],
    ['makes no pattern of a lone !', { a: 'gen/\n!\n' }, 'a/b/gen/x.ts', true],

    // Where a nested pattern applies
    [
      'applies a pattern with a leading slash in its folder',
      { a: '/only-here.ts' },
      'a/only-here.ts',
      true,
    ],
    [
      'applies a pattern with a leading slash only in its folder',
      { a: '/only-here.ts' },
      'a/b/only-here.ts',
      false,
    ],
    [
      'applies a pattern with a slash in its middle relative to its folder',
      { a: 'sub/file.ts' },
      'a/sub/file.ts',
      true,
    ],
    [
      'applies a pattern with a slash in its middle only relative to its folder',
      { a: 'sub/file.ts' },
      'a/b/sub/file.ts',
      false,
    ],
    [
      'applies a pattern with no slash at any depth below its folder',
      { a: '*.gen.ts' },
      'a/b/c/x.gen.ts',
      true,
    ],
    [
      'applies a pattern with no slash only below its folder',
      { a: '*.gen.ts' },
      'b/x.gen.ts',
      false,
    ],

    // Folder names that mean something in a pattern
    [
      'applies a .gitignore in a folder named [slug]',
      { '[slug]': '*.ts' },
      '[slug]/x.ts',
      true,
    ],
    [
      'applies a .gitignore in a folder named #x',
      { '#x': '*.ts' },
      '#x/y.ts',
      true,
    ],
    [
      'applies a .gitignore in a folder named !x',
      { '!x': '*.ts' },
      '!x/y.ts',
      true,
    ],
    [
      'keeps the escape of \\# at the start of a nested pattern',
      { a: '\\#x.ts' },
      'a/#x.ts',
      true,
    ],
    [
      'keeps the escape of \\! at the start of a nested pattern',
      { a: '\\!y.ts' },
      'a/!y.ts',
      true,
    ],

    // Which file decides
    [
      'lets a nested negation bring back a file',
      { '': '*.gen.ts', a: '!keep.gen.ts' },
      'a/keep.gen.ts',
      false,
    ],
    [
      "leaves a nested negation's siblings ignored",
      { '': '*.gen.ts', a: '!keep.gen.ts' },
      'a/other.gen.ts',
      true,
    ],
    [
      'leaves a file above a nested negation ignored',
      { '': '*.gen.ts', a: '!keep.gen.ts' },
      'keep.gen.ts',
      true,
    ],
    [
      'lets a nested negation bring back a folder with the files in it',
      { '': 'generated/', a: '!generated/' },
      'a/generated/x.ts',
      false,
    ],
    [
      'leaves a folder ignored beside a nested negation of it',
      { '': 'generated/', a: '!generated/' },
      'b/generated/x.ts',
      true,
    ],
    [
      'brings nothing back inside a folder that stays ignored',
      { '': 'generated/', generated: '!x.ts' },
      'generated/x.ts',
      true,
    ],
    [
      'lets a nested pattern ignore a file that a negation above kept',
      { '': '*.log\n!important.log\n', a: 'important.log' },
      'a/important.log',
      true,
    ],
    [
      'leaves the negation above a nested pattern in force outside it',
      { '': '*.log\n!important.log\n', a: 'important.log' },
      'important.log',
      false,
    ],
  ])('%s', (_description, gitignores, path, expected) => {
    expect(isIgnored(gitignores, path)).toBe(expected);
  });

  // A nested .gitignore's lines are read here, not by the package, so for each
  // text, in folders whose names mean something in a pattern, the answers have
  // to be the ones the package gives for the text at the top of a tree
  describe('reads a nested .gitignore as the package reads one at the top', () => {
    const FOLDERS = ['a', 'a/b c', '[slug]', '#x', '!x', 'star*q?'];
    const PATHS = [
      'gen',
      'gen/x.ts',
      'sub/gen/x.ts',
      'a.log',
      'keep.log',
      'sub/keep.log',
      'only.ts',
      'sub/only.ts',
      'sub/file.ts',
      'x/sub/file.ts',
      'deep.ts',
      'p/q/deep.ts',
      'sub/z/w.ts',
      '#x',
      ' #x',
      '!y',
      'name ',
      'name',
      'foo',
      'a.ts',
      'b.ts',
      'c.ts',
      'a/b/x.ts',
      'z/a/b/x.ts',
    ];
    it.each([
      ['a folder pattern', 'gen/\n*.log\n'],
      ['CRLF', 'gen/\r\n*.log\r\n'],
      ['a last line that ends in CR', '*.log\ngen/\r'],
      ['trailing spaces', 'gen/ \n*.log  \n'],
      ['a trailing tab', 'gen/\t\n'],
      ['an escaped trailing space', 'name\\ \ngen/\\ \n'],
      ['a byte-order mark', '\uFEFFgen/\n*.log\n'],
      ['a lone !', 'gen/\n!\n'],
      ['a ! and spaces', 'gen/\n!  \n'],
      ['comments and blank lines', '# c\n\n   \ngen/\n'],
      ['a space before #', ' #x\n'],
      ['escaped # and !', '\\#x\n\\!y\n'],
      ['a leading slash', '/only.ts\n'],
      ['a slash in the middle', 'sub/file.ts\n'],
      ['double stars', '**/deep.ts\nsub/**\n'],
      ['a negation', '*.log\n!keep.log\n'],
      ['a folder and its negation', 'gen/\n!gen/\n'],
      ['a trailing backslash', 'gen/\nfoo\\\n'],
      ['a lone slash', '/\n'],
      ['a character class', '[ab].ts\n'],
      ['a question mark', '?.ts\n'],
      ['two levels and a trailing slash', 'a/b/\n'],
    ])('with %s', (_description, text) => {
      const atTop = ignore().add(text);
      for (const folder of FOLDERS) {
        const isGitignored = createGitignoreMatcher(new Map([[folder, text]]));
        for (const path of PATHS) {
          expect(
            isGitignored(`${folder}/${path}`),
            `${folder}/${JSON.stringify(path)}`
          ).toBe(atTop.ignores(path));
        }
      }
    });
  });
});
