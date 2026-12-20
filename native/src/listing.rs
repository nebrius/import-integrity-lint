//! Lists a package's files on every core, and decides which of them the
//! analysis leaves out. A port of `getFilesSync` and `isFileIgnored` in
//! `src/util/files.ts`, which has to give the same list in the same order.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use ignore::gitignore::Gitignore;
use napi::bindgen_prelude::Uint8Array;
use napi_derive::napi;
use rayon::prelude::*;

use crate::gitignore::{build_matcher, chain_ignores};

/// Folders left out whatever the ignore patterns say, along with every name
/// that starts with a dot, unless `defaultIgnoreOverrides` names them.
const DEFAULT_IGNORE_DIRECTORIES: [&str; 4] = ["node_modules", "dist", "build", "out"];

/// An `ignorePatterns` or `ignoreOverridePatterns` setting: patterns in
/// `.gitignore` syntax, relative to `dir`.
#[napi(object)]
pub struct IgnorePatterns {
    pub dir: String,
    pub contents: String,
}

#[napi(object)]
pub struct ListFilesOptions {
    pub root: String,
    pub default_ignore_overrides: Vec<String>,
    pub ignore_patterns: Vec<IgnorePatterns>,
    pub ignore_override_patterns: Vec<IgnorePatterns>,
}

#[napi(object)]
pub struct Listing {
    /// Every file below the root that isn't in a folder ignored by default,
    /// in the order the TypeScript listing gives, separated by NUL characters
    pub paths: String,
    /// For each path: 1 when the analysis leaves the file out
    pub ignored: Uint8Array,
}

struct PatternSet {
    dir: PathBuf,
    matcher: Gitignore,
}

/// Where a folder stands with one pattern set.
#[derive(Clone, Copy, PartialEq)]
enum SetState {
    /// The folder is outside the set's `dir`, so the set says nothing
    Outside,
    /// Inside, with no folder from `dir` down to this one matched
    Inside,
    /// This folder, or one above it, is matched, which settles everything in it
    Matched,
}

/// The `.gitignore` files that apply in a folder, deepest first. A linked
/// list, since every folder shares the files of the folders above it.
/// `Arc` is a reference-counted pointer that threads can share.
struct GitignoreChain {
    matcher: Gitignore,
    above: Option<Arc<GitignoreChain>>,
}

fn chain_matchers(chain: &Option<Arc<GitignoreChain>>) -> Vec<&Gitignore> {
    let mut matchers = Vec::new();
    let mut next = chain;
    while let Some(link) = next {
        matchers.push(&link.matcher);
        next = &link.above;
    }
    // Topmost first, the order `chain_ignores` takes
    matchers.reverse();
    matchers
}

/// What a folder inherits from the folders above it.
#[derive(Clone)]
struct FolderState {
    gitignores: Option<Arc<GitignoreChain>>,
    /// This folder, or one above it, is ignored by a `.gitignore`
    is_gitignored: bool,
    ignore_sets: Vec<SetState>,
    override_sets: Vec<SetState>,
}

/// A folder's files, in order, as they are handed to JavaScript.
#[derive(Default)]
struct Listed {
    /// Each path followed by a NUL character
    paths: String,
    ignored: Vec<u8>,
}

struct Lister {
    default_ignore_overrides: Vec<String>,
    ignore_sets: Vec<PatternSet>,
    override_sets: Vec<PatternSet>,
    /// A folder above the root, or the root itself, is ignored by default, so
    /// every file is
    is_root_default_ignored: bool,
}

/// JavaScript compares strings by UTF-16 code units, and the listing is
/// sorted with that comparison.
fn compare_as_javascript(a: &str, b: &str) -> std::cmp::Ordering {
    if a.is_ascii() && b.is_ascii() {
        a.cmp(b)
    } else {
        a.encode_utf16().cmp(b.encode_utf16())
    }
}

fn read_text(path: &Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn folder_names(folder: &Path) -> io::Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(folder)? {
        // A name that isn't valid UTF-8 can't be handed to JavaScript intact
        if let Ok(name) = entry?.file_name().into_string() {
            names.push(name);
        }
    }
    Ok(names)
}

impl Lister {
    fn is_default_ignored_segment(&self, segment: &str) -> bool {
        !self
            .default_ignore_overrides
            .iter()
            .any(|name| name == segment)
            && (segment.starts_with('.') || DEFAULT_IGNORE_DIRECTORIES.contains(&segment))
    }

