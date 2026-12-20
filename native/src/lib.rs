//! The first phase of import-integrity-lint, in Rust: reads and parses files on
//! every core, and records what `computeFileDetails` in
//! `src/module/computeBaseInfo.ts` records for each one. `src/native/decode.ts`
//! turns the result back into the same objects.
//!
//! This file is a port of that TypeScript function, and has to give the same
//! answer for every file. Where the two could drift apart, a comment says what
//! the TypeScript side does.

mod gitignore;
mod listing;

use std::fs;

use napi::bindgen_prelude::Uint32Array;
use napi_derive::napi;
use oxc_allocator::Allocator;
use oxc_ast::ast::{Expression, ModuleExportName, Program, Statement};
use oxc_parser::{ParseOptions, Parser};
use oxc_span::{GetSpan, SourceType, Span};
use oxc_syntax::module_record::{
    ExportEntry, ExportExportName, ExportImportName, ExportLocalName, ImportImportName,
    ModuleRecord,
};
use rayon::prelude::*;
use rustc_hash::FxHashMap;

// What a file turned out to be. These values, the order of the sections and
// the fields of each record are the wire format, which `src/native/decode.ts`
// reads.
const FILE_UNPARSEABLE: u32 = 0;
const FILE_CODE: u32 = 1;
const FILE_ERROR: u32 = 2;

const SINGLE_IMPORTS: usize = 0;
const BARREL_IMPORTS: usize = 1;
const DYNAMIC_IMPORTS: usize = 2;
const SIDE_EFFECT_IMPORTS: usize = 3;
const SINGLE_REEXPORTS: usize = 4;
const BARREL_REEXPORTS: usize = 5;
const EXPORTS: usize = 6;
const SECTION_COUNT: usize = 7;

/// Numbers and strings, written in the order the decoder reads them. Strings
/// are kept apart from numbers: `text` holds them end to end, and `lengths`
/// holds the byte length of each.
#[derive(Default)]
struct Records {
    numbers: Vec<u32>,
    text: String,
    lengths: Vec<u32>,
}

impl Records {
    fn number(&mut self, value: u32) {
        self.numbers.push(value);
    }

    fn flag(&mut self, value: bool) {
        self.numbers.push(u32::from(value));
    }

    fn string(&mut self, value: &str) {
        self.text.push_str(value);
        self.lengths.push(value.len() as u32);
    }

    fn clear(&mut self) {
        self.numbers.clear();
        self.text.clear();
        self.lengths.clear();
    }

    fn append(&mut self, other: &Records) {
        self.numbers.extend_from_slice(&other.numbers);
        self.text.push_str(&other.text);
        self.lengths.extend_from_slice(&other.lengths);
    }
}

/// One of a file's seven lists of statements, such as its single imports.
#[derive(Default)]
struct Section {
    count: u32,
    records: Records,
}

/// What one thread reuses from file to file, so that a file costs no
/// allocations beyond its own result. `Allocator` is the arena the parser
/// builds a syntax tree in. Resetting it frees the whole tree at once.
#[derive(Default)]
struct Scratch {
    allocator: Allocator,
    sections: [Section; SECTION_COUNT],
}

/// JavaScript counts positions in UTF-16 code units, and Rust in UTF-8 bytes.
/// The two agree up to the first character outside ASCII.
struct Utf16Offsets {
    /// For each character outside ASCII, in order: the byte offset just past
    /// it, and how many more bytes than UTF-16 units the text up to there
    /// takes. Empty for an ASCII file.
    shifts: Vec<(u32, u32)>,
}

impl Utf16Offsets {
    fn new(source: &str) -> Self {
        let mut shifts = Vec::new();
        if !source.is_ascii() {
            let mut shift = 0u32;
            for (index, character) in source.char_indices() {
                let bytes = character.len_utf8() as u32;
                if bytes > 1 {
                    shift += bytes - character.len_utf16() as u32;
                    shifts.push((index as u32 + bytes, shift));
                }
            }
        }
        Self { shifts }
    }

    fn convert(&self, byte_offset: u32) -> u32 {
        // The number of non-ASCII characters that end at or before the offset
        let before = self.shifts.partition_point(|&(end, _)| end <= byte_offset);
        if before == 0 {
            byte_offset
        } else {
            byte_offset - self.shifts[before - 1].1
        }
    }
}

/// Writes one file's records, with every position converted for JavaScript.
struct Writer<'s> {
    sections: &'s mut [Section; SECTION_COUNT],
    offsets: Utf16Offsets,
}

