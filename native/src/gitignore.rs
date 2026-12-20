//! Reading `.gitignore` files, and the ignore settings that use the same
//! syntax, the way `src/util/gitignore.ts` and the `ignore` npm package do.
//!
//! Each file gets a matcher of its own, tied to its folder. A path is ignored
//! when a folder above it is, and otherwise by the last pattern that matches
//! it, where a deeper file's patterns come after those of the files above.

use std::path::Path;

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use napi_derive::napi;
use rustc_hash::FxHashMap;

fn trailing_backslashes(text: &str) -> usize {
    text.chars()
        .rev()
        .take_while(|&character| character == '\\')
        .count()
}

/// One line of a `.gitignore`, as the `ignore` npm package reads it, written
/// back so that the `ignore` crate reads it the same way. `None` for a line
/// that holds no pattern.
fn normalize_line(raw: &str) -> Option<String> {
    // Git drops one CR before each LF
    let line = raw.strip_suffix('\r').unwrap_or(raw);
    if line.starts_with('#') {
        return None;
    }
    let (is_negation, written) = match line.strip_prefix('!') {
        Some(rest) => (true, rest),
        None => (false, line),
    };

    // Trailing spaces don't count, unlike a tab, unless a backslash escapes
    // the last one. `a\ ` is `a` followed by a space.
    let mut body = written.trim_end_matches(' ');
    let mut ends_with_space = false;
    if body.len() != written.len() && trailing_backslashes(body) % 2 == 1 {
        body = &body[..body.len() - 1];
        ends_with_space = true;
    }
    // A blank line, a lone `!`, or a pattern ending in an unpaired backslash
    if !ends_with_space && (body.is_empty() || trailing_backslashes(body) % 2 == 1) {
        return None;
    }

    let mut normalized = String::with_capacity(line.len() + 4);
    if is_negation {
        normalized.push('!');
    }
    // After the negation mark, a `#` or `!` stands for itself
    if body.starts_with('#') || body.starts_with('!') {
        normalized.push('\\');
    }
    normalized.push_str(body);
    if ends_with_space {
        normalized.push_str("\\ ");
    } else if let Some(last) = body.chars().last() {
        // The crate trims every kind of whitespace from the end of a line.
        // A character class keeps a tab, or another one that isn't a space,
        // as part of the pattern.
        let before = &body[..body.len() - last.len_utf8()];
        if last.is_whitespace() && trailing_backslashes(before) % 2 == 0 {
            normalized.truncate(normalized.len() - last.len_utf8());
            normalized.push('[');
            normalized.push(last);
            normalized.push(']');
        }
    }
    Some(normalized)
}

/// The matcher for one file's patterns, which are relative to `folder`.
/// Patterns match without regard to letter case, as the plugin's do.
pub fn build_matcher(folder: &Path, text: &str) -> Gitignore {
    let mut builder = GitignoreBuilder::new(folder);
    // Neither call fails for these arguments. A pattern the crate can't
    // compile is left out.
    let _ = builder.case_insensitive(true);
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    for line in text.split('\n') {
        if let Some(line) = normalize_line(line) {
            let _ = builder.add_line(None, &line);
        }
    }
    builder.build().unwrap_or_else(|_| Gitignore::empty())
}

/// Whether the patterns of the files that apply to a path ignore it, without
/// looking at the folders above it. `matchers` runs from the topmost file to
/// the deepest, so the deepest file that has a matching pattern decides.
pub fn chain_ignores<'m>(
    matchers: impl DoubleEndedIterator<Item = &'m Gitignore>,
    path: &Path,
    is_folder: bool,
) -> bool {
    for matcher in matchers.rev() {
        let matched = matcher.matched(path, is_folder);
        if !matched.is_none() {
            return matched.is_ignore();
        }
    }
    false
}

/// The `.gitignore` files of a tree, for asking about one path at a time.
/// The listing in `listing.rs` decides the same way while it walks the tree.
#[napi]
pub struct GitignoreMatcher {
    /// Each folder that has a `.gitignore`, relative to the top (`""` for the
    /// top itself), and its matcher
    matchers: FxHashMap<String, Gitignore>,
}

#[napi]
impl GitignoreMatcher {
    /// `folders` and `texts` are parallel: each folder with a `.gitignore`,
    /// relative to the top with `/` separators, and the file's text.
    #[napi(constructor)]
    pub fn new(folders: Vec<String>, texts: Vec<String>) -> Self {
        let matchers = folders
            .into_iter()
            .zip(texts)
            .map(|(folder, text)| {
                // Matchers work on absolute paths, so the top stands at `/`
                let matcher = build_matcher(Path::new(&format!("/{folder}")), &text);
                (folder, matcher)
            })
            .collect();
        Self { matchers }
    }

    /// Whether the file at `path`, relative to the top with `/` separators,
    /// is ignored.
    #[napi]
    pub fn ignores(&self, path: String) -> bool {
        let absolute = format!("/{path}");
        let mut chain: Vec<&Gitignore> = Vec::new();
        chain.extend(self.matchers.get(""));
        // Each folder above the path, from the top down
        for (separator, _) in path.match_indices('/') {
            let folder = &path[..separator];
            let folder_path = Path::new(&absolute[..separator + 1]);
            if chain_ignores(chain.iter().copied(), folder_path, true) {
                return true;
            }
            chain.extend(self.matchers.get(folder));
        }
        chain_ignores(chain.iter().copied(), Path::new(&absolute), false)
    }
}