    /// A set's state for a folder inside the folder that has `state`.
    fn enter_set(set: &PatternSet, state: SetState, folder: &Path) -> SetState {
        match state {
            SetState::Matched => SetState::Matched,
            // The set's own folder holds its patterns, and isn't tested by them
            SetState::Outside if folder == set.dir => SetState::Inside,
            SetState::Outside => SetState::Outside,
            SetState::Inside if set.matcher.matched(folder, true).is_ignore() => SetState::Matched,
            SetState::Inside => SetState::Inside,
        }
    }

    fn set_matches(set: &PatternSet, state: SetState, file: &Path) -> bool {
        match state {
            SetState::Outside => false,
            SetState::Matched => true,
            SetState::Inside => set.matcher.matched(file, false).is_ignore(),
        }
    }

    fn enter_folder(&self, state: &FolderState, folder: &Path) -> FolderState {
        let is_gitignored = state.is_gitignored
            || chain_ignores(chain_matchers(&state.gitignores).into_iter(), folder, true);
        FolderState {
            gitignores: state.gitignores.clone(),
            is_gitignored,
            ignore_sets: self
                .ignore_sets
                .iter()
                .zip(&state.ignore_sets)
                .map(|(set, &set_state)| Self::enter_set(set, set_state, folder))
                .collect(),
            override_sets: self
                .override_sets
                .iter()
                .zip(&state.override_sets)
                .map(|(set, &set_state)| Self::enter_set(set, set_state, folder))
                .collect(),
        }
    }

    /// Whether the analysis leaves out a file in the folder that has `state`:
    /// ignored by default, else by `ignorePatterns` or a `.gitignore`, unless
    /// `ignoreOverridePatterns` brings it back.
    fn is_file_ignored(&self, state: &FolderState, file: &Path, name: &str) -> bool {
        if self.is_root_default_ignored || self.is_default_ignored_segment(name) {
            return true;
        }
        let overridden = self
            .override_sets
            .iter()
            .zip(&state.override_sets)
            .any(|(set, &set_state)| Self::set_matches(set, set_state, file));
        if overridden {
            return false;
        }
        let ignored = self
            .ignore_sets
            .iter()
            .zip(&state.ignore_sets)
            .any(|(set, &set_state)| Self::set_matches(set, set_state, file));
        if ignored {
            return true;
        }
        state.is_gitignored
            || chain_ignores(chain_matchers(&state.gitignores).into_iter(), file, false)
    }

    /// Lists a folder's files and those of the folders in it, sorted by name,
    /// with each subfolder's files in the subfolder's place.
    fn list_folder(&self, folder: &str, mut state: FolderState) -> io::Result<Listed> {
        enum Item {
            File { path: String, is_ignored: bool },
            Folder(String),
        }

        let mut entries: Vec<(String, fs::FileType)> = Vec::new();
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            if let Ok(name) = entry.file_name().into_string() {
                entries.push((name, entry.file_type()?));
            }
        }
        entries.sort_unstable_by(|(a, _), (b, _)| compare_as_javascript(a, b));

        // This folder's own .gitignore applies to everything in it. Inside an
        // ignored folder nothing can be brought back, so the file isn't read.
        let has_gitignore = entries
            .iter()
            .any(|(name, file_type)| name == ".gitignore" && !file_type.is_dir());
        if has_gitignore && !state.is_gitignored {
            if let Some(text) = read_text(&Path::new(folder).join(".gitignore")) {
                state.gitignores = Some(Arc::new(GitignoreChain {
                    matcher: build_matcher(Path::new(folder), &text),
                    above: state.gitignores.take(),
                }));
            }
        }

        let mut items: Vec<Item> = Vec::with_capacity(entries.len());
        for (name, file_type) in entries {
            let path = format!("{folder}/{name}");
            if file_type.is_dir() {
                if !self.is_default_ignored_segment(&name) {
                    items.push(Item::Folder(path));
                }
                continue;
            }
            // A link to a folder isn't followed, and isn't a file either. A
            // link to nothing is left out.
            if file_type.is_symlink() {
                match fs::metadata(&path) {
                    Ok(target) if !target.is_dir() => {}
                    _ => continue,
                }
            }
            let is_ignored = self.is_file_ignored(&state, Path::new(&path), &name);
            items.push(Item::File { path, is_ignored });
        }

        // The subfolders are listed in parallel. `par_iter` hands them to
        // rayon's thread pool, and `collect` keeps their order.
        let folders: Vec<&String> = items
            .iter()
            .filter_map(|item| match item {
                Item::Folder(path) => Some(path),
                Item::File { .. } => None,
            })
            .collect();
        let mut listed_folders = folders
            .par_iter()
            .map(|path| self.list_folder(path, self.enter_folder(&state, Path::new(path))))
            .collect::<io::Result<Vec<Listed>>>()?
            .into_iter();