impl Writer<'_> {
    fn begin(&mut self, section: usize) -> &mut Records {
        self.sections[section].count += 1;
        &mut self.sections[section].records
    }

    fn range(&mut self, section: usize, span: Span) {
        let start = self.offsets.convert(span.start);
        let end = self.offsets.convert(span.end);
        let records = &mut self.sections[section].records;
        records.number(start);
        records.number(end);
    }
}

/// The language a file is parsed as, as `parseSync` in oxc's Node binding
/// works it out from the options `computeFileDetails` passes: JSX for a
/// JavaScript extension, the extension's own language otherwise, and always as
/// a module.
fn source_type_of(path: &str) -> SourceType {
    let is_javascript = [".js", ".jsx", ".mjs", ".cjs"]
        .iter()
        .any(|extension| path.ends_with(extension));
    let language = if is_javascript {
        SourceType::unambiguous().with_jsx(true)
    } else {
        SourceType::from_path(path).unwrap_or_default()
    };
    language.with_module(true)
}

/// The options oxc's Node binding parses with by default.
fn parse_options() -> ParseOptions {
    ParseOptions {
        enable_ident_hashes: false,
        ..ParseOptions::default()
    }
}

/// The range from the first name an entry writes to the last, or `None` when
/// it writes none (`export * from './a'`).
fn names_range(names: [Option<Span>; 3]) -> Option<Span> {
    let mut range: Option<Span> = None;
    for name in names.into_iter().flatten() {
        range = Some(match range {
            None => name,
            Some(range) => Span::new(range.start.min(name.start), range.end.max(name.end)),
        });
    }
    range
}

fn import_name_span(name: &ImportImportName) -> Option<Span> {
    match name {
        ImportImportName::Name(name) => Some(name.span),
        ImportImportName::NamespaceObject => None,
        ImportImportName::Default(span) | ImportImportName::Source(span) => Some(*span),
    }
}

fn export_import_name_span(name: &ExportImportName) -> Option<Span> {
    match name {
        ExportImportName::Name(name) => Some(name.span),
        ExportImportName::Source(span) => Some(*span),
        ExportImportName::All | ExportImportName::AllButDefault | ExportImportName::Null => None,
    }
}

fn export_local_name_span(name: &ExportLocalName) -> Option<Span> {
    match name {
        ExportLocalName::Name(name) | ExportLocalName::Default(name) => Some(name.span),
        ExportLocalName::Null => None,
    }
}

/// The top-level statement holding a position.
fn top_level_statement<'p, 'a>(
    program: &'p Program<'a>,
    position: u32,
) -> Result<&'p Statement<'a>, String> {
    program
        .body
        .iter()
        .find(|statement| {
            let span = statement.span();
            span.start <= position && position < span.end
        })
        .ok_or_else(|| String::from("Could not find the statement of an export"))
}

/// The local name in the export specifier at a position, which is the alias
/// of the import that an export of an imported name passes on.
fn indirect_export_alias<'a>(
    statement: &Statement<'a>,
    position: u32,
) -> Result<Option<&'a str>, String> {
    let Statement::ExportNamedDeclaration(declaration) = statement else {
        return Ok(None);
    };
    let specifier = declaration
        .specifiers
        .iter()
        .find(|specifier| specifier.span.start <= position && position < specifier.span.end);
    match specifier.map(|specifier| &specifier.local) {
        None => Ok(None),
        Some(ModuleExportName::StringLiteral(_)) => Err(String::from(
            "An export of an import has a string local name",
        )),
        Some(ModuleExportName::IdentifierName(name)) => Ok(Some(name.name.as_str())),
        Some(ModuleExportName::IdentifierReference(name)) => Ok(Some(name.name.as_str())),
    }
}

/// The specifier of a dynamic import, when it is written as a string literal.
/// The module record gives only the position of the argument, so its text is
/// parsed again by itself, as the TypeScript side does.
fn dynamic_import_specifier<'a>(
    allocator: &'a Allocator,
    argument: &'a str,
) -> Result<Option<&'a str>, String> {
    let source_type = SourceType::from_path("specifier.ts").unwrap_or_default();
    let parsed = Parser::new(allocator, argument, source_type)
        .with_options(parse_options())
        .parse();
    // A program that is one string literal holds it as a directive, where the
    // TypeScript side sees it as the only statement
    let statements = parsed.program.directives.len() + parsed.program.body.len();
    if !parsed.diagnostics.is_empty() || statements != 1 {
        return Err(format!("Error reparsing \"{argument}\""));
    }
    // `as_str` gives nothing for a string that holds half of a surrogate pair,
    // which UTF-8 can't express. Such a specifier counts as not static here.
    if let Some(directive) = parsed.program.directives.first() {
        return Ok(directive.expression.value.as_str());
    }
    if let Some(Statement::ExpressionStatement(statement)) = parsed.program.body.first() {
        if let Expression::StringLiteral(literal) = &statement.expression {
            return Ok(literal.value.as_str());
        }
    }
    Ok(None)
}

