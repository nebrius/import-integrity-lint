# Performance findings on the 3.0.0 development build

Measured on 2026-12-13 against the four benchmark forks (VS Code, Astro, Next.js, Kibana) with the build on `main`. Three places account for the time that looks avoidable:

| # | Finding | Where | Cost on Next.js | Cost on Kibana |
| --- | --- | --- | --- | --- |
| 1 | The alias lookup tests every wildcard alias for each import | `getAliasTarget` in [src/util/alias.ts](src/util/alias.ts#L34) | negligible (few aliases) | 11.7 s of 38.8 s |
| 2 | oxc-parser's wrapper copies the serialized AST for every file, and the plugin rarely reads it | `parseSync` call in [src/module/computeBaseInfo.ts](src/module/computeBaseInfo.ts#L278) | about 0.6 s of 4.05 s | up to 5.1 s of 38.8 s |
| 3 | The ignore check loops over every `.gitignore` for every file | `isFileIgnored` in [src/util/files.ts](src/util/files.ts#L373) | 1.2 s of 4.05 s | 4.2 s of 38.8 s |

Together these are roughly 45% of the analysis time on Next.js and about half on Kibana. Findings 2 and 3 are regressions from the 1.x line. Next.js analysis went from 2.8 s on 1.0.0 to 4.06 s now.

Each "Directions" list below is untested. They are starting points, not recommendations.

## How these were measured

- **Phase timings** are the plugin's own debug output (`debugLogging: true`), from linting one file through ESLint with only `no-cycle` enabled. The plugin builds the whole graph on the first file it lints, so one file exercises the full analysis.
- **CPU profiles** are Node `--cpu-prof` sampling profiles of one run each: a script lints one file through ESLint's Node API with the plugin. "Self" is time in the function's own code. "Inclusive" adds everything it calls.
- **Runs.** VS Code, Astro and Next.js phase timings are medians of three runs. Everything on Kibana is a single run. The machine (Ryzen 5 5600X, 12 threads) was not guaranteed idle, so treat differences of a few percent as noise.
- **Scope.** Only `no-cycle` was enabled. Costs inside other rules are not measured.
- **Kibana setup.** The whole repo is analysed as one package (`packageRootDir` is the repo root), and `@kbn/*` names resolve through the `paths` in its tsconfig.

## Baseline phase timings

All times in ms.

| Repo | Files | Imports | Reexports | Base info | Resolved info | Analyzed info | Total |
| --- | --- | --- | --- | --- | --- | --- | --- |
| VS Code | 7,203 | 122,727 | 432 | 2,141 | 263 | 158 | 2,561 |
| Astro | 6,223 | 13,548 | 474 | 496 | 37 | 17 | 549 |
| Next.js | 26,504 | 28,384 | 694 | 3,918 | 70 | 65 | 4,052 |
| Kibana | 138,081 | 872,302 | 60,679 | 20,917 | 16,272 | 1,659 | 38,848 |

Cost per statement (imports plus reexports), in µs:

| Repo | Resolved info | Analyzed info |
| --- | --- | --- |
| VS Code | 2.1 | 1.3 |
| Astro | 2.6 | 1.2 |
| Next.js | 2.4 | 2.2 |
| Kibana | 17.4 | 1.8 |

Graph analysis scales linearly across all four. Resolution costs seven times more per statement on Kibana than anywhere else, which is finding 1.

End to end on Kibana (one run under Oxlint 1.93, 119,330 files linted): the plugin takes 42.9 s over the Oxlint baseline and finds 6,064 cycles. Oxlint's built-in `import/no-cycle` takes 15.7 s and finds 6,095. The plugin's analysis is 38.8 s of its 42.9 s. The analysis peaked at 3.6 GB of resident memory.

## 1. The alias lookup tests every wildcard alias for each import

**Where.** `getAliasTarget`, [src/util/alias.ts:17-51](src/util/alias.ts#L17-L51). The loop is at lines 34-41. `resolveModuleSpecifier` calls it once per statement for every specifier that is neither relative nor a runtime builtin ([src/module/computeResolvedInfo.ts:158](src/module/computeResolvedInfo.ts#L158)).

**Measured (Kibana profile).** `getAliasTarget` has 11,677 ms of self time, out of 15,911 ms inclusive for `computeResolvedInfo`.

**Cause.** Kibana's tsconfig `paths` produce 3,155 aliases: 1,587 fixed and 1,568 wildcard. A specifier that equals a fixed alias returns at the `Object.hasOwn` check. Every other specifier runs `startsWith` against all 1,568 wildcard prefixes, including specifiers that match no alias at all, such as `react`. I didn't separate the cost of the `startsWith` calls from the cost of enumerating the keys with `for...in`.

How Kibana's 562,498 distinct (file, specifier) pairs go through the function, classified by a script that mirrors its order of checks:

| Outcome | Pairs | Scans all wildcard prefixes |
| --- | --- | --- |
| Relative specifier (lookup not called) | 308,675 | no |
| Node builtin (lookup not called) | 5,186 | no |
| Fixed alias hit | 92,715 | no |
| Wildcard alias hit | 62,833 | yes |
| No alias matches (third party) | 93,068 | yes |
| No static specifier | 21 | no |

So 155,901 pairs (28%) take the full scan. They use only 3,853 distinct specifier strings: 2,914 that hit a wildcard and 939 that match nothing. Resolution runs once per statement (932,981 on Kibana), not once per distinct pair, so the real number of scans is higher than 155,901.

**Constraints the current code documents.** An exact alias wins. Otherwise the wildcard with the longest matching prefix wins, and a shorter one is never tried in its place. A wildcard prefix need not end at a `/` (`lib-*`), although all 1,568 of Kibana's do. A specifier that leaves nothing for the `*` still claims the alias.

**Directions.**

- Cache the result per specifier. It depends only on the specifier and the alias tables, not on the importing file.
- Index the prefixes so a lookup doesn't visit all of them: for example a map probed at each `/` boundary of the specifier, with a short list for prefixes that don't end in `/`.

**Upside.** Up to 11.7 s of 38.8 s on Kibana. The other three repos have few aliases and would not change.

## 2. oxc-parser's wrapper copies the serialized AST for every file

**Where.** The `parseSync` call in `computeFileDetails`, [src/module/computeBaseInfo.ts:278](src/module/computeBaseInfo.ts#L278), and `node_modules/oxc-parser/src-js/wrap.js`.

**Cause.** In oxc-parser 0.106 (used by plugin 1.0.0 and 2.1.0), `wrap` returned lazy getters, so a field cost nothing until read. In 0.161 (used now), `wrap` reads `module`, `comments`, `errors` and `program` out of the native result for every parse. `program` is the whole AST as a JSON string. Only the `JSON.parse` of it stays lazy.

The plugin reads `errors` and `module` for every file. It reads `program` in two places only: `getTopLevelStatementRange` ([line 464](src/module/computeBaseInfo.ts#L464)) and the re-parse of each dynamic import's specifier ([lines 412-428](src/module/computeBaseInfo.ts#L412-L428)).

**Measured (profiles).**

| | 1.0.0 | 2.1.0 | Current |
| --- | --- | --- | --- |
| Next.js: `wrap` self | 25 ms | 27 ms | 864 ms |
| Next.js: `parseSync` inclusive | 1,309 ms | 1,292 ms | 1,692 ms |
| Next.js: lazy `module` getter self (0.106 only) | 127 ms | 137 ms | n/a |
| Kibana: `wrap` self | | | 5,090 ms |
| Kibana: `parseSync` inclusive | | | 10,811 ms |

**Measured (parser alone).** A standalone script parsed Next.js's 20,633 tracked code files with contents read beforehand. Medians of three rounds after a warm-up round, in ms:

| Call | 0.161.0 | 0.106.0 |
| --- | --- | --- |
| Wrapped `parseSync`, read `errors` and `module` (what the plugin does) | 1,624 | 1,390 |
| Native binding, read `errors` and `module` | 948 | 1,366 |
| Native binding, also read `comments` | 1,001 | 1,370 |
| Native binding, also read `program` (the JSON string) | 1,567 | 2,074 |
| Native binding, read nothing | 794 | 1,196 |

Reading `program` costs about 620 ms on 0.161, which is 38% of the plugin's parse time on Next.js. The native parser itself got about 30% faster between the two versions (1,366 ms to 948 ms), but through the wrapper the plugin's usage got 17% slower (1,390 ms to 1,624 ms).

**Why skipping the wrapper is not a safe fix.** The comment in `wrap.js` explains the change: each native getter frees its Rust-side memory when read, and a field that is never read stays alive until a finalizer runs, which needs an event-loop turn after a garbage collection. The plugin's initial scan is one synchronous loop, so nothing would be freed during it.

The benchmark shows this. Its variants that never read `program` kept every result alive, and the process reached 16.5 GB of resident memory on 0.161 and 21.6 GB on 0.106. That works out to roughly 65 KB per parsed file, or on the order of 1.3 GB for one pass over Next.js. Kibana has about six times as many code files. This is a rough figure, since resident memory includes other things.

By the same reasoning, 1.0.0 and 2.1.0 retained this memory during their scans. I did not measure that on the plugin.

**Not tested.**

- The `experimentalLazy` and `experimentalRawTransfer` options that `src-js/index.js` accepts. They are absent from the `ParserOptions` type in `index.d.ts`.
- Whether a newer oxc-parser can skip serializing the AST, or release it without copying it.

**Upside.** About 0.6 s of 4.05 s on Next.js. On Kibana the `wrap` self time is 5.1 s, but that includes reading `module` and `errors`, which the plugin needs. If the Next.js proportion holds, about 4 s of it is avoidable.

## 3. The ignore check loops over every `.gitignore` for every file

**Where.** `isFileIgnored`, [src/util/files.ts:373-407](src/util/files.ts#L373-L407), with its data built by `initializeIgnores` at [lines 591-652](src/util/files.ts#L591-L652). `buildFileList` calls it once per candidate file ([line 579](src/util/files.ts#L579)). Results are cached per path, so later calls from rules are cheap.

**Cause.** `initializeIgnores` builds one `ignore` instance per source: each `ignorePatterns` entry, each `.gitignore` from the package root up to the git root, and each nested `.gitignore` found in the traversal. For each file, `isFileIgnored` loops over all of them, calls `isPathWithinDir`, and for those that apply calls `ig.ignores(relative(dir, filePath))`. A file that is kept, which is the usual case, goes through the entire list.

**Measured (profiles).**

| | Next.js 1.0.0 | Next.js 2.1.0 | Next.js current | Kibana current |
| --- | --- | --- | --- | --- |
| `isFileIgnored` inclusive | 264 ms | 1,243 ms | 1,213 ms | 4,238 ms |
| `isFileIgnored` self (the loop) | 18 ms | 894 ms | 899 ms | 1,038 ms |
| `ignore` library matching | 190 ms | 248 ms | 234 ms | 2,898 ms |
| Tracked `.gitignore` files in the checkout | 349 | 349 | 349 | 56 |

The plugin loads the `.gitignore` files outside default-ignored folders. I didn't count exactly how many that is in either repo.

The two repos lose time in different places:

- **Next.js: the loop.** Hundreds of `.gitignore` entries are visited for each file, and nearly all of them are for unrelated folders.
- **Kibana: the pattern matching.** There are few `.gitignore` files, but the root one has 171 patterns and nearly every one of the 138,081 files is kept, so each is tested against all of them. Most of the remaining 300 ms is `path.relative`.

**Why it regressed from 1.x.** 1.0.0 has the same loop, but it removed dot-files from the candidate list before collecting `.gitignore` files. Only the ones found walking up from the package root were loaded, so the list was a handful of entries. 2.x collects nested ones from the unfiltered list. Phase 1 on Next.js went from 2,624 ms to 3,625 ms between 1.0.0 and 2.1.0.

**Related correctness issue in the same loop.** The first source that matches decides, so a negation (`!pattern`) in a nested `.gitignore` cannot re-include a file that a `.gitignore` above it ignores. Git allows that. On Next.js this drops 510 files. It is not a performance problem, but any restructuring here touches it.

**Directions.**

- Only a `.gitignore` in one of the file's ancestor folders can apply. Look sources up by ancestor folder instead of visiting all of them.
- Carry the applicable sources down the recursion in `getPotentialFilesList`. That also allows pruning an ignored folder before its files are listed and `statSync`ed.
- Kibana's 2.9 s of pattern matching needs something else. I have no measured lead for it.

**Upside.** About 0.9 s of 4.05 s on Next.js from the loop alone. On Kibana, about 1.0 s from the loop, with the 2.9 s of matching untouched.

## Version comparison on Next.js

Medians of three interleaved runs, in ms.

| Version | oxc-parser | Base info | Resolved info | Analyzed info | Total |
| --- | --- | --- | --- | --- | --- |
| 1.0.0 | 0.106.0 | 2,624 | 134 | 43 | 2,801 |
| 2.1.0 | 0.106.0 | 3,625 | 138 | 42 | 3,805 |
| Current | 0.161.0 | 3,937 | 67 | 56 | 4,060 |

- 1.0.0 to 2.1.0: +1.0 s in base info, matching the ignore check (+979 ms inclusive in the profiles).
- 2.1.0 to current: +0.3 s in base info, matching the parser wrapper. Resolution halved.

The three versions don't analyse exactly the same file list, because their ignore handling differs, so this is not perfectly like for like.

## Looked at and not a problem

- **Graph analysis** is linear: 1.2 to 2.2 µs per statement on all four repos.
- **The rest of resolution on Kibana** is about 4.2 s once the alias lookup is taken out, or roughly 4.5 µs per statement against 2.1 to 2.6 µs elsewhere. The profile shows `resolveModuleSpecifier` at 1,904 ms self, `findModuleFile` at 1,391 ms inclusive and `path.resolve` at 869 ms self. I did not investigate further.
- **File discovery other than the ignore check.** On Kibana, `getFilesSync` is 5,897 ms inclusive: 4,238 ms is the ignore check, 766 ms is `getPotentialFilesList` and 714 ms is the `statSync` pass. On Next.js it is 1,656 ms, of which 1,213 ms is the ignore check.
- **Garbage collection** is 2,561 ms on Kibana. On Next.js it went from 123 ms (1.0.0) to 241 ms (current).
- **Reading files** is 1,594 ms on Kibana and 259 ms on Next.js.

## Read in the code but not measured

- `prefer-alias-imports` calls `getAliasTarget` for imports in each linted file ([src/rules/prefer-alias-imports/rule.ts:309](src/rules/prefer-alias-imports/rule.ts#L309)), so it pays the cost in finding 1 again while linting.
- `isListedDependency` ([src/util/files.ts:489-515](src/util/files.ts#L489-L515)) loops over every entry of `availableThirdPartyDependencies` and calls `Array.includes` on each dependency list. Resolution reaches it only when an alias matches and no file exists, but `no-unlisted-dependencies` also calls it. I haven't checked how many entries the map has on Kibana, which has 1,603 `package.json` files.
- Each dynamic import triggers a second `parseSync` on the specifier text, with a `randomUUID()` filename, and then reads `program` ([src/module/computeBaseInfo.ts:404-428](src/module/computeBaseInfo.ts#L404-L428)).

## Reproducing

The forks are siblings of this repo (`../vscode`, `../astro`, `../next.js`, `../kibana`), on branch `fast-import-perf`, and link this repo's build, so run `npm run build` here first. They are pinned on purpose so results stay comparable over time: don't pull, rebase or upgrade them. The Kibana fork's benchmark setup is uncommitted in its working tree.

Phase timings, which print under "Initial computation files complete" (about 40 s on Kibana, a few seconds elsewhere):

```bash
cd ../kibana
DEBUG_LOGGING=1 NODE_OPTIONS=--max-old-space-size=12000 \
  node_modules/.bin/eslint -c eslint.perf.fast-import.config.mjs \
  src/platform/packages/shared/kbn-std/src/get.ts
```

The files used in the other forks were `src/vs/base/common/arrays.ts` (VS Code), `packages/astro/src/core/constants.ts` (Astro) and `packages/next/src/lib/constants.ts` (Next.js).

The Oxlint half of the benchmark, one run per config (about a minute on Kibana):

```bash
SKIP_ESLINT=1 RUNS=1 node --experimental-strip-types compare.ts
```

The profiles and scripts behind this document are in a temporary folder that a reboot or cleanup can clear:

- `/tmp/claude-1000/s/968062263642/scratchpad/v100/prof/` holds the four `.cpuprofile` files (`old` is 1.0.0, `v210` is 2.1.0, `head` is current on Next.js, `kibana` is current on Kibana).
- `/tmp/claude-1000/s/968062263642/scratchpad/v100/prof-summary.mjs` prints self and inclusive time per function from a profile.
- `/tmp/claude-1000/s/968062263642/scratchpad/bench/parse-fields.mjs` is the parser benchmark in finding 2.