        let mut listed = Listed::default();
        for item in &items {
            match item {
                Item::File { path, is_ignored } => {
                    listed.paths.push_str(path);
                    listed.paths.push('\0');
                    listed.ignored.push(u8::from(*is_ignored));
                }
                Item::Folder(_) => {
                    if let Some(folder) = listed_folders.next() {
                        listed.paths.push_str(&folder.paths);
                        listed.ignored.extend_from_slice(&folder.ignored);
                    }
                }
            }
        }
        Ok(listed)
    }
}

fn pattern_sets(settings: Vec<IgnorePatterns>) -> Vec<PatternSet> {
    settings
        .into_iter()
        .map(|setting| PatternSet {
            matcher: build_matcher(Path::new(&setting.dir), &setting.contents),
            dir: PathBuf::from(setting.dir),
        })
        .collect()
}

/// A set's state for the root: the root is tested as each folder from the
/// set's `dir` down to it is.
fn root_set_state(set: &PatternSet, root: &Path) -> SetState {
    let Ok(below) = root.strip_prefix(&set.dir) else {
        return SetState::Outside;
    };
    let mut state = SetState::Inside;
    let mut folder = set.dir.clone();
    for component in below.components() {
        folder.push(component);
        state = Lister::enter_set(set, state, &folder);
    }
    state
}

fn list(options: ListFilesOptions) -> io::Result<Listing> {
    let root = PathBuf::from(&options.root);
    let mut lister = Lister {
        default_ignore_overrides: options.default_ignore_overrides,
        ignore_sets: pattern_sets(options.ignore_patterns),
        override_sets: pattern_sets(options.ignore_override_patterns),
        is_root_default_ignored: false,
    };
    lister.is_root_default_ignored = options
        .root
        .split('/')
        .any(|segment| !segment.is_empty() && lister.is_default_ignored_segment(segment));

    // Walk up to the folder that holds `.git`, or to the top of the file
    // system, noting each folder that has a .gitignore on the way
    let mut gitignore_root = root.clone();
    let mut folders_with_gitignore: Vec<PathBuf> = Vec::new();
    loop {
        let names = folder_names(&gitignore_root)?;
        if gitignore_root != root && names.iter().any(|name| name == ".gitignore") {
            folders_with_gitignore.push(gitignore_root.clone());
        }
        if names.iter().any(|name| name == ".git") {
            break;
        }
        match gitignore_root.parent() {
            Some(parent) => gitignore_root = parent.to_path_buf(),
            None => break,
        }
    }

    // The .gitignore files above the root, from the top down, testing each
    // folder on the way to the root as they come into force
    let mut gitignores: Option<Arc<GitignoreChain>> = None;
    let mut is_gitignored = false;
    let below_gitignore_root = root.strip_prefix(&gitignore_root).unwrap_or(Path::new(""));
    let mut folder = gitignore_root.clone();
    let mut remaining = below_gitignore_root.components();
    loop {
        if folder != root && folders_with_gitignore.contains(&folder) {
            if let Some(text) = read_text(&folder.join(".gitignore")) {
                gitignores = Some(Arc::new(GitignoreChain {
                    matcher: build_matcher(&folder, &text),
                    above: gitignores.take(),
                }));
            }
        }
        let Some(component) = remaining.next() else {
            break;
        };
        folder.push(component);
        if chain_ignores(chain_matchers(&gitignores).into_iter(), &folder, true) {
            is_gitignored = true;
            break;
        }
    }

    let state = FolderState {
        gitignores,
        is_gitignored,
        ignore_sets: lister
            .ignore_sets
            .iter()
            .map(|set| root_set_state(set, &root))
            .collect(),
        override_sets: lister
            .override_sets
            .iter()
            .map(|set| root_set_state(set, &root))
            .collect(),
    };

    let mut listed = lister.list_folder(&options.root, state)?;
    // Paths are separated by NUL characters, not followed by them
    listed.paths.pop();
    Ok(Listing {
        paths: listed.paths,
        ignored: listed.ignored.into(),
    })
}

/// Lists the files of the package at `root`, and which of them the analysis
/// leaves out.
#[napi]
pub fn list_files(options: ListFilesOptions) -> napi::Result<Listing> {
    list(options)
        .map_err(|error| napi::Error::from_reason(format!("Could not list files: {error}")))
}