/// Records a file's imports and exports into the scratch sections. Returns
/// `Ok(false)` for a file the parser rejects.
fn extract_statements<'a>(
    allocator: &'a Allocator,
    sections: &mut [Section; SECTION_COUNT],
    path: &str,
    source: &'a str,
) -> Result<bool, String> {
    let parsed = Parser::new(allocator, source, source_type_of(path))
        .with_options(parse_options())
        .parse();
    if !parsed.diagnostics.is_empty() {
        return Ok(false);
    }
    let record: &ModuleRecord = &parsed.module_record;
    let mut writer = Writer {
        sections,
        offsets: Utf16Offsets::new(source),
    };

    // Import statements, in source order. Each is one request of the module
    // it names.
    let mut import_statements: Vec<(Span, Span, &str)> = Vec::new();
    for (specifier, requests) in record.requested_modules.iter() {
        for request in requests.iter().filter(|request| request.is_import) {
            import_statements.push((request.statement_span, request.span, specifier.as_str()));
        }
    }
    import_statements.sort_unstable_by_key(|(statement, _, _)| statement.start);

    for &(statement, specifier_span, specifier) in &import_statements {
        let entries = || {
            record
                .import_entries
                .iter()
                .filter(move |entry| entry.statement_span == statement)
        };

        // An import that binds none of the module's exports: a side effect
        // import, or a source phase import
        if entries().all(|entry| matches!(entry.import_name, ImportImportName::Source(_))) {
            writer.begin(SIDE_EFFECT_IMPORTS).string(specifier);
            writer.range(SIDE_EFFECT_IMPORTS, statement);
            writer.range(SIDE_EFFECT_IMPORTS, specifier_span);
            continue;
        }

        for entry in entries() {
            let symbol = names_range([
                import_name_span(&entry.import_name),
                Some(entry.local_name.span),
                None,
            ])
            .ok_or("An import or export entry writes no name")?;
            let alias = entry.local_name.name.as_str();

            let section = if matches!(entry.import_name, ImportImportName::NamespaceObject) {
                let records = writer.begin(BARREL_IMPORTS);
                records.string(specifier);
                records.string(alias);
                BARREL_IMPORTS
            } else {
                let name = match &entry.import_name {
                    ImportImportName::Default(_) => "default",
                    ImportImportName::Name(name) => name.name.as_str(),
                    _ => "",
                };
                if name.is_empty() {
                    return Err(String::from("importName is undefined"));
                }
                let records = writer.begin(SINGLE_IMPORTS);
                records.string(specifier);
                records.string(name);
                records.string(alias);
                SINGLE_IMPORTS
            };
            writer.range(section, statement);
            writer.range(section, specifier_span);
            writer.range(section, symbol);
            writer.sections[section].records.flag(entry.is_type);
        }
    }

    for import in record.dynamic_imports.iter() {
        let argument =
            &source[import.module_request.start as usize..import.module_request.end as usize];
        let specifier = dynamic_import_specifier(allocator, argument)?;
        let records = writer.begin(DYNAMIC_IMPORTS);
        records.flag(specifier.is_some());
        if let Some(specifier) = specifier {
            records.string(specifier);
        }
        writer.range(DYNAMIC_IMPORTS, import.span);
        writer.range(DYNAMIC_IMPORTS, import.module_request);
    }

    // The parser files an export of an imported name (`import fs from 'fs';
    // export { fs }`) as a re-export of the imported module. Its module
    // request is an import statement's specifier, which a written
    // `export ... from` never is.
    let import_specifier_starts: Vec<u32> = import_statements
        .iter()
        .map(|(_, specifier_span, _)| specifier_span.start)
        .collect();

    // Export entries in source order of their statements. Within a statement
    // they keep the order oxc's Node binding gives them: local exports, then
    // indirect ones, then `export *`.
    let mut export_entries: Vec<&ExportEntry> = record
        .local_export_entries
        .iter()
        .chain(record.indirect_export_entries.iter())
        .chain(record.star_export_entries.iter())
        .collect();
    // A stable sort, so entries of one statement stay in that order
    export_entries.sort_by_key(|entry| entry.statement_span.start);

    // Exports are de-duplicated before they are written, so they are held here
    struct Export<'a> {
        name: &'a str,
        is_type: bool,
        statement: Span,
        symbol: Span,
        alias: Option<&'a str>,
    }
    let mut exports: Vec<Export> = Vec::new();

    for entry in export_entries {
        let is_export_of_import = entry
            .module_request
            .as_ref()
            .is_some_and(|request| import_specifier_starts.contains(&request.span.start));
        let export_of_import_statement = if is_export_of_import {
            Some(top_level_statement(&parsed.program, entry.span.start)?)
        } else {
            None
        };
        let statement = match export_of_import_statement {
            Some(statement) => statement.span(),
            None => entry.statement_span,
        };
        // An exported import's entry spans its specifier in the export
        // statement, but its imported name points into the import statement,
        // so the names can't give its range
        let names = if is_export_of_import {
            Some(entry.span)
        } else {
            names_range([
                export_import_name_span(&entry.import_name),
                export_local_name_span(&entry.local_name),
                entry.export_name.span(),
            ])
        };
        let symbol = || names.ok_or("An import or export entry writes no name");

        match &entry.module_request {
            // A re-export
            Some(request) if !is_export_of_import => {
                let specifier = request.name.as_str();
                let is_barrel = matches!(
                    entry.import_name,
                    ExportImportName::All | ExportImportName::AllButDefault
                );
                if is_barrel {
                    // Only `export * as name` writes a name
                    let name = match &entry.export_name {
                        ExportExportName::Name(name) => Some(name.name.as_str()),
                        _ => None,
                    };
                    let symbol = match name {
                        Some(_) => Some(symbol()?),
                        None => None,
                    };
                    let records = writer.begin(BARREL_REEXPORTS);
                    records.string(specifier);
                    records.flag(name.is_some());
                    if let Some(name) = name {
                        records.string(name);
                    }
                    writer.range(BARREL_REEXPORTS, statement);
                    writer.range(BARREL_REEXPORTS, request.span);
                    writer.range(BARREL_REEXPORTS, symbol.unwrap_or_default());
                    writer.sections[BARREL_REEXPORTS]
                        .records
                        .flag(entry.is_type);
                } else {
                    let import_name = match &entry.import_name {
                        ExportImportName::Name(name) => name.name.as_str(),
                        _ => "",
                    };
                    if import_name.is_empty() {
                        return Err(String::from("importName is undefined"));
                    }
                    let export_name = match &entry.export_name {
                        ExportExportName::Name(name) => name.name.as_str(),
                        _ => "",
                    };
                    if export_name.is_empty() {
                        return Err(String::from("exportName is undefined"));
                    }
                    let symbol = symbol()?;
                    let records = writer.begin(SINGLE_REEXPORTS);
                    records.string(specifier);
                    records.string(import_name);
                    records.string(export_name);
                    writer.range(SINGLE_REEXPORTS, statement);
                    writer.range(SINGLE_REEXPORTS, request.span);
                    writer.range(SINGLE_REEXPORTS, symbol);
                    writer.sections[SINGLE_REEXPORTS]
                        .records
                        .flag(entry.is_type);
                }
            }
            // An export of this file's own
            _ => {
                let name = match &entry.export_name {
                    ExportExportName::Default(_) => "default",
                    ExportExportName::Name(name) => name.name.as_str(),
                    ExportExportName::Null => "",
                };
                if name.is_empty() {
                    return Err(String::from("exportName is undefined"));
                }
                // Only an export specifier passes on an imported binding
                // itself. An export of a source phase import names no import
                // entry to link to.
                let alias = match export_of_import_statement {
                    Some(statement)
                        if !matches!(entry.import_name, ExportImportName::Source(_)) =>
                    {
                        indirect_export_alias(statement, entry.span.start)?
                    }
                    _ => None,
                };
                exports.push(Export {
                    name,
                    is_type: entry.is_type,
                    statement,
                    symbol: symbol()?,
                    alias,
                });
            }
        }
    }

    // De-dupe exports of one name and kind, which TypeScript merges into one,
    // keeping the last, which for overloads is the implementation
    let mut seen: Vec<(&str, bool)> = Vec::new();
    let mut kept: Vec<&Export> = Vec::with_capacity(exports.len());
    for export in exports.iter().rev() {
        let key = (export.name, export.is_type);
        if !seen.contains(&key) {
            seen.push(key);
            kept.push(export);
        }
    }
    for export in kept.into_iter().rev() {
        let records = writer.begin(EXPORTS);
        records.string(export.name);
        records.flag(export.alias.is_some());
        if let Some(alias) = export.alias {
            records.string(alias);
        }
        writer.range(EXPORTS, export.statement);
        writer.range(EXPORTS, export.symbol);
        writer.sections[EXPORTS].records.flag(export.is_type);
    }

    Ok(true)
}

