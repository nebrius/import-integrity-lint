# AGENTS.md

This file provides guidance for AI coding agents working in this repository.

## Build, Test, and Lint Commands

```bash
# Build the TypeScript project
npm run build

# Run tests with coverage
npm run test

# Run linting (chains lint:eslint then lint:oxlint; lint:eslint:fix is also available)
npm run lint

# Format code with Prettier
npm run format
```

## Project Architecture

### Core Algorithm

The plugin uses a pipelined algorithm for analyzing imports/exports. See the [Algorithm section in README.md](README.md#algorithm) for detailed phase descriptions.

**Implementation location:** `src/module/`

- `computeBaseInfo.ts` - Phase 1: per-file AST analysis using oxc-parser
- `computeResolvedInfo.ts` - Phase 2: module specifier resolution
- `computeAnalyzedInfo.ts` - Phase 3: import graph analysis
- `computeRepoInfo.ts` - Phase 4: repo / monorepo-wide package discovery
- `module.ts` - Orchestrates the phases and manages caching

### Caching Behavior

See [mode configuration in README.md](README.md#mode) for details on caching modes.

**Important for development:**

- Caching is disabled when running `npm run lint` (uses `one-shot` mode via auto-detection)
- Caching is enabled but file watching is disabled in tests (tests explicitly set `mode: 'fix'` in settings)
- The `fix` and `editor` modes enable caching for file updates, but only `editor` mode enables file watching
- In `editor` mode, two paths update the cache. The editor path (`updateCacheForFile`) runs on each lint, with the editor's unsaved text. The file watcher sync (`updateCacheFromFileSystem`) reads a file from disk only when it changed after the editor's last parse. So the editor's text usually wins, and the disk wins after an outside change, such as a branch switch, until the file is linted again. No ordering is right in every case, so this bias toward the editor is a deliberate trade-off. Don't add machinery to decide which version is right. A short window where the cache disagrees with what the user sees is accepted.
- Edits reach the cache both ways. A person typing in an editor goes through the editor path, and an AI agent's edit goes through the sync, since agents write files directly. Both paths have to be correct, and neither is a fallback for the other.
- The two paths differ in cost. The editor path runs about once per keystroke, so it has to stay cheap. A change that only moves statements copies their new positions instead of rebuilding the import graph. The sync runs once per change on disk, so it rebuilds the graph without telling the two apart.

### Project Structure

```
src/
├── module/          # Core algorithm implementation (pipeline + orchestrator)
├── rules/           # ESLint rule implementations (one directory per rule)
├── settings/        # Configuration parsing and validation
├── types/           # TypeScript type definitions for each phase
│   ├── base.ts      # Types for Phase 1
│   ├── resolved.ts  # Types for Phase 2
│   └── analyzed.ts  # Types for Phase 3
└── util/            # Shared utilities
```

The canonical list of rules lives in [src/plugin.ts](src/plugin.ts) and is documented in [README.md#rules](README.md#rules). Each rule directory is named after its published rule name (e.g. `no-cycle/`, `no-unused-exports/`) and contains a `rule.ts` implementation, a `README.md`, and an `__test__/` directory.

### Testing Patterns

- Tests are located in `__test__` directories alongside the code they test
- Rule tests use `@typescript-eslint/rule-tester`
- Test projects for integration tests are in `__test__/project/` subdirectories
- A test that writes files on disk works on a copy of its project (`copyTestProject` in `src/__test__/util.ts`) or in a temp folder, since test files run in parallel and other ones read the checked-in test projects

### Key Dependencies

- **oxc-parser**: Rust-based JavaScript/TypeScript parser for performance
- **zod v4**: Schema validation with native `toJSONSchema()` for ESLint rule schemas
- **@typescript-eslint/utils**: ESLint rule creation utilities

## Common Development Tasks

### Adding a New Rule

See [Creating new rules](README.md#creating-new-rules) for detailed documentation.

1. Create a new directory under `src/rules/` named after the published rule name (e.g. `src/rules/no-foo-bar/`)
2. Implement the rule in `rule.ts` using `createRule` from `src/rules/util.ts`
3. Use `getESMInfo(context)` to access parsed import/export information, and report through `createReporter(context)` from `src/rules/util.ts`, at the range the problem is about: `moduleSpecifierNodeRange` for a problem with the module a statement names, `symbolNodeRange` for a problem with one name, and `statementNodeRange` for a problem with the statement itself. A statement that names several things has an entry for each name, and the reporter drops the identical reports that a problem with its module gives.
4. Add tests in `__test__/` subdirectory:
   - Create a `project/` directory with sample source files for the rule to analyze
   - Tests point `rootDir` to this project directory (see `TEST_PROJECT_DIR` constant)
   - Test cases reference files within that project (e.g., `FILE_A`, `FILE_B`)
5. Create a README.md in the rule directory following the style of other rules
6. Wire the rule up in `src/plugin.ts`:
   - Register it in `plugin.rules`
   - Add a severity entry in **either** `recommendedConfig.rules` **or** `monorepoRecommendedConfig.rules` — these two configs are mutually exclusive (a rule belongs to one or the other, not both). Single-package rules go in `recommended`; monorepo-specific rules (like `no-unused-package-exports`) go in `monorepoRecommended`.
   - Always add an `'off'` entry in `offConfig.rules` — this config must include **every** rule.
7. Add the rule to the list of rules in [Rules](README.md#rules)

### Working with Function Overloads

TypeScript function overloads are de-duplicated in `computeBaseInfo.ts`. Only the final implementation (not the overload signatures) is tracked as an export.

### Schema Validation

Use zod v4's native `schema.toJSONSchema()` for ESLint rule option schemas. Accept RegExp values with `z.custom<RegExp>(isRegExp)` (`isRegExp` from `node:util/types`), never `z.instanceof(RegExp)`. ESLint `structuredClone`s rule options, and `instanceof` fails for a RegExp made in another realm, where `isRegExp` doesn't. That happened under Jest, which gave each test file a realm of its own. JSON Schema can't represent a RegExp, so for those schemas use the `{ unrepresentable: 'any' }` option.

### Path Handling

Prefer the path helpers in `src/util/files.ts` (and `findModuleFile` in `src/util/code.ts`) to calling `node:path` directly. Path bugs have reached this codebase more than once, from Windows separators to a folder that matched a sibling with a longer name, and the helpers are where those cases were settled. When no helper fits a job that more than one place needs, add one there rather than writing the same expression twice.

The plugin holds paths in two forms, and most mistakes mix them up:

- File paths are native, with `\` on Windows. `getFiles` builds them with `join`, and the resolver matches a candidate against `packageInfo.files` exactly, so a path in any other form names no file.
- Module specifiers, package.json exports and alias keys use `/` on every platform. Convert to that form with `convertToUnixishPath`, `toDotRelativePath` or `splitPathIntoSegments`.

Pitfalls the helpers handle:

- `path.resolve` drops a trailing separator, which is what makes a module path name only a folder. `toAbsoluteAliasTarget` keeps it, and `findModuleFile` reads it.
- `path.join` doesn't treat an absolute second argument as absolute, so it prefixes the base a second time. `toAbsoluteAliasTarget` handles both kinds of target.
- `startsWith` on a folder also matches a sibling whose name starts the same way (`foo-bar/` for `foo/`). Use `isPathWithinDir`.
- A path that holds both `/` and `\` is ambiguous. `convertToUnixishPath` handles it the same way everywhere.