/// One file's result in the wire format: what it is, then for parsed code the
/// size of each section and the sections themselves.
fn extract(scratch: &mut Scratch, path: &str, source: &str) -> Records {
    scratch.allocator.reset();
    for section in &mut scratch.sections {
        section.count = 0;
        section.records.clear();
    }

    let mut result = Records::default();
    match extract_statements(&scratch.allocator, &mut scratch.sections, path, source) {
        Ok(true) => {
            result.number(FILE_CODE);
            for section in &scratch.sections {
                result.number(section.count);
            }
            for section in &scratch.sections {
                result.append(&section.records);
            }
        }
        Ok(false) => result.number(FILE_UNPARSEABLE),
        Err(message) => {
            result.number(FILE_ERROR);
            result.string(&message);
        }
    }
    result
}

/// Reads a file as Node.js reads one as UTF-8: bytes that aren't valid UTF-8
/// become U+FFFD, and a byte order mark stays in the text.
fn extract_file(scratch: &mut Scratch, path: &str) -> Records {
    match fs::read(path) {
        Ok(bytes) => {
            let source = match String::from_utf8(bytes) {
                Ok(source) => source,
                Err(error) => String::from_utf8_lossy(error.as_bytes()).into_owned(),
            };
            extract(scratch, path, &source)
        }
        Err(error) => {
            let mut result = Records::default();
            result.number(FILE_ERROR);
            result.string(&format!("Could not read {path}: {error}"));
            result
        }
    }
}

/// Appends a string to a JSON array under construction.
fn push_json_string(json: &mut String, value: &str) {
    json.push('"');
    for character in value.chars() {
        match character {
            '"' => json.push_str("\\\""),
            '\\' => json.push_str("\\\\"),
            control if (control as u32) < 0x20 => {
                json.push_str(&format!("\\u{:04x}", control as u32));
            }
            other => json.push(other),
        }
    }
    json.push('"');
}

/// The result handed to JavaScript.
#[napi(object)]
pub struct Extracted {
    /// Every file's numbers, in the order the files were given
    pub numbers: Uint32Array,
    /// For each string a record refers to, in order: its index in `strings`
    pub string_ids: Uint32Array,
    /// A JSON array of the distinct strings
    pub strings: String,
}

/// Joins the files' results, giving each distinct string one index.
fn join(files: &[Records]) -> Extracted {
    let mut numbers: Vec<u32> =
        Vec::with_capacity(files.iter().map(|file| file.numbers.len()).sum());
    let mut string_ids: Vec<u32> =
        Vec::with_capacity(files.iter().map(|file| file.lengths.len()).sum());
    // The keys borrow from the files' text, so no string is copied to be looked up
    let mut ids: FxHashMap<&str, u32> = FxHashMap::default();
    let mut strings = String::from("[");

    for file in files {
        numbers.extend_from_slice(&file.numbers);
        let mut start = 0usize;
        for &length in &file.lengths {
            let end = start + length as usize;
            let value = &file.text[start..end];
            start = end;
            let next_id = ids.len() as u32;
            let id = *ids.entry(value).or_insert_with(|| {
                if next_id > 0 {
                    strings.push(',');
                }
                push_json_string(&mut strings, value);
                next_id
            });
            string_ids.push(id);
        }
    }
    strings.push(']');

    Extracted {
        numbers: numbers.into(),
        string_ids: string_ids.into(),
        strings,
    }
}

/// Reads and extracts the given files, on every core. `paths` holds the file
/// paths separated by NUL characters, which no path contains. The result
/// lists the files in the order given.
#[napi]
pub fn extract_files(paths: String) -> Extracted {
    let paths: Vec<&str> = if paths.is_empty() {
        Vec::new()
    } else {
        paths.split('\0').collect()
    };
    // `map_init` gives each worker thread one `Scratch` for all its files
    let files: Vec<Records> = paths
        .par_iter()
        .map_init(Scratch::default, |scratch, path| {
            extract_file(scratch, path)
        })
        .collect();
    join(&files)
}

/// Extracts one file from text the caller holds, such as an editor's unsaved
/// contents.
#[napi]
pub fn extract_source(path: String, source: String) -> Extracted {
    let mut scratch = Scratch::default();
    join(&[extract(&mut scratch, &path, &source)])
}
